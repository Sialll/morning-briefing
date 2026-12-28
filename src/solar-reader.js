import {keysFor,previousEdits,keepEdits,publishDigest} from "./summary-cache.js";
import { parseKeywordInput,readTextLimited } from "./preferences.js";
import { isRejectedQuery } from "./discovery.js";
import { validNewsKeyword } from "./news-search.js";
import { solarCandidates } from "./solar-sources.js";
import { editorialReason, SOLAR_API_URL, SOLAR_STOP_DAY, MAX_PICKS, solarPayload, parseSolarResults } from "./solar-editor.js";

const DAY=86400000, FIVE_MINUTES=300000;
const kstDay=value=>new Date(+value+9*3600000).toISOString().slice(0,10);
const json=(data,status=200)=>Response.json(data,{status,headers:{
  "cache-control":"private, no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff"
}});
const fail=(error,status=400)=>json({ok:false,error},status);

// Only the public batch identifies a cached edit. No IP address, browser
// identifier, private feed, or visitor keyword is stored in this table.
async function reserve(db,key) {
  const now=new Date(), expired=new Date(+now-FIVE_MINUTES).toISOString();
  const stale=new Date(+now-DAY).toISOString();
  const lock=JSON.stringify({pending:crypto.randomUUID()});
  const result=await db.prepare(
    "INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) "+
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at <= ? OR (meta.updated_at <= ? AND meta.value LIKE '{\"pending\":%')"
  ).bind(key,lock,now.toISOString(),stale,expired).run();
  if(result.meta?.changes===1)return {lock};
  const row=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(key).first();
  const parsed=JSON.parse(row?.value||"{}");
  return parsed.picks?.length ? {cached:parsed.picks,at:row.updated_at} : {busy:true};
}

// Keep the model's rank within each pass. A cluster of updates from a single
// source should not hide all other subjects in the first screenful.
export function balancedPicks(verified,items){
  const ordered=Array.from(verified,([i,value])=>({i,...value}))
    .sort((a,b)=>(a.rank||999)-(b.rank||999));
  const seen=new Set(),first=[],rest=[];
  for(const row of ordered){
    const name=items[row.i-1].source;
    (seen.has(name)?rest:first).push(row);
    seen.add(name);
  }
  return first.concat(rest).slice(0,MAX_PICKS);
}
async function editBatch(env,items) {
  const {keys,batch:key}=await keysFor(items);
  const slot=await reserve(env.DB,key);
  if(!slot.lock)return slot;
  let published=false;
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),55000);
  let prior,queued;
  const fallback=()=>prior?.size?
    {picked:balancedPicks(prior,items),at:new Date().toISOString(),incomplete:true,reused:prior.size,sent:queued||0}:
    {failed:true};
  try {
    const stored=await previousEdits(env.DB,keys,items).catch(()=>new Map());
    const queue=items.flatMap((item,i)=>stored.has(i+1)?[]:[i+1]);
    const pending=queue.map(i=>items[i-1]);
    const verified=new Map();
    prior=stored;queued=pending.length;
    if(pending.length){
      const response=await fetch(SOLAR_API_URL,{
        method:"POST",headers:{"authorization":"Bearer "+env.SOLAR_API_KEY,"content-type":"application/json"},
        signal:controller.signal,redirect:"manual",body:JSON.stringify(solarPayload(pending))
      });
      if(!response.ok){
        await response.body?.cancel();
        console.warn("reader-solar provider status",response.status);
        return fallback();
      }
      const content=(await response.json())?.choices?.[0]?.message?.content;
      if(typeof content!=="string")return fallback();
      const parsed=JSON.parse(content.trim().replace(/^\x60{3}(?:json)?/i,"").replace(/\x60{3}$/,"").trim());
      const checks={};
      const edits=parseSolarResults(parsed,pending,false,checks);
      for(const [local,edit] of edits)verified.set(queue[local-1],edit);
      console.log("reader-solar batch",pending.length,"reused",stored.size,"selected",Array.isArray(parsed?.items)?parsed.items.length:0,"verified",verified.size,"proof",checks.proof||0,"facts",checks.facts||0,"title",checks.title||0);
      if(checks.title)console.log("reader-solar title","missing",checks.missing||0,"foreign",checks.foreign||0,"unsafe",checks.unsafe||0,"quantity",checks.quantity||0);
      if(!verified.size && !stored.size)return {unverified:true};
    }
    // Keep direct model ordering within a single pass. For a mixed edition
    // reuse its prior selections and balance by source, with new edits first
    // on a tied rank. Only validated passages are eligible for reuse.
    const picks=balancedPicks(new Map([...verified,...stored]),items);
    if(!picks.length)return {unverified:true};
    const at=new Date().toISOString();
    if(verified.size)await keepEdits(env.DB,keys,verified,at).catch(()=>{});
    if(!verified.size&&pending.length)return {picked:picks,at,reused:stored.size,sent:pending.length,incomplete:true};
    const saved=await env.DB.prepare("UPDATE meta SET value=?,updated_at=? WHERE key=? AND value=?")
      .bind(JSON.stringify({picks}),at,key,slot.lock).run();
    published=saved.meta?.changes===1;
    return {picked:picks,at,reused:stored.size,sent:pending.length};
  } catch {
    console.warn("reader-solar incomplete response");
    return fallback();
  } finally {
    clearTimeout(timeout);
    if(!published)await env.DB.prepare("DELETE FROM meta WHERE key=? AND value=?").bind(key,slot.lock).run().catch(()=>{});
  }
}
function quotePreview(evidence) {
  const chars=Array.from(evidence);
  if(chars.length<=90)return evidence;
  const fragment=chars.slice(0,90).join("");
  const split=fragment.lastIndexOf(" ");
  return (split>48 ? fragment.slice(0,split) : fragment)+"…";
}
function card(item,keywords) {
  const {title,source,url,publishedAt,basis}=item;
  const topics=(item.matches||[]).map(i=>keywords[i]).filter(Boolean);
  return {title,source,url,publishedAt,basis,topics,earlier:!item.recent};
}

export async function solarReader(request,env,now=new Date()) {
  if(request.method!=="POST")return fail("POST 요청을 사용해 주세요.",405);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return fail("JSON 형식으로 보내 주세요.",415);
  let data;
  try {data=JSON.parse(await readTextLimited(request,4096));}
  catch(e){return fail("요청 내용을 확인해 주세요.",e.status===413?413:400);}
  if(!data || typeof data.keywords!=="string" || data.daily!==undefined && typeof data.daily!=="boolean" ||
    Object.keys(data).some(k=>!["keywords","daily","day"].includes(k)))return fail("관심 키워드만 입력해 주세요.");
  const parsed=parseKeywordInput(data.keywords,{preserve:true});
  if(!parsed.ok)return fail(parsed.error);
  const keywords=parsed.keywords;
  if(!keywords.every(k=>validNewsKeyword(k) && !isRejectedQuery(k)))return fail("연락처와 인터넷 주소를 제외한 관심 주제만 입력해 주세요.");
  if(!env.SOLAR_API_KEY || kstDay(now)>=SOLAR_STOP_DAY)return fail("현재 Solar 요약을 이용할 수 없어요. 뉴스와 X 원문은 계속 볼 수 있어요.",503);
  let cutoff=now;
  if(data.daily===true) {
    cutoff=new Date(kstDay(now)+"T08:00:00+09:00");
    if(+now<+cutoff+1800000)cutoff=new Date(+cutoff-DAY);
    if(data.day!=null && data.day!==kstDay(cutoff))return fail("아침판이 바뀌었어요. 다시 열어 주세요.");
  }else if(data.day!=null)return fail("조회 기준을 확인해 주세요.");
  const {items,combined,matched,unreachable,expanded,sourceCount}=await solarCandidates(keywords,cutoff,data.daily===true);
  // Canonicalize the selected set so keyword order alone never changes a
  // cached article's i or triggers a fresh edit.
  items.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||(a.url<b.url?-1:a.url>b.url?1:0));
  const meta={ok:true,combined,checked:items.length,asOf:cutoff.toISOString(),daily:data.daily===true,unreachable,sourceCount,expanded,
    missing:keywords.filter((_,idx)=>!matched[idx])};
  if(!items.length)return json({...meta,items:[],state:unreachable?"unavailable":"empty"});
  let result;
  try {result=await editBatch(env,items);}catch {return fail("잠시 후 다시 눌러 주세요. 현재 편집 상태를 확인하지 못했어요.",503);}
  if(result.busy)return json({...meta,items:[],state:"busy"});
  if(result.failed||result.unverified) {
    return json({...meta,state:result.failed?"failed":"unverified",items:items.slice(0,MAX_PICKS).map(item=>card(item,keywords))});
  }
  const picks=result.picked||result.cached;
  const selected=picks.filter(p=>Number.isInteger(p.i)&&items[p.i-1]).map((p,index)=>({
    ...card(items[p.i-1],keywords),rank:index+1,translation:p.translation,summary:p.summary,
    evidence:quotePreview(p.evidence),selection:editorialReason(p.reason)
  }));
  if(!data.daily&&!result.incomplete)await publishDigest(env.DB,keywords,result.at,selected,new Date()).catch(()=>{});
  return json({...meta,state:"ready",cached:Boolean(result.cached)||result.sent===0,generatedAt:result.at,
    reused:result.cached?selected.length:result.reused||0,sent:result.sent||0,incomplete:Boolean(result.incomplete),items:selected});
}

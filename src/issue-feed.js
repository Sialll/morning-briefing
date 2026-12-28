import { DIGEST_KEY, readDigest } from "./summary-cache.js";
import { SIGNAL_KEY, decodeSignals, attachCounts, popularFirst } from "./x-signals.js";
// The public issue archive is independent of private subscriptions and draft
// editions. Only the fixed RSS endpoints below can contribute official evidence.
import { parseFeedXml, readFeedBody } from "./feeds.js";
import { isOfficialArticle, normalizePublicUrl, readPublicFeed } from "./public-feed.js";
import { failureKey, indexHealth, withSharedWait } from "./search-health.js";
import { bulletinHealth } from "./news-catalog.js";
import { googleHealth, relayHealth } from "./search-relay.js";
import { PUBLIC_TOPICS, CATALOG_NAMES, catalogKey, indexRecord, publicRows, refreshIndex } from "./x-posts.js";
import { plain } from "./news-search.js";

const DAY=86400000;
const PREFIX="issues-public-v1:";
const source=(id,name,url,topic,extra=false)=>({id,name,url,topic,extra});
export const ISSUE_SOURCES=[
  source("mois","행정안전부","https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012","사회"),
  source("nasa","NASA","https://www.nasa.gov/feed/","우주"),
  source("msit","과학기술정보통신부","https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94","최신 기술"),
  source("mitai","MIT AI","https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml","AI"),
  source("usgs","미 지질조사국","https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom","지진"),
  source("kaist","KAIST","https://ee.kaist.ac.kr/research-achieve/feed/","최신 기술"),
  source("mit","MIT 공학부","https://news.mit.edu/rss/school/engineering","최신 기술"),
  source("sec","미 증권거래위원회","https://www.sec.gov/news/pressreleases.rss","증시",true),
  source("fed","미 연방준비제도","https://www.federalreserve.gov/feeds/press_all.xml","증시",true),
  source("kdca","질병관리청","https://www.kdca.go.kr/kdcaBbs/kdca/41/rssList.do?row=50","보건",true),
  source("ema","유럽의약품청","https://www.ema.europa.eu/en/news.xml","보건",true),
];
const date=value=>Date.parse(value);
const iso=ms=>new Date(ms).toISOString();
const decode=s=>{try{return JSON.parse(s);}catch{return null;}};
const clean=title=>plain(String(title||"")).replace(/[\s\p{Cf}]+/gu," ").trim().slice(0,300);
const key=s=>clean(s).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}.:%]/gu,"");
const yesterdayStart=now=>Math.floor((+now+9*3600000)/DAY)*DAY-9*3600000-DAY;

export async function fetchPublicTitles(src,now=new Date()){
  if(!ISSUE_SOURCES.includes(src))throw Error("unknown feed");
  if(src.extra)return (await readPublicFeed(src.url,{allowEmpty:true})).items;
  const {xml,finalUrl}=await readFeedBody(src.url);
  const read=parseFeedXml(xml,finalUrl||src.url,now.toISOString());
  if(!read.parsed)throw Error("feed format");
  return read.items;
}

function headline(src,item,now){
  if(!item||Number(item.undated)||typeof item.title!=="string")return;
  const published=date(item.publishedAt);
  if(!Number.isFinite(published)||published>+now||published<+now-7*DAY)return;
  const title=clean(item.title).replace(/}$/, '').trim();
  if(title.length<5||/[<>]|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|(?:^|\W)(광고|sponsored|advertisement)\b/i.test(title))return;
  let url;
  try{url=normalizePublicUrl(item.url);}catch{return;}
  if(!isOfficialArticle(url,src.url))return;
  return {title,url,publishedAt:iso(published)};
}

function previousVersions(item,now){
  const old=Array.isArray(item.versions)?item.versions:[];
  return old.slice(-10).flatMap(v=>{
    const t=date(v?.until),title=clean(v?.title);
    if(!Number.isFinite(t)||t>+now||t<+now-7*DAY||!title||/[<>]/.test(title))return [];
    return [{title,until:iso(t)}];
  });
}

// Only an observed change in a headline creates a revision. A timeout, a
// missing RSS item, a new publication time or an entity escape never does.
export function archiveRecord(src,prior,incoming,now=new Date()){
  const index=new Map(),stamp=now.toISOString();
  for(const item of (Array.isArray(prior?.items)?prior.items:[])){
    const card=headline(src,item,now);
    if(card)index.set(card.url,{...card,firstSeen:item.firstSeen||prior.checked,versions:previousVersions(item,now)});
  }
  const seen=new Set();
  for(const item of (incoming||[])){
    const card=headline(src,item,now);
    if(!card||seen.has(card.url))continue;
    seen.add(card.url);
    const prev=index.get(card.url);
    const versions=prev?.versions||[];
    if(prev && key(prev.title)!==key(card.title)){
      versions.push({title:prev.title,until:stamp});
      if(versions.length>10)versions.splice(1,1);
    }
    index.set(card.url,{...card,firstSeen:prev?.firstSeen||stamp,versions});
  }
  const items=[...index.values()].sort((a,b)=>date(b.versions.at(-1)?.until||b.publishedAt)-date(a.versions.at(-1)?.until||a.publishedAt)).slice(0,src.id==="usgs"?84:55);
  const ok=Array.isArray(incoming);
  return {checked:stamp,success:ok?stamp:prior?.success||null,failed:!ok,items};
}

export async function collectArchive(src,previous,now=new Date()){
  const items=await fetchPublicTitles(src,now).catch(()=>null);
  return {key:PREFIX+src.id,value:archiveRecord(src,previous,items,now)};
}
export async function refreshArchive(db,src,now=new Date()){
  if(!db||!ISSUE_SOURCES.includes(src))return;
  const current=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(PREFIX+src.id).first();
  if(date(current?.updated_at)>+now-120000)return;
  const entry=await collectArchive(src,decode(current?.value),now);
  await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at < excluded.updated_at")
    .bind(entry.key,JSON.stringify(entry.value),entry.value.checked).run();
}

export async function publicIssues(db,now=new Date(),env={}){
  const xKeys=PUBLIC_TOPICS.map((_,i)=>"reader-x-v1:"+i);
  const catalogKeys=CATALOG_NAMES.map((_,i)=>catalogKey(i));
  const keys=[SIGNAL_KEY,DIGEST_KEY,...ISSUE_SOURCES.map(s=>PREFIX+s.id),...xKeys,...xKeys.map(failureKey),...catalogKeys.map(failureKey)];
  const rows=await db.prepare("SELECT key,value,updated_at FROM meta WHERE key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).all();
  const records=new Map(rows.results.map(row=>[row.key,row])),sources=[],items=[],seen=new Set();
  for(const src of ISSUE_SOURCES){
    const state=decode(records.get(PREFIX+src.id)?.value);
    const last=date(state?.success),checked=date(state?.checked);
    const status=state?.failed?"error":!(last<=+now)?"pending":+now-last>90*60000?"stale":"ok";
    sources.push({name:src.name,topic:src.topic,status,last:last<=+now?iso(last):null,checked:checked<=+now?iso(checked):null});
    if(!(last<=+now)||+now-last>7*DAY||!Array.isArray(state.items))continue;
    for(const item of state.items.slice(0,90)){
      const card=headline(src,item,now);
      if(!card || seen.has(card.url)||seen.has(key(card.title)))continue;
      const versions=previousVersions(item,now);
      seen.add(card.url);seen.add(key(card.title));
      items.push({...card,kind:"official",topic:src.topic,source:src.name,versions,firstSeenToday:date(item.firstSeen)>=yesterdayStart(now)+DAY,checkedAt:iso(last),health:status});
    }
  }
  const signals=decodeSignals(records.get(SIGNAL_KEY)?.value,now),social=[];
  for(const [i,topic] of PUBLIC_TOPICS.entries()){
    const row=records.get("reader-x-v1:"+i),last=date(row?.updated_at);
    const raw=decode(row?.value);
    const recent=last<=+now && +now-last<DAY && Array.isArray(raw);
    const health=indexHealth(row,records.get(failureKey(xKeys[i])),now);
    if(!Array.isArray(raw)&&health.status==="ok")health.status="error";
    const status=health.status;
    sources.push({name:"X · "+topic,topic,x:true,...health});
    if(!recent)continue;
    const record=indexRecord(topic,raw.filter(Boolean),new Date(last));
    if(!record)continue;
    const cleanRows=JSON.parse(record.value);
    for(const row of publicRows(cleanRows,cleanRows)){
      const post=attachCounts(row,signals);
      if(date(post.publishedAt)<yesterdayStart(now)||seen.has(post.url)||seen.has("x|"+key(post.title)))continue;
      seen.add(post.url);seen.add("x|"+key(post.title));
      social.push({...post,topic,health:status,checkedAt:iso(last)});
    }
  }
  items.push(...social.sort(popularFirst));
  const digest=readDigest(records.get(DIGEST_KEY)?.value,now);
  let searchSources=[];
  if(env.ISSUE_ARCHIVE==="1"){
    // Keep the slower diagnostics separate from article reads and from the
    // official source count used for evidence comparisons.
    const [catalog,news,providers]=await Promise.all([
      db.prepare("SELECT key,updated_at FROM meta WHERE key IN ("+catalogKeys.map(()=>"?").join(",")+")")
        .bind(...catalogKeys).all().catch(()=>({results:[]})),
      bulletinHealth(db,now).catch(()=>[]),
      relayHealth(env).catch(()=>null)
    ]);
    const rows=new Map(catalog.results.map(v=>[v.key,v]));
    const google=googleHealth(providers);
    for(const slot of sources)if(slot.x)Object.assign(slot,withSharedWait(slot,google));
    searchSources=[
      ...CATALOG_NAMES.map((name,i)=>({name:"X · "+name,group:"catalog",
        ...withSharedWait(indexHealth(rows.get(catalogKeys[i]),records.get(failureKey(catalogKeys[i])),now),google)})),
      ...news.map(v=>({...v,group:"news"})),
      ...(providers||[{name:"검색 연결 상태",status:"error"}]).map(p=>({...p,group:"service"}))
    ];
  }
  return {ok:true,asOf:now.toISOString(),items,sources,...(searchSources.length?{searchSources}:{}),...(digest?{digest}:{})};
}

// Refresh an overdue *public* index from the reader's edge location if a
// scheduled collection did not return usable results. No viewer term or link
// enters this path. A shared lease bounds retries during provider outages.
export async function retryPublicIndex(db,slot,now=new Date(),env={}){
  if(!Number.isInteger(slot)||slot<0||slot>=PUBLIC_TOPICS.length)return {ok:false};
  const prior=await db.prepare("SELECT updated_at FROM meta WHERE key=?").bind("reader-x-v1:"+slot).first();
  const failed=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(failureKey("reader-x-v1:"+slot)).first();
  const health=indexHealth(prior,failed,now);
  if(health.status==="ok")return {ok:true,state:"current"};
  if(health.retryAt)return {ok:true,state:"waiting"};
  const lease=await db.prepare(
    "INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET updated_at=excluded.updated_at WHERE meta.updated_at < ?"
  ).bind("issues-x-try-v1:"+slot,"-",now.toISOString(),iso(+now-10*60000)).run();
  if(!lease.meta.changes)return {ok:true,state:"waiting"};
  const done=await refreshIndex(db,PUBLIC_TOPICS[slot],now,env);
  return {ok:true,state:done?"updated":"previous"};
}


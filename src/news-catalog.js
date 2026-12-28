// Fixed publisher feeds are read on existing scheduler ticks. They are never
// used as official evidence, in an AI prompt or in the administrator edition.
import { readPublicFeed, normalizePublicUrl } from "./public-feed.js";
import { literalQuery } from "./news-search.js";

const DAY=86400000;
const agency=(section,tag)=>({name:"연합뉴스",tag,url:"https://www.yna.co.kr/rss/"+section+".xml"});
export const BULLETINS = [
  agency("news","종합"),
  {name:"이투데이",tag:"종합",url:"https://rss.etoday.co.kr/eto/etoday_news_all.xml"},
  agency("market","증권"),
  agency("sports","스포츠"),
  agency("industry","산업")
];
const storageKey=i=>"reader-news-v1:"+i;
const decode=raw=>{try{return JSON.parse(raw);}catch{return null;}};
const iso=ms=>new Date(ms).toISOString();
function summary(src,item,now){
  if(typeof item?.title!=="string"||Number(item.undated))return;
  const title=item.title.normalize("NFKC").replace(/[\p{Cf}\s]+/gu," ").trim();
  if(title.length<5||title.length>300||/<\/?[a-z][^>]*>|https?:\/\/|\[광고\]|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(title))return;
  const when=Date.parse(item.publishedAt);
  if(!Number.isFinite(when)||when>+now||+now-when>=2*DAY)return;
  let target;
  try{target=new URL(normalizePublicUrl(item.url));}catch{return;}
  const agency=src.name==="연합뉴스";
  if(agency?!/^(www\.)?yna\.co\.kr$/.test(target.hostname):!/^(www\.)?etoday\.co\.kr$/.test(target.hostname))return;
  if(agency?!/^\/view\/[a-z0-9]+$/i.test(target.pathname):!/^\/news\/view\/\d+\/?$/.test(target.pathname))return;
  return {title,url:target.origin+target.pathname,publishedAt:iso(when)};
}
export async function newsRecord(slot,prior,at=new Date()){
  const src=BULLETINS[slot];
  if(!Number.isInteger(slot)||!src||!Number.isFinite(+at))return null;
  const stamp=at.toISOString();
  const feed=await readPublicFeed(src.url,{allowEmpty:true}).catch(()=>null);
  const feedItems=(feed?.items||[]).map(item=>summary(src,item,at)).filter(Boolean);
  const ok=!!feed&&(!feed.items.length||feedItems.length>0||
    feed.items.every(item=>Date.parse(item.publishedAt)<=+at-2*DAY));
  const merged=new Map();
  for(const row of (Array.isArray(prior?.items)?prior.items:[]).slice(0,120)){
    const item=summary(src,row,at);
    if(item)merged.set(item.url,item);
  }
  for(const row of feedItems)merged.set(row.url,row);
  const items=[...merged.values()].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).slice(0,120);
  return {key:storageKey(slot),stamp,value:JSON.stringify({items,checked:stamp,success:ok?stamp:prior?.success||null,failed:!ok})};
}
export async function refreshNews(db,slot,at=new Date()){
  if(!db||!Number.isInteger(slot)||!BULLETINS[slot])return false;
  const prior=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(storageKey(slot)).first();
  if(Date.parse(prior?.updated_at)>+at-5*60000)return false;
  const update=await newsRecord(slot,decode(prior?.value),at);
  if(!update)return false;
  const result=await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) "+
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at<excluded.updated_at")
    .bind(update.key,update.value,update.stamp).run();
  return !!result.meta?.changes&&!JSON.parse(update.value).failed;
}

async function readRows(db,health=false){
  const fixed=BULLETINS.map((_,i)=>storageKey(i));
  const select=health?"key, json_extract(value,'$.success') AS success,json_extract(value,'$.failed') AS failed,updated_at":"key,value";
  const rows=await db.prepare("SELECT "+select+" FROM meta WHERE key IN ("+fixed.map(()=>"?").join(",")+")").bind(...fixed).all();
  return new Map(rows.results.map(row=>[row.key,row]));
}
export async function bulletinHealth(db,now=new Date()){
  const map=await readRows(db,true);
  return BULLETINS.map((src,i)=>{
    const r=map.get(storageKey(i)),last=Date.parse(r?.success),checked=Date.parse(r?.updated_at);
    return {name:src.name+" · "+src.tag,status:r?.failed?"error":!(last<=+now)?"pending":+now-last>45*60000?"stale":"ok",
      last:last<=+now?iso(last):null,checked:checked<=+now?iso(checked):null};
  });
}
export async function bulletinMatches(db,keyword,cutoff){
  const input=literalQuery(keyword);
  if(!input||!db||!Number.isFinite(+cutoff))return null;
  const now=Date.now(),records=await readRows(db),pool=[],seen=new Set(),items=[];
  for(const [i,src] of BULLETINS.entries()){
    const record=decode(records.get(storageKey(i))?.value);
    const last=Date.parse(record?.success);
    if(!(last<=now)||now-last>DAY||!Array.isArray(record?.items))continue;
    for(const row of record.items.slice(0,120)){
      const at=Date.parse(row?.publishedAt);
      if(!(at<=+cutoff&&+cutoff-at<DAY)||typeof row.title!=="string"||row.title.length>300||
        !input.checks.every(re=>re.test(row.title)))continue;
      const item=summary(src,row,last);
      if(item)pool.push({...item,source:src.name,provider:"국내 언론사 RSS",last,failed:!!record.failed});
    }
  }
  pool.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||b.last-a.last||(a.url<b.url?-1:a.url>b.url?1:0));
  let earliest=Infinity,failed=false;
  for(const {last,failed:down,...item} of pool){
    if(seen.has(item.title)||seen.has(item.url))continue;
    seen.add(item.title);seen.add(item.url);items.push(item);
    earliest=Math.min(earliest,last);failed=failed||down;
    if(items.length>=10)break;
  }
  return items.length?{items,indexAt:iso(earliest),fresh:!failed&&now-earliest<=35*60000}:null;
}

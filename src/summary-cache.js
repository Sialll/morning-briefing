// All reader stories are vetted public releases. Cache by content and
// presentation rules, never by user, IP, search terms, or saved stories.
import { parseSolarResults, SOLAR_MODEL } from "./solar-editor.js";
import { PUBLIC_TOPICS } from "./x-posts.js";
import { isOfficialArticle, normalizePublicUrl } from "./public-feed.js";

const DAY=86400000;
export const DIGEST_KEY="solar-reader:public-digest:v1";
const publicFeeds=["www.nasa.gov","news.mit.edu","www.gdacs.org","www.sec.gov","www.federalreserve.gov","www.ema.europa.eu","www.kdca.go.kr"];
const raw=s=>{try{return JSON.parse(s);}catch{return null;}};
const clean=(s,n)=>typeof s==="string"&&!/[<>]|\p{Cf}|https?:\/\/|\b(?:sk-|up_)[a-z0-9_-]{12,}/iu.test(s)?s.replace(/\s+/g," ").trim().slice(0,n):"";

export function readDigest(serial,now=new Date()){
  const obj=raw(serial),at=Date.parse(obj?.generatedAt);
  if(!(at<=+now&&+now-at<DAY)||!Array.isArray(obj.items))return;
  const items=[];
  for(const r of obj.items.slice(0,5)){
    let url;
    try{url=normalizePublicUrl(r.url);}catch{continue;}
    if(!publicFeeds.some(host=>isOfficialArticle(url,"https://"+host+"/")))continue;
    const title=clean(r.title,300),source=clean(r.source,100),summary=clean(r.summary,420),evidence=clean(r.evidence,110);
    const published=Date.parse(r.publishedAt);
    if(!title||!source||!summary||!evidence||!/[가-힣]/.test(summary)||!(published<=at&&+now-published<7*DAY))continue;
    items.push({title,url,source,summary,evidence,rank:items.length+1,publishedAt:new Date(published).toISOString(),
      translation:clean(r.translation,260),selection:clean(r.selection,150),basis:clean(r.basis,50),
      earlier:+now-published>=DAY});
  }
  if(items.length)return {generatedAt:new Date(at).toISOString(),items};
}
// Only the exact, fixed default set can supply this public preview. A
// customized search is visible to its own browser alone, including its topics.
export async function publishDigest(db,keywords,generatedAt,items,now=new Date()){
  if(keywords.length!==PUBLIC_TOPICS.length||!PUBLIC_TOPICS.every(k=>keywords.includes(k)))return;
  const data=readDigest(JSON.stringify({generatedAt,items}),now);
  if(!data)return;
  await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at < excluded.updated_at")
    .bind(DIGEST_KEY,JSON.stringify(data),data.generatedAt).run();
}

async function digest(key,data){
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([SOLAR_MODEL,...data])));
  return "solar-reader:"+key+":"+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}
export async function keysFor(items){
  const keys=await Promise.all(items.map(x=>digest("entry-v1",[x.id,x.url,x.publishedAt,x.title,x.text,x.source])));
  const batch=await digest("v6",items.map((x,i)=>[keys[i],x.recent]));
  return {keys,batch};
}
export async function previousEdits(db,keys,items,now=new Date()){
  const found=new Map();
  const {results}=await db.prepare("SELECT key,value,updated_at FROM meta WHERE key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).all();
  for(const row of results){
    const i=keys.indexOf(row.key),at=Date.parse(row.updated_at);
    if(i<0||!(at<=+now&&+now-at<DAY))continue;
    const match=raw(row.value);
    if(!match)continue;
    const edit=parseSolarResults({items:[{...match,i:1}]},[items[i]]).get(1);
    if(edit){
      edit.rank=Number.isInteger(match.rank)&&match.rank>0&&match.rank<=5?match.rank:0;
      found.set(i+1,edit);
    }
  }
  return found;
}
export async function keepEdits(db,keys,verified,at){
  if(!verified.size)return;
  const upsert="INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at < excluded.updated_at";
  await db.batch([...verified].map(([i,edit])=>db.prepare(upsert).bind(keys[i-1],JSON.stringify(edit),at)));
}

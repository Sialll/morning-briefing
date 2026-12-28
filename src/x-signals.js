// Public counts are independent of editorial importance. Never send search
// terms, saved data, X excerpts, cookies, or account lists to the counter API.
import {statusLink, isIndexURL, PUBLIC_TOPICS, indexRecord, publicRows} from "./x-posts.js";
import {resolvePublicLinks} from "./x-destination.js";

const HOUR=3600000, DAY=24*HOUR;
export const SIGNAL_KEY="x-signals-public:v1";
const raw = s=>{try{return JSON.parse(s);}catch{return null;}};
const idOf=link=>statusLink(link).match(/\/status\/(\d{10,20})$/)?.[1]||"";
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12?n:null;
const iso=t=>new Date(t).toISOString();
const normalized=s=>String(s||"").normalize("NFKC").toLowerCase()
  .replace(/(?:https?:\/\/|www\.)\S+/ig," ").replace(/[^\p{L}\p{N}]/gu,"");
const identity=p=>p.publishedAt+"|"+normalized(p.title);
const directLink=p=>statusLink(p.originalUrl)||statusLink(p.url);

// Log compression keeps a large exposure count from drowning out reader
// actions. A missing counter remains unknown. Zero is a measured value.
export function metrics(data,now=new Date()){
  if(!data||typeof data!=="object")return;
  const time=Date.parse(data.at);
  if(!Number.isFinite(time)||time>+now||+now-time>3*HOUR)return;
  const views=count(data.views),likes=count(data.likes),reposts=count(data.reposts);
  if(views===null&&likes===null)return;
  const score = Math.round(10000*(5*Math.log1p(likes??0)+3*Math.log1p(views??0)+2*Math.log1p(reposts??0)));
  return {views,likes,reposts,score,at:iso(time)};
}

export function verifyStatus(post,link,data,now=new Date()){
  const t=data?.status;
  const id=idOf(link);
  if(data?.code!==200||!id||!t||t.id!==id||t.possibly_sensitive===true||t.author?.protected===true||
     idOf(t.url)!==id||!statusLink(t.url))return;
  const handle=statusLink(t.url).split("/")[3];
  if(!/^[A-Za-z0-9_]{1,15}$/.test(handle)||handle.toLowerCase()!==t.author?.screen_name?.toLowerCase?.())return;
  if(!link.includes("/i/web/")&&link.split("/")[3].toLowerCase()!==handle.toLowerCase())return;
  const time=t.created_timestamp*1000;
  if(!Number.isSafeInteger(time)||time<=0||time>+now)return;
  if(post.provider!=="Hacker News 공유 제목"){
    // Google shows a preview of the post. Require the same publication second
    // and matching text before replacing an index link or showing a count.
    const heading=normalized(post.title),body=normalized(t.text);
    if(time!==Date.parse(post.publishedAt)||heading.length<7||!body.includes(heading))return;
  }
  const value=metrics({likes:t.likes,reposts:t.reposts,views:t.views,at:iso(now)},now);
  if(!value)return;
  return {link:statusLink(t.url),counts:value};
}
async function readStatus(url) {
  const id=idOf(url);
  if(!id)return;
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),5200);
  try{
    const result=await fetch("https://api.fxtwitter.com/2/status/"+id,{
      credentials:"omit",redirect:"manual",signal:ctrl.signal,
      headers:{accept:"application/json","user-agent":"MorningBrief/1.0 (+https://brief.aajoayo.com/)"}
    });
    if(!result.ok||!/^application\/json\b/i.test(result.headers.get("content-type")||"")||Number(result.headers.get("content-length"))>400000||!result.body){
      await result.body?.cancel();
      return [401,403,404,410].includes(result.status)?{code:result.status}:null;
    }
    const reader=result.body.getReader(),decoder=new TextDecoder();
    let bytes=0,s="";
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>400000){await reader.cancel();return;}
      s+=decoder.decode(value,{stream:true});
    }
    return raw(s+decoder.decode());
  }finally{clearTimeout(timer);}
}

export function decodeSignals(text,now=new Date()){
  const result=new Map(),rows=raw(text);
  if(!Array.isArray(rows))return result;
  for(const r of rows.slice(0,230)){
    const updated=Date.parse(r?.checked);
    if(!Number.isFinite(updated)||updated>+now||+now-updated>2*DAY||!isIndexURL(r.url)||!r.publishedAt||typeof r.title!=="string")continue;
    const link=statusLink(r.link),counts=link?metrics(r.counts,now):undefined;
    const stamp=Date.parse(r.publishedAt);
    if(!(stamp<=updated&&updated-stamp<2*DAY))continue;
    const record={url:r.url,publishedAt:iso(stamp),title:r.title.slice(0,330),checked:iso(updated),...(link?{link}:{}),...(counts?{counts}:{})};
    result.set(identity(record),record);
  }
  return result;
}

export function attachCounts(post,records){
  const saved=records.get(identity(post));
  if(!saved?.link||!saved.counts)return post;
  const link=directLink(post);
  if(link&&idOf(link)!==idOf(saved.link))return post;
  if(!link&&!isIndexURL(post.url))return post;
  return {...post,url:saved.link,author:saved.link.split("/")[3],provider:"Google 공개 색인 · 원문 대조",metrics:saved.counts};
}

export function popularFirst(a,b){
  return (b.metrics?.score??-1)-(a.metrics?.score??-1)||Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||(a.url<b.url?-1:a.url>b.url?1:0);
}

function publicList(rows,now){
  const byKey=new Map(rows.map(row=>[row.key,row]));
  const groups=PUBLIC_TOPICS.map((word,i)=>{
    const r=byKey.get("reader-x-v1:"+i),stamp=Date.parse(r?.updated_at),data=raw(r?.value);
    if(!Array.isArray(data)||!(stamp<=+now&&+now-stamp<DAY))return [];
    const record=indexRecord(word,data.filter(Boolean),new Date(stamp));
    if(!record)return [];
    return JSON.parse(record.value).filter(p=>+now-Date.parse(p.publishedAt)<2*DAY)
      .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
  });
  // Round robin so one very busy topic cannot consume every discovery slot.
  const merged=new Map();
  for(let i=0;i<44;i++)for(const group of groups){
    const p=group[i];
    if(p&&!merged.has(identity(p)))merged.set(identity(p),p);
  }
  return [...merged.values()];
}
export async function updateSignals(posts,prior,binding,now=new Date(),{
    resolve=resolvePublicLinks,read=readStatus,limit=12,discover=8
  }={}){
  const candidates=posts.map(post=>{
    const old=prior.get(identity(post));
    return {post,old,link:directLink(post)||old?.link,checked:Date.parse(old?.checked)||0};
  });
  const missing=candidates.filter(c=>!c.link&&isIndexURL(c.post.url)&&+now-c.checked>=2*HOUR)
    .sort((a,b)=>Number(!!a.checked)-Number(!!b.checked)).slice(0,discover);
  if(binding&&missing.length){
    const resolved=await resolve(binding,missing.map(c=>c.post.url)).catch(()=>new Map());
    for(const c of missing){
      c.attempted=true;
      const link=statusLink(resolved.get(c.post.url));
      if(link)c.link=link;
    }
  }
  const jobs=candidates.filter(c=>c.link&&+now-c.checked>=45*60000)
    .sort((a,b)=>a.checked-b.checked).slice(0,limit);
  const fetched=new Map();
  const worker=async()=>{
    while(jobs.length){
      const c=jobs.shift();
      c.attempted=true;
      const id=idOf(c.link);
      if(!id)continue;
      if(!fetched.has(id))fetched.set(id,read(c.link).catch(()=>null));
      const data=await fetched.get(id);
      if(!data)continue; // keep a still recent measurement during an outage
      const verified=verifyStatus(c.post,c.link,data,now);
      if(verified)c.result=verified;
      else if([200,401,403,404,410].includes(data.code))c.rejected=true;
    }
  };
  await Promise.all(Array.from({length:4},worker));
  const output=[];
  for(const c of candidates){
    const {post,old}=c;
    if(!c.attempted&&!old)continue;
    const entry={url:post.url,title:post.title,publishedAt:post.publishedAt,checked:c.attempted?iso(now):old.checked};
    const valid=c.result || (!c.rejected&&old?.link&&old.link===c.link ? old:null);
    if(valid?.link)entry.link=valid.link;
    if(valid?.counts)entry.counts=valid.counts;
    output.push(entry);
  }
  return output;
}

// A fixed key is enough for each time window. The visitor cannot supply a
// destination, an account or a session identifier to this lease.
export async function claimSlot(db,key,now,minutes){
  const at=now.toISOString();
  const w=await db.prepare(
    "INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET updated_at=excluded.updated_at WHERE meta.updated_at <= ?"
  ).bind("x-signals-try:v1:"+key,"-",at,iso(+now-minutes*60000)).run();
  return w.meta?.changes===1;
}
export async function refreshSignals(env,now=new Date(),discover=false){
  if(!env.DB||env.X_SIGNALS!=="1")return;
  const db=env.DB;
  const keys=[SIGNAL_KEY,...PUBLIC_TOPICS.map((_,i)=>"reader-x-v1:"+i)];
  const {results}=await db.prepare("SELECT key,value,updated_at FROM meta WHERE key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).all();
  const prior=decodeSignals(results.find(x=>x.key===SIGNAL_KEY)?.value,now);
  const posts=publicList(results,now);
  if(!posts.length)return;
  const shouldResolve=discover&&env.PUBLIC_BROWSER&&posts.some(p=>{
    const known=prior.get(identity(p));
    return !directLink(p)&&!known?.link&&(!known||+now-Date.parse(known.checked)>=2*HOUR);
  });
  const binding=shouldResolve&&await claimSlot(db,"public",now,53)?env.PUBLIC_BROWSER:null;
  if(!binding&&!posts.some(p=>{
    const old=prior.get(identity(p));
    return (directLink(p)||old?.link)&&(!old||+now-Date.parse(old.checked)>=45*60000);
  }))return;
  const output=await updateSignals(posts,prior,binding,now);
  if(!output.length)return;
  await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at < excluded.updated_at")
    .bind(SIGNAL_KEY,JSON.stringify(output),now.toISOString()).run();
  return output;
}


// The public hourly collector gets first use of Browser Run. Additional
// searches borrow a small daily reserve, never limiting searches or Solar.
// No query is placed in this shared counter. Stop before a new browser
// competes with the scheduled pass at :31.
export async function spareBrowser(db,now){
  const minute=now.getUTCMinutes();
  if(minute===31||minute===30&&now.getUTCSeconds()>=35)return false;
  const key="x-signals-try:v1:reserve";
  const outcome=await db.prepare(
    "INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET "+
    "value=CASE WHEN substr(meta.updated_at,1,10)<>substr(excluded.updated_at,1,10) THEN '1' ELSE CAST(meta.value AS INTEGER)+1 END,"+
    "updated_at=excluded.updated_at WHERE meta.updated_at<=? AND "+
    "(substr(meta.updated_at,1,10)<>substr(excluded.updated_at,1,10) OR CAST(meta.value AS INTEGER)<15)"
  ).bind(key,"1",now.toISOString(),iso(+now-25000)).run();
  return outcome.meta?.changes===1;
}

// Cache only the verified public counters and canonical status URL for a
// short time in this edge location. Include the excerpt in the fingerprint
// so a changed title or a different publication time cannot reuse it.
async function cacheKey(post){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([post.url,post.title,post.publishedAt])));
  return "https://brief.aajoayo.com/_public-counter/"+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function displayReaction(post,entry){
  Object.assign(post,{url:entry.link,metrics:entry.counts,author:entry.link.split("/")[3],
    ...(post.provider==="Google 공개 색인"?{provider:"Google 공개 색인 · 원문 대조"}:{})});
}
async function cachedReaction(cache,post,now){
  const key=await cacheKey(post);
  const value=await cache.match(key);
  if(!value)return;
  const object=await value.json(),counts=metrics(object?.counts,now),link=statusLink(object?.link);
  if(!counts||!link||+now-Date.parse(counts.at)>HOUR)return;
  if(idOf(post.url)&&idOf(post.url)!==idOf(link))return;
  displayReaction(post,{counts,link});
}
async function saveReaction(cache,post,v){
  const key=await cacheKey(post);
  await cache.put(key,Response.json(v,{headers:{"cache-control":"public, max-age=3600"}}));
}

// A regular search can intersect a fixed topic even if the query used a
// different spelling. Only the public row is read. Never store the search.
export async function rankedSearch(env,data,cutoff,now=new Date(),options={}){
  if(!env.DB||env.X_SIGNALS!=="1"||!data?.items?.length)return data;
  const db=env.DB;
  const record=await db.prepare("SELECT value FROM meta WHERE key=?").bind(SIGNAL_KEY).first();
  const records=decodeSignals(record?.value,now);
  const group=PUBLIC_TOPICS.indexOf(data.keyword);
  let pool=[...data.items];
  if(group!==-1){
    const row=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind("reader-x-v1:"+group).first();
    const items=raw(row?.value),taken=Date.parse(row?.updated_at);
    if(Array.isArray(items)&&taken<=+now&&+now-taken<DAY){
      const entries=indexRecord(data.keyword,items.filter(Boolean),new Date(taken));
      const rows=entries?JSON.parse(entries.value):[];
      // Never add material from outside the exact requested edition.
      pool.push(...publicRows(rows,rows).filter(p=>Date.parse(p.publishedAt)<=+cutoff&&+cutoff-Date.parse(p.publishedAt)<DAY));
    }
  }
  const seenIds=new Set();
  const matched=pool.map(p=>attachCounts({...p},records)).filter(p=>{
    const key=identity(p);
    if(seenIds.has(key))return false;
    seenIds.add(key);return true;
  });
  const cache=options.cache||globalThis.caches?.default;
  if(cache&&(group===-1||options.defer))await Promise.allSettled(matched.filter(p=>!p.metrics).slice(0,6).map(p=>cachedReaction(cache,p,now)));
  const needs=matched.filter(p=>!p.metrics);
  // Direct status IDs supplied by public sources can also have counts.
  // For a new topic, resolving opaque public links uses only the spare
  // browser window. End-user keywords and file imports never enter it.
  if(options.defer&&cache&&env.PUBLIC_BROWSER&&needs.length){
    // Cache only the individual public article, never the surrounding query.
    // A client receives a reference, not authority to open an arbitrary URL.
    const visible=matched.some(p=>p.metrics)?[...matched].sort(popularFirst).slice(0,6):matched.slice(0,data.items.length);
    await Promise.allSettled(visible.filter(p=>!p.metrics&&isIndexURL(p.url)&&p.provider==="Google 공개 색인").map(async p=>{
      const known=records.get(identity(p));
      if(known&&!known.counts&&+now-Date.parse(known.checked)<HOUR)return;
      const id=(await cacheKey(p)).split("/").at(-1);
      const value={url:p.url,title:p.title,publishedAt:p.publishedAt,issued:now.toISOString()};
      await cache.put(pendingKey(id),Response.json(value,{headers:{"cache-control":"public, max-age=1800"}}));
      p.signalId=id;
    }));
    if(visible.some(p=>p.signalId))return {...data,items:visible};
  }
  const dynamic=!options.defer&&group===-1&&needs.some(p=>isIndexURL(p.url))&&env.PUBLIC_BROWSER&&
    await spareBrowser(db,now);
  if(dynamic||needs.some(p=>idOf(p.url))){
    const links=dynamic?await (options.resolve||resolvePublicLinks)(env.PUBLIC_BROWSER,needs.map(p=>p.url)).catch(()=>new Map()):new Map();
    const pending=needs.filter(p=>idOf(p.url)||links.has(p.url)).slice(0,6);
    await Promise.allSettled(pending.map(async p=>{
      const url=directLink(p)||statusLink(links.get(p.url));
      if(!url)return;
      const v=verifyStatus(p,url,await (options.read||readStatus)(url),now);
      if(v){
        if(cache&&group===-1)await saveReaction(cache,p,v).catch(()=>{});
        displayReaction(p,v);
      }
    }));
  }
  const ids=new Set(),seen=new Set(),items=[];
  for(const post of matched.sort(popularFirst)){
    const k=normalized(post.title),uid=idOf(post.url)||post.url;
    if(!k||ids.has(uid)||seen.has(k))continue;
    seen.add(k);ids.add(uid);items.push(post);
  }
  const hasMetrics=items.some(p=>p.metrics);
  if(!hasMetrics)return data;
  return {...data,items:items.slice(0,6)};
}


// Public, short-lived references allow a single browser session to serve
// multiple concurrent search groups. Cache misses degrade to unranked posts.
const pendingKey=id=>"https://brief.aajoayo.com/_public-index/"+id;
const safeId=id=>typeof id==="string"&&/^[a-f0-9]{64}$/.test(id);
export async function groupReactions(env,ids,now=new Date(),options={}){
  if(!Array.isArray(ids)||!ids.length||ids.length>8||!ids.every(safeId))return {ok:false};
  const cache=options.cache||globalThis.caches?.default;
  const none={ok:true,items:[],state:"unavailable"};
  if(!cache||!env.DB||env.X_SIGNALS!=="1")return none;
  const entries=[];
  await Promise.allSettled([...new Set(ids)].map(async id=>{
    const hit=await cache.match(pendingKey(id));
    if(!hit)return;
    const source=await hit.json();
    const issued=Date.parse(source?.issued),stamp=Date.parse(source?.publishedAt);
    if(!(issued<=+now&&+now-issued<1800000&&stamp<=issued&&issued-stamp<3*DAY)||
        !isIndexURL(source.url)||typeof source.title!=="string"||source.title.length>320)return;
    const post={source:"X",kind:"x",provider:"Google 공개 색인",title:source.title,publishedAt:source.publishedAt,url:source.url};
    if(!(await cacheKey(post)).endsWith("/"+id))return;
    await cachedReaction(cache,post,now).catch(()=>{});
    entries.push({id,post});
  }));
  if(!entries.length)return {...none,state:"expired"};
  const pending=entries.filter(e=>!e.post.metrics);
  let limited=false;
  if(pending.length&&env.PUBLIC_BROWSER){
    if(await spareBrowser(env.DB,now)){
      const links=await (options.resolve||resolvePublicLinks)(env.PUBLIC_BROWSER,pending.map(e=>e.post.url)).catch(()=>new Map());
      await Promise.allSettled(pending.map(async({post})=>{
        const link=statusLink(links.get(post.url));
        if(!link)return;
        const value=verifyStatus(post,link,await (options.read||readStatus)(link),now);
        if(!value)return;
        await saveReaction(cache,post,value).catch(()=>{});
        displayReaction(post,value);
      }));
    }else limited=true;
  }
  const items=entries.filter(e=>e.post.metrics).map(({id,post})=>({
    id,url:post.url,metrics:post.metrics,author:post.author,provider:post.provider
  }));
  return {ok:true,state:limited?"busy":items.length?"ready":"unavailable",items};
}


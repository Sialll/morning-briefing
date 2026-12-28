import { readPublicFeed } from "./public-feed.js";
import { officialCandidates } from "./discovery.js";

// One named SQLite-backed Durable Object coordinates public searches across
// Workers. Only provider health survives a request. URLs and results live in
// the in-flight map until the last fetch completes. Never log queries here.
const MAX_BYTES = 512 * 1024;
const XML = "application/rss+xml, application/xml, text/xml";
const routes = new Map([
  ["https://news.google.com/rss/search", "google"],
  ["https://www.bing.com/news/search", "bing"],
  ["https://naverapihub.apigw.ntruss.com/search/v1/news", "naver"],
  ["https://hn.algolia.com/api/v1/search_by_date", "shares"],
]);
const names = {google:"Google 뉴스 · X 색인", bing:"Bing 뉴스", naver:"네이버 뉴스", shares:"Hacker News 공유"};
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
const iso = ms => ms ? new Date(ms).toISOString() : null;
export const naverReady = env => [env?.NAVER_CLIENT_ID,env?.NAVER_CLIENT_SECRET]
  .every(s=>typeof s==="string" && /^[A-Za-z0-9_.\/+=~-]{4,128}$/.test(s));

export function retryDelay(value, now=Date.now()){
  const raw=String(value||"").trim();
  if(!raw)return 0;
  // HTTP delay-seconds or an HTTP-date. Do not treat arbitrary numbers
  // as dates. A nonsensical date uses the normal backoff policy.
  if(/^\d+$/.test(raw))return Math.min(31536000000,Number(raw)*1000);
  if(!/^[a-z]{3,9}[, ]/i.test(raw))return 0;
  const delta=Date.parse(raw)-now;
  return Number.isFinite(delta)?Math.max(0,Math.min(31536000000,delta)):0;
}
function failure(code,meta={}){
  return Object.assign(new Error(code),{name:code==="timeout"?"AbortError":"Error"},meta);
}
function classify(e){
  if(e?.name==="AbortError")return "timeout";
  return /^(?:RSS HTTP [0-9]{3}|RSS too large|format|timeout|cooldown|busy|provider|unconfigured)$/.test(e?.message)?e.message:"transport";
}
function route(url){
  const u=new URL(url);
  if(url.length>2400||u.username||u.password||u.hash||u.port||u.protocol!=="https:")throw failure("provider");
  const kind=routes.get(u.origin+u.pathname);
  if(!kind)throw failure("provider");
  return kind;
}

// The generic reader is also used by fixed official sources and Talkwalker.
// Neither private feeds nor their keys go through the search relay.
export async function fetchXml(url,timeout,accept=XML){
  return readBody(url,timeout,accept,{});
}
async function readBody(url,timeout,accept,headers){
  const control=new AbortController();
  const timer=setTimeout(()=>control.abort(),timeout);
  try{
    const response=await fetch(url,{
      signal:control.signal,redirect:"manual",credentials:"omit",
      headers:{"user-agent":"morning-briefing-public/1.0",accept,...headers}
    });
    const html=/html/i.test(response.headers.get("content-type")||"");
    const retry=response.headers.get("retry-after");
    const large=Number(response.headers.get("content-length"))>MAX_BYTES;
    if(!response.ok||!response.body||large||html){
      await response.body?.cancel().catch(()=>{});
      throw failure(!response.ok?"RSS HTTP "+response.status:large?"RSS too large":"format",
        {format:html?"html":"other",retry:!!retry,retryMs:retryDelay(retry)});
    }
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let size=0,body="";
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>MAX_BYTES){await reader.cancel();throw failure("RSS too large");}
      body+=decoder.decode(value,{stream:true});
    }
    return body+decoder.decode();
  }catch(e){
    if(control.signal.aborted)throw failure("timeout");
    throw e;
  }finally{clearTimeout(timer);}
}
async function providerFetch(kind,url,timeout,env){
  const json=kind==="naver"||kind==="shares";
  if(kind==="naver"&&!naverReady(env))throw failure("unconfigured");
  const headers=kind==="naver"?{"X-NCP-APIGW-API-KEY-ID":env.NAVER_CLIENT_ID,"X-NCP-APIGW-API-KEY":env.NAVER_CLIENT_SECRET}:{};
  const body=await readBody(url,timeout,json?"application/json":XML,headers);
  if(json){
    let data;
    try{data=JSON.parse(body);}catch{throw failure("format");}
    if(!Array.isArray(data?.[kind==="naver"?"items":"hits"]))throw failure("format");
  }else if(!/^\s*(?:<\?xml[^>]*>\s*)?<rss\b[^>]*>\s*<channel\b/i.test(body)||
     !/<\/channel>\s*<\/rss>\s*$/i.test(body)||/<!\s*(?:DOCTYPE|ENTITY)/i.test(body)||
     (body.includes("<item")&&(!body.includes("</item>")||!/<pubDate>[^<]+<\/pubDate>/i.test(body)))){
    throw failure("format");
  }
  return body;
}
async function attempt(job,env,available=()=>true,read=null){
  const get=async timeout=>{
    if(!read)return providerFetch(job.kind,job.url,timeout,env);
    const result=await read(timeout);
    if(result.code)throw failure(result.code,{retry:result.retry,format:result.format,retryMs:result.retryMs});
    if(typeof result.body!=="string")throw failure("format");
    return result.body;
  };
  const remaining=()=>job.end-Date.now();
  if(remaining()<400)throw failure("busy");
  try{return await get(Math.min(job.timeout,remaining()));}
  catch(e){
    const transient=/^RSS HTTP (502|503|504)$/.test(e?.message)||e?.name==="AbortError";
    if(!job.retry||!transient||e?.retry||remaining()<2400||!available())throw e;
    await pause(650+Math.floor(Math.random()*250));
    if(!available()||remaining()<700)throw e;
    return get(Math.min(6200,remaining()));
  }
}

function relay(env){
  const binding=env.SEARCH_RELAY;
  return binding.get(binding.idFromName("reader-search-v1"),{locationHint:"apac"});
}
export async function readSearch(env,url,timeout,{retry=false,budget=timeout}={}){
  const kind=route(url);
  const job={kind,url,timeout,retry,end:Date.now()+budget};
  // Direct mode is for standalone scripts/tests without a Workers binding.
  if(!env?.SEARCH_RELAY)return attempt(job,env);
  const gate=relay(env);
  if(kind==="google"&&typeof gate.searchOnce==="function"){
    // Keep the established Reader Worker fetch path. The coordinator
    // admits a single caller's fetch and shares its bytes with waiters.
    // A refused or failed RPC never falls through to a second request.
    const result=await gate.searchOnce(job,async ms=>{
      try{return {body:await providerFetch(kind,url,Math.min(8000,ms),{})};}
      catch(e){return {code:classify(e),format:e?.format,retry:!!e?.retry,retryMs:e?.retryMs||0};}
    });
    const err=result.error;
    if(err)throw failure(err.code||"transport",{retry:true,format:err.format,until:err.until||0,blocked:!!err.blocked});
    return result.body;
  }
  const result=await gate.fetch("https://relay.internal/read",{
    method:"POST",body:JSON.stringify(job),headers:{"content-type":"application/json"}
  });
  if(result.ok)return result.text();
  const err=await result.json().catch(()=>({}));
  throw failure(err.code||"transport",{retry:true,format:err.format,until:err.until||0,blocked:!!err.blocked});
}
export const selectedOfficial = keyword => officialCandidates(keyword)
  .find(c=>new URL(c.url).hostname!=="news.seoul.go.kr");
export async function sharedOfficial(env,canonical){
  if(!env?.SEARCH_RELAY)return readPublicFeed(selectedOfficial(canonical).url,{allowEmpty:true});
  const result=await relay(env).fetch("https://relay.internal/public-feed",{method:"POST",body:JSON.stringify({canonical})});
  if(!result.ok)throw Error("official");
  return result.json();
}
export const googleHealth=rows=>rows?.find(row=>row.name===names.google);
export async function relayHealth(env){
  if(!env?.SEARCH_RELAY)return [];
  const result=await relay(env).fetch("https://relay.internal/health");
  return result.ok?result.json():[];
}
function cooloff(e,count){
  const code=classify(e);
  const base=code==="RSS HTTP 429"?60000:/^RSS HTTP (401|403)$/.test(code)?600000:
    code==="timeout"?15000:code==="format"?45000:20000;
  return Math.max(e?.retryMs||0,Math.min(30*60000,base*2**Math.min(count-1,7)));
}
const errorReply=(code,until=0,blocked=false,format)=>({error:{code,until,blocked,format}});
const fresh=()=>({attempt:0,success:0,failed:0,count:0,until:0,code:"",generation:0});
const runtime=()=>({active:0,waiting:[],probe:false});

// A single instance for all regions prevents one trial request per tab.
// Only provider names, timestamps and bounded reason codes are stored.
export class SearchRelay{
  constructor(ctx,env){
    this.env=env;
    this.ctx=ctx;
    this.inFlight=new Map();
    this.lanes=new Map();
    this.states=new Map();
    this.ready=ctx.blockConcurrencyWhile(async()=>{
      for(const kind of Object.keys(names)){
        this.states.set(kind,(await ctx.storage.get(kind))||fresh());
        this.lanes.set(kind,runtime());
      }
    });
  }
  async fetch(req){
    await this.ready;
    const path=new URL(req.url).pathname;
    if(path==="/health"&&req.method==="GET"){
      return Response.json([...this.states].flatMap(([kind,s])=>{
        if(kind==="naver"&&!naverReady(this.env))return [];
        const status=s.until>Date.now()?"waiting":s.count?"retry":!s.success?"pending":
          Date.now()-s.success>86400000?"stale":"ok";
        return [{name:names[kind],status,checked:iso(s.attempt),last:iso(s.success),failedAt:iso(s.failed),
          retryAt:s.until>Date.now()?iso(s.until):null,reason:s.count?s.code:""}];
      }));
    }
    if(path==="/public-feed"&&req.method==="POST"){
      // Rebuild the eligible feed here. This route cannot fetch a caller URL.
      const {canonical}=await req.json();
      const src=typeof canonical==="string"&&canonical.length<=100&&selectedOfficial(canonical);
      if(!src)return new Response(null,{status:400});
      const key="feed "+src.url;
      let task=this.inFlight.get(key);
      if(!task){
        task=readPublicFeed(src.url,{allowEmpty:true}).then(feed=>({items:feed.items}))
          .catch(()=>null).finally(()=>this.inFlight.delete(key));
        this.inFlight.set(key,task);
        this.ctx.waitUntil(task);
      }
      const data=await task;
      return data?Response.json(data):new Response(null,{status:503});
    }
    if(path!=="/read"||req.method!=="POST")return new Response(null,{status:404});
    let job;
    try{
      job=await req.json();
      if(route(job.url)!==job.kind||!Number.isFinite(job.timeout)||!Number.isFinite(job.end))throw Error();
      job.end=Math.min(job.end,Date.now()+14000);
      job.timeout=Math.max(400,Math.min(job.timeout,8000));
    }catch{return Response.json({code:"provider"},{status:400});}
    const result=await this.coordinate(job);
    if(result.error)return Response.json(result.error,{status:503});
    // Separate body streams for waiters, never share a Response object.
    return new Response(result.body,{headers:{"cache-control":"no-store","content-type":"text/plain;charset=utf-8"}});
  }
  async searchOnce(job,read){
    await this.ready;
    if(job?.kind!=="google"||route(job.url)!=="google"||typeof read!=="function"||
       !Number.isFinite(job.timeout)||!Number.isFinite(job.end))return errorReply("provider");
    job.end=Math.min(job.end,Date.now()+14000);
    job.timeout=Math.max(400,Math.min(job.timeout,8000));
    return this.coordinate(job,read);
  }
  async coordinate(job,read=null){
    // The upstream URL encodes the provider, topic, locale and date range.
    // Each Worker filters the returned bytes against its own exact cutoff.
    const key=job.url;
    let task=this.inFlight.get(key);
    const joined=!!task;
    if(!task){
      task=this.run(job,read).catch(()=>errorReply("transport")).finally(()=>this.inFlight.delete(key));
      this.inFlight.set(key,task);
      this.ctx.waitUntil(task);
    }
    const result=await task;
    console.log("search-relay",job.kind,joined?"joined":result.error?.blocked?"paused":"read",result.error?.code||"ok");
    return result;
  }
  async run(job,read){
    const {kind}=job,state=this.states.get(kind),lane=this.lanes.get(kind);
    const deferred=()=>errorReply(state.code||"cooldown",state.until,true);
    if(state.until>Date.now()||lane.probe)return deferred();
    const limit=kind==="naver"||kind==="shares"?1:2;
    if(lane.active>=limit){
      if(lane.waiting.length>=10)return errorReply("busy",0,true);
      const permit=await new Promise(resolve=>{
        const wake=()=>{clearTimeout(timer);resolve(true);};
        const timer=setTimeout(()=>{
          const i=lane.waiting.indexOf(wake);
          if(i!==-1)lane.waiting.splice(i,1);
          resolve(false);
        },Math.max(1,Math.min(3600,job.end-Date.now()-600)));
        lane.waiting.push(wake);
      });
      if(!permit)return errorReply("busy",0,true);
    }else lane.active++;
    let probe=false;
    try{
      if(state.until>Date.now()||lane.probe)return deferred();
      if(job.end-Date.now()<400)return errorReply("busy",0,true);
      // After a pause exactly one trial is allowed, including across restarts.
      if(state.count){
        probe=true;
        lane.probe=true;
        job.retry=false;
      }
      const generation=state.generation;
      state.attempt=Date.now();
      let body,problem;
      try{body=await attempt(job,this.env,()=>generation===state.generation,read);}
      catch(e){problem=e;}
      const end=Date.now();
      if(problem){
        state.failed=end;
        state.generation++;
        state.count=Math.min(state.count+1,12);
        const until=end+cooloff(problem,state.count);
        if(until>=state.until)state.code=classify(problem);
        state.until=Math.max(state.until,until);
      }else{
        state.success=end;
        // A slower success from an older concurrent fetch can't erase a
        // newer Retry-After or reopen the gate ahead of the scheduled probe.
        if(generation===state.generation){state.count=0;state.until=0;state.code="";}
      }
      await this.ctx.storage.put(kind,{...state});
      return problem?errorReply(state.code,state.until,false,problem.format):{body};
    }finally{
      if(probe)lane.probe=false;
      if(lane.waiting.length)lane.waiting.shift()();else lane.active--;
    }
  }
}

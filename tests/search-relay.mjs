import {naverItems,naverReader} from "../src/naver-news.js";
import test from "node:test";
import assert from "node:assert/strict";
import {SearchRelay, retryDelay, readSearch, relayHealth, naverReady} from "../src/search-relay.js";
import {searchNews} from "../src/news-search.js";
import {searchX} from "../src/x-posts.js";
import {personalSearch} from "../src/personal.js";

const T=Date.parse("2026-12-25T02:00:00.000Z"), now=new Date(T);
const sample=term=>"https://news.google.com/rss/search?q="+encodeURIComponent(term);
const rss=(title="",social=true)=>new Response("<rss><channel>"+(title?"<item><title>"+title+"</title><pubDate>"+
  new Date(T-150000).toUTCString()+"</pubDate><link>https://news.google.com/rss/articles/AAAAAAAAA</link><source url=\""+
  (social?"https://x.com":"https://www.sports.co.kr")+"\">"+(social?"X":"뉴스")+"</source></item>":"")+"</channel></rss>",
  {headers:{"Content-Type":"application/rss+xml"}});
function make(t,keys={},map=new Map()){
  const ctx={blockConcurrencyWhile:cb=>cb(),waitUntil:p=>p.catch(()=>{}),
    storage:{get:async k=>structuredClone(map.get(k)),put:async(k,v)=>map.set(k,structuredClone(v))}};
  const service=new SearchRelay(ctx,keys);
  const env={...keys,SEARCH_RELAY:{
    idFromName:name=>{assert.equal(name,"reader-search-v1");return name;},
    get:()=>({fetch:(url,opts)=>service.fetch(new Request(url,opts)),searchOnce:(job,read)=>service.searchOnce(job,read)})
  }};
  return {env,map,service};
}
const freeze=t=>t.mock.timers.enable({apis:["Date"],now:T});
const defer=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const keyPair={NAVER_CLIENT_ID:"example-id",NAVER_CLIENT_SECRET:"example-hidden"};
test("Retry-After는 초 또는 HTTP 날짜를 읽으며 과거·잘못된 응답은 기본 대기를 쓴다",()=>{
  assert.equal(retryDelay(" 75 ",T),75000);
  assert.equal(retryDelay(new Date(T+83000).toUTCString(),T),83000);
  for(const v of ["",null,"-1","Tuesday",new Date(T-1000).toUTCString(),"12 minutes"])assert.equal(retryDelay(v,T),0);
});
test("두 사용자와 여섯 탭이 같은 공개 X 검색을 동시에 하면 외부 응답은 하나이고 검색 내용이 남지 않는다",async t=>{
  freeze(t);
  const {env,map,service}=make(t),release=defer(),started=defer();
  const fn=t.mock.method(globalThis,"fetch",async()=>{
    started.resolve();await release.promise;return rss("프로야구 경기 일정을 확인했어요");
  });
  const tasks=Array.from({length:8},()=>searchX("야구",now,false,{...env}));
  await started.promise;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fn.mock.callCount(),1);
  release.resolve();
  const out=await Promise.all(tasks);
  for(const r of out){assert.equal(r.status,"ok");assert.equal(r.items.length,1);}
  assert.equal(fn.mock.callCount(),1);assert.equal(service.inFlight.size,0);
  assert.doesNotMatch(JSON.stringify([...map]),/야구|google\.com|AAAAAAA|스포츠|%EC|프로/);
  await searchX("야구",now,false,env);assert.equal(fn.mock.callCount(),2);
});
test("동일 원본을 공유해도 아침판과 즉시 조회 각각의 기준 시각을 지킨다",async t=>{
  freeze(t);const {env}=make(t);
  const req=t.mock.method(globalThis,"fetch",async()=>rss("새 야구 일정 발표입니다"));
  // A new minute boundary need not separate two upstream calls.
  const [a,b]=await Promise.all([searchX("야구",now,false,env,true),searchX("야구",new Date(T-10000),false,env,true)]);
  assert.equal(a.items.length,1);assert.equal(b.items.length,1);assert.equal(req.mock.callCount(),1);
  const [early,late]=await Promise.all([searchX("야구",new Date(T-151000),false,env,true),
    searchX("야구",new Date(T-149000),false,env,true)]);
  assert.equal(early.items.length,0);assert.equal(late.items.length,1);assert.equal(req.mock.callCount(),2);
});
test("같은 공식 기관 피드에 대한 동시 요청과 같은 검색어의 동시 요청을 각각 합친다",async t=>{
  freeze(t);const {env}=make(t),hosts=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const host=new URL(url).hostname;hosts.push(host);
    await new Promise(resolve=>setImmediate(resolve));
    if(host==="news.google.com")return rss("반도체 분야 최신 소식",false);
    return rss();
  });
  const res=await Promise.all([1,2,3].map(()=>personalSearch(null,"반도체",now,{services:env})));
  assert.equal(res[0].items[0].source,"뉴스");assert.deepEqual(hosts.sort(),["news.google.com","news.samsung.com"]);
});
test("429 대기를 X와 뉴스가 공유하고 재시작 후에도 유지하며 한 요청으로 정상 복구한다",async t=>{
  freeze(t);const {env,map}=make(t);let run=0;
  t.mock.method(globalThis,"fetch",async url=>{
    if(new URL(url).hostname==="www.bing.com")return rss("민간 우주 탐사 임무",false);
    run++;
    if(run===1)return new Response("",{status:429,headers:{"Retry-After":"115"}});
    return rss("우주 발사 실험을 성공했습니다");
  });
  const first=await searchX("우주",now,false,env,true);
  assert.equal(first.reason,"RSS HTTP 429");assert.equal(Date.parse(first.retryAt),T+115000);
  const alt=await searchNews("우주",now,1,env);assert.equal(alt.provider,"Bing 뉴스");
  const rebooted=make(t,{},map);
  t.mock.timers.setTime(T+114999);
  const wait=await searchX("지진",new Date(),false,rebooted.env,true);assert.equal(wait.deferred,true);assert.equal(run,1);
  t.mock.timers.setTime(T+115000);
  const [a,b]=await Promise.all([searchX("우주",new Date(),false,rebooted.env,true),searchX("우주",new Date(),false,rebooted.env,true)]);
  assert.equal(a.status,"ok");assert.equal(b.status,"ok");assert.equal(run,2);
  const [google]=await relayHealth(rebooted.env);
  assert.equal(google.status,"ok");assert.equal(google.retryAt,null);assert(google.failedAt);
});
test("503 Retry-After 날짜, 두 번째 실패 대기와 단일 재개 요청",async t=>{
  freeze(t);const {env}=make(t),release=defer(),start=defer();
  const req=t.mock.method(globalThis,"fetch",async()=>{
    if(req.mock.callCount()===0)return new Response("",{status:503,headers:{"Retry-After":new Date(T+30000).toUTCString()}});
    start.resolve();await release.promise;return new Response("",{status:503});
  });
  const first=await searchX("증시",now,false,env,true);
  assert.equal(first.reason,"RSS HTTP 503");assert.equal(req.mock.callCount(),1);assert.equal(Date.parse(first.retryAt),T+30000);
  t.mock.timers.setTime(T+30000);
  const check=searchX("야구",new Date(),false,env,true);await start.promise;
  const other=await searchX("축구",new Date(),false,env,true);assert(other.deferred);
  release.resolve();const end=await check;
  assert.equal(Date.parse(end.retryAt),T+70000);assert.equal(req.mock.callCount(),2);
});
test("이미 실행 중이던 요청이 늦게 성공해도 새 429 대기 시간이 사라지지 않는다",async t=>{
  freeze(t);const {env}=make(t),release=defer(),started=defer();
  const req=t.mock.method(globalThis,"fetch",async url=>{
    if(new URL(url).searchParams.get("q")==="slow"){started.resolve();await release.promise;return rss();}
    return new Response("",{status:429,headers:{"Retry-After":"180"}});
  });
  const slow=readSearch(env,sample("slow"),5000);await started.promise;
  await assert.rejects(readSearch(env,sample("new"),4000),/429/);
  release.resolve();await slow;
  await assert.rejects(readSearch(env,sample("next"),4000),err=>err.until===T+180000&&err.blocked);
  assert.equal(req.mock.callCount(),2);
});
test("여러 키워드가 동시에 들어와도 Google 동시 요청은 2개를 넘지 않는다",async t=>{
  const {env}=make(t);let active=0,max=0;
  const f=t.mock.method(globalThis,"fetch",async()=>{
    active++;max=Math.max(active,max);await new Promise(resolve=>setTimeout(resolve,10));active--;return rss();
  });
  await Promise.all(Array.from({length:8},(_,i)=>readSearch(env,sample("단어"+i),6000)));
  assert.equal(max,2);assert.equal(f.mock.callCount(),8);
});
test("HTML 오류 페이지와 비정상 응답은 정상 0건으로 기록하지 않는다",async t=>{
  freeze(t);
  for(const reply of [new Response("<html>잠시 뒤 시도</html>"),Response.json({error:"no"}),new Response("<rss><channel><item>bad</channel></rss>")]){
    const {env}=make(t);const f=t.mock.method(globalThis,"fetch",async()=>reply);
    await assert.rejects(readSearch(env,sample("광고"),3000),/format/);
    const [g]=await relayHealth(env);assert.equal(g.status,"waiting");assert.equal(g.last,null);assert.equal(g.reason,"format");
    f.mock.restore();
  }
});
test("API HUB의 고정 뉴스 경로에만 키가 전달되고 네이버가 정한 원문과 순서를 유지한다",async t=>{
  freeze(t);const {env,map,service}=make(t,keyPair);
  for(const pair of [{},{...keyPair,NAVER_CLIENT_ID:null},{...keyPair,NAVER_CLIENT_SECRET:""},{...keyPair,NAVER_CLIENT_SECRET:"bad\nheader"}])assert.equal(naverReady(pair),false);
  const visited=[];
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    const u=new URL(url);visited.push(u.hostname);
    assert.equal(opts.redirect,"manual");assert.equal(opts.credentials,"omit");
    assert.equal(opts.headers["X-NCP-APIGW-API-KEY-ID"],keyPair.NAVER_CLIENT_ID);
    assert.equal(opts.headers["X-NCP-APIGW-API-KEY"],keyPair.NAVER_CLIENT_SECRET);
    assert.equal(u.origin,"https://naverapihub.apigw.ntruss.com");assert.equal(u.pathname,"/search/v1/news");
    assert.deepEqual(Object.fromEntries(u.searchParams),{query:"배구",display:"10",start:"1",sort:"sim",format:"json"});
    const item={title:"<b>배구</b> &amp; 리그",description:"<b>오늘</b> 발표",originallink:"https://www.paper.co.kr/story/42?no=73",pubDate:new Date(T-90000000).toUTCString()};
    return Response.json({items:[item,item,{...item,originallink:"http://news.co.kr/a",title:"경기 안내",pubDate:now.toUTCString(),link:"https://n.news.naver.com/mnews/article/123/44444"}]});
  });
  const result=await naverItems(env,"배구");
  assert.equal(result.provider,"네이버 뉴스");assert.equal(result.items.length,3);
  assert.deepEqual(result.items.map(x=>x.title),["배구 & 리그","배구 & 리그","경기 안내"]);
  assert.equal(result.items[0].url,"https://www.paper.co.kr/story/42?no=73");
  assert.equal(result.items[2].url,"https://n.news.naver.com/mnews/article/123/44444");
  assert.equal(result.items[2].source,"news.co.kr");
  assert.deepEqual(visited,["naverapihub.apigw.ntruss.com"]);
  assert.doesNotMatch(JSON.stringify([result,[...map],await relayHealth(env)]),/example-hidden|example-id/);
  assert.doesNotMatch(JSON.stringify([...map]),/배구|paper\.co|EC%|search\/v1/);
  for(const url of ["https://example.org/search/v1/news","https://openapi.naver.com/v1/search/news.json","https://naverapihub.apigw.ntruss.com/redirect","https://user@naverapihub.apigw.ntruss.com/search/v1/news"]){
    const r=await service.fetch(new Request("https://relay.internal/read",{method:"POST",body:JSON.stringify({url,kind:"naver",timeout:2500,end:T+4000})}));
    assert.equal(r.status,400);
  }
  assert.equal(visited.length,1);
});
test("네이버 키가 없어도 국내 검색을 유지하고 키를 연결해도 일반 검색과 개인 아침판에 섞지 않는다",async t=>{
  freeze(t);
  const hosts=[];
  t.mock.method(globalThis,"fetch",async(url,o)=>{
    const host=new URL(url).hostname;hosts.push(host);
    assert(!o.headers["X-NCP-APIGW-API-KEY"]);
    if(host==="www.bing.com")return rss("증시 상승 전망입니다",false);
    return new Response("",{status:503});
  });
  const a=make(t),b=make(t,keyPair);
  await assert.rejects(naverItems(a.env,"증시"),/unconfigured/);
  for(const {env} of [a,b])assert.equal((await searchNews("증시",now,1,env)).provider,"Bing 뉴스");
  assert.deepEqual(hosts,["news.google.com","www.bing.com","news.google.com","www.bing.com"]);
  assert.equal((await relayHealth(a.env)).some(x=>x.name==="네이버 뉴스"),false);
});
test("공개 색인의 대기가 끝나도 우선 정상 검색처에 자료가 있으면 뉴스는 복구 확인을 기다리지 않는다",async t=>{
  freeze(t);
  const {env}=make(t);
  const hosts=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const host=new URL(url).hostname;
    hosts.push(host);
    if(host==="www.bing.com")return rss("삼성 프로농구 경기",false);
    if(hosts.length===1)return new Response(null,{status:503,headers:{"retry-after":"45"}});
    return rss("삼성 프로농구 경기 일정 공개");
  });
  const first=await searchX("삼성",now,false,env,true);
  assert.equal(first.reason,"RSS HTTP 503");
  const during=await searchNews("삼성",now,1,env);
  assert.equal(during.provider,"Bing 뉴스");
  assert.equal(during.status,"partial");assert.equal(during.retryAt,first.retryAt);
  t.mock.timers.setTime(T+45001);
  const next=await searchNews("삼성",new Date(),1,env);
  assert.equal(next.provider,"Bing 뉴스");assert.equal(next.status,"ok");
  assert.deepEqual(hosts,["news.google.com","www.bing.com","www.bing.com"]);
  assert.equal((await relayHealth(env))[0].status,"retry");
  const another=await searchX("삼성",new Date(),false,env,true);
  assert.equal(another.status,"ok");
  assert.equal((await relayHealth(env))[0].status,"ok");
});

test("대기 종료 뒤 대체 검색처에 결과가 없으면 뉴스도 한 번 복구를 확인하고 국내 결과를 돌려준다",async t=>{
  freeze(t);
  const {env}=make(t),hosts=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const host=new URL(url).hostname;
    hosts.push(host);
    if(hosts.length===1)return new Response(null,{status:429});
    return host==="www.bing.com"?rss():rss("코스피 시황 발표",false);
  });
  assert.equal((await searchX("코스피",now,false,env,true)).reason,"RSS HTTP 429");
  t.mock.timers.setTime(T+61000);
  const found=await searchNews("코스피",new Date(),1,env);
  assert.equal(found.provider,"Google 뉴스");assert.equal(found.status,"ok");
  assert.deepEqual(hosts,["news.google.com","www.bing.com","news.google.com"]);
  assert.equal((await relayHealth(env))[0].status,"ok");
});

test("Google 대기 중 별도 네이버 뉴스 조회가 정상 작동하고 두 서비스의 대기가 섞이지 않는다",async t=>{
  freeze(t);const {env}=make(t,keyPair),hosts=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const host=new URL(url).hostname;hosts.push(host);
    if(host==="naverapihub.apigw.ntruss.com")return Response.json({items:[{title:"경제 포럼 개막",originallink:"https://news.example.org/view/1",pubDate:now.toUTCString()}]});
    return new Response(null,{status:503,headers:{"retry-after":"45"}});
  });
  const first=await searchX("시장",now,false,env,true);
  const next=await naverItems(env,"경제");
  assert.equal(next.provider,"네이버 뉴스");assert.equal(next.items.length,1);
  const states=await relayHealth(env);
  assert.equal(states[0].retryAt,first.retryAt);
  assert.equal(states.find(s=>s.name==="네이버 뉴스").status,"ok");
  assert.deepEqual(hosts,["news.google.com","naverapihub.apigw.ntruss.com"]);
});
const nreq=(body,m="application/json")=>new Request("https://test.example.org/api/now/naver",{method:"POST",body:JSON.stringify(body),headers:{"content-type":m}});
test("동의하지 않은 조회나 개인정보, URL, 여러 주제를 네이버로 전달하지 않는다",async t=>{
  freeze(t);const {env}=make(t,keyPair);
  const net=t.mock.method(globalThis,"fetch",async()=>Response.json({items:[]}));
  for(const data of [{keyword:"증시"},{consent:false,keyword:"증시"},{consent:true,keyword:"증시",url:"https://example.org/"},
    ...["010-1234-1234","http://example.org","a@example.org","서울,부산","서울\n부산","시험".repeat(22)].map(keyword=>({keyword,consent:true}))]){
    const response=await naverReader(nreq(data),env);assert.equal(response.status,400);
  }
  const grant={keyword:"증시",consent:true};
  assert.equal((await naverReader(nreq(grant,"text/plain"),env)).status,415);
  assert.equal((await naverReader(nreq(grant),{})).status,503);
  assert.equal(net.mock.callCount(),0);
  const response=await naverReader(nreq(grant),env);assert.match(response.headers.get("cache-control"),/no-store/);
  assert.deepEqual((await response.json()).items,[]);assert.equal(net.mock.callCount(),1);
});
test("네이버가 429를 반환하면 같은 요청은 하나로 모으고 허용된 시간 이후 다시 확인한다",async t=>{
  freeze(t);const {env}=make(t,keyPair);let n=0;
  t.mock.method(globalThis,"fetch",async()=>{
    ++n;
    if(n===1)return new Response(null,{status:429,headers:{"Retry-After":"85"}});
    return Response.json({items:[]});
  });
  const query=async()=>await (await naverReader(nreq({keyword:"야구",consent:true}),env)).json();
  const calls=await Promise.all(Array.from({length:5},query));assert.equal(n,1);
  assert(calls.every(c=>c.unavailable&&Date.parse(c.retryAt)===T+85000));
  assert((await query()).unavailable);assert.equal(n,1);
  t.mock.timers.setTime(T+86000);assert.deepEqual((await query()).items,[]);assert.equal(n,2);
});
test("원문 검증 실패와 네이버 계정 오류를 빈 검색 결과로 속이거나 다른 자료에 섞지 않는다",async t=>{
  freeze(t);
  for(const value of [{title:"기사 내용",originallink:"javascript:alert(1)"},{title:"<img onerror=alert(1)>",originallink:"https://news.co.kr/story/1"},
      {title:"안내",originallink:"http://127.0.0.1",link:"https://test.invalid/unwanted"},null]){
    const {env}=make(t,keyPair);
    const fn=t.mock.method(globalThis,"fetch",async()=>value?Response.json({items:[value]}):new Response("fixture example-hidden",{status:401}));
    const response=await naverReader(nreq({keyword:"우주",consent:true}),env);
    const data=await response.json();assert.equal(data.unavailable,true);assert.doesNotMatch(JSON.stringify(data),/example-hidden|javascript:|onerror|127\.0/);
    assert.equal(fn.mock.callCount(),1);fn.mock.restore();
  }
});
test("서로 다른 검색처의 대기가 겹치면 먼저 조회 가능한 곳의 시각과 사유를 안내한다",async t=>{
  freeze(t);const {env}=make(t),hosts=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const h=new URL(url).hostname;hosts.push(h);
    if(h==="news.google.com")return new Response(null,{status:429,headers:{"Retry-After":"180"}});
    if(hosts.length===2)return new Response(null,{status:503,headers:{"Retry-After":"40"}});
    return rss("여자 프로배구 경기",false);
  });
  const a=await personalSearch(null,"배구",now,{services:env});
  assert.equal(a.status,"error");
  assert.equal(a.retryAt,new Date(T+40000).toISOString());
  assert.equal(a.retryProvider,"Bing 뉴스");assert.equal(a.reason,"RSS HTTP 503");
  t.mock.timers.setTime(T+41000);
  const b=await personalSearch(null,"배구",new Date(),{services:env});
  assert.equal(b.items.length,1);assert.equal(b.retryProvider,"Google 뉴스");
  assert.equal(b.retryAt,new Date(T+180000).toISOString());assert.equal(b.reason,"RSS HTTP 429");
  assert.deepEqual(hosts,["news.google.com","www.bing.com","www.bing.com"]);
});

test("뉴스 API의 HTTP 전용 원문과 문제가 있는 주소가 섞여도 나머지 기사와 원래 순서를 보존한다",async t=>{
  freeze(t);
  const {env}=make(t,keyPair),article="http://www.paper.co.kr/news/articleView.html?idxno=45678";
  const seen=[];
  t.mock.method(globalThis,"fetch",async url=>{
    seen.push(new URL(url).host);
    return Response.json({items:[
      {title:"공개 기사",originallink:article,link:article},
      {title:"보이지 않는 기사",originallink:"http://127.0.0.1/article/4"},
      {title:"해외 기사",originallink:"https://paper.org/article/45",link:"https://n.news.naver.com/article/111/22222"},
      {title:"허용하지 않는 포트",originallink:"http://example.org:443/article/78"},
      {title:"다른 주소로 이동하지 않음",originallink:"https://paper.org/story#secret"},
      {title:"재사용하지 않음",originallink:"http://user@paper.org/article"},
    ]});
  });
  const out=await naverItems(env,"기술");
  assert.equal(out.items.length,6);
  assert.equal(out.items[0].url,article);assert.equal(out.items[0].source,"www.paper.co.kr");
  assert.equal(out.items[2].title,"해외 기사");
  assert.equal(out.items[2].naverUrl,"https://n.news.naver.com/article/111/22222");
  for(const i of [1,3,4,5])assert.deepEqual(out.items[i],{unavailable:true});
  assert.deepEqual(seen,["naverapihub.apigw.ntruss.com"]);
});

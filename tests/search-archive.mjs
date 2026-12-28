import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {StrictD1} from "../test/strict-d1.mjs";
import {catalogMatches,xResult,refreshCatalog,refreshIndex} from "../src/x-posts.js";
import {bulletinMatches,refreshNews,bulletinHealth} from "../src/news-catalog.js";
import {publicIssues,retryPublicIndex} from "../src/issue-feed.js";
import {personalSearch} from "../src/personal.js";
import {failureKey,recordFailure} from "../src/search-health.js";
import worker from "../src/worker.js";

const T=Date.parse("2026-12-25T06:51:00Z"),at=new Date(T),DAY=86400000;
function start(t){
  t.mock.timers.enable({apis:["Date"],now:T});
  const db=new StrictD1();
  db.applySchema(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
  t.after(()=>db.close());
  return {db,env:{DB:db,ISSUE_ARCHIVE:"1"}};
}
const pub=(title="오늘 열린 프로배구 우승 경기",id=1,age=60000,link="https://www.yna.co.kr/view/AKR"+id)=>'<item><title>'+title+'</title><link>'+link+
  '</link><pubDate>'+new Date(T-age).toUTCString()+'</pubDate><description>노출 금지 설명</description></item>';
const x=(title,i=1,ms=60000)=>'<item><title>'+title+'</title><source url="https://x.com">X</source><link>https://news.google.com/rss/articles/ABCDEF0000'+i+
  '</link><pubDate>'+new Date(T-ms).toUTCString()+'</pubDate></item>';
const feed=(...entries)=>new Response("<rss><channel><title>공개 자료</title>"+entries.join("")+"</channel></rss>",{headers:{"content-type":"application/rss+xml"}});
const block=()=>new Response("",{status:429,headers:{"Retry-After":"90"}});
const schedule=async env=>{
  const tasks=[];
  await worker.scheduled({cron:"test"},env,{waitUntil:q=>tasks.push(q)});
  await Promise.all(tasks);
};
test("선제 수집한 X 글을 즉시 조회한다. 반복 조회와 다른 사용자에게 외부 요청과 개인 저장이 없다",async t=>{
  const {db,env}=start(t);let mode="good";
  const net=t.mock.method(globalThis,"fetch",async url=>{
    if(String(url).includes("hn.algolia.com"))return Response.json({hits:[]});
    return mode==="good"?feed(x("여자 프로배구 우승 기록입니다"),x("한국 프로배구 경기 일정 변경",2),
      x("배구대표팀 해외 리그에서 활약",3),x("기한이 지난 프로배구 경기",4,DAY),x("프로배구 미래 경기",5,-1000)):
      mode==="down"?block():feed();
  });
  assert.equal(await refreshCatalog(db,at,env,0),true);
  const prior=await db.prepare("SELECT * FROM meta").all();
  mode="down";
  const out=await Promise.all([1,2,3].map(()=>xResult("프로배구",at,{...env})));
  for(const r of out){assert.equal(r.mode,"archive");assert.equal(r.status,"ok");assert.equal(r.items.length,2);}
  assert.equal(net.mock.callCount(),1);
  const tried=await xResult("프로배구",at,env,true);assert.equal(tried.status,"partial");assert.equal(tried.mode,"archive");assert.equal(tried.items.length,2);
  mode="empty";
  const zero=await xResult("프로배구",at,env,true);assert.equal(zero.status,"empty");assert.equal(zero.items.length,0);
  assert.deepEqual((await db.prepare("SELECT * FROM meta").all()).results,prior.results);
});
test("분야별 수집이 실패해도 마지막 성공 자료를 읽고 실제 시각과 장애를 함께 표시한다",async t=>{
  const {db,env}=start(t);let mode=1;
  t.mock.method(globalThis,"fetch",async()=>mode?feed(x("여자 프로농구 경기 소식입니다"),x("오늘 열린 프로농구 경기",2)):block());
  await refreshCatalog(db,at,env,0);
  mode=0;t.mock.timers.setTime(T+3600000);const next=new Date();
  assert.equal(await refreshCatalog(db,next,env,0),false);
  const board=await publicIssues(db,next,env),sports=board.searchSources.find(v=>v.name==="X · 스포츠");
  assert.equal(sports.checked,next.toISOString());assert.equal(sports.last,at.toISOString());assert.equal(sports.status,"error");
  assert.equal((await xResult("프로농구",next,env)).status,"partial");
  assert.equal((await catalogMatches(db,"프로농구",next)).items.length,2);
  assert.equal(board.items.length,0);
  mode=1;t.mock.timers.setTime(T+3700000);
  await refreshCatalog(db,new Date(),env,0);
  assert.equal((await publicIssues(db,new Date(),env)).searchSources.find(v=>v.name==="X · 스포츠").status,"ok");
});
test("기본 X 수집 실패는 최신 성공 시각을 덮어쓰지 않으며 정상 0건으로 회복한다",async t=>{
  const {db,env}=start(t);let mode=0;
  const net=t.mock.method(globalThis,"fetch",async()=>mode===0?feed(x("우주 탐사선 발사 관련 소식입니다")):mode===1?block():feed());
  assert.equal(await refreshIndex(db,"우주",at,env),true);
  t.mock.timers.setTime(T+120000);mode=1;const next=new Date();
  assert.equal(await refreshIndex(db,"우주",next,env),false);
  const board=await publicIssues(db,next,env),row=board.sources.find(v=>v.name==="X · 우주");
  assert.equal(row.status,"error");assert.equal(row.reason,"RSS HTTP 429");assert.equal(row.checked,next.toISOString());
  assert.equal(row.last,at.toISOString());assert.equal(board.items[0].health,"error");
  const cached=await xResult("우주",next,env);assert.equal(cached.mode,"archive");assert.equal(cached.status,"partial");assert.equal(net.mock.callCount(),2);
  t.mock.timers.setTime(T+240000);mode=2;
  await refreshIndex(db,"우주",new Date(),env);
  const restored=await publicIssues(db,new Date(),env);
  assert.equal(restored.sources.find(v=>v.name==="X · 우주").status,"ok");assert.equal(restored.items.length,1);
  assert.equal((await xResult("우주",new Date(),env,true)).status,"empty");
});
test("대기 중인 서비스는 중복 갱신을 시작하지 않고 건너뛴 시각을 실수로 최근 시도에 기록하지 않는다",async t=>{
  const {db,env}=start(t);
  const until=new Date(T+600000).toISOString();
  await recordFailure(db,"reader-x-v1:0",{reason:"RSS HTTP 429",retryAt:until},at);
  t.mock.timers.setTime(T+1000);
  await recordFailure(db,"reader-x-v1:0",{reason:"RSS HTTP 429",retryAt:until,deferred:true},new Date());
  const net=t.mock.method(globalThis,"fetch",async()=>feed());
  assert.equal((await retryPublicIndex(db,0,new Date(),env)).state,"waiting");assert.equal(net.mock.callCount(),0);
  const board=await publicIssues(db,new Date(),env),row=board.sources.find(v=>v.name==="X · 우주");
  assert.equal(row.status,"waiting");assert.equal(row.checked,at.toISOString());assert.equal(row.last,null);
  assert.throws(()=>failureKey("custom search"));
});
test("선제 수집한 국내 뉴스는 출처·날짜·중복을 검사하며, 충분하면 검색처를 호출하지 않는다",async t=>{
  const {db,env}=start(t);
  const ext=t.mock.method(globalThis,"fetch",async()=>feed(pub(),pub("배구 프로팀 결승전 결과",2,150000),pub("배구 감독 선임 발표",3,300000),
      pub("배구 소식 제목만 비슷",4,120000,"https://news.example.org/else"),
      pub("배구 어제 기사입니다",5,DAY+1),pub("배구 내일 뉴스입니다",6,-120000),
      pub("오늘 열린 프로배구 우승 경기",7,600000)));
  await refreshNews(db,0,at);
  const initial=await db.prepare("SELECT * FROM meta").all();
  assert.doesNotMatch(JSON.stringify(initial),/노출 금지|다른 주소|비슷/);
  const result=await personalSearch(null,"배구",at,{services:env});
  assert.equal(result.mode,"archive");assert.equal(ext.mock.callCount(),1);
  assert.equal(result.items.length,3);assert(result.items.every(i=>i.source==="연합뉴스"&&i.provider==="국내 언론사 RSS"));
  assert.equal((await bulletinMatches(db,"배구 감독",at)).items.length,1);
  assert.equal(await bulletinMatches(db,"무관",at),null);
  assert.equal((await publicIssues(db,at,env)).items.length,0);
  assert.deepEqual((await db.prepare("SELECT * FROM meta").all()).results,initial.results);
  t.mock.timers.setTime(T+DAY);assert.equal(await bulletinMatches(db,"배구",new Date()),null);
});
test("언론사와 일반 검색이 모두 끊겨도 유효한 자료가 남으며 실패한 시각이 별도 기록된다",async t=>{
  const {db,env}=start(t);let blocked=false;
  t.mock.method(globalThis,"fetch",async()=>blocked?block():feed(pub()));
  await refreshNews(db,0,at);blocked=true;t.mock.timers.setTime(T+1800000);
  assert.equal(await refreshNews(db,0,new Date()),false);
  const [publisher]=await bulletinHealth(db,new Date());assert.equal(publisher.status,"error");
  assert.equal(publisher.last,at.toISOString());assert.equal(publisher.checked,new Date().toISOString());
  const result=await personalSearch(null,"배구",new Date(),{services:env,retry:true});
  assert.equal(result.mode,"archive");assert.equal(result.status,"partial");assert.equal(result.items.length,1);
});
test("기존 예약 시각에만 국내 기사와 X 분야를 읽고 Solar 요청 없이 공개 상태에 반영한다",async t=>{
  const {db,env}=start(t);const hosts=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const host=new URL(url).hostname;hosts.push(host);
    if(host==="www.yna.co.kr")return feed(pub("오늘 열린 프로배구 우승 경기",1,3600000));
    if(host==="news.google.com")return feed(x("오늘의 환율과 한국시장 요약",1,3600000));
    return feed();
  });
  t.mock.timers.setTime(Date.parse("2026-12-25T06:00:00.000Z"));await schedule(env);
  t.mock.timers.setTime(Date.parse("2026-12-25T06:08:00.000Z"));await schedule(env);
  const board=await publicIssues(db,new Date(),env);
  assert.equal(board.searchSources.find(v=>v.name==="연합뉴스 · 종합").status,"ok");
  assert.equal(board.searchSources.find(v=>v.name==="X · 경제").status,"ok");
  assert.equal((await bulletinMatches(db,"배구",new Date())).items.length,1);
  assert.equal((await catalogMatches(db,"환율",new Date())).items.length,1);
  assert(!hosts.includes("api.upstage.ai"));
});


test("다른 주제의 실패로 공용 대기 시간이 연장되면 보드와 조회가 같은 시각을 안내하며 기존 성공 시각은 유지한다",async t=>{
  const {db,env}=start(t);
  t.mock.method(globalThis,"fetch",async ()=>feed(x("우주 로켓 탐사 실험 성공",1),x("오늘 프로농구 경기 결과",2),x("프로농구 우승 소식 확인",3)));
  await refreshIndex(db,"우주",at,env);
  await refreshCatalog(db,at,env,0);
  const tried=new Date(T+22000),until=new Date(T+500000).toISOString();
  t.mock.timers.setTime(T+180000);
  for(const id of ["reader-x-v1:0","reader-x-catalog:v1:0"]){
    await recordFailure(db,id,{reason:"RSS HTTP 503",retryAt:new Date(T+90000).toISOString()},tried);
  }
  const health={name:"Google 뉴스 · X 색인",status:"waiting",reason:"timeout",retryAt:until};
  env.SEARCH_RELAY={idFromName:n=>n,get:()=>({fetch:async url=>{
    assert.equal(url,"https://relay.internal/health");
    return Response.json([{name:"Bing 뉴스",status:"ok"},health]);
  }})};
  const board=await publicIssues(db,new Date(),env);
  for(const v of [board.sources.find(s=>s.name==="X · 우주"),board.searchSources.find(s=>s.name==="X · 스포츠")]){
    assert.equal(v.status,"waiting");assert.equal(v.retryAt,until);assert.equal(v.reason,"timeout");
    assert.equal(v.checked,tried.toISOString());assert.equal(v.last,at.toISOString());
  }
  for(const term of ["우주","프로농구"]){
    const entry=await xResult(term,new Date(),env);
    assert.equal(entry.status,"partial");assert.equal(entry.reason,"timeout");
    assert.equal(entry.indexAt,at.toISOString());assert.equal(entry.retryAt,until);
  }
  assert.equal(board.sources.find(s=>s.name==="X · 지진").status,"pending");
});

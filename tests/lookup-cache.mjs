import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { lookupCacheScript } from "../src/lookup-cache.js";

function simulate() {
  const session=new Map();
  let when=Date.parse("2026-12-24T03:40:00Z");
  let calls=0, size=10, broken=false;
  const post=async(_path,payload)=>{
    calls++;
    if(broken) throw Error("offline");
    return {status:"ok",keyword:payload.keyword,items:Array.from({length:size},(_,i)=>({title:payload.keyword+" "+i})),
      asOf:payload.asOf || new Date(when).toISOString()};
  };
  const load=(store=session)=>vm.runInNewContext(lookupCacheScript+";lookupWithCache",{
    Date:class extends Date{static now(){return when}},
    sessionStorage:{getItem:k=>store.get(k), setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
  });
  let use=load();
  return { query:(opts={},path="/api/now/search")=>use(post,path,{keyword:"증시",...opts}),
    get count(){return calls},size:n=>size=n,fail:()=>broken=true,
    advance:delta=>when+=delta,reload:()=>use=load(),other:()=>use=load(new Map()) };
}

test("10건 → 2건 피드를 재생할 때 같은 탭·재접속은 5분간 안정적이고, 새로 찾기는 다시 조회한다",async()=>{
  const s=simulate();
  const first=await s.query();
  s.size(2);
  s.advance(61000);
  s.reload();
  const again=await s.query();
  assert.equal(again.cached,true);
  assert.equal(again.asOf,first.asOf);
  assert.equal(again.items.length,10);
  assert.equal(s.count,1);
  assert.equal((await s.query({retry:true})).items.length,2);
  assert.equal(s.count,2);
  s.size(9);s.advance(299999);
  assert.equal((await s.query()).items.length,2);
  s.advance(1);
  assert.equal((await s.query()).items.length,9);
});
test("별도 탭·기사 기준일·키워드·관리자 결과를 섞지 않는다",async()=>{
  const s=simulate();
  await s.query();s.size(2);
  assert.equal((await s.query({daily:true,day:"2026-12-23"})).items.length,2);
  s.size(4);
  assert.equal((await s.query({daily:true,day:"2026-12-24"})).items.length,4);
  assert.equal((await s.query({keyword:"야구"})).items.length,4);
  assert.equal((await s.query({},"/api/admin/now/search")).items.length,4);
  assert.equal((await s.query()).items.length,10);
  s.other();
  assert.equal((await s.query()).items.length,4);
});
test("재조회 실패 시 저장 결과와 시각을 보존하며 5분이 지난 뒤에는 만료한다",async()=>{
  const s=simulate();
  const initial=await s.query();
  s.advance(299999);s.fail();
  const fallback=await s.query({retry:true});
  assert.equal(fallback.status,"partial");
  assert.equal(fallback.cached,true);
  assert.equal(fallback.asOf,initial.asOf);
  assert.equal(fallback.items.length,10);
  s.advance(1);
  await assert.rejects(s.query(),/offline/);
});
test("X 새 검색 실패 시 최근 24시간 자료만 남기고 성공 0건 또는 다음 아침판에는 대체하지 않는다",async()=>{
  const session=new Map();
  let now=Date.parse("2026-12-24T04:10:00Z"),mode="ok",calls=0;
  const load=()=>vm.runInNewContext(lookupCacheScript+";lookupWithCache",{
    Date:class extends Date{static now(){return now;}},
    sessionStorage:{getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)}
  });
  const post=async()=>{calls++;
    if(mode==="down")throw Error("offline");
    return {status:mode,items:mode==="empty"?[]:[1,2].map(i=>({kind:"x",title:"우주"+i,publishedAt:new Date(now-(i===2?86300000:80000)).toISOString()})),asOf:new Date(now).toISOString()};
  };
  const ask=(day)=>load()(post,"/api/now/x",{keyword:"우주",daily:!!day,day,asOf:new Date(now).toISOString()});
  assert.equal((await ask()).items.length,2);
  mode="down";now+=301000;
  const fallback=await ask();assert.equal(fallback.status,"partial");assert.equal(fallback.items.length,1);assert.ok(fallback.cached);
  assert.equal(calls,2);await assert.rejects(ask("2026-12-24"),/offline/);
  now+=86400000;await assert.rejects(ask(),/offline/);
  mode="ok";await ask();now+=301000;mode="empty";assert.equal((await ask()).items.length,0);
  mode="down";await assert.rejects(ask(),/offline/);
});

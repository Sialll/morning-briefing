import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {StrictD1} from "../test/strict-d1.mjs";
import {publicIssues} from "../src/issue-feed.js";
import {indexRecord} from "../src/x-posts.js";
import {destination,resolvePublicLinks} from "../src/x-destination.js";
import {SIGNAL_KEY,verifyStatus,metrics,updateSignals,decodeSignals,attachCounts,popularFirst,claimSlot,spareBrowser,rankedSearch,refreshSignals} from "../src/x-signals.js";
const at=new Date("2026-12-24T16:55:09+09:00"),posted=new Date(+at-809000);
const id="2135954947086938505";
const link="https://x.com/example/status/"+id;
const address="https://news.google.com/rss/articles/AAAAAAAAAAAAAAAAAAAA?oc=5";
const post={kind:"x",source:"X",title:"우주 탐사선의 발사 결과를 공개합니다",provider:"Google 공개 색인",url:address,publishedAt:posted.toISOString()};
function sample(changes={}){
  return {code:200,status:{url:link,author:{screen_name:"example"},id,text:post.title+" #연구",views:500,likes:29,reposts:3,created_timestamp:(+posted)/1000,...changes}};
}
const metric=(values={})=>metrics({at:at.toISOString(),likes:0,reposts:0,views:0,...values},at);
function setup(t){
 const db=new StrictD1();
 db.applySchema(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
 t.after(()=>db.close());return db;
}
async function insert(db,row){
 await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?)").bind(row.key,row.value,row.stamp).run();
}
test("조회 0과 미제공은 구분하며 잘못된 수치나 오래된 측정값을 버린다",()=>{
 assert.equal(metric().score,0);
 assert.equal(metric({views:undefined}).views,null);
 assert.equal(metric({views:-3,likes:"1"}),undefined);
 assert.equal(metric({views:null,likes:null,reposts:800}),undefined);
 assert.equal(metric({likes:0.5,reposts:Number.MAX_SAFE_INTEGER}).reposts,null);
 assert.equal(metric({at:new Date(+at+1).toISOString()}),undefined);
 assert.equal(metric({at:new Date(+at-10800001).toISOString()}),undefined);
});
test("좋아요, 조회, 재게시의 로그 가중치, 0건, 미확인 순서와 최신 동점 우선",()=>{
 const a=metric({likes:400}),b=metric({views:400}),c=metric({reposts:400});
 assert.ok(a.score>b.score&&b.score>c.score&&c.score>0);
 const items=[undefined,metric(),b,c,a].map((m,i)=>({...post,metrics:m,i})).sort(popularFirst);
 assert.deepEqual(items.map(x=>x.i),[4,2,3,1,0]);
 assert.ok(popularFirst({...post,metrics:a,publishedAt:at.toISOString()},{...post,metrics:a})<0);
});
test("X 원문 번호, 계정, 본문과 게시 시각이 함께 맞아야 수치를 연결한다",()=>{
 const found=verifyStatus(post,link,sample(),at);
 assert.equal(found.counts.likes,29);assert.equal(found.counts.reposts,3);
 for(const v of [{id:"000000000000"},{url:"https://elsewhere.org/u/status/"+id},{possibly_sensitive:true},
  {text:"다른 글입니다"},{author:{screen_name:"example",protected:true}},{author:{screen_name:"wrong"}},{created_timestamp:+posted/1000-1}]){
   assert.equal(verifyStatus(post,link,sample(v),at),undefined);
 }
 assert.equal(verifyStatus(post,link,{...sample(),code:403},at),undefined);
 assert.equal(verifyStatus(post,link.replace("example","other"),sample(),at),undefined);
});
test("Hacker News 공유 제목은 제목을 X 본문으로 간주하지 않고 링크 ID와 작성자를 확인한다",()=>{
 const hn={...post,provider:"Hacker News 공유 제목",url:link};
 assert.equal(verifyStatus(hn,link,sample({text:"내용이 다른 실제 글",created_timestamp:+posted/1000-1200}),at).counts.views,500);
 assert.equal(verifyStatus(hn,link,sample({id:"1111111111111"}),at),undefined);
});
test("색인 밖의 URL과 매개변수는 브라우저 실행 전에 거부한다",async()=>{
 for(const u of ["https://news.google.com/search?q=topic",address+"&next=abc",address.replace(".com/",".com.fake/"),link]){
  assert.equal(await destination(null,u),"");
  assert.equal((await resolvePublicLinks({},[u])).size,0);
 }
});
test("색인 페이지 이후 X로 향하는 요청을 열지 않고 정규 링크만 남긴다",async()=>{
 let handler,closed=0,accepted=0,blocked=0;
 const main={};
 const page={mainFrame:()=>main,setRequestInterception:async()=>{},on:(_,fn)=>{handler=fn;},close:async()=>{closed++;},
  goto:async u=>{
   for(const v of [u,link+"?s=20"])handler({url:()=>v,resourceType:()=>"document",frame:()=>main,isNavigationRequest:()=>true,
    continue:async()=>accepted++,abort:async()=>blocked++});
  }};
 assert.equal(await destination({newPage:async()=>page},address,150),link);
 assert.deepEqual([closed,accepted,blocked],[1,1,1]);
});
test("공개 색인 한 건과 검증된 반응만 API에 붙인다. 재조회에 외부 요청이 없다",async t=>{
 const db=setup(t);const row=indexRecord("우주",[post],at);await insert(db,row);
 let urls=[],statusUrls=[];
 const output=await updateSignals([post],new Map(),{},at,{
   resolve:async(_,list)=>{urls=list;return new Map([[address,link]]);},
   read:async url=>{statusUrls.push(url);return sample();}
 });
 assert.deepEqual(urls,[address]);assert.deepEqual(statusUrls,[link]);
 const payload=JSON.stringify(output);
 assert.doesNotMatch(payload,/#연구|screen_name|created_timestamp|possibly_sensitive/);
 await insert(db,{key:SIGNAL_KEY,value:payload,stamp:at.toISOString()});
 const net=t.mock.method(globalThis,"fetch",async()=>{throw Error("No fetch");});
 const data=await publicIssues(db,at);
 assert.equal(data.items.length,1);
 assert.equal(data.items[0].metrics.likes,29);assert.equal(data.items[0].url,link);
 assert.equal(net.mock.callCount(),0);
 const later=await publicIssues(db,new Date(+at+10800001));
 assert.equal(later.items[0].metrics,undefined);
 assert.equal(later.items[0].url,address);
});
test("공개 반응 수집은 고정 호스트에 번호만 전송하고 검색어, 쿠키와 인증값은 보내지 않는다",async t=>{
 const db=setup(t);
 await insert(db,indexRecord("우주",[{...post,originalUrl:link}],at));
 const env={DB:db,X_SIGNALS:"1",SOLAR_API_KEY:"must-not-send"};
 const requests=t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(url,"https://api.fxtwitter.com/2/status/"+id);
  assert.equal(options.redirect,"manual");assert.equal(options.credentials,"omit");
  assert.doesNotMatch(JSON.stringify(options),/must-not-send|우주|example|Authorization/);
  return Response.json(sample());
 });
 await refreshSignals(env,at);
 await refreshSignals(env,new Date(+at+600000));
 assert.equal(requests.mock.callCount(),1);
 assert.ok((await publicIssues(db,at)).items[0].metrics);
});
test("잠시 중단되면 최근 수치를 시각과 함께 유지하고 비공개나 삭제 응답은 즉시 제외한다",async()=>{
 const first=await updateSignals([{...post,originalUrl:link}],new Map(),null,at,{read:async()=>sample()});
 const next=new Date(+at+3600000);
 const old=decodeSignals(JSON.stringify(first),next);
 const failed=await updateSignals([post],old,null,next,{read:async()=>{throw Error("down");}});
 assert.deepEqual(failed[0].counts,first[0].counts);
 for(const code of [401,403,404,410]){
   const res=await updateSignals([post],old,null,next,{read:async()=>({code})});
   assert.equal(res[0].counts,undefined);assert.equal(res[0].link,undefined);
 }
 const other=attachCounts({...post,url:link+"0"},old);
 assert.equal(other.metrics,undefined);
});
test("동시 브라우저 작업은 공유 슬롯 한 개만 쓰고 다음 주기에 회복한다",async t=>{
 const db=setup(t);
 const jobs=await Promise.all([1,2,3].map(()=>claimSlot(db,"public",at,53)));
 assert.equal(jobs.filter(Boolean).length,1);
 assert.equal(await claimSlot(db,"public",new Date(+at+52*60000),53),false);
 assert.equal(await claimSlot(db,"public",new Date(+at+53*60000),53),true);
});
test("개인 키워드 조회는 검색어와 게시물 내용을 D1에 보관하지 않는다",async t=>{
 const db=setup(t);const read=async()=>sample();
 const query={items:[post],keyword:"별도-검색어",status:"ok"};
 const options={read,resolve:async(_,list)=>{assert.deepEqual(list,[address]);return new Map([[address,link]]);}};
 const out=await rankedSearch({DB:db,X_SIGNALS:"1",PUBLIC_BROWSER:{}},query,at,at,options);
 assert.equal(out.items[0].metrics.likes,29);assert.equal(out.items[0].url,link);
 assert.equal(post.url,address);
 assert.doesNotMatch(JSON.stringify((await db.prepare("SELECT * FROM meta").all()).results),/별도|우주|google|example|screen_name/);
});
test("제목을 먼저 여섯 건으로 줄이지 않고 같은 24시간의 높은 반응을 앞에서 보여준다",async t=>{
 const db=setup(t);
 const articles=Array.from({length:7},(_,i)=>({...post,title:"우주 발사체 소식 "+i,url:address.replace("AAAA","AZA"+i),publishedAt:new Date(+posted-i*1000).toISOString()}));
 await insert(db,indexRecord("우주",articles,at));
 await insert(db,{key:SIGNAL_KEY,value:JSON.stringify([{...articles[6],link,counts:metric({likes:4}),checked:at.toISOString()}]),stamp:at.toISOString()});
 const res=await rankedSearch({DB:db,X_SIGNALS:"1"},{keyword:"우주",items:articles.slice(0,6)},at,at);
 assert.equal(res.items.length,6);assert.equal(res.items[0].url,link);
});

test("추가 브라우저 사용량은 공용 갱신과 분리하고 날짜가 바뀌면 다시 사용할 수 있다",async t=>{
 const db=setup(t);
 assert.equal(await spareBrowser(db,new Date("2026-12-24T08:31:00Z")),false);
 for(let i=0;i<15;i++){
   const time=new Date(+at+i*30000);
   assert.equal(await spareBrowser(db,time),true);
   assert.equal(await spareBrowser(db,new Date(+time+15000)),false);
 }
 assert.equal(await spareBrowser(db,new Date(+at+3600000)),false);
 assert.equal(await spareBrowser(db,new Date(+at+86400000)),true);
});
test("같은 공개 링크는 캐시에서 읽으며 캐시 키와 값에 검색어 또는 글 내용이 남지 않는다",async t=>{
 const db=setup(t),storage=new Map(),env={DB:db,X_SIGNALS:"1",PUBLIC_BROWSER:{}};
 const cache={async match(k){return storage.get(k)?.clone();},async put(k,v){storage.set(k,v);}};
 let visits=0,calls=0;
 const options={cache,resolve:async()=>{visits++;return new Map([[address,link]]);},read:async()=>{calls++;return sample();}};
 const data={keyword:"테스트 주제",items:[post]};
 const first=await rankedSearch(env,data,at,at,options);
 const second=await rankedSearch(env,data,at,new Date(+at+500),options);
 assert.ok(second.items[0].metrics);
 assert.deepEqual(second.items[0],first.items[0]);
 assert.equal(visits,1);assert.equal(calls,1);
 const [k,v]=storage.entries().next().value;
 assert.doesNotMatch(k+await v.text(),/테스트|탐사선|google/);
});


test("여러 주제의 공개 색인 참조를 묶어 한 번만 원문 대조하고 캐시에서 재사용한다",async t=>{
 const {groupReactions}=await import("../src/x-signals.js");
 const env={DB:setup(t),X_SIGNALS:"1",PUBLIC_BROWSER:{}};
 const values=new Map(),cache={put:async(k,v)=>values.set(k,v.clone()),match:async k=>values.get(k)?.clone()};
 const other={...post,title:"한국 프로야구 소식을 전합니다",url:address.replace("AAAA","BBBB")};
 const second=link.slice(0,-1)+"6";
 const rows=await Promise.all([post,other].map(async(p,i)=>{
   const data={keyword:"검색어비공개"+i,items:[p]};
   return (await rankedSearch(env,data,at,at,{cache,defer:true})).items[0];
 }));
 const ids=rows.map(p=>p.signalId);
 assert.equal(new Set(ids).size,2);
 for(const id of ids)assert.match(id,/^[a-f0-9]{64}$/);
 for(const [key,resp] of values)assert.doesNotMatch(key+await resp.clone().text(),/검색어비공개/);
 let batches=0,reads=0;
 const options={cache,resolve:async(_,urls)=>{
   batches++;assert.deepEqual([...urls].sort(),[post.url,other.url].sort());
   return new Map([[post.url,link],[other.url,second]]);
 },read:async url=>{
   reads++;return url===link?sample():sample({id:second.split("/").at(-1),url:second,text:other.title,likes:721});
 }};
 const first=await groupReactions(env,[...ids,ids[0]],at,options);
 assert.equal(first.state,"ready");assert.equal(first.items.length,2);
 assert.equal(first.items.find(p=>p.id===ids[1]).metrics.likes,721);
 const again=await groupReactions(env,ids,at,options);
 assert.equal(again.items.length,2);assert.equal(batches,1);assert.equal(reads,2);
 const next=await rankedSearch(env,{keyword:"야구",items:[other]},at,at,{cache,defer:true});
 assert.equal(next.items[0].metrics.likes,721);assert.equal(next.items[0].url,second);
 assert.equal((await groupReactions(env,ids,new Date(+at+1800000),options)).state,"expired");
 assert.equal(batches,1);
});

test("기한이 지나거나 원문이 바뀐 참조, 임의 링크, 9건 이상에는 브라우저를 열지 않는다",async t=>{
 const {groupReactions}=await import("../src/x-signals.js");
 const env={DB:setup(t),X_SIGNALS:"1",PUBLIC_BROWSER:{}};
 let opened=0;
 const options={cache:{match:async()=>Response.json({...post,issued:at.toISOString()})},resolve:async()=>{opened++;return new Map();}};
 for(const ids of [[],[post.url],Array(9).fill("c".repeat(64)),["x".repeat(64)],[{}]]){
   assert.equal((await groupReactions(env,ids,at,options)).ok,false);
 }
 assert.equal((await groupReactions(env,["a".repeat(64)],at,options)).state,"expired");
 assert.equal(opened,0);
});

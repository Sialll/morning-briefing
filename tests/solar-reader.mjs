import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {StrictD1} from "../test/strict-d1.mjs";
import worker,{ensureFeeds} from "../src/worker.js";
import {solarReader} from "../src/solar-reader.js";
import {parseSolarResults,solarPayload,eligibleArticle} from "../src/solar-editor.js";
import {solarCandidates} from "../src/solar-sources.js";

const origin="https://brief.aajoayo.com";
const now=new Date("2026-12-24T05:00:00Z");
const DAY=86400000;
const title="NASA completes lunar rover tests";
const description="The lunar rover completed a series of tests in the laboratory.";
const second="NASA tests a lunar rocket";
const article="https://www.nasa.gov/story/rover";
const call=(data={keywords:"우주"},headers={},method="POST")=>new Request(origin+"/api/now/solar",{
 method,headers:{"content-type":"application/json",origin,...headers},
 ...(method==="GET"?{}:{body:JSON.stringify(data)})
});
const feed=(text)=>new Response('<rss version="2.0"><channel><title>NASA</title>'+text+'</channel></rss>',{headers:{"content-type":"application/rss+xml"}});
function item(link=article,t=title,at=+now-3600000,desc=description) {
 return "<item><title>"+t+"</title><link>"+link+"</link><pubDate>"+new Date(at).toUTCString()+"</pubDate><description>"+desc+"</description></item>";
}
const solar=(body)=>Response.json({choices:[{message:{content:JSON.stringify(body)}}]});
const entry=(i=1)=>({i,translation:"나사, 달 탐사차 시험 마쳐",summary:"달 탐사차가 실험실에서 여러 차례 시험을 마쳤다.",evidence:"The lunar rover completed"});
function setup(t,answer=()=>solar({priority:[1],items:[entry()]}),stories=()=>item()) {
 t.mock.timers.enable({apis:["Date"],now:+now});
 const DB=new StrictD1();DB.applySchema(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
 t.after(()=>DB.close());
 const env={DB,SOLAR_API_KEY:"offline-test",BRIEF_PASSWORD:"test-secret"},calls=[];
 t.mock.method(globalThis,"fetch",async(url,init)=>{
   calls.push({url:String(url),init});
   if(String(url)==="https://api.upstage.ai/v1/chat/completions")return answer(init);
   if(String(url)==="https://www.nasa.gov/feed/")return feed(stories());
   throw Error("unrelated request");
 });
 return {env,DB,calls,post:async(data,headers,method)=>worker.fetch(call(data,headers,method),env,{}),
   edits:()=>calls.filter(c=>c.url.startsWith("https://api.upstage.ai/"))};
}
test("로그인 없이 버튼을 눌러야만 Solar를 요청한다",async t=>{
 const {post,env,calls}=setup(t);
 for(const path of ["/","/now"]){
   const page=await worker.fetch(new Request(origin+path),env,{});
   const html=await page.text();
   assert.match(html,/id="solar-run"[^>]*>Solar 핵심 뉴스/);
   assert.match(html,/id="solar-panel"[^>]* hidden/);
   assert.doesNotMatch(html,/offline-test|test-secret/);
   for(const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))new Function(m[1]);
 }
 assert.equal(calls.length,0);
 assert.equal((await post(undefined,{},"GET")).status,405);
 assert.equal((await post(undefined,{origin:"https://elsewhere.example"})).status,403);
 assert.equal((await post(undefined,{"sec-fetch-site":"cross-site"})).status,403);
 assert.equal((await post(undefined,{"content-type":"text/plain"})).status,415);
 for(const bad of [{keywords:"우주",prompt:"내 지시"},{keywords:"우주",items:[{}]},{keywords:"https://evil.local/path"},{keywords:""},{keywords:"우주",day:"2026-12-24"},{keywords:"우주",daily:true,day:"2000-01-01"}]){
   assert.equal((await post(bad)).status,400);
 }
 assert.equal((await post({keywords:"가".repeat(4300)})).status,413);
 assert.equal(calls.length,0);
});
test("실제 공개 후보만 전달하고 확인한 한국어 결과와 서버가 고른 원문을 연결한다",async t=>{
 const {post,DB,edits}=setup(t,()=>solar({priority:[2,1],items:[{...entry(),url:"https://forged.invalid/"},entry(2)]}),()=>
  item()+item("https://www.nasa.gov/story/rocket",second,+now-7200000)+item("https://x.com/example/status/12345678","NASA X Secret")+
  item("https://www.nasa.gov/story/evil","NASA X link",+now-7200000,description+" https://x.com/x/status/123456789"));
 const res=await post(),out=await res.json();
 assert.equal(res.status,200);assert.equal(out.state,"ready");assert.equal(out.items.length,2);
 assert.equal(out.items[0].title,second);assert.equal(out.items[1].url,article);assert.equal(out.items[1].translation,entry().translation);
 assert.ok(!JSON.stringify(out).includes("Secret"));
 const body=JSON.parse(edits()[0].init.body);
 assert.equal(edits()[0].init.redirect,"manual");
 assert.equal(body.model,"solar-mini-4-5");assert.match(body.messages[0].content,/중요도순/);
 assert.doesNotMatch(body.messages[1].content,/우주|x\.com|https|offline-test/);
 assert.deepEqual(Object.keys(JSON.parse(body.messages[1].content).items[0]),["i","title","description"]);
 assert.equal((await DB.prepare("SELECT COUNT(*) n FROM solar_usage").first()).n,0);
 assert.doesNotMatch(JSON.stringify((await DB.prepare("SELECT * FROM meta").all()).results),/우주|https|offline-test/);
});
test("같은 묶음은 5분 뒤에도 재사용하며 아침판과 별개로 하루 동안 중복 호출을 막는다",async t=>{
 const {post,edits}=setup(t,undefined,()=>item(article,title,+now-3600000));
 for(let i=0;i<4;i++){
   assert.equal((await (await post()).json()).cached,i>0);
   assert.equal((await (await post()).json()).cached,true);
   t.mock.timers.tick(301000);
 }
 assert.equal(edits().length,1);
 t.mock.timers.tick(24*3600000);
 assert.equal((await (await post()).json()).cached,false);
 assert.equal(edits().length,2);
});
test("같은 묶음을 동시에 편집할 때 Solar는 한 번만 호출한다",async t=>{
 let done,started;
 const gate=new Promise(resolve=>done=resolve),began=new Promise(resolve=>started=resolve);
 const {post,edits}=setup(t,async()=>{started();await gate;return solar({items:[entry()]});});
 const first=post();await began;
 assert.equal((await (await post()).json()).state,"busy");done();
 assert.equal((await (await first).json()).state,"ready");assert.equal(edits().length,1);
});
test("다른 사건 근거, 허위 수치, URL, 없는 순번과 중복 순번은 거부한다",()=>{
 const pending=[{title,text:description}];
 for(const edit of [{...entry(),i:4},{...entry(),evidence:"Not supported by the description"},{...entry(),summary:"100명의 연구원이 시험했다."},
   {...entry(),translation:"나사, 로버 7대 시연"},{...entry(),summary:"내용 https://a.org"},{...entry(),summary:"<img onerror=test> 내용"},{...entry(),translation:""}]){
    assert.equal(parseSolarResults({items:[edit]},pending).size,0);
 }
 assert.equal(parseSolarResults({items:[entry(),entry()]},pending).size,0);
 for(const domain of ["x.com","twitter.com","www.talkwalker.com","news.google.com","www.bing.com"]){
   assert.equal(eligibleArticle({url:"https://"+domain+"/post"}),false);
 }
 const raw=solarPayload([{title,text:description+" https://test.net/query a@b.com 010-1234-5678"}]);
 assert.doesNotMatch(raw.messages[1].content,/https|a@b|1234/);
});
test("API 오류와 검증 실패를 구분하고 재시도 가능한 원문을 보존한다",async t=>{
 let step=0;
 const {post,edits}=setup(t,()=>[new Response("internal",{status:503}),solar({items:[{...entry(),evidence:"unrelated quote"}]}),solar({items:[entry()]})][step++]);
 for(const state of ["failed","unverified","ready"]){
   const out=await (await post()).json();assert.equal(out.state,state);
   assert.equal(out.items[0].url,article);
   assert.equal(Boolean(out.items[0].summary),state==="ready");
 }
 assert.equal(edits().length,3);
});
test("없는 주제, 종료일 이후, 키 누락은 Solar 호출이 없다",async t=>{
 const {post,edits,env}=setup(t);
 const result=await (await post({keywords:"숲속 달팽이"})).json();
 assert.equal(result.items.length,0);assert.deepEqual(result.missing,["숲속 달팽이"]);
 assert.equal((await solarReader(call(),env,new Date("2027-07-01T00:00:00+09:00"))).status,503);
 assert.equal((await solarReader(call(),{...env,SOLAR_API_KEY:""})).status,503);
 assert.equal(edits().length,0);
});
test("아침판은 8시 이전 24시간, 즉시는 미확인 주제만 최대 7일까지 넓힌다",async t=>{
 const {post}=setup(t,undefined,()=>item(article,title,+now-4*DAY)+item(article+"/old",title+" old",+now-8*DAY));
 const a=await (await post()).json();assert.equal(a.checked,1);assert.equal(a.expanded,true);
 const b=await (await post({keywords:"우주",daily:true})).json();assert.equal(b.state,"empty");
 assert.equal(b.asOf,"2026-12-23T23:00:00.000Z");
});
test("일반화된 제목만 있고 관심사가 맞지 않으면 선택하지 않는다",async t=>{
 setup(t,undefined,()=>item(article,"University appointments",+now-3600000,"A new leadership appointment was announced."));
 assert.equal((await solarCandidates(["우주"],now)).items.length,0);
});
test("아침판 중요 순위와 번역은 원문, 근거 및 일자에 묶이고 강제 재생성 시 유지된다",async t=>{
 const {env,DB,edits}=setup(t,()=>solar({priority:[1],items:[entry()]}));
 await ensureFeeds(env);
 const at=new Date(+now-10*3600000).toISOString();
 await DB.prepare("INSERT INTO posts(feed_id,guid,url,title,text,published_at,collected_at,content_hash) VALUES(?,?,?,?,?,?,?,?)")
   .bind("nasa","one",article,title,description,at,at,"sample").run();
 for(const force of [false,true]){
  const request=new Request(origin+"/api/generate",{method:"POST",headers:{origin,authorization:"Basic "+btoa("brief:test-secret"),"content-type":"application/json"},body:JSON.stringify({force})});
  const res=await worker.fetch(request,env,{});const data=await res.json();
  assert.equal(res.status,200);assert.equal(data.report.items[0].rank,1);assert.equal(data.report.items[0].translation,entry().translation);
  const html=await (await worker.fetch(new Request(origin),env,{})).text();
  assert.ok(html.includes('class="translated">'+entry().translation));
  assert.match(html,/핵심 뉴스 1/);
 }
 assert.equal(edits().length,1);
});

test("모델은 같은 항목의 근거 번호만 고르고 인용은 서버에 있는 원문에서 가져온다",()=>{
 const input=[{title,text:description}];
 const prompt=JSON.parse(solarPayload(input).messages[1].content).items[0];
 assert.equal(prompt.description,"[P1-1] "+description);
 for(const key of ["P1-1","[P1-1]"]) {
   const result=parseSolarResults({items:[{...entry(),evidence:key}]},input);
   assert.equal(result.get(1).evidence,description);
 }
 for(const key of ["P1-2","P2-1","2","어느 문장에도 없는 인용문"]) {
   assert.equal(parseSolarResults({items:[{...entry(),evidence:key}]},input).size,0);
 }
});
test("영문 금액의 한글 단위 표기는 수치가 같을 때만 허용한다",()=>{
 const input=[{title:"Regulator alleges $68 million fraud",text:"The regulator brought charges in a case involving 68 million dollars."}];
 for(const [n,size] of [["6,800만",1],["6800만",1],["6,801만",0],["680억",0],["68",0]]){
  const edited={...entry(),translation:"규제당국, "+n+" 달러 사기 혐의 제기",summary:"규제당국은 "+n+" 달러 규모의 사기 사건에 대해 혐의를 제기했다.",evidence:"P1-1"};
  assert.equal(parseSolarResults({items:[edited]},input).size,size,n);
 }
});
test("규제기관의 혐의 제기와 재난 영향 가능성을 확정적 표현으로 바꾸지 않는다",()=>{
 const source={id:"sec",title:"SEC Charges Company",text:"The regulator charged a company with misconduct."};
 const quake={id:"gdacs",title:"Earthquake in a region",text:"An earthquake occurred potentially affecting the region."};
 for(const [item,summary] of [[source,"당국이 회사를 형사 기소했다."],[quake,"지진으로 사망자가 발생했다."]]){
  assert.equal(parseSolarResults({items:[{...entry(),summary,evidence:"P1-1"}]},[item]).size,0);
 }
 assert.equal(parseSolarResults({items:[{i:1,translation:"당국이 기업에 혐의 제기",summary:"당국은 기업이 규정을 위반했다는 혐의를 제기했다.",evidence:"P1-1"}]},[source]).size,1);
});
test("같은 출처만 상단을 채우지 않고, 서로 다른 자료를 먼저 읽을 수 있다",async()=>{
 const {balancedPicks}=await import("../src/solar-reader.js");
 const rows=["A","A","A","B","B","C"].map(source=>({source,title,text:description}));
 const bag=new Map([1,2,3,4,5,6].map(i=>[i,{rank:i}]));
 assert.deepEqual(balancedPicks(bag,rows).map(x=>x.i),[1,4,6,2,3]);
 assert.match(solarPayload(rows).messages[0].content,/\[\[1,2,3\],\[4,5\],\[6\]\]/);
});

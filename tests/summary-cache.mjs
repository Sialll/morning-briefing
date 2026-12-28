import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {StrictD1} from "../test/strict-d1.mjs";
import {publicIssues} from "../src/issue-feed.js";
import {solarReader} from "../src/solar-reader.js";
import {PUBLIC_TOPICS} from "../src/x-posts.js";
import {publishDigest,readDigest,keysFor,previousEdits,keepEdits,DIGEST_KEY} from "../src/summary-cache.js";

const now=new Date("2026-12-24T08:00:00Z");
const root="https://brief.aajoayo.com/";
const DAY=86400000;
const first={url:"https://www.nasa.gov/news/lunar",title:"NASA lunar rover tests",source:"NASA",
  publishedAt:new Date(+now-600000).toISOString(),text:"The lunar rover has completed a series of laboratory tests."};
const next={...first,url:"https://www.nasa.gov/news/space",title:"NASA space telescope survey",text:"The space telescope will study a distant galaxy."};
const edit={summary:"달 탐사차가 실험실 시험을 마쳤습니다.",translation:"달 탐사차 시험 완료",rank:1,reason:"discovery",evidence:first.text};
function dbFor(t){
  const db=new StrictD1();db.applySchema(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
  t.after(()=>db.close());
  return db;
}
function view(t){
  const db=dbFor(t),batches=[];
  t.mock.timers.enable({apis:["Date"],now:+now});
  let candidates=[first];
  t.mock.method(globalThis,"fetch",async(url,{body}={})=>{
    if(url==="https://www.nasa.gov/feed/"){
      const xml=candidates.map(r=>"<item><title>"+r.title+"</title><pubDate>"+new Date(r.publishedAt).toUTCString()+"</pubDate><link>"+r.url+"</link><description>"+r.text+"</description></item>").join("");
      return new Response("<rss><channel>"+xml+"</channel></rss>",{headers:{"content-type":"application/rss+xml"}});
    }
    if(url==="https://api.upstage.ai/v1/chat/completions"){
      const input=JSON.parse(JSON.parse(body).messages[1].content).items;
      batches.push(input.map(x=>x.title));
      const output=input.map(({i,title})=>({i,evidence:"P"+i+"-1",reason:"discovery",
        translation:title.includes("telescope")?"우주 망원경 관측":"달 탐사차 시험",
        summary:title.includes("telescope")?"우주 망원경이 먼 은하를 관측합니다.":"달 탐사차가 시험을 마쳤습니다."}));
      return Response.json({choices:[{message:{content:JSON.stringify({items:output,priority:output.map(x=>x.i)})}}]});
    }
    throw Error("Unavailable extra feed");
  });
  return {db,batches,set:items=>{candidates=items;},run:async(keywords="우주")=>{
    const request=new Request(root+"api/now/solar",{method:"POST",headers:{origin:root,"content-type":"application/json"},body:JSON.stringify({keywords})});
    return (await solarReader(request,{DB:db,SOLAR_API_KEY:"testOnly"})).json();
  }};
}
test("같은 후보는 날짜 경계와 5분이 지나도 24시간 동안 새 호출 없이 읽는다",async t=>{
 const {batches,run}=view(t);
 const a=await run();assert.equal(a.state,"ready");assert.equal(a.sent,1);
 t.mock.timers.tick(8*3600000);
 const b=await run();assert.equal(b.cached,true);assert.equal(b.generatedAt,a.generatedAt);
 assert.equal(b.sent,0);assert.equal(b.reused,1);assert.equal(batches.length,1);
});
test("후보 일부가 바뀌면 새 기사만 전송하고 i, 인용, 출처를 원래 기사에 붙인다",async t=>{
 const {batches,set,run}=view(t);
 await run();set([next,first]);
 const b=await run();assert.equal(b.sent,1);assert.equal(b.reused,1);
 assert.deepEqual(batches,[[first.title],[next.title]]);
 assert.equal(b.items.length,2);
 for(const item of b.items){
   const source=[next,first].find(x=>x.title===item.title);
   assert.equal(item.url,source.url);assert.equal(item.evidence,source.text);
 }
 set([next]);const c=await run();assert.equal(c.cached,true);assert.equal(c.sent,0);
 assert.equal(c.items[0].url,next.url);assert.equal(batches.length,2);
});
test("주소가 같아도 제목이나 본문이 바뀌면 재편집한다",async t=>{
 const {batches,set,run}=view(t);
 await run();set([{...first,title:first.title+" updated"}]);await run();
 set([{...first,text:first.text+" The tests are now complete."}]);await run();
 assert.equal(batches.length,3);
});
test("24시간이 지났거나 인용이 훼손된 개별 요약은 재사용하지 않는다",async t=>{
 const db=dbFor(t);
 const {keys}=await keysFor([first,next]);
 await keepEdits(db,keys,new Map([[1,edit],[2,edit]]),now.toISOString());
 const a=await previousEdits(db,keys,[first,next],now);
 assert.equal(a.size,1);assert.equal(a.get(1).summary,edit.summary);
 assert.equal((await previousEdits(db,keys,[first,next],new Date(+now+DAY))).size,0);
});
test("개인 주제만으로 생성한 요약본은 공개 미리보기에 발행하지 않는다",async t=>{
 const {db,run,batches}=view(t);
 const value=await run("우주, 별도관심분야");
 assert.equal(value.state,"ready");
 assert.equal((await publicIssues(db,now)).digest,undefined);
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM meta WHERE key=?").bind(DIGEST_KEY).first()).n,0);
 const all=(await db.prepare("SELECT * FROM meta").all()).results;
 assert.doesNotMatch(JSON.stringify(all),/별도관심분야|testOnly|https:/);
 const global=await run(PUBLIC_TOPICS.join(", "));
 assert.equal(global.cached,true);assert.equal(batches.length,1);
 const digest=(await publicIssues(db,now)).digest;
 assert.equal(digest.items[0].summary,global.items[0].summary);
 assert.equal(digest.items[0].title,first.title);
 assert.doesNotMatch(JSON.stringify(digest),/topics|별도관심분야|testOnly|"text":/);
});
test("공개 요약은 확인한 기관 링크와 근거만 노출하고 늦게 온 예전 결과로 덮지 않는다",async t=>{
 const db=dbFor(t),card={...first,...edit,topics:["개인 검색어"],fullText:"공개 금지"};
 const at=now.toISOString();
 await publishDigest(db,[...PUBLIC_TOPICS].reverse(),at,[card],now);
 await publishDigest(db,PUBLIC_TOPICS,new Date(+now-10000).toISOString(),[{...card,title:"낡은 자료"}],now);
 const value=(await db.prepare("SELECT value FROM meta WHERE key=?").bind(DIGEST_KEY).first()).value;
 assert.doesNotMatch(value,/낡은|공개 금지|개인 검색어|topics|fullText/);
 assert.equal(readDigest(value,now).items[0].title,first.title);
 assert.equal(readDigest(value,new Date(+now+DAY)),undefined);
 assert.equal(readDigest(value,new Date(+now-10)),undefined);
 for(const patch of [{summary:""},{evidence:""},{url:"https://www.nasa.gov.invalid/path"},{url:"https://x.com/name/status/1234567"},{summary:"<script>우리 요약</script>"}]){
   assert.equal(readDigest(JSON.stringify({generatedAt:at,items:[{...card,...patch}]}),now),undefined);
 }
});

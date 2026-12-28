import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { StrictD1 } from "../test/strict-d1.mjs";
import { issueLogic } from "../src/issue-analysis.js";
import { archiveRecord, ISSUE_SOURCES, publicIssues, refreshArchive } from "../src/issue-feed.js";
import { editorialReason, parseSolarResults, solarPayload } from "../src/solar-editor.js";
import { indexRecord } from "../src/x-posts.js";

const engine=vm.runInNewContext(issueLogic+"\nInsights;",{URL, Date});
const now=new Date("2026-12-24T17:00:00+09:00");
const before="2026-12-23T13:10:00+09:00",after="2026-12-24T12:00:00+09:00";
const nasa=ISSUE_SOURCES.find(x=>x.id==="nasa");
const feedOk={name:"NASA",status:"ok",topic:"우주"};
const oldTitle="누리호 6차 발사 14시 예정",newTitle="누리호 6차 발사 16시로 연기";
const mk=(title,i=1,publishedAt=after,kind="official")=>({title,source:kind==="x"?"X":"NASA",publishedAt,kind,url:"https://www.nasa.gov/story/"+i});
const build=(items,saved=[])=>engine.build({items,asOf:now.toISOString(),sources:[feedOk]},saved);
const prev=mk(oldTitle,1,before),next=mk(newTitle,2);
function dbSetup(t){
  const db=new StrictD1();db.applySchema(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
  t.after(()=>db.close());return db;
}
const compare=(x,official,health=[feedOk])=>engine.comparison(mk(x,99,after,"x"),official,health);
test("한국 날짜 기준 자정 양쪽의 같은 임무에서 시간 변경이 보인다",()=>{
  const m=build([{...prev,publishedAt:"2026-12-23T14:59:59Z"},{...next,publishedAt:"2026-12-23T15:00:00Z"}]);
  assert.equal(m.changes.length,1);
  const d=m.changes[0].delta;
  assert.equal(d.before.url,prev.url);assert.equal(d.facts[0].from,"14:00");assert.equal(d.facts[0].to,"16:00");
  assert.equal(m.board.length,1);assert.equal(m.board[0].rank.level,"높음");
});
test("시각은 오전·오후를 처리하고 다른 시간대나 두 시각이 섞이면 확정하지 않는다",()=>{
  assert.equal(engine.extract("오늘 오후 2시 30분 발사").시각,"14:30");
  assert.equal(engine.extract("오전 12시 발사").시각,"00:00");
  assert.equal(engine.extract("14시에서 16시로 변경").시각,undefined);
  assert.equal(engine.facts(mk("누리호 발사 14시 UTC"),mk("누리호 발사 14시 한국 시간")).length,0);
  assert.equal(engine.extract("당초 14시간 동안").시각,undefined);
});
test("다른 로켓·다른 차수·같은 분야·지명 없는 지진은 묶지 않는다",()=>{
  const pairs=[
    ["누리호 5차 발사 성공","누리호 6차 발사 연기"],
    ["Starship launch postponed","Artemis III launch announced"],
    ["스타십 발사 우주 산업","화성 탐사차 큐리오시티 우주 임무"],
    ["서천군 지진 관련 피해 발생","경주 지진 관련 피해 발생"],
    ["인공지능 AI 기술 혁신 발표","인공지능 AI 연구 한계 발표"],
    ["Starship launch","Starship contracts"],
    ["우주 여행을 떠났다","우주 날씨 소식"],
    ["서천군 규모 3.6 지진 발생","서천군 정전 발생 소식"],
    ["미국 지진 발생 피해 규모 조사","일본 지진 발생 피해 규모 조사"],
  ];
  for(const [a,b] of pairs)assert.equal(engine.related(mk(a),mk(b,2)),null,a+" + "+b);
});
test("국문·영문 명칭과 발사 표현이 같은 자료는 대조한다",()=>{
  const c=compare("스타쉽 발사 시간이 변경됐다",[mk("Starship launch delayed after technical review")]);
  assert.equal(c.state,"related");assert.ok(c.matches[0].anchors.includes("스타십"));
});
test("공식 발표가 같은 사건이어도 글 전체나 피해 여부는 판정하지 않는다",()=>{
  const c=compare("서천 지진으로 인한 문화재 피해 없어",[mk("서천군 지진 발생에 따른 전문가 회의 개최",1,before)]);
  assert.equal(c.state,"related");assert.equal(c.matches[0].facts.length,0);
  assert.doesNotMatch(c.label,/인증|확정|검증됨|확인 완료/);
});
test("동일 분야 보도와 X 재인용은 공식 자료가 아니다",()=>{
  const c=compare(oldTitle,[mk(oldTitle,42,after,"news"),mk(oldTitle,21,after,"x"),mk("NASA 국제 우주정거장 소식")]);
  assert.equal(c.state,"unmatched");
});
test("자료 미발견, 피드 일부 실패, 전부 실패, 값 일치 및 차이를 나눈다",()=>{
  assert.equal(compare(oldTitle,[]).state,"unmatched");
  assert.equal(compare(oldTitle,[],[feedOk,{status:"error"}]).state,"partial");
  assert.equal(compare(oldTitle,[],[{status:"error"}]).state,"offline");
  assert.equal(compare(oldTitle,[],[{status:"ok",x:true}]).state,"offline");
  assert.equal(compare(oldTitle,[prev]).state,"overlap");
  assert.equal(compare(oldTitle,[next]).state,"different");
});
test("오늘 새 글, 재전송과 무관한 기사는 어제와 달라진 소식으로 세지 않는다",()=>{
  const r=build([prev,mk(oldTitle,2),mk("NASA 과학 소식",3),mk("NASA 과학 소식",4),mk("누리호 7차 발사 16시로 연기",5)]);
  assert.equal(r.changes.length,0);
  assert.equal(r.rows.filter(x=>x.item.title==="NASA 과학 소식").length,1);
});
test("동일 날짜·기상 현상의 서로 다른 발표는 어제와 오늘의 두 링크를 유지한다",()=>{
  const a=mk("12.5.~6. 호우·우박·강풍 피해 특별재난지역 선포",91,before);
  const b=mk("12.5.~6. 호우·우박 피해 복구에 총 133억 원 투입",92);
  assert.ok(build([a,b]).changes[0].delta.before.url.endsWith("91"));
  assert.equal(build([a,{...b,title:b.title.replace("12.5.","12.8.")}]).changes.length,0);
});
test("저장 이후에 나온 관련 보도만 새 소식으로 표시한다",()=>{
  const saved={...prev,savedAt:before};
  const entries=[prev,next,{...next,url:"https://www.nasa.gov/story/other"},mk("아르테미스 임무 발사 연기",4),mk("누리호 6차 발사 예정",5,"2026-12-23T09:00:00+09:00")];
  const r=build(entries,[saved]);
  assert.equal(r.tracking[0].hits.length,1);
  assert.equal(r.tracking[0].hits[0].item.url,next.url);
  assert.equal(r.rows[0].follow,true);
  assert.equal(build(entries,[{...saved,savedAt:now.toISOString()}]).tracking[0].hits.length,0);
});
test("같은 원문의 제목이 바뀌면 이전 제목을 추적하고, 글을 다시 수집해도 중복되지 않는다",()=>{
  const initial=archiveRecord(nasa,null,[prev],new Date(before));
  const check=archiveRecord(nasa,initial,[{...prev,title:newTitle}],new Date(after));
  const end=archiveRecord(nasa,check,[{...prev,title:newTitle}],now);
  const m=build(end.items.map(v=>({...v,source:"NASA",kind:"official"})),[{...prev,savedAt:before}]);
  assert.equal(end.items[0].versions.length,1);assert.equal(m.changes[0].delta.before.title,oldTitle);
  assert.ok(m.tracking[0].hits[0].revision);
});
test("수집 실패나 제목의 서식 변화로는 변경 이력을 만들지 않는다",()=>{
  const prior=archiveRecord(nasa,null,[prev],new Date(before));
  const down=archiveRecord(nasa,prior,null,new Date(after));
  const same=archiveRecord(nasa,down,[{...prev,title:"누리호  6차 발사 14시 예정!"}],now);
  assert.equal(down.failed,true);assert.equal(down.success,new Date(before).toISOString());
  assert.equal(down.items.length,1);assert.equal(same.items[0].versions.length,0);assert.equal(same.failed,false);
});
test("순위를 고정한 결과가 아니라 비교 근거와 후속 여부에 따라 중요도와 이유가 바뀐다",()=>{
  const a=engine.priority(next,{now}),b=engine.priority(next,{now,follow:true});
  assert.ok(b.score>a.score);assert.match(b.reasons[0],/저장한/);
  const d=build([prev,next]).changes[0].rank;
  assert.match(d.reasons.join(" "),/14:00 → 16:00/);
});
test("지정한 기관의 공개 제목만 남기고 미발표·시각 누락·다른 업체 링크는 제외한다",()=>{
  const rows=[prev,{...next,undated:1},mk("무관한 미래 발표",3,"2026-12-25T02:00:00Z"),
    {...next,url:"https://news.example.org/foreign"},mk("너무 오래 전 자료",5,"2026-12-01T00:00:00Z"),
    {...next,url:"https://www.nasa.gov/article?token=hidden"}];
  const saved=archiveRecord(nasa,null,rows,now);
  assert.equal(saved.items.length,1);assert.equal(saved.items[0].title,prev.title);
});
test("공개 API가 개인 키워드·예약판·구독 원문을 읽지 않고 허용된 필드만 반환한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:+now});
  const db=dbSetup(t);
  const record=archiveRecord(nasa,null,[next],now);
  record.items[0].text="private-article";
  for(const [name,value] of [["issues-public-v1:nasa",JSON.stringify(record)],["preferences","private-keywords"],["issues-public-v1:hidden","private-source"],["personal:1:0","private-article"]]){
    await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?)").bind(name,value,now.toISOString()).run();
  }
  const external=t.mock.method(globalThis,"fetch",async()=>{throw Error("no network")});
  const url="https://brief.aajoayo.com/api/briefing?feed=hidden",env={DB:db};
  const response=await worker.fetch(new Request(url),env,{});
  assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"no-store");
  const output=await response.json();assert.equal(output.items.length,1);assert.equal(output.items[0].title,next.title);
  assert.doesNotMatch(JSON.stringify(output),/private-|secret|preferences/);assert.equal(external.mock.callCount(),0);
  assert.equal((await worker.fetch(new Request(url,{method:"POST"}),env,{})).status,405);
});
test("재수집이 지연되면 시각과 직전 공개본을 함께 보존한다",async t=>{
  const db=dbSetup(t);
  const xml='<rss><channel><item><title>'+oldTitle+'</title><link>'+prev.url+'</link><pubDate>'+new Date(before).toUTCString()+'</pubDate></item></channel></rss>';
  let ok=true;
  const ext=t.mock.method(globalThis,"fetch",async()=>ok?new Response(xml,{headers:{"content-type":"application/rss+xml"}}):new Response(null,{status:503}));
  await refreshArchive(db,nasa,new Date(after));
  await refreshArchive(db,nasa,new Date(+new Date(after)+30000));
  assert.equal(ext.mock.callCount(),1);
  ok=false;await refreshArchive(db,nasa,now);
  const d=await publicIssues(db,now),health=d.sources.find(x=>x.name==="NASA");
  assert.equal(health.status,"error");assert.equal(health.last,new Date(after).toISOString());
  assert.equal(d.items.length,1);assert.equal(d.items[0].health,"error");
});
test("X 공개 색인은 확인한 원문 링크로 연결하고 원문 대조를 사실 확인으로 사용하지 않는다",async t=>{
  const db=dbSetup(t);
  const row={source:"X",kind:"x",provider:"Google 공개 색인",url:"https://news.google.com/rss/articles/ABCDEFGHIJKLMNOP",title:"우주 발사체 누리호 6차 발사 16시로 연기",publishedAt:after,originalUrl:"https://x.com/space/status/34845933"};
  const r=indexRecord("우주",[row],now);
  await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?)").bind(r.key,r.value,r.stamp).run();
  const result=await publicIssues(db,now);
  assert.equal(result.items.length,1);assert.equal(result.items[0].url,row.originalUrl);
  assert.equal(build(result.items).cross[0].check.state,"unmatched");
});
test("Solar가 정한 이유는 허용된 분류만 화면에 전달한다",()=>{
  const row={title:"달 탐사선 지상 시험 결과",text:"탐사선이 지상 시험을 완료했습니다."};
  const item={i:1,translation:"",summary:"탐사선이 지상 시험을 마쳤다.",evidence:"P1-1",reason:"discovery"};
  const verified=i=>parseSolarResults({items:[i]},[row]).get(1);
  assert.match(editorialReason(verified(item).reason),/연구/);
  assert.equal(verified({...item,reason:"scale"}).reason,undefined);
  assert.equal(verified({...item,reason:"임의의 설명"}).reason,undefined);
  assert.equal(editorialReason("__proto__"),"");
  assert.equal(verified({...item,reason:undefined}).summary,item.summary);
  assert.match(solarPayload([row],true).messages[0].content,/reason/);
});

test("X가 공식 제목을 그대로 인용해도 X를 유지하고 뒤에 나온 다른 발표를 먼저 대조한다",()=>{
  const m=build([prev,next,mk(oldTitle,55,after,"x")]);
  assert.equal(m.cross.length,1);assert.equal(m.cross[0].check.matches.length,2);
  assert.equal(m.cross[0].check.matches[0].item.url,next.url);
  assert.equal(m.cross[0].check.state,"different");
});
test("공개 색인 보완은 고정 주제 번호만 허용하고 오래된 색인 하나를 갱신한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:+now});
  const db=dbSetup(t),origin="https://brief.aajoayo.com";
  const go=(data,site=origin)=>worker.fetch(new Request(origin+"/api/briefing/update",{method:"POST",headers:{origin:site,"content-type":"application/json"},body:JSON.stringify(data)}),{DB:db},{});
  const title="우주 발사체 누리호 6차 발사 16시로 연기";
  const xml='<rss><channel><item><title>'+title+'</title><source url="https://x.com">X</source><link>https://news.google.com/rss/articles/ABCDEFGHIJKLMNOP</link><pubDate>'+new Date(after).toUTCString()+'</pubDate></item></channel></rss>';
  const net=t.mock.method(globalThis,"fetch",async()=>new Response(xml,{headers:{"content-type":"application/rss+xml"}}));
  assert.equal((await go({slot:0},"https://another.example")).status,403);
  for(const data of [{slot:6},{slot:-1},{slot:"custom"},{slot:0,keyword:"private-phrase"}])assert.equal((await go(data)).status,400);
  assert.equal(net.mock.callCount(),0);
  const replies=await Promise.all([go({slot:0}),go({slot:0})]);
  const states=await Promise.all(replies.map(async r=>(await r.json()).state));
  assert.ok(states.includes("updated"));
  assert.equal((await (await go({slot:0})).json()).state,"current");
  assert.equal(net.mock.callCount(),1);
  const board=await publicIssues(db,now);assert.equal(board.items[0].title,title);
});
test("대조 가능한 제목에 숫자가 일치해도 전체 주장은 검증으로 표현하지 않는다",()=>{
  const check=compare("누리호 6차 발사 16시 확정! 탑재체도 모두 완벽",[next]);
  assert.equal(check.state,"overlap");assert.match(check.label,/일부/);assert.match(check.note,/원문/);
});

test("산업 용어만 겹치는 시장 분석과 기관 자료는 같은 사건으로 연결하지 않는다",()=>{
  const a=mk("피지컬 AI 반도체 산업의 성장과 시장 동향",11);
  const b=mk("국산 AI 반도체와 피지컬 AI로 국민의 생명을 구한다",12);
  assert.equal(engine.related(a,b),null);
});
test("일주일 넘게 추적한 특정 차수의 임무는 계속 확인하고 다른 차수는 제외한다",()=>{
  const saved={...prev,publishedAt:"2026-11-20T00:00:00Z",savedAt:"2026-11-22T01:00:00Z"};
  assert.equal(engine.later(saved,[next],now).length,1);
  assert.equal(engine.later(saved,[{...next,title:newTitle.replace("6차","7차")}],now).length,0);
});
test("즉시 조회로 기본 X 색인을 보완해도 방문자의 사용자 정의 검색어는 기록되지 않는다",async t=>{
  const {xResult}=await import("../src/x-posts.js");
  const db=dbSetup(t);
  t.mock.timers.enable({apis:["Date"],now:+now});
  const feed='<rss><channel><item><title>우주 발사체 누리호 이륙 예정</title><source url="https://x.com">X</source><link>https://news.google.com/rss/articles/ABCDEFGHIJKLMNOP</link><pubDate>'+new Date(after).toUTCString()+'</pubDate></item></channel></rss>';
  t.mock.method(globalThis,"fetch",async()=>new Response(feed,{headers:{"content-type":"application/rss+xml"}}));
  const env={DB:db,ISSUE_ARCHIVE:"1"};
  await xResult("누리호",now,env,true);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM meta").first()).n,0);
  await xResult("우주",now,env,true);
  assert.equal((await db.prepare("SELECT key FROM meta").first()).key,"reader-x-v1:0");
});

test("고정 분야를 미리 모으고 검색 실패 시 같은 기간에 모든 단어가 맞는 X 글만 복원한다",async t=>{
 const {refreshCatalog,catalogMatches,xResult}=await import("../src/x-posts.js");
 const db=dbSetup(t);
 const at=new Date("2026-12-25T08:51:00Z");
 t.mock.timers.enable({apis:["Date"],now:+at});
 const entry=(title,id,mins)=>'<item><title>'+title+' - X</title><source url="https://x.com">X</source>'+
   '<link>https://news.google.com/rss/articles/'+id.repeat(24)+'</link><pubDate>'+new Date(+at-mins*60000).toUTCString()+'</pubDate></item>';
 const incoming=[entry("프로야구 포스트시즌 일정 변경 소식","A",23),entry("국가대표 축구 훈련 일정을 공개합니다","B",14),
   entry("프로야구 2군 포스트시즌 이전 일정","C",1450),entry("프로야구 포스트시즌 내일 발표","D",-8)];
 const feed=entries=>new Response("<rss><channel>"+entries.join("")+"</channel></rss>",{headers:{"content-type":"application/rss+xml"}});
 const calls=[];
 let mode="collect";
 t.mock.method(globalThis,"fetch",async url=>{
   if(new URL(url).hostname!=="news.google.com")return Response.json({hits:[]});
   calls.push(new URL(url).searchParams.get("q"));
   if(mode==="collect")return feed(incoming);
   if(mode==="down")return new Response("",{status:503,headers:{"retry-after":"80"}});
   return feed([]);
 });
 assert.equal(await refreshCatalog(db,at),true);
 assert.match(calls[0],/축구/);assert.match(calls[0],/야구/);
 const custom="프로야구 포스트시즌";
 assert.ok(!calls[0].includes(custom));
 const specific=await catalogMatches(db,custom,at);assert.equal(specific.items.length,1);
 assert.equal(specific.items[0].title,"프로야구 포스트시즌 일정 변경 소식");
 assert.equal(await catalogMatches(db,"농구",at),null);
 const before=await db.prepare("SELECT * FROM meta").all();
 mode="down";
 const match=await xResult(custom,at,{DB:db,ISSUE_ARCHIVE:"1"});
 assert.equal(match.status,"partial");assert.match(match.warning,/미리 모은/);assert.equal(match.indexAt,at.toISOString());
 assert.equal(match.items.length,1);
 mode="empty";
 const none=await xResult(custom,at,{DB:db,ISSUE_ARCHIVE:"1"});
 assert.equal(none.status,"empty");assert.equal(none.items.length,0);
 assert.deepEqual((await db.prepare("SELECT * FROM meta").all()).results,before.results);
 assert.equal((await publicIssues(db,at)).items.length,0);
 assert.equal(await catalogMatches(db,"야구",new Date(+at-3600000)),null);
 t.mock.timers.setTime(+at+86400000);
 assert.equal(await catalogMatches(db,"축구",new Date()),null);
});
test("공개 분야에 잘못된 URL, 출처, 미래 수집 시각을 넣어도 노출하지 않는다",async t=>{
 const {catalogMatches}=await import("../src/x-posts.js");
 const db=dbSetup(t);t.mock.timers.enable({apis:["Date"],now:+now});
 const base={kind:"x",title:"야구 대표팀 훈련 일정을 발표합니다",source:"X",provider:"Google 공개 색인",
    publishedAt:after,url:"https://news.google.com/rss/articles/AAAAAAAAAAAAAAAA"};
 const write=(i,list,stamp)=>db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?)").bind("reader-x-catalog:v1:"+i,JSON.stringify(list),stamp).run();
 await write(0,[{...base,url:"https://example.org/secret"},{...base,source:"신문"},{...base,provider:"파일"}],now.toISOString());
 await write(1,[base],new Date(+now+100).toISOString());
 assert.equal(await catalogMatches(db,"야구",now),null);
});

test("X 작성자가 ‘확인했다’고 해도 확정으로 단정하거나 중요도 점수를 올리지 않는다",()=>{
 const plain={...mk("기술 실험 결과 소식입니다",1,before,"x"),topic:"최신 기술"};
 const opts={now,check:engine.comparison(plain,[],[feedOk])};
 const basic=engine.priority(plain,opts);
 for(const text of ["결과를 확인했다","확정","최초 성공","승인","confirmed"]){
   const said=engine.priority({...plain,title:plain.title+" "+text,metrics:{score:999999}},opts);
   assert.equal(said.score,basic.score);
   assert.match(said.reasons[0],/최신 기술.*기관 발표.*찾지 못했어요/);
   assert.doesNotMatch(said.reasons.join(" "),/확정|승인|성공|진행 상황/);
 }
 const offline=engine.priority(plain,{now,check:engine.comparison(plain,[],[])});
 assert.match(offline.reasons[0],/연결이 지연/);assert.doesNotMatch(offline.reasons[0],/찾지 못했/);
});
test("X에 연결된 공식 발표가 있으면 실제 출처를 선정 이유에 표시한다",()=>{
 const x={...mk("누리호 6차 발사 16시 확정",5,after,"x"),topic:"우주"};
 const check=engine.comparison(x,[next],[feedOk]);
 assert.equal(check.matches.length,1);
 assert.match(engine.priority(x,{now,check}).reasons[0],/NASA 발표/);
});

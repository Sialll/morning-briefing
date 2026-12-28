import test from "node:test";
import assert from "node:assert/strict";
import { indexItems,sharedItems,statusLink,searchX } from "../src/x-posts.js";
import { searchNews } from "../src/news-search.js";
import { alertsReader,extractStatusLinks,talkwalkerURL } from "../src/x-alerts.js";
import worker from "../src/worker.js";

const cutoff=new Date("2026-12-24T05:00:00.000Z"), base="https://brief.aajoayo.com";
const xml=(...entries)=>"<rss><channel>"+entries.join("")+"</channel></rss>";
const google="https://news.google.com/rss/articles/abcdefghij?oc=5";
const link="https://x.com/space/status/1234567890123456789";
const entry=(title="우주에서 본 지구의 모습입니다.",url=google,source="https://x.com",minutes=20,label="X")=>
  '<item><title>'+title+' - '+label+'</title><link>'+url+'</link><pubDate>'+
    new Date(+cutoff-minutes*60000).toUTCString()+'</pubDate><source url="'+source+'">'+label+'</source></item>';
const body=(path,data)=>new Request(base+path,{method:"POST",headers:{origin:base,"content-type":"application/json"},body:JSON.stringify(data)});
const feed=raw=>new Response(raw,{headers:{"Content-Type":"application/rss+xml"}});
test("공개 색인에서 X 출처와 개별 링크가 있는 주제 일치 발췌만 취한다",()=>{
  const result=indexItems(xml(entry(),entry("기사가 아닌 척한 우주 광고",google+"1","https://x.com.example.com"),
    entry("새로운 화성 탐사 계획 소식",link),entry("우주 관련 기사 제목",link,"https://example.org"),
    entry("우주 과학 연구 결과입니다.",link+"?ref=tracking"),entry("한 우주 사업 뉴스","https://x.com/space"),
    entry("지구와 우주의 상호 작용",google+"2","https://x.com",1440),entry("이후 시점 우주 기사",google+"3","https://x.com",-1),
    entry("우주에서 본 지구의 모습입니다.",google+"4"),entry("우주 투자 리딩방 소개합니다",google+"5")),"우주",cutoff);
  assert.equal(result.length,2);
  assert.deepEqual(new Set(result.map(i=>i.url)),new Set([link,google]));
  assert.ok(result.every(i=>i.kind==="x"&&i.source==="X"&&i.provider==="Google 공개 색인"));
  assert.throws(()=>indexItems("<html>사인인</html>","우주",cutoff));
});
test("긴 글에서 키워드를 살리며 외부 단축 링크와 이메일을 제거한다",()=>{
  const title="a".repeat(310)+" 달 탐사와 우주 실험 user@example.com https://t.co/aaa";
  const [post]=indexItems(xml(entry(title)),"우주",cutoff);
  assert.ok(Array.from(post.title).length<=148);
  assert.match(post.title,/우주/);
  assert.doesNotMatch(post.title,/@|t\.co/);
});
test("X 출처가 뉴스 공급자 결과에 섞여도 뉴스 문서로 분류하지 않는다",async t=>{
  t.mock.method(globalThis,"fetch",async()=>feed(xml(entry())));
  assert.equal((await searchNews("우주",cutoff)).items.length,0);
});
test("외부 공유 자료는 X 원문 주소만 추리고 시간과 공유 출처를 구분한다",()=>{
  const hit={created_at:cutoff.toISOString(),title:"New AI observations in space",url:link};
  const items=sharedItems({hits:[hit,{...hit,url:"https://example.org/story"},{...hit,url:link+"?s=20"}]},"AI",cutoff);
  assert.equal(items.length,1);assert.match(items[0].provider,/공유 제목/);
  assert.equal(statusLink("https://twitter.com/space/status/1234567890123456789/photo/1"),link);
  assert.equal(statusLink("https://x.com.attacker.example/abc/status/1234567"),"");
});
test("기술 분류의 연관 검색어를 명시하고 한국어 원어를 먼저 시도한다",async t=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",async a=>{
    const url=new URL(a);calls.push(url.searchParams.get("q"));
    return feed(calls.length===1?xml():xml(entry("이번 달 발표한 신기술 소식")));
  });
  const result=await searchX("최신 기술",cutoff);
  assert.equal(result.items[0].viaKeyword,"신기술");assert.match(calls[0],/최신/);assert.match(calls[1],/신기술/);
});
test("공개 X 조회는 X API나 Solar를 호출하거나 키워드를 다른 서비스에 전달하지 않는다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:+cutoff});
  const urls=[];
  t.mock.method(globalThis,"fetch",async(a,o)=>{
    const url=new URL(a);urls.push(url);
    assert.equal(o.credentials,"omit");assert.equal(o.redirect,"manual");
    return feed(xml(entry()));
  });
  const response=await worker.fetch(body("/api/now/x",{keyword:"우주",daily:false}),{APP_ORIGIN:base},{});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.items[0].source,"X");assert.equal(data.items[0].url,google);
  assert.equal(urls.length,1);assert.equal(urls[0].hostname,"news.google.com");assert.match(urls[0].searchParams.get("q"),/^site:x\.com /);
});
test("정상 0건과 일시적인 X 출처 장애를 구분한다",async t=>{
  let fail=false;
  t.mock.method(globalThis,"fetch",async url=>new URL(url).hostname==="news.google.com"?
    (fail?new Response("",{status:503}):feed(xml())):Response.json({hits:[]}));
  assert.equal((await searchX("증시",cutoff)).status,"empty");
  fail=true;
  const result=await searchX("증시",cutoff);
  assert.equal(result.status,"error");assert.match(result.warning,/확인/);
});
test("알림 파일에서 직접 연결되는 X 주소만 보관하고 추적 매개변수와 중복을 제거한다",()=>{
  const msg='To: private@example.org\r\n\r\n<a href=3D"'+link+'?ref=abc">기사</a>'+
    "\nhttps://twitter.com/space/status/1234567=\r\n890123456789\n"+
    encodeURIComponent("https://x.com/other/status/1234567890123456999?s=1");
  const posts=extractStatusLinks(msg);
  assert.equal(posts.length,2);assert.equal(posts[0].url,link);
  assert.doesNotMatch(JSON.stringify(posts),/private|ref=|s=1|example\.org/);
  assert.equal(extractStatusLinks("https://x.com/abc https://example.org?x=abc").length,0);
});
test("Talkwalker RSS는 정해진 HTTPS 알림 경로만 읽고 응답에 메일·주소·원문을 넣지 않는다",async t=>{
  const addr="https://www.talkwalker.com/alerts/rss/some-example";
  assert.equal(talkwalkerURL(addr),addr);
  for(const value of ["http://www.talkwalker.com/alerts/rss/sample","https://other.org/alerts/rss/id1","https://talkwalker.com@invalid.example/alerts/rss/id",
    "https://www.talkwalker.com/alerts/rss/../settings","https://talkwalker.com/other","https://talkwalker.com/alerts/rss/id#fragment"]){
    assert.equal(talkwalkerURL(value),"");
  }
  const net=t.mock.method(globalThis,"fetch",async(url,opt)=>{
    assert.equal(url,addr);assert.equal(opt.redirect,"manual");assert.equal(opt.credentials,"omit");
    return feed(xml(entry("비공개 알림 내용 포함",link)));
  });
  const path="/api/x/alerts";
  const res=await alertsReader(body(path,{rss:addr}));
  const reply=await res.text();
  assert.match(reply,/space\/status/);assert.doesNotMatch(reply,/비공개 알림|some-example/);assert.equal(net.mock.callCount(),1);
  assert.match(res.headers.get("cache-control"),/no-store/);
});
test("X와 알림은 다른 출처에서 실행되지 않으며 보관함은 인증과 서버 데이터가 필요 없다",async()=>{
  for(const path of ["/api/now/x","/api/x/alerts"]){
    const req=body(path,{keyword:"증시"});req.headers.set("origin","https://other.org");
    assert.equal((await worker.fetch(req,{APP_ORIGIN:base},{})).status,403);
  }
  const res=await worker.fetch(new Request(base+"/saved"),{APP_ORIGIN:base},{});
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/보관함 검색/);assert.doesNotMatch(html,/BRIEF_PASSWORD|SOLAR_API_KEY|\/admin/);
});

test("오탐을 부르는 이름·무관한 실시간 태그를 제외한다",()=>{
  const items=indexItems(xml(entry("하우주 팬미팅 오늘 출발, 우주처럼 빛나!"),entry("항공우주 연구와 위성 발사 결과",google+"1")),"우주",cutoff);
  assert.equal(items.length,1);assert.match(items[0].title,/위성/);
  assert.equal(indexItems(xml(entry("가을 스포츠 금메달 소식 :: 방금 지진 학생총회 우주")),"지진",cutoff).length,0);
});
test("공용 기본 주제만 미리 읽고 갱신 실패 시 표시한 시각과 결과를 유지한다",async t=>{
  const {indexRecord,refreshIndex,xResult}=await import("../src/x-posts.js");
  t.mock.timers.enable({apis:["Date"],now:+cutoff});
  const data=indexItems(xml(entry()),"우주",cutoff);
  const seed=indexRecord("우주",data,cutoff);
  assert.equal(indexRecord("사용자키워드",data,cutoff),null);
  const db={prepare:()=>({bind:()=>({first:async()=>({value:seed.value,updated_at:seed.stamp})})})};
  const net=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:503}));
  assert.equal(await refreshIndex(db,"사용자키워드",cutoff),false);
  const stored=await xResult("우주",cutoff,{DB:db});
  assert.equal(net.mock.callCount(),0);assert.equal(stored.items.length,1);
  const failed=await xResult("우주",cutoff,{DB:db},true);
  assert.equal(failed.items.length,1);assert.equal(failed.status,"partial");assert.equal(failed.indexAt,seed.stamp);
  t.mock.timers.setTime(+cutoff+86400000);
  assert.equal((await xResult("우주",new Date(),{DB:db})).items.length,0);
});

test("원문이 대조된 공개 색인은 정규 게시물 주소와 계정을 제공하고 타 출처와 비정상 주소는 무시한다",async t=>{
 const {indexRecord,xResult}=await import("../src/x-posts.js");
 t.mock.timers.enable({apis:["Date"],now:+cutoff});
 const raw=indexItems(xml(entry()),"우주",cutoff)[0];
 for(const direct of [link,link+"?tracking=1","https://x.com.example.org/space/status/123456789","https://elsewhere.example/"]){
  const seed=indexRecord("우주",[raw,{...raw,originalUrl:direct}],cutoff);
  const db={prepare:()=>({bind:()=>({first:async()=>({value:seed.value,updated_at:seed.stamp})})})};
  const result=(await xResult("우주",cutoff,{DB:db})).items[0];
  assert.equal(result.url,direct.startsWith(link)?link:google);
  assert.equal(result.author,direct.startsWith(link)?"space":undefined);
  assert.equal(result.originalUrl,undefined);
 }
});

test("일시적인 공개 색인 503은 동일한 요청을 한 번 더 보내 복구한다",async t=>{
  const urls=[];
  t.mock.method(globalThis,"fetch",async url=>{
    urls.push(String(url));
    return urls.length===1?new Response("",{status:503}):feed(xml(entry()));
  });
  const result=await searchX("우주",cutoff);
  assert.equal(result.status,"ok");assert.equal(urls.length,2);assert.equal(urls[0],urls[1]);
});
test("접근 거절, 사용량 제한, 대기 안내가 있는 응답은 재시도하지 않는다",async t=>{
  let attempts=0,status,headers;
  t.mock.method(globalThis,"fetch",async url=>{
    if(new URL(url).hostname!=="news.google.com")return Response.json({hits:[]});
    attempts++;return new Response("",{status,headers});
  });
  for([status,headers] of [[403,{}],[429,{}],[503,{"Retry-After":"120"}]]){
    attempts=0;assert.equal((await searchX("야구",cutoff)).status,"error");assert.equal(attempts,1);
  }
});
test("공개 주제 정상 0건은 확인 시각만 갱신하고 오류 시각은 기록하지 않는다",async t=>{
 const {indexRecord,refreshIndex}=await import("../src/x-posts.js");
 t.mock.timers.enable({apis:["Date"],now:+cutoff+600000});
 const seed=indexRecord("우주",indexItems(xml(entry()),"우주",cutoff),cutoff);
 let stored={value:seed.value,updated_at:seed.stamp},fail=false;
 const db={prepare:()=>({bind:(key,value,updated_at)=>({first:async()=>stored,run:async()=>{stored={value,updated_at};return {meta:{changes:1}};}})})};
 t.mock.method(globalThis,"fetch",async url=>new URL(url).hostname==="news.google.com"?
   (fail?new Response("",{status:429}):feed(xml())):Response.json({hits:[]}));
 const newer=new Date(+cutoff+600000);
 assert.equal(await refreshIndex(db,"우주",newer),true);
 assert.equal(stored.updated_at,newer.toISOString());assert.equal(JSON.parse(stored.value).length,1);
 fail=true;assert.equal(await refreshIndex(db,"우주",new Date(+newer+60000)),false);
 assert.equal(stored.updated_at,newer.toISOString());
 fail=false;assert.equal(await refreshIndex(db,"우주",new Date(+cutoff+3*86400000)),true);
 assert.deepEqual(JSON.parse(stored.value),[]);
});
test("반응 확인 경로는 같은 출처의 공개 참조만 받아들인다",async()=>{
 const path="/api/now/x-counts",env={APP_ORIGIN:base};
 const good={ids:["d".repeat(64)]};
 for(const value of [{ids:[google]},{...good,url:google},[],{ids:Array(9).fill(good.ids[0])}]){
   assert.equal((await worker.fetch(body(path,value),env,{})).status,400);
 }
 const foreign=body(path,good);foreign.headers.set("Origin","https://outside.example");
 assert.equal((await worker.fetch(foreign,env,{})).status,403);
 assert.equal((await worker.fetch(body(path,good),env,{})).status,200);
});

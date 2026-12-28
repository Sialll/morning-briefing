// Local workerd simulation. All RSS, Naver and Solar responses are test fixtures.
const root=require("node:path").resolve(process.env.TEST_BUNDLE_DIR||"test/.bundle");
const {Miniflare,convertV4MiniflareOptions}=require(process.env.MF || "miniflare");
const fs=require("node:fs"),assert=require("node:assert/strict");
const origin="https://test.example.org";
let mode="normal",count=0,bing=0,shares=0,naver=0;
const rss=raw=>new Response("<rss><channel>"+raw+"</channel></rss>",{headers:{"content-type":"application/rss+xml"}});
const newsItem=(title="프로야구 경기 기록",x=true)=>"<item><title>"+title+"</title><source url=\""+(x?"https://x.com":"https://www.news.co.kr")+"\">"+(x?"X":"서울뉴스")+"</source><link>https://news.google.com/rss/articles/ABCDEFGHIJKLMNOP</link><pubDate>"+new Date(Date.now()-60000).toUTCString()+"</pubDate></item>";
(async()=>{
const mf=new Miniflare(convertV4MiniflareOptions({
 name:"reader",modules:true,modulesRoot:root,scriptPath:root+"/cloud.js",d1Databases:["DB"],
 durableObjects:{SEARCH_RELAY:{className:"SearchRelay",useSQLite:true}},
 bindings:{APP_ORIGIN:origin,ISSUE_ARCHIVE:"1",NAVER_CLIENT_ID:"fixture_client",NAVER_CLIENT_SECRET:"fixture_hidden"},
 compatibilityDate:"2026-12-15",outboundService:async req=>{
   const url=new URL(req.url),host=url.hostname;
   if(host!=="naverapihub.apigw.ntruss.com")assert(!req.headers.has("x-ncp-apigw-api-key"));
   if(host==="news.google.com"){
     count++;
     await new Promise(done=>setTimeout(done,260));
     if(mode==="throttle")return new Response(null,{status:429,headers:{"Retry-After":"80"}});
     if(mode==="empty")return rss("");
     return rss(newsItem());
   }
   if(host==="hn.algolia.com"){shares++;return Response.json({hits:[]});}
   if(host==="www.bing.com"){bing++;return rss("");}
   if(host==="naverapihub.apigw.ntruss.com"){
     naver++;
     assert.equal(req.headers.get("x-ncp-apigw-api-key"),"fixture_hidden");
     return Response.json({items:[{title:"<b>야구</b> 시즌을 앞두고 경기장 공개",originallink:"https://www.example.org/article/123",pubDate:new Date(Date.now()-120000).toUTCString()}]});
   }
   throw Error("unexpected "+url.hostname);
 }
}));
try{
 const db=await mf.getD1Database("DB");
 const sql=fs.readFileSync('./schema.sql','utf8').replace(/--[^\n]*/g,'').replace(/\s+/g,' ').split(';').map(s=>s.trim()).filter(Boolean);
 for(const stmt of sql)await db.prepare(stmt).run();
 async function post(keyword,path="x",retry=true){
   const res=await mf.dispatchFetch(origin+"/api/now/"+path,{method:"POST",headers:{Origin:origin,"content-type":"application/json"},
    body:JSON.stringify(path==="naver"?{keyword,consent:true}:{keyword,retry})});
   const raw=await res.text();
   assert.doesNotMatch(raw,/fixture_|secret|binding/i);assert.equal(res.status,200,raw.slice(0,200));return JSON.parse(raw);
 }
 const health=async()=>await (await mf.dispatchFetch(origin+"/api/briefing")).json();
 const before=await health();assert.equal(before.searchSources.length,13);
 const out=await Promise.all(Array.from({length:7},()=>post("야구")));
 console.log("same keyword clients",out.map(v=>v.status),"Google",count);assert.equal(count,1);
 for(const data of out){assert.equal(data.status,"ok",data.warning);assert.equal(data.items.length,1);}
 mode="empty";
 const zero=await post("야구");assert.equal(zero.status,"empty");assert.equal(count,2);
 const news=await post("야구","naver");assert.equal(news.items[0].provider,"네이버 뉴스");assert.equal(naver,1);
 assert.equal(count,2);
 const ordinary=await post("야구","search");assert.equal(ordinary.status,"empty");assert.equal(naver,1);
 assert.equal(count,4);
 mode="throttle";
 const [a,b,c]=await Promise.all([post("야구"),post("야구"),post("야구")]);
 assert.equal(a.status,"error");assert.equal(b.status,"error");assert.equal(c.status,"error");
 const later=await post("농구");
 assert.equal(later.reason,"RSS HTTP 429");assert(later.retryAt);assert.equal(count,5);
 const alt=await post("야구","naver");assert.equal(alt.provider,"네이버 뉴스");assert.equal(alt.items.length,1);assert.equal(count,5);
 const badOrigin=await mf.dispatchFetch(origin+"/api/now/naver",{method:"POST",headers:{Origin:"https://foreign.example.org","content-type":"application/json"},body:JSON.stringify({keyword:"야구",consent:true})});
 assert.equal(badOrigin.status,403);assert.equal(naver,2);
 const page=await (await mf.dispatchFetch(origin+"/now")).text();
 assert.match(page,/id="naver-include"[^>]*checked/);assert.doesNotMatch(page,/id="naver-(?:open|view|go)"/);
 const home=await (await mf.dispatchFetch(origin+"/")).text();
 assert.match(home,/id="desk-naver"/);assert.doesNotMatch(home,/fixture_|naverapihub\.apigw|X-NCP-APIGW/i);
 assert.doesNotMatch(page,/fixture_|naverapihub\.apigw|X-NCP-APIGW/i);
 for(const script of page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))new Function(script[1]);
 const data=await health();
 const summary=data.searchSources.find(v=>v.name.startsWith("Google"));
 console.log("health on failure",summary);
 assert.equal(summary.status,"waiting");assert(summary.last);assert(summary.retryAt);
 assert.doesNotMatch(JSON.stringify(data),/야구|농구|fixture_|secret|search\?q/i);
 assert.equal((await db.prepare("SELECT count(*) n FROM meta").first()).n,0);
 console.log("Worker/D1/SQLite Durable Object - cross-client coalescing, retry-after, live empty, Naver, safe status, no visitor rows passed", {count,shares,naver,bing});
}finally{await mf.dispose();}
})().catch(e=>{console.error(e.stack?.slice(0,1600));process.exitCode=1;});

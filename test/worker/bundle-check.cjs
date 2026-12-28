// Local workerd simulation. All RSS, Naver and Solar responses are test fixtures.
const root=require("node:path").resolve(process.env.TEST_BUNDLE_DIR||"test/.bundle");
const {Miniflare,convertV4MiniflareOptions}=require(process.env.MF || "miniflare");
const fs=require('node:fs'),assert=require('node:assert/strict');
const origin="https://test.example.org",description="The rover has completed a series of lunar terrain tests.",title="NASA lunar rover trial";
let charges=0;const fixedPublished=new Date(Date.now()-240000).toUTCString();
(async()=>{
const mf=new Miniflare(convertV4MiniflareOptions({
  name:'reader',modules:true,modulesRoot:root,scriptPath:root+"/cloud.js",d1Databases:['DB'],
  bindings:{APP_ORIGIN:origin,BRIEF_PASSWORD:'offline',SOLAR_API_KEY:'offline-only'},
  compatibilityDate:"2026-12-15",outboundService:async req=>{
    const u=new URL(req.url);
    if(u.hostname==="www.nasa.gov"){
      const now=fixedPublished;
      return new Response('<rss><channel><item><title>'+title+'</title><description>'+description+'</description><link>https://www.nasa.gov/story/rover</link><pubDate>'+now+'</pubDate></item></channel></rss>',{headers:{'content-type':'application/rss+xml'}});
    }
    if(u.hostname==="api.upstage.ai"){
      charges++;
      assert.equal(req.headers.get('authorization'),'Bearer offline-only');
      const payload=await req.json(),items=JSON.parse(payload.messages[1].content).items;
      assert.equal(items[0].description,'[P1-1] '+description);
      return Response.json({choices:[{message:{content:JSON.stringify({priority:[1],items:[{i:1,translation:'달 탐사차 주행 시험',summary:'달 탐사차가 여러 차례 지형 시험을 마쳤다.',evidence:'P1-1'}]})}}]});
    }
    throw Error("Unexpected host "+u.hostname);
  }
}));
try {
 const db=await mf.getD1Database("DB");
 const sql=fs.readFileSync('./schema.sql','utf8').replace(/--[^\n]*/g,'').replace(/\s+/g,' ').split(';').map(s=>s.trim()).filter(Boolean);
 for(const stmt of sql)await db.prepare(stmt).run();
 for(const page of ["/","/now","/saved"]){
   const r=await mf.dispatchFetch(origin+page);assert.equal(r.status,200);const h=await r.text();assert.doesNotMatch(h,/offline-only|__CSP_NONCE__/);for(const script of h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))new Function(script[1]);
 }
 assert.equal(charges,0);
 for(let n=0;n<2;n++){
  const res=await mf.dispatchFetch(origin+'/api/now/solar',{method:"POST",headers:{Origin:origin,'content-type':'application/json'},body:JSON.stringify({keywords:'우주'})});
  const data=await res.json();assert.equal(res.status,200);assert.equal(data.state,'ready',data.state);assert.equal(data.cached,Boolean(n));
  assert.equal(data.items[0].title,title);assert.equal(data.items[0].evidence,description);
  assert.equal(data.items[0].translation,'달 탐사차 주행 시험');assert.equal(charges,1);
 }
 console.log("Worker bundle and SQLite passed: page CSP, no auto charges, one Solar call, cached result and proof.");
}finally {await mf.dispose()}
})().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1})

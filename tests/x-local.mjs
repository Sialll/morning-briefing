import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {localXClient} from "../src/x-local.js";
import {nowPage} from "../src/now-page.js";

const schema="space-briefing.posts/v1";
const linked="https://x.com/Nasa/status/2135954947086938505";
class Element {
  value="";children=[];listeners={};textContent="";dataset={};
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  addEventListener(event,fn){this.listeners[event]=fn;}
  emit(event,params={}){return this.listeners[event](params);}
  get text(){return this.textContent+" "+this.children.map(c=>c.text).join(" ");}
}
function mount(){
  const nodes=new Map(),store=new Map(),requests=[];
  const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  const context={
    document:{getElementById:get,createElement:()=>new Element()},library:null,
    fetch:()=>requests.push("network"),
    localStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)??null,removeItem:k=>store.delete(k)}
  };
  const api=vm.runInNewContext(localXClient+"\nlocalX",context);
  const set=value=>{get("x-accounts").value=value;get("x-apply").emit("click");};
  const parse=async text=>{
    get("x-data").files=[{text:async()=>text,size:text.length}];
    await get("x-data").emit("change");
  };
  get("keywords").value="재사용 발사체, 달 착륙선";
  return {get,store,requests,api,set,parse};
}
const post=(user,id,text,age=600000)=>({url:"https://x.com/"+user+"/status/"+id+"?ref=mail",text,created_at:new Date(Date.now()-age).toISOString()});
test("계정+주제+시각을 적용하고 비공개 문구를 브라우저 저장소와 서버에 쓰지 않는다",async()=>{
 const {set,get,parse,store,requests}=mount();
 set("@NASA, @nasa");
 const docs=[post("NASA",123456789,"오늘 날씨가 좋네요"),post("another",123456780,"달 착륙선"),
   post("NASA",123456781,"재사용 발사체 시험, 연락처 test@example.org"),post("NASA",123456782,"달 착륙선",86410000),
   post("NASA",123456783,"재사용 발사체",-600000),post("NASA",123456781,"재사용 발사체 시험")];
 await parse(JSON.stringify({schema,posts:docs}));
 assert.match(get("x-local-status").text,/6건 중 최근 24시간 일치 1건/);
 assert.match(get("x-local-posts").text,/@nasa · 재사용 발사체 · 123456781/);
 assert.doesNotMatch(get("x-local-posts").text,/example|연락처|ref=|달 착륙선/);
 assert.equal([...store.values()].join(""),"@nasa");assert.equal(requests.length,0);
 get("x-all").emit("click");assert.match(get("x-local-status").text,/일치 2건/);
 assert.equal(store.size,0);
 get("keywords").value="없는키워드";get("x-local-again").emit("click");
 assert.match(get("x-local-status").text,/일치 0건/);
 get("x-local-clear").emit("click");assert.equal(get("x-local-status").text.trim(),"");
});
test("프로필, 사용자 정보, 도메인을 위장한 링크와 알 수 없는 작성자를 걸러낸다",()=>{
 const {set,api,get}=mount();
 set("@nasa,ESA");assert.ok(api.accepts({url:linked}));
 for(const url of ["https://x.com.evil.org/nasa/status/123456","https://x.com/i/web/status/123456",
   "https://x.com/nasa","https://news.google.com/rss/articles/01234567890","https://x.com/other/status/123456"]){
   assert.equal(api.accepts({url}),false);
 }
 assert.equal(new URL(api.search("우주")).searchParams.get("q"),"(from:nasa OR from:esa) 우주");
 set("not-an-account");assert.match(get("x-account-note").text,/밑줄/);assert.equal(api.details(),"@nasa, @esa");
});
test("다른 형식, 용량 초과 또는 지워진 파일은 이전 글을 되살리지 않는다",async()=>{
 const {get,parse}=mount();
 await parse('{"posts":[]}');assert.match(get("x-local-status").text,/JSON/);
 await parse("<!DOCTYPE a><rss/>");assert.match(get("x-local-status").text,/JSON/);
 const file=get("x-data");file.files=[{size:3000000}];await file.emit("change");assert.match(get("x-local-status").text,/2MB/);
 let resolve;
 file.files=[{size:600,text:()=>new Promise(done=>resolve=done)}];
 const wait=file.emit("change");get("x-local-clear").emit("click");
 resolve(JSON.stringify({schema,posts:[post("nasa",1234567,"달 착륙선")]}));
 await wait;assert.equal(get("x-local-posts").children.length,0);
});
test("모바일 화면에서는 관심 계정을 뉴스와 분리하고 서버 요청에는 포함하지 않는다",()=>{
 const html=nowPage({keywords:["AI"],classroom:true});
 assert.match(html,/id="x-options" hidden/);
 assert.match(html,/localX\.search\(group\.keyword\)/);
 assert.doesNotMatch(html,/query\.accounts|\{keywords:editor\.value,accounts/);
 assert.doesNotMatch(nowPage({keywords:["AI"]}),/id="x-accounts"/);
});
test("계정과 게시물 ID는 본문이 아닌 정규 링크를 기준으로 골라 낸다",async()=>{
 const {get,parse,set}=mount();
 set("nasa");get("keywords").value="AI, C++";
 await parse(JSON.stringify({schema,posts:[post("nasa",1239876,"PAID"),post("nasa",1230002,"C++ 글"),
 post("other",1239877,"@nasa AI"),post("nasa",1239878,"AI 기술"),post("nasa",1239879,"[광고] AI 코인 리딩방")]}));
 assert.match(get("x-local-status").text,/일치 2건/);
 assert.doesNotMatch(get("x-local-posts").text,/1239877|1239876|1239879/);
});

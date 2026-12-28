import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { nowPage } from "../src/now-page.js";
import { naverShortcut } from "../src/naver-panel.js";

// Minimal offline DOM. Requests can deliberately complete after abort so we
// check response ownership as well as the transport's cancellation signal.
class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.listeners = {};
    this.dataset = {};
    this.textContent = "";
    this.value = "";
  }
  get text() { return [this.textContent, ...this.children.map(c => c.text)].join(" "); }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  emit(name, event = {}) { this.listeners[name]({preventDefault(){}, ...event}); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
  focus() {}
  setSelectionRange() {}
  scrollIntoView() {}
  getBoundingClientRect() { return {top:0}; }
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const asOf = "2026-12-23T23:00:00.000Z";
const item = {title:"증시 소식", url:"https://news.example.org/1", source:"시험매체", publishedAt:asOf};
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

function mount({hash="", classroom=true, blocked=false, initial={}, respond, daily=null, naver=false, session=new Map()} = {}) {
  const html = nowPage({keywords:["증시"], classroom, daily, naver});
  const source = html.match(/<script [^>]*>([\s\S]*?)<\/script>/)[1];
  const nodes = new Map(), requests = [], storage = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, new Element(id));
    return nodes.get(id);
  };
  get("body").dataset.view = classroom ? "reader" : "admin";
  get("daily").textContent = JSON.stringify(daily);
  get("keywords").value = "증시";
  get("results").hidden = true;
  const localStorage = {
    getItem:key => storage.get(key) ?? null,
    setItem(key, value) {
      if (blocked) throw Error("No storage");
      storage.set(key,value);
    }
  };
  get("news-info").hidden = true;
  const context = {
    document:{body:get("body"),getElementById:get,createElement:tag=>new Element(tag)},
    window:Object.assign(get("window"),{scrollY:0}),innerHeight:800,location:{hash},AbortController,URL,
    setTimeout:(...args)=>setTimeout(...args).unref(),clearTimeout,localStorage,
    sessionStorage:{getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},
    fetch:async (path, options) => {
      const payload = JSON.parse(options.body);
      const req = {path, payload, signal:options.signal};
      requests.push(req);
      const data = await respond?.(req, requests.length) ?? (path.endsWith("/search")
        ? {status:"ok",items:[item],asOf}
        : {keywords:[payload.keywords],groups:[],asOf,...initial});
      return Response.json({ok:true,...data});
    }
  };
  vm.runInNewContext(source, context);
  const lookup = () => get("lookup").emit("click");
  const submit = () => get("editor").emit("submit");
  const retry = () => get("groups").children[0].children.find(c => c.className === "retry").emit("click");
  const edit = (q, isComposing=false) => {
    get("keywords").value = q;
    get("keywords").emit("input",{isComposing});
  };
  return {get, requests, storage, session, lookup, submit, retry, edit, html};
}

test("편집과 한글 조합이 진행 중인 요청을 취소하고 늦은 결과는 화면에 나타나지 않는다", async () => {
  const late = deferred();
  const {lookup,get,requests,edit} = mount({respond:(_,n)=>n===2 ? late.promise : undefined});
  lookup(); await flush();
  get("keywords").emit("compositionstart");
  edit("야",true);
  assert.equal(requests[1].signal.aborted,true);
  assert.equal(get("results").hidden,true);
  edit("야구"); lookup(); await flush();
  late.resolve({status:"ok",items:[{...item,title:"늦은 응답"}]});
  await flush();
  assert.match(get("groups").text,/야구/);
  assert.doesNotMatch(get("groups").text,/늦은 응답/);
  edit(""); lookup();
  assert.equal(get("groups").children.length,0);
  assert.match(get("error").textContent,/하나 이상/);
});

test("저장 응답이 늦어도 새 입력이나 브라우저 저장 내용을 덮어쓰지 않는다", async () => {
  const late=deferred();
  const {get,requests,submit,edit,storage}=mount({respond:()=>late.promise});
  submit(); edit("다른 관심사");
  assert.equal(requests[0].signal.aborted,true);
  late.resolve({keywords:["증시"],groups:[]}); await flush();
  assert.equal(get("keywords").value,"다른 관심사");
  assert.equal(storage.size,0);
  assert.equal(get("results").hidden,true);
  assert.equal(get("save").disabled,false);
});

test("브라우저 저장 실패와 등록 출처 장애를 함께 알린다", async () => {
  const {submit,get}=mount({blocked:true,initial:{registeredUnavailable:true}});
  submit(); await flush();
  assert.match(get("error").textContent,/저장할 수 없어/);
  assert.match(get("error").textContent,/등록한 출처/);
  assert.match(get("groups").text,/증시 소식/);
});

test("아침판 재조회는 최초 날짜와 기준 시각을 유지하고 일부 실패를 정상 0건과 구별한다", async () => {
  const day="2026-12-24";
  const {get,retry,requests}=mount({hash:"#daily",initial:{day},respond:(_,n)=>n===2 ?
    {status:"partial",items:[],warning:"일부 언론사 연결 실패"} : n===3 ? {status:"empty",items:[]} : undefined});
  await flush();
  assert.match(get("groups").text,/일부 언론사 연결 실패/);
  assert.doesNotMatch(get("groups").text,/0건|일치하는 기사가 없어요/);
  assert.match(get("progress").textContent,/08:00/);
  retry(); await flush();
  assert.deepEqual(requests[1].payload,{keyword:"증시",daily:true,day,asOf});
  assert.deepEqual(requests[2].payload,{keyword:"증시",daily:true,day,asOf,retry:true});
  assert.match(get("groups").text,/2026-12-24 아침판/);
  assert.doesNotMatch(get("groups").text,/최근 24시간/);
});

test("실시간 재시도 중이거나 연결에 실패해도 확보한 기사는 유지한다", async () => {
  const late=deferred();
  const {lookup,get,retry,requests}=mount({respond:(_,n)=>n===2 ?
    {status:"partial",items:[item],warning:"일부 확인"} : n===3 ? late.promise : undefined});
  lookup(); await flush();
  assert.match(get("groups").text,/일부 확인/);
  retry();
  assert.match(get("groups").text,/증시 소식/);
  assert.deepEqual(requests[2].payload,{keyword:"증시",daily:false,retry:true});
  late.resolve({status:"error",items:[]}); await flush();
  assert.match(get("groups").text,/증시 소식/);
  assert.match(get("groups").text,/새로 찾기|다시 조회/);
});

test("관리자 아침판의 재시도는 관리자 경로로 최근 24시간을 확인한다", async () => {
  const {get,retry,requests}=mount({classroom:false,daily:{day:"2026-12-24",groups:[{keyword:"증시",status:"error",items:[]}]}});
  retry(); await flush();
  assert.equal(requests[0].path,"/api/admin/now/search");
  assert.deepEqual(requests[0].payload,{keyword:"증시",daily:false,retry:true});
  assert.match(get("groups").text,/최근 24시간/);
});

test("같은 탭에서 반복 조회하면 시각과 새로 찾기 버튼을 표시하고 수동 갱신은 서버로 보낸다", async () => {
  const {lookup,get,retry,requests}=mount();
  lookup(); await flush(); lookup(); await flush();
  assert.match(get("groups").text,/이전 조회 결과/);
  assert.match(get("groups").text,/08:00 기준/);
  assert.match(get("groups").text,/새로 찾기/);
  assert.equal(requests.filter(r=>r.path.endsWith('/search')).length,1);
  retry();await flush();
  assert.deepEqual(requests.at(-1).payload,{keyword:"증시",daily:false,retry:true});
  assert.doesNotMatch(get("groups").text,/이전 조회 결과/);
});

test("반복 조회나 키워드 삭제는 대기 중인 재시도와 이전 조회 결과를 폐기한다", async () => {
  const late=deferred();
  const {get,lookup,retry,requests}=mount({respond:(_,n)=>n===2 ? {status:"empty",items:[]} : n===3 ? late.promise : undefined});
  lookup(); await flush();
  retry(); lookup(); await flush();
  assert.equal(requests[2].signal.aborted,true);
  assert.match(get("groups").text,/증시 소식/);
  get("chips").children[0].emit("click");
  late.resolve({status:"error",items:[]}); await flush();
  assert.equal(get("groups").children.length,0);
  assert.equal(get("results").hidden,true);
});

test("일부 출처만 응답한 수동 갱신도 다음 조회와 같은 목록과 기준 시각을 표시한다", async () => {
  const newer = "2026-12-23T23:02:00.000Z";
  const next = {...item, title:"새로 확인한 기사",url:"https://news.example.org/2",publishedAt:newer};
  const {lookup,get,retry,requests}=mount({respond:(_,n)=>n===3 ?
    {status:"partial",items:[next],asOf:newer,warning:"일부 출처 확인 실패"} : undefined});
  lookup(); await flush(); retry(); await flush();
  assert.doesNotMatch(get("groups").text,/증시 소식/);
  assert.match(get("groups").text,/새로 확인한 기사/);
  assert.match(get("progress").textContent,/08:02/);
  lookup(); await flush();
  assert.doesNotMatch(get("groups").text,/증시 소식/);
  assert.match(get("groups").text,/새로 확인한 기사/);
  assert.match(get("progress").textContent,/08:02/);
  assert.equal(requests.length,4);
});

test("반복 조회 시 등록 피드와 뉴스 기사에 동일한 시점의 결과를 사용한다",async()=>{
  const local = {...item,title:"첫 공식 기사",url:"https://news.example.org/3"};
  const {lookup,get,retry}=mount({respond:(_,n)=>n===1 ?
    {keywords:["증시"],groups:[{keyword:"증시",items:[local]}],asOf} : undefined});
  lookup(); await flush(); lookup(); await flush();
  assert.match(get("groups").text,/첫 공식 기사/);
  assert.match(get("groups").text,/증시 소식/);
  retry(); await flush();
  assert.doesNotMatch(get("groups").text,/첫 공식 기사/);
});

test("X 화면에서 뉴스로 전환해도 같은 키워드의 저장 결과와 출처가 섞이지 않는다",async()=>{
  const {requests,get}=mount({hash:"#x",initial:{groups:[{keyword:"증시",items:[item]}]},respond:({path})=>path==="/api/now/x"?
    {status:"ok",asOf,items:[{...item,title:"오늘의 증시 X 게시물",kind:"x",url:"https://x.com/demo/status/111111111111"}]}:undefined});
  await flush();
  assert.equal(requests[1].path,"/api/now/x");
  assert.match(get("groups").text,/오늘의 증시 X 게시물/);
  assert.doesNotMatch(get("groups").text,/증시 소식/);
  get("news-tab").emit("click");await flush();
  assert.match(get("groups").text,/증시 소식/);
  assert.doesNotMatch(get("groups").text,/오늘의 증시 X 게시물/);
  get("x-tab").emit("click");await flush();
  assert.match(get("groups").text,/이전 조회 결과/);
  assert.match(get("groups").text,/오늘의 증시 X 게시물/);
});
test("뉴스를 저장하고 해제해도 키워드 목록이나 서버에 쓰지 않는다",async()=>{
  const {lookup,get,requests,storage}=mount();
  lookup();await flush();
  const card=get("groups").children[0].children.find(n=>n.tag==="article");
  const button=card.children.find(n=>n.className==="savebar").children[0];
  button.emit("click");
  assert.match(button.text,/저장됨/);
  const saved=JSON.parse(storage.get("morning.reader.library.v1"));
  assert.equal(saved[0].title,item.title);assert.equal(saved[0].kind,"news");
  assert.equal(storage.size,1);assert.equal(requests.length,2);
  button.emit("click");assert.equal(JSON.parse(storage.get("morning.reader.library.v1")).length,0);
});

function sportsBatch(pending) {
 const now=new Date().toISOString();
 const keywords=["축구","야구"];
 return mount({hash:"#x",initial:{keywords},respond:({path,payload})=>{
   if(path==="/api/now/x-counts")return pending.promise;
   if(path!=="/api/now/x")return;
   const word=payload.keyword;
   return {status:"ok",asOf:now,items:Array.from({length:6},(_,i)=>{
     const id=(i+(word==="축구"?0:6)).toString(16);
     return {kind:"x",source:"X",provider:"Google 공개 색인",title:word+" 경기 소식 "+id,url:"https://news.google.com/rss/articles/"+id.repeat(30),signalId:id.repeat(64),publishedAt:now};
   })};
 }});
}
function verified(id){
 return {id,url:"https://x.com/team/status/123456789012345678"+id[0],
   metrics:{likes:3561,views:50132,reposts:10,score:9580,at:new Date().toISOString()}};
}
test("축구와 야구를 돌아가며 4건씩 원문 대조하고 수치를 받기 전에도 게시물부터 표시한다",async()=>{
 const count=deferred();
 const {requests,get}=sportsBatch(count);await flush();
 assert.equal(requests.length,4);
 const req=requests.at(-1);
 assert.equal(req.path,"/api/now/x-counts");
 assert.equal(req.payload.ids.map(x=>x[0]).join(""),"06172839");
 assert.equal(requests.filter(r=>r.payload.deferReactions).length,2);
 assert.match(get("groups").text,/축구 경기/);assert.match(get("groups").text,/야구 경기/);
 assert.equal(get("x-reactions").disabled,true);
 count.resolve({state:"ready",items:[verified("2".repeat(64)),verified("8".repeat(64))]});await flush();
 assert.equal(get("x-reactions").disabled,false);assert.match(get("x-measured").text,/2건/);
 for(const group of get("groups").children){
   const first=group.children.find(x=>x.tag==="article");
   assert.match(first.text,/3,561/);assert.match(first.text,/@team/);
 }
 get("x-order").value="time";get("x-order").emit("change");
 assert.equal(requests.length,4);
 get("x-reactions").emit("click");await flush();
 const retry=requests.at(-1);
 assert.ok(!retry.payload.ids.some(id=>["2","8"].includes(id[0])));
 assert.equal(requests.filter(r=>r.path.includes("solar")).length,0);
});
test("반응 대조 중 검색어를 바꾸면 이전 원문과 수치가 다음 결과에 나타나지 않는다",async()=>{
 const count=deferred(),{requests,get,edit}=sportsBatch(count);
 await flush();
 const req=requests.at(-1);
 assert.equal(req.path,"/api/now/x-counts");
 edit("기상");assert.equal(req.signal.aborted,true);
 count.resolve({state:"ready",items:[verified("2".repeat(64))]});
 await flush();assert.equal(get("results").hidden,true);assert.doesNotMatch(get("groups").text,/@team/);
});

test("외부 X 오류 때 이 브라우저에서 저장한 같은 주제의 최신 조회만 사용하고 정상 0건을 가리지 않는다",async()=>{
 const end=Date.now(),stamp=seconds=>new Date(end-seconds*1000).toISOString();
 let status="error";
 const {storage,get,retry}=mount({hash:"#x",initial:{keywords:["야구"],asOf:stamp(0)},respond:({path})=>
   path==="/api/now/x"?{status,items:[],asOf:stamp(0)}:undefined});
 storage.set("morning.reader.keywords.v1",JSON.stringify(["야구","축구"]));
 const row={title:"최근 야구 소식",kind:"x",source:"X",url:"https://x.com/team/status/1234567890123456789",publishedAt:stamp(7200),checkedAt:stamp(900),versions:[],keyword:"야구"};
 storage.set("morning.reader.issue-history.v1",JSON.stringify([row,
    {...row,keyword:"축구",title:"다른 키워드",url:row.url+"1"},
    {...row,title:"지난 조회",checkedAt:stamp(1800),url:row.url+"2"},
    {...row,title:"지난 기간",publishedAt:stamp(86500),url:row.url+"3"},
    {...row,title:"일반 뉴스",kind:"news",url:row.url+"4"}
 ]));await flush();
 assert.match(get("groups").text,/최근 야구 소식/);assert.match(get("groups").text,/이 브라우저에서/);
 assert.doesNotMatch(get("groups").text,/다른 키워드|지난 조회|지난 기간|일반 뉴스/);
 status="empty";retry();await flush();assert.doesNotMatch(get("groups").text,/최근 야구 소식/);
});

test("이미 확인한 수치와 이번에 받은 수치를 합산하고 같은 화면 재방문 시 미확인을 자동 재요청하지 않는다",async()=>{
 const now=new Date().toISOString(),ids=["1","2","3"].map(v=>v.repeat(64));
 const items=ids.map((id,i)=>({kind:"x",source:"X",title:"공개 게시물 시험 "+i,publishedAt:now,
    ...(i===0?verified(id):{signalId:id,url:"https://news.google.com/rss/articles/"+id})}));
 const {requests,get}=mount({hash:"#x",initial:{asOf:now},respond:({path})=>path==="/api/now/x"?
   {status:"ok",items,asOf:now}:path==="/api/now/x-counts"?{state:"ready",items:[verified(ids[1])]}:undefined});
 await flush();assert.match(get("x-measured").text,/전체 3건 중 2건/);
 get("news-tab").emit("click");await flush();get("x-tab").emit("click");await flush();
 assert.match(get("x-measured").text,/전체 3건 중 2건/);
 assert.equal(requests.filter(r=>r.path.endsWith("/x-counts")).length,1);
 assert.equal(get("x-reactions").hidden,false);
 get("x-reactions").emit("click");await flush();
 assert.deepEqual(requests.at(-1).payload.ids,[ids[2]]);
});

test("서로 다른 날에 재시도가 가능하면 검색처 이름과 한국 시간 날짜를 함께 알려준다",async()=>{
  const retryAt=new Date(Date.now()+86400000).toISOString();
  const {lookup,get}=mount({classroom:true,respond:req=>req.path.endsWith("/search")?
    {status:"partial",items:[item],asOf,mode:"combined",reason:"RSS HTTP 503",retryAt,retryProvider:"Bing 뉴스"}:undefined});
  lookup();await flush();
  const text=get("groups").text;
  assert.match(text,/Bing 뉴스 서비스 일시 중단/);
  const expected=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",month:"numeric",day:"numeric",
    hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(new Date(retryAt));
  assert.ok(text.includes(expected));
});

const hubPath="/api/now/naver";
const hubItems=["두 번째 날짜","첫 번째 날짜","세 번째 날짜","네 번째 날짜"].map((title,i)=>({
  title:"독립 결과 "+title,url:"https://media.example.org/article/"+i,source:"media.example.org",
  description:"필터링하지 않은 독립 설명 "+i,publishedAt:"2025-01-0"+(i+1)+"T12:00:00Z"
}));
const naverCalls=client=>client.requests.filter(r=>r.path===hubPath);
const mockNews=({path})=>path===hubPath?{items:hubItems}:undefined;
function setNaver(client,checked){
  const box=client.get("naver-include");
  box.checked=checked;box.emit("change");
}

test("즉시 조회 한 번으로 두 검색을 시작하고 일반 검색을 기다리지 않고 네이버를 독립적으로 표시한다",async()=>{
  const late=deferred();
  const c=mount({naver:true,respond:req=>req.path.endsWith("/search")?late.promise:mockNews(req)});
  assert.match(c.html,/id="naver-include"[^>]+checked/);
  assert.doesNotMatch(c.html,/id="naver-(open|view|go)"/);
  assert.equal(c.requests.length,0);
  c.lookup();await flush();
  assert.deepEqual(c.requests.map(r=>r.path),["/api/now","/api/now/search",hubPath]);
  assert.deepEqual(naverCalls(c)[0].payload,{keyword:"증시",consent:true});
  const pair=c.get("groups").children[0];
  const [left,right]=pair.children;
  assert.match(left.text,/일반 뉴스.*최근 24시간.*출처 찾는 중/);
  assert.match(right.text,/네이버 뉴스.*정확도순.*NAVER 오픈 API.*4건.*두 번째 날짜.*첫 번째 날짜.*세 번째 날짜.*네 번째 날짜/);
  assert.doesNotMatch(right.text,/보관함|저장|Solar|증시 소식/);
  assert.equal(c.get("news-info").hidden,false);
  assert.equal(c.storage.size,0);
  late.resolve({status:"ok",items:[item],asOf});await flush();
  assert.match(left.text,/증시 소식/);
  assert.doesNotMatch(left.text,/독립 결과/);
  assert.equal(pair.children[1],right);
  assert.doesNotMatch(JSON.stringify([...c.session,...c.storage]),/독립 결과|독립 설명|media\.example/);
  c.lookup();await flush();
  assert.equal(naverCalls(c).length,2);
  assert.equal(c.requests.filter(r=>r.path.endsWith("/search")).length,1);
  assert.doesNotMatch(JSON.stringify([...c.session,...c.storage]),/독립 결과|독립 설명/);
});

test("저장하고 바로 조회는 검증된 주제마다 한 번씩 네이버를 호출하고 원래 출력 순서를 지킨다",async()=>{
  const wait=deferred();
  const c=mount({naver:true,initial:{keywords:["증시","공시","과학"]},respond:({path,payload})=>{
    if(path===hubPath)return payload.keyword==="증시"?wait.promise:payload.keyword==="공시"?{items:[]}:{items:[hubItems[2]]};
  }});
  c.edit("증시, 공시, 증시, 과학");c.submit();await flush();
  assert.equal(naverCalls(c).length,1);
  assert.equal(c.get("news-jump").children.length,3);
  assert.equal(c.get("groups").children.length,3);
  assert.match(c.get("groups").children[2].text,/대기 중/);
  wait.resolve({items:[hubItems[2],{unavailable:true},hubItems[0]]});await flush();
  assert.deepEqual(naverCalls(c).map(r=>r.payload.keyword),["증시","공시","과학"]);
  assert.deepEqual(JSON.parse(c.storage.get("morning.reader.keywords.v1")),["증시","공시","과학"]);
  assert.doesNotMatch(JSON.stringify([...c.session,...c.storage]),/독립 결과|독립 설명/);
  const [a,b,d]=c.get("groups").children;
  assert.match(a.children[1].text,/2건.*표시 불가 1건.*세 번째 날짜.*표시하지 않았어요.*두 번째 날짜/);
  assert.match(b.children[1].text,/0건.*일치하는 기사가 없어요/);
  assert.match(d.children[1].text,/과학.*1건.*세 번째 날짜/);
  assert.match(c.get("naver-progress").textContent,/네이버 뉴스 3건/);
  a.children[0].children[1].children.find(e=>e.className==="retry").emit("click");await flush();
  assert.equal(naverCalls(c).length,3);
});

test("한도 응답이면 남은 네이버 요청을 멈추고 일반 뉴스와 0건을 구별한다",async()=>{
  const c=mount({naver:true,initial:{keywords:["증시","야구","과학"]},respond:({path})=>path===hubPath?
    {unavailable:true,error:"네이버 검색 한도에 도달했어요.",items:[],retryAt:new Date(Date.now()+60000).toISOString()}:undefined});
  c.lookup();await flush();
  assert.equal(naverCalls(c).length,1);
  assert.equal(c.requests.filter(r=>r.path.endsWith("/search")).length,3);
  for(const pair of c.get("groups").children){
    assert.match(pair.children[0].text,/증시 소식/);
    assert.match(pair.children[1].text,/확인 필요.*한도.*이후/);
    assert.doesNotMatch(pair.children[1].text,/일치하는 기사|0건/);
  }
  assert.match(c.get("naver-progress").textContent,/3개 키워드 확인 필요/);
  assert.doesNotMatch(c.get("naver-progress").textContent,/0건/);
  assert.match(c.get("regular-total").textContent,/일반 뉴스 3건/);
});

test("네이버 응답 실패가 다음 주제나 일반 뉴스 결과를 막지 않고 일반 뉴스 오류도 네이버를 막지 않는다",async()=>{
  const c=mount({naver:true,initial:{keywords:["증시","테스트"]},respond:({path,payload})=>{
    if(path===hubPath&&payload.keyword==="증시")throw new TypeError("연결 실패");
    if(path.endsWith("/search")&&payload.keyword==="테스트")return {status:"error",items:[],error:"일반 검색 중단"};
    return mockNews({path});
  }});
  c.lookup();await flush();
  const [a,b]=c.get("groups").children;
  assert.match(a.children[0].text,/증시 소식/);assert.match(a.children[1].text,/확인 필요/);
  assert.match(b.children[0].text,/일반 검색 중단/);assert.match(b.children[1].text,/독립 결과/);
  assert.equal(naverCalls(c).length,2);
});

test("편집, 선택 해제, 탭 이탈, 조회 종류 변경은 네이버 대기열과 늦은 응답을 취소한다",async()=>{
  for(const cancel of [c=>c.edit("다른 검색어"),c=>setNaver(c,false),c=>c.get("window").emit("pagehide"),c=>c.get("x-tab").emit("click")]){
    const late=deferred();
    const c=mount({naver:true,initial:{keywords:["증시","과학"]},respond:({path})=>path===hubPath?late.promise:undefined});
    c.lookup();await flush();
    cancel(c);
    assert.equal(naverCalls(c)[0].signal.aborted,true);
    late.resolve({items:hubItems});await flush();
    assert.equal(naverCalls(c).length,1);
    assert.equal(c.get("news-info").hidden,true);
    assert.equal(c.get("news-jump").children.length,0);
    assert.doesNotMatch(c.get("groups").text,/독립 결과|네이버 뉴스/);
  }
});

test("전송 여부는 요청 당시 상태를 사용하고 검증을 기다리는 동안 취소한 옵션도 존중한다",async()=>{
  for(const on of [false,true]){
    const late=deferred();
    const c=mount({naver:true,respond:({path})=>path==="/api/now"?late.promise:mockNews({path})});
    if(!on)setNaver(c,false);
    c.lookup();setNaver(c,!on);if(on)setNaver(c,true);
    late.resolve({keywords:["증시"],groups:[],asOf});await flush();
    assert.equal(naverCalls(c).length,0);
    assert.match(c.get("groups").text,/증시 소식/);
  }
  const bad=mount({naver:true,respond:()=>({ok:false,error:"검색어 오류"})});
  bad.lookup();await flush();assert.equal(bad.requests.length,1);
  assert.match(bad.get("error").textContent,/검색어 오류/);
});

test("주소 진입, 아침판, X, 채널 전환, 관리자, 키가 없는 환경에서는 네이버에 보내지 않는다",async()=>{
  for(const hash of ["","#run","#daily","#x","#x-daily"]){
    const c=mount({naver:true,hash,respond:mockNews});
    await flush();
    if(hash.startsWith("#x")){c.lookup();await flush();c.get("news-tab").emit("click");await flush();}
    assert.equal(naverCalls(c).length,0);
    assert.equal(c.get("news-info").hidden,true);
  }
  for(const opts of [{classroom:false,naver:true},{naver:false}]){
    const c=mount(opts);c.lookup();await flush();
    assert.equal(naverCalls(c).length,0);
    assert.doesNotMatch(c.html,/id="naver-include"|\/api\/now\/naver/);
  }
});

test("홈의 즉시 조회 클릭은 같은 탭에서 한 번만 적용하고 새로고침, 오래된 클릭, 전송 해제를 존중한다",async()=>{
  const session=new Map();
  const link=new Element("a"),tag=new Element("span"),window=new Element("window");
  vm.runInNewContext(naverShortcut,{
    document:{getElementById:id=>id==="desk-lookup"?link:tag},window,
    sessionStorage:{getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)}
  });
  assert.equal(tag.hidden,false);
  link.emit("click",{button:0,isTrusted:false});assert.equal(session.size,0);
  link.emit("click",{button:0,isTrusted:true,metaKey:true});assert.equal(session.size,0);
  const open=()=>mount({hash:"#run",naver:true,session,respond:mockNews});
  link.emit("click",{button:0,isTrusted:true});
  const first=open();await flush();assert.equal(naverCalls(first).length,1);
  const refresh=open();await flush();assert.equal(naverCalls(refresh).length,0);
  session.set("morning.reader.naver.click.v1",String(Date.now()-60000));
  const stale=open();await flush();assert.equal(naverCalls(stale).length,0);
  setNaver(stale,false);window.emit("pageshow");
  assert.equal(tag.hidden,true);
  link.emit("click",{button:0,isTrusted:true});
  const disabled=open();await flush();disabled.lookup();await flush();
  assert.equal(naverCalls(disabled).length,0);
  setNaver(disabled,true);await flush();assert.equal(naverCalls(disabled).length,0);
  disabled.lookup();await flush();assert.equal(naverCalls(disabled).length,1);
});


test("주제 12개가 모두 표시돼도 키워드 순서가 보존되고 네이버 결과가 검색 기록으로 넘어가지 않는다",async()=>{
  const words=Array.from({length:12},(_,i)=>"테스트 "+(i+1));
  const c=mount({naver:true,initial:{keywords:words},respond:mockNews});
  c.edit(words.join(", "));c.lookup();await flush();
  assert.deepEqual(naverCalls(c).map(r=>r.payload.keyword),words);
  assert.equal(c.get("groups").children.length,12);
  assert.equal(c.get("news-jump").children.length,12);
  assert.match(c.get("regular-total").textContent,/일반 뉴스 12건/);
  assert.match(c.get("naver-progress").textContent,/네이버 뉴스 48건/);
  assert.doesNotMatch(JSON.stringify([...c.session,...c.storage]),/독립 결과|독립 설명|media\.example/);
  setNaver(c,false);
  assert.equal(c.get("groups").children.every(g=>g.className==="topic"),true);
  assert.equal(c.get("regular-total").textContent,"");
  assert.equal(c.get("naver-progress").textContent,"");
});

test("일반 뉴스 0건과 전체 지연을 구분하고 네이버 0건은 정상 결과로 표시한다",async()=>{
  for(const status of ["empty","error"]){
    const c=mount({naver:true,respond:({path})=>path===hubPath?{items:[]}:path.endsWith("/search")?{items:[],status}:undefined});
    c.lookup();await flush();
    assert.equal(c.get("regular-total").textContent,status==="error"?"일반 뉴스 확인 필요":"일반 뉴스 0건");
    assert.equal(c.get("naver-progress").textContent,"네이버 뉴스 0건");
  }
});


import { topNav, navCSS, svg } from "./desk-shell.js";
// A per-browser library: a link and its Korean summary are independent saves.
// Persist only the public fields the visitor chose. Search credentials, query
// text, article bodies and signed proof of origin never enter localStorage.
export const shelfCSS = `
.library-link{display:inline-flex;align-items:center;gap:6px;color:var(--ink);font-weight:700;font-size:14px;padding:9px 0;text-decoration:none}
.library-link svg,.collect svg{width:16px;height:18px;color:currentColor;flex:none}
.library-link span:not(:empty){border-radius:9px;padding:0 6px;line-height:18px;background:var(--tint);font-size:12px;color:var(--accent)}
.savebar{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:7px 0 0}
.collect,.smallAction{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:39px;border-radius:8px;color:var(--ink);background:transparent;border:1px solid var(--line);padding:7px 11px;cursor:pointer;font:600 13px/1.35 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif}
.collect svg{width:13px;height:15px}
.collect[aria-pressed=true],.collect:hover,.smallAction:hover{background:var(--tint);color:var(--accent);border-color:var(--accent)}
.collect:disabled,.smallAction:disabled{opacity:.58;cursor:wait}
.savebar .original{margin:0 auto 0 0}
#shelf-toast{position:fixed;z-index:4;bottom:max(22px,env(safe-area-inset-bottom));width:max-content;max-width:calc(100% - 32px);left:50%;transform:translateX(-50%);padding:13px 18px;background:var(--ink);color:var(--paper);border-radius:12px;font-size:14px;box-shadow:0 6px 26px #0002;line-height:1.5}
#shelf-toast:empty{display:none}
#shelf-toast button,#shelf-toast a{appearance:none;color:inherit;background:none;border:0;margin-left:10px;font:inherit;font-weight:700;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
@media (max-width:480px){.savebar{gap:6px}.collect,.smallAction{min-height:42px}.library-link{font-size:13px}}
`;
const icon='<svg viewBox="0 0 16 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 2h12v16l-6-4-6 4z"/></svg>';
export const shelfLink='<a class="library-link" href="/saved">'+icon+'보관함<span data-shelf-count></span></a>';
export const shelfNote='<div id="shelf-toast" role="status" aria-live="polite"></div>';

export const shelfClient = String.raw`const library=(function createShelf() {
  const name="morning.reader.library.v1";
  const labels={news:"뉴스",summary:"요약",post:"X 글"};
  const by=id=>document.getElementById(id);
  const make=(type,text,cls)=>{
    const el=document.createElement(type);
    if(text)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  };
  function safe(value) {
    if(typeof value!=="string"||value.length>4096)return "";
    try{
      const url=new URL(value);
      if(url.protocol!=="https:"||url.username||url.password||url.port||!url.hostname.includes(".")||
        /^(?:\d+\.){3}\d+$|(?:^|\.)localhost$|\.local$/i.test(url.hostname))return "";
      url.hash="";
      return url.href;
    }catch{return "";}
  }
  function clean(obj,kind) {
    if(!obj || !["news","summary","post"].includes(kind))return null;
    const url=safe(obj.url);
    const str=(field,limit)=>typeof obj[field]==="string"?obj[field].trim().slice(0,limit):"";
    const title=str("title",320), summary=kind==="summary"?str("summary",500):"";
    if(!title||!url||(kind==="summary"&&!summary))return null;
    return {kind,url,title,summary,source:str("source",100),translation:str("translation",270),
      provider:str("provider",65),basis:str("basis",44),keyword:str("keyword",40),topic:str("topic",40),
      tracking:obj.tracking!==false,started:str("started",40),
      publishedAt:str("publishedAt",40),savedAt:str("savedAt",40)};
  }
  const key=item=>item.kind+"|"+item.url;
  function read() {
    const values=JSON.parse(localStorage.getItem(name)||"[]");
    if(!Array.isArray(values))throw Error("storage");
    const data=new Map();
    for(const value of values){
      const item=clean(value,value?.kind);
      if(item)data.set(key(item),item);
    }
    return data;
  }
  let items=new Map(),timer,changed=()=>{};
  const subscribers=new Set();
  let unavailable=false;
  try{items=read();}catch{unavailable=true;}
  function feedback(message,undo) {
    const el=by("shelf-toast");
    if(!el)return;
    clearTimeout(timer);
    el.replaceChildren(make("span",message));
    if(undo){
      const action=make("button","실행 취소");
      action.type="button";
      action.addEventListener("click",()=>write(undo,true));
      el.append(action);
    }else if(!by("saved-list") || !document.body.dataset.shelf){
      const a=make("a","보관함 보기");a.href="/saved";el.append(a);
    }
    timer=setTimeout(()=>el.replaceChildren(),undo?8000:3200);
  }
  function label(b) {
    const saved=items.has(b.dataset.savedKey);
    const text=labels[b.dataset.saveKind]+(saved?" 저장됨":" 저장");
    b.textContent=(saved?"✓ ":"")+text;
    b.setAttribute("aria-pressed",String(saved));
    b.title=saved?"다시 누르면 보관함에서 해제합니다.":text;
  }
  function sync() {
    document.querySelectorAll?.("[data-shelf-count]").forEach(el=>el.textContent=items.size?String(items.size):"");
    document.querySelectorAll?.("button[data-saved-key]").forEach(label);
    document.querySelectorAll?.("button[data-follow-url]").forEach(followLabel);
    changed();
    for(const fn of subscribers)fn();
  }
  function write(item,add) {
    try{
      const fresh=read(),k=key(item),prior=fresh.get(k);
      if(add){
        const other=[...fresh.values()].find(v=>v.url===item.url);
        fresh.set(k,{...item,savedAt:item.savedAt||new Date().toISOString(),tracking:other?other.tracking:item.tracking});
      }
      else fresh.delete(k);
      localStorage.setItem(name,JSON.stringify([...fresh.values()]));
      items=fresh;unavailable=false;sync();
      feedback(add?(fresh.get(k).tracking?"저장했어요. 후속 소식도 함께 추적해요.":"보관함에 저장했어요."):"보관함에서 해제했어요.",add?null:prior);
      return true;
    }catch{
      feedback("저장 공간과 이 브라우저의 사이트 데이터 설정을 확인하세요.");
      return false;
    }
  }
  function button(obj,kind) {
    const b=make("button","","collect");b.type="button";
    const item=clean(obj,kind);
    if(!item){b.hidden=true;return b;}
    b.dataset.saveKind=kind;b.dataset.savedKey=key(item);label(b);
    b.addEventListener("click",()=>{if(write(item,!items.has(key(item))))label(b);});
    return b;
  }
  function tracked(){
    const rows=new Map();
    for(const it of items.values()){
      if(!it.tracking)continue;
      const savedAt=it.started||it.savedAt,prev=rows.get(it.url);
      if(!prev||prev.savedAt>savedAt)rows.set(it.url,{...it,savedAt});
      else if(it.keyword&&!prev.keyword)prev.keyword=it.keyword;
    }
    return [...rows.values()].sort((a,b)=>b.savedAt.localeCompare(a.savedAt));
  }
  function followLabel(btn){
    const row=[...items.values()].find(x=>x.url===btn.dataset.followUrl);
    const active=!!row?.tracking;
    btn.textContent=active?"✓ 추적 중":row?"추적 재개":"후속 추적";
    btn.setAttribute("aria-pressed",String(active));
    btn.title=active?"추적을 멈춰도 원문은 보관함에 남아요.":row?"지금부터 후속 소식을 추적합니다.":"보관함에 저장하고 이후 소식을 추적합니다.";
  }
  function follow(obj) {
    const btn=make("button","","collect follow-toggle");btn.type="button";
    const item=clean(obj,obj.kind==="x"||obj.kind==="post"?"post":"news");
    if(!item){btn.hidden=true;return btn;}
    btn.dataset.followUrl=item.url;followLabel(btn);
    btn.addEventListener("click",()=>{
      try{
        const fresh=read(),matches=[...fresh.values()].filter(v=>v.url===item.url);
        if(!matches.length){write(item,true);return;}
        const active=!matches.some(v=>v.tracking);
        for(const it of matches){it.tracking=active;it.started=active?new Date().toISOString():"";}
        localStorage.setItem(name,JSON.stringify([...fresh.values()]));
        items=fresh;unavailable=false;sync();followLabel(btn);
        feedback(active?"지금부터 후속 소식을 추적해요.":"추적을 멈췄어요. 보관함에서 다시 시작할 수 있어요.");
      }catch{feedback("저장 공간과 사이트 데이터 설정을 확인하세요.");}
    });
    return btn;
  }
  function controls(item,existing) {
    const bar=existing||make("div","","savebar");
    bar.append(button(item,item.kind==="x"?"post":"news"));
    if(item.summary)bar.append(button(item,"summary"));
    bar.append(follow(item));
    return bar;
  }
  // Server-rendered homepage cards expose only public fields as visible text.
  document.querySelectorAll?.("[data-edition-card]").forEach(card=>{
    const txt=sel=>card.querySelector(sel)?.textContent||"";
    const link=card.querySelector("h2 a");
    if(!link)return;
    controls({url:link.href,title:link.textContent,translation:txt(".translated"),source:txt(".publisher"),
      summary:txt(".summary"),publishedAt:card.dataset.posted||"",basis:"공개 피드"},card.querySelector(".savebar"));
  });
  window.addEventListener?.("storage",event=>{
    if(event.key!==null && event.key!==name)return;
    try{items=read();unavailable=false;}catch{unavailable=true;}
    sync();
  });
  window.addEventListener?.("pageshow",event=>{
    if(!event.persisted)return;
    try{items=read();unavailable=false;}catch{unavailable=true;}
    sync();
  });
  if(document.body.dataset.shelf==="saved"){
    let filter="all",visible=[];
    const when=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"long",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    const kinds={all:"전체",news:"뉴스",summary:"Solar 요약",post:"X 게시물"};
    const input=by("saved-query");
    const tabs=[...document.querySelectorAll("[data-save-filter]")];
    changed=()=>{
      const q=input.value.trim().toLowerCase().normalize("NFKC");
      const rows=[...items.values()].sort((a,b)=>b.savedAt.localeCompare(a.savedAt));
      const list=by("saved-list");
      list.replaceChildren();
      for(const tab of tabs){
        const f=tab.dataset.saveFilter;
        const n=f==="all"?rows.length:rows.filter(i=>i.kind===f).length;
        tab.textContent=kinds[f]+" "+n;
        tab.setAttribute("aria-pressed",String(f===filter));
      }
      visible=rows.filter(item=>filter==="all"||item.kind===filter)
        .filter(item=>[item.title,item.translation,item.summary,item.source].join(" ").toLowerCase().normalize("NFKC").includes(q));
      by("saved-export").disabled=!visible.length;
      by("saved-message").textContent=unavailable?"이 브라우저에서 저장한 자료를 읽을 수 없어요. 사이트 데이터 설정을 확인하세요.":
        !rows.length?"아직 저장한 항목이 없어요. 뉴스나 X 게시물, Solar 요약 아래의 저장 버튼을 눌러 보세요.":
        !visible.length?"조건에 맞는 항목이 없어요. 필터나 검색어를 바꿔 보세요.":visible.length+"건을 최근 저장한 순서로 표시해요.";
      for(const item of visible){
        const card=make("article"),meta=make("div","","saved-meta");
        meta.append(make("span",kinds[item.kind],"badge"),make("span",item.source));
        if(Number.isFinite(Date.parse(item.savedAt)))meta.append(make("span",when.format(new Date(item.savedAt))+" 저장"));
        const h=make("h2"),a=make("a",item.translation||item.title);
        a.href=item.url;a.rel="noopener noreferrer";a.target="_blank";
        h.append(a);card.append(meta,h);
        if(item.translation && item.translation!==item.title)card.append(make("p",item.title,"source-title"));
        if(item.summary){
          card.append(make("p",item.summary,"saved-copy"));
          if(item.basis)card.append(make("p",item.basis+" 기반 · Solar","source-title"));
        }
        const bar=make("div","","savebar"),open=make("a","원문 보기 ↗","original");
        open.href=item.url;open.rel="noopener noreferrer";open.target="_blank";
        const remove=make("button","저장 해제","smallAction");
        remove.type="button";remove.addEventListener("click",()=>write(item,false));
        bar.append(open,follow(item),remove);card.append(bar);list.append(card);
      }
    };
    input.addEventListener("input",changed);
    for(const tab of tabs)tab.addEventListener("click",()=>{filter=tab.dataset.saveFilter;changed();});
    by("saved-export").addEventListener("click",()=>{
      if(!visible.length)return;
      const text=visible.map(x=>["["+kinds[x.kind]+"] "+(x.translation||x.title),x.translation?x.title:"",x.source,x.summary,x.url].filter(Boolean).join("\n")).join("\n\n");
      const href=URL.createObjectURL(new Blob(["\ufeff"+text],{type:"text/plain;charset=utf-8"}));
      const link=document.createElement("a");
      link.href=href;link.download="아침브리핑_보관함.txt";link.click();
      setTimeout(()=>URL.revokeObjectURL(href),10000);
    });
  }
  sync();
  return {controls,button,follow,tracked,available:()=>!unavailable,subscribe(fn){subscribers.add(fn);},all:()=>[...items.values()]};
})();`;

export function shelfPage() {
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>보관함 | 아침 브리핑</title>
<style nonce="__CSP_NONCE__">
:root{color-scheme:light;--paper:#faf9f5;--ink:#172c3c;--surface:#fff;--muted:#556470;--line:#d9dedc;--accent:#ab441d;--tint:#f8e9da}
*{box-sizing:border-box}
body{background:var(--paper);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere;margin:0}
main{max-width:830px;margin:auto;padding:0 clamp(18px,5vw,44px) 80px}
h1,h2,p{margin:0}
header,.saved-meta,.filters,.top{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
header,.top{justify-content:space-between}
header{font-size:14px;border-bottom:2px solid var(--ink);padding:22px 0 16px}
.brand{font-size:12px;font-weight:750;letter-spacing:.14em}
a{color:inherit;text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:4px}
button,input{color:inherit;font:inherit}
button{cursor:pointer}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.top{margin:30px 0 6px}
h1{font-size:clamp(36px,6vw,50px);letter-spacing:-.05em;line-height:1.2}
p,.saved-meta{color:var(--muted)}
#saved-query{font-size:16px;background:var(--surface);border:1px solid var(--line);padding:12px 14px;width:100%;border-radius:8px;margin:20px 0 12px}
.filters{gap:7px}
.filters button{display:inline-block;border:1px solid var(--line);background:none;min-height:40px;border-radius:24px;padding:6px 13px;font-size:14px;font-weight:650}
.filters button[aria-pressed=true]{background:var(--ink);color:var(--paper);border-color:var(--ink)}
#saved-message{margin:16px 0;font-size:14px}
#saved-list{border-top:1px solid var(--ink)}
article{padding:24px 0;border-bottom:1px solid var(--line)}
.badge{background:var(--tint);color:var(--accent);padding:2px 7px;border-radius:4px;font-weight:700}
.saved-meta,.source-title{font-size:13px}
h2{font-size:clamp(19px,3.4vw,24px);line-height:1.42;letter-spacing:-.03em;margin:9px 0}
.saved-copy{margin:10px 0;font-size:17px;line-height:1.72;color:var(--ink)}
.original{color:var(--accent);padding:9px 0;font-size:14px;font-weight:700}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#14212a;--ink:#f1f2ec;--surface:#1b2c36;--muted:#b8c6ce;--line:#465b64;--accent:#ffb287;--tint:#402f29}}
@media (max-width:400px){.filters button{padding:6px 9px;font-size:13px}.filters{gap:5px}.saved-meta{gap:6px}}
${shelfCSS}${navCSS}
body[data-shelf] main{max-width:var(--width);width:min(var(--width),100% - var(--gutter)*2);padding:0 0 60px}
body[data-shelf] .top{margin-top:34px;gap:13px}
.top h1{font-size:34px}
.top .desk-action{margin-left:auto}
body[data-shelf] #saved-query{border:1px solid #c5d2df;background:white;border-radius:10px;max-width:690px;padding:14px 16px}
body[data-shelf] .filters button{font-size:14px;min-height:36px;background:#fff;border:1px solid var(--line);color:var(--muted)}
body[data-shelf] .filters button[aria-pressed=true]{background:var(--navy);color:white}
body[data-shelf] #saved-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;border-top:0}
body[data-shelf] #saved-list article{padding:24px 26px;display:flex;flex-direction:column;border:1px solid var(--line);background:white;border-radius:15px}
body[data-shelf] #saved-list article h2{font-size:20px}
body[data-shelf] #saved-list article .savebar{margin-top:auto;padding-top:12px}
body[data-shelf] .hint{font-size:14px;margin-top:9px;color:var(--muted)}
body[data-shelf] .savebar{margin-top:17px}
body[data-shelf] .saved-copy{font-size:16px}
@media(max-width:820px){body[data-shelf] #saved-list{grid-template-columns:1fr}body[data-shelf] #saved-list article{padding:20px}.top h1{font-size:29px}}
@media(max-width:550px){body[data-shelf] .top{gap:8px;margin:20px 0 10px}.top .desk-action{margin:0}.top h1{width:100%}body[data-shelf] .filters button{font-size:12px;padding:6px 9px}}
</style></head>
<body data-shelf="saved" class="desk-page">${topNav("saved")}<main>
<div class="top"><h1>보관함</h1><a href="/#following" class="desk-action strong">${svg("watch")}후속 추적 보기</a><button type="button" id="saved-export" class="smallAction" disabled>목록 내려받기</button></div>
<p class="hint">저장한 자료는 이 브라우저에만 남아요. 추적을 멈춰도 보관함의 원문과 요약은 유지돼요.</p>
<input id="saved-query" type="search" aria-label="보관함 검색" placeholder="제목, 매체, 요약에서 검색" autocomplete="off">
<div class="filters" role="group" aria-label="저장한 종류">
<button data-save-filter="all">전체</button><button data-save-filter="news">뉴스</button>
<button data-save-filter="summary">Solar 요약</button><button data-save-filter="post">X 게시물</button></div>
<p id="saved-message" role="status"></p><noscript>보관함을 보려면 자바스크립트를 켜 주세요.</noscript>
<div id="saved-list"></div>
<div class="savebar"><a class="original" href="/now#x">X 게시물 보기 ↗</a><a class="smallAction" href="/now#run">뉴스 찾기</a></div>
</main>${shelfNote}<script nonce="__CSP_NONCE__">${shelfClient}</script></body></html>`;
}

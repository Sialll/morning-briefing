// Private Talkwalker reader. This path never feeds the public edition, D1,
// signed news, or Solar. Mail and manually selected files stay in the browser.
import { readTextLimited } from "./preferences.js";
import { fetchXml } from "./news-search.js";

// Kept self-contained: use the same parser for pasted content and server RSS.
// No external document or subresources are loaded while parsing a message.
export function extractStatusLinks(value) {
  const links = new Map();
  if (typeof value !== "string" || value.length > 2400000) return [];
  let s = value.replace(/=\r?\n/g, "").replace(/=[0-9a-f]{2}/gi, h => String.fromCharCode(parseInt(h.slice(1),16)))
    .replace(/&(?:amp|#38);/gi, "&").replace(/&#(?:x2[fF]|47);/gi, "/").replace(/&#(?:x3[aA]|58);/gi, ":");
  s=s.replace(/(?:%[0-9a-f]{2})/gi, h => String.fromCharCode(parseInt(h.slice(1),16)));
  const re=/https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{4,19})(?=$|[^a-z0-9_])/ig;
  for (const m of s.matchAll(re)) {
    if(links.has(m[2]))continue;
    const author=m[1].toLowerCase()==="i/web"?"":m[1];
    links.set(m[2],{kind:"x",title:(author?"@"+author+"의 X 게시물":"X 게시물")+" · "+m[2],source:"X",
      provider:"내 알림",url:"https://x.com/"+m[1]+"/status/"+m[2]});
    if(links.size===80)break;
  }
  return [...links.values()];
}

export function talkwalkerURL(input) {
  if(typeof input!=="string"||input.length>2048||/[\x00-\x20\\#]/.test(input)||input.includes(".."))return "";
  try {
    const url=new URL(input);
    if(url.protocol!=="https:"||url.username||url.password||url.port||
       !["www.talkwalker.com","talkwalker.com","alerts.talkwalker.com"].includes(url.hostname))return "";
    if(!/^\/alerts\/(?:rss|feed)(?:\/[a-z0-9._~-]+)*\/?$/i.test(url.pathname))return "";
    if(!url.search && !/^\/alerts\/(?:rss|feed)\/[a-z0-9._~-]{4,}/i.test(url.pathname))return "";
    return url.href;
  }catch{return "";}
}

export async function alertsReader(request) {
  const output=(body,status=200)=>Response.json(body,{status,headers:{
    "cache-control":"no-store, private","referrer-policy":"no-referrer","x-content-type-options":"nosniff"}});
  if(request.method!=="POST")return output({ok:false,error:"POST 요청만 허용해요."},405);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")||""))return output({ok:false,error:"잘못된 입력 형식이에요."},415);
  let url;
  try{url=talkwalkerURL(JSON.parse(await readTextLimited(request,4096)).rss);}catch{}
  if(!url)return output({ok:false,error:"Talkwalker에서 발급받은 HTTPS 알림 RSS 주소를 확인하세요. 다른 형식은 XML 파일로 열 수 있어요."},400);
  try{
    const xml=await fetchXml(url,7500);
    if(!/<(?:rss|feed|rdf:RDF)\b/i.test(xml)||/<!\s*(?:DOCTYPE|ENTITY)|<html\b/i.test(xml))throw Error();
    return output({ok:true,items:extractStatusLinks(xml)});
  }catch{
    return output({ok:false,error:"알림 피드를 읽을 수 없어요. 주소와 유효 기간을 확인하거나 XML 파일을 선택하세요."},502);
  }
}

export const alertsMarkup = '<details id="x-inbox" class="inbox" hidden>' +
  '<summary>내 Talkwalker 알림에서 X 링크 가져오기</summary>' +
  '<p>내 브랜드 알림을 사용한다면 <a href="https://www.talkwalker.com/alerts" target="_blank" rel="noopener noreferrer">Talkwalker Alerts</a>의 Manage에서 RSS 아이콘을 눌러 주세요. 알림의 X 원문 링크만 추립니다. 로그인·구독을 대신 신청하지 않아요.</p>' +
  '<label for="x-rss">개인 RSS 주소</label><input type="password" id="x-rss" maxlength="2048" autocomplete="off" spellcheck="false" placeholder="https://www.talkwalker.com/alerts/rss/…">' +
  '<p>주소로 읽을 때만 브리핑 서버를 거쳐 Talkwalker에 연결합니다. 서버는 주소와 알림을 저장하지 않으며 Solar에 보내지 않아요.</p>' +
  '<button type="button" id="x-load" class="smallAction">주소로 한 번 읽기</button>' +
  '<label for="x-file">또는 이 기기의 RSS 파일이나 알림 메일</label><input type="file" id="x-file" accept=".xml,.rss,.atom,.eml,.txt,.html">' +
  '<label for="x-text">X 링크나 알림 내용 붙여넣기</label><textarea id="x-text" rows="2" maxlength="80000" spellcheck="false" placeholder="https://x.com/계정/status/…"></textarea>' +
  '<p>파일과 붙여넣은 내용은 이 브라우저에서만 처리합니다. 다른 링크와 메일 본문은 남기지 않아요.</p>' +
  '<button type="button" id="x-parse" class="smallAction">링크 추리기</button> <button type="button" id="x-clear" class="smallAction">가져온 목록 비우기</button>' +
  '<p role="status" id="x-note"></p><div id="x-links"></div></details>';

export const alertsClient = String.raw`(function mountAlerts(extract,bookmarks) {
  const el=id=>document.getElementById(id);
  if(document.body.dataset.view!=="reader"||!el("x-inbox"))return;
  let generation=0;
  let linked=[];
  const draw=all=>{
    linked=all;
    const items=typeof localX!=="undefined"?all.filter(row=>localX.accepts(row)):all;
    const list=el("x-links");
    list.replaceChildren();
    el("x-note").textContent=items.length ? "X 원문 링크 "+items.length+"개 · 이번 화면에서만 표시합니다." : all.length?"현재 선택한 계정과 일치하는 원문 링크가 없어요." :
      "직접 연결되는 X 게시물 주소를 찾지 못했어요. 프로필, 단축 링크, 일반 기사는 제외해요.";
    for(const item of items){
      const box=document.createElement("div"), a=document.createElement("a");
      a.href=item.url;a.textContent=item.title+" ↗";a.rel="noopener noreferrer";a.target="_blank";
      box.className="alertRow";box.append(a);
      if(bookmarks)box.append(bookmarks.button(item,"post"));
      list.append(box);
    }
  };
  function parse(raw){
    // Decode base64 MIME text parts without rendering HTML or loading attachments.
    let text=raw;
    let total=0;
    for(const part of raw.split(/\r?\n--[^\r\n]{1,200}\r?\n/).slice(0,50)){
      if(!/^Content-Transfer-Encoding:\s*base64\s*$/im.test(part) ||
         /^Content-Disposition:\s*attachment/im.test(part) ||
         !/^Content-Type:\s*text\/(?:plain|html|xml)/im.test(part))continue;
      let payload=part.split(/\r?\n\r?\n/).slice(1).join("").trim().replace(/\s/g,"");
      if(payload.length>1000000||total+payload.length>1200000)continue;
      try {text+="\n"+atob(payload);total+=payload.length;}catch{}
    }
    draw(extract(text));
  }
  const input=el("x-text"), file=el("x-file"), rss=el("x-rss"), note=el("x-note");
  if(typeof localX!=="undefined")localX.subscribe(()=>{if(linked.length)draw(linked);});
  const reset=()=>{linked=[];generation++;el("x-links").replaceChildren();note.textContent="";};
  el("x-load").addEventListener("click",async()=>{
    reset();const id=generation;
    const addr=rss.value.trim();rss.value="";
    if(!addr){note.textContent="먼저 알림 RSS 주소를 입력하세요.";return;}
    note.textContent="알림에서 X 링크를 찾고 있어요…";
    try{
      const response=await fetch("/api/x/alerts",{method:"POST",credentials:"omit",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({rss:addr})});
      const data=await response.json();
      if(generation!==id)return;
      if(!data.ok){note.textContent=data.error;return;}
      draw(data.items);
    }catch{if(generation===id)note.textContent="연결을 확인한 뒤 다시 시도해 주세요.";}
  });
  file.addEventListener("change",async()=>{
    reset(); const id=generation, chosen=file.files?.[0];file.value="";
    if(!chosen)return;
    if(chosen.size>1000000){note.textContent="1MB 이하 알림 파일을 선택하세요.";return;}
    try{const value=await chosen.text();if(generation===id)parse(value);}
    catch{if(generation===id)note.textContent="파일을 열 수 없어요.";}
  });
  el("x-parse").addEventListener("click",()=>{reset();parse(input.value);input.value="";});
  el("x-clear").addEventListener("click",()=>{reset();rss.value="";input.value="";file.value="";note.textContent="이번 화면의 가져온 내역을 비웠어요.";});
})(${extractStatusLinks.toString()},typeof library==='undefined'?null:library);`;

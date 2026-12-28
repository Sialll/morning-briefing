// Personal filtering stays on the device. A publisher wrapper by itself is
// never an author identity. This also accepts the earlier posts/v1 export.
export const localXMarkup=`<details class="inbox" id="x-options" hidden>
<summary id="x-options-name">관심 계정과 수집 파일</summary>
<label for="x-accounts">관심 X 계정</label>
<input type="text" id="x-accounts" maxlength="300" placeholder="@NASA, @esa" autocomplete="off" autocapitalize="none" spellcheck="false">
<p>계정을 적용하면 원문 주소에서 해당 계정이 확인되는 글만 남습니다. 계정을 알 수 없는 공개 색인 글은 제외해요. 이 브라우저에만 저장합니다.</p>
<button type="button" class="smallAction" id="x-apply">계정 적용</button> <button type="button" id="x-all" class="smallAction">전체 계정 보기</button>
<p id="x-account-note" role="status"></p>
<label for="x-data">수집한 X 자료에서 찾기</label>
<p>앞서 수집한 posts.v1 JSON이나 X 링크가 담긴 RSS XML을 선택하세요. 위 키워드와 관심 계정으로 최근 24시간을 추려요. 파일은 서버에 보내지 않아요.</p>
<input type="file" id="x-data" accept=".json,.xml,.rss,.atom">
<div id="x-local-buttons" hidden><button type="button" id="x-local-again" class="smallAction">바뀐 조건으로 다시 선별</button> <button type="button" id="x-local-clear" class="smallAction">파일 비우기</button></div>
<p id="x-local-status" role="status"></p><div id="x-local-posts"></div>
</details>`;

export const localXClient=String.raw`
const localX=(()=>{
  const el=id=>document.getElementById(id);
  const input=el("x-accounts"),note=el("x-account-note"),message=el("x-local-status"),file=el("x-data");
  const watchers=[],storage="morning.reader.accounts.v1";
  let accounts=[],records=[],generation=0;
  const day=86400000;
  function parseAccounts(value){
    const handles=String(value||"").split(/[,\s，、]+/).filter(Boolean).map(s=>s.replace(/^@/,"").toLowerCase());
    if(handles.length>12 || handles.some(s=>!/^[a-z0-9_]{1,15}$/.test(s)))return null;
    return [...new Set(handles)];
  }
  function direct(value){
    const m=/^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{4,19})(?=$|[/?#])/i.exec(String(value||"").trim());
    if(!m)return null;
    const account=m[1].toLowerCase();
    return {id:m[2],account:account==="i/web"?"":account,url:"https://x.com/"+m[1]+"/status/"+m[2]};
  }
  const accepts=item=>!accounts.length || accounts.includes(direct(item?.url)?.account);
  const details=()=>accounts.map(s=>"@"+s).join(", ");
  function display() {
    input.value=details();
    el("x-options-name").textContent="관심 계정과 수집 파일"+(accounts.length?" · "+details():"");
  }
  try {accounts=parseAccounts(localStorage.getItem(storage))||[];}catch{}
  display();
  function change(value){
    const checked=parseAccounts(value);
    if(!checked){note.textContent="영문, 숫자, 밑줄로 된 15자 이내 계정을 최대 12개까지 입력하세요.";return;}
    accounts=checked;display();
    note.textContent=accounts.length?details()+" 계정만 봅니다.":"모든 계정의 글을 봅니다.";
    try {if(accounts.length)localStorage.setItem(storage,details());else localStorage.removeItem(storage);}
    catch{note.textContent+=" 저장할 수 없어 이번 화면에만 적용해요.";}
    if(records.length)render();
    for(const cb of watchers)cb();
  }
  el("x-apply").addEventListener("click",()=>change(input.value));
  el("x-all").addEventListener("click",()=>change(""));
  input.addEventListener("keydown",event=>{if(event.key==="Enter"&&!event.isComposing){event.preventDefault();change(input.value);}});
  const textOf=node=>node?.textContent?.trim()||"";
  function readRows(raw){
    if(/^\s*\{/.test(raw)){
      const data=JSON.parse(raw);
      if(data?.schema!=="space-briefing.posts/v1"||!Array.isArray(data.posts))throw Error("schema");
      return data.posts.slice(0,1000).map(p=>({url:p?.url,at:p?.created_at,content:[p?.title,p?.text].filter(v=>typeof v==="string").join(" ").slice(0,6000)}));
    }
    if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(raw))throw Error("unsafe");
    const xml=new DOMParser().parseFromString(raw,"application/xml");
    if(!["rss","feed","RDF"].includes(xml.documentElement?.localName)||xml.querySelector("parsererror"))throw Error("xml");
    return Array.from(xml.querySelectorAll("item,entry")).slice(0,500).map(entry=>{
      const link=entry.querySelector("link[rel=alternate],link:not([rel])");
      const url=link?.getAttribute("href")||textOf(link);
      const title=textOf(entry.querySelector("title"));
      const xSource=/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/?$/i.test(entry.querySelector("source")?.getAttribute("url")||"");
      const index=xSource && /^https:\/\/news\.google\.com\/(?:rss\/)?(?:articles|read)\/[A-Za-z0-9_-]{8,1600}(?:\?oc=\d{1,3})?$/.test(url);
      const content=index?title:[title,textOf(entry.querySelector("description,summary,content"))].join(" ");
      return {url,index,at:textOf(entry.querySelector("pubDate,published,updated")),content:content.slice(0,6000)};
    });
  }
  const norm=s=>s.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,"").toLowerCase().trim();
  function matches(text,word){
    const t=norm(text);
    return norm(word).split(/\s+/).every(part=>{
      if(/^[가-힣]+$/.test(part))return t.replace(/\s/g,"").includes(part);
      const token=part.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&");
      return new RegExp((/^[a-z\d]/.test(part)?"(?:^|[^a-z0-9])":"")+token+(/[a-z\d]$/.test(part)?"(?![a-z0-9])":"")).test(t);
    });
  }
  function select(rows,words,cutoff){
    const kept=[],seen=new Set();
    for(const row of rows){
      const directLink=direct(row.url);
      if(!directLink&&!row.index)continue;
      const time=Date.parse(row.at);
      if(!Number.isFinite(time)||time>cutoff||cutoff-time>=day||!accepts(row))continue;
      const key=directLink?.id||row.url;
      if(seen.has(key))continue;
      const cleaned=row.content.replace(/<[^>]{0,600}>|(?:https?:\/\/|www\.)\S+/gi," ").trim();
      if(/^(?:RT\s+@|광고[: ]|\[광고\])|(?:리딩방|무료추천주|카톡문의|수익률 보장|giveaway|guaranteed returns)/i.test(cleaned))continue;
      const hits=words.filter(w=>matches(cleaned,w));
      if(!hits.length)continue;
      const same="indexed:"+norm(cleaned).replace(/[\s\p{P}\p{S}]/gu,"");
      if(row.index && seen.has(same))continue;
      if(row.index)seen.add(same);
      seen.add(key);
      // Never use a private mail body as a saved title. A locally selected
      // Google public index title may be shown as a short attributed excerpt.
      const label=directLink?.account?"@"+directLink.account:"X 게시물";
      let title=label+" · "+hits.slice(0,3).join(", ")+" · "+(directLink?.id||"공개 색인");
      if(row.index && !/<[^>]*>|[\w.+-]+@[\w.-]+|(?:\+?\d[ .-]*){9,20}|\b(?:sk-|up_)[A-Za-z0-9_-]{12,}\b/i.test(cleaned)) {
        const chars=Array.from(cleaned.replace(/\s+-\s+(?:X|Twitter|x\.com)$/i,""));
        if(chars.length>8)title=chars.slice(0,145).join("")+(chars.length>145?"…":"");
      }
      kept.push({kind:"x",title,source:"X",url:directLink?.url||row.url,provider:row.index?"내 공개 색인 파일":"내 수집 파일",publishedAt:new Date(time).toISOString()});
    }
    return kept.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
  }
  function render(){
    const list=el("x-local-posts");list.replaceChildren();
    const words=el("keywords").value.split(/[,\n，、]/).map(s=>s.trim()).filter(Boolean);
    if(!words.length||words.length>12||words.some(w=>w.length>40)){message.textContent="위에서 키워드를 1~12개 입력하세요. 한 키워드는 40자 이내예요.";return;}
    const picked=select(records,words,Date.now());
    message.textContent="파일 "+records.length+"건 중 최근 24시간 일치 "+picked.length+"건 · "+words.join(", ")+(picked.length>60?" · 최신 60건 표시":"");
    for(const item of picked.slice(0,60)){
      const box=document.createElement("div"),a=document.createElement("a"),wrap=document.createElement("div"),when=document.createElement("p");
      box.className="alertRow";a.href=item.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=item.title+" ↗";
      when.textContent=item.provider+" · "+new Date(item.publishedAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})+" KST";
      wrap.append(when,a);box.append(wrap);
      if(library)box.append(library.button(item,"post"));
      list.append(box);
    }
  }
  function clear(){
    generation++;records=[];message.textContent="";el("x-local-posts").replaceChildren();el("x-local-buttons").hidden=true;file.value="";
  }
  file.addEventListener("change",async()=>{
    const chosen=file.files?.[0];if(!chosen)return;
    clear();const id=generation;
    if(chosen.size>2000000){message.textContent="2MB 이하의 JSON 또는 XML을 선택하세요.";return;}
    try{
      const rows=readRows(await chosen.text());if(id!==generation)return;
      records=rows;el("x-local-buttons").hidden=false;render();
    }catch{if(id===generation)message.textContent="posts.v1 JSON 또는 RSS·Atom XML 파일인지 확인하세요.";}
  });
  el("x-local-clear").addEventListener("click",clear);
  el("x-local-again").addEventListener("click",render);
  return {accepts,details,subscribe:cb=>watchers.push(cb),update:()=>{if(records.length)render();},
    search:word=>"https://x.com/search?f=live&q="+encodeURIComponent((accounts.length?"("+accounts.map(s=>"from:"+s).join(" OR ")+") ":"")+word)};
})();
`;

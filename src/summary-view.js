// Display existing Solar output. This module never calls a model.
export const summaryMarkup='<section id="summary-strip" aria-label="AI 요약 미리보기" hidden></section>';
export const summaryReader='<section id="summary-view" aria-label="AI 요약본" hidden></section>';
export const summaryView = String.raw`
function createSummaryView(edition,day){
  const {el,external,time}=Brief;
  const strip=document.getElementById("summary-strip"),page=document.getElementById("summary-view");
  const button=(text,job,style="desk-action")=>{
    const b=el("button",text,style);b.type="button";b.addEventListener("click",job);return b;
  };
  const date=value=>new Date(+new Date(value)+32400000).toISOString().slice(0,10);
  const itemOk=r=>r&&typeof r.title==="string"&&r.title&&typeof r.source==="string"&&
    typeof r.summary==="string"&&r.summary.trim()&&Insights.link(r.url)&&Number.isFinite(Date.parse(r.publishedAt));
  const clean=data=>{
    if(!data||!Array.isArray(data.items)||!Number.isFinite(Date.parse(data.generatedAt))||
        Date.parse(data.generatedAt)>Date.now()+60000||Date.now()-Date.parse(data.generatedAt)>=86400000)return null;
    const items=data.items.filter(itemOk).slice(0,5).map(r=>{
      const entry={title:r.title,url:r.url,summary:r.summary,source:r.source,publishedAt:r.publishedAt,kind:"news"};
      for(const field of ["translation","evidence","selection","basis"])if(typeof r[field]==="string")entry[field]=r[field];
      if(Array.isArray(r.topics)&&typeof r.topics[0]==="string")entry.keyword=r.topics[0];
      return entry;
    });
    return items.length?{items,at:data.generatedAt}:null;
  };
  const daily=edition.filter(itemOk);
  let manual="",local=null,current=null,options=[],lastDraw="";
  function remember(data){
    local=clean(data);
    if(local)manual="personal";
  }
  function load(data){
    const dailyAt=day+"T08:30:00+09:00";
    if(!local)try{
      const previous=JSON.parse(sessionStorage.getItem("morning.reader.summary.v1"));
      if(previous?.words===Brief.keywords().join(" · "))local=clean(previous.result);
    }catch{}
    if(local&&Date.now()-Date.parse(local.at)>=86400000)local=null;
    const recent=clean(data?.digest);
    options=[];
    if(local)options.push({...local,mode:"personal",label:"내 키워드"});
    if(recent&&(!local||local.at!==recent.at))options.push({...recent,mode:"public",label:"기본 5개 주제"});
    if(daily.length)options.push({items:daily,mode:"edition",label:"아침판",at:dailyAt});
    current=options.find(x=>x.mode===manual)||[...options].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  }
  const stamp=()=>current?current.label+" · "+time(current.at)+(current.mode==="edition"?" 공개":" 편집"):"";
  const summaryItem=x=>x.translation||x.title;
  function asText(){
    const lines=["Morning Brief  |  AI 요약본",stamp()+" · 한국 시간",""];
    current.items.forEach((r,i)=>{
      lines.push((i+1)+". "+summaryItem(r),r.source+" · "+time(r.publishedAt),r.summary);
      if(r.selection)lines.push("선정 이유  "+r.selection);
      lines.push("원문  "+r.url,"");
    });
    lines.push("공개된 제목과 설명을 Solar가 요약했습니다. 사실관계는 원문에서 확인하세요.");
    return lines.join("\n");
  }
  async function copy(){
    const message=document.getElementById("summary-message");
    try{await navigator.clipboard.writeText(asText());message.textContent="요약과 원문 링크를 복사했어요.";}
    catch{message.textContent="복사가 허용되지 않았어요. TXT로 저장할 수 있어요.";}
  }
  function file(){
    const file=new Blob(["\uFEFF",asText()],{type:"text/plain;charset=utf-8"});
    const url=URL.createObjectURL(file),a=el("a");
    a.download="Morning-Brief_AI-요약_"+date(current.at)+".txt";a.href=url;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function renderPreview(){
    if(!current){strip.hidden=true;return;}
    const line=el("div",undefined,"digest-flag"),badge=el("strong","AI 요약본");
    line.append(badge,el("span",current.label),el("span",time(current.at)));
    const lead=el("ol",undefined,"digest-headlines");
    // A thin topic can reach seven days back. The headline area always
    // uses fresh items first and prints the date on older material.
    const earlier=x=>Date.now()-Date.parse(x.publishedAt)>=86400000;
    const preview=[...current.items].sort((a,b)=>Number(earlier(a))-Number(earlier(b)));
    for(const item of preview.slice(0,2)){
      const li=el("li"),sc=el("span",item.source.split(" · ")[0],"digest-source");
      if(earlier(item))li.append(el("span",date(item.publishedAt).slice(5).replace("-","/")+" 발표","digest-old"));
      const s=el("span",item.summary,"digest-lead");s.title=item.summary;
      li.append(sc,s);lead.append(li);
    }
    const more=el("a",current.items.length+"건 전체 보기  →","digest-all");
    more.href="/#summary";
    strip.replaceChildren(line,lead,more);
  }
  function renderPage(){
    const signature=JSON.stringify([current?.mode,current?.at,current?.items,options.map(x=>x.mode)]);
    if(lastDraw===signature)return;
    lastDraw=signature;
    page.replaceChildren();
    if(!current){
      const blank=el("div",undefined,"surface digest-empty");
      blank.append(el("h2","아직 편집된 AI 요약본이 없어요."),el("p","‘Solar 핵심 뉴스’를 누르면 관심 주제와 맞는 공식 자료를 찾아 한국어로 요약해요. 이 버튼을 누를 때만 새 요약을 요청해요."));
      page.append(blank);return;
    }
    const controls=el("div",undefined,"digest-tools"),switcher=el("div",undefined,"digest-switch");
    for(const group of options){
      const pick=button((group.mode==="public"?"공개 요약":group.label)+" · "+group.items.length+"건",()=>{
        manual=group.mode;current=group;renderPage();renderPreview();
        document.querySelector('[data-view="summary"] span').textContent=String(group.items.length);
      },"filter");
      pick.setAttribute("aria-pressed",String(group===current));
      switcher.append(pick);
    }
    const downloads=el("div",undefined,"digest-switch");
    downloads.append(button("전체 복사",copy),button("TXT 저장",file));
    controls.append(switcher,downloads);
    const surface=el("div",undefined,"surface digest-sheet"),head=el("div",undefined,"digest-intro");
    const heading=el("div");
    heading.append(el("h2","Solar가 정리한 핵심 소식 "+current.items.length+"건"),el("p",stamp()+" · 한국 시간"));
    const status=el("div","","digest-message");status.id="summary-message";status.setAttribute("role","status");
    head.append(heading,status);
    surface.append(head);
    for(const [index,r] of current.items.entries()){
      const article=el("article",undefined,"digest-entry"),block=el("div",undefined,"digest-copy");
      const info=el("div",undefined,"digest-info");
      info.append(el("strong",r.source),el("span",time(r.publishedAt)+" 발표"));
      if(Date.now()-Date.parse(r.publishedAt)>=86400000)info.append(el("span","이전 자료","status-tag gold"));
      const title=el("h3");
      title.append(external(r,summaryItem(r)));
      block.append(info,title,el("p",r.summary,"digest-body"));
      const evidence=el("details",undefined,"digest-proof");
      evidence.append(el("summary",r.evidence&&r.selection?"원문 근거와 선정 이유":r.evidence?"원문 근거 보기":"원문 정보 보기"));
      if(r.translation)evidence.append(el("p",r.title));
      if(r.evidence)evidence.append(el("p",(r.basis||"공개 설명")+" 중 “"+r.evidence+"”"));
      if(r.selection)evidence.append(el("p","선정 이유  "+r.selection));
      if(!r.evidence&&!r.translation&&!r.selection)evidence.append(el("p","공개 아침판에서 요약한 소식이에요. 전체 내용은 원문에서 확인하세요."));
      block.append(evidence);
      const bar=el("div",undefined,"savebar story-actions");
      bar.append(external(r,"원문 보기 ↗","original"));library.controls(r,bar);block.append(bar);
      article.append(el("span",String(index+1).padStart(2,"0"),"digest-index"),block);
      surface.append(article);
    }
    page.append(controls,surface,el("p","기관이 공개한 제목과 설명을 바탕으로 만든 AI 요약이에요. 내용과 수치는 원문에서 확인하세요. X 게시물과 반응 수치는 요약에 보내지 않아요.","digest-notice"));
  }
  function show(view,filter){
    page.hidden=view!=="summary";
    strip.hidden=view!=="today"||!!filter||!current;
    if(!strip.hidden)renderPreview();
    if(!page.hidden)renderPage();
  }
  return {load,remember,show,stories:()=>options.flatMap(x=>x.items),count:()=>current?.items.length||0};
}
`;
export const summaryStyles=`
#summary-strip{margin:2px 0 10px;display:grid;grid-template-columns:134px minmax(0,1fr) auto;align-items:center;gap:21px;padding:17px 22px;border:1px solid #d9e2ef;background:linear-gradient(105deg,#edf3fa 0,#f8fbff 38%,#fff 83%);border-radius:14px}
#desk:has(#solar-panel:not([hidden])) #summary-strip{display:none}
.digest-flag{display:grid;gap:2px;align-content:center;font-size:12px;line-height:1.4;font-weight:540;color:#4e6280;border-right:1px solid #d4dfed;padding-right:14px}
.digest-flag strong{display:flex;align-items:center;gap:7px;color:#162e4c;font-size:17px;letter-spacing:-.035em;margin-bottom:1px}
.digest-flag strong:before{content:"✦";color:#df652e;font-size:19px}
.digest-headlines{display:grid;gap:7px;list-style:none;margin:0;padding:0;min-width:0}
.digest-headlines li{display:flex;align-items:baseline;gap:11px;min-width:0}
.digest-old{color:var(--gold);background:var(--butter);font-size:12px;padding:2px 6px;border-radius:5px;white-space:nowrap;font-weight:630}
.digest-source{color:#375e8a;font-size:12px;flex-shrink:0;font-weight:700;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:105px}
.digest-lead{font-size:15px;font-weight:530;line-height:1.55;letter-spacing:-.025em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#253953}
.digest-all{border:1px solid #d5e0ec;border-radius:9px;padding:8px 13px;font-size:13px;font-weight:670;color:#223e61;background:white}
.digest-all:hover{border-color:#8199b4;text-decoration:none!important}
.digest-tools,.digest-switch,.digest-intro,.digest-info{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.digest-intro,.digest-tools{justify-content:space-between}
.digest-tools{padding:18px 0}
.digest-switch{gap:7px}
.digest-tools .desk-action{min-height:34px;padding:7px 14px;font-size:13px}
.digest-empty,.digest-sheet{padding:26px clamp(20px,4vw,62px)}
.digest-intro{padding:2px 0 22px}
.digest-intro h2{font-weight:720;font-size:23px;letter-spacing:-.042em}
.digest-message{font-size:14px;font-weight:650;color:var(--green)}
.digest-intro p,.digest-notice,.digest-empty p{color:var(--muted);font-size:14px;margin-top:6px}
.digest-index{font-weight:700;font-size:19px;color:var(--accent);font-variant-numeric:tabular-nums}
.digest-entry{display:grid;grid-template-columns:32px minmax(0,1fr);padding:24px 0;gap:16px;border-top:1px solid var(--line)}
.digest-info{gap:8px 14px;color:var(--muted);font-size:13px;line-height:1.65}
.digest-info strong{color:var(--blue)}
.digest-entry h3{font-weight:700;margin:6px 0 8px;line-height:1.42;font-size:21px;letter-spacing:-.035em}
.digest-body{font-size:17px;line-height:1.77;color:#263e58;max-width:94ch;letter-spacing:-.021em}
.digest-proof{font-size:14px;margin-top:10px;color:var(--muted)}
.digest-proof p{padding-top:6px}
.digest-proof summary{color:#385777;font-size:13px;font-weight:600;cursor:pointer;width:fit-content;padding:4px 0}
.digest-entry .story-actions{margin-top:10px}
.digest-notice{margin:14px 0 0}
#desk-tabs a[data-view=summary]:before{content:"✦";color:#c55424}
#view-help .x-order-help{font-size:13px;font-weight:620}
#view-help .x-order-help summary{cursor:pointer}
#view-help .x-order-help p{font-weight:440;margin-top:7px}
.story-summary>b{color:var(--blue);display:block;font-size:13px;margin-bottom:3px}
@media(max-width:1000px){#desk-tabs{gap:15px}#desk-tabs a{font-size:14px}#summary-strip{gap:15px;grid-template-columns:115px minmax(0,1fr) auto;padding:14px 18px}.digest-flag{padding-right:7px}.digest-flag strong{font-size:15px}.digest-source{max-width:84px}}
@media(max-width:830px){#desk .status-line{display:none}#desk-tabs{justify-content:space-between;width:100%}#summary-strip{grid-template-columns:minmax(0,1fr) auto;gap:10px}.digest-flag{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;border:0}.digest-headlines{grid-row:2;grid-column:1 / -1}.digest-all{padding:3px 7px;font-size:12px}.digest-headlines li{gap:7px}.digest-lead{font-size:14px}#desk-tabs a[data-view=summary]:before{display:none}}
@media(max-width:600px){#desk-tabs{flex-wrap:nowrap;gap:9px;justify-content:flex-start;overflow-x:auto;scrollbar-width:thin}#desk-tabs a{flex-shrink:0;font-size:13px;padding:10px 2px}#summary-strip{margin:0 0 6px}#summary-strip .digest-flag>span:last-child{display:none}.digest-entry{grid-template-columns:1fr;gap:5px;padding:18px 0}.digest-index{font-size:14px}.digest-sheet{padding:18px}.digest-intro h2{font-size:20px}.digest-entry h3{font-size:18px}.digest-body{font-size:16px}.digest-tools{padding:13px 0}.digest-tools .filter{font-size:12px}}
`;

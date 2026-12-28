// Reader only. Keep Naver data out of the regular search, cache, shelf and Solar.
// Only a tab preference and a one-use timestamp (never a query or result) cross pages.
const preference="morning.reader.naver.off.v1";
const shortcut="morning.reader.naver.click.v1";

export const naverShortcut=`
(()=>{
  const link=document.getElementById("desk-lookup");
  const tag=document.getElementById("desk-naver");
  function sync(){
    try {
      tag.hidden=sessionStorage.getItem("${preference}")==="1";
    }catch{tag.hidden=true;}
    link.title=tag.hidden?"일반 뉴스 조회":"관심 키워드를 네이버에도 보내 일반 뉴스와 함께 조회";
  }
  sync();
  window.addEventListener("pageshow",sync);
  link.addEventListener("click",event=>{
    if(!event.isTrusted||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    try{
      sessionStorage.removeItem("${shortcut}");
      if(!tag.hidden)sessionStorage.setItem("${shortcut}",String(Date.now()));
    }catch{ /* A direct click in the editor still works with storage disabled. */ }
  });
})();
`;

export const naverOption=`
  <div id="naver-option">
    <label for="naver-include"><input id="naver-include" type="checkbox" checked autocomplete="off" aria-describedby="naver-note">네이버 뉴스 함께 조회</label>
    <p id="naver-note">조회할 키워드를 네이버에도 보내요. 공개 주제만 입력하세요.</p>
  </div>`;

export const naverStatus=`
  <div id="news-info" hidden>
    <div class="news-totals">
      <span id="regular-total"></span>
      <span id="naver-progress" role="status"></span>
      <span class="news-scope">네이버는 기간 제한 없이 주제당 최대 10건</span>
    </div>
    <nav id="news-jump" aria-label="키워드별 검색 결과로 이동"></nav>
  </div>`;

export const naverCSS=`
body[data-channel=x] #naver-option{display:none}
#naver-option{margin:16px 0 0;padding:11px 13px;background:#eff8f3;border-radius:10px}
#naver-option label{display:flex;align-items:center;gap:8px;font-size:15px;color:#11623f;cursor:pointer}
#naver-include{accent-color:#107249;width:17px;height:17px;margin:0}
#naver-note{font-size:13px;line-height:1.5;margin-top:4px;color:#466353}
#naver-option:has(input:not(:checked)){background:#f3f5f7}
#naver-option:has(input:not(:checked)) :is(label,p){color:var(--muted)}
#naver-option+.actions{margin-top:12px}
#news-info{padding-top:10px}
.news-totals{display:flex;gap:4px 16px;align-items:baseline;flex-wrap:wrap;font-size:14px;font-weight:660}
#regular-total{color:#254f7e}
#naver-progress{color:#196441}
.news-scope{font-size:13px;color:var(--muted);font-weight:450}
#news-jump:not(:empty){display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
#news-jump button{font-size:13px;padding:4px 10px;border:1px solid var(--line);border-radius:20px;color:var(--blue);text-align:left;max-width:100%;overflow-wrap:anywhere}
#news-jump button:hover{background:var(--pearl)}
#lookup-output{container-type:inline-size}
.news-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;padding:19px 0 16px;scroll-margin-top:16px}
.news-pair+.news-pair{border-top:2px solid var(--line)}
.news-pair:focus{outline:none}
.news-pair:focus-visible{outline:2px solid var(--blue);outline-offset:4px}
.news-pair>section{min-width:0}
#results .news-pair .topic{padding:0;border:0}
.news-label{display:flex;align-items:center;flex-wrap:wrap;gap:5px 10px;font-size:13px;color:var(--muted);padding:10px 0 8px;border-top:3px solid var(--blue)}
.news-label strong{color:#254f7e;font-size:16px}
.nv-source .news-label{border-color:#12925b}
.nv-source .news-label strong,.nv-source h3,.nv-source summary{color:#11623f}
.nv-credit{color:#166341;margin-left:auto;font-weight:680;font-size:12px}
.nv-list{margin:0;padding:0;list-style:none;color:var(--ink)}
.nv-list li{margin:0;padding:16px 0;border-bottom:1px solid var(--line)}
.nv-list:last-child li:last-child{border:0}
.nv-meta{display:flex;gap:3px 10px;align-items:baseline;flex-wrap:wrap;font-size:13px;line-height:1.55;color:var(--muted)}
.nv-meta a{color:#196441;font-weight:650}
.nv-title{display:block;font-size:17px;line-height:1.52;font-weight:680;letter-spacing:-.025em;margin-top:5px}
.nv-title:after{content:" ↗";color:#14613d;font-size:.85em}
.nv-list p{font-size:14px;color:#4e5e70;line-height:1.6;margin-top:6px}
.nv-source summary{font-size:15px;font-weight:650;padding:10px 0}
.nv-source .hint{margin-top:8px}
.nv-source .warning{color:var(--accent)}
#results .news-pair article>a{font-size:17px}
#results .news-pair .savebar{flex-wrap:wrap}
@container (max-width:640px){.news-pair{grid-template-columns:minmax(0,1fr);gap:16px}.news-pair+.news-pair{border-top:0}}
`;

export const naverClient=String.raw`
function setupNaverView(el,post){
  const id=value=>document.getElementById(value);
  const include=id("naver-include"),note=id("naver-note"),info=id("news-info");
  const nav=id("news-jump"),progress=id("naver-progress");
  const date=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const ext=(url,text,css)=>{
    const link=el("a",text,css);
    link.href=url;link.target="_blank";link.rel="noopener noreferrer";
    return link;
  };
  // The address alone (including #run), refreshes and restored tabs never
  // initiate a Naver search. Consume the home button's intent exactly once.
  let fromHome=false,active=null,revision=0;
  try{
    include.checked=sessionStorage.getItem("${preference}")!=="1";
    const age=Date.now()-Number(sessionStorage.getItem("${shortcut}"));
    sessionStorage.removeItem("${shortcut}");
    fromHome=location.hash==="#run"&&age>=0&&age<30000;
  }catch{ /* No session storage: require a direct editor action. */ }
  function explain(){
    note.textContent=include.checked?"조회할 키워드를 네이버에도 보내요. 공개 주제만 입력하세요.":"일반 뉴스만 조회해요. 키워드를 네이버에 보내지 않아요.";
  }
  explain();
  include.addEventListener("change",()=>{
    revision++;
    try{
      if(include.checked)sessionStorage.removeItem("${preference}");
      else sessionStorage.setItem("${preference}","1");
    }catch{}
    explain();
    if(!include.checked)active?.stop();
  });
  window.addEventListener("pagehide",()=>{revision++;active?.stop();});
  function row(item){
    const li=el("li");
    if(item.unavailable){
      li.append(el("p","이 기사는 원문 주소나 내용을 확인할 수 없어 표시하지 않았어요.","nv-meta"));
      return li;
    }
    const meta=el("div","","nv-meta");
    meta.append(el("strong",item.source));
    if(item.publishedAt)meta.append(el("span",date.format(new Date(item.publishedAt))));
    if(item.url.startsWith("http://"))meta.append(el("span","HTTP 원문 (암호화되지 않은 주소)"));
    if(item.naverUrl)meta.append(ext(item.naverUrl,"네이버 뉴스 ↗"));
    li.append(meta,ext(item.url,item.title,"nv-title"));
    if(item.description)li.append(el("p",item.description));
    return li;
  }
  function showItems(out,items){
    const rows=items.map(row);
    const list=el("ol","","nv-list");
    list.append(...rows.slice(0,3));
    out.append(list);
    if(rows.length>3){
      const more=el("details","","nv-more"),summary=el("summary");
      const rest=el("ol","","nv-list");rest.start=4;
      const update=()=>{summary.textContent=more.open?"접기":"기사 "+(rows.length-3)+"건 더 보기";};
      more.addEventListener("toggle",update);
      update();
      rest.append(...rows.slice(3));
      more.append(summary,rest);
      out.append(more);
    }
  }
  function panel(group,index,total){
    const pair=el("div","","news-pair"),left=el("section","","regular-source"),right=el("section","","nv-source");
    pair.tabIndex=-1;
    left.setAttribute("aria-label",group.keyword+" 일반 뉴스");
    right.setAttribute("aria-label",group.keyword+" 네이버 뉴스");
    const regular=el("div","","news-label");
    regular.append(el("strong","일반 뉴스"),el("span","최근 24시간"));
    left.append(regular,group.box);
    const heading=el("div","","news-label");
    heading.append(el("strong","네이버 뉴스"),el("span","정확도순"),ext("https://developers.naver.com/","NAVER 오픈 API","nv-credit"));
    const title=el("div","","row"),state=el("span","대기 중","state"),out=el("div","","nv-content");
    title.append(el("h3",group.keyword),state);
    right.append(heading,title,out);
    pair.append(left,right);
    if(total>1){
      const jump=el("button",group.keyword);
      jump.type="button";
      jump.setAttribute("aria-label",(index+1)+"번째 키워드 "+group.keyword+" 결과로 이동");
      jump.addEventListener("click",()=>{
        pair.focus({preventScroll:true});
        pair.scrollIntoView({block:"start"});
      });
      nav.append(jump);
    }
    return {pair,state,out,keyword:group.keyword};
  }
  function start(run,ticket){
    if(ticket!==revision||!include.checked||run.x||run.day||!run.groups.length||run.abort.signal.aborted)return;
    active?.stop();
    const controller=new AbortController();
    const boxes=run.groups.map((group,i)=>panel(group,i,run.groups.length));
    const total=boxes.length;
    let done=0,failed=0,found=0;
    const report=()=>{
      const status=done<total?done+" / "+total+"개 조회 완료":
        failed===total?failed+"개 키워드 확인 필요":
        found+"건"+(failed?" · "+failed+"개 키워드 확인 필요":"");
      progress.textContent="네이버 뉴스 "+status;
    };
    id("groups").replaceChildren(...boxes.map(box=>box.pair));
    id("heading").textContent="뉴스 검색 결과";
    const regular=id("regular-total");
    run.reportRegular=()=>{
      const count=run.groups.reduce((sum,g)=>sum+(g.displayed||0),0);
      const pending=run.groups.some(g=>g.status==="pending");
      const incomplete=run.groups.some(g=>g.status==="partial"||g.status==="error");
      regular.textContent="일반 뉴스 "+(pending?"조회 중…":!count&&incomplete?"확인 필요":count+"건"+(incomplete?" · 일부 확인":""));
    };
    info.hidden=false;
    report();
    const expire=setTimeout(stop,86400000);
    function stop(){
      if(active?.stop!==stop)return;
      active=null;
      controller.abort();
      clearTimeout(expire);
      run.abort.signal.removeEventListener("abort",stop);
      nav.replaceChildren();
      progress.textContent="";
      regular.textContent="";
      run.reportRegular=null;
      info.hidden=true;
      if(!run.abort.signal.aborted){
        id("groups").replaceChildren(...run.groups.map(group=>group.box));
        id("heading").textContent="최근 24시간";
      }
    }
    active={stop};
    run.abort.signal.addEventListener("abort",stop,{once:true});
    // The relay grants one Naver call at a time. Do not queue the whole
    // form on the server, and stop immediately if a provider pause is known.
    async function search(){
      let paused=null;
      for(const box of boxes){
        if(controller.signal.aborted)return;
        const {state,out,keyword}=box;
        state.textContent="조회 중…";
        try{
          const data=paused||await post("/api/now/naver",{keyword,consent:include.checked},controller.signal);
          if(controller.signal.aborted)return;
          if(data.unavailable){
            const wait=Date.parse(data.retryAt)>Date.now();
            if(wait)paused=data;
            state.textContent="확인 필요";
            out.append(el("p",data.error+(wait?" "+date.format(new Date(data.retryAt))+" 이후 다시 조회해 주세요.":""),"hint warning"));
            failed++;
          }else if(!data.items.length){
            state.textContent="0건";
            out.append(el("p","네이버 뉴스에 일치하는 기사가 없어요.","hint"));
          }else{
            showItems(out,data.items);
            const skipped=data.items.filter(item=>item.unavailable).length;
            found+=data.items.length-skipped;
            state.textContent=(data.items.length-skipped)+"건"+(skipped?" · 표시 불가 "+skipped+"건":"");
          }
        }catch(err){
          if(controller.signal.aborted)return;
          state.textContent="확인 필요";
          out.append(el("p",err instanceof TypeError?"네트워크 연결을 확인하고 다시 시도하세요.":err.message,"hint warning"));
          failed++;
        }
        done++;
        report();
      }
    }
    // Allow the normal news first paint and queue to start in this same turn.
    Promise.resolve().then(search);
  }
  return {fromHome,request:()=>include.checked?revision:null,start};
}
`;

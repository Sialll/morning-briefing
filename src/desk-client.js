// Nonce-protected browser module. Render data only through text nodes.
export const deskClient = String.raw`
(()=>{
  const $=id=>document.getElementById(id);
  const {el,time,external}=Brief;
  const {when,day,kday}=Insights;
  const nodes=sel=>Array.from(document.querySelectorAll(sel));
  const hide=(x,v)=>x.hidden=!!v;
  const action=(text,cls,fn)=>{
    const b=el("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;
  };
  const go=(text,url,cls)=>{const a=el("a",text,cls);a.href=url;return a;};
  const link=(item,title,cls)=>external(item,title||item.translation||item.title,cls);
  const chip=(label,type)=>el("span",label,"status-tag "+(type||""));
  const date=v=>{const d=new Date(v);return Number.isFinite(+d)?time(d):"";};
  const tiny=v=>{const t=date(v);return t.match(/\d\d:\d\d/)?.[0]||t;};
  const title=x=>x.translation||x.title;
  const kind=x=>x.kind==="x"?"X 게시물":x.kind==="official"?"공식 발표":"뉴스";
  const stock=["우주","최신 기술","AI","지진","증시"];
  const noTracking="저장한 뉴스와 X 글, Solar 요약의 후속 소식을 이 브라우저에서 확인할 수 있어요.";
  const pages={today:"주요 소식",changes:"어제와 달라진 소식",cross:"공식 자료 대조",following:"추적 중인 이슈"};
  let view="today",filter="",mode="rank",page=0,focus="",sub="",model=null,request=null,error="",shelfError="";
  let payload=null,topicRequest=null,working=false;
  const PAGE_SIZE=7;
  const edition=Brief.editionItems();
  const summaryByUrl=new Map();
  const digest=createSummaryView(edition,$("board").dataset.editionDay);
  const solar=mountSolar(()=>({keywords:Brief.keywords().join(", "),daily:false}),result=>{
    digest.remember(result);
    if(payload)build();
  });
  const readId="morning.reader.follow-read.v1";
  function readTimes(){
    try{
      const a=JSON.parse(localStorage.getItem(readId)||"[]");
      if(Array.isArray(a))return new Map(a);
    }catch{}
    return new Map();
  }
  function markRead(saved,hits){
    try{
      const m=readTimes(),keep=new Set(library.tracked().map(t=>t.url));
      m.set(saved.url,Math.max(...hits.map(h=>when(h.item))));
      localStorage.setItem(readId,JSON.stringify([...m].filter(([url])=>keep.has(url))));
      render();
    }catch{$("board-alert").hidden=false;$("board-alert").textContent="읽음 상태를 저장하지 못했어요.";}
  }
  const labelCheck=c=>chip(c.label,c.state==="different"?"orange":c.matches.length?"green":c.state==="offline"||c.partial?"gold":"gray");
  const rankChip=rank=>chip("중요도 "+rank.level,rank.level==="높음"?"orange":rank.level==="보통"?"blue":"gray");
  const fromTrack=s=>({...s,kind:s.kind==="post"?"x":"news",topic:Insights.topic(s)});
  function rowsOf(view){
    if(!model)return [];
    if(view==="following"){
      const reads=readTimes();
      return model.tracking.map(({saved,hits})=>{
        const item=fromTrack(saved),base=hits[0]?.item||item;
        const unread=hits.filter(h=>when(h.item)>(reads.get(saved.url)||0)).length;
        return {item,hits,unread,rank:Insights.priority(base,{follow:!!hits.length,now:model.now}),at:hits.length?when(base):Date.parse(item.savedAt)};
      }).sort((a,b)=>b.unread-a.unread||b.at-a.at);
    }
    if(view==="cross")return [...model.cross];
    if(view==="changes")return [...model.changes];
    return [...model.board];
  }
  const hitTopic=(row,k)=>row.item.topic===k||row.item.keyword===k||Insights.compact(row.item.title).includes(Insights.compact(k))||
    (k==="최신 기술"&&row.item.topic==="AI");
  function build(){
    if(!payload)return;
    digest.load(payload);
    summaryByUrl.clear();
    for(const item of [...edition,...digest.stories().slice().reverse()])if(item.summary)summaryByUrl.set(item.url,item);
    const handles=Brief.accounts();
    const data=payload.items.map(item=>{
      const p=summaryByUrl.get(item.url);
      return p&&Insights.compact(p.title)===Insights.compact(item.title)?{...item,summary:p.summary,translation:p.translation,rank:p.rank,selection:p.selection,evidence:p.evidence}:item;
    });
    const extra=Brief.historyRows();
    const all=data.concat(extra,edition).filter(row=>Brief.allowed(row,handles));
    const now=new Date(Math.max(Date.parse(payload.asOf),...extra.map(x=>Date.parse(x.checkedAt)||0).filter(t=>t<=Date.now()+5000))).toISOString();
    $("desk-date").textContent=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",month:"long",day:"numeric",weekday:"long"}).format(new Date(now));
    model=Insights.build({...payload,asOf:now,items:all},library.tracked(),Brief.keywords());
    render();
  }
  const labels={ok:"정상",pending:"확인 전",stale:"이전 자료",waiting:"재시도 대기",retry:"재시도 예정",error:"최근 실패"};
  const problems={"RSS HTTP 429":"요청 한도","RSS HTTP 503":"일시 중단","RSS HTTP 403":"접근 거절","RSS HTTP 401":"인증 실패",timeout:"시간 초과",format:"응답 형식",index:"색인 오류",busy:"요청 집중"};
  const waiting=x=>x.status==="waiting"&&Date.parse(x.retryAt)<=Date.now()?"retry":x.status;
  const trouble=x=>["waiting","retry","error","stale"].includes(waiting(x));
  const allSources=()=>[...(payload?.searchSources||[]),...(model?.health||[])];
  const healthGroups=[
    ["service","검색 서비스"],["x","X 기본 주제"],["catalog","X 분야별 수집"],["news","국내 언론사"],["official","공식 기관"]
  ];
  const groupOf=r=>r.group||(r.x?"x":"official");
  const precise=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const fullTime=v=>v&&date(v)?precise.format(new Date(v)):"기록 없음";
  let readingHealth=false,healthOpen=false,healthFilter="all";
  function renderHealth(){
    const btn=$("open-health"),root=$("health-rows");
    const rows=allSources(),delayed=rows.filter(trouble);
    btn.textContent="수집 상태"+(delayed.length?" · 확인 필요 "+delayed.length:"");
    btn.classList.toggle("attention",!!delayed.length);
    btn.setAttribute("aria-expanded",String(healthOpen));
    $("sources").hidden=!healthOpen;
    if(!healthOpen)return;
    const filtered=healthFilter==="all"?rows:delayed;
    $("health-time").textContent=payload?.asOf?date(payload.asOf)+" 기준  ·  한국 시간":"연결 확인 중…";
    $("health-all").textContent="전체 "+rows.length;
    $("health-errors").textContent="확인 필요 "+delayed.length;
    $("health-errors").setAttribute("aria-pressed",String(healthFilter!=="all"));
    $("health-all").setAttribute("aria-pressed",String(healthFilter==="all"));
    root.replaceChildren();
    if(!rows.length)root.append(el("p",error||"출처별 상태를 확인하고 있어요."));
    else if(!filtered.length)root.append(el("p","현재 지연되거나 실패한 출처가 없어요."));
    for(const [id,title] of healthGroups){
      const group=filtered.filter(r=>groupOf(r)===id);
      if(!group.length)continue;
      const box=el("div",undefined,"health-group");
      box.append(el("h3",title));
      const grid=el("div",undefined,"health-grid");
      for(const item of group){
        const level=waiting(item);
        const card=el("div",undefined,"health-card "+level),head=el("div",undefined,"health-head");
        head.append(el("strong",item.name),el("span",labels[level]||"상태 미확인","health-badge"));
        card.append(head);
        const line=(k,v)=>{
          const row=el("div",undefined,"health-line");
          row.append(el("span",k),el("time",v));
          card.append(row);
        };
        line("최근 시도",fullTime(item.checked));
        line("마지막 성공",fullTime(item.last));
        if(trouble(item)){
          const cause=problems[item.reason]||(/RSS HTTP \d+/.test(item.reason||"")?item.reason.slice(4):"");
          const retry=level==="waiting"?"재시도 가능 "+fullTime(item.retryAt):level==="retry"?"다음 요청 때 다시 확인":level==="stale"?"최근 확인 기록이 없어요.":"이전 자료가 있으면 유지해요.";
          card.append(el("p",[cause,retry].filter(Boolean).join(" · "),"health-reason"));
        }
        grid.append(card);
      }
      box.append(grid);root.append(box);
    }
  }
  async function readHealth(){
    if(readingHealth||request)return;
    readingHealth=true;
    const b=$("reload-health");b.disabled=true;
    $("health-time").textContent="수집 기록 확인 중…";
    try{
      const latest=await Brief.feed(true);
      if(!payload||Date.parse(latest.asOf)>=Date.parse(payload.asOf)){
        payload=latest;error="";build();
      }else renderHealth();
    }catch{
      $("health-time").textContent="상태 갱신 실패 · "+(payload?.asOf?date(payload.asOf)+" 기록":"확인 기록 없음");
    }finally{readingHealth=false;b.disabled=false;}
  }
  function toggleHealth(show){
    healthOpen=show;
    renderHealth();
    if(show&&(!payload||Date.now()-Date.parse(payload.asOf)>15000))readHealth();
    if(!show&&location.hash==="#sources")history.replaceState(null,"",location.pathname+location.search);
  }
  $("open-health").addEventListener("click",()=>toggleHealth(!healthOpen));
  $("reload-health").addEventListener("click",readHealth);
  $("close-health").addEventListener("click",()=>{toggleHealth(false);$("open-health").focus();});
  $("health-all").addEventListener("click",()=>{healthFilter="all";renderHealth();});
  $("health-errors").addEventListener("click",()=>{healthFilter="errors";renderHealth();});
  setInterval(()=>{if(healthOpen&&!document.hidden&&view!=="edition"&&!working)readHealth();},60000);

  function sources(){
    renderHealth();
    const sourceList=$("source-list");
    const rows=model.health,official=rows.filter(x=>!x.x),pub=rows.filter(x=>x.x);
    const health=rs=>rs.filter(x=>x.status==="ok").length+" / "+rs.length;
    $("coverage").textContent="공식 피드 "+health(official)+" · X 주제 "+health(pub)+" 최근 수집";
    sourceList.replaceChildren();
    for(const row of rows){
      const box=el("div"),ok=row.status==="ok";
      box.append(el("strong",row.name),el("span",labels[waiting(row)]||"미확인",ok?"":"warn"),
        el("span","최근 시도 "+fullTime(row.checked)),el("span","마지막 성공 "+fullTime(row.last)));
      sourceList.append(box);
    }
  }
  function issueTitle(item,cls){
    const h=el("h2",title(item),cls);
    if(item.kind==="x")h.className+=" x-title";
    return h;
  }
  function meta(box,item,stamp){
    const row=el("div",undefined,"story-meta");
    row.append(el("span",item.kind==="x"?(item.author?"@"+item.author:"X 게시물"):item.source,"source-name"));
    if(item.provider&&item.kind==="x")row.append(el("span",item.provider));
    if(stamp)row.append(el("span",date(stamp)+(item.kind==="x"?" 색인":"")));
    box.append(row);
  }
  function heading(box,text){
    const node=el("h3",text,"segment-title");box.append(node);return node;
  }
  function section(box,cls=""){
    const s=el("div",undefined,"story-segment "+cls);box.append(s);return s;
  }
  function entry(box,label,item,cls="",prior=false){
    const row=el("div",undefined,"event-point "+cls);
    const m=el("div",undefined,"event-label");
    m.append(el("strong",label),el("span",item.source+"  ·  "+(prior?"수정 전 제목":date(when(item)))));
    if(prior)row.append(m,el("span",title(item),"point-link"));
    else row.append(m,link(item,title(item)+" ↗","point-link"));
    box.append(row);
  }
  function diff(box,fields,a="이전",b="현재"){
    if(!fields?.length)return;
    const group=el("div",undefined,"change-grid");
    for(const f of fields){
      const tr=el("div");
      tr.append(el("span",f.key),el("span",a+"  "+f.from),el("strong",f.same?"같음":"다름",f.same?"match":"warn"),el("span",b+"  "+f.to));
      group.append(tr);
    }
    box.append(group);
  }
  function deltaBlock(box,row){
    const {delta:d,item}=row;
    const s=section(box,"compare-block");
    heading(s,d.revision?"제목 수정 내역":"어제와 오늘");
    const points=el("div",undefined,"timeline");
    entry(points,d.revision?"이전":"어제",d.before,"",d.revision);
    entry(points,d.revision?"수정":"오늘",item,"active");
    s.append(points);
    diff(s,d.facts);
    const caption=d.revision?"같은 원문의 제목이 바뀐 시각  "+date(when(item)):
      "연결 단서  "+d.anchors.join(" · ")+"  /  관련 후속 자료로 추정";
    s.append(el("p",caption,"annotation"));
  }
  function crossBlock(box,c,item){
    const s=section(box,"cross-block");
    heading(s,"X와 공식 발표 대조");
    const status=el("div",undefined,"status-detail");
    status.append(labelCheck(c),el("span","최근 수집된 공식 피드 "+c.checked+"개"));
    s.append(status,el("p",c.note,"check-note"));
    if(c.matches.length){
      for(const [ix,m] of c.matches.entries()){
        const pair=el("div",undefined,"pair");
        pair.append(el("p",(c.matches.length>1?"발표 "+(ix+1)+"  /  ":"")+"공통 단서  "+m.anchors.join(" · "),"annotation"),
          link(m.item,m.item.title+" ↗","point-link"));
        meta(pair,m.item,when(m.item));
        diff(pair,m.facts,"X","공식");
        if(m.item.health&&m.item.health!=="ok")pair.append(el("p","이전 수집본이에요. 최신 발표는 원문에서 확인하세요.","annotation warn"));
        s.append(pair);
      }
    }
    if(c.partial)s.append(el("p","일부 피드가 지연되거나 연결되지 않았어요. 하단에서 출처별 수집 시각을 확인하세요.","annotation"));
    if(item.checkedAt)s.append(el("p","X 색인 수집  "+date(item.checkedAt),"annotation"));
  }
  function save(box,item){
    const bar=el("div",undefined,"savebar story-actions");
    bar.append(link(item,item.kind==="x"?"X 원문 보기 ↗":"원문 보기 ↗","original"));
    library.controls(item,bar);box.append(bar);
  }
  function reasons(box,row){
    const s=el("details",undefined,"why"),line=el("summary");
    const primary=row.item.selection||row.rank.reasons[0];
    line.append(el("strong",row.item.selection?"Solar 선정 이유":"선정 이유"),el("span",primary));
    s.append(line);
    const list=el("ul");
    for(const reason of row.rank.reasons.filter(r=>r!==primary).slice(0,3))list.append(el("li",reason));
    if(!list.children.length)list.append(el("li","추가 단서가 없어 참고용으로 표시해요."));
    s.append(list,el("p","중요도는 새 소식, 전날 대비 변화, 대조할 발표 유무와 구체성을 기준으로 표시해요. 사실일 확률을 뜻하지 않아요.","annotation"));
    box.append(s);
  }
  function tracking(box,row){
    const {item,hits,unread}=row;
    const s=section(box,"tracking");
    const top=heading(s,"후속 소식 "+hits.length+"건");
    if(unread)top.append(action("모두 읽음","text-action",()=>markRead(item,hits)));
    if(!hits.length){
      s.append(el("p","저장 이후 수집한 자료에서 이어지는 소식을 아직 찾지 못했어요. 새 발표나 제목 수정이 확인되면 이곳에 표시해요.","check-note"));
    }else{
      const last=readTimes().get(item.url)||0;
      for(const h of hits){
        const block=el("div",undefined,"hit");
        const type=h.revision?"원문 제목 수정":h.item.kind==="x"?"관련 X 글":h.item.kind==="official"?"후속 발표 후보":"후속 보도 후보";
        entry(block,(when(h.item)>last?"새 소식 · ":"")+type,h.item,"active");
        diff(block,h.facts,"저장","후속");
        block.append(el("p","연결 단서  "+h.anchors.join(" · "),"annotation"));
        s.append(block);
      }
    }
    s.append(el("p","추적 시작  "+date(item.savedAt)+(item.keyword?" · 키워드 ‘"+item.keyword+"’":"")+" · 최근 7일 수집 자료 기준","annotation"));
  }
  function details(row){
    const box=$("story");
    box.replaceChildren();
    if(!row){
      const blank=el("div",undefined,"blank-story");
      const following=view==="following",changes=view==="changes";
      blank.append(el("p",following?"후속 추적":changes?"어제와 비교":"공개 자료","eyebrow"),
        el("h2",filter?"필터에 맞는 소식이 없어요":following?"궁금한 소식을 저장해 보세요":changes?"아직 연결된 후속 발표가 없어요":"다른 소식도 살펴보세요"));
      blank.append(el("p",following?"기사 아래 ‘후속 추적’을 누르면 원문도 함께 저장돼요. 나중에 보드를 열면 새로 나온 관련 발표를 이곳에서 볼 수 있어요.":changes?"오늘 발표된 모든 소식은 ‘전체 이슈’에서 볼 수 있어요. 단순 새 기사와 기존 이슈의 변화를 구분합니다.":"키워드를 바꾸거나 뉴스·X 검색에서 지금 들어온 소식을 찾아보세요."));
      if(filter||sub)blank.append(action("필터 초기화","desk-action",()=>{filter=sub="";reset();}));
      else blank.append(go(following?"이슈 둘러보기":"전체 이슈 보기","/","desk-action"),go("뉴스·X 검색","/now","desk-action"));
      box.append(blank);return;
    }
    const {item,check,delta}=row;
    const top=el("div",undefined,"article-intro");
    const badges=el("div",undefined,"story-badges");
    badges.append(chip(item.topic,"section-label"),chip(kind(item),"gray"));
    if(row.follow)badges.append(chip("저장 후 새 소식","green"));
    if(row.hits)badges.append(chip(row.unread?"새 소식 "+row.unread+"건":"추적 중","green"));
    if(delta)badges.append(chip(delta.label,"orange"));
    if(!row.hits)badges.append(rankChip(row.rank));
    top.append(badges,issueTitle(item,"story-title"));
    if(item.translation&&item.translation!==item.title)top.append(el("p",item.title,"source-title"));
    meta(top,item,item.publishedAt);
    if(item.kind==="x"&&!row.hits)top.append(Brief.metricLine(item));
    if(item.kind==="x"&&row.hits){
      const found=model.cross.find(x=>x.item.url===item.url);
      if(found)top.append(Brief.metricLine(found.item));
    }
    if(item.summary){
      const summary=el("div",undefined,"story-summary");
      summary.append(el("b","AI 요약 · Solar"),el("span",item.summary));
      if(item.evidence){
        const proof=el("details",undefined,"digest-proof");
        proof.append(el("summary","요약 근거 보기"),el("p","“"+item.evidence+"”"));summary.append(proof);
      }
      top.append(summary);
    }
    if(item.health&&item.health!=="ok")top.append(el("p","이전 수집본 · "+date(item.checkedAt)+" 확인","annotation warn"));
    if(!row.hits)reasons(top,row);
    save(top,item);
    box.append(top);
    if(row.hits)tracking(box,row);
    if(delta)deltaBlock(box,row);
    if(check)crossBlock(box,check,item);
    if(row.hits&&item.kind==="x")crossBlock(box,Insights.comparison(item,model.official,model.health),item);
    if(!row.hits&&!check&&item.kind==="official"){
      const related=model.cross.filter(r=>r.check.matches.some(m=>m.item.url===item.url));
      if(related.length){
        const s=section(box);heading(s,"함께 확인할 X 글");
        for(const r of related.slice(0,3))s.append(link(r.item,r.item.title+" ↗","pair point-link"));
      }
    }
  }
  function render(){
    if(!model||view==="edition")return;
    const saved=rowsOf("following");
    const total=rowsOf(view);
    const counts={today:model.board.length,summary:digest.count(),changes:model.changes.length,cross:model.cross.length,following:saved.length};
    const unread=saved.reduce((n,r)=>n+r.unread,0);
    for(const a of nodes("#desk-tabs a")){
      const span=a.querySelector("span"),t=a.dataset.view;
      span.textContent=String(counts[t]);
      if(t==="following"&&unread){span.textContent=counts[t]+" · 새 소식 "+unread;span.className="unread";}
      else span.className="";
    }
    const summaryOpen=view==="summary";
    digest.show(view,filter);
    hide($("filterline"),summaryOpen);hide($("view-help"),summaryOpen);hide($("story-workspace"),summaryOpen);
    if(summaryOpen){sources();status();return;}
    const filters=$("topics");
    filters.replaceChildren();
    function option(k,label,selected,toggle){
      const b=action(label,"filter",toggle||(()=>selectTopic(k)));
      b.setAttribute("aria-pressed",String(selected));filters.append(b);
    }
    if(view==="cross"){
      option("","전체",!sub&&!filter,()=>{filter=sub="";reset();});
      option("","관련 발표 있음",sub==="paired",()=>{filter="";sub="paired";reset();});
      option("","추가 확인 필요",sub==="other",()=>{filter="";sub="other";reset();});
    }else if(view==="following"){
      option("","전체",!sub&&!filter,()=>{filter=sub="";reset();});
      option("","새 소식만",sub==="new",()=>{sub="new";reset();});
    }else option("","전체",!filter);
    if(view!=="following"){
      const words=Brief.keywords();
      for(const k of words)option(k,k,k===filter);
      const others=[...new Set(total.map(x=>x.item.topic))].filter(k=>k&&!words.includes(k)).slice(0,5);
      for(const k of others)option(k,k,k===filter);
    }
    const notes={
      changes:"어제와 오늘의 발표를 연결하고, 같은 원문에서 제목이 바뀐 경우도 표시해요. 단순 신규 기사는 제외했어요.",
      cross:"",
      following:noTracking+"  저장 후 나온 발표, 제목 변경과 검색 결과를 비교해요."
    };
    const help=$("view-help");help.replaceChildren();
    if(notes[view])help.append(el("span",notes[view]));
    if(view==="following")help.append(go("보관함 관리 ↗","/saved","text-action"));
    if(view==="cross"&&Brief.accounts().length)help.append(go("관심 계정 필터 사용 중","/now#x","text-action"));
    let rows=total.filter(row=>(!filter||hitTopic(row,filter))&&(!sub||(sub==="paired"?row.check?.matches.length:sub==="other"?!row.check?.matches.length:row.unread)));
    if(view==="cross"){
      const n=rows.filter(r=>Brief.usableMetrics(r.item)).length;
      const info=el("div");
      info.append(el("strong","반응 수치 "+n+" / "+rows.length+"건"),el("span",n?"  ·  인기와 공식 발표 대조 결과는 별개예요.":mode==="rank"?"  ·  반응 수치를 확인하지 못했어요.":"  ·  확인된 반응이 없어 최신순으로 표시해요."));
      const how=el("details",undefined,"x-order-help");
      how.append(el("summary","인기순 기준"),el("p","공개된 좋아요·조회·재게시 수에 각각 1을 더한 뒤 로그로 바꾸고 5 대 3 대 2로 반영해요. 수치가 없는 글은 뒤에 두며, 같은 점수에서는 최신 글을 우선해요. 집계는 FxEmbed에서 확인한 시각 기준입니다. 공통 단서가 있어도 게시물의 주장 전부가 확인되지는 않아요."));
      help.append(info,how);
      if(["popular","views","likes"].includes(mode))rows.sort((a,b)=>Brief.comparePosts(a.item,b.item,mode));
      if(mode==="rank")rows.sort((a,b)=>b.rank.score-a.rank.score||when(b.item)-when(a.item));
    }
    hide(help,!help.childElementCount);
    if(mode==="time")rows.sort((a,b)=>(b.at||when(b.item))-(a.at||when(a.item)));
    if(view==="today"&&mode==="rank"){
      // Keep follow-ups and conflicting reports in their editorial slots. Reorder
      // other social posts by the server-provided score, leaving news alone.
      const eligible=r=>r.item.kind==="x"&&!r.follow&&r.check?.state!=="different";
      const popular=rows.filter(eligible).sort((a,b)=>Brief.comparePosts(a.item,b.item));
      let i=0;
      rows=rows.map(r=>eligible(r)?popular[i++]:r);
    }
    if(!filter&&view==="today"&&mode==="rank"){
      // Spread the first screen across sources. Never discard other results.
      const first=[],later=[],used=new Map();
      for(const row of rows){
        const k=row.item.source==="X"?row.item.topic+"–X":row.item.source,n=used.get(k)||0;
        if(n>=2&&first.length<PAGE_SIZE&&!row.delta&&!row.follow)later.push(row);
        else {first.push(row);used.set(k,n+1);}
      }
      const pageItems=first.splice(0,PAGE_SIZE);
      rows=pageItems.concat(later,first);
    }
    const max=Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1);
    if(page>max)page=max;
    const start=page*PAGE_SIZE,show=rows.slice(start,start+PAGE_SIZE);
    const front=mode==="rank"&&view==="today"?
      rows.map(r=>r.item).filter(r=>r.kind==="x"&&Brief.usableMetrics(r)?.score>0).sort((a,b)=>Brief.comparePosts(a,b))[0]:null;
    const previousId=focus,expanded=$("story").querySelector(".why")?.open;
    const selected=show.find(r=>r.item.url===focus)||show[0];
    focus=selected?.item.url||"";
    const list=$("feed-list");list.replaceChildren();
    $("list-title").textContent=pages[view]+" "+rows.length+"건";
    if(!show.length)list.append(el("p",working?"관련 소식을 조회하고 있어요…":view==="following"?"표시할 추적 소식이 없어요.":"표시할 결과가 없어요.","empty-list"));
    function select(row,b){
      focus=row.item.url;
      for(const node of list.children)node.setAttribute("aria-pressed",String(node===b));
      details(row);
      if(window.matchMedia("(max-width: 860px)").matches)$("story").scrollIntoView({block:"start"});
    }
    for(const [i,row] of show.entries()){
      const item=row.item,b=action("","story-choice",()=>select(row,b));
      b.setAttribute("aria-pressed",String(focus===item.url));b.setAttribute("aria-controls","story");
      const body=el("span",undefined,"choice-body"),m=el("span",undefined,"choice-meta");
      m.append(el("strong",item.topic||"기타"),el("span",item.source));
      const t=row.at||when(item);
      m.append(el("span",kday(t)===kday(model.now)?tiny(t):date(t),"choice-time"));
      const status=el("span",undefined,"choice-tags");
      if(row.hits)status.append(chip(row.unread?"새 소식 "+row.unread+"건":row.hits.length?"후속 "+row.hits.length+"건":"추적 중",row.hits.length?"green":"gray"));
      else if(row.delta)status.append(chip(row.delta.label,"orange"));
      else if(row.check)status.append(labelCheck(row.check));
      else if(row.follow)status.append(chip("새 소식","green"));
      else if(row.rank.level==="높음")status.append(rankChip(row.rank));
      if(front===item&&row.check&&!row.check.matches.length){
        status.replaceChildren(chip("인기 글","orange"));
      }
      if(status.childElementCount)m.insertBefore(status,m.lastChild);
      if(item.summary&&!status.childElementCount)m.insertBefore(chip("AI 요약","blue"),m.lastChild);
      body.append(m,el("span",title(item),"choice-title"));
      if(item.kind==="x"&&!row.hits&&(view==="cross"||Brief.usableMetrics(item)))body.append(Brief.metricLine(item,true));
      b.append(el("span",String(start+i+1).padStart(2,"0"),"choice-number"),body);
      list.append(b);
    }
    const controls=$("pager");controls.replaceChildren();hide(controls,!max);
    if(max){
      const turn=p=>{page=p;focus="";render();$("inbox").scrollIntoView({block:"nearest"});};
      const prev=action("‹  이전","plain-nav",()=>turn(page-1)),next=action("다음  ›","plain-nav",()=>turn(page+1));
      prev.disabled=page===0;next.disabled=page===max;
      controls.append(prev,el("span",page+1+" / "+(max+1)),next);
    }
    details(selected);
    if(expanded&&focus===previousId&&$("story").querySelector(".why"))$("story").querySelector(".why").open=true;
    sources();status();
  }
  let updating=false,checkedStale=0;
  async function catchUp(){
    if(!payload||updating||Date.now()-checkedStale<600000)return;
    const slots=payload.sources.filter(r=>r.x).flatMap((r,i)=>r.status==="ok"||waiting(r)==="waiting"?[]:[i]);
    if(!slots.length)return;
    updating=true;checkedStale=Date.now();status();
    try{
      // Avoid a burst of five identical-provider lookups during an outage.
      const update=async slot=>{
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),24000);
        try{
          const r=await fetch("/api/briefing/update",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",cache:"no-store",body:JSON.stringify({slot}),signal:ctrl.signal});
          return r.ok?(await r.json()).state:"previous";
        }finally{clearTimeout(timer);}
      };
      const results=[];
      while(slots.length){
        const result=await update(slots.shift()).catch(()=>"previous");
        results.push(result);
        if(result==="previous"||result==="waiting")break;
      }
      if(results.length){
        const result=await Brief.feed(true);
        if(Date.parse(result.asOf)>Date.parse(payload.asOf)){
          payload=result;
          build();
        }
      }
    }catch{ /* Retain the previous timestamps and their warning. */ }
    finally{updating=false;status();}
  }
  function status(){
    const stamp=$("checked-at");
    stamp.textContent=working?"이슈 확인 중…":updating?"이전 X 색인 갱신 중…":model?tiny(payload.asOf)+" 조회":"출처 확인 중…";
    $("reload-board").disabled=working;
    const warning=$("board-alert");
    const issues=[error,shelfError].filter(Boolean);
    if(!library.available())issues.push("저장 공간을 읽지 못했어요. 브라우저에서 사이트 데이터 사용을 허용해 주세요.");
    warning.textContent=issues.join("  ");hide(warning,!issues.length);
  }
  let workCount=0;
  const searched=new Map();
  async function findWords(words,force=false){
    const queries=[...new Set(words)].filter(w=>w&&w.length<=40&&(force||!(Date.now()-searched.get(w)<300000)));
    if(!queries.length)return;
    const id=++workCount;
    topicRequest?.abort();topicRequest=new AbortController();
    const signal=topicRequest.signal;
    working=true;shelfError="";status();
    let failure=0;
    for(const w of queries){
      if(signal.aborted||id!==workCount)return;
      const result=await Promise.allSettled(["search","x"].map(async path=>{
        const ctrl=new AbortController(),abort=()=>ctrl.abort();
        signal.addEventListener("abort",abort,{once:true});
        const timer=setTimeout(abort,21000);
        try{return await Brief.lookup(w,path,ctrl.signal,force);}
        finally{clearTimeout(timer);signal.removeEventListener("abort",abort);}
      }));
      if(signal.aborted||id!==workCount)return;
      if(result.some(x=>x.status!=="fulfilled"||x.value?.status==="partial"))failure++;
      if(result.some(x=>x.status==="fulfilled"))searched.set(w,Date.now());
      if(id===workCount)build();
    }
    if(id!==workCount)return;
    working=false;
    shelfError=failure?"일부 검색 출처에 연결하지 못했어요. 수집된 자료로 비교한 결과입니다.":"";
    build();
  }
  function selectTopic(word){
    filter=word;sub="";reset();
    if(word&&Brief.keywords().includes(word)&&!stock.includes(word))findWords([word]);
  }
  function reset(){
    focus="";page=0;render();
  }
  function navigate(){
    const h=location.hash.slice(1);
    healthOpen=h==="sources";renderHealth();
    view=["changes","cross","following","edition","summary"].includes(h)?h:"today";
    mode=view==="cross"?"popular":"rank";
    for(const o of $("order").options)o.hidden=["popular","views","likes"].includes(o.value)&&view!=="cross";
    $("order").value=mode;
    filter=sub=focus="";page=0;
    hide($("board"),view==="edition");hide($("edition"),view!=="edition");
    $("desk-title").textContent=view==="edition"?"아침 브리핑":view==="summary"?"AI 요약본":view==="cross"?"X와 공식 발표":"오늘의 이슈";
    for(const a of nodes("#desk-tabs a")){
      if(a.dataset.view===view)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
    }
    for(const a of nodes(".desk-header nav a")){
      if(a.getAttribute("href")===(view==="edition"?"/#edition":"/"))a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
    }
    if(view==="edition")annotateEdition();
    else if(model)render();
    else if(!request)refresh();
  }
  let annotated=false;
  function annotateEdition(){
    if(annotated)return;annotated=true;
    nodes("[data-edition-card]").forEach((card,i)=>{if(edition[i])Brief.annotate(card,edition[i]);});
  }
  async function refresh(force=false){
    if(request)return;
    working=true;error=shelfError="";status();
    request=Brief.feed(force);
    try{payload=await request;}
    catch{
      error=payload?"서버 응답이 지연되어 이전 결과를 보여 드려요.":"이슈 데이터를 불러오지 못했어요. 보관함과 발행된 아침판은 계속 볼 수 있어요.";
      if(!payload)payload={asOf:new Date().toISOString(),sources:[],items:[]};
    }finally{request=null;working=false;}
    build();
    if(healthOpen)return;
    if(!error)catchUp();
    const words=library.tracked().map(s=>s.keyword).filter(Boolean);
    if(filter&&Brief.keywords().includes(filter))words.unshift(filter);
    if(words.length)await findWords(words,force);
  }
  function jump(event){
    if(event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(location.href!==event.currentTarget.href)history.pushState(null,"",event.currentTarget.href);
    solar.invalidate();navigate();window.scrollTo(0,0);
  }
  for(const n of nodes('#desk-tabs a,.desk-header a[href="/"],.desk-header a[href="/#edition"]'))n.addEventListener("click",jump);
  $("order").addEventListener("change",e=>{mode=e.target.value;reset();});
  $("reload-board").addEventListener("click",()=>refresh(true));
  library.subscribe(()=>{if(payload)build();});
  window.addEventListener("hashchange",()=>{solar.invalidate();navigate();});
  window.addEventListener("popstate",navigate);
  window.addEventListener("pageshow",e=>{if(e.persisted&&view!=="edition")refresh(true);});
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden&&model&&Date.now()-model.now>=900000&&view!=="edition")refresh(true);
  });
  setInterval(()=>{
    if(!document.hidden&&view!=="edition"&&!working&&model&&Date.now()-model.now>=600000)refresh();
  },60000);
  navigate();
})();
`;

// One click starts editing. Visiting either page only reads local preferences.
export const solarButton = '<button type="button" id="solar-run" aria-controls="solar-panel" aria-expanded="false">Solar 핵심 뉴스</button>';
export const solarPanel = `<section id="solar-panel" aria-labelledby="solar-head" hidden>
<div class="solar-heading"><h2 id="solar-head" tabindex="-1">Solar 핵심 뉴스</h2><button type="button" id="solar-close">접기</button></div>
<p id="solar-status" role="status" aria-live="polite"></p>
<p id="solar-topics"></p>
<div id="solar-stories"></div>
<p class="solar-help">원문 제목과 공개 설명을 바탕으로 만든 요약입니다. 날짜와 인용 내용은 원문에서 확인하세요.</p>
</section>`;
export const solarCSS = `
#solar-run {cursor:pointer;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--accent);background:var(--accent);color:var(--paper);font:inherit;font-weight:700;font-size:15px;line-height:1.4;min-height:44px;padding:9px 15px;border-radius:9px;white-space:nowrap}
#solar-run:hover{background:var(--ink);border-color:var(--ink)}
#solar-run:focus-visible,#solar-close:focus-visible,#solar-panel summary:focus-visible{outline:3px solid var(--accent);outline-offset:4px}
#solar-run:disabled{opacity:.75;cursor:progress}
#solar-panel[hidden]{display:none}
#solar-panel{border-top:2px solid var(--accent);border-bottom:1px solid var(--line);padding:21px 0 17px;margin:22px 0;scroll-margin-top:20px}
#solar-panel p{margin:0}
.solar-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:9px}
.solar-heading h2{margin:0;outline:0;font-size:clamp(22px,4vw,29px);letter-spacing:-.035em}
#solar-close{background:none;border:none;font:inherit;font-size:14px;font-weight:650;color:var(--muted);padding:8px 3px;cursor:pointer}
#solar-status{font-size:15px;font-weight:650;color:var(--accent)}
#solar-topics,#solar-panel .solar-help,#solar-panel details,#solar-panel .solar-source,#solar-panel .solar-origin{color:var(--muted);font-size:14px;font-weight:470;line-height:1.6}
#solar-topics{white-space:pre-line;margin-top:5px!important}
#solar-stories{margin-top:14px}
#solar-stories article{display:block;margin:0;padding:21px 0 19px;border-bottom:0;border-top:1px solid var(--line)}
#solar-panel .solar-source{color:var(--accent);font-weight:650}
#solar-panel h3{margin:8px 0 2px;line-height:1.4;font-size:clamp(19px,3.2vw,23px);letter-spacing:-.023em}
#solar-panel h3 a{font:inherit;letter-spacing:inherit}
#solar-panel .solar-desc{font-size:16px;line-height:1.7;margin:10px 0 4px}
#solar-panel summary{padding:6px 0;cursor:pointer;width:fit-content}
#solar-panel .proof{border-left:2px solid var(--line);padding-left:12px;margin:0 0 12px}
#solar-panel .solar-original{color:var(--accent);font-size:14px;font-weight:700;margin-right:auto;padding:9px 0}
#solar-panel .savebar{gap:7px}
#solar-panel .solar-help{font-size:13px}
.actions:has(#solar-run){grid-template-columns:1.2fr .85fr 1.15fr}
.actions #solar-run{min-height:48px;font-size:16px;padding:9px 5px}
@media(max-width:660px){nav.personal:has(#solar-run){display:grid;grid-template-columns:1fr 1fr;gap:8px}nav.personal:has(#solar-run) a,nav.personal #solar-run{font-size:15px;white-space:nowrap;padding:9px 3px}.actions:has(#solar-run){grid-template-columns:1.25fr 1fr}.actions #solar-run{grid-column:span 2}}
@media(max-width:370px){nav.personal:has(#solar-run) a,nav.personal #solar-run,.actions #solar-run{font-size:14px}.actions:has(#solar-run) button{font-size:14px}#solar-panel .savebar{gap:5px}}
`;

export const solarClient = String.raw`
function mountSolar(read,onResult) {
  const by=id=>document.getElementById(id),button=by('solar-run'),box=by('solar-panel');
  if(!button||!box)return {invalidate(){}};
  const status=by('solar-status'),note=by('solar-topics'),list=by('solar-stories');
  const make=(tag,text,css)=>{
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    if(css)node.className=css;
    return node;
  };
  const stamp=value=>{
    const date=new Date(value);
    return Number.isFinite(+date)?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date):'';
  };
  let active=null,previous=null;
  function invalidate(){
    active?.abort();active=null;box.hidden=true;button.disabled=false;
    button.setAttribute('aria-expanded','false');list.replaceChildren();
    note.textContent=status.textContent='';
  }
  by('solar-close').addEventListener('click',()=>{invalidate();button.focus();});
  function story(item) {
    const a=make('article'),title=make('h3'),link=make('a',item.translation||item.title);
    let url;
    try{url=new URL(item.url);}catch{return a;}
    if(url.protocol!=='https:'||url.password||url.username)return a;
    link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
    title.append(link);
    a.append(make('p',(item.rank?'핵심 '+item.rank+'  ·  ':'')+item.source+'  ·  '+stamp(item.publishedAt)+(item.earlier?' · 7일 내 자료':'')+(item.topics?.length?' · '+item.topics.slice(0,3).join(', '):''),'solar-source'),title);
    if(item.translation)a.append(make('p',item.title,'solar-origin'));
    if(item.summary)a.append(make('p',item.summary,'solar-desc'));
    if(item.evidence){
      const proof=make('details');
      proof.append(make('summary','요약 근거 보기'),make('p',item.basis+' 중 “'+item.evidence+'”','proof'));
      a.append(proof);
    }
    if(typeof Brief!=="undefined")Brief.annotate(a,{...item,kind:"official"});
    const bar=make('div','','savebar'),original=make('a','원문 보기 ↗','solar-original');
    original.href=link.href;original.target='_blank';original.rel='noopener noreferrer';
    bar.append(original);
    if(library)library.controls({...item,keyword:item.topics?.[0]||""},bar);
    a.append(bar);
    return a;
  }
  function show(result,words) {
    const good=result.state==='ready';
    const messages={
      empty:'관심 키워드에 맞는 공식 자료가 없어요. 뉴스 탭에서 범위를 넓혀 보세요.',
      unavailable:'일부 출처에 연결되지 않아 편집할 자료를 찾지 못했어요. 잠시 후 다시 눌러 주세요.',
      failed:'Solar에 연결할 수 없어 확인한 원문만 보여드려요.',
      unverified:'요약의 근거를 확인하기 어려워 원문만 보여드려요.',
      busy:'같은 뉴스 묶음을 편집하고 있어요. 잠시 뒤 버튼을 다시 눌러 주세요.'
    };
    status.textContent=good?result.checked+'건 검토 · 핵심 '+result.items.length+'건 · '+stamp(result.generatedAt)+' 편집'+(result.cached?' · 이전 결과':''):messages[result.state]||'결과를 확인할 수 없어요.';
    if(good){
      const reuse=result.cached?'추가 AI 호출 없음':result.reused?'이전 요약 '+result.reused+'건 재사용 · 새 후보 '+result.sent+'건 전송':'';
      if(reuse)status.textContent+=' · '+reuse;
      if(result.incomplete)status.textContent+=' · 새 자료를 편집하지 못해 확인된 이전 요약만 표시해요.';
      if(!result.daily){
        try{sessionStorage.setItem("morning.reader.summary.v1",JSON.stringify({words,result}));}catch{}
        onResult?.(result);
      }
    }
    const line=result.daily?stamp(result.asOf)+' 이전 24시간':result.expanded?'최근 24시간 우선, 자료가 없는 주제만 7일까지 조회':'최근 24시간';
    const notes=[words,line+' · 한국 시간'];
    if(result.missing?.length)notes.push('후보를 찾지 못한 주제  '+result.missing.join(', '));
    if(result.combined)notes.push('여러 주제를 볼 때는 GDACS 녹색 지진 속보 중 규모가 가장 큰 한 건을 후보로 남겨요.');
    if(result.unreachable)notes.push('연결하지 못한 출처 '+result.unreachable+'곳');
    note.textContent=notes.join('\n');
    list.replaceChildren(...(result.items||[]).map(story));
    if(good&&!result.daily&&onResult){
      const go=make("a","AI 요약본 전체 보기 · 복사 및 TXT 저장 →","solar-original");
      go.href="/#summary";
      go.addEventListener("click",()=>{invalidate();window.scrollTo(0,0);});
      note.append(make("br"),go);
    }
    const help=box.querySelector?.('.solar-help');
    if(help)help.hidden=!good;
  }
  async function run() {
    if(active)return;
    const data=read(),key=JSON.stringify(data);
    const keywords=data.keywords.split(/[,，、\n]/).map(k=>k.trim()).filter(Boolean).join(' · ');
    invalidate();
    box.hidden=false;button.setAttribute('aria-expanded','true');
    const help=box.querySelector?.('.solar-help');
    if(help)help.hidden=true;
    by('solar-head').focus({preventScroll:true});box.scrollIntoView({block:'start'});
    if(!keywords){status.textContent='키워드를 먼저 입력해 주세요.';return;}
    if(previous?.key===key && Date.now()-previous.at<300000){
      show({...previous.result,cached:true},keywords);return;
    }
    const controller=new AbortController();active=controller;button.disabled=true;
    status.textContent='공식 자료를 찾고 Solar가 핵심 뉴스를 고르고 있어요…';
    note.textContent=keywords+'\n원문 확인과 한국어 요약에 수십 초가 걸릴 수 있어요.';
    const timer=setTimeout(()=>controller.abort(),76000);
    try{
      const response=await fetch('/api/now/solar',{method:'POST',headers:{'content-type':'application/json'},credentials:'omit',
        body:key,signal:controller.signal,cache:'no-store'});
      const result=await response.json();
      if(active!==controller)return;
      if(!response.ok||!result?.ok)throw new Error(result?.error||'현재 조회할 수 없어요. 다시 눌러 주세요.');
      if(result.state==='ready'&&!result.incomplete)previous={key,at:Date.now(),result};
      show(result,keywords);
    }catch(err){
      if(active!==controller)return;
      status.textContent=err instanceof TypeError || err instanceof SyntaxError || controller.signal.aborted
        ?'응답을 받지 못했어요. 잠시 뒤에 다시 눌러 주세요.':err.message;
      note.textContent=keywords;
    }finally{
      clearTimeout(timer);
      if(active===controller){button.disabled=false;active=null;}
    }
  }
  button.addEventListener('click',run);
  return {invalidate};
}
`;

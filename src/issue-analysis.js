// Nonce-protected browser module. Render data only through text nodes.
export const issueLogic = String.raw`
const Insights=(()=>{
  const day=86400000;
  const epoch=s=>Date.parse(s);
  const kday=ms=>Number.isFinite(+ms)?Math.floor((+ms+32400000)/day):NaN;
  const norm=s=>String(s||"").normalize("NFKC").toLowerCase().replace(/\p{Cf}/gu,"").trim();
  const compact=s=>norm(s).replace(/[^\p{L}\p{N}.:%]/gu,"");
  function link(s) {
    try{
      if(typeof s!=="string"||s.length>4096)return "";
      const u=new URL(s);
      if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")||
        /^(?:\d+\.){3}\d+$|(?:^|\.)localhost$|\.local$/i.test(u.hostname))return "";
      u.hash="";return u.href;
    }catch{return "";}
  }
  const topicRules=[
    ["지진",/지진|여진|진앙|지진해일|규모\s*\d\.\d|\b(?:earthquake|seismic)\b|^m\s+\d+\.\d/i],
    ["우주",/우주|누리호|발사체|화성|위성|스타[십쉽]|로켓|궤도|천문|\b(?:satellite|moon|space|starship|nasa|artemis|spacex|rover)\b/i],
    ["증시",/증시|증권|코스피|나스닥|상장|하락|주가|금리|지수|반등|\b(?:stock|markets?|nasdaq|kospi)\b/i],
    ["AI",/인공지능|언어모델|생성형|\bai\b|gpt|openai|anthropic|claude|gemini/i],
    ["보건",/질병|바이오|신약|의약|백신|감염|건강|한랭질환|환자|\b(?:vaccine|clinical)\b/i],
    ["사회",/호우|재난|우박|강풍|피해|한파|복구/],
    ["최신 기술",/통신|과학|기술|반도체|드론|로봇|배터리|공학|컴퓨팅/]
  ];
  function topic(item) {
    const text=item.title+" "+(item.translation||"");
    if(item.topic && item.kind==="x")return item.topic;
    return topicRules.find(r=>r[1].test(text))?.[0]||item.topic||item.keyword||"기타";
  }
  // Match concrete entities in Korean and English without sending a post or
  // a visitor's saved list outside this browser. Broad topics alone never match.
  const aliases=[
    ["스타십",/스타[쉽십]|\bstarship\b/i],["스페이스X",/스페이스\s*(?:x|엑스)|\bspacex\b/i],
    ["아르테미스",/아르테미스|\bartemis\b/i],["누리호",/누리호|kslv[- ]?ii\b/i],
    ["팰컨9",/팰컨\s*9|팔콘\s*9|falcon\s*9/i],["큐리오시티",/큐리오시티|curiosity(?: rover)?/i],
    ["문폴",/문폴|moonfall/i],["제임스웹",/제임스\s*웹|james webb|jwst/i],
    ["오픈AI",/오픈\s*(?:ai|에이아이)|openai/i],["챗GPT",/챗\s*gpt|chatgpt/i],
    ["클로드",/클로드|claude/i],["제미나이",/제미나이|gemini/i],
    ["엔비디아",/엔비디아|nvidia/i],["삼성전자",/삼성전자|samsung electronics/i],["하이닉스",/하이닉스|hynix/i],
    ["코스피",/코스피|kospi/i],["나스닥",/나스닥|nasdaq/i],["연준",/미 연준|연방준비|federal reserve/i]
  ];
  const events=[
    ["발사",/발사|이륙|\b(?:launch(?:es|ed)?|liftoff)\b/i],
    ["지진",/지진|강진|여진|\bearthquake\b|^m\s+\d+\.\d/i],
    ["착륙",/착륙|\blanding\b/i],["궤도",/궤도|orbit/i],["임상",/임상|clinical trial/i],
    ["금리",/금리|interest rate/i],["출시",/출시|정식 공개|\brelease[sd]?\b/i],
    ["계약",/계약|수주|\bcontract/i],["운용",/탐사차|로버|\brover\b/i],
    ["투자",/투자|펀딩|funding/i],["실적",/실적|매출|earnings/i],
    ["호우",/호우|폭우/],["우박",/우박/],["정전",/정전|blackout/i],["리콜",/리콜|recall/i],
    ["규정",/규정|시행령|법안|regulation/i],["접종",/접종|vaccinati/i]
  ];
  const actions=[
    ["연기",/연기|지연|\b(?:delayed|postponed|scrubbed)\b/i],["취소",/취소|cancel(?:led|ed)/i],
    ["확정",/확정|확인했다|\bconfirmed\b/i],["예정",/예정|계획|scheduled|planned/i],
    ["발표",/발표|공개|announc/i],["성공",/성공|성공적|\bsuccess/i],
    ["복구",/복구|복원/],["선포",/선포|지정/],["투입",/투입|지원금/],["개최",/개최|회의/],
    ["중단",/중단|정지|suspend/i],["재개",/재개|resume/i],["승인",/승인|허가|approved/i],
    ["인하",/인하|인하하다/],["인상",/인상/],["동결",/동결/],["경보",/발령|주의보|경보|경고/]
  ];
  const stop=new Set(("대한 한국 대한민국 미국 정부 발표 결과 확인 오늘 어제 내일 아침 뉴스 단독 사진 영상 보도 속보 최신 사실 없는 대한 관련 공식 예정 자료 진행 공개 최초 연구 국내 기술 산업 지원 지역 주요 올해 따라 따른 현장 있다 없다 있는 하는 했다 합니다 설명 전문가 개최 방법 전망 대책 운영 시작 이번 사업 정보 제공 활용 발표했다 성과 추진 계획 대응 개발 기준 국제 규모 피해 발생 발사 주식 증시 지진 우주 우주선 과학 인공지능 로켓 발사체 시장 성공 출시 조사 세계 장관 대상 대표 기자 기관 관심 사람 소식 하루 이상 최근 현재 지난 가장 올해 사업 상황 내용 연기 일정 시간 자료 변경 한국시간 반도체 피지컬 생성형 배터리 증권 코스피 코스닥 로봇 매출 실적 증가 감소 발사장 우주선 뉴스룸 테크 주가 반등 주식 증권시장 상승 하락 데이터 플랫폼 반도체산업 연구팀 일반 이날 진행 우리 연구진 위한 함께 오늘부터 전날 행사 breaking news new with from have nasa after into stock public more that this their been your first space moon mars rocket launch released release update today according market after years official mission how may and the for mit rover orbit launch lifting regulate moonfall earthquake japan earth spacex starship japan korea ai post technology about announced through discovery").split(" "));
  const infoCache=new WeakMap();
  function info(item){
    if(infoCache.has(item))return infoCache.get(item);
    const raw=norm(item.title);
    const text=raw+" "+norm(item.translation);
    const matches=list=>list.filter(t=>t[1].test(text)).map(t=>t[0]);
    const names=matches(aliases),event=matches(events),act=matches(actions);
    const tokens=new Set();
    for(let w of text.match(/[가-힣]{2,30}|[a-z][a-z0-9-]{2,28}/g)||[]){
      if(/[가-힣]/.test(w)&&w.length>2){
        w=w.replace(/(?:으로부터|에서도|에서는|으로|에서|부터|까지|보다|에게|이나|처럼|으로는|에는|와의|은|는|이|가|을|를|에|의|와|과|로|도|만|서)$/,"");
        if(w.length>=3)w=w.replace(/(?:시|군|구)$/,"");
      }
      if(w.length>=2&&!stop.has(w))tokens.add(w);
    }
    const version=text.match(/(?:아르테미스|artemis|스타[십쉽]|starship|gpt|누리호|제미나이|gemini|claude|클로드)[\s-]*(?:flight\s*)?(\d+(?:\.\d+)?|[ivx]+\b)/i)?.[1];
    const result={text,raw,tokens,names,event,act,version:({i:"1",ii:"2",iii:"3",iv:"4",v:"5"})[version]||version};
    infoCache.set(item,result);return result;
  }
  const inter=(a,b)=>[...a].filter(w=>b.has?b.has(w):b.includes(w));
  const vague=new Set(["스페이스X","오픈AI","연준","코스피","나스닥","삼성전자","하이닉스","엔비디아"]);
  function related(a,b){
    if(!a?.title||!b?.title)return null;
    if(a.url && a.url===b.url && (a.kind==="x")!==(b.kind==="x"))return null;
    if(a.url && a.url===b.url)return {strength:100,anchors:["같은 원문"]};
    const at=epoch(a.publishedAt),bt=epoch(b.publishedAt);
    const left=info(a),right=info(b);
    if(left.version && right.version && left.version!==right.version)return null;
    const names=inter(left.names,right.names);
    if(left.names.length&&right.names.length&&!names.length)return null;
    const ev=inter(left.event,right.event);
    if(left.event.length&&right.event.length&&!ev.length)return null;
    const words=inter(left.tokens,right.tokens).filter(w=>!names.some(n=>norm(n)===w)&&!ev.includes(w));
    const same=compact(a.title)===compact(b.title);
    if(same&&compact(a.title).length>=9)return {strength:97,anchors:["같은 제목"]};
    const age=Math.abs(at-bt);
    if(age>7*day&&!(left.version&&left.version===right.version&&names.length&&ev.length))return null;
    if(ev.includes("지진")&&age>36*3600000)return null;
    if(ev.includes("지진")&&left.raw.startsWith("m ")&&right.raw.startsWith("m "))return null;
    const specific=names.some(n=>!vague.has(n));
    const unique=words.some(w=>w.length>=3&&!/기술|개발|출시|공식|확인|사상|발생|시장|정책|예정|소식|정부|규모|진행|기준/.test(w));
    const anchorWords=words.filter(w=>!/(?:안전|강진|지진|규모|피해|충남|충북|경북|경남|전남|전북|강원|경기|우리|한국|일본|대만|중국|환자|생각|속보|오후|오전|인명|기업|시작|화성|시험|날씨|시험비행|일정|연기|공유|사람|긴급|새벽|발생|사업|수준|대표|정책|준비|상승|하락|오픈|했다|추가|가격|목표|전망)/.test(w));
    // Earthquakes need a local placename, storms need a date or site.
    if(ev.includes("지진")&&!anchorWords.length)return null;
    const eventDate=s=>s.match(/(?:^|[^\d.])(\d{1,2})\s*(?:월|[./])\s*(\d{1,2})(?:일|[.~–-])/);
    const da=eventDate(left.text),db=eventDate(right.text);
    const sameDate=!!(da&&db&&+da[1]===+db[1]&&+da[2]===+db[2]);
    const datedStorm=ev.includes("호우")&&ev.includes("우박")&&sameDate;
    if(ev.includes("지진")&&da&&db&&!sameDate)return null;
    if(ev.includes("발사")&&left.names.length&&right.names.length&&
      !specific&&left.names.some(n=>!vague.has(n))&&right.names.some(n=>!vague.has(n)))return null;
    const specialized=specific&&(ev.length||names.length>1||left.version&&right.version||anchorWords.length);
    const overlap=anchorWords.length>=2&&(unique||anchorWords.length>=3||ev.length);
    const precise=anchorWords.length>=1&&ev.length&&(ev.includes("지진")||unique||names.length);
    if(!datedStorm&&!specialized&&!overlap&&!precise&&!(names.length&&unique&&anchorWords.length))return null;
    const anchors=[...new Set([...names,...anchorWords,...ev,...(sameDate?[da[1]+"월 "+da[2]+"일"]:[])])].slice(0,4);
    return {strength:Math.min(94,20+names.length*18+ev.length*13+anchorWords.length*9+(sameDate?18:0)+(specific?10:0)),anchors};
  }
  function extract(text){
    const s=norm(text),out={};
    const unique=(label,re,format)=>{const all=[...s.matchAll(re)].map(format).filter(Boolean);if(new Set(all).size===1)out[label]=all[0];};
    unique("시각",/(?:^|[^\d])([01]?\d|2[0-3])(?:\s*시(?:\s*([0-5]?\d)분)?|:([0-5]\d))(?![간\d])/g,m=>{
      const h=+m[1],zone=s.slice(Math.max(0,m.index-3),m.index+1);
      return String(zone.includes("오후")&&h<12?h+12:zone.includes("오전")&&h===12?0:h).padStart(2,"0")+":"+String(m[2]||m[3]||"00").padStart(2,"0");
    });
    unique("날짜",/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g,m=>+m[1]<=12&&+m[2]<=31?+m[1]+"월 "+ +m[2]+"일":"");
    unique("규모",/(?:규모\s*|magnitude\s*:?\s*|^m\s+)(\d(?:\.\d+)?)(?![\d.])/g,m=>String(+m[1]));
    unique("금액",/(\d[\d,]*(?:\.\d+)?)\s*(조|억|만)\s*(원|달러)/g,m=>m[1].replaceAll(",","")+m[2]+m[3]);
    unique("비율",/(\d+(?:\.\d+)?)\s*%/g,m=>m[1]+"%");
    return out;
  }
  function facts(a,b){
    const left=extract(a.title),right=extract(b.title);
    const zone=s=>norm(s).match(/(?:\b(?:utc|gmt|kst|edt|est|pdt|pst|jst|cet)\b|한국\s*시간|현지\s*시간)/i)?.[0].replace(/\s/g,"").replace("한국시간","kst")||"";
    return Object.keys(left).filter(k=>right[k]&&(k!=="시각"||zone(a.title)===zone(b.title))).map(k=>({key:k,from:left[k],to:right[k],same:left[k]===right[k]}));
  }
  const when=r=>epoch(r.versions?.at(-1)?.until||r.publishedAt);
  const newest=(a,b)=>when(b)-when(a)||a.url.localeCompare(b.url);
  function comparison(row,official,health){
    const matches=[];
    for(const item of official){
      if(item.kind!=="official"||item.url===row.url)continue;
      const match=related(row,item);
      if(match)matches.push({item,...match,facts:facts(row,item)});
    }
    // A newer bulletin can supersede an older one that the post quotes verbatim.
    matches.sort((a,b)=>Number(!!b.facts.length)-Number(!!a.facts.length)||newest(a.item,b.item)||b.strength-a.strength);
    const partial=health.some(s=>!s.x&&s.status!=="ok");
    const checked=health.filter(s=>!s.x&&s.status==="ok").length;
    if(!matches.length){
      const offline=checked===0;
      return {state:offline?"offline":partial?"partial":"unmatched",checked,partial,
        label:offline?"대조 불가":partial?"미확인 · 일부 지연":"공식 자료 미확인",
        note:offline?"공식 출처를 불러오지 못했어요. 연결 상태를 확인해 주세요.":(partial?"일부 출처를 조회하지 못했어요. ":"")+"살펴본 발표 제목에서 같은 사건을 찾지 못했어요. 글의 진위는 판단할 수 없어요.",matches:[]};
    }
    const best=matches[0],diff=matches.slice(0,3).some(m=>m.facts.some(f=>!f.same));
    const state=diff?"different":best.facts.length?"overlap":"related";
    return {state,checked,partial,label:diff?"표기 차이":best.facts.length?"일부 표기 일치":"관련 발표 발견",
      note:diff?"일부 발표와 숫자나 시각이 달라요. 발표 순서와 기준을 확인하세요.":best.facts.length?
        "두 제목의 표시된 값이 같아요. 글 전체의 사실 여부는 원문에서 확인하세요.":
        "관련된 발표를 찾았어요. 글의 다른 주장까지 확인된 것은 아니에요.",matches:matches.slice(0,3)};
  }
  function changed(row,older,now){
    const today=kday(now);
    const edits=(row.versions||[]).filter(v=>kday(epoch(v.until))===today);
    if(edits.length && compact(edits[0].title)!==compact(row.title)){
      const prev={...row,title:edits[0].title,translation:"",summary:"",versions:[],publishedAt:edits[0].until};
      const baseline=kday(epoch(row.publishedAt))<today && !row.firstSeenToday;
      return {before:prev,revision:true,baseline,anchors:["같은 원문"],facts:facts(prev,row),label:baseline?"제목 변경":"오늘 수정"};
    }
    if(kday(when(row))!==today||row.kind==="x")return null;
    const found=[];
    for(const prev of older){
      if(prev.kind==="x"||row.url===prev.url||compact(row.title)===compact(prev.title))continue;
      if(row.kind==="official"&&prev.kind!=="official")continue;
      const match=related(row,prev);
      if(!match)continue;
      const fields=facts(prev,row),different=fields.some(x=>!x.same);
      const next=info(row).act.filter(w=>!info(prev).act.includes(w));
      if(!different&&!next.length && match.strength<55)continue;
      found.push({before:prev,...match,facts:fields,baseline:true,
        label:different?"수치·시각 변동":"후속 발표",newStage:next.slice(0,2)});
    }
    return found.sort((a,b)=>b.strength-a.strength||newest(a.before,b.before))[0]||null;
  }
  function later(saved,items,now){
    const since=epoch(saved.savedAt);
    if(!Number.isFinite(since))return [];
    const hits=[],used=new Set();
    for(const row of items){
      const at=when(row);
      if(!(at>since&&at<=+now)||compact(row.title)===compact(saved.title))continue;
      const revision=row.url===saved.url;
      if(revision&&(!row.versions?.some(v=>epoch(v.until)>since)||row.kind==="x"))continue;
      const match=related(saved,row);
      if(!match||used.has(compact(row.title)))continue;
      used.add(compact(row.title));
      hits.push({item:row,revision,...match,facts:facts(saved,row)});
    }
    return hits.sort((a,b)=>newest(a.item,b.item));
  }
  function priority(item,opt={}){
    const today=kday(opt.now||Date.now())===kday(when(item)),reasons=[];
    let points=0;
    const add=(p,t)=>{points+=p;reasons.push(t);};
    if(opt.follow)add(52,"저장한 이슈에 후속 소식이 나왔어요.");
    if(opt.delta){
      const d=opt.delta;
      const diff=d.facts.find(f=>!f.same);
      if(diff)add(43,"두 제목의 "+diff.key+" 표기가 달라졌어요. "+diff.from+" → "+diff.to);
      else if(d.revision)add(40,"같은 출처에서 원문의 제목을 고쳤어요.");
      else {
        const prev=info(d.before).act.filter(k=>!["발표","계획"].includes(k));
        const stage=d.newStage?.length&&prev.length?"‘"+prev[0]+"’에 이어 ‘"+d.newStage.join("·")+"’ 소식이 나왔어요.":"어제 소식과 연결되는 후속 자료가 나왔어요.";
        const amount=extract(item.title).금액;
        if(prev.includes("선포")&&d.newStage?.includes("복구")&&amount&&item.title.includes("투입")){
          add(37,"어제 선포에 이어 오늘은 복구에 투입할 금액("+amount+")을 발표했어요.");
        }else add(37,stage);
      }
    }
    if(opt.check?.matches.length)add(opt.check.state==="different"?40:26,opt.check.state==="different"?"X 글과 발표에 다른 값이 있어 직접 비교가 필요해요.":opt.check.matches[0].item.source+" 발표와 나란히 확인할 수 있어요.");
    if(opt.check?.matches.length&&opt.check.matches[0].item.health!=="ok")points-=5;
    if(item.rank)points+=Math.max(14,30-item.rank*3);
    const raw=item.title+" "+(item.translation||"");
    if(item.kind==="x"){
      // Words from a post such as "confirmed" don't establish a decision.
      // Engagement has its own ordering and never verifies a claim.
      if(!opt.check?.matches?.length){
        const subject=item.topic||item.keyword;
        const topic=subject?"‘"+subject+"’ 관련 X 글이에요.":"관심 주제와 관련된 X 글이에요.";
        const state=opt.check?.state;
        const note=state==="offline"?"공식 출처 연결이 지연되고 있어요.":
          state==="partial"?"확인한 기관 발표에서는 같은 사건을 찾지 못했어요.":
          state==="unmatched"?"수집한 기관 발표에서 같은 사건을 찾지 못했어요.":"";
        reasons.push([topic,note].filter(Boolean).join(" "));
      }
      const values=Object.entries(extract(raw));
      if(values.length)add(6,"게시물에 적힌 "+values[0][0]+" 표기는 "+values[0][1]+"입니다.");
    }else{
      const action=info(item).act.filter(k=>!["공개","발표","예정","개최","지정"].includes(k));
      if(action.length&&!opt.delta)add(11,"‘"+action.slice(0,2).join("·")+"’ 소식으로 진행 상황을 파악할 수 있어요.");
      else if(/경보|주의보|주의|예방수칙|당부|특별재난|재난문자|안전수칙/.test(raw))add(12,"생활과 관련된 주의 사항이나 대응 정보가 담겼어요.");
      else if(!item.selection&&/첫 |최초|최장|기록|longest[- ]|first (?:time|ever|flight)/i.test(raw))add(8,"제목에서 새로운 기록이나 첫 사례를 다뤄요.");
      const values=Object.entries(extract(raw));
      if(values.length)add(6,values[0][0]+" 정보가 구체적이에요. "+values[0][1]);
    }
    if(item.kind==="official")add(12,item.source+"에서 직접 공개한 자료예요.");
    if(today)add(7,item.kind==="x"?"오늘 색인에 올라온 글이에요.":"오늘 발표된 소식이에요.");
    if(item.kind==="x"&&(raw.match(/[▶▷]/g)||[]).length>=2)points-=22;
    if(opt.starred)add(5,"관심 키워드에 해당해요.");
    if(!reasons.length)reasons.push("관심 주제와 관련된 원문이에요.");
    if(item.health&&item.health!=="ok")points-=3;
    return {score:points,level:points>=34?"높음":points>=15?"보통":"낮음",reasons};
  }
  function days(start){
    const t=kday(start);
    return {today:t,yesterday:t-1};
  }
  function validItem(i,now){
    return !!i&&typeof i.title==="string"&&i.title.trim().length>=3&&i.title.length<=400&&link(i.url)&&
      Number.isFinite(when(i))&&when(i)<=+now&&+now-when(i)<7*day;
  }
  function build(data,saved=[],keywords=[]){
    const now=epoch(data.asOf)||Date.now(),{today,yesterday}=days(now),health=data.sources||[];
    const seen=new Set(),items=[];
    for(const r of data.items||[]){
      if(!validItem(r,now))continue;
      const titleKey=compact(r.title);
      const k=titleKey?(r.kind==="x"?"x|":"news|")+titleKey:"";
      if(!k||seen.has(r.url)||seen.has(k))continue;
      seen.add(k);seen.add(r.url);
      const row={...r,topic:topic(r)};
      items.push(row);
    }
    const official=items.filter(x=>x.kind==="official");
    const older=items.filter(x=>kday(when(x))===yesterday);
    const updates=new Set(),tracking=[];
    for(const s of saved){
      const hits=later(s,items,now);
      for(const hit of hits)updates.add(hit.item.url);
      tracking.push({saved:s,hits});
    }
    const rows=[];
    for(const item of items){
      const d=kday(when(item));
      if(d<yesterday&&!updates.has(item.url))continue;
      const delta=changed(item,older,now);
      const check=item.kind==="x"?comparison(item,official,health):null;
      const follow=updates.has(item.url);
      const starred=keywords.includes(item.topic)||keywords.includes(item.keyword)||keywords.some(k=>compact(k).length>=2&&compact(item.title).includes(compact(k)));
      const rank=priority(item,{now,delta,check,follow,starred});
      rows.push({item,delta,check,follow,starred,rank,today:d===today});
    }
    const sort=(a,b)=>b.rank.score-a.rank.score||newest(a.item,b.item);
    rows.sort(sort);
    const board=rows.filter(r=>r.today||r.follow);
    const changes=rows.filter(r=>r.delta);
    const cross=rows.filter(r=>r.check).sort((a,b)=>Number(!!b.check.matches.length)-Number(!!a.check.matches.length)||sort(a,b));
    return {now,rows,board,changes,cross,tracking,health,official,older};
  }
  return {related,extract,facts,topic,build,priority,comparison,changed,later,link,when,compact,kday,day};
})();
`;

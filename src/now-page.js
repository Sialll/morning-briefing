import { topNav, navCSS, svg } from "./desk-shell.js";
import { lookupCSS } from "./lookup-css.js";
import { issueLogic } from "./issue-analysis.js";
import { issueClient } from "./issue-client.js";
import { localXMarkup,localXClient } from "./x-local.js";
import { solarButton, solarPanel, solarCSS, solarClient } from "./solar-panel.js";
import { shelfClient, shelfCSS, shelfLink, shelfNote } from "./shelf.js";
import { alertsClient, alertsMarkup } from "./x-alerts.js";
import { naverOption, naverStatus, naverCSS, naverClient } from "./naver-panel.js";
import { lookupCacheScript } from "./lookup-cache.js";

// Browser-only reader and authenticated administrator editor. Keep user data in escaped text nodes, out of scripts and query strings.
const escape = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[ch]).replaceAll("__CSP_NONCE__", "&#95;_CSP_NONCE__");

export function nowPage({ keywords, daily = null, enabled = false, classroom = false, naver = false }) {
  const hub=classroom&&naver;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>키워드 수정 · 즉시 조회 | 아침 브리핑</title>
<style nonce="__CSP_NONCE__">
:root {color-scheme:light;--paper:#faf9f5;--surface:#fff;--ink:#172c3c;--muted:#556470;--line:#d9dedc;--accent:#ab441d;--tint:#f8e9da}
* {box-sizing:border-box}
[hidden] {display:none!important}
body {margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main {width:min(830px,100%);padding:0 clamp(18px,5vw,44px) 50px;margin:auto}
h1,h2,h3,p {margin:0}
a {color:inherit;text-decoration:none}
a:hover {text-decoration:underline;text-underline-offset:4px}
button,textarea {font:inherit;color:inherit}
button,summary {cursor:pointer}
button {border:0;background:none;padding:0;font-weight:650}
button[disabled] {opacity:.6;cursor:wait}
:focus-visible {outline:3px solid var(--accent);outline-offset:3px}
header,.brand,.row,.actions,#chips,.meta {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
header,.row {justify-content:space-between}
header {padding:18px 0 13px;border-bottom:2px solid var(--ink);font-size:14px;color:var(--muted)}
header a {padding:6px 0}
.brand {font-weight:750;color:var(--ink);letter-spacing:.15em;font-size:12px}
svg {width:33px;height:27px;color:var(--accent)}
h1 {font-size:clamp(34px,5.5vw,46px);line-height:1.2;letter-spacing:-.055em;margin:25px 0 22px}
label {font-size:18px;font-weight:700}
#count,.hint,.meta,.state,#progress {color:var(--muted);font-size:14px}
textarea {display:block;width:100%;padding:12px 14px;background:var(--surface);border:1px solid var(--muted);border-radius:8px;margin:7px 0;resize:vertical}
textarea:focus {outline:2px solid var(--accent);outline-offset:1px}
#chips {margin-top:10px;gap:6px}
#chips:empty {margin:0}
.chip {color:var(--accent);background:var(--tint);font-size:14px;max-width:100%;padding:7px 12px;border-radius:24px;overflow-wrap:anywhere;text-align:left}
.chip:hover {box-shadow:inset 0 0 0 1px var(--accent)}
.chip span {font-size:17px;margin-left:7px;line-height:1}
.actions {margin:18px 0 9px;display:grid;grid-template-columns:1.3fr 1fr}
.actions button {border-radius:8px;min-height:48px;padding:9px 5px;border:1px solid var(--ink)}
#save {background:var(--ink);color:var(--paper)}
#lookup:hover {background:var(--tint)}
#save:hover {background:var(--accent);border-color:var(--accent)}
details {color:var(--muted);font-size:14px}
summary {padding:8px 0}
#privacy summary {width:fit-content;font-weight:600}
#privacy p {max-width:65ch;margin:2px 0 10px}
#error,#confirmation {margin-top:9px;font-size:15px;font-weight:650;color:var(--accent)}
#error:empty,#confirmation:empty {margin:0}
#confirmation,.topic {scroll-margin-top:18px}
#results {border-top:2px solid var(--ink);margin-top:18px}
#results>.row {padding:17px 0 13px;border-bottom:1px solid var(--ink)}
h2 {font-size:21px;letter-spacing:-.04em}
.topic {padding:24px 0 16px;border-bottom:1px solid var(--ink)}
h3 {color:var(--accent);font-size:23px;letter-spacing:-.035em}
article {padding:15px 0;color:var(--ink)}
article+article,details article {border-top:1px solid var(--line)}
.meta {gap:4px 9px;margin-bottom:4px;font-size:13px}
.meta strong {font-size:14px}
article a {font-size:clamp(17px,3.3vw,21px);font-weight:650;line-height:1.45;letter-spacing:-.025em}
article a:after {content:" ↗";color:var(--accent);font-size:.8em}
.topic summary,.retry {color:var(--accent);font-size:15px;font-weight:650;padding:10px 0}
.topic>.hint {margin:8px 0}
.topic .warning {color:var(--accent)}
.topic .stamp {margin:3px 0 0;font-size:13px}
@media(max-width:500px){.brand{font-size:11px;letter-spacing:.1em}header{font-size:13px;padding:12px 0 9px}.hint,#privacy,#count{font-size:13px}h1{margin:20px 0 18px}.actions button{font-size:15px}.topic{padding:17px 0 10px}}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#14212a;--surface:#192d39;--ink:#f1f2ec;--muted:#b8c6ce;--line:#374958;--accent:#ffb287;--tint:#402f29}}
.switcher{display:flex;align-items:center;gap:6px;width:100%;padding:4px;border:1px solid var(--line);border-radius:12px;margin:0 0 18px}
.switcher button{flex:1;padding:9px;min-height:44px;border-radius:8px;color:var(--muted);font-size:15px}
.switcher button[aria-pressed=true]{background:var(--ink);color:var(--paper)}
.inbox{margin:6px 0 12px}
.inbox summary,.inbox a,.topic .x-more{color:var(--accent);font-weight:650}
.inbox p{margin:7px 0}
.inbox label{display:block;font-size:14px;margin-top:13px}
.inbox input{width:100%;min-width:0;max-width:100%;color:var(--ink);border:1px solid var(--line);font:inherit;border-radius:7px;padding:10px 8px;background:var(--surface);margin:5px 0 8px}
.alertRow{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;padding:9px 0;border-top:1px solid var(--line)}
.x-more{font-size:14px;display:inline-block;padding:9px 0}
#reading-note{margin-top:13px}
#x-options input {width:100%;min-width:0;max-width:100%}
#x-options .alertRow>div{min-width:0;flex:1 1 230px}
#x-options .smallAction{margin-top:4px}
#x-options-name{overflow-wrap:anywhere}
#x-options input[type=text]{display:block;color:var(--ink);padding:10px 8px;border:1px solid var(--line);font:inherit;background:var(--surface);border-radius:7px;margin:5px 0 8px}
#x-options label{display:block;margin-top:14px}
#x-options summary, #x-inbox summary{font-weight:670}
#x-options.inbox{margin-bottom:0}
#x-inbox.inbox{margin-top:6px}
body[data-channel=x] article a{font-size:clamp(16px,3.2vw,19px);font-weight:530;line-height:1.65}
body[data-channel=x] .meta strong{color:var(--ink)}
body[data-channel=x] .topic .retry{margin-right:15px}
.header-links{display:flex;align-items:center;gap:14px}
@media(max-width:430px){.header-links>a:first-child{display:none}.alertRow .collect{flex-shrink:0}.header-links{gap:6px}}
${shelfCSS}
${classroom?solarCSS+navCSS+lookupCSS:""}${hub?naverCSS:""}
</style>
</head>
<body data-view="${classroom ? "reader" : "admin"}" class="${classroom ? "desk-page":""}">
${classroom?topNav("search"):""}
<main>
${classroom?'<div class="lookup-top"><h1>뉴스·X 검색</h1><a href="/#cross" class="desk-action">'+svg("change")+'공식 자료 대조</a></div><div id="lookup-grid"><aside id="search-controls">':'<header><a class="brand" href="/">MORNING BRIEF</a><a href="/settings">출처 설정</a></header><h1>관리자 브리핑</h1>'}
${classroom?'<div role="group" aria-label="조회 종류" class="switcher"><button type="button" id="x-tab" aria-pressed="false">X 게시물</button><button type="button" id="news-tab" aria-pressed="true">뉴스</button></div>':''}
<form method="post" id="editor">
  <div class="row"><label for="keywords">키워드 수정</label><span id="count"></span></div>
  <textarea id="keywords" rows="2" placeholder="예) 증시, 우주, 인공지능" autocomplete="off" spellcheck="false" required aria-describedby="hint">${escape(keywords.join(", "))}</textarea>
  <p id="hint" class="hint">쉼표나 줄바꿈으로 구분해 주세요. 한 키워드에 최대 40자까지 쓸 수 있어요.</p>
  <div id="chips" role="group" aria-label="키워드 삭제"></div>
  ${hub?naverOption:""}
  <div class="actions">
    <button type="submit" id="save">저장하고 바로 조회</button>
    <button type="button" id="lookup">즉시 조회</button>
    ${classroom?solarButton:''}
  </div>
  <p class="hint">${classroom ? '관심 키워드는 이 브라우저에 저장돼요. 즉시 조회는 저장한 목록을 바꾸지 않아요.' : '저장하면 매일 오전 8시 30분에 개인 브리핑이 나와요. 즉시 조회는 저장 없이 최근 24시간의 소식을 찾아요.'}</p>
  ${classroom ? '<p class="hint">일반 뉴스와 X는 최근 24시간의 자료를 찾고, 같은 결과는 이 탭에서 5분간 보여드려요. ‘새로 찾기’로 최신 자료를 요청할 수 있어요. <a href="/#sources" class="health-link">수집 상태 보기 ↗</a></p>' : ''}
  ${classroom?'<p class="hint">Solar는 같은 키워드로 공식 자료를 따로 찾아 한국어로 정리해요. X 글과 뉴스 검색 결과는 보내지 않아요.</p>':''}
  <details id="privacy"><summary>저장과 뉴스 검색 안내</summary>
    <p>${classroom ? '첫 화면의 개인 아침판은 이 브라우저에 저장한 키워드로 오전 8시 이전 24시간의 기사를 찾아요. 매일 오전 8시 30분에 날짜가 바뀌어요.' : '저장한 키워드는 다음 공개 브리핑에도 반영돼요. 등록된 기본 출처에서 관련 글을 고를 때 사용해요.'}</p>
    ${classroom?'<p>저장한 키워드의 검색 제목과 링크를 이 브라우저에서 최대 7일간 비교해요. 뉴스나 X 글을 저장하면 보드를 열 때 해당 검색 키워드로 후속 소식을 찾아요. 보관함에서 추적을 끌 수 있어요.</p>':""}
    ${hub?'<p>‘네이버 뉴스 함께 조회’를 켜고 즉시 조회 또는 저장하고 바로 조회를 누르면 입력한 키워드가 네이버에도 전달돼요. 이 설정은 현재 탭의 첫 화면에서도 적용돼요. 네이버는 하루가 지난 기사도 포함해 정확도순으로 주제당 최대 10건을 보여 줘요. 결과는 화면에서만 볼 수 있고 보관함, 후속 추적, 아침판, Solar 요약에는 사용하지 않아요.</p>':''}
    <p>국내 언론사 RSS와 공개 X 글에서 먼저 찾아요. 자료가 부족하거나 새로 찾을 때 뉴스는 Google·Bing에, X는 Google 공개 색인에 키워드를 전달해요. 서비스가 요청을 제한하면 기다렸다가 다음 조회나 수집 때 다시 확인해요. X 글은 공개 색인에 잡힌 일부만 표시해요. 공개 링크를 Cloudflare에서 열어 확인한 게시물 번호로 FxEmbed에서 반응 수치를 받아요. 게시물과 반응은 Solar에 보내지 않아요. 검색이 지연되면 서버가 미리 수집한 공개 글이나 이 브라우저에서 같은 조건으로 확인한 글 중 조회 기간에 해당하는 결과만 시각과 함께 표시해요.</p>
  </details>
  <div id="confirmation" role="status">${enabled && !daily ? '개인 아침판이 아직 없어요. 즉시 조회로 지금 소식을 확인하세요.' : ''}</div>
  <div id="error" role="alert"></div>
</form>
${classroom?localXMarkup:""}
${classroom?alertsMarkup:''}
${classroom?'</aside><div id="lookup-output">'+solarPanel+'<section class="lookup-start"><h2>어떤 소식이 궁금하세요?</h2><p>관심 주제를 입력하고 즉시 조회를 누르세요. 직접 입력한 키워드로 뉴스와 X 글을 찾고, Solar로 기관 발표를 요약할 수 있어요.</p><a class="mini-link" href="/#changes"><div><strong>어제와 비교</strong><span>어제 발표에서 달라진 수치와 후속 발표를 살펴보세요.</span></div>'+svg("arrow")+'</a><a class="mini-link" href="/#cross"><div><strong>X·공식 대조</strong><span>공개 게시물에 관련된 기관 발표가 있는지 확인하세요.</span></div>'+svg("arrow")+'</a><a class="mini-link" href="/#following"><div><strong>후속 추적</strong><span>보관함에 저장한 이슈에 새 소식이 있는지 확인하세요.</span></div>'+svg("arrow")+'</a></section>':""}
<noscript>조회하려면 브라우저에서 자바스크립트를 켜 주세요.</noscript>
<section id="results" aria-labelledby="heading" hidden>
  <div class="row"><h2 id="heading"></h2><span id="progress" role="status"></span></div>
  <p class="hint" id="reading-note" hidden></p>
  ${classroom?'<div id="x-orderbar" hidden><label>주제별 정렬  <select id="x-order"><option value="popular">인기순</option><option value="views">조회순</option><option value="likes">좋아요순</option><option value="time">최신순</option></select></label><a href="/#cross">전체 X 인기 글과 공식 발표 대조 ↗</a></div>':''}
  ${classroom?'<div id="x-response" hidden><span id="x-measured" role="status"></span><button type="button" id="x-reactions" hidden>반응 다시 확인</button></div>':''}
  ${hub?naverStatus:""}
  <div id="groups"></div>
</section>
${classroom?"</div></div>":""}<div hidden id="daily">${escape(JSON.stringify(daily))}</div>
</main>${classroom?shelfNote:''}
<script nonce="__CSP_NONCE__">${classroom?shelfClient+'\n'+issueLogic+'\n'+issueClient+'\n'+localXClient+'\n'+alertsClient+'\n'+solarClient:'const library = null;'}
${lookupCacheScript}
${hub?naverClient:""}
${client}</script>
</body></html>`;
}

const client = String.raw`
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const editor = $('keywords');
  const classroom = document.body.dataset.view === 'reader';
  const api = classroom ? '/api/now' : '/api/admin/now';
  let channel = classroom && ['#x','#x-daily'].includes(location.hash) ? 'x' : 'news';
  const storageKey = 'morning.reader.keywords.v1';
  if (classroom) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(saved) && saved.length && saved.length <= 12 &&
          saved.every(word => typeof word === 'string' && word.trim() && word.length <= 40)) {
        editor.value = saved.join(', ');
      }
    } catch { /* A browser may allow reading without persistent storage. */ }
  }
  const clock = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const el = (tag, text, style) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (style) node.className = style;
    return node;
  };
  const stamp = value => {
    const date = new Date(value);
    return value && Number.isFinite(date.getTime()) ? clock.format(date) : '';
  };
  const parts = () => editor.value.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean);
  const naver=classroom&&typeof setupNaverView==="function"?setupNaverView(el,post):null;
  function syncEditor() {
    const values = parts();
    $('count').textContent = values.length + ' / 12개';
    $('chips').replaceChildren(...values.slice(0, 12).map((value, i) => {
      const button = el('button', value, 'chip');
      button.type = 'button';
      button.setAttribute('aria-label', value + ' 삭제');
      button.append(el('span', '×'));
      button.addEventListener('click', () => {
        editor.value = values.filter((_, pos) => pos !== i).join(', ');
        changed();
        editor.focus();
      });
      return button;
    }));
  }
  let current = null;
  let pending = null;
  const solar=classroom ? mountSolar(()=>current?.day
    ? {keywords:editor.value,daily:true,day:current.day}
    : {keywords:editor.value,daily:false}) : null;
  function invalidate() {
    solar?.invalidate();
    // An edit also invalidates work still waiting for the first response.
    pending?.abort();
    pending = null;
    current?.abort.abort();
    current = null;
    setBusy(false);
    $('results').hidden = true;
    $('groups').replaceChildren();
    $('progress').textContent = $('heading').textContent = '';
    $('confirmation').textContent = $('error').textContent = '';
  }
  function changed() {
    invalidate();
    if(classroom)localX.update();
    syncEditor();
  }
  editor.addEventListener('compositionstart', invalidate);
  editor.addEventListener('input', event => event.isComposing ? invalidate() : changed());
  editor.addEventListener('compositionend', changed);
  editor.addEventListener('invalid', invalidate);
  function setBusy(busy, saving = false) {
    // A submitted admin write cannot be undone by cancelling a browser request.
    editor.readOnly = busy && saving && !classroom;
    $('save').disabled = $('lookup').disabled = busy;
    for (const chip of $('chips').children) chip.disabled = editor.readOnly;
  }
  async function post(path, payload, signal) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = setTimeout(cancel, path === "/api/now/x" ? 28000 : 20000);
    try {
      const response = await fetch(path, {
        method:'POST', credentials:'same-origin', cache:'no-store', signal:controller.signal,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
      });
      if (!classroom && response.status === 401) throw new Error('로그인이 필요해요. 페이지를 새로 열어 로그인해 주세요.');
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) throw new Error(data?.error || '서버에서 응답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      return data;
    } catch (error) {
      if (controller.signal.aborted) throw new Error('조회 시간이 길어졌어요. 다시 시도해 주세요.');
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }
  function stories(items) {
    const urls = new Set(), titles = new Set();
    return [...items].sort((a,b) => Number(!!a.provider) - Number(!!b.provider)
      || Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).filter(item => {
      let url;
      try { url = new URL(item.url); } catch { return false; }
      if (url.protocol !== 'https:' || url.username || url.password || !item.title) return false;
      url.hash = '';
      const title = item.title.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
      if (!title || urls.has(url.href) || titles.has(title)) return false;
      urls.add(url.href);
      titles.add(title);
      return true;
    });
  }
  function article(item,keyword) {
    const card = el('article'), meta = el('div', '', 'meta');
    meta.append(el('strong', item.source || new URL(item.url).hostname));
    if(item.kind==='x'&&item.author)meta.append(el('span','@'+item.author));
    const date = new Date(item.publishedAt);
    if (Number.isFinite(date.getTime())) {
      const time = el('time', clock.format(date));
      time.dateTime = date.toISOString();
      meta.append(time);
    }
    if (item.provider && item.provider !== item.source) meta.append(el('span', item.provider));
    const link = el('a', item.title);
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if(item.viaKeyword)meta.append(el('span','연관어 ‘'+item.viaKeyword+'’'));
    card.append(meta, link);
    if(classroom && library){
      if(item.kind==='x')card.append(Brief.metricLine(item));
      Brief.annotate(card,item);
      card.append(library.controls({...item,keyword}));
    }
    return card;
  }
  function render(run, group) {
    const gathered = stories([...group.local, ...group.remote]);
    const items = run.x ? gathered.filter(item=>localX.accepts(item)) : gathered;
    if(run.x)items.sort((a,b)=>Brief.comparePosts(a,b,$('x-order')?.value||'popular'));
    const pending = group.status === 'pending';
    const incomplete = group.status === 'partial' || group.status === 'error';
    group.displayed = items.length;
    const count = items.length + '건';
    const state = pending ? '출처 찾는 중…' : incomplete
      ? (items.length ? count + ' · 일부 확인' : '확인 필요') : count;
    const row = el('div', '', 'row');
    row.append(el('h3', group.keyword), el('span', (group.liveRetry ? '최근 24시간 · ' : '') + state, 'state'));
    const box = group.box;
    const expanded=box.querySelector?.('details.show-more')?.open;
    box.replaceChildren(row);
    if (group.cached || (group.asOf && group.asOf !== run.asOf)) {
      const time = stamp(group.asOf);
      const note = [group.cached ? '이전 조회 결과' : '', time ? time + ' 기준' : ''].filter(Boolean);
      if (note.length) box.append(el('p', note.join(' · '), 'hint stamp'));
    }
    if (run.x && items.length) {
      const measured=items.filter(x=>Brief.usableMetrics(x)).length;
      box.append(el('p',measured?'현재 목록 중 '+measured+'건의 반응 수치를 확인했어요.':'반응 수치가 없어 최신순으로 표시해요.','hint stamp'));
    }
    if(classroom&&!pending&&group.mode&&(!group.cached||group.indexAt)){
      const badge=group.mode==="archive"?"미리 수집한 자료":group.mode==="combined"?"수집 자료 + 새 검색":group.status==="error"?"실시간 확인 지연":!gathered.length?"실시간 조회":"새로 검색한 자료";
      const mode=el("div","","lookup-mode");
      mode.append(el("span",badge,!group.cached&&group.mode==="live"&&group.status!=="error"?"live":"stored"));
      if(group.indexAt&&stamp(group.indexAt))mode.append(el("span","수집 확인 "+stamp(group.indexAt)));
      box.append(mode);
    } else if (!pending && run.x && group.indexAt && stamp(group.indexAt)) {
      box.append(el('p','공개 색인 수집 · '+stamp(group.indexAt),'hint stamp'));
    }
    if(run.x && localX.details() && gathered.length>items.length){
      box.append(el('p',localX.details()+' 계정임을 확인할 수 없는 글 '+(gathered.length-items.length)+'건을 제외했어요.','hint'));
    }
    if (incomplete) {
      box.append(el('p', group.warning || group.error || (group.status === 'partial'
        ? '일부 출처에 연결하지 못했어요.' : '새 출처를 확인하지 못했어요.'), 'hint warning'));
    } else if (!pending && !items.length && !gathered.length) {
      const period = run.day && !group.liveRetry ? run.day + ' 아침판에' : '최근 24시간에';
      box.append(el('p', period + (run.x?' 공개 색인에서 확인한 X 게시물이 없어요.':' 일치하는 기사가 없어요.'), 'hint'));
    }
    if(!pending&&group.retryAt&&Date.parse(group.retryAt)>Date.now()){
      const text=el("p","","hint retry-time");
      const dayKey=ms=>Math.floor((ms+9*3600000)/86400000);
      const day=dayKey(Date.parse(group.retryAt))===dayKey(Date.now())?{}:{month:"numeric",day:"numeric"};
      const retryTime=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",...day,hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
      const why={"RSS HTTP 429":"요청 한도","RSS HTTP 403":"접근 거절","RSS HTTP 401":"인증 실패","RSS HTTP 503":"서비스 일시 중단",timeout:"시간 초과",format:"응답 형식 오류"};
      const label=[group.retryProvider||(run.x?"Google 공개 색인":""),why[group.reason]||"검색처 대기"].filter(Boolean).join(" ");
      text.append(el("span",label+" · "+retryTime.format(new Date(group.retryAt))+"부터 다시 확인할 수 있어요."));
      const health=el("a","수집 상태 보기","health-link");health.href="/#sources";
      text.append(health);box.append(text);
    }
    box.append(...items.slice(0,3).map(item=>article(item,group.keyword)));
    if (items.length > 3) {
      const more = el('details', '', 'show-more');
      if(expanded)more.open=true;
      const label = el('summary', (run.x?'게시물 ':'기사 ') + (items.length - 3) + '건 더 보기');
      more.addEventListener('toggle', () => {
        label.textContent = more.open ? '접기' : (run.x?'게시물 ':'기사 ') + (items.length - 3) + '건 더 보기';
      });
      more.append(label, ...items.slice(3).map(item=>article(item,group.keyword)));
      box.append(more);
    }
    if (!pending && (classroom || incomplete || !items.length)) {
      const retry = el('button', classroom && items.length ? '새로 찾기' : '다시 조회', 'retry');
      retry.type = 'button';
      retry.addEventListener('click', () => {
        if (current !== run || group.status === 'pending') return;
        group.status = 'pending';
        group.retry = true;
        run.attempted=false;
        if (run.day && !classroom) group.liveRetry = true;
        run.queue.push(group);
        render(run, group);
        pump(run);
      });
      box.append(retry);
    }
    if (run.x && !pending) {
      const moreX=el('a','X에서 직접 검색 ↗','x-more');
      moreX.href=localX.search(group.keyword);
      moreX.target='_blank';moreX.rel='noopener noreferrer';box.append(moreX);
      if(incomplete || !items.length){
        const hint=el('details'),summary=el('summary','브라우저에서 공개 색인 직접 확인');
        const feed=el('a','이 키워드의 공개 RSS 열기 ↗','x-more');
        const phrase=group.keyword.split(/\s+/).map(w=>'"'+w.replace(/"/g,'')+'"').join(' ');
        feed.href='https://news.google.com/rss/search?q='+encodeURIComponent('site:x.com '+phrase+' when:1d')+'&hl=ko&gl=KR&ceid=KR%3Ako';
        feed.target='_blank';feed.rel='noopener noreferrer';
        hint.append(summary,feed,el('p','열린 XML을 파일로 저장한 뒤 위의 ‘관심 계정과 수집 파일’에서 선택하세요. 이 파일은 최근 24시간을 기준으로 선별합니다.','hint'));
        box.append(hint);
      }
    }
    const done = run.groups.filter(g => g.status !== 'pending').length;
    const total = run.groups.length;
    const times = new Set(run.groups.map(g => stamp(g.asOf || run.asOf)));
    const time = times.size === 1 ? times.values().next().value : stamp(run.asOf);
    $('progress').textContent = done < total ? (run.reportRegular?'일반 뉴스 ':'')+done+' / '+total+'개 조회 완료'
      : time ? time + ' 기준 · 한국 시간' : '키워드 ' + total + '개 · 한국 시간';
    run.reportRegular?.();
  }
  // Limit fan-out on mobile and ignore late responses from replaced lookups.
  function reactionNotice(run,note=""){
    if(current!==run||!run.x)return;
    run.reactionNote=note;
    const rows=run.groups.flatMap(group=>stories([...group.local,...group.remote]).filter(p=>localX.accepts(p)));
    const measured=rows.filter(p=>Brief.usableMetrics(p)).length;
    const total=rows.length?"전체 "+rows.length+"건 중 "+measured+"건의 반응 수치를 확인했어요.":"";
    $("x-measured").textContent=[total,note].filter(Boolean).join(" ");
  }
  function pendingGroups(run) {
    return run.groups.map(g=>g.remote.filter(p=>p.kind==="x"&&!Brief.usableMetrics(p)&&
      typeof p.signalId==="string"&&/^[a-f0-9]{64}$/.test(p.signalId)));
  }
  async function reactions(run,manual=false){
    if(current!==run||!run.x||run.active||run.queue.length||run.counting)return;
    const groups=pendingGroups(run);
    const ordered=[];
    for(let i=0;i<6;i++){
      for(const list of groups){
        const id=list[i]?.signalId;
        if(id&&!ordered.includes(id))ordered.push(id);
      }
    }
    // On a manual retry give any untried topics a turn before a slow link.
    const tried=run.tried||(run.tried=new Set());
    const targets=ordered.sort((a,b)=>Number(tried.has(a))-Number(tried.has(b))).slice(0,8);
    const button=$("x-reactions");
    button.hidden=!targets.length;
    if(!targets.length){reactionNotice(run);return;}
    // Reopening a cached result should not spend another browser session on
    // the same unavailable counters. The manual control remains available.
    if(!manual&&groups.flat().every(p=>p.reactionAt<=Date.now()&&Date.now()-p.reactionAt<300000)){
      reactionNotice(run);return;
    }
    if(!manual&&run.attempted)return;
    run.attempted=true;run.counting=true;
    button.disabled=true;reactionNotice(run,"공개 게시물의 반응을 확인하고 있어요…");
    try{
      const result=await post(api+"/x-counts",{ids:targets},run.abort.signal);
      if(current!==run)return;
      if(result.state!=="busy")for(const id of targets)tried.add(id);
      const updates=new Map();
      for(const m of result.items||[]){
        if(!targets.includes(m?.id)||!Brief.usableMetrics({kind:"x",metrics:m.metrics})||
           !/^https:\/\/x\.com\/[a-z0-9_]{1,15}\/status\/[1-9]\d{9,19}$/i.test(m.url))continue;
        updates.set(m.id,m);
      }
      for(const group of run.groups){
        let changed=false;
        for(const item of group.remote){
          const entry=updates.get(item.signalId);
          if(!entry){
            if(targets.includes(item.signalId)&&result.state!=="busy")item.reactionAt=Date.now();
            continue;
          }
          item.url=entry.url;item.author=entry.url.split("/")[3];item.metrics=entry.metrics;
          item.provider="Google 공개 색인 · 원문 대조";delete item.signalId;delete item.reactionAt;changed=true;
        }
        if(changed){
          if(!run.day&&document.documentElement)Brief.remember(group.keyword,group.remote,group.asOf||run.asOf);
          render(run,group);
        }
      }
      lookupWithCache.persist();
      const remains=pendingGroups(run).some(g=>g.length);
      button.hidden=!remains||result.state==="expired";
      reactionNotice(run,result.state==="busy"?"추가 집계가 잠시 지연되고 있어요.":
        result.state==="expired"?"수치 확인 시간이 지났어요. ‘새로 찾기’를 눌러 주세요.":
        !updates.size&&remains?"남은 글은 반응 미확인으로 표시해요.":"");
    }catch{
      if(current===run)reactionNotice(run,"수치 확인이 지연돼요. 게시물은 계속 읽을 수 있어요.");
    }finally{
      run.counting=false;
      if(current===run){button.disabled=false;if(!run.attempted)reactions(run);}
    }
  }


  function previousX(run,group){
    if(!classroom||!run.x||run.day)return null;
    const end=Date.parse(run.asOf)||Date.now();
    // Only the latest matching live snapshot already retained for this
    // browser. Never mix search times, private files, or morning editions.
    const rows=Brief.historyRows().filter(row=>{
      const when=Date.parse(row.publishedAt),seen=Date.parse(row.checkedAt);
      return row.keyword===group.keyword&&row.kind==="x"&&row.source==="X"&&
        seen<=end&&seen>=when&&end-when<86400000&&
        (/^https:\/\/news\.google\.com\/(?:rss\/)?(?:articles|read)\/[A-Za-z0-9_-]{8,1600}(?:\?oc=\d{1,3})?$/.test(row.url)||
         /^https:\/\/x\.com\/[a-z0-9_]{1,15}\/status\/[1-9]\d{4,19}$/i.test(row.url));
    });
    if(!rows.length)return null;
    const latest=Math.max(...rows.map(r=>Date.parse(r.checkedAt)));
    return {items:rows.filter(r=>Date.parse(r.checkedAt)===latest).slice(0,6),status:"partial",cached:true,
      asOf:new Date(latest).toISOString(),warning:"공개 색인 연결이 지연돼 이 브라우저에서 같은 키워드로 확인한 최근 24시간의 글을 보여드려요."};
  }

  function pump(run) {
    while (current === run && run.active < 2 && run.queue.length) {
      const group = run.queue.shift();
      run.active++;
      const daily = !!run.day && !group.liveRetry;
      const query = {keyword:group.keyword, daily};
      if(run.x)query.deferReactions=true;
      if (daily) query.day = run.day;
      if (run.asOf && (daily || !group.retry)) query.asOf = run.asOf;
      if (group.retry) query.retry = true;
      lookupWithCache(post, api + (run.x ? '/x' : '/search'), query, run.abort.signal, group.registered).then(data => {
        if (current !== run) return;
        if(data.status==="error"&&!data.items?.length){
          const prior=previousX(run,group);
          if(prior)data={...prior,retryAt:data.retryAt,reason:data.reason};
        }
        const incoming = stories(data.items || []);
        if(classroom&&!run.day&&document.documentElement&&!data.cached&&incoming.length){
          Brief.remember(group.keyword,incoming,data.asOf||new Date().toISOString());
        }
        // Never blend two different provider responses. Only retain the
        // last screen on failure if there is no replacement snapshot.
        const keep = !run.x && group.retry && !incoming.length && !data.cached &&
          (data.status === 'error' || data.status === 'partial') && (group.remote.length || group.local.length);
        if (!keep) {
          group.local = data.registered || group.registered;
          group.remote = incoming;
          group.cached = !!data.cached;
          group.indexAt = data.indexAt;
          group.mode = data.mode;
          group.asOf = data.asOf || run.asOf;
        }
        group.retryAt=data.retryAt;group.reason=data.reason;group.retryProvider=data.retryProvider;
        group.status = data.status;
        group.warning = data.warning || '';
        group.error = data.error || '';
      }).catch(error => {
        if (current !== run) return;
        if(run.x){
          const to=run.day?Date.parse(run.day+'T08:00:00+09:00'):Date.now();
          group.remote=group.remote.filter(row=>to-Date.parse(row.publishedAt)>=0&&to-Date.parse(row.publishedAt)<86400000);
        }
        if(!group.remote.length){
          const prior=previousX(run,group);
          if(prior){
            group.status=prior.status;group.warning=prior.warning;group.remote=prior.items;
            group.asOf=prior.asOf;group.cached=true;return;
          }
        }
        group.retryAt=null;group.mode="";
        group.status = 'error';
        group.warning = '';
        group.error = error instanceof TypeError ? '연결을 확인하고 다시 시도해 주세요.' : error.message;
      }).finally(() => {
        run.active--;
        if (current !== run) return;
        render(run, group);
        pump(run);
        if(run.x&&!run.active&&!run.queue.length)reactions(run);
      });
    }
  }
  function show(groups, day, loadFresh = !day, asOf, naverTicket = null) {
    const run = {day, asOf, x:channel==="x", groups:[], queue:[], active:0, abort:new AbortController()};
    current?.abort.abort();
    current = run;
    run.groups = groups.map(group => ({
      keyword:group.keyword, registered:group.items || [], local:group.items || [], remote:[], box:el('section', '', 'topic'),
      status:loadFresh ? 'pending' : group.status, warning:group.warning, cached:group.cached, asOf:group.asOf
    }));
    $('heading').textContent = day ? day + (run.x?' 아침판 · X':' 아침 브리핑') : run.x?'X 게시물 · 최근 24시간':'최근 24시간';
    $('reading-note').hidden=!run.x;
    if(classroom){
      $('x-orderbar').hidden=!run.x;$('x-response').hidden=!run.x;
      $('x-measured').textContent='';$('x-reactions').hidden=true;$('x-reactions').disabled=false;
    }
    $('reading-note').textContent=run.x?'인기순은 좋아요, 조회, 재게시 수를 각각 5 대 3 대 2로 반영해요. 조회가 많은 글에만 쏠리지 않도록 큰 수의 차이는 줄여 계산합니다. 수치는 표시된 시각 기준이에요.':'';
    $('groups').replaceChildren(...run.groups.map(group => group.box));
    $('results').hidden = false;
    if(naverTicket!==null)naver.start(run,naverTicket);
    for (const group of run.groups) render(run, group);
    if (loadFresh) {
      run.queue = run.groups.slice();
      pump(run);
    }
  }
  async function lookup(save, {auto=false, daily=false, manual=false} = {}) {
    if (editor.readOnly) return;
    invalidate();
    if (!parts().length) {
      $('error').textContent = '키워드를 하나 이상 입력해 주세요.';
      editor.focus();
      return;
    }
    const controller = new AbortController();
    // Snapshot the visible option when the user acts. A later toggle
    // cannot opt a request into transmission while validation is pending.
    const naverTicket=manual&&!daily&&channel==='news'&&naver?naver.request():null;
    pending = controller;
    setBusy(true, save);
    $('error').textContent = '';
    $('confirmation').textContent = save ? '키워드를 저장하고 있어요…' : '등록한 출처를 확인하고 있어요…';
    try {
      const data = await post(api, {keywords:editor.value, save, daily}, controller.signal);
      if (pending !== controller) return;
      const warnings = [];
      if (classroom && save) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(data.keywords));
          data.saved = true;
        } catch {
          warnings.push('이 브라우저에 저장할 수 없어 이번 조회에만 적용했어요.');
        }
      }
      if (data.saved) {
        editor.value = data.keywords.join(', ');
        syncEditor();
      }
      $('confirmation').textContent = data.saved
        ? (classroom ? '이 브라우저에 키워드를 저장했어요.' : '저장했어요. 매일 오전 8시 30분 개인 브리핑에 반영돼요.')
        : (daily ? '오전 8시 기준으로 이전 24시간의 기사를 찾아요.' : save ? '' : '저장한 키워드는 그대로예요.');
      if (data.registeredUnavailable && channel!=='x') warnings.push('등록한 출처를 불러오지 못했어요. 확인할 수 있는 기사만 표시해요.');
      if (data.warning) warnings.push(data.warning);
      $('error').textContent = warnings.join(' ');
      const registered = new Map((channel==='x'?[]:data.groups).map(g => [g.keyword, g]));
      show(data.keywords.map(keyword => registered.get(keyword) || {keyword}), data.day, true, data.asOf, naverTicket);
      // Keep the first headlines visible on a phone, especially from the home-page shortcut.
      if (!window.matchMedia?.("(min-width: 941px)")?.matches && ((auto && window.scrollY < 10) || $('results').getBoundingClientRect().top > innerHeight * .65)) {
        $('confirmation').scrollIntoView({block:'start'});
      }
    } catch (error) {
      if (pending !== controller) return;
      $('confirmation').textContent = '';
      $('error').textContent = error instanceof TypeError ? '연결을 확인하고 다시 시도해 주세요.' : error.message;
    } finally {
      if (pending === controller) {
        pending = null;
        setBusy(false);
      }
    }
  }
  $('editor').addEventListener('submit', event => { event.preventDefault(); lookup(true,{manual:true}); });
  $('lookup').addEventListener('click', () => lookup(false,{manual:true}));
  function updateChannel(){
    if(!classroom)return;
    const x=channel==='x';
    document.body.dataset.channel=channel;
    $('x-tab').setAttribute('aria-pressed',String(x));
    $('news-tab').setAttribute('aria-pressed',String(!x));
    $('x-inbox').hidden=!x;
    $('x-options').hidden=!x;
  }
  function switchTo(next){
    if(channel===next)return;
    const daily=Boolean(current?.day);
    invalidate();
    channel=next;updateChannel();
    const nextHash=next==='x'?(daily?'#x-daily':'#x'):(daily?'#daily':'#run');
    if(typeof history!=='undefined')history.replaceState(null,'',nextHash);
    if(parts().length)lookup(false,{daily});
    else editor.focus();
  }
  if(classroom){
    $('x-reactions').addEventListener('click',()=>{if(current?.x)reactions(current,true);});
    $('x-order').addEventListener('change',()=>{if(current?.x)for(const group of current.groups)render(current,group);});
    localX.subscribe(()=>{
      if(!current?.x)return;
      for(const group of current.groups)render(current,group);
      reactionNotice(current,current.reactionNote);
    });
    $('x-tab').addEventListener('click',()=>switchTo('x'));
    $('news-tab').addEventListener('click',()=>switchTo('news'));
  }
  syncEditor(); updateChannel();
  if (channel==='x') {
    lookup(false,{auto:true,daily:location.hash==='#x-daily'});
  } else if (location.hash === '#run') {
    lookup(false,{auto:true,manual:naver?.fromHome});
  } else if (classroom && location.hash === '#daily') {
    lookup(false,{auto:true,daily:true});
  } else {
    const daily = JSON.parse($('daily').textContent);
    if (daily?.groups?.length) show(daily.groups, daily.day, false, daily.asOf);
    if (location.hash === '#daily') {
      if (daily?.groups?.length) $('results').scrollIntoView({block:'start'});
    } else {
      editor.focus({preventScroll:true});
      editor.setSelectionRange(editor.value.length, editor.value.length);
    }
  }
})();
`;

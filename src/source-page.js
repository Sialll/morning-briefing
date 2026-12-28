// /sources page: find official feeds or register a public RSS/Atom feed directly.
// The parent Worker handles Basic auth and same-origin checks before calling this.

const MAX_KEYWORD_LENGTH = 40;
const MAX_URL_LENGTH = 1500;
const PREVIEW_BATCH = 2;
const MAX_CANDIDATES = 12;

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function htmlHeaders(nonce) {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'none'; font-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`,
  };
}

function htmlResponse(body, nonce, status = 200) {
  return new Response(body, { status, headers: htmlHeaders(nonce) });
}

function renderSourcesPage(nonce) {
  return String.raw`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<title>공식 출처 찾기 · morning briefing</title>
<style nonce="${nonce}">
:root {
  color-scheme: light;
  --navy: #10233f;
  --blue: #0b6bcb;
  --blue-dark: #08529b;
  --ink: #1b1f24;
  --muted: #5b6470;
  --line: #d8dde3;
  --soft: #f4f7fb;
  --bg: #ffffff;
  --ok-bg: #e6f4ea;
  --ok: #17603a;
  --warn-bg: #fff4e5;
  --warn: #8a4b08;
  --error-bg: #fdecea;
  --error: #8a1f1a;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif; font-size: 16px; line-height: 1.6; }
a { color: var(--blue); }
a:hover { color: var(--blue-dark); }
.page { width: min(100%, 760px); margin: 0 auto; padding: 20px 16px 40px; overflow-wrap: anywhere; word-break: keep-all; }
@media (min-width: 640px) { .page { padding: 32px 24px 56px; } }
.top { display: flex; flex-wrap: wrap; gap: 12px 16px; align-items: flex-start; justify-content: space-between; margin-bottom: 18px; }
.brand { min-width: 0; }
.eyebrow { margin: 0 0 2px; color: var(--blue); font-size: 0.78rem; font-weight: 700; letter-spacing: 0.04em; }
h1 { margin: 0; color: var(--navy); font-size: 1.55rem; line-height: 1.25; letter-spacing: -0.01em; }
.nav { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.nav a { padding: 7px 10px; border: 1px solid var(--line); border-radius: 999px; color: var(--navy); text-decoration: none; font-size: 0.88rem; font-weight: 700; }
.nav a:hover { border-color: var(--blue); color: var(--blue); }
.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 5px; margin: 14px 0 18px; background: var(--soft); border-radius: 12px; }
.tab { min-height: 44px; padding: 10px 12px; border: 1px solid transparent; border-radius: 9px; background: transparent; color: var(--muted); font: inherit; font-size: 0.95rem; font-weight: 700; cursor: pointer; }
.tab[aria-selected="true"] { background: #ffffff; color: var(--navy); border-color: var(--line); box-shadow: 0 1px 2px rgba(16, 35, 63, 0.06); }
.tab:focus-visible, button:focus-visible, input:focus-visible { outline: 3px solid rgba(11, 107, 203, 0.35); outline-offset: 2px; }
.panel[hidden] { display: none; }
.lead { margin: 0 0 14px; color: var(--muted); }
.stack { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
label { font-weight: 700; font-size: 0.95rem; }
.row { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 560px) { .row { grid-template-columns: minmax(0, 1fr) auto; align-items: stretch; } }
input { width: 100%; min-height: 48px; padding: 11px 13px; border: 1px solid var(--line); border-radius: 10px; background: #ffffff; color: var(--ink); font: inherit; }
input::placeholder { color: #8a929c; }
button { font: inherit; }
.primary, .ghost { min-height: 48px; padding: 11px 16px; border-radius: 10px; font-weight: 700; cursor: pointer; }
.primary { border: 1px solid var(--blue); background: var(--blue); color: #ffffff; }
.primary:hover { background: var(--blue-dark); border-color: var(--blue-dark); }
.ghost { border: 1px solid var(--line); background: #ffffff; color: var(--navy); }
.ghost:hover { border-color: var(--blue); color: var(--blue); }
button:disabled, input:disabled { opacity: 0.55; cursor: not-allowed; }
.small { min-height: 40px; padding: 8px 12px; font-size: 0.9rem; }
.status { min-height: 1.5em; margin: 10px 0 0; color: var(--muted); font-size: 0.92rem; }
.status.error { color: var(--error); }
.status.ok { color: var(--ok); }
.status.busy { color: var(--blue); }
.preview-help { display: block; margin-top: 5px; font-size: 0.85rem; color: var(--muted); }
.keyword-choices:not(:empty) { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.keyword-choices button { max-width: 100%; padding: 7px 12px; min-height: 40px; border-radius: 20px; background: var(--bg); border: 1px solid var(--line); cursor: pointer; color: var(--ink); overflow-wrap: anywhere; font-size: 0.92rem; }
.keyword-choices button[aria-pressed="true"] { background: var(--navy); color: var(--bg); border-color: var(--navy); font-weight: 700; }
.hint { margin: 2px 0 0; color: var(--muted); font-size: 0.85rem; }
.hint-text { margin: 8px 0 0; color: var(--muted); font-size: 0.88rem; }
.results { margin-top: 12px; border-top: 1px solid var(--line); }
.result-section { margin-top: 18px; border-top: 1px solid var(--line); padding-top: 14px; }
.result-section-title { margin: 0 0 2px; color: var(--muted); font-size: 0.95rem; cursor: pointer; }
.result-item { padding: 14px 0 16px; border-bottom: 1px solid var(--line); }
.result-item:last-child { border-bottom: 0; }
.result-item.pending { background: var(--soft); margin: 0 -8px; padding: 14px 8px; border-radius: 10px; border-bottom: 1px solid var(--line); }
.result-head { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: baseline; margin: 0 0 4px; }
.result-title { min-width: 0; margin: 0; color: var(--navy); font-size: 1.02rem; line-height: 1.4; font-weight: 700; }
.result-title a { color: inherit; text-decoration: none; }
.result-title a:hover { color: var(--blue); text-decoration: underline; }
.result-meta { margin: 2px 0 6px; color: var(--muted); font-size: 0.84rem; }
.result-proof { margin: 0 0 8px; color: var(--muted); font-size: 0.88rem; overflow-wrap: anywhere; }
.result-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 10px; }
.result-items { margin: 8px 0 0; padding: 0; list-style: none; }
.result-item-row { padding: 8px 0; border-top: 1px solid var(--line); }
.result-item-row:first-child { border-top: 0; }
.result-item-title { margin: 0; font-size: 0.95rem; }
.result-item-title a { color: var(--navy); text-decoration: none; }
.result-item-title a:hover { color: var(--blue); text-decoration: underline; }
.result-item-meta { margin: 2px 0 0; color: var(--muted); font-size: 0.8rem; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.82em; overflow-wrap: anywhere; }
.notice { margin: 10px 0 0; border-radius: 10px; padding: 9px 11px; background: var(--warn-bg); color: var(--warn); font-size: 0.9rem; }
.notice.subtle { background: var(--soft); color: var(--muted); }
.badge { display: inline-block; border-radius: 999px; padding: 2px 8px; font-size: 0.72rem; font-weight: 700; line-height: 1.5; white-space: nowrap; background: var(--line); color: var(--ink); }
.badge.ok { background: var(--ok-bg); color: var(--ok); }
.badge.bad { background: var(--error-bg); color: var(--error); }
.badge.warn { background: var(--warn-bg); color: var(--warn); }
.badge.official { background: #e4eefc; color: #174a8a; }
.badge.alt { background: #eef1f5; color: #4b5563; }
.registered { margin-top: 24px; padding-top: 18px; border-top: 1px solid var(--line); }
.section-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin: 0 0 8px; }
.section-head h2 { margin: 0; color: var(--navy); font-size: 1.15rem; }
.registered-list { display: grid; gap: 0; }
.registered-row { padding: 13px 0; border-bottom: 1px solid var(--line); }
.registered-row:last-child { border-bottom: 0; }
.registered-head { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: baseline; justify-content: space-between; }
.registered-name { color: var(--navy); font-size: 1rem; }
.registered-badges { display: flex; flex-wrap: wrap; gap: 4px; }
.registered-meta, .registered-keyword, .registered-proof { margin: 3px 0 0; color: var(--muted); font-size: 0.85rem; }
.registered-url { margin: 4px 0 0; overflow-wrap: anywhere; }
.registered-actions { margin-top: 7px; }
.details { margin: 20px 0 0; padding: 12px 0 0; border-top: 1px solid var(--line); }
.details summary { cursor: pointer; font-weight: 700; color: var(--navy); }
.details ul { margin: 8px 0 0; padding-left: 1.1rem; color: var(--muted); }
.details li { margin: 4px 0; }
.footer { margin: 22px 0 0; color: var(--muted); font-size: 0.82rem; }
noscript p { margin: 12px 0; padding: 10px 12px; border-radius: 10px; background: var(--warn-bg); color: var(--warn); }
@media (max-width: 420px) {
  .page { padding: 16px 12px 32px; }
  h1 { font-size: 1.35rem; }
  .top { align-items: flex-start; }
  .nav { width: 100%; justify-content: flex-start; }
  .nav a { flex: 1 1 auto; text-align: center; }
}
</style>
</head>
<body>
<main class="page">
  <header class="top">
    <div class="brand">
      <p class="eyebrow">morning briefing</p>
      <h1>공식 출처 찾기</h1>
    </div>
    <nav class="nav" aria-label="주요 화면">
      <a href="/">공개 브리핑</a>
      <a href="/admin/now">키워드 수정 · 즉시 조회</a>
      <a href="/admin">관리</a>
      <a href="/settings">출처 설정</a>
    </nav>
  </header>

  <p class="hint">저장한 공개 피드에서 선정된 글은 제목과 설명을 Solar로 보내 요약해요. 발행한 제목·출처·요약·원문 링크는 누구나 볼 수 있어요.</p>
  <div class="tabs" role="tablist" aria-label="출처 추가 방식">
    <button type="button" class="tab" id="tab-search" role="tab" aria-selected="true" aria-controls="panel-search" data-tab="search">공식 출처 찾기</button>
    <button type="button" class="tab" id="tab-add" role="tab" aria-selected="false" aria-controls="panel-add" data-tab="add">RSS 직접 등록</button>
  </div>

  <section id="panel-search" class="panel" role="tabpanel" aria-labelledby="tab-search" tabindex="0">
    <p class="lead">주제나 기관 이름을 입력하세요. 여러 개는 쉼표로 구분하고, 검색 후 원하는 주제를 눌러 확인해요.</p>
    <form id="search-form" class="stack" novalidate>
      <label for="keyword">관심어</label>
      <div class="row">
        <input id="keyword" name="keyword" type="search" inputmode="search" autocomplete="off" maxlength="500" placeholder="우주, AI, 바이오 신약" required>
        <button type="submit" class="primary" id="search-button">공식 출처 찾기</button>
      </div>
      <p class="hint">검색어는 외부 기관과 Wikidata에 전달될 수 있어요. 검색해도 저장된 관심사는 바뀌지 않아요.</p>
      <p class="hint">공식 기관 외에 언론사 기사도 찾으려면 <a href="/admin/now">개인 브리핑에서 즉시 조회</a>를 이용하세요.</p>
    </form>
    <div id="keyword-choices" class="keyword-choices" role="group" aria-label="검색할 주제 선택"></div>
    <p id="search-status" class="status" role="status" aria-live="polite"></p>
    <div id="search-results" class="results" aria-live="polite"></div>
  </section>

  <section id="panel-add" class="panel" role="tabpanel" aria-labelledby="tab-add" tabindex="0" hidden>
    <p class="lead">공개된 RSS/Atom 주소를 직접 등록해요. 주소와 필요하면 키워드를 넣은 뒤 미리보기로 확인해요.</p>
    <form id="add-form" class="stack" novalidate>
      <label for="feed-url">RSS/Atom 주소</label>
      <input id="feed-url" name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://example.com/feed.xml" required>
      <label for="feed-keyword">키워드 (선택)</label>
      <input id="feed-keyword" name="keyword" type="search" inputmode="text" autocomplete="off" maxlength="40" placeholder="비우면 전체 글">
      <p class="hint">키워드를 비우면 그 피드의 전체 글을 대상으로 해요. 비공개·토큰이 들어간 주소는 등록하지 않으며, HTTPS로 공개된 RSS/Atom만 사용해요.</p>
      <button type="submit" class="primary" id="preview-button">미리보기</button>
    </form>
    <p id="add-status" class="status" role="status" aria-live="polite"></p>
    <div id="preview-result" class="results" hidden></div>
  </section>

  <section class="registered" aria-labelledby="registered-title">
    <div class="section-head">
      <h2 id="registered-title">추가한 출처</h2>
      <button type="button" class="ghost small" id="reload-button">목록 새로고침</button>
    </div>
    <p id="registered-status" class="status" role="status" aria-live="polite"></p>
    <div id="registered-list" class="registered-list"></div>
  </section>

  <details class="details">
    <summary>알아두면 좋은 점</summary>
    <ul>
      <li>저장한 출처는 다음 브리핑부터 수집 대상에 포함돼요. 최근 24시간에 맞는 글이 없으면 브리핑에 나오지 않을 수 있어요.</li>
      <li>기사 설명이나 요약 근거가 부족하면 제목과 원문 링크만 표시해요.</li>
      <li>기본 9개 피드의 켜고 끄기는 <a href="/settings">출처 설정</a>에서 해요.</li>
      <li>같은 주소는 한 번만 등록돼요. 이미 있으면 미리보기에서 알려줘요.</li>
    </ul>
  </details>

  <noscript>
    <p>이 화면은 JavaScript가 필요해요. 브라우저의 JavaScript를 켜고 다시 열어 주세요.</p>
  </noscript>

  <p class="footer">출처는 공개된 RSS/Atom만 사용해요. 개인정보나 토큰이 들어간 주소는 등록되지 않아요.</p>
</main>
<script nonce="${nonce}">
(function () {
  'use strict';

  function safeHttpUrl(raw) {
    try {
      var url = new URL(String(raw || ''));
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      if (url.username || url.password) return '';
      return url.toString();
    } catch (error) {
      return '';
    }
  }

  function isSecretParam(key) {
    var normalized = String(key || '').toLowerCase();
    if (normalized === 'token' || normalized === 'access_token' || normalized === 'id_token' || normalized === 'auth' || normalized === 'api_key' || normalized === 'apikey' || normalized === 'secret' || normalized === 'password' || normalized === 'passcode' || normalized === 'sig' || normalized === 'signature' || normalized === 'session') return true;
    return normalized.indexOf('token') >= 0 || normalized.indexOf('secret') >= 0 || normalized.indexOf('signature') >= 0 || normalized.indexOf('passcode') >= 0;
  }

  function isPrivateIPv4(host) {
    var parts = host.split('.');
    if (parts.length !== 4) return false;
    var numbers = parts.map(function (part) { return Number(part); });
    if (numbers.some(function (value) { return !Number.isInteger(value) || value < 0 || value > 255; })) return false;
    if (numbers[0] === 0 || numbers[0] === 10 || numbers[0] === 127) return true;
    if (numbers[0] === 169 && numbers[1] === 254) return true;
    if (numbers[0] === 172 && numbers[1] >= 16 && numbers[1] <= 31) return true;
    if (numbers[0] === 192 && numbers[1] === 168) return true;
    if (numbers[0] === 192 && numbers[1] === 0 && (numbers[2] === 0 || numbers[2] === 2)) return true;
    if (numbers[0] === 198 && numbers[1] >= 18 && numbers[1] <= 19) return true;
    if (numbers[0] === 198 && numbers[1] === 51 && numbers[2] === 100) return true;
    if (numbers[0] === 203 && numbers[1] === 0 && numbers[2] === 113) return true;
    if (numbers[0] >= 224) return true;
    return false;
  }

  function isPrivateIPv6(host) {
    var value = String(host || '').toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
    if (!value) return false;
    if (value === '::' || value === '::1') return true;
    if (value.indexOf('::ffff:') === 0) {
      var mapped = value.slice(7);
      if (mapped.indexOf(':') < 0) return isPrivateIPv4(mapped);
    }
    var first = value.split(':')[0];
    return first === 'fc' || first === 'fd' || first === 'fe8' || first === 'fe9' || first === 'fea' || first === 'feb';
  }

  function isPrivateHost(host) {
    var value = String(host || '').toLowerCase().replace(/\.$/, '');
    if (!value) return true;
    if (value === 'localhost' || value.slice(-9) === '.localhost') return true;
    if (value.slice(-5) === '.local' || value.slice(-8) === '.internal' || value.slice(-10) === '.home.arpa') return true;
    if (value.indexOf(':') >= 0) return isPrivateIPv6(value);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return isPrivateIPv4(value);
    return false;
  }

  function validateFeedUrl(raw) {
    var text = String(raw || '').trim();
    if (!text) return { ok: false, error: 'RSS/Atom 주소를 입력해 주세요.' };
    if (text.length > 1500) return { ok: false, error: '주소가 너무 길어요.' };
    var url;
    try {
      url = new URL(text);
    } catch (error) {
      return { ok: false, error: '주소 형식이 올바르지 않아요.' };
    }
    if (url.protocol !== 'https:') return { ok: false, error: 'HTTPS 공개 주소만 등록할 수 있어요.' };
    if (url.username || url.password) return { ok: false, error: '아이디나 비밀번호가 포함된 주소는 등록할 수 없어요.' };
    if (isPrivateHost(url.hostname)) return { ok: false, error: '비공개 주소는 등록할 수 없어요.' };
    var keys = Array.from(url.searchParams.keys());
    for (var index = 0; index < keys.length; index += 1) {
      if (isSecretParam(keys[index])) return { ok: false, error: '토큰이나 비밀 값이 포함된 주소는 등록할 수 없어요.' };
    }
    url.hash = '';
    return { ok: true, url: url.toString() };
  }

  function validateKeyword(raw, required) {
    var value = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!value) {
      return required
        ? { ok: false, error: '공식 출처를 찾으려면 관심어를 입력해 주세요.' }
        : { ok: true, value: '' };
    }
    if (value.length > 40) return { ok: false, error: '관심어는 40자까지 입력할 수 있어요.' };
    return { ok: true, value: value };
  }

  function setStatus(element, message, kind) {
    if (!element) return;
    element.textContent = message || '';
    element.className = 'status' + (kind ? ' ' + kind : '');
  }

  function setBusy(button, busy, busyText) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.label) button.dataset.label = button.textContent;
      button.disabled = true;
      if (busyText) button.textContent = busyText;
    } else {
      button.disabled = false;
      button.textContent = button.dataset.label || button.textContent;
    }
  }

  async function postJson(url, body, signal) {
    var response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'same-origin',
      signal: signal
    });
    var data;
    try {
      data = await response.json();
    } catch (error) {
      throw new Error('서버 응답을 읽을 수 없어요.');
    }
    if (!response.ok || !data || data.ok !== true) {
      var message = data && data.error ? String(data.error) : '요청을 처리하지 못했어요.';
      throw new Error(message);
    }
    return data;
  }

  async function getJson(url, signal) {
    var response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: signal
    });
    var data;
    try {
      data = await response.json();
    } catch (error) {
      throw new Error('서버 응답을 읽을 수 없어요.');
    }
    if (!response.ok || !data || data.ok !== true) {
      var message = data && data.error ? String(data.error) : '목록을 불러오지 못했어요.';
      throw new Error(message);
    }
    return data;
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function link(text, href, className) {
    var safe = safeHttpUrl(href);
    if (!safe) return element('span', className, text);
    var anchor = element('a', className, text);
    anchor.href = safe;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  function dateLabel(value) {
    if (!value) return '날짜 없음';
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return '날짜 없음';
    return new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(date);
  }

  function statusBadge(text, tone) {
    return element('span', 'badge ' + (tone || ''), text);
  }

  function renderPendingCandidate(candidate) {
    var wrap = element('article', 'result-item pending');
    var head = element('div', 'result-head');
    head.appendChild(element('span', 'result-title', candidate.name || '이름 없는 피드'));
    head.appendChild(statusBadge('확인 중', 'badge alt'));
    wrap.appendChild(head);
    wrap.appendChild(element('p', 'result-meta', '실제 피드와 최근 글을 확인하는 중이에요.'));
    var meta = element('p', 'result-meta');
    meta.appendChild(document.createTextNode('피드 주소 '));
    meta.appendChild(link(candidate.url || '', candidate.url || '', 'mono'));
    wrap.appendChild(meta);
    return wrap;
  }

  function renderSearchFailure(entry) {
    var wrap = element('article', 'result-item');
    var head = element('div', 'result-head');
    head.appendChild(element('span', 'result-title', entry.candidate.name || '이름 없는 피드'));
    head.appendChild(statusBadge('연결 실패', 'badge bad'));
    wrap.appendChild(head);
    var meta = element('p', 'result-meta');
    meta.appendChild(document.createTextNode('피드 주소 '));
    meta.appendChild(link(entry.candidate.url || '', entry.candidate.url || '', 'mono'));
    wrap.appendChild(meta);
    wrap.appendChild(element('p', 'result-proof', entry.error || '출처를 열 수 없어요. 잠시 후 다시 검색해 주세요.'));
    return wrap;
  }

  function registrationNote(data, keyword) {
    var message = [];
    if (data.enabled === false) message.push('수집이 꺼져 있어요.');
    if (data.baseFeed) {
      message.push('기본 출처는 저장된 관심사로 글을 골라요.');
    } else if (data.savedKeyword != null) {
      var saved = String(data.savedKeyword).trim();
      if (saved !== keyword) {
        message.push('현재 수집 조건은 ' + (saved ? '‘' + saved + '’' : '전체 글') + '이에요. 검색해도 조건은 바뀌지 않아요.');
      }
    }
    if (!message.length) return null;
    var note = element('p', 'notice' + (data.enabled === false ? '' : ' subtle'), message.join(' '));
    if (data.baseFeed || data.enabled === false) {
      var settings = element('a', '', data.baseFeed ? '관심사 설정' : '출처 설정');
      settings.href = '/settings';
      note.appendChild(document.createTextNode(' '));
      note.appendChild(settings);
    }
    return note;
  }

  function renderCandidateResult(entry, keyword) {
    var data = entry.data || {};
    var feed = data.feed || {};
    var items = Array.isArray(data.items) ? data.items : [];
    var count = Number(data.count) || 0;
    var matched = Number(data.matched) || 0;
    var recent = Number(data.recent) || 0;
    var duplicate = Boolean(data.duplicate);
    var hasRelated = matched > 0 && items.length > 0;
    var name = feed.name || entry.candidate.name || '이름 없는 피드';
    var url = feed.url || entry.candidate.url || '';
    var proof = feed.proof || entry.candidate.proof || '';
    var domestic = feed.domestic === true || entry.candidate.domestic === true;
    var official = feed.official === true;

    var wrap = element('article', 'result-item');
    var head = element('div', 'result-head');
    head.appendChild(element('span', 'result-title', name));
    if (official) head.appendChild(statusBadge('공식', 'badge official'));
    if (domestic) head.appendChild(statusBadge('국내', 'badge alt'));
    if (duplicate) head.appendChild(statusBadge(data.baseFeed ? '기본 출처' : '이미 등록됨', 'badge alt'));
    wrap.appendChild(head);

    wrap.appendChild(element('p', 'result-meta', '최근 글 ' + count + '건 중 ' + matched + '건 일치 · 24시간 이내 ' + recent + '건'));

    if (proof) {
      var proofRow = element('p', 'result-proof');
      proofRow.appendChild(document.createTextNode('근거 사이트 '));
      if (safeHttpUrl(proof)) proofRow.appendChild(link(proof, proof, 'mono'));
      else proofRow.appendChild(document.createTextNode(String(proof)));
      wrap.appendChild(proofRow);
    }

    if (duplicate) {
      var note = registrationNote(data, keyword);
      if (note) wrap.appendChild(note);
    }

    if (!hasRelated) {
      wrap.appendChild(element('p', 'hint-text', matched ? '미리 볼 수 있는 글이 없어요.' : '최근 글에서 검색어와 일치하는 내용을 찾지 못했어요.'));
      return wrap;
    }

    var list = element('ul', 'result-items');
    for (var index = 0; index < items.slice(0, 3).length; index += 1) {
      var item = items[index];
      var row = element('li', 'result-item-row');
      var title = element('p', 'result-item-title');
      if (item.url && safeHttpUrl(item.url)) {
        title.appendChild(link(item.title || '원문', item.url, 'item-link'));
      } else {
        title.appendChild(document.createTextNode(item.title || '제목 없음'));
      }
      row.appendChild(title);
      row.appendChild(element('p', 'result-item-meta', item.undated ? '날짜 없음' : dateLabel(item.publishedAt)));
      list.appendChild(row);
    }
    wrap.appendChild(list);

    if (duplicate) return wrap;

    var actions = element('div', 'result-actions');
    var add = element('button', 'primary small', '이 출처 저장');
    add.type = 'button';
    add.dataset.index = String(entry.index);
    if (entry.saving) setBusy(add, true, '저장 중...');
    add.addEventListener('click', function () { addFeed(entry.index); });
    actions.appendChild(add);
    if (proof && safeHttpUrl(proof)) {
      actions.appendChild(link('근거 사이트 열기', proof, 'ghost small'));
    }
    wrap.appendChild(actions);
    return wrap;
  }

  function hasRelatedEntry(entry) {
    if (!entry || !entry.ok || entry.pending) return false;
    var data = entry.data || {};
    var items = Array.isArray(data.items) ? data.items : [];
    return (Number(data.matched) || 0) > 0 && items.length > 0;
  }

  function isDomesticEntry(entry) {
    var data = (entry && entry.data) || {};
    var feed = data.feed || {};
    return feed.domestic === true || (entry.candidate && entry.candidate.domestic) === true;
  }

  function renderSearchResults(entries, total, keyword) {
    var container = document.getElementById('search-results');
    if (!container) return;
    container.replaceChildren();
    for (var index = 0; index < total; index += 1) {
      if (entries[index]) entries[index].index = index;
    }
    window.__sourceEntries = entries;

    var recommended = [];
    var unmatched = [];
    var failed = [];
    for (var index = 0; index < total; index += 1) {
      var entry = entries[index];
      if (!entry) continue;
      if (entry.pending) recommended.push(entry);
      else if (!entry.ok) failed.push(entry);
      else if (!hasRelatedEntry(entry)) unmatched.push(entry);
      else recommended.push(entry);
    }
    recommended.sort(function (left, right) {
      var leftDomestic = isDomesticEntry(left) ? 0 : 1;
      var rightDomestic = isDomesticEntry(right) ? 0 : 1;
      return leftDomestic - rightDomestic || left.index - right.index;
    });

    for (var index = 0; index < recommended.length; index += 1) {
      var entry = recommended[index];
      if (entry.pending) container.appendChild(renderPendingCandidate(entry.candidate));
      else container.appendChild(renderCandidateResult(entry, keyword));
    }

    function appendOther(title, group) {
      if (!group.length) return;
      var section = element('details', 'result-section');
      section.appendChild(element('summary', 'result-section-title', title + ' · ' + group.length + '곳'));
      group.forEach(function (entry) {
        section.appendChild(entry.ok ? renderCandidateResult(entry, keyword) : renderSearchFailure(entry));
      });
      container.appendChild(section);
    }
    appendOther('일치하는 글 없음', unmatched);
    appendOther('연결 실패', failed);
  }

  function summarizeSearch(entries) {
    var related = entries.filter(hasRelatedEntry);
    var failures = entries.filter(function (entry) { return entry && !entry.ok && !entry.pending; }).length;
    if (!related.length) {
      if (failures === entries.length) return '출처에 연결하지 못했어요. 잠시 후 다시 검색해 주세요.';
      return '확인한 출처의 최근 글에는 일치하는 내용이 없어요. 기관 이름이나 다른 관심어로 검색해 보세요.';
    }
    var registeredCount = related.filter(function (entry) { return entry.data.duplicate; }).length;
    var total = 0;
    var recent = 0;
    related.forEach(function (entry) {
      total += Number(entry.data.matched) || 0;
      recent += Number(entry.data.recent) || 0;
    });
    return '관련 글 ' + total + '건 · 최근 24시간 ' + recent + '건 · 신규 출처 ' +
      (related.length - registeredCount) + '곳 · 이미 등록 ' + registeredCount + '곳';
  }

  async function previewCandidates(candidates, keyword, controller, seq) {
    var entries = new Array(candidates.length);
    var next = 0;
    var done = 0;
    var total = candidates.length;

    function render() {
      var container = document.getElementById('search-results');
      if (container) renderSearchResults(entries, total, keyword);
    }

    for (var index = 0; index < total; index += 1) {
      entries[index] = { candidate: candidates[index], index: index, pending: true };
    }
    window.__sourceEntries = entries;
    render();

    async function worker() {
      while (next < total) {
        if (seq !== searchSeq) return;
        var current = next;
        next += 1;
        var candidate = candidates[current];
        try {
          var data = await postJson('/api/sources/preview', {
            url: candidate.url,
            keyword: keyword,
            official: true
          }, controller.signal);
          if (seq !== searchSeq) return;
          entries[current] = { candidate: candidate, index: current, keyword: keyword, data: data, ok: true };
        } catch (error) {
          if (seq !== searchSeq) return;
          entries[current] = {
            candidate: candidate,
            index: current,
            keyword: keyword,
            data: null,
            ok: false,
            error: (error && error.message) || '연결 실패'
          };
        } finally {
          if (seq !== searchSeq) return;
          done += 1;
          setStatus(
            document.getElementById('search-status'),
            '전체 ' + total + '개 중 ' + done + '개 확인',
            'busy'
          );
          render();
        }
      }
    }

    var workers = [];
    for (var index = 0; index < Math.min(2, total); index += 1) workers.push(worker());
    await Promise.all(workers);
    if (seq !== searchSeq) return;
    setStatus(searchStatus, summarizeSearch(entries), '');
    if (entries.some(hasRelatedEntry)) {
      searchStatus.appendChild(element('span', 'preview-help', '지금 확인한 글을 출처별로 더해 중복이 있을 수 있어요. 아침에는 오전 8시 기준 지난 24시간의 글 중에서 골라요.'));
    }
    render();
  }


  function beginSearch() {
    var values = [];
    var seen = new Set();
    var parts = keywordInput.value.split(/[,，、]/);
    for (var part of parts) {
      if (!part.trim()) continue;
      var keyword = validateKeyword(part, true);
      if (!keyword.ok) {
        setStatus(searchStatus, keyword.error, 'error');
        keywordInput.focus();
        return;
      }
      var key = keyword.value.toLowerCase();
      if (seen.has(key)) continue;
      values.push(keyword.value);
      seen.add(key);
    }
    if (!values.length || values.length > 12) {
      setStatus(searchStatus, values.length ? '한 번에 주제 12개까지 입력할 수 있어요.' : '관심어나 기관 이름을 입력해 주세요.', 'error');
      keywordInput.focus();
      return;
    }
    var selected = keywordChoices.querySelector('[aria-pressed="true"]');
    var initial = selected && values.includes(selected.textContent) ? selected.textContent : values[0];
    keywordChoices.replaceChildren();
    if (values.length > 1) {
      values.forEach(function (value) {
        var button = element('button', '', value);
        button.type = 'button';
        button.addEventListener('click', function () { runSearch(value); });
        keywordChoices.appendChild(button);
      });
    }
    runSearch(initial);
  }

  async function runSearch(keyword) {
    keywordChoices.querySelectorAll('button').forEach(function (button) {
      button.setAttribute('aria-pressed', button.textContent === keyword ? 'true' : 'false');
    });
    if (searchController) searchController.abort();
    var controller = new AbortController();
    searchController = controller;
    var seq = ++searchSeq;
    setBusy(searchButton, true, '검색 중...');
    setStatus(searchStatus, '‘' + keyword + '’의 공식 출처를 찾고 있어요...', 'busy');
    window.__sourceEntries = [];
    var container = document.getElementById('search-results');
    if (container) container.replaceChildren();

    try {
      var data = await postJson('/api/sources/search', { keyword: keyword }, controller.signal);
      if (seq !== searchSeq) return;
      var candidates = Array.isArray(data.candidates) ? data.candidates.slice(0, 12) : [];
      if (!candidates.length) {
        setStatus(searchStatus, '조건에 맞는 공식 피드를 찾지 못했어요. 다른 관심어로 시도해 주세요.', '');
        if (container) container.replaceChildren();
        return;
      }
      setStatus(searchStatus, '후보 ' + candidates.length + '개를 확인해요...', 'busy');
      await previewCandidates(candidates, keyword, controller, seq);
    } catch (error) {
      if (seq !== searchSeq) return;
      if (error && error.name === 'AbortError') return;
      setStatus(searchStatus, (error && error.message) || '검색에 실패했어요. 잠시 후 다시 시도해 주세요.', 'error');
      if (container) container.replaceChildren();
    } finally {
      if (seq === searchSeq) setBusy(searchButton, false);
    }
  }

  async function loadRegistered() {
    var status = document.getElementById('registered-status');
    var list = document.getElementById('registered-list');
    if (!status || !list) return;
    setStatus(status, '추가한 출처를 불러오는 중...', 'busy');
    try {
      var data = await getJson('/api/sources', null);
      var feeds = Array.isArray(data.feeds) ? data.feeds : [];
      registered = feeds;
      list.replaceChildren();
      if (!feeds.length) {
        setStatus(status, '기본 출처 외에 최대 ' + data.limit + '개까지 추가할 수 있어요.', '');
        return;
      }
      setStatus(status, feeds.length + ' / ' + data.limit + '개 사용 중 · 다음 브리핑부터 반영', '');
      for (var index = 0; index < feeds.length; index += 1) list.appendChild(registeredRow(feeds[index]));
    } catch (error) {
      registered = [];
      list.replaceChildren();
      setStatus(status, (error && error.message) || '추가한 출처를 불러오지 못했어요.', 'error');
    }
  }

  function registeredRow(feed) {
    var wrap = element('article', 'registered-row');
    var head = element('div', 'registered-head');
    head.appendChild(element('strong', 'registered-name', feed.name || '이름 없는 피드'));
    var badges = element('div', 'registered-badges');
    if (feed.official === true) badges.appendChild(statusBadge('공식', 'badge official'));
    if (feed.domestic === true) badges.appendChild(statusBadge('국내', 'badge alt'));
    if (feed.aiAllowed) badges.appendChild(statusBadge('Solar 요약 대상', 'badge ok'));
    head.appendChild(badges);
    wrap.appendChild(head);
    wrap.appendChild(element('p', 'registered-meta', feed.topic || '직접 등록'));

    var urlRow = element('p', 'registered-url');
    urlRow.appendChild(link(feed.url || '주소 없음', feed.url || '', 'mono'));
    wrap.appendChild(urlRow);

    if (feed.keyword) {
      wrap.appendChild(element('p', 'registered-keyword', '키워드: ' + feed.keyword));
    }
    if (feed.proof) {
      var proof = element('p', 'registered-proof');
      proof.appendChild(document.createTextNode('근거 사이트 '));
      if (safeHttpUrl(feed.proof)) proof.appendChild(link(feed.proof, feed.proof, 'mono'));
      else proof.appendChild(document.createTextNode(String(feed.proof)));
      wrap.appendChild(proof);
    }

    var actions = element('div', 'registered-actions');
    var remove = element('button', 'ghost small', '삭제');
    remove.type = 'button';
    remove.dataset.id = String(feed.id || '');
    remove.addEventListener('click', function () { removeFeed(feed, remove); });
    actions.appendChild(remove);
    wrap.appendChild(actions);
    return wrap;
  }

  async function addFeed(index) {
    var entry = window.__sourceEntries && window.__sourceEntries[index];
    if (!entry || !entry.data) {
      setStatus(searchStatus, '저장할 미리보기가 없어요. 다시 확인해 주세요.', 'error');
      return;
    }
    if (entry.saving || entry.data.duplicate || !hasRelatedEntry(entry)) return;
    entry.saving = true;
    var seq = searchSeq;
    var feed = entry.data.feed || {};
    var url = feed.url || entry.candidate.url || '';
    var keyword = entry.keyword || '';
    var button = document.querySelector('#search-results button[data-index="' + index + '"]');
    if (button) setBusy(button, true, '저장 중...');
    setStatus(searchStatus, '저장하는 중...', 'busy');
    try {
      var saved = await postJson('/api/sources/add', {
        url: url,
        keyword: keyword,
        official: feed.official === true
      });
      if (seq === searchSeq) {
        entry.data.duplicate = true;
        entry.data.savedKeyword = saved.duplicate ? saved.savedKeyword : keyword;
        entry.data.enabled = saved.enabled;
        renderSearchResults(window.__sourceEntries, window.__sourceEntries.length, keyword);
        setStatus(searchStatus, saved.duplicate ? '이미 등록된 출처예요.' : '저장했어요. 다음 브리핑부터 반영돼요.', 'ok');
      }
      await loadRegistered();
    } catch (error) {
      if (seq !== searchSeq) return;
      setStatus(searchStatus, (error && error.message) || '저장하지 못했어요. 잠시 후 다시 시도해 주세요.', 'error');
      setBusy(document.querySelector('#search-results button[data-index="' + index + '"]'), false);
    } finally {
      entry.saving = false;
    }
  }

  async function addDirectFeed(button) {
    if (savingDirect) return;
    var url = button.dataset.url || '';
    var keyword = button.dataset.keyword || '';
    if (!url) {
      setStatus(addStatus, '저장할 주소가 없어요. 미리보기를 다시 실행해 주세요.', 'error');
      return;
    }
    var urlCheck = validateFeedUrl(url);
    if (!urlCheck.ok || urlCheck.url !== url) {
      setStatus(addStatus, '저장할 주소가 유효하지 않아요. 미리보기를 다시 실행해 주세요.', 'error');
      return;
    }
    if (urlInput && urlInput.value.trim() !== url) {
      setStatus(addStatus, '주소가 미리보기와 달라서 저장하지 않았어요. 미리보기를 다시 실행해 주세요.', 'error');
      return;
    }
    savingDirect = true;
    setBusy(button, true, '저장 중...');
    setStatus(addStatus, '저장하는 중...', 'busy');
    try {
      var saved = await postJson('/api/sources/add', {
        url: urlCheck.url,
        keyword: keyword,
        official: false
      });
      if (saved && saved.duplicate) {
        setStatus(addStatus, '이미 등록된 피드예요.', 'error');
        button.disabled = true;
        button.textContent = '이미 등록됨';
        return;
      }
      setStatus(addStatus, '저장했어요. 오늘 브리핑은 그대로 두고 다음 브리핑부터 반영돼요.', 'ok');
      button.disabled = true;
      button.textContent = '저장됨';
      await loadRegistered();
    } catch (error) {
      setStatus(addStatus, (error && error.message) || '저장하지 못했어요. 잠시 후 다시 시도해 주세요.', 'error');
      setBusy(button, false);
    } finally {
      savingDirect = false;
    }
  }

  async function removeFeed(feed, button) {
    var id = String(feed.id || '');
    if (!id) {
      setStatus(registeredStatus, '삭제할 출처 ID가 없어요.', 'error');
      return;
    }
    var ok = window.confirm((feed.name || '이 출처') + '를 추가 출처 목록에서 뺄까요? 기본 피드는 여기서 삭제되지 않아요.');
    if (!ok) return;
    setBusy(button, true, '삭제 중...');
    setStatus(registeredStatus, '삭제하는 중...', 'busy');
    try {
      var data = await postJson('/api/sources/remove', { id: id });
      if (!data || data.ok !== true) throw new Error('삭제하지 못했어요.');
      var entries = window.__sourceEntries;
      var old = entries.find(function (entry) {
        return entry.ok && entry.data.duplicate && !entry.data.baseFeed && entry.data.feed && entry.data.feed.url === feed.url;
      });
      if (old) {
        old.data.duplicate = false;
        renderSearchResults(entries, entries.length, old.keyword);
        setStatus(searchStatus, summarizeSearch(entries), '');
      }
      setStatus(registeredStatus, '삭제했어요.', 'ok');
      await loadRegistered();
    } catch (error) {
      setStatus(registeredStatus, (error && error.message) || '삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', 'error');
      setBusy(button, false);
    }
  }

  function activateTab(tab, focus) {
    var searchPanel = document.getElementById('panel-search');
    var addPanel = document.getElementById('panel-add');
    var searchTab = document.getElementById('tab-search');
    var addTab = document.getElementById('tab-add');
    if (!searchPanel || !addPanel || !searchTab || !addTab) return;
    activeTab = tab === 'add' ? 'add' : 'search';
    var isAdd = activeTab === 'add';
    searchPanel.hidden = isAdd;
    addPanel.hidden = !isAdd;
    searchTab.setAttribute('aria-selected', isAdd ? 'false' : 'true');
    addTab.setAttribute('aria-selected', isAdd ? 'true' : 'false');
    var target = isAdd ? '/sources#add' : '/sources';
    var current = location.pathname + location.search + location.hash;
    if (current !== target) {
      try {
        history.replaceState(null, '', target);
      } catch (error) {
        // The hash is only a convenience; failing to update it must not break the page.
      }
    }
    if (focus) (isAdd ? addTab : searchTab).focus();
  }

  function handleTabClick(event) {
    var button = event.currentTarget;
    if (!button || !button.dataset.tab) return;
    activateTab(button.dataset.tab, true);
  }

  var keywordInput = document.getElementById('keyword');
  var keywordChoices = document.getElementById('keyword-choices');
  var urlInput = document.getElementById('feed-url');
  var keywordInputDirect = document.getElementById('feed-keyword');
  var searchForm = document.getElementById('search-form');
  var addForm = document.getElementById('add-form');
  var searchButton = document.getElementById('search-button');
  var previewButton = document.getElementById('preview-button');
  var searchStatus = document.getElementById('search-status');
  var addStatus = document.getElementById('add-status');
  var registeredStatus = document.getElementById('registered-status');
  var registeredList = document.getElementById('registered-list');

  var searchSeq = 0;
  var addSeq = 0;
  var searchController = null;
  var addController = null;
  var activeTab = 'search';
  var registered = [];
  var savingDirect = false;

  window.__sourceEntries = [];

  if (searchForm) {
    searchForm.addEventListener('submit', function (event) {
      event.preventDefault();
      beginSearch();
    });
  }

  if (addForm) {
    addForm.addEventListener('submit', function (event) {
      event.preventDefault();
      previewDirect();
    });
  }

  var tabs = document.querySelectorAll('.tab');
  for (var index = 0; index < tabs.length; index += 1) {
    tabs[index].addEventListener('click', handleTabClick);
  }

  var reloadButton = document.getElementById('reload-button');
  if (reloadButton) {
    reloadButton.addEventListener('click', function () {
      loadRegistered();
    });
  }

  if (urlInput) {
    urlInput.addEventListener('input', function () {
      addSeq += 1;
      if (addController) {
        addController.abort();
        addController = null;
      }
      var result = document.getElementById('preview-result');
      if (result) {
        result.replaceChildren();
        result.hidden = true;
      }
      setBusy(previewButton, false);
      if (addStatus) setStatus(addStatus, '주소가 바뀌었어요. 미리보기를 다시 실행해 주세요.', '');
    });
  }
  if (keywordInputDirect) {
    keywordInputDirect.addEventListener('input', function () {
      addSeq += 1;
      if (addController) {
        addController.abort();
        addController = null;
      }
      var result = document.getElementById('preview-result');
      if (result) {
        result.replaceChildren();
        result.hidden = true;
      }
      setBusy(previewButton, false);
      if (addStatus) setStatus(addStatus, '키워드가 바뀌었어요. 미리보기를 다시 실행해 주세요.', '');
    });
  }
  if (keywordInput) {
    keywordInput.addEventListener('input', function () {
      keywordChoices.replaceChildren();
      searchSeq += 1;
      if (searchController) {
        searchController.abort();
        searchController = null;
      }
      window.__sourceEntries = [];
      var container = document.getElementById('search-results');
      if (container) container.replaceChildren();
      setBusy(searchButton, false);
      if (searchStatus) setStatus(searchStatus, '검색어가 바뀌었어요. 다시 검색해 주세요.', '');
    });
  }

  async function previewDirect() {
    if (!addForm) return;
    var urlCheck = validateFeedUrl(urlInput.value);
    if (!urlCheck.ok) {
      setStatus(addStatus, urlCheck.error, 'error');
      urlInput.focus();
      return;
    }
    var keyword = validateKeyword(keywordInputDirect.value, false);
    if (!keyword.ok) {
      setStatus(addStatus, keyword.error, 'error');
      keywordInputDirect.focus();
      return;
    }
    if (addController) addController.abort();
    var controller = new AbortController();
    addController = controller;
    var seq = ++addSeq;
    setBusy(previewButton, true, '미리보기 중...');
    setStatus(addStatus, '피드를 확인하고 있어요...', 'busy');
    var result = document.getElementById('preview-result');
    if (result) result.replaceChildren();

    try {
      var data = await postJson('/api/sources/preview', {
        url: urlCheck.url,
        keyword: keyword.value,
        official: false
      }, controller.signal);
      if (seq !== addSeq) return;
      var feed = data.feed || {};
      if (feed.url !== urlCheck.url) {
        setStatus(addStatus, '미리보기 주소가 요청과 달라서 중단했어요. 다시 확인해 주세요.', 'error');
        if (result) {
          result.replaceChildren();
          result.hidden = true;
        }
        return;
      }
      renderPreviewResult(data, keyword.value);
      if (result) result.hidden = false;
      var duplicate = Boolean(data.duplicate);
      if (duplicate) {
        setStatus(addStatus, '이미 등록된 피드예요. 목록에서 확인해 주세요.', 'error');
      } else if ((Number(data.matched) || 0) <= 0 || !Array.isArray(data.items) || data.items.length === 0) {
        setStatus(addStatus, '관심어와 맞는 글이 확인되지 않아 추가하지 않았어요.', 'error');
      } else {
        setStatus(addStatus, '미리보기를 확인했어요. 내용을 보고 저장해 주세요.', 'ok');
      }
    } catch (error) {
      if (seq !== addSeq) return;
      if (error && error.name === 'AbortError') return;
      setStatus(addStatus, (error && error.message) || '미리보기에 실패했어요. 잠시 후 다시 시도해 주세요.', 'error');
      if (result) result.replaceChildren();
    } finally {
      if (seq === addSeq) setBusy(previewButton, false);
    }
  }

  function renderPreviewResult(data, keyword) {
    var result = document.getElementById('preview-result');
    if (!result) return;
    result.replaceChildren();
    var feed = data.feed || {};
    var items = Array.isArray(data.items) ? data.items : [];
    var count = Number(data.count) || 0;
    var matched = Number(data.matched) || 0;
    var recent = Number(data.recent) || 0;
    var duplicate = Boolean(data.duplicate);
    var name = feed.name || '직접 등록 피드';
    var url = feed.url || '';

    var head = element('div', 'result-head');
    head.appendChild(element('strong', 'result-title', name));
    head.appendChild(statusBadge(duplicate ? '이미 등록됨' : '미리보기', duplicate ? 'badge warn' : 'badge ok'));
    result.appendChild(head);

    result.appendChild(element('p', 'result-meta', '전체 ' + count + '개 · 주제 일치 ' + matched + '개 · 최근 24시간 ' + recent + '개'));
    if (feed.proof) {
      var proofRow = element('p', 'result-proof');
      proofRow.appendChild(document.createTextNode('근거 사이트 '));
      if (safeHttpUrl(feed.proof)) proofRow.appendChild(link(feed.proof, feed.proof, 'mono'));
      else proofRow.appendChild(document.createTextNode(String(feed.proof)));
      result.appendChild(proofRow);
    }

    if (duplicate) {
      result.appendChild(element('p', 'notice', '이미 등록된 피드예요. 같은 주소는 다시 추가되지 않아요.'));
      return;
    }
    if (matched <= 0 || items.length === 0) {
      result.appendChild(element('p', 'notice', '관심어와 맞는 글이 확인되지 않아 추천하지 않아요.'));
      return;
    }

    var list = element('ul', 'result-items');
    for (var index = 0; index < items.slice(0, 3).length; index += 1) {
      var item = items[index];
      var row = element('li', 'result-item-row');
      var title = element('p', 'result-item-title');
      if (item.url && safeHttpUrl(item.url)) {
        title.appendChild(link(item.title || '원문', item.url, 'item-link'));
      } else {
        title.appendChild(document.createTextNode(item.title || '제목 없음'));
      }
      row.appendChild(title);
      row.appendChild(element('p', 'result-item-meta', item.undated ? '날짜 없음' : dateLabel(item.publishedAt)));
      list.appendChild(row);
    }
    result.appendChild(list);

    if (recent <= 0) {
      result.appendChild(element('p', 'notice subtle', '최근 24시간 글은 0개예요. 더 오래된 일치 글이 있을 수 있어요.'));
    }

    var actions = element('div', 'result-actions');
    var save = element('button', 'primary small', '이 출처 저장');
    save.type = 'button';
    save.dataset.url = url;
    save.dataset.keyword = keyword;
    save.addEventListener('click', function () { addDirectFeed(save); });
    actions.appendChild(save);
    if (feed.proof && safeHttpUrl(feed.proof)) {
      actions.appendChild(link('근거 사이트 열기', feed.proof, 'ghost small'));
    }
    result.appendChild(actions);
  }

  var initialTab = window.location.hash === '#add' || window.location.hash === '#direct' ? 'add' : 'search';
  activateTab(initialTab, false);
  loadRegistered();
})();
</script>
</body>
</html>`;
}

export function sourcePage() {
  const nonce = randomNonce();
  return htmlResponse(renderSourcesPage(nonce), nonce);
}

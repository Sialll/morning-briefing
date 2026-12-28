// Preferences for the morning briefing Worker.
// The parent Worker calls preferencesRoute() after Basic auth; this module
// handles only /settings and never rewrites an already finalized report.

const PREFS_KEY = "preferences";
const DEFAULT_KEYWORDS = ["우주", "최신 기술", "AI", "지진"];
const MAX_KEYWORDS = 12;
const MAX_KEYWORD_LENGTH = 40;
const MAX_KEYWORDS_TEXT = MAX_KEYWORDS * MAX_KEYWORD_LENGTH + (MAX_KEYWORDS - 1) * ", ".length;
const MAX_FORM_BYTES = 64 * 1024;
const EARTHQUAKE_MAGNITUDE = 4.5;

// Canonical labels are also the labels used when grouping the daily edition.
const ALIASES = new Map([
  ["AI", ["인공지능", "artificial intelligence"]],
  ["우주", ["space"]],
  ["최신 기술", ["기술", "기술 동향", "latest technology", "latest tech", "technology", "tech"]],
  ["지진", ["earthquake", "earthquakes"]],
  ["반도체", ["semiconductor", "semiconductors"]],
  ["바이오 신약", ["바이오 의약품", "biopharmaceuticals", "biopharmaceutical"]],
  ["정책", ["policy"]],
]);
const CANONICAL = new Map();
for (const [topic, aliases] of ALIASES) {
  for (const name of [topic, ...aliases]) CANONICAL.set(name.toLowerCase().replace(/\s+/g, ""), topic);
}

const cleanKeyword = raw => raw.trim().replace(/\s+/g, " ");

export function canonicalKeyword(raw) {
  const value = cleanKeyword(raw);
  const key = value.toLowerCase().replace(/\s+/g, "");
  // Only strip news phrasing for known topics. Keep custom phrases intact.
  return CANONICAL.get(key)
    || CANONICAL.get(key.replace(/(?:최신)?(?:뉴스|소식|동향|정보|news)$/, "").replace(/^(?:최신|latest)/, ""))
    || value;
}

// Compile once. English acronyms must match whole words even in bilingual headlines.
// A ministry name, "이번 달" and a generic budget "규모" are not topic evidence.
const TOPIC_PATTERNS = new Map([
  ["AI", /인공\s*지능|머신\s*러닝|딥\s*러닝|신경망|언어\s*모델|생성형\s*(?:AI|인공지능)|\b(?:ai|llms?|chatgpt|machine learning|deep learning|artificial intelligence|neural networks?|large language models?)\b/i],
  ["우주", /우주|위성|달\s*(?:탐사|착륙|궤도)|화성\s*(?:탐사|표면|착륙|궤도)|로버|로켓|탐사선|\b(?:space|spacecraft|satellites?|moon|lunar|mars|rockets?|orbit|telescopes?)\b/i],
  ["지진", /지진|단층|쓰나미|여진|\b(?:earthquakes?|seismic|tremors?|tsunamis?|aftershocks?)\b/i],
  ["반도체", /반도체|\bsemiconductors?\b/i],
  ["바이오 신약", /바이오\s*(?:신약|의약품)|신약|\b(?:new drugs?|biopharmaceuticals?|biologics?)\b/i],
  ["정책", /정책|\bpolic(?:y|ies)\b/i],
  ["최신 기술", /기술|반도체|로봇|배터리|공학|양자\s*(?:컴퓨팅|컴퓨터|통신|기술)|칩|\b(?:technology|technologies|tech|5g|6g|engineering|semiconductors?|chips?|batter(?:y|ies)|robots?|robotics|quantum)\b/i],
]);
const ORGANIZATION_ONLY = /과학기술정보통신부|한국과학기술(?:연구)?원|한국항공우주연구원|유럽우주국|우주항공청|(?:Massachusetts Institute of Technology|Department of (?:Electrical )?Engineering|engineering teams?)\b/gi;
const DEDICATED = new Set(["nasa", "mit-ai", "esa-social", "ai2-social"]);
const compiledInterests = new WeakMap();

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function defaultPrefs() {
  return { keywords: [...DEFAULT_KEYWORDS], disabled: [] };
}

function normalizeKeywords(values, { preserve = false } = {}) {
  if (!Array.isArray(values)) return null;
  const unique = new Map();
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const part of value.split(/[\n,，、]/)) {
      // Preserve literal search words for readers. Official topic matching
      // and administrative preferences still use the canonical aliases.
      const keyword = preserve ? cleanKeyword(part) : canonicalKeyword(part);
      const key = keyword.toLowerCase();
      if (keyword && !unique.has(key)) unique.set(key, keyword);
    }
  }
  return [...unique.values()];
}

function normalizeDisabled(values) {
  if (!Array.isArray(values)) return null;
  const seen = new Set();
  const result = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const clean = value.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

function normalizeStoredPrefs(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (!Array.isArray(parsed.keywords) || !Array.isArray(parsed.disabled)) return null;
  const keywords = normalizeKeywords(parsed.keywords);
  const disabled = normalizeDisabled(parsed.disabled);
  if (!keywords || !disabled) return null;
  return { keywords, disabled, ...(parsed.autoSearch === true ? { autoSearch: true } : {}) };
}

function enabledFromDisabled(disabled, catalog) {
  const disabledSet = new Set(disabled);
  return catalog.filter((source) => !disabledSet.has(source.id)).map((source) => source.id);
}

function disabledFromEnabled(enabled, catalog) {
  const enabledSet = new Set(enabled);
  return catalog.filter((source) => !enabledSet.has(source.id)).map((source) => source.id);
}

const PREFS_LOAD_ERROR = "설정을 읽을 수 없어요. 잠시 후 다시 시도해 주세요.";

export async function loadPrefs(db) {
  if (!db || typeof db.prepare !== "function") throw new Error(PREFS_LOAD_ERROR);

  let row;
  try {
    row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(PREFS_KEY).first();
  } catch {
    throw new Error(PREFS_LOAD_ERROR);
  }

  if (!row) return defaultPrefs();
  if (typeof row.value !== "string" || !row.value) throw new Error(PREFS_LOAD_ERROR);

  let parsed;
  try {
    parsed = JSON.parse(row.value);
  } catch {
    throw new Error(PREFS_LOAD_ERROR);
  }

  const prefs = normalizeStoredPrefs(parsed);
  if (!prefs) throw new Error(PREFS_LOAD_ERROR);
  return prefs;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileInterests(values) {
  const cached = compiledInterests.get(values);
  if (cached && values.length === cached.input.length && values.every((v, i) => v === cached.input[i])) {
    return cached.topics;
  }
  const topics = normalizeKeywords(values).map(keyword => {
    const pattern = TOPIC_PATTERNS.get(keyword);
    if (pattern) return { keyword, pattern, predefined: true };
    const literal = escapeRegExp(keyword).replace(/ /g, "\\s+");
    const prefix = /^[a-z0-9]/i.test(keyword) ? "\\b" : "";
    const suffix = /[a-z0-9]$/i.test(keyword) ? "\\b" : "";
    return { keyword, pattern: new RegExp(prefix + literal + suffix, "i"), predefined: false };
  });
  // Specific interests such as 반도체 and AI take precedence over 최신 기술.
  topics.sort((a, b) => Number(a.keyword === "최신 기술") - Number(b.keyword === "최신 기술"));
  compiledInterests.set(values, { input: values.slice(), topics });
  return topics;
}

function topicIn(value, topics) {
  if (!value) return "";
  const masked = value.replace(ORGANIZATION_ONLY, " ");
  for (const {keyword, pattern, predefined} of topics) {
    if (pattern.test(predefined ? masked : value)) return keyword;
  }
  return "";
}

function maximumMagnitude(text) {
  const patterns = [
    /\bm\s*(\d+(?:\.\d+)?)\b/gi,
    /magnitude\s*(\d+(?:\.\d+)?)/gi,
    /(\d+(?:\.\d+)?)\s*magnitude/gi,
  ];
  let maximum = 0;
  for (const pattern of patterns) {
    for (const match of String(text).matchAll(pattern)) {
      maximum = Math.max(maximum, Number(match[1]));
    }
  }
  return maximum;
}

function isUsgsEarthquakeFeed(feed) {
  const id = String(feed?.id || "");
  const url = String(feed?.url || "");
  const name = String(feed?.name || "");
  return id === "usgs-earthquake"
    || /earthquake\.usgs\.gov/i.test(url)
    || (/usgs/i.test(name) && /earthquake|지진/i.test(`${name} ${feed?.topic || ""}`));
}

export function matchedInterestTopic(prefs, feed, title, text) {
  if (!Array.isArray(prefs?.keywords) || !prefs.keywords.length) return "";
  if (Array.isArray(prefs.disabled) && prefs.disabled.includes(String(feed?.id))) return "";
  const heading = String(title ?? "").trim();
  const body = String(text ?? "").trim();
  if (!heading && !body) return "";
  const topics = compileInterests(prefs.keywords);

  if (isUsgsEarthquakeFeed(feed) && topics.some(t => t.keyword === "지진")) {
    const magnitude = maximumMagnitude(heading + "\n" + body);
    return magnitude > 0 && magnitude < EARTHQUAKE_MAGNITUDE ? "" : "지진";
  }

  const found = topicIn(heading, topics) || topicIn(body, topics);
  if (found) return found;
  if (DEDICATED.has(feed?.id) && Array.isArray(feed.tags)) {
    return topics.find(t => feed.tags.includes(t.keyword))?.keyword || "";
  }
  return "";
}

export function matchesInterest(prefs, feed, title, text) {
  return Boolean(matchedInterestTopic(prefs, feed, title, text));
}

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function baseHeaders(extra = {}) {
  return {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...extra,
  };
}

function headersForHtml(nonce) {
  return baseHeaders({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'none'; img-src 'none'; font-src 'none'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  });
}

function htmlResponse(body, nonce, status = 200) {
  return new Response(body, { status, headers: headersForHtml(nonce) });
}

function emptyResponse(status, extra = {}) {
  return new Response(null, { status, headers: baseHeaders(extra) });
}

function renderPage({ catalog, enabled, keywordsValue, saved, error, nonce, autoSearch }) {
  const enabledSet = new Set(enabled);
  const sourceCards = catalog.map((source) => {
    const checked = enabledSet.has(source.id) ? " checked" : "";
    const ai = source.aiAllowed === true;
    return `<label class="source">
      <input type="checkbox" name="enabled" value="${escapeHtml(source.id)}"${checked}>
      <span class="source-main">
        <span class="source-name">${escapeHtml(source.name)}</span>
        <span class="source-meta">${escapeHtml(source.topic || "")}</span>
      </span>
      <span class="ai ${ai ? "on" : "off"}">AI 요약 ${ai ? "사용 가능" : "미지원"}</span>
    </label>`;
  }).join("");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>관심사 설정 · morning briefing</title>
<style nonce="${nonce}">
:root { color-scheme: light; --ink: #1b1f24; --muted: #5b6470; --line: #d8dde3; --bg: #f5f7fa; --card: #ffffff; --accent: #0b6bcb; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; line-height: 1.55; }
.page { max-width: 34rem; margin: 0 auto; padding: 1.25rem 1rem 3rem; }
.source { flex-wrap: wrap; }
.source-name, .source-meta { overflow-wrap: anywhere; }
@media (max-width: 420px) { .page { padding: 1rem .85rem 2.5rem; } h1 { font-size: 1.35rem; } .source { flex-wrap: wrap; } .source-main { flex: 1 1 100%; } .ai { margin-left: 1.7rem; } }
header h1 { font-size: 1.5rem; margin: .25rem 0 .5rem; }
.eyebrow { color: var(--accent); font-weight: 700; font-size: .8rem; letter-spacing: .04em; margin: 0; }
.lead { color: var(--muted); margin: 0 0 1rem; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 1rem; margin: 0 0 .9rem; }
.card h2 { font-size: 1.05rem; margin: 0 0 .5rem; }
label { display: block; font-weight: 600; margin: 0 0 .4rem; }
input[type=text] { width: 100%; padding: .7rem .8rem; border: 1px solid var(--line); border-radius: 10px; font: inherit; }
.hint { color: var(--muted); font-size: .85rem; margin: .45rem 0 0; }
fieldset { border: 0; padding: 0; margin: 0; }
legend { font-weight: 600; padding: 0 0 .4rem; }
.sources { display: grid; gap: .5rem; }
.source { display: flex; align-items: flex-start; gap: .6rem; border: 1px solid var(--line); border-radius: 10px; padding: .6rem .7rem; font-weight: 400; }
.source input { margin-top: .25rem; width: 1.1rem; height: 1.1rem; flex: none; }
.source-main { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.source-name { font-weight: 600; }
.source-meta { color: var(--muted); font-size: .8rem; }
.ai { flex: none; font-size: .72rem; border-radius: 999px; padding: .15rem .45rem; white-space: nowrap; }
.ai.on { background: #e6f4ea; color: #17603a; }
.ai.off { background: #f1f2f4; color: #5b6470; }
ul { margin: .25rem 0 0; padding-left: 1.1rem; }
li { margin: .25rem 0; }
.notice { border-radius: 10px; padding: .7rem .8rem; margin: 0 0 .9rem; background: #e6f4ea; color: #17603a; }
.notice.error { background: #fdecea; color: #8a1f1a; }
.actions { display: flex; flex-direction: column; gap: .6rem; }
button { width: 100%; padding: .85rem; border: 0; border-radius: 10px; background: var(--accent); color: #fff; font: inherit; font-weight: 700; }
.back { text-align: center; color: var(--accent); text-decoration: none; }
.source-entry { display: block; text-align: center; padding: .8rem; border: 1px solid var(--line); border-radius: 10px; color: var(--accent); text-decoration: none; font-weight: 700; }
.source-entry:hover { border-color: var(--accent); }
</style>
</head>
<body>
<main class="page">
  <header>
    <p class="eyebrow">morning briefing</p>
    <h1>관심사 설정</h1>
    <a class="source-entry" href="/admin/now">키워드 수정 · 즉시 조회 →</a>
    <p class="lead">관심사와 출처를 고르면 다음 브리핑부터 반영돼요. '공식 출처 찾기 · RSS 등록'에서 공개 피드를 직접 추가할 수 있어요. 이미 확정된 오늘의 브리핑은 바뀌지 않아요.</p>
  </header>

  ${saved ? '<p class="notice" role="status">설정을 저장했어요. 다음 브리핑부터 반영돼요.</p>' : ""}
  ${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}

    <section class="card">
      <h2>공식 출처 추가</h2>
      <p class="hint">공식 기관을 검색하거나 공개 RSS/Atom 주소를 직접 등록할 수 있어요. 추가한 출처는 다음 브리핑부터 반영돼요.</p>
      <a class="source-entry" href="/sources">공식 출처 찾기 · RSS 등록</a>
    </section>

    <form method="post" action="/settings">
    <section class="card">
      <h2>관심사</h2>
      <label for="keywords">관심사를 쉼표로 구분해 입력하세요</label>
      <input id="keywords" name="keywords" type="text" inputmode="text" autocomplete="off" spellcheck="false" value="${escapeHtml(keywordsValue)}" placeholder="예: 우주, AI, 지진" maxlength="${MAX_KEYWORDS_TEXT}" required>
      <p class="hint">최대 12개, 각 40자까지 입력할 수 있어요. ‘AI 최신 소식’과 ‘인공지능’은 AI로 묶어요. 기본 출처의 글을 고르는 데 사용해요.</p>
      <label class="source"><input type="checkbox" name="autoSearch" value="1"${autoSearch ? " checked" : ""}><span>개인 브리핑에서 새 출처 자동 검색</span></label>
      <p class="hint">매일 아침 공식 기관, 국내 뉴스 RSS와 Google·Bing 뉴스에서 관심사를 검색해요. 검색어가 외부에 전달되며, 자동 검색 결과는 로그인 후 개인 화면에서만 볼 수 있어요. Solar 요약에는 사용하지 않아요.</p>
    </section>

    <section class="card">
      <h2>출처</h2>
      <p class="hint">선택한 출처는 이번 브리핑에 포함돼요. 선택을 해제하면 제외돼요. 추가한 출처는 그 출처에 설정된 키워드가 적용돼요. 키워드를 비우면 전체 글에서 골라요. 선정된 추가 출처의 글은 제목과 설명을 Solar로 보내 요약해요. AI 요약 여부는 읽기 전용 안내예요.</p>
      <fieldset>
        <legend>출처 선택/해제</legend>
        <div class="sources">
          ${sourceCards}
        </div>
      </fieldset>
    </section>

    <section class="card">
      <h2>추천 방식</h2>
      <ul>
        <li>제목과 본문에서 관심어나 관련어를 찾아요. 주제 전용 피드는 출처의 주제도 반영해요. 국내 출처는 외국 출처보다 앞에 배치해요.</li>
        <li>주제별 추천: 우주 → NASA·ESA, AI → MIT AI·Ai2, 최신 기술 → MIT Engineering·KAIST·과기정통부, 지진 → USGS.</li>
        <li>AI 요약이 지원되지 않는 출처(KAIST·과기정통부·행안부)는 제목과 원문 링크만 제공해요. 피드가 비었거나 형식이 다르면 그 출처만 건너뛰어요.</li>
      </ul>
    </section>

    <div class="actions">
      <button type="submit">설정 저장</button>
      <a class="back" href="/admin">브리핑 관리</a>
      <a class="back" href="/">공개 브리핑으로 돌아가기</a>
    </div>
  </form>
</main>
</body>
</html>`;
}

export function parseKeywordInput(raw, { preserve = false } = {}) {
  const parts = String(raw ?? "").split(/[\n,，、]/);
  if (parts.some(part => cleanKeyword(part).length > MAX_KEYWORD_LENGTH)) {
    return { ok: false, error: `관심사는 각 ${MAX_KEYWORD_LENGTH}자까지 입력할 수 있어요.` };
  }
  const keywords = normalizeKeywords(parts, { preserve });
  if (!keywords.length) return { ok: false, error: "관심사를 하나 이상 입력해 주세요." };
  if (keywords.length > MAX_KEYWORDS) return { ok: false, error: `관심사는 최대 ${MAX_KEYWORDS}개까지 저장할 수 있어요.` };
  if (keywords.join(", ").length > MAX_KEYWORDS_TEXT) {
    return { ok: false, error: "관심사 전체가 너무 길어요. 일부 관심사를 줄여 주세요." };
  }
  return { ok: true, keywords };
}

function kstDateKey(date = new Date()) {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function nextKstDateKey(date = new Date()) {
  const [year, month, day] = kstDateKey(date).split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

function isSameOriginRequest(request, env) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  try {
    const expected = new URL(env.APP_ORIGIN || "https://brief.aajoayo.com");
    return new URL(origin).origin === expected.origin;
  } catch {
    return false;
  }
}

export async function readTextLimited(request, maxBytes) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        const error = new Error("요청 본문이 너무 커요.");
        error.status = 413;
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function renderForm({ catalog, enabled, keywordsValue, saved, error, status = 200 }) {
  const nonce = randomNonce();
  const body = renderPage({ catalog, enabled, keywordsValue, saved, error, nonce });
  return htmlResponse(body, nonce, status);
}

function renderLoadError(nonce) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>설정을 불러오지 못했어요</title>
<style nonce="${nonce}">
:root { color-scheme: light; --ink: #1b1f24; --muted: #5b6470; --line: #d8dde3; --bg: #f5f7fa; --card: #ffffff; --warn: #8a1f1a; --warn-bg: #fdecea; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; line-height: 1.55; }
.page { max-width: 34rem; margin: 0 auto; padding: 2rem 1rem 3rem; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 1.25rem; }
h1 { font-size: 1.4rem; margin: 0 0 .75rem; }
p { margin: 0 0 .75rem; }
.notice { background: var(--warn-bg); color: var(--warn); border-radius: 10px; padding: .8rem .9rem; margin: 0 0 1rem; }
a { color: #0b6bcb; }
</style>
</head>
<body>
<main class="page">
  <div class="card">
    <h1>설정을 불러오지 못했어요</h1>
    <p class="notice">${escapeHtml(PREFS_LOAD_ERROR)} 브리핑 수집과 요약을 잠시 멈췄어요.</p>
    <p>설정을 초기화하거나 덮어쓰지 마세요. 문제가 계속되면 관리자에게 문의해 주세요.</p>
    <p><a href="/">← 브리핑으로 돌아가기</a></p>
  </div>
</main>
</body>
</html>`;
}

function enabledFromForm(form) {
  return form.getAll("enabled")
    .flatMap((value) => String(value).split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

// Both editors save the same settings. The quick editor retains disabled sources.
export async function savePrefs(db, keywords, disabled, autoSearch) {
  const savedAt = new Date().toISOString();
  const value = JSON.stringify({
    keywords, disabled, updatedAt: savedAt, effectiveFrom: nextKstDateKey(),
    ...(autoSearch ? { autoSearch: true } : {}),
  });
  await db.prepare(
    `INSERT INTO meta (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).bind(PREFS_KEY, value, savedAt).run();
}

export async function preferencesRoute(request, env, catalog) {
  const url = new URL(request.url);
  if (url.pathname !== "/settings") return emptyResponse(404);

  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "POST") {
    return emptyResponse(405, { allow: "GET, HEAD, POST" });
  }

  const sources = Array.isArray(catalog) ? catalog : [];
  const sourceIds = new Set(sources.map((source) => source.id));

  if (method === "POST") {
    if (!isSameOriginRequest(request, env)) return emptyResponse(403);

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_FORM_BYTES) return emptyResponse(413);

    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("application/x-www-form-urlencoded")) {
      return emptyResponse(415);
    }

    let body;
    try {
      body = await readTextLimited(request, MAX_FORM_BYTES);
    } catch (error) {
      return emptyResponse(error.status === 413 ? 413 : 400);
    }

    const form = new URLSearchParams(body);
    const rawKeywords = form.get("keywords") || "";
    const parsedKeywords = parseKeywordInput(rawKeywords);
    if (!parsedKeywords.ok) {
      return renderForm({
        catalog: sources,
        enabled: enabledFromForm(form),
        keywordsValue: rawKeywords,
        saved: false,
        error: parsedKeywords.error,
        status: 400,
      });
    }

    const enabled = enabledFromForm(form);
    if (enabled.length === 0) {
      return renderForm({
        catalog: sources,
        enabled: [],
        keywordsValue: rawKeywords,
        saved: false,
        error: "출처를 하나 이상 선택해 주세요.",
        status: 400,
      });
    }

    const invalid = enabled.filter((id) => !sourceIds.has(id));
    if (invalid.length > 0) {
      return renderForm({
        catalog: sources,
        enabled,
        keywordsValue: rawKeywords,
        saved: false,
        error: "알 수 없는 출처가 선택됐어요.",
        status: 400,
      });
    }

    const disabled = disabledFromEnabled(enabled, sources);
    try {
      await savePrefs(env.DB, parsedKeywords.keywords, disabled, form.get("autoSearch") === "1");
    } catch {
      return emptyResponse(500);
    }

    return emptyResponse(303, { location: "/settings?saved=1" });
  }

  let prefs;
  try {
    prefs = await loadPrefs(env.DB);
  } catch {
    if (method === "HEAD") return emptyResponse(503);
    const nonce = randomNonce();
    return htmlResponse(renderLoadError(nonce), nonce, 503);
  }

  const enabled = enabledFromDisabled(prefs.disabled, sources);
  const nonce = randomNonce();
  const body = renderPage({
    catalog: sources,
    enabled,
    keywordsValue: prefs.keywords.join(", "),
    autoSearch: prefs.autoSearch,
    saved: url.searchParams.get("saved") === "1",
    error: "",
    nonce,
  });

  if (method === "HEAD") return new Response(null, { status: 200, headers: headersForHtml(nonce) });
  return htmlResponse(body, nonce, 200);
}

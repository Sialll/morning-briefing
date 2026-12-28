import { sharedOfficial, selectedOfficial } from "./search-relay.js";
import { bulletinMatches } from "./news-catalog.js";
import { rankedSearch } from "./x-signals.js";
// Each reader searches public sources independently of paid summaries and publication.
import { canonicalKeyword, loadPrefs, savePrefs, parseKeywordInput, readTextLimited, matchedInterestTopic } from "./preferences.js";
import { isRejectedQuery, matchesTopic } from "./discovery.js";
import { isOfficialArticle, normalizePublicUrl } from "./public-feed.js";
import { xResult } from "./x-posts.js";
import { searchNews, validNewsKeyword } from "./news-search.js";

const DAY = 86400000;
const KST = 9 * 3600000;
const keyForDay = date => new Date(+date + KST).toISOString().slice(0, 10);
const json = (body, status = 200) => Response.json(body, {
  status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" },
});
const fail = (error, code = 400) => json({ ok: false, error }, code);
const allowed = keyword => !isRejectedQuery(keyword) && validNewsKeyword(keyword);
const keywordError = "검색할 주제만 입력해 주세요. 주소, 연락처, 인증 정보와 검색 연산자는 사용할 수 없어요.";

function displayItem(item) {
  let url;
  try { url = normalizePublicUrl(item.url); } catch { return null; }
  if (!item.title || !item.source || !Number.isFinite(Date.parse(item.publishedAt))) return null;
  const { title, source, publishedAt, provider } = item;
  return { title, source, publishedAt, url, ...(provider ? { provider } : {}) };
}

function distinct(items, limit = 15) {
  const rows = [], seen = new Set();
  for (const item of items) {
    const row = displayItem(item);
    if (!row || seen.has(row.url) || seen.has(row.title)) continue;
    seen.add(row.url);
    seen.add(row.title);
    rows.push(row);
    if (rows.length === limit) break;
  }
  return rows;
}

// Read at most one official feed per topic. Generic Seoul searches are not
// institution matches. Other registered feeds are already checked in D1.
async function freshOfficial(env, keyword, now, services) {
  const candidate = selectedOfficial(canonicalKeyword(keyword));
  if (!candidate) return [];
  const registration = env && await env.DB.prepare(
    "SELECT id, enabled FROM feeds WHERE url = ?"
  ).bind(candidate.url).first();
  if (registration && (!registration.enabled || (await loadPrefs(env.DB)).disabled.includes(registration.id))) return [];
  const feed = await sharedOfficial(services,canonicalKeyword(keyword));
  return feed.items.filter(item => {
    const age = +now - Date.parse(item.publishedAt);
    return !Number(item.undated) && age >= 0 && age < DAY && isOfficialArticle(item.url, candidate.url)
      && matchesTopic(keyword, candidate.terms, item);
  }).map(item => ({ ...item, source: candidate.name })).slice(0, 5);
}

export async function personalSearch(env, keyword, now = new Date(), {services=env, retry=false}={}) {
  if (!allowed(keyword)) return { keyword, items: [], status: "error" };
  // Public archive matching never accesses the administrator preferences.
  const local=services?.ISSUE_ARCHIVE==="1"
    ? await bulletinMatches(services.DB,keyword,now).catch(()=>null):null;
  if(!retry && local?.fresh && local.items.length>=3){
    return {keyword,status:"ok",items:local.items,indexAt:local.indexAt,mode:"archive",asOf:now.toISOString()};
  }
  const [official, news] = await Promise.all([
    freshOfficial(env,keyword,now,services).catch(()=>null),
    searchNews(keyword, now, 1+(Date.now()-now-60000)/DAY,services).catch(()=>({status:"error",items:[]})),
  ]);
  const useArchive=!!local&&(!retry||news.status==="error"||news.status==="partial");
  const items=distinct([...(official||[]),...news.items,...(useArchive?local.items:[])]);
  const warnings=[];
  if(official===null)warnings.push("공식 피드에 연결하지 못했어요.");
  if(news.status==="partial")warnings.push(news.warning||"일부 뉴스 검색에 실패했어요.");
  if(news.status==="error")warnings.push(useArchive?"검색 연결이 지연돼 미리 모은 국내 기사부터 보여드려요.":
    items.length?"뉴스 검색이 지연돼 공식 발표를 먼저 보여드려요.":"지금 뉴스 검색 서비스에 연결할 수 없어요.");
  const status=news.status==="error"&&!items.length?"error":warnings.length?"partial":items.length?"ok":"empty";
  const fromArchive=useArchive&&items.some(item=>item.provider==="국내 언론사 RSS");
  return {keyword,items,status,asOf:now.toISOString(),mode:fromArchive?
    items.every(item=>item.provider==="국내 언론사 RSS")?"archive":"combined":"live",
    ...(fromArchive?{indexAt:local.indexAt}:{}),...(news.retryAt?{retryAt:news.retryAt,retryProvider:news.retryProvider,reason:news.retryReason}:{}),
    ...(warnings.length?{warning:warnings.join(" ")}:{})};
}

async function registeredGroups(env, prefs, now, candidates) {
  const rows = await candidates(env, now, prefs);
  return prefs.keywords.map(keyword => {
    const query = { keywords: [keyword], disabled: prefs.disabled };
    const relevant = [];
    for (const row of rows) {
      if (row.topic === keyword || matchedInterestTopic(query, { id: row.sourceId, tags: row.tags }, row.title, row.text)) {
        relevant.push(row);
        if (relevant.length === 5) break;
      }
    }
    return { keyword, items: distinct(relevant, 5) };
  });
}

export async function personalApi(request, env, search, candidates, { classroom = false, posts = false } = {}) {
  if (request.method !== "POST") return fail("POST 요청을 사용해 주세요.", 405);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
    return fail("JSON 형식으로 보내 주세요.", 415);
  }
  let data;
  try {
    data = JSON.parse(await readTextLimited(request, 8192));
  } catch (e) { return fail("요청 내용을 확인해 주세요.", e.status === 413 ? 413 : 400); }
  const input = search ? data?.keyword : data?.keywords;
  if (typeof input !== "string" || (!search && typeof data?.save !== "boolean")) return fail("키워드를 확인해 주세요.");
  const parsed = parseKeywordInput(input, { preserve: classroom });
  if (!parsed.ok) return fail(parsed.error);
  if (!parsed.keywords.every(allowed)) return fail(keywordError);
  const daily = classroom && data.daily === true;
  const now = new Date();
  let cutoff = now;
  if (daily) {
    cutoff = morning(keyForDay(now));
    if (+now < +cutoff + 30 * 60000) cutoff = new Date(+cutoff - DAY);
    // A queue started just before publication may finish on the next
    // edition. Its children must retain the parent's exact cutoff date.
    if (search && data.day != null) {
      const previous = new Date(+cutoff - DAY);
      if (data.day === keyForDay(previous)) cutoff = previous;
      else if (data.day !== keyForDay(cutoff)) return fail("아침판을 다시 열어 주세요.");
    }
    if (search && data.asOf != null && data.asOf !== cutoff.toISOString()) {
      return fail("아침판 기준 시각이 바뀌었어요. 아침판을 다시 열어 주세요.");
    }
  } else if (search && data.asOf != null && data.retry !== true) {
    const instant = typeof data.asOf === "string" ? Date.parse(data.asOf) : NaN;
    if (!Number.isFinite(instant) || instant > +now + 5000 || instant < +now - 300000) {
      return fail("조회 기준 시각이 만료됐어요. 다시 조회해 주세요.");
    }
    cutoff = new Date(instant);
  }
  const asOf = cutoff.toISOString();
  if (search) {
    if (parsed.keywords.length !== 1) return fail("키워드 하나씩 검색해 주세요.");
    const result = posts && classroom ? await xResult(parsed.keywords[0],cutoff,env,data.retry===true)
      : await personalSearch(classroom ? null : env, parsed.keywords[0], cutoff,{services:env,retry:data.retry===true});
    const sorted = posts && classroom ? await rankedSearch(env,result,cutoff,now,{defer:data.deferReactions===true}).catch(()=>result) : result;
    return json({ ok: true, ...sorted,
      ...(daily ? { day: keyForDay(cutoff) } : {}) });
  }
  if (classroom) {
    const { keywords } = parsed;
    const rows = await candidates(env, cutoff).catch(() => null);
    const groups = keywords.map(keyword => {
      const query = { keywords: [keyword], disabled: [] };
      const matches = (rows || []).filter(row => matchedInterestTopic(query, {}, row.title, ""));
      return { keyword, items: distinct(matches, 5) };
    });
    return json({ ok: true, keywords, saved: false, groups, asOf, registeredUnavailable: !rows,
      ...(daily ? { day: keyForDay(cutoff) } : {}) });
  }
  try {
    const prefs = await loadPrefs(env.DB);
    const { keywords } = parsed;
    const groups = await registeredGroups(env, { ...prefs, keywords }, cutoff, candidates).catch(() => null);
    if (data.save) await savePrefs(env.DB, keywords, prefs.disabled, true);
    return json({ ok: true, keywords, saved: data.save, asOf, groups: groups || [], registeredUnavailable: !groups });
  } catch {
    return fail("등록한 출처와 설정을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.", 503);
  }
}

// One independent search per minute after regular collection and generation.
// Use two rotating day slots so yesterday is readable until 08:30. Only the
// private view reads these rows. No changes to feeds, reports, or Solar usage.
const editionPrefix = cutoff => "personal:" + (Math.floor(+cutoff / DAY) % 2) + ":";
const morning = day => new Date(day + "T08:00:00+09:00");
async function editionRows(db, cutoff) {
  const rows = await db.prepare("SELECT key, value FROM meta WHERE key LIKE ?")
    .bind(editionPrefix(cutoff) + "%").all();
  const pairs = new Map();
  for (const row of rows.results || []) {
    try {
      const entry = JSON.parse(row.value);
      if (entry.day === keyForDay(cutoff) && Array.isArray(entry.items)) pairs.set(entry.keyword, { ...entry, slot: row.key });
    } catch { /* One bad row must not prevent editing. */ }
  }
  return pairs;
}

export async function personalTick(env, now, catchUp = false) {
  // For a first save after 08:30, fill today's missing topics without changing
  // the public edition. Stop checking the providers after the initial window.
  if (catchUp) {
    const recent = await env.DB.prepare("SELECT 1 AS ok FROM meta WHERE key='preferences' AND updated_at >= ?")
      .bind(new Date(+now - 30 * 60000).toISOString()).first();
    if (!recent) return;
  }
  const prefs = await loadPrefs(env.DB);
  if (!prefs.autoSearch) return;
  const cutoff = morning(keyForDay(now));
  const rows = await editionRows(env.DB, cutoff);
  const topics = prefs.keywords.filter(allowed);
  // Complete all topics first, then retry transient errors in remaining slots.
  // Reordered topics must not overwrite a different topic's edition slot.
  const todo = [...topics.filter((k, i) => rows.get(k)?.slot !== editionPrefix(cutoff) + i),
    ...topics.filter(k => ["error", "partial"].includes(rows.get(k)?.status) && rows.get(k).attempts < 2)];
  await Promise.all([...new Set(todo)].slice(0, catchUp ? 2 : 1).map(async keyword => {
    const group = await personalSearch(env, keyword, cutoff);
    const previous = rows.get(keyword);
    if (previous?.items?.length && group.status !== "ok") {
      group.items = distinct([...group.items, ...previous.items]);
      group.status = "partial";
      group.warning ||= "다시 조회한 결과가 부족해 먼저 확인한 기사도 표시해요.";
    }
    const entry = { ...group, day: keyForDay(now), attempts: (previous?.attempts || 0) + 1 };
    await env.DB.prepare(
      "INSERT INTO meta(key, value, updated_at) VALUES(?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
    ).bind(editionPrefix(cutoff) + topics.indexOf(keyword), JSON.stringify(entry), now.toISOString()).run();
  }));
}

export async function personalEdition(env, prefs, now, candidates) {
  if (!prefs.autoSearch) return null;
  let cutoff = morning(keyForDay(now));
  if (+now < +cutoff + 1800000) cutoff = new Date(+cutoff - DAY);
  const rows = await editionRows(env.DB, cutoff);
  if (!prefs.keywords.some(k => rows.has(k))) return null;
  const registered = await registeredGroups(env, prefs, cutoff, candidates)
    .catch(() => prefs.keywords.map(keyword => ({ keyword, items: [] })));
  const groups = registered.map(({keyword, items}) => {
    const group = rows.get(keyword);
    const combined = distinct([...items, ...(group?.items || [])]);
    const status = !group || group.status === "error" ? (combined.length ? "partial" : "error")
      : group.status === "partial" ? "partial" : combined.length ? "ok" : group.status;
    return { keyword, items: combined, status, warning: group?.warning, asOf: cutoff.toISOString() };
  });
  return { day: keyForDay(cutoff), groups };
}

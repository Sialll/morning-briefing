// 추가(확장) 피드 API: 검색·미리보기·등록·삭제.
// 검색은 공개 피드와 기관 웹사이트, Wikidata만 사용한다. Solar 요약과 분리되어 있다.

import { loadPrefs, matchedInterestTopic } from "./preferences.js";
import { matchesTopic, officialCandidates, directTerms } from "./discovery.js";
import { institutionCandidates } from "./institutions.js";
import { isOfficialArticle, normalizePublicUrl, readPublicFeed } from "./public-feed.js";

const EXTRA_PREFIX = "ext-";
// Fifteen morning ticks handle two feeds each. Nine are built in.
export const MAX_EXTRAS = 21;
const MAX_KEYWORD_LENGTH = 40;
const MAX_URL_LENGTH = 1500;
const MAX_BODY_BYTES = 16 * 1024;
const RECENT_MS = 24 * 60 * 60 * 1000;
const OFFICIAL_HOME_TERM = "@official-home";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

function fail(status, message) {
  return jsonResponse({ ok: false, error: message }, status);
}

function cleanText(value, maxLength) {
  const text = String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(text).slice(0, maxLength).join("");
}

function normalizeKeyword(raw, required) {
  if (raw != null && typeof raw !== "string") return { ok: false, error: "관심어는 글자로 입력해 주세요." };
  const value = cleanText(raw, MAX_KEYWORD_LENGTH + 1);
  if (!value) {
    return required
      ? { ok: false, error: "관심어를 입력해 주세요." }
      : { ok: true, value: "" };
  }
  if (value.length > MAX_KEYWORD_LENGTH) {
    return { ok: false, error: "관심어는 40자까지 입력할 수 있어요." };
  }
  return { ok: true, value: value.slice(0, MAX_KEYWORD_LENGTH) };
}

function normalizeUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) throw new HttpError(400, "피드 주소를 입력해 주세요.");
  if (value.length > MAX_URL_LENGTH) throw new HttpError(400, "피드 주소가 너무 길어요.");
  try {
    return normalizePublicUrl(value);
  } catch (error) {
    throw new HttpError(400, String(error?.message || "올바른 https 피드 주소가 아니에요."));
  }
}

function canonicalKey(raw) {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if ((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443")) {
      url.port = "";
    }
    url.hash = "";
    const params = [...url.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    url.search = params.length ? `?${new URLSearchParams(params).toString()}` : "";
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.slice(0, -1);
    return url.toString();
  } catch {
    return "";
  }
}

function sameUrl(a, b) {
  const left = canonicalKey(a);
  const right = canonicalKey(b);
  return Boolean(left && right && left === right);
}

function normalizeTerms(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const terms = [];
  for (const entry of value) {
    const term = cleanText(entry, 200);
    if (!term || seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
  }
  return terms.slice(0, 48);
}

function hashString(value) {
  let hash = 0x811c9dc5;
  const text = String(value || "");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${hash >>> 0}-${text.length}`;
}

function newFeedId() {
  return `${EXTRA_PREFIX}${crypto.randomUUID()}`;
}

function isExtId(id) {
  return /^ext-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ""));
}

function findBaseFeed(baseCatalog, url) {
  const list = Array.isArray(baseCatalog) ? baseCatalog : [];
  const key = canonicalKey(url);
  if (!key) return null;
  return list.find((feed) => canonicalKey(feed?.url) === key) || null;
}

function findExtraFeed(feeds, url) {
  const key = canonicalKey(url);
  if (!key) return null;
  return (Array.isArray(feeds) ? feeds : []).find((feed) => canonicalKey(feed?.url) === key) || null;
}

function publicItem(item) {
  if (!item || typeof item !== "object") return null;
  const url = String(item.url || "");
  if (!/^https:\/\/[^\s]+$/.test(url)) return null;
  const publishedAt = String(item.publishedAt || "");
  const timestamp = Date.parse(publishedAt);
  return {
    title: String(item.title || "제목 없음").slice(0, 300),
    url,
    publishedAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : new Date().toISOString(),
    undated: item.undated === 1 || item.undated === true || item.undated === "1" ? 1 : 0,
  };
}

function evaluateItems(items, keyword, terms) {
  const effectiveTerms = normalizeTerms(terms);
  const hasScope = Boolean(keyword) || effectiveTerms.length > 0;
  const matched = [];
  for (const item of items) {
    if (!hasScope) {
      matched.push(item);
      continue;
    }
    if (matchesTopic(keyword, effectiveTerms, item)) matched.push(item);
  }
  return { matched, recent: countRecent(matched) };
}

function countRecent(matched) {
  const now = Date.now();
  return matched.filter((item) => {
    const timestamp = Date.parse(item.publishedAt);
    return !item.undated && timestamp >= now - RECENT_MS && timestamp <= now;
  }).length;
}

function buildFeed({ id, name, url, topic, keyword, domestic, official, proof, terms }) {
  return {
    id,
    name: cleanText(name, 160),
    url,
    topic: cleanText(topic, 200),
    tags: [cleanText(topic, 200)],
    aiAllowed: true,
    domestic: domestic === true,
    official: official === true,
    proof: cleanText(proof, 2048),
    terms: normalizeTerms(terms),
    keyword: cleanText(keyword, MAX_KEYWORD_LENGTH),
  };
}

async function readFeedItems(url, allowEmpty) {
  const feed = await readPublicFeed(url, { allowEmpty });
  const items = (Array.isArray(feed?.items) ? feed.items : [])
    .filter((item) => publicItem(item));
  if (!items.length && !allowEmpty) throw new HttpError(400, "피드에 읽을 수 있는 항목이 없어요.");
  return { feed, items };
}

async function duplicateResponse(url, keyword, existing, base) {
  const source = existing || base;
  if (!source) {
    return jsonResponse({ ok: false, error: "이미 등록된 피드예요." }, 409);
  }
  const feed = buildFeed({
    id: source.id,
    name: source.name,
    url,
    topic: keyword,
    keyword,
    domestic: source.domestic === true,
    official: source.official === true || existing?.official === true,
    proof: source.proof || source.url,
    terms: source.terms || [],
  });
  feed.aiAllowed = source.aiAllowed === true;
  return jsonResponse({
    ok: true,
    duplicate: true,
    feed,
    items: [],
    count: 0,
    matched: 0,
    recent: 0,
  });
}

// Match other built-in feeds against the same sample shown by the preview.
// Restrict the query to 15 indexed rows per feed, even for a large archive.
async function relatedBaseFeeds(db, catalog, candidates, keyword) {
  const missing = catalog.filter(feed => !candidates.some(c => sameUrl(c.url, feed.url)));
  if (!missing.length) return [];
  const query = { keywords: [keyword], disabled: [] };
  // Keep independent reads in one D1 batch. A single UNION across the
  // catalog can exceed D1's compound SELECT limit.
  const sql = `SELECT feed_id, url, title, text FROM posts
    WHERE feed_id=? ORDER BY published_at DESC, id DESC LIMIT 15`;
  let saved;
  try {
    saved = await db.batch(missing.map(feed => db.prepare(sql).bind(feed.id)));
  } catch {
    // An unavailable archive must not hide the public discovery results.
    return [];
  }
  const feeds = new Map(missing.map(feed => [feed.id, feed]));
  const matches = new Set();
  for (const row of saved.flatMap(result => result.results || [])) {
    const feed = feeds.get(row.feed_id);
    if (!feed || matches.has(feed.id) || !matchedInterestTopic(query, feed, row.title, row.text)) continue;
    try {
      if (isOfficialArticle(normalizePublicUrl(row.url), feed.url)) matches.add(feed.id);
    } catch { /* Ignore unpublishable links just as the preview does. */ }
  }
  return missing.filter(feed => matches.has(feed.id)).map(feed => ({
    name: feed.name, url: feed.url, proof: feed.url, domestic: feed.domestic, terms: directTerms(keyword)
  }));
}

async function registeredPreview(env, source, base, keyword, candidate) {
  const prefs = await loadPrefs(env.DB);
  const saved = await env.DB.prepare(
    `SELECT p.title, p.url, p.text, p.published_at AS publishedAt, p.undated, f.enabled
     FROM posts p JOIN feeds f ON f.id=p.feed_id
     WHERE p.feed_id=? ORDER BY p.published_at DESC, p.id DESC LIMIT 15`
  ).bind(source.id).all();
  const items = (saved.results || []).filter(item => {
    try {
      const url = normalizePublicUrl(item.url);
      return !candidate || isOfficialArticle(url, source.url);
    } catch { return false; }
  });
  const terms = candidate?.terms || directTerms(keyword);
  let { matched, recent } = evaluateItems(items, keyword, terms);
  if (base && keyword && !terms.includes(OFFICIAL_HOME_TERM)) {
    // Preview the requested topic, even when the actual subscription is off.
    const query = { keywords: [keyword], disabled: [] };
    matched = items.filter(item => matchedInterestTopic(query, base, item.title, item.text));
    recent = countRecent(matched);
  }
  const feed = buildFeed({
    ...source, official: Boolean(candidate || base || source.official),
    proof: candidate?.proof || source.proof || source.url, keyword, topic: keyword, terms
  });
  feed.aiAllowed = Boolean(source.aiAllowed);
  return jsonResponse({
    ok: true, duplicate: true, baseFeed: Boolean(base), feed,
    enabled: !prefs.disabled.includes(source.id) && saved.results?.[0]?.enabled !== 0,
    savedKeyword: base ? null : source.keyword || "",
    items: matched.slice(0, 3).map(publicItem), count: items.length, matched: matched.length, recent
  });
}

async function previewOrAdd(request, env, baseCatalog, existing, mode) {
  const body = await readJson(request);
  if (typeof body.url !== "string" || (body.official != null && typeof body.official !== "boolean")) {
    throw new HttpError(400, "피드 주소와 등록 방식을 확인해 주세요.");
  }
  const url = normalizeUrl(body.url);
  const keywordResult = normalizeKeyword(body?.keyword, body?.official === true);
  if (!keywordResult.ok) throw new HttpError(400, keywordResult.error);
  const keyword = keywordResult.value;
  const official = body?.official === true;

  if (keyword === OFFICIAL_HOME_TERM) {
    throw new HttpError(400, "예약된 검색어예요. 주제나 기관 이름을 입력해 주세요.");
  }

  const base = findBaseFeed(baseCatalog, url);
  const registered = findExtraFeed(existing, url);
  if (mode === "add" && (base || registered)) {
    return duplicateResponse(url, keyword, registered, base);
  }

  let candidate = null;
  if (official) {
    const known = officialCandidates(keyword);
    candidate = known.find((entry) => sameUrl(entry?.url, url)) || null;
    // These read-only previews use a fixed catalog URL, never an arbitrary website.
    if (!candidate && base && mode === "preview" && known.length) {
      candidate = { proof: base.url, terms: directTerms(keyword) };
    }
    if (!candidate) {
      const institutions = await institutionCandidates(keyword);
      candidate = institutions.find((entry) => sameUrl(entry?.url, url)) || null;
    }
    if (!candidate) {
      throw new HttpError(400, "공식 후보를 찾지 못했어요. 관심어를 확인해 주세요.");
    }
  }

  if (base || registered) {
    return registeredPreview(env, base || registered, base, keyword, candidate);
  }

  let read;
  try {
    read = await readFeedItems(url, official && mode === "preview");
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "피드를 읽지 못했어요. 주소나 연결을 확인해 주세요.");
  }

  if (official) {
    read.items = read.items.filter((item) => isOfficialArticle(item.url, url));
  }

  const terms = official ? candidate.terms : directTerms(keyword);
  const { matched, recent } = evaluateItems(read.items, keyword, terms);
  const matchedItems = matched.slice(0, 3).map(publicItem).filter(Boolean);

  const feed = buildFeed({
    id: mode === "add" ? newFeedId() : undefined,
    name: official
      ? candidate.name
      : directName(url, read.feed.title),
    url,
    topic: keyword,
    keyword,
    domestic: official ? candidate.domestic === true : isKoreanHost(url),
    official: official === true,
    proof: official ? candidate.proof : read.feed.finalUrl || url,
    terms,
  });

  const payload = {
    ok: true,
    duplicate: false,
    feed,
    items: matchedItems,
    count: read.items.length,
    matched: matched.length,
    recent,
  };

  if (mode !== "add") return jsonResponse(payload);

  if (matched.length === 0 || !matchedItems.length) {
    throw new HttpError(400, "관심어와 맞는 글이 확인되지 않아 추가하지 않았어요.");
  }

  const createdAt = new Date().toISOString();
  const collectedAt = createdAt;
  const meta = {
    id: feed.id,
    name: feed.name,
    url: feed.url,
    topic: feed.topic,
    keyword: feed.keyword,
    terms: feed.terms,
    domestic: feed.domestic,
    official: feed.official,
    proof: feed.proof,
  };
  const postStatements = read.items.map((item) => {
    const guid = String(item.guid || item.url || hashString(`${item.title}|${item.url}|${item.publishedAt}`)).slice(0, 500);
    return {
      sql: `INSERT INTO posts (feed_id, guid, url, title, text, published_at, collected_at, content_hash, undated)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM feeds WHERE id = ? AND created_at = ?)
            ON CONFLICT(feed_id, guid) DO NOTHING`,
      params: [
        feed.id,
        guid,
        item.url,
        item.title.slice(0, 300),
        String(item.text || item.description || "").slice(0, 4000),
        item.publishedAt,
        collectedAt,
        hashString(`${feed.id}|${guid}|${item.title}|${item.text || ""}|${item.publishedAt}`),
        item.undated ? 1 : 0,
        feed.id,
        createdAt,
      ],
    };
  });

  const statements = [
    {
      sql: `INSERT INTO feeds (id, name, topic, url, ai_allowed, enabled, created_at)
            SELECT ?, ?, ?, ?, 1, 1, ?
            WHERE NOT EXISTS (SELECT 1 FROM feeds WHERE url = ?)
              AND (SELECT COUNT(*) FROM feeds WHERE id LIKE 'ext-%') < ?`,
      params: [feed.id, feed.name, feed.topic, feed.url, createdAt, feed.url, MAX_EXTRAS],
    },
    {
      sql: `INSERT INTO meta (key, value, updated_at)
            SELECT ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM feeds WHERE id = ? AND created_at = ?)`,
      params: [`source:${feed.id}`, JSON.stringify(meta), createdAt, feed.id, createdAt],
    },
    ...postStatements,
    {
      sql: `UPDATE feeds
             SET last_status = 'ok', last_collected_at = ?, last_attempt_at = ?,
                 last_error = NULL, consecutive_failures = 0
             WHERE id = ? AND created_at = ?`,
      params: [collectedAt, collectedAt, feed.id, createdAt],
    },
  ];

  let results;
  try {
    results = await env.DB.batch(
      statements.map(({ sql, params }) => env.DB.prepare(sql).bind(...params))
    );
  } catch {
    throw new HttpError(500, "출처를 추가하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }

  if (!results || results[0]?.meta?.changes === 0) {
    const latest = await listExtraFeeds(env);
    const nowRegistered = findExtraFeed(latest, url);
    if (nowRegistered) return duplicateResponse(url, keyword, nowRegistered, null);
    throw new HttpError(409, `추가 출처 ${MAX_EXTRAS}개를 모두 사용 중이에요. 사용하지 않는 출처를 삭제한 뒤 다시 시도해 주세요.`);
  }

  payload.feed.id = feed.id;
  payload.feed.name = feed.name;
  payload.feed.url = feed.url;
  payload.feed.topic = feed.topic;
  payload.feed.keyword = feed.keyword;
  return jsonResponse(payload);
}

async function readJson(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    throw new HttpError(413, "요청 본문이 너무 커요.");
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "요청 본문이 너무 커요.");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "요청 본문을 해석할 수 없어요.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "JSON 객체 요청이어야 해요.");
  }
  return body;
}

function directName(url, channelTitle) {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    host = "";
  }
  const channel = cleanText(channelTitle, 120);
  if (!channel) return host || "직접 등록 피드";
  if (channel.toLowerCase() === host) return host;
  return `${host} · ${channel}`;
}

function isKoreanHost(url) {
  try {
    return new URL(url).hostname.toLowerCase().endsWith(".kr");
  } catch {
    return false;
  }
}

function listResponse(feeds) {
  return jsonResponse({ ok: true, feeds, limit: MAX_EXTRAS });
}

export async function listExtraFeeds(env) {
  if (!env?.DB) return [];
  const result = await env.DB.prepare(
    `SELECT f.id, f.name, f.topic, f.url, f.created_at, m.value AS meta
     FROM feeds f
     LEFT JOIN meta m ON m.key = 'source:' || f.id
     WHERE f.id LIKE 'ext-%'
     ORDER BY f.created_at ASC, f.id ASC`
  ).all();
  const rows = result?.results || [];
  return rows.map((row) => {
    let meta = {};
    try {
      meta = JSON.parse(row.meta || "{}");
    } catch {
      meta = {};
    }
    const keyword = cleanText(meta.keyword ?? "", MAX_KEYWORD_LENGTH);
    const terms = normalizeTerms(meta.terms);
    const fallbackTerms = keyword ? [keyword] : [];
    const topic = cleanText(meta.topic ?? keyword ?? "", 200);
    const name = cleanText(meta.name ?? row.name ?? "", 160);
    return {
      id: String(row.id),
      name: name || cleanText(row.name, 160),
      url: String(row.url || ""),
      topic,
      tags: [topic],
      aiAllowed: true,
      domestic: meta.domestic === true || Number(meta.domestic) === 1,
      official: meta.official === true || Number(meta.official) === 1,
      proof: cleanText(meta.proof ?? "", 2048),
      terms: terms.length ? terms : fallbackTerms,
      keyword,
    };
  });
}

export async function sourcesApi(request, env, baseCatalog) {
  const pathname = new URL(request.url).pathname;
  try {
    if (request.method === "GET" && pathname === "/api/sources") {
      return listResponse(await listExtraFeeds(env));
    }
    if (request.method === "POST" && pathname === "/api/sources/search") {
      const body = await readJson(request);
      const keywordResult = normalizeKeyword(body?.keyword, true);
      if (!keywordResult.ok) throw new HttpError(400, keywordResult.error);
      const keyword = keywordResult.value;
      const base = officialCandidates(keyword).filter((candidate) => {
        try {
          normalizePublicUrl(candidate?.url);
          return Array.isArray(candidate?.terms) && candidate.terms.length > 0;
        } catch {
          return false;
        }
      });
      const onlySeoul = base.length > 0 && base.every((candidate) => {
        try {
          return new URL(candidate.url).hostname.toLowerCase().endsWith("news.seoul.go.kr");
        } catch {
          return false;
        }
      });
      const institutionQuery = base.some((candidate) =>
        Array.isArray(candidate.terms) && candidate.terms.length === 1 && candidate.terms[0] === OFFICIAL_HOME_TERM
      );
      const institutions = (base.length === 0 || onlySeoul) && !institutionQuery
        ? await institutionCandidates(keyword).catch(() => [])
        : [];
      const candidates = onlySeoul && institutions.length ? [...institutions] : [...base, ...institutions];
      if (base.length && !institutionQuery && !institutions.length) {
        candidates.push(...await relatedBaseFeeds(env.DB, baseCatalog, candidates, keyword));
        candidates.sort((a, b) => Number(b.domestic) - Number(a.domestic));
      }
      const merged = [];
      const seen = new Set();
      for (const candidate of candidates) {
        if (!candidate || !candidate.url) continue;
        let url;
        try {
          url = normalizePublicUrl(candidate.url);
        } catch {
          continue;
        }
        const key = canonicalKey(url);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push({
          name: cleanText(candidate.name, 160),
          url,
          proof: String(candidate.proof || url).slice(0, 2048),
          domestic: candidate.domestic === true,
          terms: normalizeTerms(candidate.terms),
        });
        if (merged.length >= 12) break;
      }
      return jsonResponse({ ok: true, candidates: merged });
    }
    if (request.method === "POST" && (pathname === "/api/sources/preview" || pathname === "/api/sources/add")) {
      const existing = await listExtraFeeds(env);
      return await previewOrAdd(request, env, baseCatalog, existing, pathname === "/api/sources/add" ? "add" : "preview");
    }
    if (request.method === "POST" && pathname === "/api/sources/remove") {
      const body = await readJson(request);
      const id = String(body?.id || "").trim();
      if (!isExtId(id)) throw new HttpError(400, "추가한 출처만 삭제할 수 있어요.");
      const results = await env.DB.batch(
        [
          { sql: "DELETE FROM posts WHERE feed_id = ?", params: [id] },
          { sql: "DELETE FROM feeds WHERE id = ? AND id LIKE 'ext-%'", params: [id] },
          { sql: "DELETE FROM meta WHERE key = ?", params: [`source:${id}`] },
        ].map(({ sql, params }) => env.DB.prepare(sql).bind(...params))
      );
      if (!results || results[1]?.meta?.changes === 0) {
        throw new HttpError(404, "출처를 찾을 수 없어요.");
      }
      return jsonResponse({ ok: true });
    }
    if (request.method === "GET" && pathname.startsWith("/api/sources/")) {
      throw new HttpError(405, "지원하지 않는 요청이에요.");
    }
    throw new HttpError(404, "지원하지 않는 요청이에요.");
  } catch (error) {
    if (error instanceof HttpError) return fail(error.status, error.message);
    return fail(500, "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}

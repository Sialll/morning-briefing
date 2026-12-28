import { groupReactions } from "./x-signals.js";
import { publicIssues, retryPublicIndex } from "./issue-feed.js";
import { solarReader } from "./solar-reader.js";
import { editorialReason, SOLAR_MODEL, SOLAR_API_URL, SOLAR_STOP_DAY, SOLAR_MAX_SUMMARY, solarPayload, parseSolarResults, verifiedTranslation, eligibleArticle } from "./solar-editor.js";
import { shelfPage } from "./shelf.js";
import { alertsReader } from "./x-alerts.js";
import { naverReader } from "./naver-news.js";
import { naverReady } from "./search-relay.js";
import { personalApi, personalEdition } from "./personal.js";
import { nowPage } from "./now-page.js";
import { readerPage } from "./reader.js";
// Cloudflare Worker: morning briefing.
// Wrangler bundles this entry module with its siblings into one Worker.

import { parseFeedXml, readFeedBody } from "./feeds.js";
import { readTextLimited, loadPrefs, preferencesRoute, matchedInterestTopic } from "./preferences.js";
import { sourcePage } from "./source-page.js";
import { listExtraFeeds, sourcesApi } from "./sources.js";
import { isOfficialArticle, normalizePublicUrl, readPublicFeed } from "./public-feed.js";
import { matchesTopic } from "./discovery.js";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const EDITION_SIZE = 30;
const CUTOFF_HOUR = 8;
const VISIBLE_AFTER_MINUTES = 30;
const GENERATE_READY_MINUTES = 15;
const FEED_SLOT_MINUTES = 5;
const FETCH_TIMEOUT_MS = 5000;
const MAX_FEED_BYTES = 512 * 1024;
const MAX_ITEMS_PER_FEED = 100;
const MAX_TEXT_CHARS = 4000;
const MAX_TITLE_CHARS = 300;
const POSTS_RETENTION_DAYS = 14;
const REPORTS_RETENTION_DAYS = 90;
const JOBS_RETENTION_DAYS = 2;
const EDITION_VERSION = 1;

const CATALOG = [
  {
    id: "nasa",
    name: "NASA",
    topic: "우주 · 임무와 연구",
    url: "https://www.nasa.gov/feed/",
    tags: ["우주"],
    domestic: false,
    aiAllowed: true,
  },
  {
    id: "mit-ai",
    name: "MIT AI",
    topic: "AI · 인공지능 연구",
    url: "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml",
    tags: ["AI"],
    domestic: false,
    aiAllowed: true,
  },
  {
    id: "mit-engineering",
    name: "MIT Engineering",
    topic: "최신 기술 · 공학",
    url: "https://news.mit.edu/rss/school/engineering",
    tags: ["최신 기술"],
    domestic: false,
    aiAllowed: true,
  },
  {
    id: "esa-social",
    name: "ESA · Bluesky",
    topic: "우주 · 유럽우주국 공식 계정 게시물",
    url: "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss",
    tags: ["우주"],
    domestic: false,
    aiAllowed: true,
  },
  {
    id: "ai2-social",
    name: "Ai2 · Bluesky",
    topic: "AI · 앨런 인공지능 연구소 공식 계정 게시물",
    url: "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss",
    tags: ["AI"],
    domestic: false,
    aiAllowed: true,
  },
  {
    id: "usgs-earthquake",
    name: "USGS 지진 정보",
    topic: "지진",
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom",
    tags: ["지진"],
    domestic: false,
    aiAllowed: false,
  },
  {
    id: "kaist-ee",
    name: "KAIST 전기및전자공학부 연구성과",
    topic: "최신 기술 · 연구성과",
    url: "https://ee.kaist.ac.kr/research-achieve/feed/",
    tags: ["최신 기술"],
    domestic: true,
    aiAllowed: false,
  },
  {
    id: "msit-press",
    name: "과학기술정보통신부 보도자료",
    topic: "최신 기술 · 정책",
    url: "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94",
    tags: ["최신 기술"],
    domestic: true,
    aiAllowed: false,
  },
  {
    id: "mois-press",
    name: "행정안전부 보도자료",
    topic: "정책 · 보도자료",
    url: "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012",
    tags: ["정책"],
    domestic: true,
    aiAllowed: false,
  },
];

const EXTRA_FEED_PREFIX = "ext-";

function isExtraFeed(feed) {
  return Boolean(feed) && String(feed.id || "").startsWith(EXTRA_FEED_PREFIX);
}

function normalizeExtraFeed(row) {
  const id = String(row?.id || "");
  const name = String(row?.name || "").slice(0, 160);
  const topic = String(row?.topic || "").slice(0, 200);
  const keyword = row?.keyword == null ? "" : String(row.keyword).trim();
  const terms = Array.isArray(row?.terms)
    ? row.terms.map((term) => String(term)).slice(0, 48)
    : [];
  return {
    id,
    name,
    topic: keyword || name,
    url: String(row?.url || ""),
    tags: Array.isArray(row?.tags) && row.tags.length
      ? row.tags.map((tag) => String(tag))
      : [topic || name],
    domestic: row?.domestic === true || Number(row?.domestic) === 1,
    aiAllowed: true,
    official: row?.official === true || Number(row?.official) === 1,
    proof: row?.proof == null ? "" : String(row.proof),
    keyword,
    terms,
  };
}

async function dynamicCatalog(env) {
  const extras = await listExtraFeeds(env);
  const catalog = [...CATALOG];
  const seen = new Set(CATALOG.map((feed) => feed.id));
  for (const row of Array.isArray(extras) ? extras : []) {
    if (!row || !row.id || seen.has(row.id)) continue;
    const feed = normalizeExtraFeed(row);
    catalog.push(feed);
    seen.add(feed.id);
  }
  return catalog;
}

function extraItemUrlAllowed(rawUrl, feed) {
  if (isExtraFeed(feed) && feed.official) {
    return isOfficialArticle(rawUrl, feed.url);
  }
  if (isExtraFeed(feed)) {
    try {
      normalizePublicUrl(rawUrl);
      return true;
    } catch {
      return false;
    }
  }
  return isOwnHost(rawUrl, feed.url, feed.id);
}

function extraMatches(feed, title, text) {
  const keyword = String(feed.keyword || "").trim();
  const terms = Array.isArray(feed.terms) ? feed.terms : [];
  if (!keyword && terms.length === 0) return true;
  return matchesTopic(keyword, terms, { title, text });
}

function normalizePublicItem(item) {
  if (!item || typeof item !== "object") return null;
  if (item.undated === 1 || item.undated === true || item.undated === "1") return null;
  const rawDate = [item.publishedAt, item.date, item.isoDate, item.pubDate, item.timestamp, item.createdAt]
    .find((value) => value !== undefined && value !== null && value !== "");
  const date = new Date(rawDate);
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2000) return null;
  const guid = String(item.guid || item.id || item.url || "").slice(0, 500);
  if (!guid) return null;
  return {
    guid,
    url: String(item.url || ""),
    title: String(item.title || "제목 없음").slice(0, 300),
    text: String(item.text || item.description || "").slice(0, 4000),
    publishedAt: date.toISOString(),
    undated: 0,
  };
}

function kstShift(date) {
  return new Date(date.getTime() + KST_OFFSET_MS);
}

function kstParts(date = new Date()) {
  const value = kstShift(date);
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
    hour: value.getUTCHours(),
    minute: value.getUTCMinutes(),
    second: value.getUTCSeconds(),
  };
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function kstDateKey(date = new Date()) {
  const parts = kstParts(date);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function kstWallToUtc(year, month, day, hour, minute = 0, second = 0) {
  return new Date(Date.UTC(year, month - 1, day, hour - 9, minute, second));
}

function kstCutoffFor(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return kstWallToUtc(year, month, day, CUTOFF_HOUR, 0, 0);
}

function kstNextVisibleIso(date = new Date()) {
  const parts = kstParts(date);
  const today = kstWallToUtc(parts.year, parts.month, parts.day, CUTOFF_HOUR, VISIBLE_AFTER_MINUTES);
  if (today.getTime() > date.getTime()) return today.toISOString();
  const tomorrow = addDaysToKey(kstDateKey(date), 1);
  return new Date(kstCutoffFor(tomorrow).getTime() + VISIBLE_AFTER_MINUTES * 60000).toISOString();
}

function addDaysToKey(dateKey, days) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(value.getUTCDate())}`;
}

function parseIso(value) {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatKstDate(value) {
  const date = parseIso(value);
  if (!date) return "";
  const dateText = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
  const weekday = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    weekday: "short",
  }).format(date);
  return `${dateText} (${weekday})`;
}

function formatKstTime(value) {
  const date = parseIso(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatKstDateTime(value) {
  const date = parseIso(value);
  if (!date) return "";
  const dateText = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date).replace(/\./g, "").replace(/\s+/g, " ");
  const time = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${dateText} ${time} KST`;
}

function formatKstDay(value) {
  const date = parseIso(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date).replace(/\./g, "").replace(/\s+/g, " ");
}

const HTML_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
};

function decodeEntities(value) {
  return String(value || "").replace(
    /&(#x[0-9a-fA-F]+|\d+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (whole, body) => {
      if (body[0] === "#") {
        const code = body[1].toLowerCase() === "x"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return whole;
          }
        }
        return whole;
      }
      const key = body.toLowerCase();
      return Object.prototype.hasOwnProperty.call(HTML_ENTITIES, key)
        ? HTML_ENTITIES[key]
        : whole;
    }
  );
}

function cleanSpace(value) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?|\n/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));
}

function safeUrl(raw) {
  try {
    const url = new URL(String(raw || ""));
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (url.username || url.password) return "";
    url.hash = "";
    const keep = [];
    for (const [key, value] of url.searchParams) {
      const lower = key.toLowerCase();
      if (/^(token|signature|sig|password|passcode|secret|api[_-]?key|auth|session|code)$/.test(lower)) continue;
      if (/^(utm_|gclid|fbclid|msclkid|mc_cid|mc_eid)/.test(lower)) continue;
      keep.push([key, value]);
    }
    url.search = keep.length ? `?${new URLSearchParams(keep).toString()}` : "";
    return url.toString();
  } catch {
    return "";
  }
}

function canonicalUrl(raw) {
  try {
    const url = new URL(String(raw || ""));
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if ((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443")) {
      url.port = "";
    }
    url.hash = "";
    const keep = [];
    for (const [key, value] of url.searchParams) {
      if (/^(utm_|gclid|fbclid|msclkid|mc_cid|mc_eid)/i.test(key)) continue;
      keep.push([key, value]);
    }
    keep.sort(([a], [b]) => a.localeCompare(b));
    url.search = keep.length ? `?${new URLSearchParams(keep).toString()}` : "";
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.slice(0, -1);
    }
    return url.toString();
  } catch {
    return "";
  }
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

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function htmlResponse(page, nonce) {
  const safePage = String(page).replace(/__CSP_NONCE__/g, nonce);
  return new Response(safePage, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'none'; font-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
    },
  });
}

async function constantTimeEqual(plain, expected) {
  if (typeof plain !== "string" || typeof expected !== "string") return false;
  const encoder = new TextEncoder();
  const [plainDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(plain)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(plainDigest);
  const b = new Uint8Array(expectedDigest);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

function unauthorizedResponse() {
  return new Response("Unauthorized", {
    status: 401,
    headers: {
      "www-authenticate": 'Basic realm="morning-briefing", charset="UTF-8"',
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function isAuthorized(request, env) {
  const password = env.BRIEF_PASSWORD;
  if (!password) return false;
  const header = request.headers.get("authorization") || "";
  const [scheme, encoded] = header.split(" ");
  if (!encoded || scheme?.toLowerCase() !== "basic") return false;
  let decoded;
  try {
    const binary = atob(encoded);
    decoded = new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
  } catch {
    return false;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0) return false;
  const username = decoded.slice(0, separator);
  const passwordValue = decoded.slice(separator + 1);
  if (username !== "brief") return false;
  return constantTimeEqual(passwordValue, password);
}

function sameOrigin(request, env) {
  const rawOrigin = request.headers.get("origin");
  if (!rawOrigin) return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  try {
    const expected = new URL(env.APP_ORIGIN || "https://brief.aajoayo.com");
    const actual = new URL(rawOrigin);
    return actual.origin === expected.origin;
  } catch {
    return false;
  }
}

async function d1All(env, sql, params = []) {
  const statement = params.length ? env.DB.prepare(sql).bind(...params) : env.DB.prepare(sql);
  const result = await statement.all();
  return result.results || [];
}

async function d1One(env, sql, params = []) {
  const statement = params.length ? env.DB.prepare(sql).bind(...params) : env.DB.prepare(sql);
  return (await statement.first()) || null;
}

async function d1Run(env, sql, params = []) {
  const statement = params.length ? env.DB.prepare(sql).bind(...params) : env.DB.prepare(sql);
  return statement.run();
}

async function d1Batch(env, statements) {
  const prepared = statements.map((entry) => {
    if (entry && typeof entry === "object"
      && typeof entry.sql === "string"
      && Array.isArray(entry.params)) {
      return env.DB.prepare(entry.sql).bind(...entry.params);
    }
    return entry;
  });
  return env.DB.batch(prepared);
}

async function saveFeedItems(env, feed, items) {
  const collectedAt = new Date().toISOString();
  const statements = items.map((item) => ({
    sql: `INSERT INTO posts (feed_id, guid, url, title, text, published_at, collected_at, content_hash, undated)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(feed_id, guid) DO NOTHING`,
    params: [
      feed.id,
      item.guid,
      item.url || "",
      item.title,
      item.text,
      item.publishedAt,
      collectedAt,
      hashString(`${feed.id}|${item.guid}|${item.title}|${item.text}|${item.publishedAt}`),
      item.undated ? 1 : 0,
    ],
  }));
  statements.push({
    sql: `UPDATE feeds SET last_attempt_at = ?, last_collected_at = ? WHERE id = ?`,
    params: [collectedAt, collectedAt, feed.id],
  });
  await d1Batch(env, statements);
  return statements.length - 1;
}

async function recordFeedResult(env, feed, status, error, inserted) {
  const now = new Date().toISOString();
  const successful = status === "ok" || status === "partial";
  const failures = successful ? 0 : Number(feed.consecutive_failures || 0) + 1;
  await d1Run(
    env,
    `UPDATE feeds
     SET last_status = ?,
         last_collected_at = CASE WHEN ? IN ('ok', 'partial') THEN ? ELSE last_collected_at END,
         last_attempt_at = ?,
         last_error = ?,
         consecutive_failures = ?
     WHERE id = ?`,
    [status, status, now, now, (error || "").slice(0, 500), failures, feed.id]
  );
  return inserted;
}

async function collectFeed(env, feedId) {
  const feed = await d1One(env, `SELECT * FROM feeds WHERE id = ?`, [feedId]);
  if (!feed) return { ok: false, status: "error", error: "피드를 찾을 수 없어요." };
  const prefs = await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  if (disabled.has(feed.id)) {
    await recordFeedResult(env, feed, "skipped", "관심사 설정에서 꺼진 피드", 0);
    return { ok: false, status: "skipped", error: "관심사 설정에서 꺼진 피드" };
  }
  if (!feed.enabled) {
    await recordFeedResult(env, feed, "skipped", "비활성 피드", 0);
    return { ok: false, status: "skipped", error: "비활성 피드" };
  }
  try {
    let items;
    if (isExtraFeed(feed)) {
      const publicFeed = await readPublicFeed(feed.url);
      items = (Array.isArray(publicFeed?.items) ? publicFeed.items : [])
        .filter((item) => !(item && (item.undated === 1 || item.undated === true || item.undated === "1")))
        .map(normalizePublicItem)
        .filter(Boolean);
    } else {
      const { xml, finalUrl } = await readFeedBody(feed.url);
      const parsed = parseFeedXml(xml, finalUrl || feed.url, new Date().toISOString());
      if (!parsed.parsed) throw new Error("피드 형식을 해석할 수 없어요");
      items = parsed.items;
    }
    const inserted = await saveFeedItems(env, feed, items);
    const status = items.length ? "ok" : "partial";
    await recordFeedResult(
      env,
      feed,
      status,
      items.length ? "" : "피드에 항목이 없어요",
      inserted
    );
    return { ok: true, status, inserted, count: items.length };
  } catch (error) {
    const message = String((error && error.message) || error).slice(0, 500);
    await recordFeedResult(env, feed, "error", message, 0);
    return { ok: false, status: "error", error: message };
  }
}

async function ensureFeeds(env) {
  const existing = await d1All(env, `SELECT id FROM feeds`);
  const ids = new Set(existing.map((row) => row.id));
  const missing = CATALOG.filter((feed) => !ids.has(feed.id));
  if (!missing.length) return;
  const now = new Date().toISOString();
  await d1Batch(env, missing.map((feed) => ({
    sql: `INSERT INTO feeds (id, name, topic, url, ai_allowed, enabled, created_at)
          VALUES (?, ?, ?, ?, ?, 1, ?)
          ON CONFLICT(id) DO NOTHING`,
    params: [feed.id, feed.name, feed.topic, feed.url, feed.aiAllowed ? 1 : 0, now],
  })));
}
const TOPIC_PRIORITY = ["우주", "최신 기술", "AI", "지진", "정책"];

function redactText(value) {
  let text = cleanSpace(value);
  text = text.replace(/\b(?:sk-|up_)[A-Za-z0-9_-]{12,}\b/g, "[키 생략]");
  text = text.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[이메일 생략]");
  text = text.replace(/(?:\+?\d[\s.-]*){9,20}/g, "[번호 생략]");
  text = text.replace(/(https?:\/\/[^\s]*?(?:token|signature|password|api[_-]?key|secret)=)[^\s]+/gi, "$1[생략]");
  return text;
}

function stripWww(host) {
  return String(host || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

function isOwnHost(itemUrl, feedUrl, feedId) {
  try {
    const item = new URL(itemUrl);
    const feed = new URL(feedUrl);
    if (!["http:", "https:"].includes(item.protocol) || !["http:", "https:"].includes(feed.protocol)) {
      return false;
    }
    const itemHost = stripWww(item.hostname);
    const feedHost = stripWww(feed.hostname);
    if (itemHost === feedHost) return true;
    if (itemHost.endsWith(`.${feedHost}`) || feedHost.endsWith(`.${itemHost}`)) return true;
    if (feedId === "nasa" && ["nasa.gov", "science.nasa.gov"].includes(itemHost)) return true;
    return false;
  } catch {
    return false;
  }
}

function isAdTitle(title) {
  return /^\s*(\[광고\]|\(광고\)|광고|sponsored|advertisement|RT @)/i.test(title);
}

function itemFingerprint(item) {
  return hashString(`${SOLAR_MODEL}|v1|${item.title}|${item.text}`);
}

function feedPreference(feedId) {
  if (feedId === "mit-ai") return 0;
  if (feedId === "mit-engineering") return 1;
  return 2;
}

async function candidateItems(env, cutoff, previewPrefs = null) {
  const prefs = previewPrefs || await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  const start = new Date(cutoff.getTime() - 24 * 60 * 60 * 1000);
  const rows = await d1All(
    env,
    `SELECT p.*, f.name AS label, f.url AS feed_url, f.ai_allowed,
            f.last_status, f.last_collected_at AS feed_last_collected_at
     FROM posts p JOIN feeds f ON p.feed_id = f.id
     WHERE f.enabled = 1 AND p.published_at >= ? AND p.published_at < ?
     ORDER BY p.published_at DESC, p.id DESC${previewPrefs ? " LIMIT 120" : ""}`,
    [start.toISOString(), cutoff.toISOString()]
  );
  const catalog = await dynamicCatalog(env);
  const feedMap = new Map(catalog.map((feed) => [feed.id, feed]));
  const failedFeeds = new Set(
    rows.filter((row) => row.last_status === "error").map((row) => row.feed_id)
  );
  const byKey = new Map();
  for (const row of rows) {
    const feed = feedMap.get(row.feed_id);
    if (!feed || disabled.has(feed.id)) continue;
    if (!row.url) continue;
    if (isExtraFeed(feed)) {
      if (Number(row.undated) === 1) continue;
      if (!extraItemUrlAllowed(row.url, feed)) continue;
    } else if (!isOwnHost(row.url, feed.url, feed.id)) continue;
    const title = redactText(row.title).replace(/https?:\/\/[^\s]+/gi, "").trim().slice(0, 300);
    if (!title) continue;
    const text = redactText(row.text).replace(/https?:\/\/[^\s]+/gi, "").trim().slice(0, 2000);
    if (isAdTitle(title)) continue;
    let topic;
    if (isExtraFeed(feed)) {
      if (!extraMatches(feed, title, text)) continue;
      topic = String(feed.keyword || "").trim() || feed.name;
    } else {
      topic = matchedInterestTopic(prefs, feed, title, text);
      if (!topic) continue;
    }
    const item = {
      title,
      text,
      url: safeUrl(row.url),
      source: redactText(feed.name).slice(0, 80),
      sourceId: feed.id,
      publishedAt: row.published_at,
      topic,
      tags: feed.tags,
      domestic: Boolean(feed.domestic),
      aiAllowed: feed.aiAllowed === true && Number(row.ai_allowed) === 1
        && eligibleArticle({url:feed.url,title:row.title,text:row.text}),
      cached: failedFeeds.has(row.feed_id),
      collectedAt: row.collected_at,
    };
    const key = canonicalUrl(row.url) || `${row.feed_id}|${row.guid}`;
    const existing = byKey.get(key);
    if (existing) {
      if (feedPreference(feed.id) < feedPreference(existing.sourceId)) {
        byKey.set(key, item);
      }
      continue;
    }
    byKey.set(key, item);
  }
  return [...byKey.values()];
}

// A round takes at most one article per source. Within each round, alternate
// topics, prefer domestic coverage and use the newest eligible items first.
function selectEditionItems(items) {
  const feeds = new Map();
  const usedUrls = new Set();
  for (const item of items) {
    if (!item.url) continue;
    const key = canonicalUrl(item.url);
    if (!key || usedUrls.has(key)) continue;
    usedUrls.add(key);
    if (!feeds.has(item.sourceId)) feeds.set(item.sourceId, []);
    feeds.get(item.sourceId).push(item);
  }
  // candidateItems supplies every feed in descending publication order.
  const selected = [];
  const priority = new Map(TOPIC_PRIORITY.map((topic, index) => [topic, index]));
  const compare = (a, b) => Number(b.domestic) - Number(a.domestic)
    || (priority.get(a.topic) ?? 99) - (priority.get(b.topic) ?? 99)
    || b.publishedAt.localeCompare(a.publishedAt);
  for (let round = 0; selected.length < EDITION_SIZE; round++) {
    const topics = new Map();
    for (const list of feeds.values()) {
      const item = list[round];
      if (!item) continue;
      if (!topics.has(item.topic)) topics.set(item.topic, []);
      topics.get(item.topic).push(item);
    }
    if (!topics.size) break;
    const groups = [...topics.values()].map(list => list.sort(compare));
    for (let i = 0; selected.length < EDITION_SIZE; i++) {
      const cycle = groups.map(group => group[i]).filter(Boolean).sort(compare);
      if (!cycle.length) break;
      selected.push(...cycle.slice(0, EDITION_SIZE - selected.length));
    }
  }
  return selected;
}

function buildNotice(items, failedFeeds) {
  const parts = [];
  const cachedCounts = new Map();
  for (const item of items) {
    if (!item.cached) continue;
    cachedCounts.set(item.sourceId, (cachedCounts.get(item.sourceId) || 0) + 1);
  }
  for (const feed of failedFeeds) {
    const count = cachedCounts.get(feed.id) || 0;
    const name = redactText(feed.name).slice(0, 80);
    if (count) parts.push(`${name} 수집 실패 · 이전 수집분 ${count}건 포함`);
    else parts.push(`${name} 수집 실패 · 이전 수집분 없음`);
  }
  const partialNames = failedFeeds.filter((feed) => feed.last_status === "partial")
    .map((feed) => redactText(feed.name).slice(0, 80));
  if (partialNames.length) parts.push(`부분 수집: ${partialNames.join(", ")}`);
  return parts.join(" · ");
}

async function failedFeedsForWindow(env, cutoff) {
  const prefs = await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  const start = new Date(cutoff.getTime() - 24 * 60 * 60 * 1000);
  const rows = await d1All(
    env,
    `SELECT id, name, last_status, last_collected_at
     FROM feeds
     WHERE enabled = 1 AND last_status IN ('error', 'partial')
       AND (last_collected_at IS NULL OR last_collected_at >= ?)
     ORDER BY id`,
    [start.toISOString()]
  );
  return rows
    .filter((row) => !disabled.has(row.id))
    .map((row) => ({
      id: row.id,
      name: row.name,
      last_status: row.last_status,
      last_collected_at: row.last_collected_at,
    }));
}

async function buildReport(env, cutoff, { kind = "daily", note = "", status = "" } = {}) {
  const items = await candidateItems(env, cutoff);
  const selected = selectEditionItems(items);
  const failedFeeds = await failedFeedsForWindow(env, cutoff);
  const finalStatus = status
    || (selected.length ? "ok" : items.length ? "partial" : failedFeeds.length ? "error" : "empty");
  const reportItems = selected.map((item, index) => ({
    index: index + 1,
    title: item.title,
    source: item.source,
    sourceId: item.sourceId,
    url: item.url,
    publishedAt: item.publishedAt,
    topic: item.topic,
    domestic: item.domestic,
    aiAllowed: item.aiAllowed,
    text: item.text.slice(0, 1200),
    summary: "",
    evidence: "",
    ai: false,
    cached: item.cached,
    warning: item.cached ? "이전 수집분 · 출처 수집 실패" : "",
  }));
  const signature = hashString(`${finalStatus}|${reportItems.map((item) => `${item.index}|${item.title}|${item.url}|${item.publishedAt}`).join("|")}`);
  const visibleAt = new Date(Math.max(
    cutoff.getTime() + VISIBLE_AFTER_MINUTES * 60 * 1000,
    Date.now()
  )).toISOString();
  return {
    id: kstDateKey(cutoff),
    kind,
    date: kstDateKey(cutoff),
    status: finalStatus,
    note: [note, buildNotice(reportItems, failedFeeds)].filter(Boolean).join(" · "),
    cutoff: cutoff.toISOString(),
    generatedAt: new Date().toISOString(),
    visibleAt,
    items: reportItems,
    signature,
    attempts: 0,
    schemaVersion: EDITION_VERSION,
  };
}

function serializeReport(report) {
  return {
    id: report.id,
    kind: report.kind,
    date: report.date,
    status: report.status,
    note: report.note,
    cutoff: report.cutoff,
    generatedAt: report.generatedAt,
    visibleAt: report.visibleAt,
    attempts: report.attempts,
    schemaVersion: report.schemaVersion,
    items: report.items,
  };
}

async function fetchReport(row) {
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.items);
    return {
      id: row.id,
      kind: row.kind,
      date: row.date,
      status: row.status,
      note: row.note,
      cutoff: row.cutoff,
      generatedAt: row.generated_at,
      visibleAt: row.visible_at,
      attempts: row.attempts,
      schemaVersion: row.schema_version,
      items: parsed,
    };
  } catch {
    return null;
  }
}

async function upsertReport(env, report) {
  await d1Run(
    env,
    `INSERT INTO reports
      (id, kind, date, status, note, cutoff, generated_at, visible_at, items, signature, attempts, schema_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status,
       note = excluded.note,
       generated_at = excluded.generated_at,
       visible_at = excluded.visible_at,
       items = excluded.items,
       signature = excluded.signature,
       attempts = reports.attempts + 1,
       schema_version = excluded.schema_version`,
    [
      report.id,
      report.kind,
      report.date,
      report.status,
      report.note,
      report.cutoff,
      report.generatedAt,
      report.visibleAt,
      JSON.stringify(report.items),
      report.signature,
      report.attempts || 0,
      report.schemaVersion || EDITION_VERSION,
    ]
  );
  return report;
}

async function listEdits(env, fingerprints) {
  if (!fingerprints.length) return new Map();
  const marks = fingerprints.map(() => "?").join(",");
  const rows = await d1All(
    env,
    `SELECT fingerprint, title, summary, evidence, warning, model, created_at
     FROM item_edits WHERE fingerprint IN (${marks})`,
    fingerprints
  );
  const map = new Map();
  for (const row of rows) map.set(row.fingerprint, row);
  return map;
}

async function getSolarUsage(env, day) {
  return d1One(env, `SELECT * FROM solar_usage WHERE day = ?`, [day]);
}

async function claimSolarDay(env, day) {
  const now = new Date().toISOString();
  const existing = await getSolarUsage(env, day);
  if (!existing) {
    const result = await d1Run(
      env,
      `INSERT INTO solar_usage (day, status, started_at, model)
       VALUES (?, 'running', ?, ?) ON CONFLICT(day) DO NOTHING`,
      [day, now, SOLAR_MODEL]
    );
    if (result.meta?.changes === 1) return { claimed: true, existing: null };
    return { claimed: false, existing: await getSolarUsage(env, day) };
  }
  // 하루 한 번만 요약을 만들어요. 실패나 진행 중 기록도 다시 호출하지 않고,
  // 이미 저장된 요약만 새 판에 재활용해요.
  return { claimed: false, existing };
}

async function finishSolarUsage(env, day, status, extra = {}) {
  const current = await getSolarUsage(env, day);
  if (!current) return;
  await d1Run(
    env,
    `UPDATE solar_usage
     SET status = ?, finished_at = ?, request_items = COALESCE(?, request_items),
         response_items = COALESCE(?, response_items), error = ?, model = COALESCE(?, model)
     WHERE day = ?`,
    [
      status,
      new Date().toISOString(),
      extra.requestItems ?? null,
      extra.responseItems ?? null,
      (extra.error || "").slice(0, 500) || null,
      extra.model || null,
      day,
    ]
  );
}

function solarAllowed(env, day) {
  return day < SOLAR_STOP_DAY && Boolean(env.SOLAR_API_KEY);
}

async function requestSolarEdits(env, pending, day = kstDateKey(new Date())) {
  if (!pending.length) return new Map();
  if (!solarAllowed(env, day)) {
    const reason = day >= SOLAR_STOP_DAY
      ? "2027-07-01부터 요약 제공을 중단해요."
      : "SOLAR_API_KEY가 없어 원문 설명을 보여드려요.";
    await finishSolarUsage(env, day, "skipped", { error: reason });
    return new Map();
  }
  const claim = await claimSolarDay(env, day);
  if (!claim.claimed) {
    // 이미 당일 기록이 있으면(성공·실패·진행 중) Solar를 다시 호출하지 않고,
    // 저장된 요약만 이번 판에 재활용해요.
    const fingerprints = pending.map(itemFingerprint);
    const edits = await listEdits(env, fingerprints);
    let notes = {};
    try { notes = JSON.parse(await getMeta(env, "daily-picks:"+day)) || {}; } catch { /* older edition */ }
    for (const [key,edit] of edits) {
      const note = notes[key];
      if(note && note.created === edit.created_at) {
        edit.translation = verifiedTranslation(note.translation,edit.title);
        if(editorialReason(note.reason))edit.reason=note.reason;
        edit.rank = Number.isInteger(note.rank) && note.rank>0 && note.rank<=5 ? note.rank : 0;
      }
    }
    const map = new Map();
    for (const item of pending) {
      const edit = edits.get(itemFingerprint(item));
      if (edit) map.set(itemFingerprint(item), edit);
    }
    return map;
  }
  const payload = solarPayload(pending,true);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(90000, 20000 + pending.length * 2300));
  let response;
  try {
    response = await fetch(SOLAR_API_URL, {
      redirect: "manual",
      method: "POST",
      headers: {
        "authorization": `Bearer ${env.SOLAR_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    await finishSolarUsage(env, day, "failed", { error: String(error?.message || error), requestItems: pending.length });
    return new Map();
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    await finishSolarUsage(env, day, "failed", {
      error: `Solar HTTP ${response.status}`,
      requestItems: pending.length,
    });
    return new Map();
  }
  let data;
  try {
    data = await response.json();
  } catch {
    await finishSolarUsage(env, day, "failed", { error: "Solar 응답을 해석할 수 없어요", requestItems: pending.length });
    return new Map();
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    await finishSolarUsage(env, day, "failed", { error: "Solar 응답 내용이 없어요", requestItems: pending.length });
    return new Map();
  }
  let parsed;
  try {
    const cleaned = content.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
    parsed = JSON.parse(cleaned);
  } catch {
    await finishSolarUsage(env, day, "failed", { error: "Solar 응답이 JSON이 아니에요", requestItems: pending.length });
    return new Map();
  }
  const valid = parseSolarResults(parsed,pending,true);
  const edits = new Map();
  pending.forEach((item, index) => {
    const entry = valid.get(index + 1);
    if (!entry) return;
    const {summary,evidence,rank,translation} = entry;
    const fingerprint = itemFingerprint(item);
    const record = {
      fingerprint, rank, translation, reason:entry.reason,
      title: item.title.slice(0, 300),
      summary,
      evidence,
      warning: "",
      model: SOLAR_MODEL,
      created_at: new Date().toISOString(),
    };
    edits.set(fingerprint, record);
  });
  if (edits.size) {
    // One SQL statement even when all thirty summaries are verified.
    await d1Run(env,
      `INSERT INTO item_edits (fingerprint, title, summary, evidence, warning, model, created_at)
       SELECT json_extract(value,'$.fingerprint'), json_extract(value,'$.title'),
              json_extract(value,'$.summary'), json_extract(value,'$.evidence'), '',
              json_extract(value,'$.model'), json_extract(value,'$.created_at')
       FROM json_each(?) WHERE 1
       ON CONFLICT(fingerprint) DO UPDATE SET
         summary = excluded.summary, evidence = excluded.evidence, warning = '',
         model = excluded.model, created_at = excluded.created_at`,
      [JSON.stringify([...edits.values()])]);
    // Priority belongs to the whole day's selection, not a reusable item fingerprint.
    const notes = [...edits].filter(([,v]) => v.translation || v.rank || v.reason).map(([k,v]) =>
      [k,{rank:v.rank,translation:v.translation,reason:v.reason,created:v.created_at}]);
    if (notes.length) await setMeta(env,"daily-picks:"+day,JSON.stringify(Object.fromEntries(notes)));
  }
  if (edits.size === 0) {
    await finishSolarUsage(env, day, "failed", {
      error: "유효한 요약이 0건이에요. 원문 설명으로 표시해요.",
      requestItems: pending.length,
      responseItems: 0,
    });
    return new Map();
  }
  await finishSolarUsage(env, day, "ok", {
    requestItems: pending.length,
    responseItems: edits.size,
  });
  return edits;
}

// A newsletter signup or a boilerplate digest is not evidence for a news claim.
function hasSummaryMaterial(item) {
  if (!item.text || !eligibleArticle(item)) return false;
  if (!item.sourceId.startsWith(EXTRA_FEED_PREFIX)) return true;
  const intro = item.text.slice(0, 450);
  if (item.text.length < 20 || item.text.trim() === item.title.trim()) return false;
  const newsletter = /(?:\b(?:daily|weekly|monthly) (?:digest|newsletter|roundup)\b|뉴스레터|주간 소식지)/i;
  return !(newsletter.test(intro) && /(?:subscribe|sign up|구독(?:하기| 신청)?)/i.test(intro));
}

async function applySolarEdits(env, report, day = kstDateKey(new Date())) {
  const pending = report.items.filter((item) => item.aiAllowed && !item.summary && hasSummaryMaterial(item));
  const edits = await requestSolarEdits(env, pending, day);
  for (const item of report.items) {
    if (!item.aiAllowed) {
      item.summary = "";
      item.evidence = "";
      item.ai = false;
      continue;
    }
    if (!hasSummaryMaterial(item)) {
      item.warning = "기사 설명이 부족하거나 구독 안내만 있어 원문을 연결했어요.";
      continue;
    }
    const edit = edits.get(itemFingerprint(item));
    if (edit) {
      if (edit.translation) item.translation = edit.translation;
      if (edit.rank) item.rank = edit.rank;
      if (edit.reason) item.reason=edit.reason;
      item.summary = edit.summary;
      item.evidence = edit.evidence;
      item.ai = true;
    } else {
      item.summary = "";
      item.evidence = "";
      item.ai = false;
      if (!item.warning) item.warning = "요약을 만들지 못해 원문 설명을 보여드려요.";
    }
  }
  report.items.forEach((item, index) => {
    item.index = index + 1;
  });
  return report;
}

async function makeReport(env, cutoff, { kind = "daily", note = "", status = "", force = false } = {}) {
  const dateKey = kstDateKey(cutoff);
  const existing = await d1One(env, `SELECT * FROM reports WHERE id = ? AND kind = 'daily'`, [dateKey]);
  if (existing && !force && existing.status !== "error" && existing.status !== "empty") {
    const stored = await fetchReport(existing);
    if (stored) return { report: stored, created: false };
  }
  const report = await buildReport(env, cutoff, { kind, note, status });
  await applySolarEdits(env, report, dateKey);
  await upsertReport(env, report);
  const stored = await fetchReport(await d1One(env, `SELECT * FROM reports WHERE id = ?`, [dateKey]));
  return { report: stored || report, created: true };
}

async function generateDailyFor(env, now, { force = false, note = "" } = {}) {
  const day = kstDateKey(now);
  const cutoff = kstCutoffFor(day);
  if (now.getTime() < cutoff.getTime()) {
    return { report: null, created: false, reason: "too_early" };
  }
  const existing = await d1One(env, `SELECT * FROM reports WHERE id = ? AND kind = 'daily'`, [day]);
  if (!force && existing && existing.status !== "error" && existing.status !== "empty") {
    return { report: await fetchReport(existing), created: false, reason: "already_exists" };
  }
  if (existing && existing.status === "ok" && !force) {
    return { report: await fetchReport(existing), created: false, reason: "ok_exists" };
  }
  const result = await makeReport(env, cutoff, { kind: "daily", note, force });
  return { report: result.report, created: result.created, reason: result.created ? "generated" : "existing" };
}

async function getMeta(env, key) {
  const row = await d1One(env, `SELECT value FROM meta WHERE key = ?`, [key]);
  return row ? row.value : null;
}

async function setMeta(env, key, value) {
  await d1Run(
    env,
    `INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, String(value), new Date().toISOString()]
  );
}

async function ensureJobs(env, day, hour) {
  const prefs = await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  const catalog = await dynamicCatalog(env);
  const active = catalog.filter((feed) => !disabled.has(feed.id));
  const existing = await d1All(
    env,
    `SELECT feed_id FROM feed_jobs WHERE day = ? AND hour = ?`,
    [day, hour]
  );
  const present = new Set(existing.map((row) => row.feed_id));
  const missing = active.filter((feed) => !present.has(feed.id));
  if (!missing.length) return;
  const [year, month, date] = day.split("-").map(Number);
  const start = kstWallToUtc(year, month, date, hour, 0, 0);
  // Keep the nine legacy slot labels. The actual schedule uses next_attempt_at.
  const interval = catalog.length > 12 ? 2 : FEED_SLOT_MINUTES;
  const due = new Map(catalog.map((feed, i) => [feed.id, {
    feed: feed.id, slot: i % 9,
    at: new Date(start.getTime() + i * interval * 60000).toISOString(),
  }]));
  // Avoid issuing a separate D1 statement per feed at each hour boundary.
  await d1Run(env,
    `INSERT OR IGNORE INTO feed_jobs (day, hour, feed_id, slot, status, next_attempt_at)
     SELECT ?, ?, f.id, json_extract(j.value, '$.slot'), 'pending', json_extract(j.value, '$.at')
     FROM json_each(?) j JOIN feeds f ON f.id = json_extract(j.value, '$.feed')
     WHERE f.enabled = 1`,
    [day, hour, JSON.stringify(missing.map((feed) => due.get(feed.id)))]);
}

async function claimJob(env, now, window) {
  const nowIso = now.toISOString();
  const rows = await d1All(
    env,
    `SELECT * FROM feed_jobs
     WHERE status IN ('pending', 'failed')
       AND attempts < 3
       AND next_attempt_at <= ?
       AND (
         (day = ? AND hour = ?)
         OR (day = ? AND hour = ?)
         OR (? = 1 AND day = ? AND hour BETWEEN 8 AND 12)
       )
     ORDER BY next_attempt_at ASC, slot ASC
     LIMIT 1`,
    [
      nowIso,
      window.day,
      window.hour,
      window.prevDay,
      window.prevHour,
      window.recovery ? 1 : 0,
      window.day,
    ]
  );
  const job = rows[0];
  if (!job) return null;
  const result = await d1Run(
    env,
    `UPDATE feed_jobs
     SET status = 'running', started_at = ?, attempts = attempts + 1
     WHERE id = ? AND status IN ('pending', 'failed') AND attempts < 3`,
    [now.toISOString(), job.id]
  );
  if (result.meta?.changes !== 1) return null;
  return { ...job, attempts: Number(job.attempts) + 1 };
}

async function finishJob(env, job, result) {
  const finished = new Date().toISOString();
  let status;
  let nextAttemptAt = null;
  let error = "";
  if (result.ok && (result.status === "ok" || result.status === "partial")) {
    status = "success";
  } else if (result.status === "skipped") {
    status = "skipped";
  } else {
    status = "failed";
    error = result.error || "수집 실패";
    const attempts = Number(job.attempts) || 1;
    if (attempts >= 3) {
      nextAttemptAt = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
    } else {
      const backoffMinutes = Math.min(30, 2 ** attempts);
      nextAttemptAt = new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();
    }
  }
  await d1Run(
    env,
    `UPDATE feed_jobs
     SET status = ?, finished_at = ?, last_error = ?,
         next_attempt_at = CASE WHEN ? IS NULL THEN next_attempt_at ELSE ? END
     WHERE id = ?`,
    [status, finished, error, nextAttemptAt, nextAttemptAt, job.id]
  );
}

async function prune(env, now) {
  const postCutoff = new Date(now.getTime() - POSTS_RETENTION_DAYS * 86400000).toISOString();
  const reportCutoff = new Date(now.getTime() - REPORTS_RETENTION_DAYS * 86400000).toISOString();
  const jobCutoff = addDaysToKey(kstDateKey(now), -JOBS_RETENTION_DAYS);
  await d1Batch(env, [
    { sql: `DELETE FROM posts WHERE published_at < ?`, params: [postCutoff] },
    { sql: `DELETE FROM meta WHERE key LIKE 'daily-picks:%' AND updated_at < ?`,
      params: [new Date(+now - REPORTS_RETENTION_DAYS * 86400000).toISOString()] },
    { sql: `DELETE FROM meta WHERE key LIKE 'solar-reader:%' AND updated_at < ?`,
      params: [new Date(+now - 86400000).toISOString()] },
    { sql: `DELETE FROM meta WHERE key LIKE 'personal:%' AND updated_at < ?`,
      params: [new Date(+now - 2 * 86400000).toISOString()] },
    {
      sql: `DELETE FROM reports
             WHERE id NOT IN (SELECT id FROM reports ORDER BY date DESC LIMIT 1)
               AND date < ?`,
      params: [reportCutoff],
    },
    { sql: `DELETE FROM feed_jobs WHERE day < ?`, params: [jobCutoff] },
    { sql: `DELETE FROM collection_runs WHERE started_at < ?`, params: [postCutoff] },
    { sql: `DELETE FROM item_edits WHERE created_at < ?`, params: [reportCutoff] },
  ]);
}

async function scheduledTick(env, now) {
  const parts = kstParts(now);
  const today = kstDateKey(now);
  const prevDay = parts.hour === 0 ? addDaysToKey(today, -1) : today;
  const prevHour = parts.hour === 0 ? 23 : parts.hour - 1;
  const hourKey = `${today}:${parts.hour}`;
  if ((await getMeta(env, "last_prune_hour")) !== hourKey) {
    await prune(env, now);
    await setMeta(env, "last_prune_hour", hourKey);
  }
  await ensureFeeds(env);
  const firstEdition = await getMeta(env, "first_edition_at");
  if (!firstEdition) {
    const prefs = await loadPrefs(env.DB);
    const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
    const pending = await d1All(
      env,
      `SELECT id FROM feeds WHERE enabled = 1 AND last_attempt_at IS NULL ORDER BY id`
    );
    const next = pending.find((row) => !disabled.has(row.id));
    if (next) {
      await collectFeed(env, next.id);
      return { type: "bootstrap_collect", feedId: next.id };
    }
    if (now >= kstCutoffFor(today)) {
      const generated = await generateDailyFor(env, now, { note: "첫판 자동 생성" });
      if (generated.created && generated.report && generated.report.items.length > 0) {
        await setMeta(env, "first_edition_at", now.toISOString());
        return { type: "bootstrap_generated" };
      }
      // Generation failed: fall through and keep collecting/retrying instead of stopping.
    }
  }
  const todayReport = await d1One(
    env,
    `SELECT * FROM reports WHERE id = ? AND kind = 'daily'`,
    [today]
  );
  const needsRecovery = !todayReport
    || todayReport.status === "error"
    || todayReport.status === "empty";
  let recovered = false;
  if (needsRecovery && now >= kstCutoffFor(today)) {
    const generated = await generateDailyFor(env, now, { note: "누락 보완 생성" });
    if (generated.created && generated.report && generated.report.items.length > 0) {
      await setMeta(env, "first_edition_at", now.toISOString());
      recovered = true;
    }
  }
  if (recovered) return { type: "recovery_generate" };
  await ensureJobs(env, today, parts.hour);
  await ensureJobs(env, prevDay, prevHour);
  if (needsRecovery && now >= kstCutoffFor(today)) {
    await ensureJobs(env, today, CUTOFF_HOUR);
  }
  const runId = `${today}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
  await d1Run(
    env,
    `INSERT INTO collection_runs (id, started_at, status, trigger, note)
     VALUES (?, ?, 'running', 'cron', NULL)
     ON CONFLICT(id) DO NOTHING`,
    [runId, now.toISOString()]
  );
  const job = await claimJob(env, now, {
    day: today,
    hour: parts.hour,
    prevDay,
    prevHour,
    recovery: needsRecovery && now >= kstCutoffFor(today),
  });
  if (job) {
    const result = await collectFeed(env, job.feed_id);
    await finishJob(env, job, result);
    if (needsRecovery && result.ok && todayReport?.status === "error") {
      const newer = await d1One(
        env,
        `SELECT 1 AS found FROM feeds WHERE last_collected_at > ? LIMIT 1`,
        [todayReport.generated_at]
      );
      if (newer && Number(todayReport.attempts) < 3) {
        const regenerated = await generateDailyFor(env, now, { note: "실패 후 재생성" });
        if (regenerated.created && regenerated.report && regenerated.report.items.length > 0) {
          await setMeta(env, "first_edition_at", now.toISOString());
        }
      }
    }
    await d1Run(
      env,
      `UPDATE collection_runs SET status = ?, finished_at = ?, note = ? WHERE id = ?`,
      [
        result.ok ? "ok" : "error",
        new Date().toISOString(),
        result.ok ? `수집: ${job.feed_id}` : `실패: ${job.feed_id}`,
        runId,
      ]
    );
    return { type: "collect", job, result };
  }
  if (needsRecovery && now >= new Date(kstCutoffFor(today).getTime() + VISIBLE_AFTER_MINUTES * 60000)) {
    const regenerated = await generateDailyFor(env, now, { note: "지연 생성" });
    if (regenerated.created && regenerated.report && regenerated.report.items.length > 0) {
      await setMeta(env, "first_edition_at", now.toISOString());
      await d1Run(
        env,
        `UPDATE collection_runs SET status = 'ok', finished_at = ?, note = ? WHERE id = ?`,
        [new Date().toISOString(), "지연 생성", runId]
      );
      return { type: "late_generate" };
    }
  }
  await d1Run(
    env,
    `UPDATE collection_runs SET status = 'skipped', finished_at = ?, note = ? WHERE id = ?`,
    [new Date().toISOString(), "대기 중인 피드 없음", runId]
  );
  return { type: "idle" };
}

function statusLabel(status) {
  return ({
    ok: "정상",
    partial: "일부 실패",
    error: "수집 실패",
    empty: "글 없음",
    never: "미수집",
    skipped: "건너뜀",
    running: "진행 중",
    idle: "대기",
    failed: "실패",
  })[status] || status;
}

function itemHtml(item) {
  const url = safeUrl(item.url);
  const link = url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">원문 보기</a>`
    : "";
  const summary = item.ai
    ? `<section><h3>AI 요약</h3><p>${escapeHtml(item.summary)}</p></section>`
    : "";
  const warning = item.warning
    ? `<p class="warning">${escapeHtml(item.warning)}</p>`
    : "";
  return `<article class="card">
    <div class="card-head">
      <span class="rank">${Number(item.index)}</span>
      <span class="pill">${escapeHtml(item.topic)}</span>
      ${item.domestic ? '<span class="pill alt">국내</span>' : ""}
      ${item.aiAllowed
        ? (item.ai ? '<span class="pill ai">AI 요약</span>' : '<span class="pill">원문만</span>')
        : '<span class="pill">원문 출처</span>'}
      <time datetime="${escapeHtml(item.publishedAt)}">${escapeHtml(formatKstTime(item.publishedAt))} KST</time>
    </div>
    <h2>${escapeHtml(item.title)}</h2>
    ${item.ai && item.translation ? '<p>'+escapeHtml(item.translation)+'</p>' : ''}
    <p class="meta">${escapeHtml(item.source)} · ${escapeHtml(formatKstDate(item.publishedAt))}</p>
    ${summary}
    <section><h3>원문 설명</h3><p>${escapeHtml(item.text || "원문 설명이 없어요.")}</p></section>
    ${warning}
    <p>${link}</p>
  </article>`;
}

function editionHtml(report, { isToday, hidden }) {
  if (!report) {
    return `<section class="panel empty-panel">
      <h2>아직 표시할 브리핑이 없어요</h2>
      <p>피드 수집을 마친 뒤 별도 요청으로 첫판을 생성해 주세요.</p>
    </section>`;
  }
  return `<section class="edition">
    <div class="edition-head">
      <div>
        <p class="eyebrow">${isToday ? "오늘의 브리핑" : "지난 브리핑"}</p>
        <h2>${escapeHtml(formatKstDate(report.date))}</h2>
      </div>
      <span class="badge ${escapeHtml(report.status)}">${escapeHtml(statusLabel(report.status))}</span>
    </div>
    <p class="meta">생성 ${escapeHtml(formatKstDateTime(report.generatedAt))} · 표시 ${escapeHtml(formatKstDateTime(report.visibleAt))} · ${report.items.length}건</p>
    ${report.note ? `<p class="notice">${escapeHtml(report.note)}</p>` : ""}
    ${hidden ? '<p class="notice">오늘 판은 08:15에 생성되어 08:30 KST부터 표시돼요. 지금은 지난 판을 보여드려요.</p>' : ""}
    <div class="items">${report.items.map(itemHtml).join("")}</div>
  </section>`;
}

async function releasedEdition(env, now) {
  const day = kstDateKey(now);
  const yesterday = addDaysToKey(day, -1);
  const release = (key) => kstCutoffFor(key).getTime() + 60000 * VISIBLE_AFTER_MINUTES;

  // Only released daily editions are readable. No URL parameters select an archive.
  const rows = await d1All(env,
    `SELECT id, date, visible_at, items FROM reports
     WHERE kind = 'daily' AND id IN (?, ?) AND date = id
       AND status IN ('ok', 'partial') AND visible_at <= ?
     ORDER BY date DESC LIMIT 2`, [day, yesterday, now.toISOString()]);
  let shown = null;
  for (const row of rows) {
    const visible = parseIso(row.visible_at);
    if (!visible || now < visible || now.getTime() < release(row.id)) continue;
    let items;
    try { items = JSON.parse(row.items); } catch { continue; }
    if (!Array.isArray(items)) continue;
    const cards = [];
    for (const item of items.slice(0, EDITION_SIZE)) {
      if (!item?.title || !item.url) continue;
      let url;
      try { url = normalizePublicUrl(safeUrl(item.url)); } catch { continue; }
      const verified = item.aiAllowed === true && item.ai === true && item.summary && item.evidence;
      cards.push({
        title: redactText(item.title).slice(0, 300),
        source: redactText(item.source || new URL(url).hostname).slice(0, 90),
        publishedAt: item.publishedAt,
        url,
        ...(verified && editorialReason(item.reason) ? {selection:editorialReason(item.reason)} : {}),
        ...(verified && item.translation ? { translation:verifiedTranslation(item.translation, item.title) } : {}),
        ...(verified && Number.isInteger(item.rank) && item.rank > 0 && item.rank<=5 ? {rank:item.rank} : {}),
        summary: verified ? redactText(item.summary).slice(0, SOLAR_MAX_SUMMARY) : "",
      });
    }
    if (cards.length) { shown = { day: row.id, items: cards }; break; }
  }
  return shown;
}

// Password-free readers see only the same released headlines as the homepage.
// Never use candidateItems here. It contains private feeds and unpublished items.
async function publicHeadlines(env, cutoff) {
  const shown = await releasedEdition(env, new Date());
  return (shown?.items || []).filter(item => {
    const age = +cutoff - Date.parse(item.publishedAt);
    return age >= 0 && age < 86400000;
  });
}

async function readerResponse(request, env, now, nonce) {
  const day = kstDateKey(now);
  const todayDue = +kstCutoffFor(day) + 60000 * VISIBLE_AFTER_MINUTES;
  const shown = request.method === "HEAD" ? null : await releasedEdition(env, now);
  const pending = shown?.day !== day;
  const refresh = pending && now.getTime() >= todayDue
    ? new Date(Math.min(Date.parse(kstNextVisibleIso(now)), now.getTime() + 5 * 60000)).toISOString()
    : kstNextVisibleIso(now);
  const waiting = !pending ? "" : now.getTime() < todayDue
    ? "오늘 소식은 오전 8시 30분에 공개돼요."
    : "오늘 발행된 소식이 아직 없어요. 5분 뒤에 다시 확인할게요.";
  const response = htmlResponse(readerPage({
    day: shown?.day || day, calendarDay: day, items: shown?.items || [], refreshAt: refresh, waiting, naver: naverReady(env)
  }), nonce);
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
}

async function renderHome(request, env, now) {
  const prefs = await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  const day = kstDateKey(now);
  const cutoff = kstCutoffFor(day);
  const todayRow = await d1One(
    env,
    `SELECT * FROM reports WHERE id = ? AND kind = 'daily'`,
    [day]
  );
  const today = todayRow ? await fetchReport(todayRow) : null;
  const visible = Boolean(today && now >= parseIso(today.visibleAt));
  const previousRows = await d1All(
    env,
    `SELECT * FROM reports WHERE kind = 'daily' AND id != ? ORDER BY date DESC LIMIT 3`,
    [day]
  );
  const previous = [];
  for (const row of previousRows) {
    const report = await fetchReport(row);
    if (report) previous.push(report);
  }
  const shown = visible ? today : (previous[0] || null);
  const hiddenToday = Boolean(today && !visible);
  const firstEdition = await getMeta(env, "first_edition_at");
  const bootstrap = !firstEdition;
  const feeds = await d1All(
    env,
    `SELECT id, name, topic, last_status, last_collected_at, ai_allowed, enabled
     FROM feeds ORDER BY id`
  );
  const catalog = await dynamicCatalog(env);
  const solar = await d1One(env, `SELECT * FROM solar_usage WHERE day = ?`, [day]);
  const feedRows = feeds.length
    ? feeds
    : catalog.map((feed) => ({
        id: feed.id,
        name: feed.name,
        topic: feed.topic,
        last_status: "never",
        last_collected_at: null,
        ai_allowed: feed.aiAllowed,
        enabled: 1,
      }));
  const feedOptions = catalog.map((feed) => {
    const row = feedRows.find((candidate) => candidate.id === feed.id);
    const isDisabled = disabled.has(feed.id) || !row?.enabled;
    return `<option value="${escapeHtml(feed.id)}"${isDisabled ? " disabled" : ""}>${escapeHtml(feed.name)}</option>`;
  }).join("");
  const feedStatusRows = feedRows.map((row) => {
    const isDisabled = disabled.has(row.id) || !row.enabled;
    return `<tr class="${isDisabled ? "disabled-row" : ""}">
      <td>${escapeHtml(row.name)}</td>
      <td>${row.ai_allowed ? "허용" : "원문만"}</td>
      <td>${escapeHtml(statusLabel(row.last_status))}</td>
      <td>${row.last_collected_at ? escapeHtml(formatKstDateTime(row.last_collected_at)) : "-"}</td>
      <td>${isDisabled ? "꺼짐" : "사용"}</td>
    </tr>`;
  }).join("");
  const solarLabel = solar?.status === "ok"
    ? "요약 사용"
    : solar?.status === "skipped"
      ? "원문 설명만"
      : solar?.status === "failed"
        ? "요약 실패"
        : "대기";
  const page = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f172a">
<meta name="visible-at" content="${escapeHtml(today?.visibleAt || "")}" data-refresh-at="${escapeHtml(kstNextVisibleIso(now))}">
<title>아침 브리핑</title>
<style nonce="__CSP_NONCE__">
:root { color-scheme: light dark; --bg: #f6f7fb; --card: #ffffff; --ink: #111827; --muted: #5b6472; --line: #dbe1ea; --accent: #1d4ed8; --accent-ink: #ffffff; --warn: #92400e; --warn-bg: #fef3c7; }
@media (prefers-color-scheme: dark) { :root { --bg: #0b1020; --card: #141b2d; --ink: #e8edf7; --muted: #a4aed0; --line: #2a3550; --accent: #93b4ff; --accent-ink: #0b1020; --warn: #fde68a; --warn-bg: #3b2a10; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif; line-height: 1.55; }
main { max-width: 760px; margin: 0 auto; padding: 20px 16px 48px; }
header { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; justify-content: space-between; margin-bottom: 18px; }
.header-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.table-scroll { width: 100%; overflow-x: auto; }
h1 { font-size: 1.5rem; line-height: 1.25; margin: 0 0 4px; }
h2 { font-size: 1.2rem; margin: 0 0 6px; }
h3 { font-size: 0.95rem; margin: 14px 0 4px; color: var(--muted); }
p { margin: 6px 0; }
a { color: var(--accent); }
a.button, button, .button { display: inline-block; border: 0; border-radius: 10px; padding: 11px 14px; background: var(--accent); color: var(--accent-ink); font: inherit; font-weight: 700; text-decoration: none; }
a.button.secondary, button.secondary { background: transparent; color: var(--accent); border: 1px solid var(--line); }
button:disabled { opacity: 0.55; }
select, input { font: inherit; padding: 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); color: var(--ink); }
.panel, .edition, .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 16px; margin: 12px 0; }
.eyebrow { margin: 0; color: var(--muted); font-size: 0.85rem; }
.meta { color: var(--muted); font-size: 0.88rem; }
.notice { background: var(--warn-bg); color: var(--warn); border-radius: 10px; padding: 10px 12px; }
.warning { background: var(--warn-bg); color: var(--warn); border-radius: 10px; padding: 8px 10px; font-size: 0.9rem; }
.badge { display: inline-block; border-radius: 999px; padding: 5px 10px; font-size: 0.8rem; font-weight: 700; background: var(--line); color: var(--ink); white-space: nowrap; }
.badge.ok, .badge.partial { background: #dcfce7; color: #14532d; }
.badge.error, .badge.failed { background: #fee2e2; color: #991b1b; }
.badge.empty { background: #e5e7eb; color: #374151; }
.card-head { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
.rank { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); font-weight: 800; font-size: 0.85rem; }
.pill { border: 1px solid var(--line); border-radius: 999px; padding: 3px 8px; font-size: 0.75rem; color: var(--muted); }
.pill.alt { border-color: #bfdbfe; color: #1e40af; }
.pill.ai { border-color: #bbf7d0; color: #166534; }
.time { margin-left: auto; color: var(--muted); font-size: 0.8rem; }
.items { display: grid; gap: 12px; }
.card h2 { font-size: 1.08rem; }
.card p { overflow-wrap: anywhere; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0; }
.row select { flex: 1 1 240px; }
table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
th, td { text-align: left; padding: 7px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 700; }
.disabled-row { opacity: 0.55; }
details { margin: 12px 0; }
summary { cursor: pointer; font-weight: 700; }
.status-line { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
#action-status { min-height: 1.5em; color: var(--muted); font-size: 0.9rem; }
@media (max-width: 420px) { main { padding: 16px 12px 40px; } h1 { font-size: 1.3rem; } .time { margin-left: 0; width: 100%; } .header-actions { width: 100%; justify-content: flex-start; } .table-scroll { margin: 0 -4px; } .row select { min-width: 0; } }
</style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>아침 브리핑 관리</h1>
      <p class="meta">${escapeHtml(formatKstDate(now.toISOString()))} · KST</p>
    </div>
    <div class="header-actions">
      <a class="button secondary" href="/">공개 브리핑</a>
      <a class="button secondary" href="/sources">공식 출처 찾기 · RSS 등록</a>
      <a class="button secondary" href="/admin/now">관리자 키워드 수정 · 즉시 조회</a>
      <a class="button secondary" href="/settings">관심사 설정</a>
    </div>
  </header>

  ${bootstrap ? '<p class="notice">첫 브리핑은 08:00~08:14에 피드를 수집하고 08:15에 생성해요. 08:30부터 오늘 내용이 표시돼요.</p>' : ""}
  ${hiddenToday ? '<p class="notice">오늘 판은 08:15에 생성되어 08:30 KST부터 표시돼요. 지금 보이는 것은 직전 성공 판이에요.</p>' : ""}

  <section class="status-line">
    <span class="badge ${today && !visible ? "empty" : escapeHtml(today ? today.status : "empty")}">${escapeHtml(today && !visible ? "오늘 판 준비 중" : today ? statusLabel(today.status) : "오늘 판 없음")}</span>
    <span class="meta">기준 08:00 KST · 08:15 생성 · 표시 ${escapeHtml(formatKstTime(new Date(cutoff.getTime() + VISIBLE_AFTER_MINUTES * 60000).toISOString()))}부터</span>
    <span class="meta">요약: ${escapeHtml(solarLabel)}</span>
  </section>

  ${editionHtml(shown, { isToday: Boolean(shown && shown.id === day), hidden: hiddenToday && !visible })}

  <form id="refresh-form" class="row">
    <label for="feed-select">피드 수집</label>
    <select id="feed-select" name="feedId">${feedOptions}</select>
    <button id="refresh-button" type="submit">이 피드 수집</button>
  </form>
  <button id="generate-button" class="secondary" type="button">오늘 브리핑 만들기</button>
  <p id="action-status" role="status"></p>

  <details>
    <summary>수집 상태와 피드</summary>
    <div class="table-scroll">
      <table>
        <thead><tr><th>피드</th><th>AI</th><th>상태</th><th>마지막 수집</th><th>사용</th></tr></thead>
        <tbody>${feedStatusRows}</tbody>
      </table>
    </div>
    <p class="meta">원문 출처는 피드에 그대로 남고, 요약은 Solar 허용 피드에만 붙어요. 요약이 없으면 원문 설명을 보여드려요.</p>
  </details>

  <details>
    <summary>사용 방법</summary>
    <p>아침 브리핑은 매일 08:00 KST를 기준으로 지난 24시간 소식을 모아 보여줘요. 08:00~08:14에는 매분 최대 두 곳을 수집하고 08:15에 첫판을 생성해요. 08:15를 놓쳐도 08:30 이후에 자동으로 보완해요. 08:30부터 오늘 내용이 표시돼요.</p>
    <p class="meta">하루 최대 ${EDITION_SIZE}건을 선정해요. 같은 원문은 한 번만 싣고, 각 출처에서 한 건씩 고른 다음 여유가 있으면 더 담아요. 요약이 가능한 기사들은 Solar에 하루 한 번 묶어서 보내요.</p>
    <p class="meta">추가 등록한 출처는 출처별 키워드가 적용돼요. 키워드가 없으면 전체 글에서 골라요. 추가 출처도 선정된 글의 제목과 설명을 Solar에 보내 요약해요.</p>
    <p class="meta">공개판에는 선정된 글의 제목, 출처, 요약과 원문 링크가 표시돼요. 설정과 원문 설명은 이 관리 화면에서만 볼 수 있어요.</p>
  </details>
</main>
<script nonce="__CSP_NONCE__">
(function () {
  var form = document.getElementById('refresh-form');
  var select = document.getElementById('feed-select');
  var button = document.getElementById('refresh-button');
  var status = document.getElementById('action-status');
  if (form && select) {
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      button.disabled = true;
      status.textContent = '수집 중이에요...';
      try {
        var response = await fetch('/api/refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ feedId: select.value })
        });
        var data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || '수집에 실패했어요.');
        status.textContent = '수집을 마쳤어요. 화면을 새로고침해요.';
        setTimeout(function () { location.reload(); }, 600);
      } catch (error) {
        status.textContent = error.message || '수집에 실패했어요.';
        button.disabled = false;
      }
    });
  }
  var generate = document.getElementById('generate-button');
  if (generate) {
    generate.addEventListener('click', async function () {
      generate.disabled = true;
      status.textContent = '첫판을 만드는 중이에요...';
      try {
        var response = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}'
        });
        var data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || '생성에 실패했어요.');
        status.textContent = '첫판을 만들었어요. 화면을 새로고침해요.';
        setTimeout(function () { location.reload(); }, 600);
      } catch (error) {
        status.textContent = error.message || '생성에 실패했어요.';
        generate.disabled = false;
      }
    });
  }
})();
</script>
<script nonce="__CSP_NONCE__">
(function () {
  var meta = document.querySelector('meta[name="visible-at"][data-refresh-at]');
  if (!meta) return;
  const target = Date.parse(meta.getAttribute('data-refresh-at'));
  if (!isFinite(target)) return;

  var reloaded = false;
  function reloadOnce() {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (Date.now() >= target) reloadOnce();
  });

  setTimeout(reloadOnce, Math.max(0, target - Date.now()) + 1000);
})();
</script>
</body>
</html>`;
  return page;
}

function publicReport(report, now) {
  if (!report) return null;
  const serialized = serializeReport(report);
  if (now < parseIso(report.visibleAt)) {
    return { ...serialized, items: [], hidden: true };
  }
  return serialized;
}

async function statusJson(env, now = new Date()) {
  const parts = kstParts(now);
  const day = kstDateKey(now);
  const cutoff = kstCutoffFor(day);
  const todayRow = await d1One(env, `SELECT * FROM reports WHERE id = ? AND kind = 'daily'`, [day]);
  const today = todayRow ? await fetchReport(todayRow) : null;
  const previousRows = await d1All(
    env,
    `SELECT * FROM reports WHERE kind = 'daily' AND id != ? ORDER BY date DESC LIMIT 10`,
    [day]
  );
  const previous = [];
  for (const row of previousRows) {
    const report = await fetchReport(row);
    if (report) previous.push(serializeReport(report));
  }
  const feeds = await d1All(
    env,
    `SELECT id, name, topic, last_status, last_collected_at, last_attempt_at,
            consecutive_failures, ai_allowed, enabled
     FROM feeds ORDER BY id`
  );
  const prefs = await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  const solar = await d1One(env, `SELECT * FROM solar_usage WHERE day = ?`, [day]);
  return {
    ok: true,
    now: now.toISOString(),
    kst: {
      date: day,
      hour: parts.hour,
      minute: parts.minute,
      cutoff: cutoff.toISOString(),
      visibleAt: new Date(cutoff.getTime() + VISIBLE_AFTER_MINUTES * 60000).toISOString(),
    },
    bootstrap: !(await getMeta(env, "first_edition_at")),
    firstEditionAt: await getMeta(env, "first_edition_at"),
    today: publicReport(today, now),
    previous,
    feeds: feeds.map((row) => ({
      id: row.id,
      name: row.name,
      topic: row.topic,
      aiAllowed: Boolean(row.ai_allowed),
      enabled: Boolean(row.enabled),
      disabled: disabled.has(row.id),
      lastStatus: row.last_status,
      lastCollectedAt: row.last_collected_at,
      lastAttemptAt: row.last_attempt_at,
      consecutiveFailures: row.consecutive_failures,
    })),
    solar: solar
      ? {
          day: solar.day,
          status: solar.status,
          model: solar.model,
          requestItems: solar.request_items,
          responseItems: solar.response_items,
          startedAt: solar.started_at,
          finishedAt: solar.finished_at,
        }
      : { day, status: "idle" },
    retention: {
      postsDays: POSTS_RETENTION_DAYS,
      reportsDays: REPORTS_RETENTION_DAYS,
      jobsDays: JOBS_RETENTION_DAYS,
    },
  };
}

async function editionsJson(env, limit = 30, now = new Date()) {
  const day = kstDateKey(now);
  const rows = await d1All(
    env,
    `SELECT * FROM reports WHERE kind = 'daily' ORDER BY date DESC LIMIT ?`,
    [limit]
  );
  const editions = [];
  for (const row of rows) {
    const report = await fetchReport(row);
    if (!report) continue;
    if (report.date === day && now < parseIso(report.visibleAt)) continue;
    const serialized = publicReport(report, now);
    editions.push({
      ...serialized,
      itemCount: serialized.items.length,
      aiCount: serialized.items.filter((item) => item.ai).length,
    });
  }
  return { ok: true, editions };
}

async function handleRefresh(env, body) {
  const feedId = typeof body?.feedId === "string" ? body.feedId.trim() : "";
  if (!feedId) return jsonResponse({ ok: false, error: "피드 ID를 하나 지정해 주세요." }, 400);
  await ensureFeeds(env);
  const feed = await d1One(env, `SELECT id, name, enabled FROM feeds WHERE id = ?`, [feedId]);
  if (!feed) return jsonResponse({ ok: false, error: "피드를 찾을 수 없어요." }, 404);
  if (!feed.enabled) return jsonResponse({ ok: false, error: "비활성 피드예요." }, 400);
  const prefs = await loadPrefs(env.DB);
  if (Array.isArray(prefs?.disabled) && prefs.disabled.includes(feedId)) {
    return jsonResponse({ ok: false, error: "관심사 설정에서 꺼진 피드예요." }, 400);
  }
  const result = await collectFeed(env, feedId);
  return jsonResponse({
    ok: result.ok,
    feed: { id: feed.id, name: feed.name },
    result,
    note: result.ok
      ? "수집을 마쳤어요. 첫판은 별도 요청으로 생성해 주세요."
      : "수집에 실패했어요. 잠시 뒤 다시 시도해 주세요.",
  }, result.ok ? 200 : 502);
}

async function handleGenerate(env, body, now) {
  const readyAt = new Date(kstCutoffFor(kstDateKey(now)).getTime() + GENERATE_READY_MINUTES * 60 * 1000);
  if (now.getTime() < readyAt.getTime()) {
    return jsonResponse({
      ok: false,
      error: "수집이 끝나는 오전 8시 15분부터 생성할 수 있어요.",
    }, 409);
  }
  const force = body?.force === true;
  const result = await generateDailyFor(env, now, { force, note: force ? "명시적 재생성" : "첫판 생성" });
  if (!result.report) {
    return jsonResponse({ ok: false, error: "아직 생성할 수 없어요. 잠시 후 다시 시도해 주세요." }, 409);
  }
  if (result.report.items.length === 0 && result.report.status === "empty") {
    return jsonResponse({
      ok: false,
      error: "생성할 글이 없어요. 피드 수집 상태를 확인한 뒤 다시 시도해 주세요.",
      report: publicReport(result.report, new Date()),
    }, 409);
  }
  await setMeta(env, "first_edition_at", now.toISOString());
  return jsonResponse({ ok: true, created: result.created, report: publicReport(result.report, new Date()) });
}

export { ensureFeeds, collectFeed, kstCutoffFor, kstDateKey, kstParts };

export default {
  async scheduled(event, env, ctx) {
    const now = new Date();
    const result = await scheduledTick(env, now);
    console.log(JSON.stringify({
      trigger: event?.cron || "scheduled",
      now: now.toISOString(),
      type: result.type,
    }));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === "http:") {
      return new Response(null, {
        status: 308,
        headers: {
          location: `https://${url.host}${url.pathname}${url.search}`,
          "cache-control": "no-store",
        },
      });
    }
    const nonce = randomNonce();
    if (["GET", "HEAD"].includes(request.method) && ["/", "/index.html"].includes(url.pathname)) {
      return readerResponse(request, env, new Date(), nonce);
    }
    // The classroom routes never acquire administrator privileges, even if
    // the browser also has cached Basic credentials for a management page.
    if (["/favicon.ico", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"].includes(url.pathname)) {
      return new Response(null, { status: 204 });
    }
    if (["/saved","/saved/"].includes(url.pathname)) {
      if (!["GET","HEAD"].includes(request.method)) return new Response(null,{status:405});
      const response=htmlResponse(shelfPage(),nonce);
      response.headers.set("X-Robots-Tag","noindex, nofollow, noarchive");
      return request.method === "HEAD" ? new Response(null,{headers:response.headers}):response;
    }
    if(url.pathname === "/api/briefing/update"){
      if(request.method!=="POST")return jsonResponse({ok:false},405);
      if(!sameOrigin(request,env))return jsonResponse({ok:false},403);
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return jsonResponse({ok:false},415);
      let data;
      try{data=JSON.parse(await readTextLimited(request,96));}catch{return jsonResponse({ok:false},400);}
      if(!data||Object.keys(data).length!==1||!Number.isInteger(data.slot))return jsonResponse({ok:false},400);
      try{
        // Finishing the shared index must not depend on this tab remaining open.
        const updating=retryPublicIndex(env.DB,data.slot,new Date(),env);
        if(ctx?.waitUntil)ctx.waitUntil(updating.catch(()=>{}));
        const state=await updating;
        return jsonResponse(state,state.ok?200:400);
      }catch{return jsonResponse({ok:false},503);}
    }
    if(url.pathname === "/api/briefing"){
      if(request.method!=="GET")return jsonResponse({ok:false},405);
      try {return jsonResponse(await publicIssues(env.DB,new Date(),env));}
      catch{return jsonResponse({ok:false,error:"공개 자료를 불러오지 못했어요."},503);}
    }
    if(url.pathname==="/api/now/x-counts"){
      if(request.method!=="POST")return jsonResponse({ok:false},405);
      if(!sameOrigin(request,env))return jsonResponse({ok:false},403);
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return jsonResponse({ok:false},415);
      let data;
      try{data=JSON.parse(await readTextLimited(request,1024));}catch{return jsonResponse({ok:false},400);}
      if(!data||Object.keys(data).length!==1||!Array.isArray(data.ids))return jsonResponse({ok:false},400);
      try{
        const value=await groupReactions(env,data.ids);
        return jsonResponse(value,value.ok?200:400);
      }catch{return jsonResponse({ok:true,items:[],state:"unavailable"});}
    }
    if (url.pathname === "/api/now/naver") {
      if(!sameOrigin(request,env))return jsonResponse({ok:false,error:"동일 출처 요청만 허용해요."},403);
      return naverReader(request,env);
    }
    if (url.pathname === "/api/now/solar") {
      if (!sameOrigin(request, env)) return jsonResponse({ok:false,error:"동일 출처 요청만 허용해요."},403);
      return solarReader(request,env);
    }
    if (url.pathname === "/api/x/alerts") {
      if (!sameOrigin(request,env))return jsonResponse({ok:false,error:"동일 출처 요청만 허용해요."},403);
      return alertsReader(request);
    }
    if (url.pathname === "/now" || url.pathname === "/now/") {
      if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
      const response = htmlResponse(nowPage({
        classroom: true, naver: naverReady(env), keywords: ["우주", "최신 기술", "AI", "지진", "증시"],
      }), nonce);
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
    }
    if (["/api/now","/api/now/search","/api/now/x"].includes(url.pathname)) {
      if (!sameOrigin(request, env)) return jsonResponse({ ok: false, error: "동일 출처 요청만 허용해요." }, 403);
      return personalApi(request, env, url.pathname !== "/api/now", publicHeadlines, { classroom: true, posts: url.pathname === "/api/now/x" });
    }
    if (!await isAuthorized(request, env)) return unauthorizedResponse();
    if (url.pathname === "/admin/now" && ["GET", "HEAD"].includes(request.method)) {
      const prefs = await loadPrefs(env.DB);
      const daily = await personalEdition(env, prefs, new Date(), candidateItems).catch(() => null);
      const response = htmlResponse(nowPage({ keywords: prefs.keywords, nonce, daily, enabled: prefs.autoSearch }), nonce);
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
    }
    if (url.pathname === "/api/admin/now" || url.pathname === "/api/admin/now/search") {
      if (!sameOrigin(request, env)) return jsonResponse({ ok: false, error: "동일 출처 요청만 허용해요." }, 403);
      return personalApi(request, env, url.pathname === "/api/admin/now/search", candidateItems);
    }
    if (request.method === "GET" && url.pathname === "/admin") {
      return htmlResponse(await renderHome(request, env, new Date()), nonce);
    }
    if (request.method === "GET" && url.pathname === "/api/status") {
      return jsonResponse(await statusJson(env, new Date()));
    }
    if (request.method === "GET" && url.pathname === "/api/editions") {
      return jsonResponse(await editionsJson(env));
    }
    if (request.method === "POST" && url.pathname === "/api/refresh") {
      if (!sameOrigin(request, env)) {
        return jsonResponse({ ok: false, error: "동일 출처 요청만 허용해요." }, 403);
      }
      let body = {};
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: "요청 본문을 해석할 수 없어요." }, 400);
      }
      return handleRefresh(env, body);
    }
    if (request.method === "POST" && url.pathname === "/api/generate") {
      if (!sameOrigin(request, env)) {
        return jsonResponse({ ok: false, error: "동일 출처 요청만 허용해요." }, 403);
      }
      let body = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }
      return handleGenerate(env, body, new Date());
    }
    if (request.method === "GET" && url.pathname === "/sources") {
      return sourcePage();
    }
    if (url.pathname === "/api/sources" || url.pathname.startsWith("/api/sources/")) {
      if (request.method === "POST" && !sameOrigin(request, env)) {
        return jsonResponse({ ok: false, error: "동일 출처 요청만 허용해요." }, 403);
      }
      return sourcesApi(request, env, CATALOG);
    }
    if (url.pathname === "/settings") {
      return preferencesRoute(request, env, await dynamicCatalog(env));
    }
    return jsonResponse({ ok: false, error: "지원하지 않는 경로예요." }, 404);
  },
};

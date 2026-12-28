// Official-institution discovery for the morning briefing.
// ES module with no runtime dependencies: Wikidata lookups plus a single
// homepage scan for a same-host RSS/Atom link. All network work is bounded
// by one six-second deadline and every external URL must pass public-feed's
// normalizePublicUrl.

import { normalizePublicUrl } from "./public-feed.js";

const TOTAL_BUDGET_MS = 6000;
const MAX_KEYWORD_LENGTH = 120;
// Entity records contain all claims. Some established organizations exceed 512 KiB.
const MAX_JSON_BYTES = 1024 * 1024;
const MAX_HTML_BYTES = 128 * 1024;
const MAX_REDIRECTS = 3;
const OFFICIAL_HOME_TERM = "@official-home";

const WIKIDATA_HOSTS = new Set(["www.wikidata.org", "wikidata.org"]);
const ALLOWED_P31 = new Set([
  "Q163740", // nonprofit organization
  "Q31855", // research institute
  "Q3918", // university
  "Q43229", // organization
  "Q182955", // company
  "Q783794", // business
]);
const REJECTED_P31 = new Set(["Q5"]); // human
const SOUTH_KOREA = "Q884";
const DEFUNCT_PROPERTY = "P576"; // dissolved, date or point in time

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
const URL_SCHEME_NAME_RE = /^(?:https?|ftp|ftps|mailto|tel|javascript|data|file|chrome|about|wss?):/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const API_KEY_RE = /^(?:sk|pk|ghp|gho|github_pat|AKIA|AIza)[_-][A-Za-z0-9_-]{16,}$/;
const BEARER_RE = /^bearer\s+[A-Za-z0-9_-]{20,}$/i;
const RANDOM_TOKEN_RE = /^(?:[A-Za-z0-9_-]{32,}|[A-Fa-f0-9]{32,})$/;
const RRN_RE = /\b\d{6}-?\d{7}\b/;
const MOBILE_RE = /\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/;
const ACCOUNT_RE = /\b\d{2,6}-\d{2,6}-\d{4,6}\b/;
const LABELED_ID_RE = /(?:여권|주민등록|주민번호|계좌번호|카드번호)\s*(?:번호)?\s*[:：]?\s*[A-Za-z0-9-]{6,}/i;
const NUMERIC_RE = /^\d[\d\s().-]*$/;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ATTRIBUTE_PATTERN = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

export async function institutionCandidates(keyword) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("시간 초과"));
    }, TOTAL_BUDGET_MS);
  });

  try {
    const work = discover(keyword, controller.signal).catch(() => []);
    return await Promise.race([work, deadline]);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function discover(keyword, signal) {
  const value = validateKeyword(keyword);
  if (!value) return [];

  const language = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/.test(value) ? "ko" : "en";
  const search = await fetchJson(wikidataSearchUrl(value, language), signal);
  const match = findExactMatch(search, value);
  if (!match) return [];

  const entity = await fetchEntity(match.id, signal);
  if (!entity) return [];

  const candidate = await buildCandidate(entity, match.label || value, signal);
  return candidate ? [candidate] : [];
}

function validateKeyword(raw) {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MAX_KEYWORD_LENGTH) return null;
  if (/[\u0000-\u001F\u007F]/.test(value)) return null;
  if (URL_SCHEME_RE.test(value) || URL_SCHEME_NAME_RE.test(value) || /^www\./i.test(value) || value.includes("://")) return null;
  if (/[\/\\]/.test(value)) return null;
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(value)) return null;
  if (/:\d+(?:\/|$)/.test(value)) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) || value.startsWith("[")) return null;
  if (/[?#]/.test(value)) return null;
  if (value.startsWith("@")) return null;
  if (EMAIL_RE.test(value)) return null;
  if (value.includes("@")) return null;
  if (JWT_RE.test(value)) return null;
  if (API_KEY_RE.test(value)) return null;
  if (BEARER_RE.test(value)) return null;
  if (RANDOM_TOKEN_RE.test(value)) return null;
  if (RRN_RE.test(value)) return null;
  if (MOBILE_RE.test(value)) return null;
  if (ACCOUNT_RE.test(value)) return null;
  if (LABELED_ID_RE.test(value)) return null;
  if (NUMERIC_RE.test(value)) return null;
  if (digitRatio(value) >= 0.6 && digitCount(value) >= 4) return null;
  if (!/[^\s\d]/.test(value)) return null;

  try {
    const decoded = decodeURIComponent(value);
    if (decoded !== value) {
      if (
        URL_SCHEME_RE.test(decoded) ||
        /^www\./i.test(decoded) ||
        EMAIL_RE.test(decoded) ||
        decoded.includes("@") ||
        NUMERIC_RE.test(decoded)
      ) {
        return null;
      }
    }
  } catch {
    return null;
  }

  return value;
}

function digitCount(value) {
  return (value.match(/\d/g) || []).length;
}

function digitRatio(value) {
  const compact = value.replace(/\s/g, "");
  if (!compact) return 0;
  return digitCount(compact) / compact.length;
}

function wikidataSearchUrl(keyword, language) {
  const url = new URL("https://www.wikidata.org/w/api.php");
  url.searchParams.set("action", "wbsearchentities");
  url.searchParams.set("language", language);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "3");
  url.searchParams.set("search", keyword);
  return url.toString();
}

function findExactMatch(data, keyword) {
  const results = Array.isArray(data?.search) ? data.search : [];
  const normalized = normalizeName(keyword);
  const matches = results.filter(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      typeof entry.id === "string" &&
      /^Q\d+$/.test(entry.id) &&
      namesMatch(entry, normalized)
  );
  return matches.length === 1 ? matches[0] : null;
}

function namesMatch(entry, normalized) {
  if (normalizeName(entry.label) === normalized) return true;
  return aliasValues(entry).some((alias) => normalizeName(alias) === normalized);
}

function aliasValues(entry) {
  const source = entry.aliases ?? entry.alias;
  if (Array.isArray(source)) return source;
  if (source && typeof source === "object") {
    return Object.values(source).flat();
  }
  return [];
}

function normalizeName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function wikidataEntityUrl(qid) {
  const url = new URL("https://www.wikidata.org/w/api.php");
  url.searchParams.set("action", "wbgetentities");
  url.searchParams.set("props", "claims");
  url.searchParams.set("format", "json");
  url.searchParams.set("ids", qid);
  return url.toString();
}

async function fetchEntity(qid, signal) {
  const data = await fetchJson(wikidataEntityUrl(qid), signal);
  const entity = data?.entities?.[qid];
  return entity && entity.claims ? entity : null;
}

async function fetchJson(url, signal) {
  const response = await fetchWithRedirects(url, signal, (candidate) => isWikidataUrl(candidate));
  return readJson(response);
}

async function buildCandidate(entity, label, signal) {
  const claims = entity.claims || {};
  const types = claimIds(claims, "P31");
  if (!types.length) return null;
  if (types.some((id) => REJECTED_P31.has(id))) return null;
  if (!types.some((id) => ALLOWED_P31.has(id))) return null;
  if (hasClaim(claims, DEFUNCT_PROPERTY)) return null;

  const websites = claimValues(claims, "P856");
  for (const rawWebsite of websites) {
    const homepage = safeNormalize(rawWebsite);
    if (!homepage) continue;
    const feed = await findOfficialFeed(homepage, signal);
    if (!feed) continue;
    return {
      name: String(label || "").trim().slice(0, 300),
      url: feed,
      proof: homepage,
      domestic: claimIds(claims, "P17").includes(SOUTH_KOREA),
      terms: [OFFICIAL_HOME_TERM],
      institution: true,
    };
  }
  return null;
}

async function findOfficialFeed(homepage, signal) {
  const response = await fetchWithRedirects(homepage, signal, (candidate) => sameOrigin(candidate, homepage));
  const html = await readLimitedText(response, MAX_HTML_BYTES);
  for (const rawFeed of extractRssLinks(html)) {
    let resolved;
    try {
      resolved = new URL(rawFeed, homepage).toString();
    } catch {
      continue;
    }
    let feed;
    try {
      feed = normalizePublicUrl(resolved);
    } catch {
      continue;
    }
    if (!isHttpsUrl(feed) || !sameOrigin(feed, homepage)) continue;
    return feed;
  }
  return null;
}

async function fetchWithRedirects(startUrl, signal, isAllowed) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!isAllowed(current)) throw new Error("허용되지 않은 주소예요");
    const response = await fetch(current, {
      redirect: "manual", signal,
      headers: { "User-Agent": "MorningBriefing/1.0 (+https://brief.aajoayo.com/)" },
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      response.body?.cancel().catch(() => {});
      const location = response.headers.get("location");
      if (!location) throw new Error("리디렉션 위치가 없어요");
      let next;
      try {
        next = new URL(location, current);
      } catch {
        throw new Error("안전한 리디렉션이 아니에요");
      }
      if (!isAllowed(next.toString())) throw new Error("허용되지 않은 리디렉션이에요");
      const normalized = safeNormalize(next.toString());
      if (!normalized || !isAllowed(normalized)) throw new Error("허용되지 않은 리디렉션이에요");
      current = normalized;
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }
  throw new Error("리디렉션이 너무 많아요");
}

async function readJson(response) {
  const text = await readLimitedText(response, MAX_JSON_BYTES);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("JSON 응답을 읽지 못했어요");
  }
}

async function readLimitedText(response, limit) {
  if (!response.body && typeof response.text === "function") {
    return (await response.text()).slice(0, limit);
  }
  if (!response.body) throw new Error("응답 본문이 비어 있어요");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = limit - total;
      if (value.byteLength > remaining) {
        if (remaining > 0) chunks.push(value.slice(0, remaining));
        total = limit;
        reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The stream may already be cancelled.
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function safeNormalize(raw) {
  if (typeof raw !== "string") return null;
  try {
    const value = normalizePublicUrl(raw);
    return isHttpsUrl(value) ? value : null;
  } catch {
    return null;
  }
}

function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isWikidataUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && WIKIDATA_HOSTS.has(url.hostname.toLowerCase().replace(/\.$/, ""));
  } catch {
    return false;
  }
}

function sameOrigin(left, right) {
  try {
    const a = new URL(left);
    const b = new URL(right);
    return (
      a.protocol === "https:" &&
      b.protocol === "https:" &&
      a.origin === b.origin &&
      !a.username &&
      !a.password &&
      !b.username &&
      !b.password
    );
  } catch {
    return false;
  }
}

function extractRssLinks(html) {
  const links = [];
  let index = 0;
  while (index < html.length) {
    if (html.startsWith("<!--", index)) {
      const end = html.indexOf("-->", index + 4);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (html.startsWith("<![CDATA[", index)) {
      const end = html.indexOf("]]>", index + 9);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (html[index] !== "<") {
      const next = html.indexOf("<", index + 1);
      if (next < 0) break;
      index = next;
      continue;
    }
    const tagEnd = findTagEnd(html, index);
    if (tagEnd < 0) break;
    const raw = html.slice(index + 1, tagEnd);
    const tagName = /^([^\s/>]+)/.exec(raw);
    if (tagName && tagName[1].toLowerCase() === "link") {
      const attrs = parseAttributes(raw);
      if (isFeedLink(attrs)) {
        if (attrs.href) links.push(attrs.href);
      }
    }
    index = tagEnd + 1;
  }
  return links;
}

function isFeedLink(attrs) {
  const rel = String(attrs.rel || "").toLowerCase().split(/\s+/);
  if (!rel.includes("alternate")) return false;
  const type = String(attrs.type || "").toLowerCase();
  return type.includes("rss+xml") || type.includes("atom+xml");
}

function parseAttributes(raw) {
  const attrs = {};
  ATTRIBUTE_PATTERN.lastIndex = 0;
  let match;
  while ((match = ATTRIBUTE_PATTERN.exec(raw))) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

function findTagEnd(html, start) {
  let quote = null;
  for (let index = start + 1; index < html.length; index += 1) {
    const character = html[index];
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return -1;
}

function claimIds(claims, property) {
  const ids = [];
  for (const value of claimValues(claims, property)) {
    if (typeof value === "string") {
      ids.push(value);
    } else if (value && typeof value === "object" && typeof value.id === "string") {
      ids.push(value.id);
    }
  }
  return unique(ids);
}

function claimValues(claims, property) {
  const statements = claims?.[property];
  if (!Array.isArray(statements)) return [];
  const values = [];
  for (const statement of statements) {
    const value = statement?.mainsnak?.datavalue?.value;
    if (value === undefined || value === null) continue;
    values.push(value);
  }
  return values;
}

function hasClaim(claims, property) {
  return Array.isArray(claims?.[property]) && claims[property].length > 0;
}

function unique(values) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}
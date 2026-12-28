// Cloudflare Worker public RSS/Atom reader. ES module, no runtime dependencies.
import { parseFeedXml, readFeedRoot, readFeedTitle } from "./feeds.js";

const MAX_URL_CHARS = 1500;
const MAX_BODY_BYTES = 512 * 1024;
const MAX_REDIRECTS = 2;
const FETCH_TIMEOUT_MS = 6000;
const USER_AGENT = "morning-briefing-public/1.0";
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const APP_HOSTS = new Set(["aajoayo.com", "brief.aajoayo.com"]);
const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",
  "metadata.azure.com",
  "instance-data.ec2.internal",
]);
const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
  ".home.arpa",
  ".corp",
  ".test",
  ".example",
  ".invalid",
  ".onion",
];

const SENSITIVE_QUERY = /^(?:access_token|refresh_token|id_token|authentication|auth|authorization|api[_-]?key|apikey|client_secret|key|keys|secret|password|passwd|pwd|session|sessionid|sid|credential|private_key|access_key|bearer|jwt|sig|signature|token)$/;
const SENSITIVE_QUERY_PART = /(?:token|secret|password|passwd|pwd|api[_-]?key|auth|signature|^sig$|credential|^key$|^keys$)/;
const JWT_VALUE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const PATH_SECRET_SEGMENT = /^(?:token|tokens|key|keys|secret|secrets|password|passwd|pwd|auth|authorization|session|sessionid|jsessionid|access|refresh|idtoken|bearer|credential)$/i;

class FeedError extends Error {}

export function normalizePublicUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) throw new Error("URL이 비어 있어요.");
  if (value.length > MAX_URL_CHARS) throw new Error("URL이 너무 길어요. 최대 1500자까지 허용해요.");
  if (/[\u0000-\u0020\u007f]/.test(value)) throw new Error("올바른 https URL 형식이 아니에요.");

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("올바른 https URL 형식이 아니에요.");
  }
  if (url.protocol !== "https:") throw new Error("공개 https 주소만 사용할 수 있어요.");
  if (url.username || url.password) throw new Error("사용자 정보가 포함된 주소는 사용할 수 없어요.");
  if (url.port !== "" && url.port !== "443") throw new Error("지원하지 않는 포트가 있어요.");

  const hostname = normalizeHostname(url.hostname);
  if (!hostname) throw new Error("올바른 https URL 형식이 아니에요.");
  if (isIpLiteral(hostname)) throw new Error("IP 주소는 사용할 수 없어요.");
  if (isBlockedHostname(hostname)) throw new Error("내부나 예약된 주소는 사용할 수 없어요.");
  if (isAppHost(hostname)) throw new Error("앱 자체 도메인은 사용할 수 없어요.");
  url.hostname = hostname;

  for (const [key, entry] of url.searchParams) {
    if (isSensitiveQueryKey(key) || JWT_VALUE.test(entry)) {
      throw new Error("토큰이나 비밀 값이 포함된 주소는 사용할 수 없어요.");
    }
  }
  // The USGS magnitude + time-window filename has two dots like a token.
  const usgsCatalogFeed = url.origin === "https://earthquake.usgs.gov"
    && url.pathname === "/earthquakes/feed/v1.0/summary/4.5_day.atom";
  if (!usgsCatalogFeed && hasSecretPath(url.pathname)) throw new Error("경로에 비밀 값이 포함된 주소는 사용할 수 없어요.");

  url.hash = "";
  return url.toString();
}

// Keep the same source boundary in previews and in subsequent daily editions.
export function isOfficialArticle(articleUrl, sourceUrl) {
  try {
    const article = new URL(articleUrl);
    const source = new URL(sourceUrl);
    if (article.protocol !== "https:" || source.protocol !== "https:") return false;
    const host = normalizeHostname(article.hostname).replace(/^www[.]/, "");
    const agency = normalizeHostname(source.hostname).replace(/^www[.]/, "");
    return !!agency && (host === agency || host.endsWith("." + agency));
  } catch {
    return false;
  }
}

export async function readPublicFeed(rawUrl, { allowEmpty = false } = {}) {
  const start = normalizePublicUrl(rawUrl);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, FETCH_TIMEOUT_MS);
  let timer2;
  const timeout = new Promise((_, reject) => {
    timer2 = setTimeout(() => reject(new Error("피드 요청이 시간 초과했어요.")), FETCH_TIMEOUT_MS);
  });
  timeout.catch(() => {});

  try {
    const work = (async () => {
      const fetched = await fetchWithRedirects(start, controller.signal);
      const xml = await readLimitedBody(fetched.response, MAX_BODY_BYTES);
      return { fetched, xml };
    })();
    work.catch(() => {});
    await Promise.race([work, timeout]);
    if (timedOut) throw new Error("피드 요청이 시간 초과했어요.");
    const { fetched, xml } = await work;
    if (hasDtdOrEntity(xml)) throw new FeedError("DTD나 엔티티를 사용한 피드는 허용하지 않아요.");

    const root = readFeedRoot(xml);
    if (root !== "rss" && root !== "feed") throw new FeedError("RSS나 Atom 피드가 아니에요.");

    const parsed = parseFeedXml(xml, fetched.finalUrl, new Date().toISOString(), { preferDescription: true });
    // A successful keyword query can be a valid but empty RSS channel.
    const emptyResult = allowEmpty && !parsed.items.length && (
      (root === "rss" && /<channel\b[^>]*>[\s\S]*<\/channel\s*>/i.test(xml) && !/<item\b/i.test(xml)) ||
      (root === "feed" && /<\/feed\s*>/i.test(xml) && !/<entry\b/i.test(xml))
    );
    if (!parsed.parsed && !emptyResult) throw new FeedError("RSS나 Atom 피드가 아니에요.");

    const items = parsed.items
      .map((item) => ({ ...item, url: normalizeItemUrl(item.url, fetched.finalUrl) }))
      .filter((item) => item.url);
    if (!items.length && !emptyResult) throw new FeedError("피드에 읽을 수 있는 항목이 없어요.");

    const title = readFeedTitle(xml) || hostnameOf(fetched.finalUrl);
    return { url: start, finalUrl: fetched.finalUrl, title, items };
  } catch (error) {
    if (error instanceof FeedError) throw error;
    if (timedOut || isAbortError(error)) throw new Error("피드 요청이 시간 초과했어요.");
    throw new Error("피드를 읽지 못했어요. 잠시 후 다시 시도해 주세요.");
  } finally {
    clearTimeout(timer);
    clearTimeout(timer2);
  }
}

async function fetchWithRedirects(startUrl, signal) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(current, {
      method: "GET",
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
      },
      signal,
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new FeedError("리디렉션 위치가 없어요.");
      let next;
      try {
        next = new URL(location, current).toString();
      } catch {
        throw new FeedError("안전한 리디렉션이 아니에요.");
      }
      let normalized;
      try {
        normalized = normalizePublicUrl(next);
      } catch {
        throw new FeedError("안전한 리디렉션이 아니에요.");
      }
      if (new URL(normalized).origin !== new URL(current).origin) {
        throw new FeedError("다른 출처로 리디렉션할 수 없어요.");
      }
      current = normalized;
      continue;
    }

    if (!response.ok) throw new FeedError("피드를 불러오지 못했어요.");
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("html") || contentType.includes("xhtml")) {
      throw new FeedError("피드 형식이 아니에요.");
    }
    if (contentType && !/(?:xml|rss\+xml|atom\+xml|text\/plain|application\/octet-stream)/.test(contentType)) {
      throw new FeedError("피드 형식이 아니에요.");
    }
    return { response, finalUrl: current };
  }
  throw new FeedError("리디렉션이 너무 많아요.");
}

async function readLimitedBody(response, limit) {
  if (!response.body) throw new FeedError("피드 본문이 비어 있어요.");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > limit) {
        reader.cancel().catch(() => {});
        throw new FeedError("피드 본문이 너무 커요. 512KiB까지만 읽어요.");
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
  return decodeXml(bytes);
}

function decodeXml(bytes) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const match = utf8.match(/<\?xml[^>]*encoding=["']([^"']+)["']/i);
  if (match) {
    const label = match[1];
    if (!/^utf-?8$/i.test(label)) {
      try {
        return new TextDecoder(label).decode(bytes);
      } catch {
        // Fall back to UTF-8 when the label is unsupported.
      }
    }
  }
  return utf8;
}

function hasDtdOrEntity(xml) {
  const text = String(xml || "");
  let index = 0;
  while (index < text.length) {
    if (text.startsWith("<!--", index)) {
      const end = text.indexOf("-->", index + 4);
      if (end < 0) return true;
      index = end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", index)) {
      const end = text.indexOf("]]>", index + 9);
      if (end < 0) return true;
      index = end + 3;
      continue;
    }
    if (text.startsWith("<?", index)) {
      const end = text.indexOf("?>", index + 2);
      if (end < 0) return true;
      index = end + 2;
      continue;
    }
    if (text.startsWith("<!", index)) {
      const end = text.indexOf(">", index + 2);
      if (end < 0) return true;
      if (/^<!\s*(?:DOCTYPE|ENTITY)/i.test(text.slice(index, end + 1))) return true;
      index = end + 1;
      continue;
    }
    index += 1;
  }
  return false;
}

function normalizeItemUrl(raw, base) {
  if (!raw) return "";
  let url;
  try {
    url = new URL(String(raw), base);
  } catch {
    return "";
  }
  if (url.protocol !== "https:") return "";
  if (url.username || url.password) return "";
  if (url.port !== "" && url.port !== "443") return "";
  url.pathname = stripSessionPathParams(url.pathname);
  const hostname = normalizeHostname(url.hostname);
  if (!hostname || isIpLiteral(hostname) || isBlockedHostname(hostname) || isAppHost(hostname)) return "";
  if (hasSecretPath(url.pathname)) return "";
  for (const [key, entry] of url.searchParams) {
    if (isSensitiveQueryKey(key) || JWT_VALUE.test(entry)) return "";
  }
  url.hash = "";
  return url.toString();
}

function normalizeHostname(hostname) {
  return String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function stripSessionPathParams(pathname) {
  return String(pathname || "").replace(/;jsessionid=[^/?#]*/gi, "");
}

function hasSecretPath(pathname) {
  return String(pathname || "").split("/").some((segment) => {
    if (!segment) return false;
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      decoded = segment;
    }
    return PATH_SECRET_SEGMENT.test(decoded) || JWT_VALUE.test(decoded);
  });
}

function isIpLiteral(hostname) {
  if (!hostname) return false;
  if (hostname.includes(":")) return true;
  if (/^\d+$/.test(hostname)) return true;
  if (/^[0-9a-fx.]+$/i.test(hostname) && hostname.includes(".") && hostname.split(".").length <= 4) {
    return true;
  }
  return false;
}

function isBlockedHostname(hostname) {
  if (!hostname) return true;
  if (!hostname.includes(".")) return true;
  if (BLOCKED_HOSTS.has(hostname)) return true;
  return BLOCKED_SUFFIXES.some((suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix));
}

function isAppHost(hostname) {
  return [...APP_HOSTS].some((base) => hostname === base || hostname.endsWith(`.${base}`));
}

function isSensitiveQueryKey(key) {
  const lower = String(key).toLowerCase();
  return SENSITIVE_QUERY.test(lower) || SENSITIVE_QUERY_PART.test(lower);
}

function hostnameOf(rawUrl) {
  try {
    return normalizeHostname(new URL(rawUrl).hostname);
  } catch {
    return "";
  }
}

function isAbortError(error) {
  return Boolean(error && (error.name === "AbortError" || error.name === "TimeoutError"));
}

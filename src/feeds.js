// Cloudflare Worker RSS/Atom reader. ES module, no runtime dependencies.

const CATALOG_URLS = [
  "https://www.nasa.gov/feed/",
  "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml",
  "https://news.mit.edu/rss/school/engineering",
  "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss",
  "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss",
  "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom",
  "https://ee.kaist.ac.kr/research-achieve/feed/",
  "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94",
  "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012",
];

const CATALOG_SET = new Set(CATALOG_URLS);
const AI_ALLOWED_URLS = new Set([
  "https://www.nasa.gov/feed/",
  "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml",
  "https://news.mit.edu/rss/school/engineering",
  "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss",
  "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss",
]);
const MAX_BODY_BYTES = 300 * 1024;
const MAX_ITEMS = 15;
const MAX_FIELD_RAW = 16 * 1024;
const MAX_TEXT_CHARS = 4000;
const MAX_TITLE_CHARS = 300;
const MAX_GUID_CHARS = 500;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 5000;
const USER_AGENT = "morning-briefing/1.0 (+https://brief.aajoayo.com)";
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BSKY_HANDLES = new Map([
  ["yqfmy2p54vqgekrcz5zzykhl", "esa.int"],
  ["i4kytxgsu3yfsrt2ml3o7tgq", "ai2.bsky.social"],
]);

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
  deg: "°",
  plusmn: "±",
  laquo: "«",
  raquo: "»",
  euro: "€",
  pound: "£",
  yen: "¥",
  sect: "§",
  para: "¶",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
};

export async function readFeedBody(url) {
  const start = canonicalFeedUrl(url);
  if (!start || !CATALOG_SET.has(start)) {
    throw new Error("카탈로그에 없는 피드 주소예요");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const { response, finalUrl } = await fetchWithRedirects(start, controller.signal);
    const xml = await readLimitedBody(response, MAX_BODY_BYTES);
    return { xml, finalUrl };
  } finally {
    clearTimeout(timer);
  }
}

export function parseFeedXml(xml, feedUrl, collectedAt, { preferDescription = false } = {}) {
  const source = String(xml || "");
  const base = canonicalFeedUrl(feedUrl) || String(feedUrl || "");
  const now = Date.parse(collectedAt);
  const fallbackAt = Number.isNaN(now) ? Date.now() : now;
  const items = [];
  const seen = new Set();
  const entries = collectItems(source);
  const rootName = rootElementName(source);
  const parsed = rootName === "feed" || rootName === "channel" || entries.length > 0;
  const account = blueskyAccount(base);

  for (const entry of entries) {
    const title = readTextValue(entry, "title", MAX_TITLE_CHARS);
    const url = readLink(entry, base);
    let guid = readGuid(entry);
    if (!guid) guid = url || hashString(`${title}|${url}`);
    guid = truncateChars(guid, MAX_GUID_CHARS);
    const key = guid || `${title}|${url}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (account && !isAccountItem(entry, account, url, guid)) continue;

    const text = readText(entry, base, preferDescription);
    if (!title && !url && !text) continue;

    const dateRaw =
      readTextValue(entry, "pubdate", MAX_GUID_CHARS) ||
      readTextValue(entry, "published", MAX_GUID_CHARS) ||
      readTextValue(entry, "updated", MAX_GUID_CHARS) ||
      readTextValue(entry, "date", MAX_GUID_CHARS);
    const publishedAt = parseDateValue(dateRaw, fallbackAt);
    const fallbackTitle = account && text ? truncateChars(text, 90) : "제목 없음";
    items.push({
      guid,
      url,
      title: title || fallbackTitle,
      text,
      publishedAt: publishedAt || new Date(fallbackAt).toISOString(),
      undated: publishedAt ? 0 : 1,
    });
  }

  items.sort((left, right) => {
    if (left.undated !== right.undated) return left.undated - right.undated;
    const byDate = right.publishedAt.localeCompare(left.publishedAt);
    return byDate || 0;
  });

  return { parsed, items: items.slice(0, MAX_ITEMS) };
}

export function readFeedRoot(xml) {
  return localNameOf(rootElementName(xml)).toLowerCase();
}

export function readFeedTitle(xml) {
  const source = String(xml || "");
  const root = localNameOf(rootElementName(source)).toLowerCase();
  const tagged = (name, block) => {
    const pattern = new RegExp(
      `<(?:[A-Za-z_][\\w.:-]*:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z_][\\w.:-]*:)?${name}\\s*>`,
      "i"
    );
    return pattern.exec(block)?.[1] || "";
  };
  if (root === "rss") {
    const channel = /<(?:[A-Za-z_][\w.:-]*:)?channel(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.:-]*:)?channel\s*>/i.exec(source);
    return channel ? truncateChars(toText(tagged("title", channel[1]), true), MAX_TITLE_CHARS) : "";
  }
  if (root === "feed") {
    const feed = /<(?:[A-Za-z_][\w.:-]*:)?feed(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.:-]*:)?feed\s*>/i.exec(source);
    return feed ? truncateChars(toText(tagged("title", feed[1]), true), MAX_TITLE_CHARS) : "";
  }
  return "";
}

function canonicalFeedUrl(raw) {
  try {
    const url = new URL(String(raw || ""));
    if (url.protocol !== "https:" || url.username || url.password) return "";
    url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.port === "443") url.port = "";
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

function isCatalogUrl(raw) {
  const canonical = canonicalFeedUrl(raw);
  return Boolean(canonical && CATALOG_SET.has(canonical));
}

function sameOrigin(left, right) {
  try {
    const a = new URL(left);
    const b = new URL(right);
    return a.protocol === "https:" && a.origin === b.origin;
  } catch {
    return false;
  }
}

function resolveFeedUrl(raw, base) {
  try {
    const url = new URL(String(raw || ""), base);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

function resolveUrl(raw, base) {
  try {
    const url = new URL(String(raw || ""), base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (url.username || url.password) return "";
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

async function fetchWithRedirects(startUrl, signal) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (hop === 0 && !isCatalogUrl(current)) throw new Error("허용되지 않은 피드 주소예요");
    const response = await fetch(current, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
      },
      signal,
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("리디렉션 위치가 없어요");
      const next = resolveFeedUrl(location, current);
      if (!next) throw new Error("안전한 리디렉션이 아니에요");
      if (!isCatalogUrl(next) && !sameOrigin(next, current)) {
        throw new Error("허용되지 않은 리디렉션이에요");
      }
      current = next;
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType && !/xml|rss\+xml|atom\+xml|text\/plain|application\/octet-stream/.test(contentType)) {
      throw new Error("피드 형식이 아니에요");
    }
    return { response, finalUrl: current };
  }
  throw new Error("리디렉션이 너무 많아요");
}

async function readLimitedBody(response, limit) {
  if (!response.body) throw new Error("피드 본문이 비어 있어요");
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

function rootElementName(xml) {
  const text = String(xml || "");
  let index = 0;
  while (index < text.length) {
    if (text.startsWith("<!--", index)) {
      const end = text.indexOf("-->", index + 4);
      if (end < 0) return "";
      index = end + 3;
      continue;
    }
    if (text.startsWith("<?", index)) {
      const end = text.indexOf("?>", index + 2);
      if (end < 0) return "";
      index = end + 2;
      continue;
    }
    if (text.startsWith("<!", index)) {
      const end = skipDeclaration(text, index);
      if (end < 0) return "";
      index = end;
      continue;
    }
    if (text[index] !== "<") {
      const nextTag = text.indexOf("<", index + 1);
      if (nextTag < 0) return "";
      index = nextTag;
      continue;
    }
    const tagEnd = findTagEnd(text, index);
    if (tagEnd < 0) return "";
    return readTagName(text.slice(index + 1, tagEnd));
  }
  return "";
}

function collectItems(xml) {
  const items = [];
  const text = String(xml || "");
  let index = 0;
  while (index < text.length) {
    if (text.startsWith("<!--", index)) {
      const end = text.indexOf("-->", index + 4);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", index)) {
      const end = text.indexOf("]]>", index + 9);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (text.startsWith("<?", index)) {
      const end = text.indexOf("?>", index + 2);
      if (end < 0) break;
      index = end + 2;
      continue;
    }
    if (text.startsWith("<!", index)) {
      const end = skipDeclaration(text, index);
      if (end < 0) break;
      index = end;
      continue;
    }
    if (text[index] !== "<") {
      const nextTag = text.indexOf("<", index + 1);
      if (nextTag < 0) break;
      index = nextTag;
      continue;
    }
    if (text.startsWith("</", index)) {
      const end = text.indexOf(">", index + 2);
      if (end < 0) break;
      index = end + 1;
      continue;
    }
    const tagEnd = findTagEnd(text, index);
    if (tagEnd < 0) break;
    const raw = text.slice(index + 1, tagEnd);
    const selfClosing = /\/\s*$/.test(raw);
    const name = readTagName(raw);
    if ((name === "item" || name === "entry") && !selfClosing) {
      const range = findElementRange(text, index, name);
      if (!range) break;
      items.push(text.slice(range.innerStart, range.innerEnd));
      index = range.end;
      if (items.length >= MAX_ITEMS) break;
      continue;
    }
    index = tagEnd + 1;
  }
  return items;
}

function findElementRange(xml, openIndex, name) {
  const openEnd = findTagEnd(xml, openIndex);
  if (openEnd < 0) return null;
  const raw = xml.slice(openIndex + 1, openEnd);
  if (/\/\s*$/.test(raw)) {
    return { innerStart: openEnd + 1, innerEnd: openEnd + 1, end: openEnd + 1 };
  }
  let depth = 1;
  let index = openEnd + 1;
  while (index < xml.length) {
    if (xml.startsWith("<!--", index)) {
      const end = xml.indexOf("-->", index + 4);
      if (end < 0) return null;
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", index)) {
      const end = xml.indexOf("]]>", index + 9);
      if (end < 0) return null;
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<?", index)) {
      const end = xml.indexOf("?>", index + 2);
      if (end < 0) return null;
      index = end + 2;
      continue;
    }
    if (xml.startsWith("<!", index)) {
      const end = skipDeclaration(xml, index);
      if (end < 0) return null;
      index = end;
      continue;
    }
    if (xml[index] !== "<") {
      const nextTag = xml.indexOf("<", index + 1);
      if (nextTag < 0) return null;
      index = nextTag;
      continue;
    }
    if (xml.startsWith("</", index)) {
      const closeEnd = xml.indexOf(">", index + 2);
      if (closeEnd < 0) return null;
      const closeName = readTagName(xml.slice(index + 2, closeEnd));
      if (closeName === name) {
        depth -= 1;
        if (depth === 0) {
          return { innerStart: openEnd + 1, innerEnd: index, end: closeEnd + 1 };
        }
      }
      index = closeEnd + 1;
      continue;
    }
    const tagEnd = findTagEnd(xml, index);
    if (tagEnd < 0) return null;
    const raw = xml.slice(index + 1, tagEnd);
    const selfClosing = /\/\s*$/.test(raw);
    const tagName = readTagName(raw);
    if (tagName === name && !selfClosing) depth += 1;
    index = tagEnd + 1;
  }
  return null;
}

function skipDeclaration(xml, start) {
  let depth = 0;
  let index = start;
  while (index < xml.length) {
    if (xml.startsWith("[", index)) depth += 1;
    else if (xml.startsWith("]", index)) depth = Math.max(0, depth - 1);
    else if (xml[index] === ">" && depth === 0) return index + 1;
    index += 1;
  }
  return -1;
}

function readField(xml, localName, maxRaw = MAX_FIELD_RAW) {
  const wanted = String(localName).toLowerCase();
  let depth = 0;
  let index = 0;
  while (index < xml.length) {
    if (xml.startsWith("<!--", index)) {
      const end = xml.indexOf("-->", index + 4);
      if (end < 0) return null;
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", index)) {
      const end = xml.indexOf("]]>", index + 9);
      if (end < 0) return null;
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<?", index)) {
      const end = xml.indexOf("?>", index + 2);
      if (end < 0) return null;
      index = end + 2;
      continue;
    }
    if (xml.startsWith("<!", index)) {
      const end = skipDeclaration(xml, index);
      if (end < 0) return null;
      index = end;
      continue;
    }
    if (xml[index] !== "<") {
      const nextTag = xml.indexOf("<", index + 1);
      if (nextTag < 0) return null;
      index = nextTag;
      continue;
    }
    if (xml.startsWith("</", index)) {
      const closeEnd = xml.indexOf(">", index + 2);
      if (closeEnd < 0) return null;
      depth -= 1;
      index = closeEnd + 1;
      continue;
    }
    const tagEnd = findTagEnd(xml, index);
    if (tagEnd < 0) return null;
    const raw = xml.slice(index + 1, tagEnd);
    const selfClosing = /\/\s*$/.test(raw);
    const name = readTagName(raw);
    if (depth === 0 && localNameOf(name).toLowerCase() === wanted) {
      if (selfClosing) return "";
      const range = findElementRange(xml, index, name);
      if (!range) return null;
      const innerEnd = Math.min(range.innerEnd, range.innerStart + maxRaw);
      return xml.slice(range.innerStart, innerEnd);
    }
    if (!selfClosing) depth += 1;
    index = tagEnd + 1;
  }
  return null;
}

function readTextValue(xml, localName, maxRaw) {
  const raw = readField(xml, localName, maxRaw);
  if (!raw) return "";
  return truncateChars(cleanSpace(toText(raw, false)), maxRaw);
}

function readLink(xml, feedUrl) {
  const candidates = [];
  let depth = 0;
  let index = 0;
  while (index < xml.length) {
    if (xml.startsWith("<!--", index)) {
      const end = xml.indexOf("-->", index + 4);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", index)) {
      const end = xml.indexOf("]]>", index + 9);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<?", index)) {
      const end = xml.indexOf("?>", index + 2);
      if (end < 0) break;
      index = end + 2;
      continue;
    }
    if (xml.startsWith("<!", index)) {
      const end = skipDeclaration(xml, index);
      if (end < 0) break;
      index = end;
      continue;
    }
    if (xml[index] !== "<") {
      const nextTag = xml.indexOf("<", index + 1);
      if (nextTag < 0) break;
      index = nextTag;
      continue;
    }
    if (xml.startsWith("</", index)) {
      const closeEnd = xml.indexOf(">", index + 2);
      if (closeEnd < 0) break;
      depth -= 1;
      index = closeEnd + 1;
      continue;
    }
    const tagEnd = findTagEnd(xml, index);
    if (tagEnd < 0) break;
    const raw = xml.slice(index + 1, tagEnd);
    const selfClosing = /\/\s*$/.test(raw);
    const name = readTagName(raw);
    if (depth === 0 && localNameOf(name) === "link") {
      const attrs = parseAttributes(raw);
      const href = attrs.href || attrs.url;
      let value = href ? resolveUrl(href, feedUrl) : "";
      if (!value && !selfClosing) {
        const range = findElementRange(xml, index, name);
        if (range) value = toText(xml.slice(range.innerStart, range.innerEnd), false);
      }
      if (value) candidates.push({ rel: String(attrs.rel || "").toLowerCase(), value });
    }
    if (!selfClosing) depth += 1;
    index = tagEnd + 1;
  }
  const preferred =
    candidates.find((candidate) => candidate.rel === "alternate") ||
    candidates.find((candidate) => candidate.rel !== "self") ||
    candidates[0];
  return preferred ? preferred.value : "";
}

function readGuid(xml) {
  const guid = readTextValue(xml, "guid", MAX_GUID_CHARS);
  if (guid) return guid;
  const id = readTextValue(xml, "id", MAX_GUID_CHARS);
  return id;
}

function readText(xml, feedUrl, preferDescription) {
  const candidates = preferDescription
    ? [["description", true], ["summary", true], ["encoded", true], ["content", true]]
    : isAiAllowedFeed(feedUrl)
    ? [
        ["description", true],
        ["summary", true],
      ]
    : [
        ["encoded", true],
        ["description", true],
        ["summary", true],
        ["content", true],
      ];
  for (const [name, html] of candidates) {
    const raw = readField(xml, name, MAX_FIELD_RAW);
    if (!raw) continue;
    const value = truncateChars(toText(raw, html), MAX_TEXT_CHARS);
    if (value) return value;
  }
  return "";
}

function toText(raw, html) {
  let value = decodeEntities(String(raw || ""));
  value = value.replace(/<!\[CDATA\[/g, " ").replace(/\]\]>/g, " ");
  value = value.replace(/<!--[\s\S]*?-->/g, " ");
  if (html) {
    value = value.replace(/<script[\s\S]*?<\/script>/gi, " ");
    value = value.replace(/<style[\s\S]*?<\/style>/gi, " ");
    value = value.replace(/<[^>]*>/g, " ");
    value = value.replace(/<\/?[a-zA-Z][^>]*$/, " ");
  }
  return cleanSpace(value);
}

function cleanSpace(value) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?|\n/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function decodeEntities(value) {
  return String(value || "").replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (whole, body) => {
      if (body[0] === "#") {
        const code =
          body[1].toLowerCase() === "x"
            ? Number.parseInt(body.slice(2), 16)
            : Number.parseInt(body.slice(1), 10);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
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

function parseAttributes(raw) {
  const attrs = {};
  const pattern = /([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = pattern.exec(raw))) {
    attrs[match[1]] = match[3] !== undefined ? match[3] : match[4];
  }
  return attrs;
}

function readTagName(raw) {
  const match = /^([^\s/>]+)/.exec(raw);
  return match ? match[1] : "";
}

function localNameOf(name) {
  const index = String(name).lastIndexOf(":");
  return index >= 0 ? String(name).slice(index + 1) : String(name);
}

function findTagEnd(xml, start) {
  let quote = null;
  for (let index = start + 1; index < xml.length; index += 1) {
    const character = xml[index];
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

function isAiAllowedFeed(feedUrl) {
  const canonical = canonicalFeedUrl(feedUrl);
  return Boolean(canonical && AI_ALLOWED_URLS.has(canonical));
}

function blueskyAccount(feedUrl) {
  try {
    const url = new URL(feedUrl);
    const profile = url.pathname.match(/^\/profile\/([^/]+)\/rss\/?$/);
    if (!profile) return null;
    const value = decodeURIComponent(profile[1]);
    if (value.startsWith("did:plc:")) {
      const plc = value.slice("did:plc:".length);
      return { plc, handle: BSKY_HANDLES.get(plc) || null };
    }
    return { plc: null, handle: value };
  } catch {
    return null;
  }
}

function isAccountItem(entry, account, url, guid) {
  if (account.plc && guid && !guid.startsWith(`at://did:plc:${account.plc}/app.bsky.feed.post/`)) {
    return false;
  }
  if (account.handle && url) {
    let pathname;
    try {
      pathname = new URL(url).pathname;
    } catch {
      return false;
    }
    if (!pathname.startsWith(`/profile/${account.handle}/post/`)) return false;
  }
  return true;
}

const TIME_ZONE_ALIASES = new Map([
  ["KST", "+09:00"],
  ["JST", "+09:00"],
  ["ACST", "+09:30"],
  ["GMT", "+00:00"],
  ["UTC", "+00:00"],
  ["UT", "+00:00"],
  ["PST", "-08:00"],
  ["PDT", "-07:00"],
  ["EST", "-05:00"],
  ["EDT", "-04:00"],
  ["CET", "+01:00"],
  ["CEST", "+02:00"],
  ["SGT", "+08:00"],
  ["HKT", "+08:00"],
  ["AEST", "+10:00"],
  ["AEDT", "+11:00"],
]);

function parseDateValue(raw, collectedAt) {
  const value = cleanSpace(String(raw || "").replace(/<!\[CDATA\[|\]\]>/g, ""));
  if (!value) return null;

  const text = value
    .replace(/\bKST\b/gi, " +09:00 ")
    .replace(/\b(?:GMT|UTC|UT)\b/gi, " +00:00 ")
    .replace(/([+-]\d{2})(\d{2})\b/g, "$1:$2");

  const korean = text.match(
    /^(?:[^\s,]+\s*,\s*)?(\d{1,2})\s+(\d{1,2})\s*월\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(.+))?$/
  );
  if (korean) {
    const zone = normalizeTimeZone(korean[7] || "");
    const date = zone
      ? buildDateWithZone(
        Number(korean[3]),
        Number(korean[2]),
        Number(korean[1]),
        Number(korean[4]),
        Number(korean[5]),
        korean[6] ? Number(korean[6]) : 0,
        zone
      )
      : buildDate(
        Number(korean[3]),
        Number(korean[2]),
        Number(korean[1]),
        Number(korean[4]),
        Number(korean[5]),
        korean[6] ? Number(korean[6]) : 0
      );
    return validDate(date, collectedAt) ? date.toISOString() : null;
  }

  const koreanWords = text.match(
    /^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일(?:\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(.*)$/
  );
  if (koreanWords) {
    const zone = normalizeTimeZone(koreanWords[7] || "");
    const date = zone
      ? buildDateWithZone(
        Number(koreanWords[1]),
        Number(koreanWords[2]),
        Number(koreanWords[3]),
        koreanWords[4] ? Number(koreanWords[4]) : 12,
        koreanWords[5] ? Number(koreanWords[5]) : 0,
        koreanWords[6] ? Number(koreanWords[6]) : 0,
        zone
      )
      : buildDate(
        Number(koreanWords[1]),
        Number(koreanWords[2]),
        Number(koreanWords[3]),
        koreanWords[4] ? Number(koreanWords[4]) : 12,
        koreanWords[5] ? Number(koreanWords[5]) : 0,
        koreanWords[6] ? Number(koreanWords[6]) : 0
      );
    return validDate(date, collectedAt) ? date.toISOString() : null;
  }

  const numeric = text.match(
    /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}:?\d{2}|[A-Za-z]{1,5})?)?$/
  );
  if (numeric) {
    const zone = normalizeTimeZone(numeric[7] || "");
    const date = zone
      ? buildDateWithZone(
        Number(numeric[1]),
        Number(numeric[2]),
        Number(numeric[3]),
        numeric[4] ? Number(numeric[4]) : 12,
        numeric[5] ? Number(numeric[5]) : 0,
        numeric[6] ? Number(numeric[6]) : 0,
        zone
      )
      : buildDate(
        Number(numeric[1]),
        Number(numeric[2]),
        Number(numeric[3]),
        numeric[4] ? Number(numeric[4]) : 12,
        numeric[5] ? Number(numeric[5]) : 0,
        numeric[6] ? Number(numeric[6]) : 0
      );
    return validDate(date, collectedAt) ? date.toISOString() : null;
  }

  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  const date = new Date(parsed);
  return validDate(date, collectedAt) ? date.toISOString() : null;
}

function normalizeTimeZone(value) {
  const text = cleanSpace(value || "");
  if (!text) return "";
  const upper = text.toUpperCase();
  if (upper === "Z") return "Z";
  const aliased = TIME_ZONE_ALIASES.get(upper);
  if (aliased) return aliased;
  const match = text.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (match) return `${match[1]}${match[2]}:${match[3]}`;
  if (/^[+-]\d{4}$/.test(text)) return `${text.slice(0, 3)}:${text.slice(3)}`;
  return "";
}

function buildDateWithZone(year, month, day, hour, minute, second, zone) {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  if (zone === "Z") return new Date(wall);
  const match = zone.match(/^([+-])(\d{2}):(\d{2})$/);
  if (!match) return new Date(Number.NaN);
  const sign = match[1] === "-" ? -1 : 1;
  const offsetMinutes = sign * (Number(match[2]) * 60 + Number(match[3]));
  return new Date(wall - offsetMinutes * 60000);
}

function buildDate(year, month, day, hour, minute, second) {
  return new Date(Date.UTC(year, month - 1, day, hour - 9, minute, second));
}

function validDate(date, collectedAt) {
  const time = date.getTime();
  if (!Number.isFinite(time)) return false;
  if (date.getUTCFullYear() < 2000) return false;
  return time <= collectedAt + 24 * 60 * 60 * 1000;
}

function truncateChars(value, max) {
  if (value.length <= max) return value;
  return Array.from(value).slice(0, max).join("");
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

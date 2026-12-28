const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
};

function decodeEntities(value) {
  return String(value || "").replace(
    /&(#x[0-9a-fA-F]+|\d+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (whole, body) => {
      if (body[0] === "#") {
        const code = body[1].toLowerCase() === "x"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return Object.prototype.hasOwnProperty.call(ENTITIES, body.toLowerCase())
        ? ENTITIES[body.toLowerCase()]
        : whole;
    }
  );
}

function clean(value) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function element(block, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `<(?:[A-Za-z0-9_.-]+:)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_.-]+:)?${escaped}\\s*>`,
    "i"
  ).exec(block);
  return match ? match[1] : "";
}

function link(block) {
  const href = /<(?:[A-Za-z0-9_.-]+:)?link\b[^>]*\bhref="([^"]*)"/i.exec(block);
  if (href) return href[1];
  const text = /<(?:[A-Za-z0-9_.-]+:)?link\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?link\s*>/i.exec(block);
  return text ? text[1] : "";
}

function stripHtml(value) {
  return clean(
    decodeEntities(String(value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"))
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]*>/g, " ")
  );
}

function parseDate(value) {
  const text = clean(value).replace(/ GMT$/i, "+0000").replace(/ UT$/i, "+0000");
  if (!text) return null;
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function canonical(raw, base) {
  try {
    const url = new URL(raw, base);
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

export async function readFeedBody(url) {
  const response = await fetch(url, {
    headers: { accept: "application/rss+xml, application/atom+xml, */*" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { xml: await response.text(), finalUrl: response.url || url };
}

export function parseFeedXml(xml, feedUrl, collectedAt) {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)]
    .map((match) => match[2]);
  const seen = new Set();
  const items = [];
  for (const block of blocks.slice(0, 100)) {
    const title = decodeEntities(clean(element(block, "title"))).slice(0, 300);
    const url = canonical(link(block), feedUrl);
    const guid = clean(element(block, "guid") || element(block, "id")).slice(0, 500) || url;
    if (!title && !url) continue;
    const key = guid || url;
    if (seen.has(key)) continue;
    seen.add(key);
    const raw = element(block, "encoded")
      || element(block, "description")
      || element(block, "summary")
      || element(block, "content");
    const publishedAt = parseDate(
      element(block, "pubdate")
      || element(block, "published")
      || element(block, "updated")
      || element(block, "date")
    ) || collectedAt;
    items.push({
      guid,
      url,
      title: title || "제목 없음",
      text: stripHtml(raw).slice(0, 4000),
      publishedAt,
      undated: publishedAt === collectedAt ? 1 : 0,
    });
  }
  return {
    items,
    feedTitle: clean(element(xml, "title")),
    feedUrl,
    parsed: true,
  };
}
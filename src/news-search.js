// Personal reader only. Keep news-search results out of public editions and AI calls.
import { normalizePublicUrl } from "./public-feed.js";

import { googleHealth, readSearch, relayHealth } from "./search-relay.js";
export { fetchXml } from "./search-relay.js";

const LIMIT = 10;

const DAY = 86400000;
const GOOGLE = "Google 뉴스";
const BING = "Bing 뉴스";

export function literalQuery(input) {
  if (typeof input !== "string" || input.length > 100) return null;
  const keyword = input.normalize("NFKC").trim().replace(/\s+/g, " ");
  // Only a short text query is sent. Don't pass URLs, credentials, control
  // characters or user-supplied search operators through to a provider.
  const address = keyword.replace(/\b(?:asp|ado|vb)\.net\b/ig, "");
  if (!keyword || keyword.length > 40 || !/[\p{L}\p{N}]/u.test(keyword) ||
      /[\ud800-\udfff]/u.test(keyword) || /[\x00-\x1f\x7f"@:<>{}|\\]|\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|kr)\b/i.test(address)) return null;
  const words = keyword.split(" ");
  const query = words.map(word => '"' + word + '"').join(" ");
  const checks = words.map(word => {
    if (/^[가-힣]+$/.test(word)) return new RegExp(word.split("").join(" ?"));
    const literal = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Match "AI" in "AI산업" but not in "paid" or "OpenAI".
    return new RegExp((/^[a-z\d]/i.test(word) ? "(?:^|[^a-z0-9])" : "") +
      literal + (/[a-z\d]$/i.test(word) ? "(?![a-z0-9])" : ""), "i");
  });
  return { query, checks };
}

export function validNewsKeyword(keyword) {
  return Boolean(literalQuery(keyword));
}

function endpoint(provider, domestic, query, days) {
  if (provider === GOOGLE) {
    const locale = domestic ? "hl=ko&gl=KR&ceid=KR%3Ako" : "hl=en-US&gl=US&ceid=US%3Aen";
    return "https://news.google.com/rss/search?q=" + encodeURIComponent(query + " when:" + days + "d") + "&" + locale;
  }
  const locale = domestic ? "setlang=ko-KR&cc=kr&mkt=ko-KR" : "setlang=en-US&cc=us&mkt=en-US";
  return "https://www.bing.com/news/search?q=" + encodeURIComponent(query) + "&format=rss&" + locale;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function plain(raw = "") {
  return raw.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (_, key) => {
      if (key[0] !== "#") return ENTITIES[key];
      const code = key[1] === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }).trim();
}

function articleUrl(raw) {
  // Bing often wraps a public HTTPS article in a plain HTTP tracking link.
  // Never follow that wrapper or fetch an article from this Worker.
  let link = new URL(plain(raw));
  if (link.hostname === "www.bing.com" && link.pathname === "/news/apiclick.aspx") {
    link = new URL(link.searchParams.get("url"));
  }
  if (link.pathname === "/" && !link.search) return "";
  if (link.hostname === "news.google.com" && !/^\/(?:rss\/)?(?:articles|read)\/[\w-]+$/.test(link.pathname)) return "";
  return normalizePublicUrl(link.href);
}

// Both providers emit RSS 2.0 with simple title, pubDate, link and publisher
// fields. Skip large, HTML-heavy descriptions entirely. Parse URLs only for
// the newest plausible matches to keep Worker CPU and allocations bounded.
function parseNews(xml, checks, now, provider, domestic) {
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<rss\b[^>]*>\s*<channel\b/i.test(xml) ||
      !/<\/channel>\s*<\/rss>\s*$/i.test(xml) ||
      /<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw new Error("Invalid news feed");
  const candidates = [];
  let cursor = 0;
  let parsed = 0;
  for (let i = 0; i < 100; i++) {
    const start = xml.indexOf("<item", cursor);
    if (start < 0) break;
    const end = xml.indexOf("</item>", start);
    if (end < 0) throw new Error("Incomplete item");
    cursor = end + 7;
    if (end - start > 32768) continue;
    const item = xml.slice(start, end);
    const time = Date.parse(item.match(/<pubDate>([^<]{1,80})<\/pubDate>/i)?.[1]);
    if (!Number.isFinite(time)) continue;
    parsed++;
    if (time > now || time < now - DAY) continue;
    const source = plain(item.match(/<(?:News:)?source\b[^>]*>([\s\S]*?)<\/(?:News:)?source>/i)?.[1]);
    // Social posts have their own reader and are never signed as news.
    if (/^(?:X|twitter|x\.com|twitter\.com)$/i.test(source) ||
        /<source\b[^>]*url=["']https?:\/\/(?:www\.)?(?:twitter|x)\.com(?:\/|["'])/i.test(item)) continue;
    if (!source || source.length > 100 || /[<>\x00-\x1f]/.test(source)) continue;
    let title = plain(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1]).replace(/\s+/g, " ");
    if (title.endsWith(" - " + source)) title = title.slice(0, -source.length - 3).trim();
    if (!title || title.length > 300 || /<\/?[a-z][^>]*>/i.test(title)) continue;
    const normal = title.normalize("NFKC");
    if (!checks.every(re => re.test(normal))) continue;
    const raw = item.match(/<link>([\s\S]*?)<\/link>/i)?.[1];
    if (raw && raw.length <= 4096) candidates.push({ time, title, source, raw });
  }
  if (!parsed && xml.includes("<item")) throw new Error("Invalid news items");
  return sortedArticles(candidates,provider,domestic);
}
function sortedArticles(candidates,provider,domestic){
  // Stable across feed permutations, including articles with identical pubDate.
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  candidates.sort((a, b) => b.time - a.time || compare(a.title, b.title)
    || compare(a.source, b.source) || compare(a.raw, b.raw));
  const items = [];
  const seen = new Set();
  for (const { time, title, source, raw } of candidates) {
    let url;
    try { url = articleUrl(raw); } catch { continue; }
    if (!url || seen.has(url) || seen.has(title) || /(^|\.)(x|twitter)\.com$/i.test(new URL(url).hostname)) continue;
    seen.add(url);
    seen.add(title);
    items.push({ title, source, url, publishedAt: new Date(time).toISOString(), domestic, provider });
    if (items.length === LIMIT) break;
  }
  return items;
}

export async function searchNews(keyword, now=new Date(), days=1, env={}){
  const input=literalQuery(keyword),time=Number(now);
  if(!input||!Number.isFinite(time))return {status:"error",reason:"keyword",items:[]};
  days=Math.max(1,Math.min(3,Math.ceil(days)||1));
  const failures=[],end=Date.now()+15800;
  let attempts=[[GOOGLE,true],[GOOGLE,false],[BING,true]];
  let reached=0;
  // A longer wait on one provider must not hide the first available retry
  // on another. Only expose the short provider label and a bounded code.
  const waits=new Map();
  function waitFor(provider,until,code){
    if(!Number.isFinite(until)||until<=Date.now())return;
    const reason=/^(RSS HTTP [0-9]{3}|timeout|format|busy)$/.test(code)?code:"unavailable";
    waits.set(provider,{until,reason});
  }
  function nextRetry(){
    const next=[...waits].filter(([,v])=>v.until>Date.now()).sort((a,b)=>a[1].until-b[1].until)[0];
    return next?{retryAt:new Date(next[1].until).toISOString(),retryProvider:next[0],retryReason:next[1].reason}:{};
  }
  // A known outage should not hold up the next reader. If a healthy
  // alternative has usable news, return it before the next trial of Google.
  const recent=env?.SEARCH_RELAY?googleHealth(await relayHealth(env).catch(()=>[])):null;
  const alternate=recent&&["waiting","retry"].includes(recent.status);
  if(alternate){
    attempts=[[BING,true],[GOOGLE,true],[BING,false]];
    if(recent.status==="waiting"){
      failures.push(GOOGLE);waitFor(GOOGLE,Date.parse(recent.retryAt),recent.reason);
    }
  }
  for(const [provider,domestic] of attempts){
    // Avoid using the same temporarily unavailable service in another locale.
    if(env?.SEARCH_RELAY && failures.includes(provider))continue;
    if(Date.now()+500>end){failures.push(provider);break;}
    try{
      const limit=domestic?4200:3500;
      const url=endpoint(provider,domestic,input.query,days);
      const raw=await readSearch(env,url,Math.min(limit,end-Date.now()));
      const items=parseNews(raw,input.checks,time,provider,domestic);
      reached++;
      if(items.length){
        if(!failures.length)return {status:"ok",provider,items};
        return {status:"partial",provider,items,warning:failures[0]+" 연결이 지연돼 "+provider+"에서 찾은 기사를 표시해요.",
          ...nextRetry()};
      }
    }catch(error){
      failures.push(provider);
      waitFor(provider,error?.until,error?.message);
      const message=String(error?.message||"");
      const reason=/^(?:RSS HTTP [0-9]{3}|Invalid news feed|Invalid news items|RSS too large|format|busy)$/.test(message)
        ?message:error?.name==="AbortError"?"timeout":"transport";
      console.warn("news-rss",provider,domestic?"KR":"US",reason,error?.blocked?"paused":"");
      if(provider===GOOGLE&&domestic&&!alternate){
        attempts[1]=[BING,true];
        attempts[2]=[BING,false];
      }
    }
  }
  if(!failures.length)return {status:"empty",items:[]};
  const waiting=nextRetry();
  if(!reached)return {status:"error",reason:"unavailable",items:[],...waiting};
  return {status:"partial",items:[],warning:"일부 뉴스 검색에 실패했어요. 확인한 곳에서는 관련 기사를 찾지 못했어요.",...waiting};
}

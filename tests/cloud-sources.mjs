import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StrictD1 } from "../test/strict-d1.mjs";
import worker, { ensureFeeds, collectFeed } from "../src/worker.js";
import { isOfficialArticle } from "../src/public-feed.js";

const origin = "https://brief.aajoayo.com";
const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const xml = (body) => new Response(body, { headers: { "Content-Type": "application/xml" } });
const iso = new Date(Date.now() - 60000).toISOString();

async function setup(t) {
  const DB = new StrictD1();
  DB.applySchema(schema);
  t.after(() => DB.close());
  const env = { DB, APP_ORIGIN: origin, BRIEF_PASSWORD: "only-for-test" };
  await ensureFeeds(env);
  const send = (path, body, auth = true, site = origin) => {
    const headers = { Origin: site, "Content-Type": "application/json" };
    if (auth) headers.Authorization = "Basic " + btoa("brief:" + env.BRIEF_PASSWORD);
    const init = body === undefined ? { headers } : { headers, method: "POST", body: JSON.stringify(body) };
    return worker.fetch(new Request(origin + "/api/sources" + path, init), env, {});
  };
  async function json(path, body) {
    const res = await send(path, body);
    const data = await res.json();
    assert.equal(res.status, 200, data.error);
    return data;
  }
  return { env, send, json, row: (sql) => DB.prepare(sql).first() };
}

test("추가 출처도 로그인과 동일 출처 확인을 거친다", async (t) => {
  const { send, row } = await setup(t);
  for (const path of ["/preview", "/add", "/remove", "/search"]) {
    assert.equal((await send(path, {}, false)).status, 401);
    assert.equal((await send(path, {}, true, "https://example.org")).status, 403);
  }
  assert.equal((await send("/remove", { id: "nasa" })).status, 400);
  assert.equal((await row("SELECT count(*) n FROM feeds")).n, 9);
});

test("공식 피드의 13번째 설명도 검색하고 실제 등록·재수집·삭제를 검증한다", async (t) => {
  const { env, send, json, row } = await setup(t);
  const keyword = "바이오 신약";
  const { candidates } = await json("/search", { keyword });
  const candidate = candidates.find((c) => new URL(c.url).hostname === "www.mfds.go.kr");
  assert.ok(candidate?.domestic && candidate.proof);
  const payload = { url: candidate.url, keyword, official: true };
  const body = "<rss><channel><title>공식 피드</title>" +
    Array.from({length: 15}, (_, i) => {
      const host = i === 13 ? "example.org" : "www.mfds.go.kr";
      const text = i === 12 || i === 13 ? "바이오의약품" : "일반 안내";
      return "<item><guid>id" + i + "</guid><title>안내 &#039;" + i + "&#039;</title>" +
        "<link>https://" + host + "/news/" + i + "</link><description>" + text +
        "</description><pubDate>" + iso + "</pubDate></item>";
    }).join("") + "</channel></rss>";
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(String(url), payload.url);
    return xml(body);
  });
  const result = await json("/preview", payload);
  assert.equal(result.matched, 1);
  assert.equal(result.items[0].title, "안내 '12'");
  assert.equal(result.recent, 1);
  assert.equal(result.items[0].url, "https://www.mfds.go.kr/news/12");
  const { feed } = await json("/add", payload);
  assert.ok(feed.id.startsWith("ext-") && feed.official && feed.aiAllowed);
  assert.equal((await json("/add", payload)).duplicate, true);
  assert.equal((await json("")).feeds.length, 1);
  assert.equal((await row("SELECT text FROM posts WHERE guid='id12'")).text, "바이오의약품");
  assert.equal((await collectFeed(env, feed.id)).status, "ok");
  assert.equal((await row("SELECT count(*) n FROM posts WHERE guid='id12'")).n, 1);
  assert.equal((await send("/remove", {id: feed.id})).status, 200);
  assert.equal((await json("")).feeds.length, 0);
  assert.equal((await row("SELECT count(*) n FROM posts")).n, 0);
  assert.equal((await row("SELECT count(*) n FROM meta WHERE key LIKE 'source:%'")).n, 0);
  assert.equal((await row("SELECT count(*) n FROM feeds")).n, 9);
});

test("공개 Atom은 키워드 없이 저장되고 21개까지 추가된다", async (t) => {
  const { json, send, row } = await setup(t);
  t.mock.method(globalThis, "fetch", async (url) => {
    const article = new URL("/post", url);
    return xml('<feed xmlns="http://www.w3.org/2005/Atom"><title>소식</title>' +
      '<entry><title>새 글</title><link href="' + article.href + '"/><updated>' +
      iso + '</updated></entry></feed>');
  });
  const payload = (n) => ({ url: "https://news" + n + ".example.org/feed", official: false });
  for (let i = 0; i < 21; i++) {
    const { feed } = await json("/add", payload(i));
    assert.ok(feed.aiAllowed && !feed.official);
  }
  assert.equal((await send("/add", payload(21))).status, 409);
  assert.equal((await row("SELECT count(*) n FROM feeds")).n, 30);
  assert.equal((await row("SELECT count(*) n FROM meta WHERE key LIKE 'source:%'")).n, 21);
});

test("공식 원문은 기관 도메인에 한정하고 비공개 주소는 수집 전에 거른다", async (t) => {
  const { send } = await setup(t);
  const net = t.mock.method(globalThis, "fetch", () => { throw Error("unexpected network"); });
  assert.ok(isOfficialArticle("https://news.seoul.go.kr/page", "https://seoul.go.kr/rss"));
  assert.ok(!isOfficialArticle("https://other.example.org/page", "https://seoul.go.kr/rss"));
  for (const url of ["http://example.org/rss", "https://localhost/rss", "https://example.org/rss?token=sample"]) {
    assert.equal((await send("/preview", {url})).status, 400);
  }
  assert.equal(net.mock.callCount(), 0);
});

test("새 공식·직접 출처는 한 번에 요약하고 구독 안내와 설정값을 제외한다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T08:31:00+09:00") });
  const { json, env, row } = await setup(t);
  const keyword = "바이오 신약";
  const mfds = (await json("/search", { keyword })).candidates.find(x => x.url.includes("www.mfds.go.kr"));
  const feeds = [
    { url: mfds.url, keyword, official: true },
    { url: "https://daily.example.org/news", official: false },
    { url: "https://letters.example.org/news", official: false },
  ];
  const content = [
    "식품의약품안전처는 바이오의약품 관련 설명회를 연다고 발표했습니다.",
    "과학관은 다음 달 관람객을 위한 전시관을 추가로 개방한다고 밝혔습니다.",
    "A weekly digest of the latest research from the center. Subscribe today.",
  ];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const n = feeds.findIndex(item => item.url === url);
    if (n !== -1) {
      const article = new URL("/article", url).href;
      return xml('<rss><channel><title>뉴스</title><item><title>발표 ' + n + '</title><link>' +
        article + '</link><pubDate>2026-12-24T07:40:00+09:00</pubDate><description>' +
        content[n] + '</description><content:encoded>이 본문은 별도로 보내지 않습니다.</content:encoded></item></channel></rss>');
    }
    assert.equal(url, "https://api.upstage.ai/v1/chat/completions");
    calls++;
    const items = JSON.parse(JSON.parse(init.body).messages.at(-1).content).items;
    assert.deepEqual(items.map(x => x.description).sort(), content.slice(0,2).sort());
    assert.ok(items.every(x => Object.keys(x).sort().join(",") === "description,i,title"));
    return Response.json({ choices: [{message: {content: JSON.stringify({
      items: items.map(x => ({ i:x.i, summary: "검증된 요약 " + x.title, evidence:x.description.slice(0,24) }))
    })}}] });
  });
  for (const f of feeds) await json("/add", f);
  env.SOLAR_API_KEY = "not-a-live-key";
  async function generate() {
    const res = await worker.fetch(new Request(origin + "/api/generate", {
      method:"POST", headers: {Origin:origin, Authorization:"Basic " + btoa("brief:" + env.BRIEF_PASSWORD),
        "Content-Type":"application/json"}, body:'{"force":true}'
    }), env, {});
    assert.equal(res.status, 200);
    const {report} = await res.json();
    assert.equal(report.items.length, 3);
    assert.equal(report.items.filter(x => x.ai).length, 2);
    assert.ok(!report.items.find(x => x.title === "발표 2").ai);
  }
  await generate();
  await generate();
  const html = await (await worker.fetch(new Request(origin), env, {})).text();
  assert.equal((html.match(/검증된 요약/g) || []).length, 2);
  assert.ok(!html.includes(keyword) && !html.includes("Subscribe today"));
  assert.equal(calls, 1);
  assert.equal((await row("SELECT response_items FROM solar_usage")).response_items, 2);
});

test("지진 검색에서 기본 USGS 피드의 저장된 지진 속보를 별도 요청 없이 보여 준다", async (t) => {
  const { env, json } = await setup(t);
  const { candidates } = await json("/search", { keyword: "지진" });
  const source = candidates.find(c => c.url.includes("earthquake.usgs.gov"));
  assert.ok(source);
  await env.DB.prepare(
    "INSERT INTO posts(feed_id,guid,url,title,text,published_at,collected_at,content_hash) VALUES('usgs-earthquake','quake','https://earthquake.usgs.gov/earthquakes/eventpage/usxyz','M 5.3 - Offshore','',?,?,'qa')"
  ).bind(iso, iso).run();
  const net = t.mock.method(globalThis, "fetch", async () => { throw Error("저장된 글만 사용"); });
  const found = await json("/preview", { keyword: "지진", url: source.url, official: true });
  assert.equal(found.duplicate, true);
  assert.equal(found.baseFeed, true);
  assert.equal(found.matched, 1);
  assert.equal(found.recent, 1);
  assert.equal(found.items[0].title, "M 5.3 - Offshore");
  assert.equal(net.mock.callCount(), 0);
});

test("공식 피드에 결과가 없으면 0건으로 표시하고 빈 피드는 추가하지 않는다", async (t) => {
  const { send, json, row } = await setup(t);
  const { candidates } = await json("/search", { keyword: "지진" });
  const source = candidates.find(c => c.url.includes("news.seoul.go.kr"));
  assert.ok(source);
  t.mock.method(globalThis, "fetch", async () =>
    xml("<rss version='2.0'><channel><title>검색</title></channel></rss>"));
  const query = { keyword: "지진", url: source.url, official: true };
  const result = await json("/preview", query);
  assert.equal(result.matched, 0);
  assert.equal(result.count, 0);
  assert.deepEqual(result.items, []);
  assert.equal((await send("/add", query)).status, 400);
  assert.equal((await row("SELECT count(*) n FROM feeds")).n, 9);
});

test("주제 목록에 없는 기본 출처도 관심사와 일치하면 국내 후보와 미리보기에 나타난다", async (t) => {
  const { env, json } = await setup(t);
  await env.DB.prepare(
    "INSERT INTO posts(feed_id,guid,url,title,text,published_at,collected_at,content_hash) VALUES('msit-press','bio','https://www.msit.go.kr/article/1','AI 신약부터 뇌-컴퓨터 인터페이스까지, 미래 바이오 기술 선점','과학기술 투자',?,?,'qa')"
  ).bind(iso, iso).run();
  const net = t.mock.method(globalThis, "fetch", async () => { throw Error("저장된 글만 사용"); });
  for (const keyword of ["바이오 신약", "AI", "인공지능", "뇌-컴퓨터"]) {
    const { candidates } = await json("/search", { keyword });
    // A free-form query may try to discover an organization. Previews stay local.
    const callsAfterSearch = net.mock.callCount();
    if (keyword !== "뇌-컴퓨터") assert.equal(callsAfterSearch, 0);
    const msit = candidates.filter(c => c.url.includes("msit.go.kr"));
    assert.equal(msit.length, 1, keyword);
    assert.ok(candidates.slice(0, candidates.indexOf(msit[0])).every(c => c.domestic));
    const found = await json("/preview", { keyword, url: msit[0].url, official: true });
    assert.equal(found.duplicate, true);
    assert.equal(found.baseFeed, true);
    assert.equal(found.matched, 1);
    assert.equal(found.recent, 1);
    assert.equal(net.mock.callCount(), callsAfterSearch);
  }
  assert.equal((await json("/search", {keyword: "지진"})).candidates.some(c => c.url.includes("msit.go.kr")), false);
});

test("저장 자료 검색만 실패해도 공식 출처 추천은 유지한다", async (t) => {
  const { env, json } = await setup(t);
  const batch = t.mock.method(env.DB, "batch", async () => { throw Error("읽기 일시 실패"); });
  const { candidates } = await json("/search", { keyword: "AI" });
  assert.equal(batch.mock.callCount(), 1);
  assert.ok(candidates.some(c => c.url.includes("news.samsung.com")));
  assert.ok(candidates.some(c => c.url.includes("news.mit.edu")));
});

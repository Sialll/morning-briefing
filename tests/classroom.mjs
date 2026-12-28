import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { ensureFeeds } from "../src/worker.js";
import { savePrefs } from "../src/preferences.js";
import { StrictD1 } from "../test/strict-d1.mjs";

const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const origin = "https://brief.aajoayo.com";
const date = "2026-12-24T07:15:00+09:00";
const privateData = /개인관심사|개인등록출처|비공개본문|private-feed|private-article/;

async function setup(t) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T13:00:00+09:00") });
  const DB = new StrictD1();
  DB.applySchema(schema);
  t.after(() => DB.close());
  const env = { DB, APP_ORIGIN: origin, BRIEF_PASSWORD: "local-fixture" };
  await ensureFeeds(env);
  await savePrefs(DB, ["개인관심사"], ["nasa"], true);
  const published = new Date(date).toISOString();
  // A matching story in the owner's custom subscription must stay private.
  await DB.prepare("INSERT INTO feeds (id,name,topic,url,created_at) VALUES(?,?,?,?,?)")
    .bind("ext-private", "개인등록출처", "증시", "https://news.example.org/private-feed", published).run();
  await DB.prepare("INSERT INTO posts(feed_id,guid,url,title,text,published_at,collected_at,content_hash) VALUES(?,?,?,?,?,?,?,?)")
    .bind("ext-private", "article", "https://news.example.org/private-article", "증시 개인관심사", "비공개본문", published, published, "fixture").run();

  const day = "2026-12-24";
  const kst = hm => new Date(day + "T" + hm + ":00+09:00").toISOString();
  const article = {
    title: "증시 공개 소식", source: "공개뉴스", url: "https://news.example.org/public",
    publishedAt: published, text: "비공개본문", sourceId: "ext-private", evidence: "비공개본문",
  };
  await DB.prepare("INSERT INTO reports(id,kind,date,status,note,cutoff,generated_at,visible_at,items) " +
    "VALUES (?, 'daily', ?, 'ok', '비공개본문', ?, ?, ?, ?)")
    .bind(day, day, kst("08:00"), kst("08:15"), kst("08:30"), JSON.stringify([article])).run();
  const changes = async () => (await DB.prepare("SELECT total_changes() AS n").first()).n;
  const baseline = await changes();
  const feeds = t.mock.method(globalThis, "fetch", async url => {
    const term = new URL(url).searchParams.get("q")?.includes("산악자전거") ? "산악자전거" : "증시";
    return new Response("<rss><channel><item><title>" + term + " 소식 - 테스트뉴스</title>" +
      "<link>https://news.google.com/rss/articles/storyABC</link><pubDate>" + new Date(date).toUTCString() +
      '</pubDate><source url="https://news.example.org">테스트뉴스</source></item></channel></rss>',
      { headers: { "Content-Type": "application/rss+xml" } });
  });
  const request = (path, { body, method = body ? "POST" : "GET", auth = false, site = origin } = {}) => {
    const headers = { "Content-Type": "application/json" };
    if (site) headers.Origin = site;
    // A browser can attach credentials from an earlier visit to an admin page.
    if (auth) headers.Authorization = "Basic " + btoa("brief:" + env.BRIEF_PASSWORD);
    return worker.fetch(new Request(origin + path, { method, headers, body: JSON.stringify(body) }), env, {});
  };
  return { request, feeds, unchanged: async () => assert.equal(await changes(), baseline) };
}

test("과제 첫 화면과 키워드 편집 화면은 로그인 없이 열리고 관리자 설정을 노출하지 않는다", async t => {
  const { request, feeds, unchanged } = await setup(t);
  for (const auth of [false, true]) {
    for (const path of ["/", "/now"]) {
      const res = await request(path, { auth });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("www-authenticate"), null);
      const html = await res.text();
      assert.doesNotMatch(html, privateData);
      if (path === "/") {
        assert.match(html, /href="\/now"/);
        assert.match(html, /href="\/now#run"/);
      } else {
        for (const term of ["우주", "최신 기술", "AI", "지진", "증시"]) assert.ok(html.includes(term), term);
      }
    }
    const head = await request("/now", { method: "HEAD", auth });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("www-authenticate"), null);
    assert.equal(await head.text(), "");
  }
  assert.equal(feeds.mock.callCount(), 0);
  await unchanged();
});

test("과제에서 저장과 미리보기를 해도 공용 DB와 관리자 구독은 바뀌지 않는다", async t => {
  const { request, unchanged } = await setup(t);
  for (const auth of [false, true]) {
    for (const save of [false, true]) {
      const body = { keywords: " 증시, 증시\n산악자전거 ", save, daily: !save };
      const res = await request("/api/now", { auth, body });
      assert.equal(res.status, 200);
      const result = await res.json();
      assert.equal(result.ok, true);
      assert.deepEqual(result.keywords, ["증시", "산악자전거"]);
      assert.deepEqual(result.groups.map(group => group.keyword), result.keywords);
      assert.ok(result.groups.every(group => Array.isArray(group.items)));
      assert.deepEqual(result.groups[0].items.map(item => item.title), ["증시 공개 소식"]);
      assert.deepEqual(result.groups[1].items, []);
      if (result.day) assert.equal(result.day, "2026-12-24");
      assert.doesNotMatch(JSON.stringify(result), privateData);
      await unchanged();
    }
  }
});

test("과제용 아침판은 한국 시간 오전 8시 30분 전까지 예약된 제목을 표시하지 않는다", async t => {
  const { request, unchanged } = await setup(t);
  const body = { keywords: "증시", save: false, daily: true };
  t.mock.timers.setTime(Date.parse("2026-12-24T08:29:59+09:00"));
  const early = await (await request("/api/now", { body })).json();
  assert.equal(early.day, "2026-12-23");
  assert.deepEqual(early.groups[0].items, []);
  t.mock.timers.setTime(Date.parse("2026-12-24T08:30:00+09:00"));
  const ready = await (await request("/api/now", { body })).json();
  assert.equal(ready.day, "2026-12-24");
  assert.equal(ready.groups[0].items[0].title, "증시 공개 소식");
  await unchanged();
});

test("과제에서 직접 입력한 주제의 뉴스를 조회하고 Solar와 관리자 데이터는 사용하지 않는다", async t => {
  const { request, feeds, unchanged } = await setup(t);
  for (const auth of [false, true]) {
    for (const daily of [false, true]) {
      const keyword = daily ? "산악자전거" : "증시";
      const res = await request("/api/now/search", { body: { keyword, daily }, auth });
      assert.equal(res.status, 200);
      const result = await res.json();
      assert.equal(result.ok, true);
      assert.equal(result.status, "ok");
      assert.equal(result.keyword, keyword);
      assert.ok(result.items.some(item => item.title === keyword + " 소식" && item.source === "테스트뉴스"));
      assert.doesNotMatch(JSON.stringify(result), privateData);
    }
  }
  assert.ok(feeds.mock.callCount() > 0);
  for (const { arguments: [url] } of feeds.mock.calls) {
    assert.doesNotMatch(String(url), /api\.upstage\.ai|private-feed/);
  }
  await unchanged();
});

test("공개 검색 API는 다른 출처의 요청을 거절하고 관리 기능은 계속 인증을 요구한다", async t => {
  const { request, feeds, unchanged } = await setup(t);
  for (const path of ["/api/now", "/api/now/search"]) {
    for (const site of ["https://example.org", null]) {
      const body = { keywords: "증시", keyword: "증시", save: true };
      assert.equal((await request(path, { body, site })).status, 403);
    }
  }
  for (const path of ["/admin", "/admin/now", "/settings", "/sources", "/api/status"]) {
    assert.equal((await request(path)).status, 401, path);
  }
  for (const path of ["/api/admin/now", "/api/admin/now/search", "/api/generate", "/api/refresh", "/api/sources/add", "/settings"]) {
    assert.equal((await request(path, { body: {} })).status, 401, path);
  }
  assert.equal(feeds.mock.callCount(), 0);
  await unchanged();
});

test("브라우저의 아이콘 요청이나 마지막 슬래시가 로그인 창을 띄우지 않는다", async t => {
  const { request } = await setup(t);
  for (const path of ["/favicon.ico", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/now/"]) {
    const response = await request(path, { auth: false });
    assert.equal(response.status, path === "/now/" ? 200 : 204);
    assert.equal(response.headers.get("www-authenticate"),null);
  }
});

test("08:29:59에 연 아침판의 개별 조회도 기준일을 그대로 쓴다", async t=>{
  const {request,unchanged}=await setup(t);
  t.mock.timers.setTime(Date.parse("2026-12-24T08:29:59+09:00"));
  const plan=await (await request("/api/now",{body:{keywords:"증시",save:false,daily:true}})).json();
  assert.equal(plan.day,"2026-12-23");
  t.mock.timers.setTime(Date.parse("2026-12-24T08:30:01+09:00"));
  const body={keyword:"증시",daily:true,day:plan.day,asOf:plan.asOf};
  const result=await (await request("/api/now/search",{body})).json();
  assert.equal(result.items.length,0);
  assert.equal(result.asOf,plan.asOf);
  assert.equal(result.day,plan.day);
  assert.equal((await request("/api/now/search",{body:{...body,day:"2026-12-25"}})).status,400);
  const next=await (await request("/api/now/search",{body:{keyword:"증시",daily:true}})).json();
  assert.equal(next.day,"2026-12-24");
  assert.equal(next.items.length,1);
  await unchanged();
});

test("영어 검색어는 저장·조회 모두 그대로 전달하되 공식 기관 매칭에는 주제 별칭을 쓴다",async t=>{
  const {request,feeds,unchanged}=await setup(t);
  const plan=await (await request("/api/now",{body:{keywords:"semiconductor, space, earthquake, Semiconductor",save:true}})).json();
  assert.deepEqual(plan.keywords,["semiconductor","space","earthquake"]);
  feeds.mock.mockImplementation(async url => {
    const u=new URL(url);
    const good=u.searchParams.get("q")?.includes('"semiconductor"');
    return new Response("<rss><channel><title>공식 기관</title>"+(good ?
      '<item><title>Semiconductor market</title><source>News</source><link>https://news.example.org/item</link><pubDate>'+
      new Date(date).toUTCString()+'</pubDate></item>':'')+'</channel></rss>',{headers:{"Content-Type":"application/rss+xml"}});
  });
  const search=await (await request("/api/now/search",{body:{keyword:"semiconductor",asOf:plan.asOf}})).json();
  assert.equal(search.keyword,"semiconductor");
  assert.equal(search.items[0].title,"Semiconductor market");
  assert.equal(search.asOf,plan.asOf);
  await unchanged();
});

test("40자 12개 정상 입력이 두 가지 구분자 길이 모두 통과한다", async t=>{
  const {request,unchanged}=await setup(t);
  const words=Array.from({length:12},(_,i)=>"가".repeat(39)+String.fromCharCode(44033+i));
  for(const sep of [",",", "]) {
    const res=await request("/api/now",{body:{keywords:words.join(sep),save:true}});
    assert.equal(res.status,200);
    assert.deepEqual((await res.json()).keywords,words);
  }
  await unchanged();
});

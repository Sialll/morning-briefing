import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { ensureFeeds } from "../src/worker.js";
import { loadPrefs, savePrefs } from "../src/preferences.js";
import { personalTick } from "../src/personal.js";
import { StrictD1 } from "../test/strict-d1.mjs";
const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const origin = "https://brief.aajoayo.com";
const at = hm => new Date("2026-12-24T" + hm + ":00+09:00");
const rss = title => new Response('<rss><channel><item><title>' + title +
  ' - 테스트뉴스</title><link>https://news.google.com/rss/articles/storyABC</link><pubDate>' +
  at("07:40").toUTCString() + '</pubDate><source url="https://news.example.org">테스트뉴스</source></item></channel></rss>',
  { headers: { "Content-Type": "application/rss+xml" } });

async function setup(t) {
  const DB = new StrictD1();
  DB.applySchema(schema);
  t.after(() => DB.close());
  t.mock.timers.enable({ apis: ["Date"], now: +at("08:16") });
  const env = { DB, APP_ORIGIN: origin, BRIEF_PASSWORD: "test-only" };
  await ensureFeeds(env);
  const api = (path, body, auth = true, site = origin) => {
    const headers = { Origin: site, "Content-Type": "application/json" };
    if (auth) headers.Authorization = "Basic " + btoa("brief:" + env.BRIEF_PASSWORD);
    return worker.fetch(new Request(origin + path, body === undefined ? { headers } :
      { headers, method: "POST", body: JSON.stringify(body) }), env, {});
  };
  return { api, env, DB };
}

test("공개 화면과 달리 운영자 편집·조회는 인증과 동일 출처 검사를 거친다", async t => {
  const { api, DB } = await setup(t);
  await savePrefs(DB, ["개인관심사"], [], true);
  const html = await (await api("/", undefined, false)).text();
  assert.match(html, /href="\/now#run"/);
  assert.match(html, /href="\/now"/);
  assert.doesNotMatch(html, /개인관심사/);
  assert.equal((await api("/admin/now", undefined, false)).status, 401);
  const page = await api("/admin/now");
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.match(await page.text(), /개인관심사/);
  for (const path of ["/api/admin/now", "/api/admin/now/search"]) {
    assert.equal((await api(path, {}, false)).status, 401);
    assert.equal((await api(path, {}, true, "https://example.org")).status, 403);
  }
});

test("미리보기와 저장 모두 현재 관심사로 조회하고 꺼 둔 출처는 유지한다", async t => {
  const { api, DB } = await setup(t);
  await savePrefs(DB, ["AI"], ["nasa"], false);
  for (const [id, url] of [["nasa","https://www.nasa.gov/news/1"],["msit-press","https://www.msit.go.kr/test"]]) {
    await DB.prepare("INSERT INTO posts(feed_id,guid,url,title,text,published_at,collected_at,content_hash) VALUES(?,?,?,?,?,?,?,?)")
      .bind(id, "1", url, "증시 정책 발표", "private-body", at("07:59").toISOString(), at("08:00").toISOString(), "sample").run();
  }
  const request = save => api("/api/admin/now", { keywords:"증시, 증시\n도시 농업", save });
  const preview = await (await request(false)).json();
  assert.equal(preview.saved, false);
  assert.deepEqual(preview.keywords, ["증시", "도시 농업"]);
  assert.deepEqual(preview.groups.map(g => g.items.length), [1,0]);
  assert.doesNotMatch(JSON.stringify(preview), /private-body|nasa.gov/);
  assert.deepEqual((await loadPrefs(DB)).keywords, ["AI"]);
  const response = await (await request(true)).json();
  assert.equal(response.saved, true);
  assert.deepEqual(await loadPrefs(DB), { keywords: preview.keywords, disabled: ["nasa"], autoSearch:true });
  assert.match(await (await api("/settings")).text(), /증시, 도시 농업/);
  assert.match(await (await api("/admin/now")).text(), /증시, 도시 농업/);
});

test("잘못된 검색어·크기·저장 형식은 외부로 보내거나 기존 설정에 기록하지 않는다", async t => {
  const {api,DB} = await setup(t);
  const f = t.mock.method(globalThis, "fetch", () => { throw Error("unexpected"); });
  for (const keywords of ["", "  ", "가".repeat(41), "주소 https://example.org", "foo@example.org", Array.from({length:13},(_,i)=>"주제"+i).join(",")]) {
    assert.equal((await api("/api/admin/now", {keywords, save:true})).status, 400);
    assert.equal((await api("/api/admin/now/search", {keyword:keywords})).status,400);
  }
  assert.equal((await api("/api/admin/now", {keywords:"a".repeat(9000),save:true})).status,413);
  assert.equal((await api("/api/admin/now", {keywords:"우주", save:"false"})).status,400);
  assert.equal(f.mock.callCount(),0);
  assert.equal((await DB.prepare("SELECT count(*) AS n FROM meta").first()).n,0);
});

test("증시와 임의 키워드를 즉시 검색하며 공개판과 Solar에는 쓰지 않는다", async t => {
  const {api,DB} = await setup(t);
  const f = t.mock.method(globalThis, "fetch", async url => {
    const query = new URL(url).searchParams.get("q") || "";
    return rss(query.includes("증시") ? "증시 소식" : "산악자전거 대회");
  });
  for(const keyword of ["증시","산악자전거"]) {
    const group = await (await api("/api/admin/now/search", {keyword})).json();
    assert.equal(group.status,"ok");
    assert.equal(group.items.length,1);
    assert.equal(group.items[0].source,"테스트뉴스");
    assert.ok(group.items[0].title.startsWith(keyword));
  }
  assert.equal(f.mock.callCount(),2);
  for(const table of ["meta","posts","reports","solar_usage"]) {
    assert.equal((await DB.prepare("SELECT count(*) AS n FROM "+table).first()).n,0);
  }
});

test("저장한 개인 브리핑을 키워드별로 나눠 수집하고 오전 8시 30분부터 로그인한 화면에서만 표시한다", async t => {
  const {env,api,DB} = await setup(t);
  const f = t.mock.method(globalThis,"fetch", async url => {
    const query = new URL(url).searchParams.get("q") || "";
    return rss(query.includes("증시") ? "증시 특별기사" : "산악자전거 특별기사");
  });
  await personalTick(env, at("08:16"));
  assert.equal(f.mock.callCount(),0);
  await savePrefs(DB,["증시","산악자전거"],[],true);
  for (let i=16;i<=19;i++) await personalTick(env, at("08:"+i));
  assert.equal(f.mock.callCount(),2);
  assert.doesNotMatch(await (await api("/admin/now")).text(),/특별기사/);
  t.mock.timers.setTime(+at("08:30"));
  const view = await (await api("/admin/now")).text();
  assert.match(view,/증시 특별기사/);
  assert.match(view,/산악자전거 특별기사/);
  assert.doesNotMatch(await (await api("/",undefined,false)).text(),/특별기사/);
  await savePrefs(DB,["산악자전거"],[],false);
  assert.doesNotMatch(await (await api("/admin/now")).text(),/특별기사/);
  assert.equal((await DB.prepare("SELECT count(*) AS n FROM solar_usage").first()).n,0);
});

test("아침판 이후 저장하면 빠진 주제를 보충하고 기존 검색 결과는 다시 요청하지 않는다", async t => {
  const {env,api,DB} = await setup(t);
  t.mock.timers.setTime(+at("13:00"));
  const f = t.mock.method(globalThis,"fetch", async url => {
    const q = new URL(url).searchParams.get("q") || "";
    return rss(q.includes("증시") ? "증시 첫날" : "산악자전거 첫날");
  });
  await savePrefs(DB,["증시","산악자전거"],[],true);
  await personalTick(env,at("13:02"),true);
  await personalTick(env,at("13:04"),true);
  assert.equal(f.mock.callCount(),2);
  const page = await (await api("/admin/now")).text();
  assert.match(page,/증시 첫날/);
  assert.match(page,/산악자전거 첫날/);
  await personalTick(env,at("13:32"),true);
  assert.equal(f.mock.callCount(),2);
  assert.doesNotMatch(await (await api("/")).text(),/첫날/);
});

test("저장된 출처 조회가 일시 중단돼도 키워드 수정과 실시간 조회가 가능하다", async t => {
  const {DB,api} = await setup(t);
  const prepare=DB.prepare.bind(DB);
  t.mock.method(DB,"prepare",sql => {
    if (sql.includes("FROM posts p JOIN feeds")) throw Error("temporary read failure");
    return prepare(sql);
  });
  const result=await (await api("/api/admin/now",{keywords:"증시",save:true})).json();
  assert.ok(result.saved && result.registeredUnavailable);
  assert.deepEqual((await loadPrefs(DB)).keywords,["증시"]);
  t.mock.method(globalThis,"fetch",async()=>rss("증시 기사"));
  const search=await (await api("/api/admin/now/search",{keyword:"증시"})).json();
  assert.equal(search.status,"ok");
  assert.equal(search.items.length,1);
});

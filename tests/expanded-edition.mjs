import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker, { ensureFeeds, kstCutoffFor } from "../src/worker.js";
import { StrictD1 } from "../test/strict-d1.mjs";

const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const origin = "https://brief.aajoayo.com";
const cutoff = kstCutoffFor("2026-12-24").getTime();
const topic = "지진";
const articleUrl = (n, j) => `https://source${n}.example.org/story/${j}`;
const feedId = (n) => "ext-" + n;

// Match within each story. A substring from feed 1 could also occur in feed 11.
function checkCards(html, items) {
  const cards = Array.from(html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g), m => m[1]);
  assert.equal(cards.length, items.length);
  for (const item of items) {
    const matching = cards.filter(card => card.includes('href="' + item.url + '"'));
    assert.equal(matching.length, 1, item.url);
    assert.ok(matching[0].includes(">" + item.title + "</a>"));
    const summaries = Array.from(matching[0].matchAll(/<p class="summary">([^<]*)<\/p>/g), m => m[1]);
    assert.deepEqual(summaries, item.ai ? [item.summary] : [], item.title);
  }
}

async function setup(t, { feeds = 21, posts = 1, response = "ok" } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: cutoff + 31 * 60_000 });
  const DB = new StrictD1();
  DB.applySchema(schema);
  t.after(() => DB.close());
  const env = { DB, BRIEF_PASSWORD: "offline-password", SOLAR_API_KEY: "offline-only" };
  await ensureFeeds(env);
  const stamp = new Date(cutoff).toISOString();

  // All feeds share a keyword. A topic quota must not hide a whole source.
  for (let n = 1; n <= feeds; n++) {
    await DB.prepare(`INSERT INTO feeds(id,name,topic,url,ai_allowed,created_at)
      VALUES(?,?,?,?,1,?)`).bind(feedId(n), "관측소 " + n, topic,
      `https://source${n}.example.org/feed`, stamp).run();
    await DB.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?)")
      .bind("source:" + feedId(n), JSON.stringify({keyword: topic, terms: [topic]}), stamp).run();
    for (let j = 1; j <= posts; j++) {
      const label = `관측소 ${n}호의 ${j}차 지진 소식`;
      const issued = new Date(cutoff - (j * 60 + n) * 1000).toISOString();
      await DB.prepare(`INSERT INTO posts(feed_id,guid,url,title,text,published_at,collected_at,content_hash)
        VALUES(?,?,?,?,?,?,?,?)`).bind(feedId(n), String(j), articleUrl(n, j), label,
        label + "에 따르면 이번 조사에서 관측 자료가 추가로 공개됐습니다.", issued, stamp, label).run();
    }
  }
  const batches = [];
  const network = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://api.upstage.ai/v1/chat/completions");
    const messages = JSON.parse(init.body).messages;
    const { items } = JSON.parse(messages.find(m => m.role === "user").content);
    batches.push(items);
    if (response === "fail") return new Response("unavailable", { status: 503 });
    // Solar can send rows out of order. Only use a row with corresponding evidence.
    const result = items.map(({ i, title, description }) => ({
      i, summary: title + "을 요약했습니다.",
      evidence: response === "partial" && i === 3 ? "이 문장은 어느 원문에도 없는 잘못된 근거입니다." : description.slice(0, 32),
    })).reverse();
    return Response.json({choices: [{message: {content: JSON.stringify({items: result})}}]});
  });

  async function generate(force = false) {
    const headers = { Origin: origin, Authorization: "Basic " + btoa("brief:" + env.BRIEF_PASSWORD),
      "Content-Type": "application/json" };
    const result = await worker.fetch(new Request(origin + "/api/generate",
      {method: "POST", headers, body: JSON.stringify({force})}), env, {});
    const body = await result.json();
    assert.equal(result.status, 200, body.error);
    return body.report.items;
  }
  async function read() {
    const r = await worker.fetch(new Request(origin), env, {});
    assert.equal(r.status, 200);
    return r.text();
  }
  const usage = () => DB.prepare("SELECT * FROM solar_usage WHERE day = '2026-12-24'").first();
  return { DB, env, generate, read, batches, network, usage };
}

test("한 주제의 추가 출처 21개 모두 한 번에 요약하고 공개판과 재생성에서 재사용한다", async (t) => {
  const { generate, read, batches, network, usage } = await setup(t);
  const items = await generate();
  assert.equal(items.length, 21);
  assert.equal(new Set(items.map(i => i.sourceId)).size, 21);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 21);
  assert.ok(batches[0].every(i => Object.keys(i).sort().join(",") === "description,i,title"));
  checkCards(await read(), items);
  for (const item of items) {
    assert.ok(item.ai && item.summary.startsWith(item.title));
    assert.ok(item.evidence && item.text.includes(item.evidence));
  }
  const again = await generate(true);
  assert.deepEqual(again.map(i => i.summary), items.map(i => i.summary));
  assert.equal(network.mock.callCount(), 1);
  const day = await usage();
  assert.equal(day.request_items, 21);
  assert.equal(day.response_items, 21);
});

test("30건을 넘으면 중복 원문과 두 방식의 비활성 출처를 제외한 30건만 발행한다", async (t) => {
  const { DB, generate, read, batches, network } = await setup(t, {posts: 3});
  await DB.prepare("UPDATE feeds SET enabled=0 WHERE id=?").bind(feedId(1)).run();
  await DB.prepare("INSERT INTO meta(key,value,updated_at) VALUES('preferences',?,?)")
    .bind(JSON.stringify({keywords: [topic], disabled: [feedId(2)]}), new Date().toISOString()).run();
  const shared = articleUrl(3, 1);
  await DB.prepare("UPDATE posts SET url=? WHERE feed_id=? AND guid='1'")
    .bind(shared + "?utm_source=other", feedId(4)).run();
  const items = await generate();
  assert.equal(items.length, 30);
  assert.equal(new Set(items.map(i => i.url)).size, 30);
  assert.equal(items.filter(i => i.url === shared).length, 1);
  assert.ok(items.every(i => ![feedId(1), feedId(2)].includes(i.sourceId)));
  assert.equal(new Set(items.map(i => i.sourceId)).size, 19);
  assert.ok(items.every(i => i.ai && i.summary.startsWith(i.title)));
  assert.equal(batches[0].length, 30);
  assert.equal(network.mock.callCount(), 1);
  checkCards(await read(), items);
});

test("첫 요약 호출 실패 시 21건의 원문 링크를 유지하며 당일 추가 호출이 없다", async (t) => {
  const { generate, read, network, usage } = await setup(t, {response: "fail"});
  const items = await generate();
  assert.equal(items.length, 21);
  checkCards(await read(), items);
  for (const item of items) {
    assert.ok(!item.ai && !item.summary && !item.evidence);
  }
  assert.equal((await usage()).status, "failed");
  const again = await generate(true);
  assert.deepEqual(again.map(i => i.url), items.map(i => i.url));
  assert.equal(network.mock.callCount(), 1);
});

test("30건 중 근거가 잘못된 한 건만 요약을 숨기고 그 기사 링크는 남긴다", async (t) => {
  const { generate, read, usage, network } = await setup(t, {feeds: 15, posts: 2, response: "partial"});
  const items = await generate();
  assert.equal(items.length, 30);
  assert.equal(items.filter(i => i.ai).length, 29);
  const [missing] = items.filter(i => !i.ai);
  assert.ok(!missing.summary && !missing.evidence);
  checkCards(await read(), items);
  assert.equal((await usage()).response_items, 29);
  assert.equal(network.mock.callCount(), 1);
});

test("08:15 예약 실행으로 30건을 생성하고 08:30에 공개하며 D1 50문 이내를 유지한다", async (t) => {
  const { DB, env, network, read } = await setup(t, {feeds: 15, posts: 2});
  t.mock.method(console, "log", () => {});
  await DB.prepare("INSERT INTO meta(key,value,updated_at) VALUES('first_edition_at',?,?)")
    .bind("2026-12-23", new Date(cutoff).toISOString()).run();
  t.mock.timers.setTime(cutoff + 15 * 60_000);
  const statements = t.mock.method(DB, "prepare");
  await worker.scheduled({cron: "test"}, env, {});
  const count = statements.mock.callCount();
  const row = await DB.prepare("SELECT items FROM reports WHERE id='2026-12-24'").first();
  const articles = JSON.parse(row.items);
  t.diagnostic(`예약 생성 ${articles.length}건, D1 ${count}문`);
  assert.equal(articles.length, 30);
  assert.ok(articles.every(i => i.ai));
  assert.ok(!(await read()).includes(articles[0].title));
  t.mock.timers.setTime(cutoff + 30 * 60_000);
  checkCards(await read(), articles);
  assert.equal(network.mock.callCount(), 1);
  assert.ok(count <= 50, "08:15 D1 문장 수 " + count);
});

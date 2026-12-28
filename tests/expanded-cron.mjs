import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { ensureFeeds, kstCutoffFor } from "../src/worker.js";
import { StrictD1 } from "../test/strict-d1.mjs";

const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const start = kstCutoffFor("2026-12-24").getTime();
const date = new Date(start - 60_000).toISOString();
const entries = Array.from({ length: 15 }, (_, i) =>
  `<item><guid>id-${i}</guid><title>소식 ${i}</title><link>https://news.example.org/${i}</link><pubDate>${date}</pubDate></item>`
).join("");
const xml = `<rss version="2.0"><channel><title>시험 피드</title>${entries}</channel></rss>`;

async function setup(t, total, failedUrl = null) {
  const DB = new StrictD1();
  DB.applySchema(schema);
  t.after(() => DB.close());
  t.mock.timers.enable({ apis: ["Date"], now: start });
  t.mock.method(console, "log", () => {});
  const env = { DB };
  await ensureFeeds(env);
  for (let i = 0; i < total - 9; i++) {
    await DB.prepare("INSERT INTO feeds(id, name, topic, url, created_at) VALUES(?, ?, ?, ?, ?)")
      .bind("ext-" + i, "추가 출처 " + i, "주제", "https://news.example.org/feed/" + i, date).run();
  }
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(String(url));
    if (String(url) === failedUrl) return new Response(null, { status: 503 });
    return new Response(xml, { headers: { "Content-type": "application/rss+xml" } });
  });

  const statements = t.mock.method(DB, "prepare");
  async function tick(minute) {
    t.mock.timers.setTime(start + minute * 60_000 + 40_000);
    statements.mock.resetCalls();
    const result = await worker.scheduled({ cron: "test" }, env, {});
    assert.ok(statements.mock.callCount() <= 50, "한 번의 수집에서 D1 쿼리 50개 이내");
    return result;
  }
  return { DB, urls, tick };
}

for (const total of [15, 16, 30]) {
  test(`아침 출처 ${total}개를 08:14까지 한 번씩 수집한다`, async (t) => {
    const { DB, urls, tick } = await setup(t, total);
    let paired = 0;
    for (let minute = 0; minute < 15; minute++) {
      const before = urls.length;
      const result = await tick(minute);
      const count = urls.length - before;
      assert.ok(count === 1 || count === 2);
      if (count === 2) paired += 1;
      assert.equal(result.pending, total - urls.length);
      assert.equal(result.additional?.length ?? 0, count - 1);
    }
    assert.equal(paired, total - 15);
    assert.equal(urls.length, total);
    assert.equal(new Set(urls).size, total);
    const extras = await DB.prepare("SELECT count(*) n FROM posts WHERE feed_id LIKE 'ext-%'").first();
    assert.equal(extras.n, 15 * (total - 9));
    assert.equal((await DB.prepare("SELECT COUNT(*) n FROM reports").first()).n, 0);
    assert.equal((await DB.prepare("SELECT COUNT(*) n FROM solar_usage").first()).n, 0);
  });
}

test("누락된 실행은 다음 분에 보완하고 연결 실패와 비활성 출처를 구분한다", async (t) => {
  const { DB, urls, tick } = await setup(t, 29, "https://news.example.org/feed/0");
  await DB.prepare("UPDATE feeds SET enabled = 0 WHERE id = 'ext-1'").run();
  for (let minute = 1; minute <= 14; minute++) await tick(minute);
  assert.equal(urls.length, 28);
  assert.equal(new Set(urls).size, 28);
  assert.equal((await DB.prepare("SELECT last_status FROM feeds WHERE id = 'ext-0'").first()).last_status, "error");
  assert.equal((await DB.prepare("SELECT last_status FROM feeds WHERE id = 'ext-1'").first()).last_status, "never");
  assert.equal((await DB.prepare("SELECT count(*) n FROM feeds WHERE last_attempt_at IS NOT NULL").first()).n, 28);
});

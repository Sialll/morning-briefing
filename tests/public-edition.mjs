import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { StrictD1 } from "../test/strict-d1.mjs";

const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const ORIGIN = "https://brief.aajoayo.com";
const DAY = "2026-12-24";
const PATHS = ["/", "/index.html"];
const kst = (date, time) => new Date(date + "T" + time + "+09:00").toISOString();
const release = kst(DAY, "08:30:00");
const URL_TODAY = "https://news.example.org/edition-today";
const TITLE = "오늘 공개할 관측 소식";
const SUMMARY = "오늘 새 우주 관측 결과를 발표했습니다.";
const EVIDENCE = "private-evidence 관측 결과를 오늘 공개했습니다.";

async function seedEdition(db, date, marker, visibleAt) {
  const article = {
    index: 1, source: "공개 관측소", sourceId: "ext-private-id",
    title: marker === "today" ? TITLE : "reserved-title-" + marker,
    url: "https://news.example.org/edition-" + marker,
    publishedAt: kst(date, "07:45:00"),
    topic: "private-topic", text: "private-description " + EVIDENCE,
    summary: marker === "today" ? SUMMARY : "reserved-summary-" + marker,
    evidence: EVIDENCE, ai: true, aiAllowed: true, cached: false, warning: "",
  };
  const items = [article];
  if (marker === "today") {
    items.push({
      ...article, index: 2, title: "요약 없는 공지", url: "https://news.example.org/plain",
      sourceId: "ext-private-id-two", text: "private-description-summary-fallback",
      ai: false, summary: "private-unverified-summary", evidence: "",
    });
  }
  await db.prepare(
    "INSERT INTO reports(id, kind, date, status, note, cutoff, generated_at, visible_at, items) " +
    "VALUES (?, 'daily', ?, 'ok', 'private-note', ?, ?, ?, ?)"
  ).bind(date, date, kst(date, "08:00:00"), kst(date, "08:15:00"),
    visibleAt ?? kst(date, "08:30:00"), JSON.stringify(items)).run();
}

async function setup(t, now = release) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const external = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("브리핑을 읽으며 외부 요청을 보냈어요.");
  });
  const db = new StrictD1();
  db.applySchema(SCHEMA);
  t.after(() => db.close());
  const env = {
    DB: db, APP_ORIGIN: ORIGIN,
    BRIEF_PASSWORD: "private-test-password", SOLAR_API_KEY: "private-test-key",
  };
  const prefs = { keywords: ["private-interest"], disabled: [], effectiveFrom: DAY, updatedAt: release };
  await db.prepare("INSERT INTO meta(key, value, updated_at) VALUES ('preferences', ?, ?)")
    .bind(JSON.stringify(prefs), release).run();
  await db.prepare("INSERT INTO feeds(id, name, topic, url, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind("ext-private-id", "private-feed-name", "private-topic", "https://news.example.org/private-feed", release).run();
  await seedEdition(db, "2026-12-22", "older");
  await seedEdition(db, "2026-12-23", "yesterday");
  await seedEdition(db, DAY, "today");
  await seedEdition(db, "2026-12-25", "future");
  const request = (path, method = "GET", login = false) => {
    const headers = { Origin: ORIGIN };
    if (login) headers.Authorization = "Basic " + btoa("brief:" + env.BRIEF_PASSWORD);
    return worker.fetch(new Request(ORIGIN + path, { method, headers }), env, {});
  };
  const writes = async () => (await db.prepare("SELECT total_changes() AS n").first()).n;
  return { db, request, external, writes };
}

function checkPublic(html) {
  assert.doesNotMatch(html, /private-(?:topic|description|evidence|note|interest|feed|id|test|unverified)/);
  assert.doesNotMatch(html, /(?:reserved-title|reserved-summary|edition)-(?:older|future)/);
  assert.doesNotMatch(html, /\/api\/(?:generate|refresh|sources|status|editions)|id="(?:refresh-form|generate-button)"/);
}

function checkHidden(html) {
  checkPublic(html);
  for (const value of [TITLE, SUMMARY, URL_TODAY, "요약 없는 공지"]) {
    assert.ok(!html.includes(value), "공개 전 노출된 항목 " + value);
  }
}

test("공개 주소 두 곳은 인증 없이 GET과 HEAD를 지원하며 읽기만 한다", async (t) => {
  const { request, writes, external } = await setup(t);
  const baseline = await writes();
  for (const path of PATHS) {
    for (const method of ["GET", "HEAD"]) {
      const response = await request(path, method);
      assert.equal(response.status, 200, method + " " + path);
      assert.equal(response.headers.get("www-authenticate"), null);
      assert.match(response.headers.get("content-type") || "", /text\/html/i);
      assert.match(response.headers.get("cache-control") || "", /no-store/i);
      assert.match(response.headers.get("x-robots-tag") || "", /noindex/i);
      const body = await response.text();
      if (method === "HEAD") assert.equal(body, "");
      else {
        checkPublic(body);
        assert.ok(body.includes(TITLE));
        assert.ok(body.includes(SUMMARY));
        assert.ok(body.includes('href="' + URL_TODAY + '"'));
      }
    }
  }
  checkPublic(await (await request("/", "GET", true)).text());
  assert.equal(await writes(), baseline);
  assert.equal(external.mock.callCount(), 0);
});

test("08:29:59 KST에는 오늘 판을 숨기고 08:30부터 오늘 판만 공개한다", async (t) => {
  const { request, db } = await setup(t, kst(DAY, "08:29:59"));
  for (const path of PATHS) {
    const response = await request(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    checkHidden(html);
    assert.ok(html.includes("reserved-title-yesterday"));
  }
  // A mistakenly early visible_at must not override the release time.
  await db.prepare("UPDATE reports SET visible_at = ? WHERE id = ?")
    .bind(kst(DAY, "08:15:00"), DAY).run();
  checkHidden(await (await request("/")).text());
  t.mock.timers.setTime(Date.parse(release));
  const html = await (await request("/?date=2026-12-22")).text();
  checkPublic(html);
  assert.doesNotMatch(html, /(?:reserved-title|reserved-summary|edition)-yesterday/);
  assert.ok(html.includes(TITLE));
  assert.ok(html.includes(SUMMARY));
});

test("늦게 공개되는 판과 공개 시각이 잘못된 판은 노출하지 않는다", async (t) => {
  const { db, request } = await setup(t);
  for (const visibleAt of [kst(DAY, "08:45:00"), "invalid-date"]) {
    await db.prepare("UPDATE reports SET visible_at = ? WHERE id = ?").bind(visibleAt, DAY).run();
    const response = await request("/");
    assert.equal(response.status, 200);
    checkHidden(await response.text());
  }
});

test("오늘과 어제 판이 없으면 과거 보관본이나 미래 예약판을 꺼내지 않는다", async (t) => {
  const { db, request } = await setup(t);
  await db.prepare("DELETE FROM reports WHERE id IN (?, ?)").bind(DAY, "2026-12-23").run();
  const response = await request("/?date=2026-12-22");
  assert.equal(response.status, 200);
  checkHidden(await response.text());
});

test("관리자 화면과 조회·변경 API는 계속 로그인이 필요하다", async (t) => {
  const { request, external } = await setup(t);
  const paths = {
    GET: ["/admin", "/settings", "/sources", "/api/status", "/api/editions", "/api/sources"],
    POST: ["/settings", "/api/generate", "/api/refresh", "/api/sources/search",
      "/api/sources/preview", "/api/sources/add", "/api/sources/remove"],
  };
  for (const [method, routes] of Object.entries(paths)) {
    for (const path of routes) {
      const response = await request(path, method);
      assert.equal(response.status, 401, method + " " + path);
      assert.match(response.headers.get("www-authenticate") || "", /^Basic\b/i);
    }
  }
  assert.equal((await request("/admin", "GET", true)).status, 200);
  assert.equal(external.mock.callCount(), 0);
});

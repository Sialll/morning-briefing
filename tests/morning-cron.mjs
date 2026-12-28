import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock } from "node:test";
import worker, {
  collectFeed,
  ensureFeeds,
  kstCutoffFor,
  kstDateKey,
  kstParts,
} from "../src/worker.js";
import * as index from "../src/index.js";
import { StrictD1 } from "../test/strict-d1.mjs";

const ORIGIN = "https://brief.aajoayo.com";
const PASSWORD = "test-password";
const DAY = "2026-12-24";
const CUTOFF = kstCutoffFor(DAY).toISOString();
const VISIBLE_AT = new Date(kstCutoffFor(DAY).getTime() + 30 * 60 * 1000).toISOString();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");

const FEEDS = [
  { id: "nasa", name: "NASA", url: "https://www.nasa.gov/feed/", aiAllowed: true },
  { id: "mit-ai", name: "MIT AI", url: "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml", aiAllowed: true },
  { id: "mit-engineering", name: "MIT Engineering", url: "https://news.mit.edu/rss/school/engineering", aiAllowed: true },
  { id: "esa-social", name: "ESA · Bluesky", url: "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss", aiAllowed: true },
  { id: "ai2-social", name: "Ai2 · Bluesky", url: "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss", aiAllowed: true },
  { id: "usgs-earthquake", name: "USGS 지진 정보", url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom", aiAllowed: false },
  { id: "kaist-ee", name: "KAIST 전기및전자공학부 연구성과", url: "https://ee.kaist.ac.kr/research-achieve/feed/", aiAllowed: false },
  { id: "msit-press", name: "과학기술정보통신부 보도자료", url: "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94", aiAllowed: false },
  { id: "mois-press", name: "행정안전부 보도자료", url: "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012", aiAllowed: false },
];

function createEnv() {
  const db = new StrictD1();
  db.applySchema(SCHEMA);
  return {
    env: {
      DB: db,
      APP_ORIGIN: ORIGIN,
      BRIEF_PASSWORD: PASSWORD,
      SOLAR_API_KEY: "test-key",
    },
    db,
  };
}

function rss(title, items) {
  const body = items.map((item, index) => `<item>
    <title>${item.title}</title>
    <link>${item.url}</link>
    <guid>${item.guid || `g-${index}`}</guid>
    <description><![CDATA[ ${item.text || ""} ]]></description>
    <pubDate>${item.date}</pubDate>
  </item>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${title}</title>${body}</channel></rss>`;
}

function feedXml(feedId) {
  const feed = FEEDS.find((candidate) => candidate.id === feedId);
  const origin = new URL(feed.url).origin;
  const item = {
    guid: `${feedId}-1`,
    title: `${feed.name} 소식`,
    url: `${origin}/item-${feedId}`,
    text: "우주 최신 기술 AI 지진 정책 소식이 담긴 설명이에요.",
    date: "2026-12-23T20:00:00.000Z",
  };
  return rss(feed.name, [item]);
}

function allFeeds() {
  const result = {};
  for (const feed of FEEDS) result[feed.url] = { xml: feedXml(feed.id) };
  return result;
}

function validSolar(body) {
  const user = body.messages.find((message) => message.role === "user");
  const items = JSON.parse(user.content).items;
  return {
    choices: [{
      message: {
        content: JSON.stringify({
          items: items.map((item) => ({
            i: item.i,
            summary: `요약 ${item.title.slice(0, 40)}`,
            evidence: item.description.slice(0, 100),
          })),
        }),
      },
    }],
  };
}

function installFetch(feeds, solar) {
  const solarCalls = [];
  globalThis.fetch = async (input, init) => {
    const href = typeof input === "string" ? input : input.url;
    if (href.includes("/v1/chat/completions")) {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      solarCalls.push(body);
      const payload = typeof solar === "function" ? solar(body, solarCalls.length) : solar;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    const feed = feeds[href];
    if (!feed) return new Response("not found", { status: 404 });
    if (feed.status) return new Response("feed error", { status: feed.status });
    return new Response(feed.xml, { status: 200, headers: { "content-type": "application/rss+xml" } });
  };
  return solarCalls;
}

function seedPrefs(db, keywords, disabled) {
  const value = JSON.stringify({ keywords, disabled, updatedAt: new Date().toISOString(), effectiveFrom: DAY });
  db.prepare(`INSERT INTO meta (key, value, updated_at) VALUES ('preferences', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .bind(value, new Date().toISOString()).run();
}

function seedPost(db, feedId, { guid, title, text, publishedAt = "2026-12-23T20:00:00.000Z" }) {
  const feed = FEEDS.find((candidate) => candidate.id === feedId);
  const url = `${new URL(feed.url).origin}/item-${guid}`;
  db.prepare(`INSERT INTO posts (feed_id, guid, url, title, text, published_at, collected_at, content_hash, undated)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`)
    .bind(feedId, guid, url, title, text, publishedAt, new Date().toISOString(), `seed-${guid}`).run();
}

function authHeaders() {
  return {
    authorization: `Basic ${Buffer.from(`brief:${PASSWORD}`).toString("base64")}`,
    origin: ORIGIN,
  };
}

function reportRow(db) {
  return db.prepare("SELECT * FROM reports WHERE id = ? AND kind = 'daily'").bind(DAY).first();
}

let timersEnabled = false;

function useTime(isoUtc) {
  if (!timersEnabled) {
    mock.timers.enable({ apis: ["Date"] });
    timersEnabled = true;
  }
  mock.timers.setTime(Date.parse(isoUtc));
}

function resetTime() {
  if (timersEnabled) {
    mock.timers.reset();
    timersEnabled = false;
  }
}

test("exports the KST helpers and delegates fetch to the original handler", async (t) => {
  for (const name of ["ensureFeeds", "collectFeed", "kstCutoffFor", "kstDateKey", "kstParts"]) {
    assert.equal(typeof index[name], "function", name);
  }
  assert.equal(kstCutoffFor(DAY).toISOString(), CUTOFF);
  assert.equal(kstDateKey(new Date("2026-12-23T23:30:00.000Z")), DAY);
  assert.deepEqual(kstParts(new Date("2026-12-23T23:30:00.000Z")), {
    year: 2026, month: 12, day: 24, hour: 8, minute: 30, second: 0,
  });

  const { env } = createEnv();
  const unauthorized = new Request(`${ORIGIN}/api/status`, {
    headers: { authorization: `Basic ${Buffer.from("brief:wrong").toString("base64")}` },
  });
  assert.equal((await worker.fetch(unauthorized, env, {})).status, 401);
  t.after(resetTime);
});

test("08:00-08:14 collects one due enabled feed per minute, records failures, and waits", async (t) => {
  const { env, db } = createEnv();
  installFetch(allFeeds());
  useTime(`2026-12-23T23:00:00.000Z`);
  t.after(resetTime);

  await ensureFeeds(env);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진"], ["usgs-earthquake"]);
  const active = FEEDS.filter((feed) => feed.id !== "usgs-earthquake");

  for (let minute = 0; minute <= 14; minute += 1) {
    useTime(`2026-12-23T23:${String(minute).padStart(2, "0")}:00.000Z`);
    const result = await worker.scheduled({ cron: "test" }, env, {});
    if (minute < active.length) {
      assert.equal(result.type, "morning_collect");
      assert.equal(result.pending, active.length - minute - 1);
    } else {
      assert.equal(result.type, "morning_wait");
      assert.equal(result.pending, 0);
    }
    const attempted = await db.prepare("SELECT COUNT(*) AS n FROM feeds WHERE last_attempt_at IS NOT NULL").first();
    assert.equal(Number(attempted.n), Math.min(minute + 1, active.length));
  }

  const disabled = await db.prepare("SELECT last_attempt_at FROM feeds WHERE id = 'usgs-earthquake'").first();
  assert.equal(disabled.last_attempt_at, null);
  assert.equal(await reportRow(db), null);
});

test("08:15 generates the edition and 08:30 exposes it", async (t) => {
  const { env, db } = createEnv();
  installFetch(allFeeds(), validSolar);
  useTime(`2026-12-23T23:00:00.000Z`);
  t.after(resetTime);

  await ensureFeeds(env);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진"], []);

  for (let minute = 0; minute <= 14; minute += 1) {
    useTime(`2026-12-23T23:${String(minute).padStart(2, "0")}:00.000Z`);
    await worker.scheduled({ cron: "test" }, env, {});
  }
  assert.equal(await reportRow(db), null);

  useTime(`2026-12-23T23:15:00.000Z`);
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  const report = await reportRow(db);
  assert.ok(report);
  assert.equal(report.status, "ok");
  assert.equal(report.cutoff, CUTOFF);
  assert.equal(report.visible_at, VISIBLE_AT);
  assert.equal(report.generated_at, `2026-12-23T23:15:00.000Z`);
  assert.ok(JSON.parse(report.items).length > 0);

  useTime(`2026-12-23T23:20:00.000Z`);
  const hidden = await (await worker.fetch(
    new Request(`${ORIGIN}/api/status`, { headers: authHeaders() }),
    env,
    {}
  )).json();
  assert.equal(hidden.today.items.length, 0);
  assert.equal(hidden.today.hidden, true);

  useTime(`2026-12-23T23:30:00.000Z`);
  const visible = await (await worker.fetch(
    new Request(`${ORIGIN}/api/status`, { headers: authHeaders() }),
    env,
    {}
  )).json();
  assert.ok(visible.today.items.length > 0);
  assert.ok(!visible.today.hidden);
});

test("/api/generate is blocked before 08:15 and allowed at 08:15", async (t) => {
  const { env, db } = createEnv();
  const solarCalls = installFetch(allFeeds(), validSolar);
  useTime(`2026-12-23T22:59:00.000Z`);
  t.after(resetTime);

  await ensureFeeds(env);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진"], []);
  seedPost(db, "nasa", {
    guid: "n1",
    title: "NASA 우주 발사",
    text: "NASA가 달로 향하는 우주 발사 소식을 전했어요.",
  });

  const generate = async () => worker.fetch(
    new Request(`${ORIGIN}/api/generate`, { method: "POST", headers: authHeaders(), body: "{}" }),
    env,
    {}
  );

  for (const time of [
    `2026-12-23T22:59:00.000Z`,
    `2026-12-23T23:00:00.000Z`,
    `2026-12-23T23:10:00.000Z`,
    `2026-12-23T23:14:00.000Z`,
  ]) {
    useTime(time);
    const response = await generate();
    assert.equal(response.status, 409, time);
    assert.equal(
      (await response.json()).error,
      "수집이 끝나는 오전 8시 15분부터 생성할 수 있어요."
    );
    assert.equal(await reportRow(db), null);
    assert.equal(solarCalls.length, 0);
  }

  useTime(`2026-12-23T23:15:00.000Z`);
  const allowed = await generate();
  assert.equal(allowed.status, 200);
  assert.ok(await reportRow(db));
  assert.equal(solarCalls.length, 1);
});

test("zero posts with failed sources becomes error and regenerates after recovery", async (t) => {
  const { env, db } = createEnv();
  const failing = Object.fromEntries(FEEDS.map((feed) => [feed.url, { status: 500 }]));
  installFetch(failing);
  useTime(`2026-12-23T23:00:00.000Z`);
  t.after(resetTime);

  await ensureFeeds(env);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진"], []);

  for (let minute = 0; minute <= 14; minute += 1) {
    useTime(`2026-12-23T23:${String(minute).padStart(2, "0")}:00.000Z`);
    await worker.scheduled({ cron: "test" }, env, {});
  }
  useTime(`2026-12-23T23:15:00.000Z`);
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});

  let report = await reportRow(db);
  assert.ok(report);
  assert.equal(report.status, "error");
  assert.equal(JSON.parse(report.items).length, 0);

  installFetch(allFeeds(), validSolar);
  for (const feed of FEEDS) await collectFeed(env, feed.id);

  useTime(`2026-12-23T23:20:00.000Z`);
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  report = await reportRow(db);
  assert.equal(report.status, "ok");
  assert.ok(JSON.parse(report.items).length > 0);
});

test("existing solar usage blocks re-calls and successful summaries are reused", async (t) => {
  const { env, db } = createEnv();
  const solarCalls = installFetch(allFeeds(), validSolar);
  useTime(`2026-12-23T23:15:00.000Z`);
  t.after(resetTime);

  await ensureFeeds(env);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진"], []);

  const nasaTitle = "NASA 우주 발사";
  const nasaText = "NASA가 달로 향하는 우주 발사 소식을 전했어요.";
  const aiTitle = "MIT AI 연구";
  const aiText = "MIT가 인공지능 연구 결과를 발표했어요.";
  const kaistTitle = "KAIST 최신 기술 성과";
  const kaistText = "KAIST가 최신 기술 연구 성과를 공개했어요.";
  const secondTitle = "NASA 우주 관측";
  const secondText = "NASA가 새로운 우주 관측 소식을 전했어요.";

  seedPost(db, "nasa", { guid: "n1", title: nasaTitle, text: nasaText });
  seedPost(db, "mit-ai", { guid: "m1", title: aiTitle, text: aiText });
  seedPost(db, "kaist-ee", { guid: "k1", title: kaistTitle, text: kaistText });

  const generate = async (body = "{}") => worker.fetch(
    new Request(`${ORIGIN}/api/generate`, { method: "POST", headers: authHeaders(), body }),
    env,
    {}
  );

  let response = await generate();
  assert.equal(response.status, 200);
  assert.equal(solarCalls.length, 1);
  let items = JSON.parse((await reportRow(db)).items);
  assert.ok(items.find((item) => item.sourceId === "nasa" && item.title === nasaTitle)?.summary);
  assert.ok(items.find((item) => item.sourceId === "mit-ai" && item.title === aiTitle)?.summary);

  seedPost(db, "nasa", {
    guid: "n2",
    title: secondTitle,
    text: secondText,
    publishedAt: "2026-12-23T21:00:00.000Z",
  });
  response = await generate(JSON.stringify({ force: true }));
  assert.equal(response.status, 200);
  assert.equal(solarCalls.length, 1);

  items = JSON.parse((await reportRow(db)).items);
  const nasaItems = items.filter((item) => item.sourceId === "nasa");
  assert.equal(nasaItems.length, 2);
  assert.ok(nasaItems.find(item => item.title === nasaTitle)?.summary, "preserve the older verified summary");
  assert.equal(nasaItems[0].title, secondTitle);
  assert.equal(nasaItems[0].summary, "");

  const reused = items.find((item) => item.sourceId === "mit-ai" && item.title === aiTitle);
  assert.ok(reused?.summary);

  const emptyAi = items.filter((item) => item.aiAllowed && !item.summary);
  assert.equal(emptyAi.length, 1);
  assert.equal(emptyAi[0].title, secondTitle);

  db.prepare("UPDATE solar_usage SET status = 'failed' WHERE day = ?").bind(DAY).run();
  response = await generate(JSON.stringify({ force: true }));
  assert.equal(response.status, 200);
  assert.equal(solarCalls.length, 1);

  db.prepare("UPDATE solar_usage SET status = 'running' WHERE day = ?").bind(DAY).run();
  response = await generate(JSON.stringify({ force: true }));
  assert.equal(response.status, 200);
  assert.equal(solarCalls.length, 1);
});

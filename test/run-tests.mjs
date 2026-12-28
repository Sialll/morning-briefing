import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, copyFileSync, appendFileSync, readFileSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { mock } from "node:test";
import { StrictD1 } from "./strict-d1.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const schema = readFileSync(join(root, "schema.sql"), "utf8");
const build = join(__dirname, ".build");
rmSync(build, { recursive: true, force: true });
mkdirSync(build, { recursive: true });

copyFileSync(join(root, "src/index.js"), join(build, "index.js"));
copyFileSync(join(root, "src/preferences.js"), join(build, "preferences.js"));
copyFileSync(join(__dirname, "stub-feeds.js"), join(build, "feeds.js"));

const buildFiles = new Set(["index.js", "preferences.js", "feeds.js"]);
const pending = [join(root, "src/index.js"), join(root, "src/preferences.js")];

function localImports(source) {
  return [...source.matchAll(/from\s+["'](\.[^"']+)["']/g)].map((match) => match[1]);
}

function exportedNames(source) {
  const names = new Set();
  for (const match of source.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/g)) {
    names.add(match[1]);
  }
  for (const match of source.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of match[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) names.add(name);
    }
  }
  return names;
}

while (pending.length) {
  const sourceFile = pending.shift();
  const source = readFileSync(sourceFile, "utf8");
  for (const specifier of localImports(source)) {
    const resolved = join(root, "src", specifier);
    const target = relative(join(root, "src"), resolved);
    if (buildFiles.has(target)) continue;
    if (!existsSync(resolved)) throw new Error(`빌드에 필요한 모듈을 찾을 수 없어요: ${specifier}`);
    copyFileSync(resolved, join(build, target));
    buildFiles.add(target);
    pending.push(resolved);
  }
}

const stubNames = exportedNames(readFileSync(join(build, "feeds.js"), "utf8"));
const needed = new Set();
for (const name of buildFiles) {
  if (name === "feeds.js") continue;
  const source = readFileSync(join(build, name), "utf8");
  for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*["']\.\/feeds\.js["']/g)) {
    for (const part of match[1].split(",")) {
      const imported = part.trim().split(/\s+as\s+/)[0].trim();
      if (imported) needed.add(imported);
    }
  }
}
const realNames = exportedNames(readFileSync(join(root, "src/feeds.js"), "utf8"));
const missing = [...needed].filter((name) => !stubNames.has(name));
const missingFromReal = missing.filter((name) => !realNames.has(name));
if (missingFromReal.length) {
  throw new Error(`stub-feeds.js에 없고 실제 feeds.js에도 없는 export: ${missingFromReal.join(", ")}`);
}
if (missing.length) {
  appendFileSync(
    join(build, "feeds.js"),
    `\n${missing.map((name) => `export { ${name} } from "../../src/feeds.js";`).join("\n")}\n`
  );
}

const worker = (await import(join(build, "index.js"))).default;

const ORIGIN = "https://brief.aajoayo.com";
const PASSWORD = "test-password";
const SOLAR_KEY = "test-key";
const NASA_URL = "https://www.nasa.gov/feed/";
const MIT_AI_URL = "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml";
const MIT_ENG_URL = "https://news.mit.edu/rss/school/engineering";
const ESA_URL = "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss";
const AI2_URL = "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss";
const USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom";
const KAIST_URL = "https://ee.kaist.ac.kr/research-achieve/feed/";
const MSIT_URL = "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94";
const MOIS_URL = "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012";

const CATALOG_SEED = [
  ["nasa", "NASA", NASA_URL, 1],
  ["mit-ai", "MIT AI", MIT_AI_URL, 1],
  ["mit-engineering", "MIT Engineering", MIT_ENG_URL, 1],
  ["esa-social", "ESA · Bluesky", ESA_URL, 1],
  ["ai2-social", "Ai2 · Bluesky", AI2_URL, 1],
  ["usgs-earthquake", "USGS 지진 정보", USGS_URL, 0],
  ["kaist-ee", "KAIST", KAIST_URL, 0],
  ["msit-press", "MSIT", MSIT_URL, 0],
  ["mois-press", "MOIS", MOIS_URL, 0],
];

function createEnv(options = {}) {
  const password = Object.prototype.hasOwnProperty.call(options, "password")
    ? options.password
    : PASSWORD;
  const solarKey = Object.prototype.hasOwnProperty.call(options, "solarKey")
    ? options.solarKey
    : SOLAR_KEY;
  const db = new StrictD1();
  db.applySchema(schema);
  for (const [id, name, url, aiAllowed] of CATALOG_SEED) {
    db.prepare(
      `INSERT INTO feeds (id, name, topic, url, ai_allowed, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    ).bind(id, name, "", url, aiAllowed, new Date().toISOString()).run();
  }
  return {
    env: {
      DB: db,
      APP_ORIGIN: ORIGIN,
      BRIEF_PASSWORD: password,
      SOLAR_API_KEY: solarKey,
    },
    db,
  };
}

function req(path, { method = "GET", body, headers = {}, auth = true, origin = ORIGIN } = {}) {
  const resolvedHeaders = { origin, ...headers };
  if (auth) resolvedHeaders.authorization = `Basic ${Buffer.from(`brief:${PASSWORD}`).toString("base64")}`;
  const init = { method, headers: resolvedHeaders };
  if (body !== undefined) {
    if (typeof body === "string") init.body = body;
    else {
      init.body = JSON.stringify(body);
      if (!resolvedHeaders["content-type"]) resolvedHeaders["content-type"] = "application/json";
    }
  }
  return new Request(`${ORIGIN}${path}`, init);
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
    return new Response(feed.xml, {
      status: 200,
      headers: { "content-type": "application/rss+xml" },
    });
  };
  return solarCalls;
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

function atom(title, items) {
  const body = items.map((item, index) => `<entry>
    <title>${item.title}</title>
    <link href="${item.url}"/>
    <id>${item.guid || `urn:test:${index}`}</id>
    <updated>${item.date}</updated>
    <summary>${item.text || ""}</summary>
  </entry>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>${title}</title>${body}</feed>`;
}

function allFeeds() {
  const item = (guid, title, url, text) => ({
    guid,
    title,
    url,
    text,
    date: "2026-12-23T20:00:00Z",
  });
  return {
    [NASA_URL]: { xml: rss("NASA", [item("n1", "NASA first", "https://www.nasa.gov/n1", "First NASA description.")]) },
    [MIT_AI_URL]: { xml: rss("MIT AI", [item("m1", "AI first", "https://news.mit.edu/m1", "First AI description.")]) },
    [MIT_ENG_URL]: { xml: rss("MIT Engineering", [item("e1", "Engineering first", "https://news.mit.edu/e1", "First engineering description.")]) },
    [ESA_URL]: { xml: rss("ESA", [item("s1", "ESA first", "https://bsky.app/s1", "First ESA description.")]) },
    [AI2_URL]: { xml: rss("Ai2", [item("a1", "Ai2 first", "https://bsky.app/a1", "First Ai2 description.")]) },
    [USGS_URL]: { xml: atom("USGS", [{ title: "M 4.8 earthquake", url: "https://earthquake.usgs.gov/u1", guid: "u1", date: "2026-12-23T20:00:00Z", text: "A magnitude 4.8 earthquake was recorded." }]) },
    [KAIST_URL]: { xml: rss("KAIST", [item("k1", "KAIST first", "https://ee.kaist.ac.kr/k1", "First KAIST description.")]) },
    [MSIT_URL]: { xml: rss("MSIT", [item("x1", "MSIT first", "https://www.msit.go.kr/x1", "First MSIT description.")]) },
    [MOIS_URL]: { xml: rss("MOIS", [item("o1", "MOIS first", "https://www.mois.go.kr/o1", "First MOIS description.")]) },
  };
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

function emptySolar() {
  return { choices: [{ message: { content: JSON.stringify({ items: [] }) } }] };
}

function invalidSolar() {
  return { choices: [{ message: { content: "not json" } }] };
}

function seedPost(db, feedId, { guid, url, title, text, publishedAt, collectedAt = new Date().toISOString() }) {
  db.prepare(
    `INSERT INTO posts (feed_id, guid, url, title, text, published_at, collected_at, content_hash, undated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).bind(feedId, guid, url, title, text, publishedAt, collectedAt, `seed-${guid}`).run();
}

function setFeedStatus(db, feedId, status, lastCollectedAt) {
  db.prepare(
    `UPDATE feeds SET last_status = ?, last_collected_at = ?, last_attempt_at = ?, consecutive_failures = ?
     WHERE id = ?`
  ).bind(status, lastCollectedAt, lastCollectedAt, status === "error" ? 1 : 0, feedId).run();
}

function seedPrefs(db, keywords, disabled = []) {
  const value = JSON.stringify({ keywords, disabled, updatedAt: new Date().toISOString(), effectiveFrom: "2026-12-24" });
  db.prepare(
    `INSERT INTO meta (key, value, updated_at) VALUES ('preferences', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).bind(value, new Date().toISOString()).run();
}

function seedOkReport(db, day) {
  db.prepare(
    `INSERT INTO reports (id, kind, date, status, note, cutoff, generated_at, visible_at, items, signature, attempts, schema_version)
     VALUES (?, 'daily', ?, 'ok', '', ?, ?, ?, '[]', 'seeded', 0, 1)`
  ).bind(day, day, `${day}T08:00:00.000Z`, `${day}T08:00:00.000Z`, `${day}T08:30:00.000Z`).run();
  db.prepare(
    `INSERT INTO meta (key, value, updated_at) VALUES ('first_edition_at', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).bind(new Date().toISOString(), new Date().toISOString()).run();
}

async function reportOf(db, day = "2026-12-24") {
  const row = await db.prepare("SELECT * FROM reports WHERE id = ? AND kind = 'daily'").bind(day).first();
  if (!row) return null;
  return {
    ...row,
    items: JSON.parse(row.items),
    generatedAt: row.generated_at,
    visibleAt: row.visible_at,
    cutoff: row.cutoff,
  };
}

test("no BRIEF_PASSWORD blocks every private path with 401 and WWW-Authenticate", async (t) => {
  const { env } = createEnv({ password: undefined });
  t.after(resetTime);
  for (const path of ["/admin", "/api/status", "/api/editions", "/settings", "/api/refresh", "/api/generate", "/unknown"]) {
    const response = await worker.fetch(req(path, { auth: false }), env, {});
    assert.equal(response.status, 401, path);
    assert.match(response.headers.get("www-authenticate") || "", /Basic/);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
  }
});

test("Basic auth accepts brief and exposes no secrets", async (t) => {
  const { env } = createEnv();
  t.after(resetTime);
  const wrong = await worker.fetch(
    req("/api/status", { auth: false, headers: { authorization: `Basic ${Buffer.from("brief:wrong").toString("base64")}` } }),
    env,
    {}
  );
  assert.equal(wrong.status, 401);
  const response = await worker.fetch(req("/api/status"), env, {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.ok(!JSON.stringify(data).includes(PASSWORD));
  assert.ok(!JSON.stringify(data).includes(SOLAR_KEY));
  const html = await worker.fetch(req("/"), env, {});
  assert.equal(html.status, 200);
  assert.ok(!(await html.text()).includes(PASSWORD));
});

test("/settings renders and saves enabled checkboxes, keywords, and disabled feeds", async (t) => {
  const { env, db } = createEnv();
  t.after(resetTime);
  const page = await worker.fetch(req("/settings"), env, {});
  assert.equal(page.status, 200);
  assert.match(await page.text(), /관심사/);

  const save = async (keywords, enabled) => {
    const params = new URLSearchParams();
    params.append("keywords", keywords);
    for (const id of enabled) params.append("enabled", id);
    return worker.fetch(
      req("/settings", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      }),
      env,
      {}
    );
  };

  const first = await save("우주, AI", [
    "nasa", "mit-ai", "mit-engineering", "esa-social", "ai2-social",
    "kaist-ee", "msit-press", "mois-press",
  ]);
  assert.equal(first.status, 303);
  let row = await db.prepare("SELECT value FROM meta WHERE key = 'preferences'").first();
  let prefs = JSON.parse(row.value);
  assert.deepEqual(prefs.disabled, ["usgs-earthquake"]);
  assert.deepEqual(prefs.keywords, ["우주", "AI"]);

  const second = await save("우주", ["nasa", "mit-ai", "mois-press"]);
  assert.equal(second.status, 303);
  row = await db.prepare("SELECT value FROM meta WHERE key = 'preferences'").first();
  prefs = JSON.parse(row.value);
  assert.deepEqual(prefs.disabled, [
    "mit-engineering",
    "esa-social",
    "ai2-social",
    "usgs-earthquake",
    "kaist-ee",
    "msit-press",
  ]);
  assert.deepEqual(prefs.keywords, ["우주"]);
});

test("first cron tick collects one never-attempted feed, then generates after 08:00", async (t) => {
  const { env, db } = createEnv();
  installFetch(allFeeds(), validSolar);
  const times = [
    "2026-12-23T23:00:00Z",
    "2026-12-23T23:05:00Z",
    "2026-12-23T23:10:00Z",
    "2026-12-23T23:15:00Z",
    "2026-12-23T23:20:00Z",
    "2026-12-23T23:25:00Z",
    "2026-12-23T23:30:00Z",
    "2026-12-23T23:35:00Z",
    "2026-12-23T23:40:00Z",
    "2026-12-23T23:45:00Z",
  ];
  for (let index = 0; index < times.length; index += 1) {
    useTime(times[index]);
    await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
    const attempted = await db.prepare("SELECT COUNT(*) AS n FROM feeds WHERE last_attempt_at IS NOT NULL").first();
    if (index < 9) {
      assert.equal(Number(attempted.n), index + 1);
    } else {
      assert.ok(await db.prepare("SELECT 1 FROM meta WHERE key = 'first_edition_at'").first());
      assert.ok((await reportOf(db)).items.length > 0);
    }
  }
  assert.ok(await db.prepare("SELECT 1 FROM meta WHERE key = 'first_edition_at'").first());
  assert.ok((await reportOf(db)).items.length > 0);
  t.after(resetTime);
});

test("collection stores new items, dedupes guids, and decodes HTML", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  const xml = rss("NASA", [
    {
      guid: "a",
      title: "Tom &amp; Jerry&#x27;s",
      url: "https://www.nasa.gov/a",
      text: "&lt;p&gt;Hello &amp; welcome&lt;/p&gt;",
      date: "2026-12-23T20:00:00Z",
    },
    {
      guid: "b",
      title: "Second",
      url: "https://www.nasa.gov/b",
      text: "Body",
      date: "2026-12-23T21:00:00Z",
    },
    {
      guid: "a",
      title: "Duplicate",
      url: "https://www.nasa.gov/a",
      text: "Duplicate",
      date: "2026-12-23T22:00:00Z",
    },
  ]);
  installFetch({ [NASA_URL]: { xml } }, validSolar);
  const response = await worker.fetch(
    req("/api/refresh", { method: "POST", body: { feedId: "nasa" } }),
    env,
    {}
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.result.count, 2);
  const rows = (await db.prepare("SELECT guid, title, text FROM posts WHERE feed_id = 'nasa' ORDER BY guid").all()).results;
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.guid === "a").title, "Tom & Jerry's");
  assert.match(rows.find((row) => row.guid === "a").text, /Hello & welcome/);
});

test("edition uses real topics, AI allow flags, and a JSON-only Solar request", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진", "정책", "policy"]);
  const now = "2026-12-23T20:00:00Z";
  const feedHosts = {
    nasa: "https://www.nasa.gov",
    "mit-ai": "https://news.mit.edu",
    "mit-engineering": "https://news.mit.edu",
    "esa-social": "https://bsky.app",
    "ai2-social": "https://bsky.app",
    "usgs-earthquake": "https://earthquake.usgs.gov",
    "kaist-ee": "https://ee.kaist.ac.kr",
    "msit-press": "https://www.msit.go.kr",
    "mois-press": "https://www.mois.go.kr",
  };
  const seed = (feedId, guid, title, text, ai) => {
    seedPost(db, feedId, { guid, url: `${feedHosts[feedId]}/${guid}`, title, text, publishedAt: now });
    setFeedStatus(db, feedId, "ok", "2026-12-23T22:00:00Z");
  };
  seed("nasa", "n1", "NASA moon rocket test", "A new rocket test for lunar missions.", 1);
  seed("mit-ai", "m1", "New AI language model research", "Researchers publish a language model study.", 1);
  seed("mit-engineering", "e1", "Robotics chip breakthrough", "A semiconductor chip for robots.", 1);
  seed("esa-social", "s1", "ESA satellite launches", "A European satellite mission launches.", 1);
  seed("ai2-social", "a1", "Ai2 opens a new model", "An AI research institute releases a model.", 1);
  seed("usgs-earthquake", "u1", "M 4.8 earthquake offshore", "A magnitude 4.8 earthquake was recorded.", 0);
  seed("kaist-ee", "k1", "KAIST electronics research result", "A KAIST electrical engineering research result.", 0);
  seed("msit-press", "x1", "MSIT announces science policy", "The ministry announces science and technology policy.", 0);
  seed("mois-press", "o1", "MOIS announces domestic policy", "The ministry announces a policy update.", 0);

  const solarCalls = installFetch({}, validSolar);
  const response = await worker.fetch(
    req("/api/generate", { method: "POST", body: {} }),
    env,
    {}
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.report.items.length, 9, "all nine distinct sources should appear");
  assert.ok(data.report.items.every((item) => item.topic !== "국내"));
  assert.ok(data.report.items.some((item) => item.topic === "정책"));
  assert.ok(data.report.items.some((item) => item.topic === "지진"));
  for (const item of data.report.items) {
    if (["usgs-earthquake", "kaist-ee", "msit-press", "mois-press"].includes(item.sourceId)) {
      assert.equal(item.ai, false, `forbidden feed summarized: ${item.sourceId}`);
      assert.equal(item.summary, "");
    } else {
      assert.equal(item.ai, true, `allowed feed not summarized: ${item.sourceId}`);
      assert.ok(item.summary.length > 0);
    }
  }
  const solarBody = solarCalls.at(-1);
  assert.equal(solarBody.model, "solar-mini-4-5");
  assert.equal(solarBody.response_format.type, "json_object");
  assert.equal(solarBody.reasoning_effort, "none");
  const user = solarBody.messages.find((message) => message.role === "user");
  const sent = JSON.parse(user.content);
  for (const item of sent.items) {
    assert.deepEqual(Object.keys(item).sort(), ["description", "i", "title"]);
    assert.ok(!("url" in item));
    assert.ok(!("source" in item));
  }
});

test("zero valid Solar summaries are recorded as failed and originals remain", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주"]);
  seedPost(db, "nasa", {
    guid: "n1",
    url: "https://www.nasa.gov/n1",
    title: "NASA test",
    text: "A public NASA description.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  installFetch({}, emptySolar);
  const response = await worker.fetch(
    req("/api/generate", { method: "POST", body: {} }),
    env,
    {}
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.report.items[0].ai, false);
  assert.equal(data.report.items[0].summary, "");
  const usage = await db.prepare("SELECT status, response_items FROM solar_usage WHERE day = '2026-12-24'").first();
  assert.equal(usage.status, "failed");
  assert.equal(Number(usage.response_items), 0);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM item_edits").first().then((row) => row.n), 0);
});

test("daily cache reuse avoids a second Solar batch when force rebuilding", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주"]);
  seedPost(db, "nasa", {
    guid: "n1",
    url: "https://www.nasa.gov/n1",
    title: "NASA test",
    text: "A public NASA description.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  const solarCalls = installFetch({}, validSolar);
  const first = await worker.fetch(req("/api/generate", { method: "POST", body: {} }), env, {});
  assert.equal(first.status, 200);
  assert.equal(solarCalls.length, 1);
  seedPost(db, "nasa", {
    guid: "n2",
    url: "https://www.nasa.gov/n2",
    title: "NASA second",
    text: "Another public NASA description.",
    publishedAt: "2026-12-23T21:00:00Z",
  });
  const forced = await worker.fetch(
    req("/api/generate", { method: "POST", body: { force: true } }),
    env,
    {}
  );
  assert.equal(forced.status, 200);
  assert.equal(solarCalls.length, 1, "Solar should not call twice in one day");
  const forcedData = await forced.json();
  const newItem = forcedData.report.items.find((item) => item.title === "NASA second");
  assert.ok(newItem);
  assert.equal(newItem.ai, false);
});

test("error edition regenerates before collection with cached posts", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주"]);
  seedPost(db, "nasa", {
    guid: "n1",
    url: "https://www.nasa.gov/n1",
    title: "NASA good",
    text: "A good NASA description.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  installFetch({}, validSolar);
  const first = await worker.fetch(req("/api/generate", { method: "POST", body: {} }), env, {});
  assert.equal(first.status, 200);
  const before = await reportOf(db);
  assert.equal(before.status, "ok");

  db.prepare(`UPDATE reports SET status = 'error', generated_at = ? WHERE id = '2026-12-24'`)
    .bind("2026-12-23T23:00:00.000Z").run();
  setFeedStatus(db, "nasa", "error", "2026-12-23T22:00:00Z");
  installFetch({}, validSolar);
  seedPost(db, "nasa", {
    guid: "n2",
    url: "https://www.nasa.gov/n2",
    title: "NASA recovered",
    text: "A recovered NASA description.",
    publishedAt: "2026-12-23T21:00:00Z",
  });

  useTime("2026-12-24T00:05:00Z");
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  const after = await reportOf(db);
  assert.equal(after.status, "ok");
  assert.notEqual(after.signature, before.signature);
  assert.ok(after.items.some((item) => item.title === "NASA recovered"));
});

test("cron collects one feed per five-minute slot and retries with backoff", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-24T00:00:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주"]);
  seedPost(db, "nasa", {
    guid: "n1",
    url: "https://www.nasa.gov/n1",
    title: "NASA existing",
    text: "An existing NASA description.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  seedOkReport(db, "2026-12-24");
  let nasaCalls = 0;
  installFetch({ [NASA_URL]: { get xml() { nasaCalls += 1; return nasaCalls === 1 ? "" : rss("NASA", [{
    guid: "n2",
    title: "NASA retry",
    url: "https://www.nasa.gov/n2",
    text: "A retry NASA description.",
    date: "2026-12-23T21:00:00Z",
  }]); } } }, validSolar);
  // The first call must fail, not return an empty feed.
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    const href = typeof input === "string" ? input : input.url;
    if (href === NASA_URL) {
      calls += 1;
      if (calls === 1) return new Response("boom", { status: 500 });
      return new Response(rss("NASA", [{
        guid: "n2",
        title: "NASA retry",
        url: "https://www.nasa.gov/n2",
        text: "A retry NASA description.",
        date: "2026-12-23T21:00:00Z",
      }]), { status: 200, headers: { "content-type": "application/rss+xml" } });
    }
    if (href.includes("/v1/chat/completions")) {
      return new Response(JSON.stringify(validSolar(JSON.parse(init.body))), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  useTime("2026-12-24T00:00:00Z");
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  const failedJobs = (await db.prepare(
    "SELECT * FROM feed_jobs WHERE feed_id = 'nasa' AND status = 'failed' AND attempts = 1"
  ).all()).results;
  assert.ok(failedJobs.length > 0, "NASA first attempt should fail");
  assert.ok(new Date(failedJobs[0].next_attempt_at) > new Date("2026-12-24T00:00:00Z"));

  const disabled = CATALOG_SEED.filter(([id]) => id !== "nasa").map(([id]) => id);
  seedPrefs(db, ["우주"], disabled);
  await db.prepare("DELETE FROM feed_jobs WHERE feed_id != 'nasa'").run();
  useTime("2026-12-24T00:02:00Z");
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  const success = await db.prepare(
    "SELECT * FROM feed_jobs WHERE feed_id = 'nasa' AND status = 'success' ORDER BY attempts DESC LIMIT 1"
  ).first();
  assert.ok(success, "NASA should eventually succeed");
  const feed = await db.prepare("SELECT last_status FROM feeds WHERE id = 'nasa'").first();
  assert.equal(feed.last_status, "ok");
});

test("missed 08:00 generates before collection at 08:10 and after 08:30", async (t) => {
  const { env, db } = createEnv();
  seedPrefs(db, ["우주"]);
  seedPost(db, "nasa", {
    guid: "n1",
    url: "https://www.nasa.gov/n1",
    title: "NASA late",
    text: "A late-start NASA description.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  db.prepare(
    `INSERT INTO meta (key, value, updated_at) VALUES ('first_edition_at', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).bind(new Date().toISOString(), new Date().toISOString()).run();
  installFetch({}, validSolar);
  useTime("2026-12-23T23:10:00Z");
  t.after(resetTime);
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  assert.ok((await reportOf(db)).items.length > 0);
  const jobs8 = await db.prepare("SELECT COUNT(*) AS n FROM feed_jobs WHERE day = '2026-12-24' AND hour = 8").first();
  assert.equal(Number(jobs8.n), 0);
  db.prepare(`DELETE FROM reports WHERE id = '2026-12-24' AND kind = 'daily'`).run();
  useTime("2026-12-24T01:31:00Z");
  await worker.scheduled({ cron: "*/5 * * * *" }, env, {});
  assert.ok((await reportOf(db)).items.length > 0);
});

test("disabled feeds are excluded from collection and candidates", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주", "지진"], ["usgs-earthquake"]);
  seedPost(db, "usgs-earthquake", {
    guid: "u1",
    url: "https://earthquake.usgs.gov/u1",
    title: "M 4.8 earthquake",
    text: "A magnitude 4.8 earthquake was recorded.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "usgs-earthquake", "ok", "2026-12-23T22:00:00Z");
  seedPost(db, "nasa", {
    guid: "n1",
    url: "https://www.nasa.gov/n1",
    title: "NASA space test",
    text: "A NASA space description.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  installFetch({ [USGS_URL]: { xml: atom("USGS", [{
    title: "M 5.0 earthquake",
    url: "https://earthquake.usgs.gov/u2",
    guid: "u2",
    date: "2026-12-23T21:00:00Z",
    text: "A magnitude 5.0 earthquake was recorded.",
  }]) } }, validSolar);
  const refreshed = await worker.fetch(
    req("/api/refresh", { method: "POST", body: { feedId: "usgs-earthquake" } }),
    env,
    {}
  );
  assert.equal(refreshed.status, 400);
  const generated = await worker.fetch(req("/api/generate", { method: "POST", body: {} }), env, {});
  assert.equal(generated.status, 200);
  const data = await generated.json();
  assert.ok(!data.report.items.some((item) => item.sourceId === "usgs-earthquake"));
});

test("before 08:30 APIs and UI hide today, after 08:30 they show it", async (t) => {
  const { env, db } = createEnv();
  seedPrefs(db, ["우주"]);
  seedPost(db, "nasa", {
    guid: "v1",
    url: "https://www.nasa.gov/visible",
    title: "NASA visible test",
    text: "A NASA description for visibility testing.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "nasa", "ok", "2026-12-23T22:00:00Z");
  const solarCalls = installFetch({}, validSolar);

  useTime("2026-12-23T23:10:00Z");
  const blocked = await worker.fetch(req("/api/generate", { method: "POST", body: {} }), env, {});
  assert.equal(blocked.status, 409);
  assert.equal(solarCalls.length, 0);

  useTime("2026-12-23T23:15:00Z");
  const generated = await worker.fetch(req("/api/generate", { method: "POST", body: {} }), env, {});
  assert.equal(generated.status, 200);
  const generatedData = await generated.json();
  assert.equal(generatedData.report.hidden, true);
  assert.equal(generatedData.report.items.length, 0);
  assert.equal(solarCalls.length, 1);

  const statusBefore = await (await worker.fetch(req("/api/status"), env, {})).json();
  assert.equal(statusBefore.today.hidden, true);
  assert.equal(statusBefore.today.items.length, 0);

  const editionsBefore = await (await worker.fetch(req("/api/editions"), env, {})).json();
  assert.ok(!editionsBefore.editions.some((edition) => edition.id === "2026-12-24"));

  const pageBefore = await worker.fetch(req("/"), env, {});
  assert.equal(pageBefore.status, 200);
  assert.ok(!(await pageBefore.text()).includes("NASA visible test"));

  useTime("2026-12-23T23:31:00Z");
  const statusAfter = await (await worker.fetch(req("/api/status"), env, {})).json();
  assert.notEqual(statusAfter.today.hidden, true);
  assert.ok(statusAfter.today.items.some((item) => item.title === "NASA visible test"));

  const editionsAfter = await (await worker.fetch(req("/api/editions"), env, {})).json();
  assert.ok(editionsAfter.editions.some((edition) => edition.id === "2026-12-24"));

  const pageAfter = await worker.fetch(req("/"), env, {});
  assert.ok((await pageAfter.text()).includes("NASA visible test"));
  t.after(resetTime);
});

test("same URL prefers mit-ai and MOIS/KAIST use earthquake/space topics", async (t) => {
  const { env, db } = createEnv();
  useTime("2026-12-23T23:31:00Z");
  t.after(resetTime);
  seedPrefs(db, ["우주", "최신 기술", "AI", "지진", "정책"]);
  const shared = "https://news.mit.edu/shared";
  seedPost(db, "mit-ai", {
    guid: "m-shared",
    url: shared,
    title: "New AI model research",
    text: "Researchers publish a language model study.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  seedPost(db, "mit-engineering", {
    guid: "e-shared",
    url: shared,
    title: "Robotics chip breakthrough",
    text: "A semiconductor chip for robots.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "mit-ai", "ok", "2026-12-23T22:00:00Z");
  setFeedStatus(db, "mit-engineering", "ok", "2026-12-23T22:00:00Z");
  seedPost(db, "mois-press", {
    guid: "o-eq",
    url: "https://www.mois.go.kr/eq",
    title: "M 4.8 earthquake shakes the region",
    text: "A magnitude 4.8 earthquake was recorded; residents felt shaking.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "mois-press", "ok", "2026-12-23T22:00:00Z");
  seedPost(db, "kaist-ee", {
    guid: "k-space",
    url: "https://ee.kaist.ac.kr/space",
    title: "KAIST space satellite research",
    text: "A KAIST team studies a small satellite for space missions.",
    publishedAt: "2026-12-23T20:00:00Z",
  });
  setFeedStatus(db, "kaist-ee", "ok", "2026-12-23T22:00:00Z");
  installFetch({}, validSolar);
  const response = await worker.fetch(req("/api/generate", { method: "POST", body: {} }), env, {});
  assert.equal(response.status, 200);
  const data = await response.json();
  const sharedItem = data.report.items.find((item) => item.url === shared);
  assert.ok(sharedItem);
  assert.equal(sharedItem.sourceId, "mit-ai");
  assert.ok(!data.report.items.some((item) => item.sourceId === "mit-engineering" && item.url === shared));
  const earthquake = data.report.items.find((item) => item.sourceId === "mois-press");
  assert.ok(earthquake);
  assert.equal(earthquake.topic, "지진");
  const space = data.report.items.find((item) => item.sourceId === "kaist-ee");
  assert.ok(space);
  assert.equal(space.topic, "우주");
});

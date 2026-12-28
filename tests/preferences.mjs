import test from "node:test";
import assert from "node:assert/strict";

import { loadPrefs, preferencesRoute, matchesInterest, matchedInterestTopic, parseKeywordInput, canonicalKeyword } from "../src/preferences.js";

const CATALOG = [
  { id: "nasa", name: "NASA", topic: "우주 · 임무와 연구", url: "https://www.nasa.gov/feed/", tags: ["우주"], domestic: false, aiAllowed: true },
  { id: "mit-ai", name: "MIT AI", topic: "AI · 인공지능 연구", url: "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml", tags: ["AI"], domestic: false, aiAllowed: true },
  { id: "mit-engineering", name: "MIT Engineering", topic: "최신 기술 · 공학", url: "https://news.mit.edu/rss/school/engineering", tags: ["최신 기술"], domestic: false, aiAllowed: true },
  { id: "esa-social", name: "ESA · Bluesky", topic: "우주 · 유럽우주국 공식 계정 게시물", url: "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss", tags: ["우주"], domestic: false, aiAllowed: true },
  { id: "ai2-social", name: "Ai2 · Bluesky", topic: "AI · 앨런 인공지능 연구소 공식 계정 게시물", url: "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss", tags: ["AI"], domestic: false, aiAllowed: true },
  { id: "usgs-earthquake", name: "USGS 지진 정보", topic: "지진", url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom", tags: ["지진"], domestic: false, aiAllowed: false },
  { id: "kaist-ee", name: "KAIST 전기및전자공학부 연구성과", topic: "최신 기술 · 연구성과", url: "https://ee.kaist.ac.kr/research-achieve/feed/", tags: ["최신 기술", "국내"], domestic: true, aiAllowed: false },
  { id: "msit-press", name: "과학기술정보통신부 보도자료", topic: "최신 기술 · 정책", url: "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94", tags: ["최신 기술", "국내"], domestic: true, aiAllowed: false },
  { id: "mois-press", name: "행정안전부 보도자료", topic: "국내 · 정책", url: "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012", tags: ["국내"], domestic: true, aiAllowed: false },
];

const DEFAULT_KEYWORDS = ["우주", "최신 기술", "AI", "지진"];
const PREFS_ERROR = "설정을 읽을 수 없어요. 잠시 후 다시 시도해 주세요.";
const ALL_ENABLED = CATALOG.map((source) => source.id).join(",");

function enabledBody(except = [], keywords = "우주, AI") {
  const enabled = CATALOG.filter((source) => !except.includes(source.id)).map((source) => source.id).join(",");
  return new URLSearchParams({ keywords, enabled }).toString();
}

function createDb(initialValue) {
  const store = new Map();
  if (initialValue !== undefined) store.set("preferences", initialValue);
  return {
    store,
    prepare(sql) {
      const isSelect = sql.includes("SELECT value FROM meta");
      const isInsert = sql.includes("INSERT INTO meta");
      return {
        bind(...params) {
          return {
            async first() {
              if (!isSelect) throw new Error("unexpected SELECT");
              const value = store.get(params[0]);
              return value === undefined ? null : { value };
            },
            async run() {
              if (!isInsert) throw new Error("unexpected INSERT");
              store.set(params[0], params[1]);
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}

function envFor(db, origin = "https://brief.aajoayo.com") {
  return { DB: db, APP_ORIGIN: origin };
}

function postRequest(body, { origin = "https://brief.aajoayo.com", fetchSite = "same-origin" } = {}) {
  const headers = { "content-type": "application/x-www-form-urlencoded" };
  if (origin) headers.origin = origin;
  if (fetchSite) headers["sec-fetch-site"] = fetchSite;
  return new Request("https://brief.aajoayo.com/settings", { method: "POST", headers, body });
}

test("loadPrefs returns defaults when meta has no preferences row", async () => {
  const prefs = await loadPrefs(createDb());
  assert.deepEqual(prefs, { keywords: DEFAULT_KEYWORDS, disabled: [] });
});

test("loadPrefs returns stored keywords and disabled sources", async () => {
  const db = createDb(JSON.stringify({
    keywords: ["우주", "AI"],
    disabled: ["kaist-ee", "mois-press"],
    updatedAt: "2026-12-24T00:00:00.000Z",
    effectiveFrom: "2026-12-25",
  }));
  assert.deepEqual(await loadPrefs(db), {
    keywords: ["우주", "AI"],
    disabled: ["kaist-ee", "mois-press"],
  });
});

test("loadPrefs rejects invalid stored JSON with a fixed error", async () => {
  await assert.rejects(
    () => loadPrefs(createDb("{not json")),
    (error) => error instanceof Error && error.message === PREFS_ERROR
  );
});

test("loadPrefs rejects a database read failure", async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async first() {
              throw new Error("D1 unavailable");
            },
          };
        },
      };
    },
  };

  await assert.rejects(
    () => loadPrefs(db),
    (error) => error instanceof Error && error.message === PREFS_ERROR
  );
});

test("matchesInterest accepts a foreign space article", () => {
  assert.equal(matchesInterest({ keywords: ["우주"], disabled: [] }, CATALOG[0], "NASA Artemis moon landing update", "The mission will land near the south pole."), true);
});

test("matchesInterest suppresses an unrelated domestic article", () => {
  const feed = CATALOG.find((source) => source.id === "mois-press");
  assert.equal(matchesInterest(
    { keywords: ["우주"], disabled: [] },
    feed,
    "지자체, 겨울철 도로 제설 대책",
    "봄철 개화 시기와 농작물 관리에 관한 안내입니다."
  ), false);
});

test("matchesInterest accepts a domestic article with the interest in the body", () => {
  const feed = CATALOG.find((source) => source.id === "msit-press");
  assert.equal(matchesInterest(
    { keywords: ["우주"], disabled: [] },
    feed,
    "주간 정책 소식",
    "우주항공청 설립 추진 현황과 위성 개발 계획을 정리했습니다."
  ), true);
});

test("matchesInterest accepts an English synonym for AI", () => {
  assert.equal(matchesInterest(
    { keywords: ["AI"], disabled: [] },
    CATALOG[1],
    "New model releases",
    "Researchers announced a new artificial intelligence model for protein folding."
  ), true);
});

test("matchesInterest does not match AI inside other English words", () => {
  const feed = { id: "generic-news", name: "General News", topic: "일반", url: "https://example.com/feed", tags: [], domestic: false, aiAllowed: true };
  assert.equal(matchesInterest(
    { keywords: ["AI"], disabled: [] },
    feed,
    "Delivery notice",
    "email delivery and available seats for the train."
  ), false);
});

test("matchesInterest adopts a USGS M4.6 post without the word earthquake", () => {
  const feed = CATALOG.find((source) => source.id === "usgs-earthquake");
  assert.equal(matchesInterest(
    { keywords: ["지진"], disabled: [] },
    feed,
    "M 4.6 - 12 km east of Japan",
    "A moderate event was recorded."
  ), true);
});

test("matchesInterest excludes a USGS post below M4.5", () => {
  const feed = CATALOG.find((source) => source.id === "usgs-earthquake");
  assert.equal(matchesInterest(
    { keywords: ["지진"], disabled: [] },
    feed,
    "M 4.4 - 12 km east of Japan",
    "A small event was recorded."
  ), false);
});

test("matchesInterest accepts an English earthquake keyword for USGS", () => {
  const feed = CATALOG.find((source) => source.id === "usgs-earthquake");
  assert.equal(matchesInterest(
    { keywords: ["earthquake"], disabled: [] },
    feed,
    "M 4.6 - 12 km east of Japan",
    "A moderate event was recorded."
  ), true);
});

test("USGS-only adoption does not apply to other feeds", () => {
  const feed = { id: "generic-news", name: "General News", topic: "일반", url: "https://example.com/feed", tags: [], domestic: false, aiAllowed: true };
  assert.equal(matchesInterest(
    { keywords: ["지진"], disabled: [] },
    feed,
    "M 4.6 - 12 km east of Japan",
    "A event was recorded."
  ), false);
});

test("matchesInterest uses a title-only exact keyword for a domestic press release", () => {
  const feed = CATALOG.find((source) => source.id === "mois-press");
  assert.equal(matchesInterest(
    { keywords: ["지진"], disabled: [] },
    feed,
    "서천군 지진 발생에 따른 전문가 회의 개최",
    "회의 일정과 참석자에 대한 안내입니다."
  ), true);
});

test("matchesInterest still suppresses a domestic article with only a related term in the title", () => {
  const feed = CATALOG.find((source) => source.id === "mois-press");
  assert.equal(matchesInterest(
    { keywords: ["지진"], disabled: [] },
    feed,
    "지질 전문가 회의 개최",
    "회의 일정과 참석자에 대한 안내입니다."
  ), false);
});

test("domestic feed requires a substantive topic, not org/scale/time/substring", () => {
  const feed = CATALOG.find((source) => source.id === "mois-press");
  const prefs = { keywords: DEFAULT_KEYWORDS, disabled: [] };

  const excluded = [
    ["행정안전부가 사회연대경제 혁신모델 우수 지방정부 9곳에 총 11억 원 규모를 지원합니다", "지원 대상 지자체 안내입니다."],
    ["사회연대경제 혁신모델 지원 안내", "행정안전부가 지방정부 9곳에 총 11억 원 규모를 지원합니다."],
    ["이번 달 규모 확대", "이번 달 예산 규모가 늘어납니다."],
    ["과학기술정보통신부 인사 안내", "과학기술정보통신부 인사발령 계획입니다."],
    ["지질 전문가 회의 개최", "회의 일정과 참석자에 대한 안내입니다."],
  ];
  for (const [title, body] of excluded) {
    assert.equal(matchesInterest(prefs, feed, title, body), false, title);
  }

  const included = [
    ["서천군 지진 발생에 따른 전문가 회의 개최", "회의 일정과 참석자에 대한 안내입니다."],
    ["주간 정책 소식", "서천군 지진 발생에 따른 전문가 회의를 개최합니다."],
    ["과기정통부 AI 연구", "연구 계획입니다."],
    ["우주 인터넷 최적 배치", "위성망 계획입니다."],
    ["NASA 달 탐사", "임무 계획입니다."],
  ];
  for (const [title, body] of included) {
    assert.equal(matchesInterest(prefs, feed, title, body), true, title);
  }
});

test("matchesInterest considers tags on official Bluesky posts", () => {
  const feed = CATALOG.find((source) => source.id === "esa-social");
  assert.equal(matchesInterest(
    { keywords: ["우주"], disabled: [] },
    feed,
    "New post",
    ""
  ), true);
});

test("matchesInterest considers tags on NASA, MIT AI, ESA and Ai2 official posts", () => {
  const cases = [
    ["nasa", "우주"],
    ["mit-ai", "AI"],
    ["esa-social", "우주"],
    ["ai2-social", "AI"],
  ];
  for (const [id, keyword] of cases) {
    const feed = CATALOG.find((source) => source.id === id);
    assert.equal(matchesInterest(
      { keywords: [keyword], disabled: [] },
      feed,
      "New post",
      ""
    ), true, id);
  }
});

test("matchesInterest skips a disabled source", () => {
  const feed = CATALOG.find((source) => source.id === "kaist-ee");
  assert.equal(matchesInterest(
    { keywords: ["우주"], disabled: ["kaist-ee"] },
    feed,
    "우주 연구 성과",
    "국내 연구진이 위성 부품을 개발했습니다."
  ), false);
});

test("GET /settings renders interest settings with all nine sources enabled by default", async () => {
  const response = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(createDb()),
    CATALOG
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html; charset=utf-8/);
  assert.equal(response.headers.get("cache-control"), "no-store");

  const html = await response.text();
  assert.match(html, /<html lang="ko">/);
  assert.match(html, /관심사 설정/);
  assert.match(html, /href="\/sources"[^>]*>[^<]*공식 출처 찾기 · RSS 등록/);
  assert.match(html, /추가한 출처는 그 출처에 설정된 키워드가 적용돼요/);
  assert.match(html, /키워드를 비우면 전체 글에서 골라요/);
  assert.match(html, /제목과 설명을 Solar로 보내 요약해요/);
  assert.match(html, /브리핑으로 돌아가기/);
  assert.equal((html.match(/name="enabled"/g) || []).length, CATALOG.length);
  assert.equal((html.match(/name="disabled"/g) || []).length, 0);
  for (const source of CATALOG) {
    assert.ok(html.includes(`<input type="checkbox" name="enabled" value="${source.id}" checked>`), source.id);
  }
  for (const source of CATALOG) assert.ok(html.includes(source.name), source.name);
  assert.ok(html.includes("AI 요약 사용 가능"));
  assert.ok(html.includes("AI 요약 미지원"));
  assert.match(html, /href="\/"[^>]*>[^<]*브리핑으로 돌아가기/);
});

test("GET /settings applies a CSP nonce that matches the style tag", async () => {
  const response = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(createDb()),
    CATALOG
  );
  const html = await response.text();
  const nonce = /<style nonce="([^"]+)">/.exec(html)?.[1];
  assert.ok(nonce, "style nonce");
  const csp = response.headers.get("content-security-policy") || "";
  assert.ok(csp.includes(`style-src 'nonce-${nonce}'`));
});

test("GET /settings returns 503 and leaves corrupt preferences untouched", async () => {
  const db = createDb("{not json");
  const response = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const html = await response.text();
  assert.ok(html.includes("설정을 불러오지 못했어요"));
  assert.ok(html.includes("초기화하거나 덮어쓰지 마세요"));
  assert.equal(db.store.get("preferences"), "{not json");
});

test("GET /settings returns 503 when the preferences read fails", async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async first() {
              throw new Error("D1 unavailable");
            },
          };
        },
      };
    },
  };
  const response = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 503);
  assert.ok((await response.text()).includes("설정을 불러오지 못했어요"));
});

test("GET /settings escapes stored keywords in the form", async () => {
  const db = createDb(JSON.stringify({
    keywords: ["<script>alert(1)</script>"],
    disabled: [],
  }));
  const response = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(db),
    CATALOG
  );
  const html = await response.text();
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("POST stores the complement of enabled as disabled and redirects with 303", async () => {
  const db = createDb();
  const response = await preferencesRoute(
    postRequest(enabledBody(["kaist-ee"])),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/settings?saved=1");
  assert.equal(response.headers.get("cache-control"), "no-store");

  const stored = JSON.parse(db.store.get("preferences"));
  assert.deepEqual(stored.keywords, ["우주", "AI"]);
  assert.deepEqual(stored.disabled, ["kaist-ee"]);
  assert.equal("enabled" in stored, false);
});

test("POST result is confirmed on the following GET with saved checkboxes", async () => {
  const db = createDb();
  const posted = await preferencesRoute(
    postRequest(enabledBody(["kaist-ee"])),
    envFor(db),
    CATALOG
  );
  assert.equal(posted.status, 303);

  const confirmation = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings?saved=1"),
    envFor(db),
    CATALOG
  );
  const html = await confirmation.text();
  assert.equal(confirmation.status, 200);
  assert.ok(html.includes("설정을 저장했어요"));
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="nasa" checked>'));
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="kaist-ee">'));
});

test("POST rejects zero selected sources without saving", async () => {
  const db = createDb();
  const response = await preferencesRoute(
    postRequest(new URLSearchParams({ keywords: "우주", enabled: "" }).toString()),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 400);
  assert.ok((await response.text()).includes("출처를 하나 이상 선택해 주세요"));
  assert.equal(db.store.has("preferences"), false);
});

test("unchecking a source excludes it and re-checking restores it", async () => {
  const db = createDb();

  const excluded = await preferencesRoute(
    postRequest(enabledBody(["mois-press"])),
    envFor(db),
    CATALOG
  );
  assert.equal(excluded.status, 303);

  let html = await (await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(db),
    CATALOG
  )).text();
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="mois-press">'));
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="nasa" checked>'));

  const restored = await preferencesRoute(
    postRequest(enabledBody([])),
    envFor(db),
    CATALOG
  );
  assert.equal(restored.status, 303);

  html = await (await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(db),
    CATALOG
  )).text();
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="mois-press" checked>'));
  assert.deepEqual(JSON.parse(db.store.get("preferences")).disabled, []);
});

test("legacy disabled data renders as unchecked and saves the complement", async () => {
  const db = createDb(JSON.stringify({ keywords: ["우주"], disabled: ["mois-press"] }));

  const html = await (await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(db),
    CATALOG
  )).text();
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="mois-press">'));
  assert.ok(html.includes('<input type="checkbox" name="enabled" value="nasa" checked>'));

  const response = await preferencesRoute(
    postRequest(enabledBody(["mois-press"])),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 303);
  assert.deepEqual(JSON.parse(db.store.get("preferences")).disabled, ["mois-press"]);
});

test("POST rejects a request without Origin", async () => {
  const db = createDb();
  const response = await preferencesRoute(
    postRequest("keywords=%EC%9A%B0%EC%82%AC", { origin: null }),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 403);
  assert.equal(db.store.has("preferences"), false);
});

test("POST rejects a different Origin and a cross-site fetch metadata", async () => {
  const db = createDb();
  const wrongOrigin = await preferencesRoute(
    postRequest("keywords=%EC%9A%B0%EC%82%AC", { origin: "https://evil.example" }),
    envFor(db),
    CATALOG
  );
  assert.equal(wrongOrigin.status, 403);

  const crossSite = await preferencesRoute(
    postRequest("keywords=%EC%9A%B0%EC%82%AC", { origin: "https://brief.aajoayo.com", fetchSite: "cross-site" }),
    envFor(db),
    CATALOG
  );
  assert.equal(crossSite.status, 403);
  assert.equal(db.store.has("preferences"), false);
});

test("POST rejects empty interests", async () => {
  const db = createDb();
  const response = await preferencesRoute(
    postRequest(new URLSearchParams({ keywords: "", enabled: ALL_ENABLED }).toString()),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 400);
  assert.ok((await response.text()).includes("관심사를 하나 이상"));
});

test("POST rejects an unknown source id", async () => {
  const db = createDb();
  const response = await preferencesRoute(
    postRequest(new URLSearchParams({ keywords: "우주", enabled: "unknown-source" }).toString()),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 400);
  assert.ok((await response.text()).includes("알 수 없는 출처"));
});

test("POST rejects too many keywords and an overlong keyword", async () => {
  const db = createDb();
  const many = Array.from({ length: 13 }, (_, index) => `관심${index + 1}`).join(",");
  const tooMany = await preferencesRoute(
    postRequest(new URLSearchParams({ keywords: many, enabled: ALL_ENABLED }).toString()),
    envFor(db),
    CATALOG
  );
  assert.equal(tooMany.status, 400);
  assert.ok((await tooMany.text()).includes("최대 12개"));

  const overlong = await preferencesRoute(
    postRequest(new URLSearchParams({ keywords: "a".repeat(41), enabled: ALL_ENABLED }).toString()),
    envFor(db),
    CATALOG
  );
  assert.equal(overlong.status, 400);
  assert.ok((await overlong.text()).includes("40자"));
});

test("과제 검색은 입력한 영어·한글을 유지하고 공백과 대소문자 차이만 정리한다", () => {
  const raw = "  Semiconductor, SEMICONDUCTOR, 반도체，space、earthquake\ntechnology, artificial   intelligence, AI 최신 소식, C++, Node.js";
  const original = parseKeywordInput(raw, { preserve: true });
  assert.deepEqual(original, {
    ok: true,
    keywords: ["Semiconductor", "반도체", "space", "earthquake", "technology", "artificial intelligence", "AI 최신 소식", "C++", "Node.js"],
  });
  assert.deepEqual(parseKeywordInput(raw).keywords, ["반도체", "우주", "지진", "최신 기술", "AI", "C++", "Node.js"]);
  assert.equal(canonicalKeyword("Semiconductor"), "반도체");
  assert.equal(matchedInterestTopic({ keywords: ["space"] }, CATALOG[0], "위성 발사", ""), "우주");
});

test("최대 12개 주제를 40자씩 쉼표와 공백으로 표시하고 다시 저장할 수 있다", async () => {
  const words = Array.from({ length: 12 }, (_, i) => "가".repeat(38) + String(i).padStart(2, "0"));
  const raw = words.join(", ");
  assert.equal(raw.length, 502);
  for (const preserve of [true, false]) {
    assert.deepEqual(parseKeywordInput(raw, { preserve }), { ok: true, keywords: words });
    assert.equal(parseKeywordInput(raw + "나", { preserve }).ok, false);
    assert.equal(parseKeywordInput(raw + ", 추가", { preserve }).ok, false);
  }
  const db = createDb();
  const response = await preferencesRoute(postRequest(enabledBody([], raw)), envFor(db), CATALOG);
  assert.equal(response.status, 303);
  assert.deepEqual((await loadPrefs(db)).keywords, words);
  const page = await preferencesRoute(new Request("https://brief.aajoayo.com/settings"), envFor(db), CATALOG);
  assert.match(await page.text(), /id="keywords"[^>]*maxlength="502"/);
});

test("POST rejects an oversized body", async () => {
  const db = createDb();
  const response = await preferencesRoute(
    postRequest(`keywords=${encodeURIComponent("우주")}&enabled=${encodeURIComponent(ALL_ENABLED)}&padding=${"x".repeat(70 * 1024)}`),
    envFor(db),
    CATALOG
  );
  assert.equal(response.status, 413);
  assert.equal(db.store.has("preferences"), false);
});

test("GET on another path returns 404 and GET still works without Origin", async () => {
  const notSettings = await preferencesRoute(
    new Request("https://brief.aajoayo.com/other"),
    envFor(createDb()),
    CATALOG
  );
  assert.equal(notSettings.status, 404);

  const settings = await preferencesRoute(
    new Request("https://brief.aajoayo.com/settings"),
    envFor(createDb()),
    CATALOG
  );
  assert.equal(settings.status, 200);
});

test("관심사 저장은 전각 쉼표와 한영 동의어, 최신 소식 표현을 정규화한다", async () => {
  const db = createDb();
  const input = "ai，AI 최신 소식，인공 지능、latest AI news,최신기술, 최신 기술,earthquakes,지진,space,우주";
  const response = await preferencesRoute(postRequest(enabledBody([], input)), envFor(db), CATALOG);
  assert.equal(response.status, 303);
  assert.deepEqual(await loadPrefs(db), { keywords: ["AI", "최신 기술", "지진", "우주"], disabled: [] });
});

test("관심사 저장 전 값도 같은 뜻으로 찾고 사용자 고유 관심어는 유지한다", async () => {
  const db = createDb(JSON.stringify({ keywords: ["지진，AI 최신 소식", "AI 반도체", "C++"], disabled: [] }));
  const prefs = await loadPrefs(db);
  assert.deepEqual(prefs.keywords, ["지진", "AI", "AI 반도체", "C++"]);
  assert.equal(matchedInterestTopic(prefs, CATALOG[7], "인공 지능 기술을 공개하다", ""), "AI");
  assert.equal(matchedInterestTopic(prefs, CATALOG[7], "신규 공개", "C++ 공개 강좌"), "C++");
});

test("전용 피드의 주제보다 제목과 본문을 우선하며 기관명만으로 다른 주제에 들어가지 않는다", () => {
  const engineering = CATALOG.find(f => f.id === "mit-engineering");
  const prefs = { keywords: DEFAULT_KEYWORDS, disabled: [] };
  assert.equal(matchedInterestTopic(prefs, engineering, "MIT scholarship", "MIT welcomes students."), "");
  assert.equal(matchedInterestTopic(prefs, CATALOG[0], "NASA 인공지능 기술", "research"), "AI");
  assert.equal(matchedInterestTopic(prefs, CATALOG[6], "다음 달 발표", "차세대 반도체 기술"), "최신 기술");
  assert.equal(matchedInterestTopic(prefs, CATALOG[7], "국산 AI 반도체", "과학기술정보통신부"), "AI");
  assert.equal(matchedInterestTopic(prefs, CATALOG[7], "이번 달 대규모 예산", "과학기술정보통신부"), "");
  assert.equal(matchedInterestTopic({ keywords: ["AI"] }, CATALOG[7], "MIT annual festival", "KAIST 행사"), "");
  assert.equal(matchedInterestTopic({ keywords: ["MIT"] }, engineering, "MIT scholarship", ""), "MIT");
});

test("관련어는 요청한 키워드로 분류하며 다른 관심사와 섞이지 않는다", () => {
  const feed = CATALOG[7];
  assert.equal(matchedInterestTopic({ keywords: ["바이오신약"] }, feed, "신약 연구 지원", ""), "바이오 신약");
  assert.equal(matchedInterestTopic({ keywords: ["바이오신약"] }, feed, "일반 바이오 산업 전시", ""), "");
  assert.equal(matchedInterestTopic({ keywords: ["반도체"] }, feed, "Semiconductor engineering", ""), "반도체");
  assert.equal(matchedInterestTopic({ keywords: ["AI"] }, feed, "availability and train times", ""), "");
  assert.equal(matchedInterestTopic({ keywords: ["AI"], disabled: [feed.id] }, feed, "AI 연수", ""), "");
});

import test from "node:test";
import assert from "node:assert/strict";

import { matchesTopic, officialCandidates, officialHomeCandidates } from "../src/discovery.js";

function assertValidCandidates(candidates) {
  assert.ok(candidates.length <= 6);
  const urls = new Set();
  let sawForeign = false;
  for (const candidate of candidates) {
    assert.match(candidate.url, /^https:\/\//);
    assert.match(candidate.proof, /^https:\/\//);
    assert.equal(typeof candidate.name, "string");
    assert.equal(typeof candidate.domestic, "boolean");
    assert.ok(Array.isArray(candidate.terms) && candidate.terms.length > 0);
    assert.equal(new Set(candidate.terms).size, candidate.terms.length);
    assert.equal(urls.has(candidate.url), false, `중복 URL: ${candidate.url}`);
    urls.add(candidate.url);
    if (candidate.domestic) {
      assert.equal(sawForeign, false, "해외 후보 뒤에 국내 후보가 오면 안 돼요");
    } else {
      sawForeign = true;
    }
  }
}

function allTerms(candidates) {
  return candidates.flatMap((candidate) => candidate.terms);
}

test("우주 후보는 국내 우선이고 NASA 전용 피드와 서울 검색 URL을 포함한다", () => {
  const candidates = officialCandidates("우주");
  assertValidCandidates(candidates);
  const urls = candidates.map((candidate) => candidate.url);
  assert.ok(urls.includes("https://www.nasa.gov/technology/feed/"));
  assert.ok(urls.includes("https://www.nasa.gov/missions/artemis/feed/"));
  assert.ok(urls.includes("https://news.seoul.go.kr/economy/?feed=rss2&s=%EC%9A%B0%EC%A3%BC"));
  assert.equal(candidates[0].domestic, true);
});

test("AI 후보는 AI 단어 경계를 지키고 미끼 단어를 걸러낸다", () => {
  const candidates = officialCandidates("AI");
  assertValidCandidates(candidates);
  const urls = candidates.map((candidate) => candidate.url);
  assert.ok(urls.includes("https://news.samsung.com/kr/feed"));
  assert.ok(urls.includes("https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml"));
  assert.ok(urls.includes("https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss"));

  const terms = candidates[0].terms;
  assert.equal(matchesTopic("AI", terms, { title: "AI 반도체 연구", text: "" }), true);
  assert.equal(matchesTopic("AI", terms, { title: "RAI 모델", text: "" }), false);
  assert.equal(matchesTopic("AI", terms, { title: "AI2 제품", text: "" }), false);
  assert.equal(matchesTopic("AI", terms, { title: "관련 없음", text: "그냥 일반 소식" }), false);
});

test("지진은 USGS를 포함하고 산불은 산불 피드 중심으로 돌아간다", () => {
  const earthquake = officialCandidates("지진");
  assertValidCandidates(earthquake);
  assert.ok(earthquake.some((candidate) => candidate.url.includes("earthquake.usgs.gov")));
  assert.ok(earthquake.some((candidate) => candidate.url.includes("mois.go.kr")));

  const wildfire = officialCandidates("산불");
  assertValidCandidates(wildfire);
  assert.ok(wildfire.some((candidate) => candidate.url.includes("news.seoul.go.kr/safe/")));
  assert.ok(wildfire.some((candidate) => candidate.url.includes("mois.go.kr")));
  assert.equal(wildfire.some((candidate) => candidate.url.includes("earthquake.usgs.gov")), false);
});

test("바이오 신약은 식약처·EMA·서울 경제 검색 조합을 만든다", () => {
  const candidates = officialCandidates("바이오 신약");
  assertValidCandidates(candidates);
  const urls = candidates.map((candidate) => candidate.url);
  assert.ok(urls.includes("https://www.mfds.go.kr/www/rss/brd.do?brdId=ntc0021"));
  assert.ok(urls.includes("https://www.ema.europa.eu/en/new-human-medicine-new.xml"));
  assert.ok(urls.includes("https://news.seoul.go.kr/economy/?feed=rss2&s=%EB%B0%94%EC%9D%B4%EC%98%A4"));
  const mfds = candidates.find((candidate) => candidate.url.includes("mfds.go.kr"));
  assert.equal(mfds.proof, "https://www.mfds.go.kr/www/rss/list.do");
  assert.ok(mfds.terms.includes("바이오신약"));
  assert.ok(mfds.terms.includes("바이오 신약"));
  assert.ok(mfds.terms.includes("바이오의약품"));

  const biologic = officialCandidates("바이오의약품");
  assertValidCandidates(biologic);
  assert.ok(biologic.some((candidate) => candidate.url.includes("mfds.go.kr")));
  assert.ok(biologic.some((candidate) => candidate.url.includes("ema.europa.eu")));
  assert.ok(biologic.some((candidate) => candidate.url.includes("/economy/?feed=rss2&s=")));
  assert.ok(allTerms(biologic).includes("바이오의약품"));
});

test("구체 키워드는 광역 카테고리 용어를 포함하지 않는다", () => {
  const electricTerms = allTerms(officialCandidates("전기차"));
  for (const forbidden of ["지하철", "기후동행카드", "버스", "도로", "교통카드", "모빌리티"]) {
    assert.equal(electricTerms.includes(forbidden), false, `전기차: ${forbidden}`);
  }

  const autonomousTerms = allTerms(officialCandidates("자율주행"));
  for (const forbidden of ["전기차", "버스", "교통", "모빌리티"]) {
    assert.equal(autonomousTerms.includes(forbidden), false, `자율주행: ${forbidden}`);
  }

  const cardTerms = allTerms(officialCandidates("기후동행카드"));
  for (const forbidden of ["지하철", "버스", "교통"]) {
    assert.equal(cardTerms.includes(forbidden), false, `기후동행카드: ${forbidden}`);
  }

  const quakeTerms = allTerms(officialCandidates("지진"));
  for (const forbidden of ["재난", "화재", "홍수", "태풍"]) {
    assert.equal(quakeTerms.includes(forbidden), false, `지진: ${forbidden}`);
  }

  const wildfireTerms = allTerms(officialCandidates("산불"));
  for (const forbidden of ["지진", "재난", "화재"]) {
    assert.equal(wildfireTerms.includes(forbidden), false, `산불: ${forbidden}`);
  }

  const semiconductorTerms = allTerms(officialCandidates("반도체"));
  for (const forbidden of ["기술", "로봇", "양자"]) {
    assert.equal(semiconductorTerms.includes(forbidden), false, `반도체: ${forbidden}`);
  }

  const rateTerms = allTerms(officialCandidates("금리"));
  for (const forbidden of ["국채", "채권", "인플레이션"]) {
    assert.equal(rateTerms.includes(forbidden), false, `금리: ${forbidden}`);
  }

  const dustTerms = allTerms(officialCandidates("미세먼지"));
  for (const forbidden of ["환경", "대기", "수질", "폐기물"]) {
    assert.equal(dustTerms.includes(forbidden), false, `미세먼지: ${forbidden}`);
  }
});

test("전기차와 기후동행카드는 서울 교통 검색으로 묶인다", () => {
  const electric = officialCandidates("전기차");
  assertValidCandidates(electric);
  assert.ok(electric.some((candidate) => candidate.url.includes("/traffic/?feed=rss2&s=")));

  const card = officialCandidates("기후동행카드");
  assertValidCandidates(card);
  assert.ok(card.some((candidate) => candidate.url.includes("/traffic/?feed=rss2&s=")));
  assert.equal(card.some((candidate) => candidate.url.includes("/env/")), false);
});

test("알 수 없는 세부 주제는 검색어 우선과 분야별 대안을 함께 둔다", () => {
  const quantum = officialCandidates("양자컴퓨터");
  assertValidCandidates(quantum);
  assert.equal(quantum[0].terms[0], "양자컴퓨터");
  assert.ok(quantum.length >= 2);
  assert.ok(quantum.some((candidate) => candidate.url.includes("/economy/?feed=rss2&s=")));
  assert.ok(quantum.some((candidate) => /samsung\.com|mit\.edu|kaist\.ac\.kr|msit\.go\.kr/.test(candidate.url)));

  const hydrogen = officialCandidates("수소차");
  assertValidCandidates(hydrogen);
  assert.equal(hydrogen[0].terms[0], "수소차");
  assert.ok(hydrogen.some((candidate) => candidate.url.includes("/traffic/")));
  assert.ok(hydrogen.some((candidate) => candidate.url.includes("/env/")));
});

test("기관명 검색은 @official-home 단독 terms를 쓰고 @ 입력은 거부한다", () => {
  const nasa = officialCandidates("NASA");
  assert.equal(nasa.length, 1);
  assert.deepEqual(nasa[0].terms, ["@official-home"]);
  assert.equal(nasa[0].url, "https://www.nasa.gov/feed/");
  assert.equal(officialHomeCandidates("NASA")[0].terms[0], "@official-home");

  assert.deepEqual(officialCandidates("@official-home"), []);
  assert.deepEqual(officialHomeCandidates("@official-home"), []);
  assert.deepEqual(officialCandidates("문의 @official-home"), []);

  assert.equal(matchesTopic("x", ["@official-home"], { title: "아무 제목", text: "" }), true);
  assert.equal(matchesTopic("x", ["@official-home"], { title: "", text: "본문" }), true);
  assert.equal(matchesTopic("x", ["@official-home"], { title: "", text: "" }), false);
  assert.equal(matchesTopic("x", ["@official-home", "우주"], { title: "우주" }), true);
  assert.equal(matchesTopic("x", ["@official-home", "우주"], { title: "다른 기사" }), false);
});

test("민감정보·URL·이메일·토큰 형식은 후보를 반환하지 않는다", () => {
  const blocked = [
    "https://example.com/news",
    "a@b.com",
    "sk-abcdefghijklmnopqrstuvwxyz1234",
    "123456-7890123",
    "010-1234-5678",
    "@official-home",
  ];
  for (const keyword of blocked) {
    assert.deepEqual(officialCandidates(keyword), [], keyword);
  }
});

test("matchesTopic은 제목과 설명을 모두 보고 빈 항목은 false다", () => {
  const terms = ["배터리", "battery"];
  assert.equal(matchesTopic("배터리", terms, { title: "관련 없음", description: "새 배터리 발표" }), true);
  assert.equal(matchesTopic("배터리", terms, { title: "배터리 발표", text: "관련 없음" }), true);
  assert.equal(matchesTopic("배터리", terms, { title: "관련 없음", text: "그냥 일반 소식" }), false);
  assert.equal(matchesTopic("배터리", terms, { title: "", text: "" }), false);
  assert.equal(matchesTopic("배터리", terms, null), false);
});
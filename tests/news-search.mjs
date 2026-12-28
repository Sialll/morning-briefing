import { test } from "node:test";
import assert from "node:assert/strict";
import { searchNews, validNewsKeyword } from "../src/news-search.js";

const NOW = new Date("2026-12-24T03:40:00Z");
const rss = (...items) => '<?xml version="1.0"?><rss version="2.0"><channel>' + items.join("") + '</channel></rss>';
const at = minutes => new Date(NOW - minutes * 60000).toUTCString();
function item(id, title, minutes = 10, link = "https://news.google.com/rss/articles/a" + id + "?oc=5", source = "서울뉴스") {
  return '<item><title>' + title + ' - ' + source + '</title><link>' + link + '</link>' +
    '<pubDate>' + at(minutes) + '</pubDate><description>한국 증시 AI</description>' +
    '<source url="https://newspaper.co.kr">' + source + '</source></item>';
}

function mockReader(t, handler) {
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "manual");
    const parsed = new URL(url);
    urls.push(parsed);
    const response = handler(parsed, urls.length);
    return response instanceof Response ? response : new Response(response, {
      headers: { "content-type": "application/xml" }
    });
  });
  return urls;
}

test("최근 24시간 내 제목에 검색어가 있는 기사만 언론사명과 함께 최신순으로 정렬한다", async t => {
  const urls = mockReader(t, () => rss(
    item(1, "증시 오늘", 400),
    item(2, "국내증시 &amp; &#xD658;&#50984;", 0),
    item(3, "증시 내일", -1),
    item(4, "증시 어제", 1441),
    item(5, "제목과 무관한 내용", 1, undefined, "서울증시"),
    item(6, "증시 오늘", 399),
    item(2, "증시 중복 주소", 4),
    item(8, "증시 장마감", 1440),
    item(9, "증시 출처 없음", 15, undefined, "")
  ));
  const result = await searchNews("증시", NOW);
  assert.equal(urls.length, 1);
  assert.equal(urls[0].searchParams.get("q"), '"증시" when:1d');
  assert.equal(urls[0].searchParams.get("gl"), "KR");
  assert.equal(result.status, "ok");
  assert.deepEqual(result.items.map(row => row.title), ["국내증시 & 환율", "증시 오늘", "증시 장마감"]);
  assert.deepEqual(result.items[0], {
    title: "국내증시 & 환율", source: "서울뉴스", url: "https://news.google.com/rss/articles/a2?oc=5",
    publishedAt: NOW.toISOString(), domestic: true, provider: "Google 뉴스"
  });
});

test("국내판에 없으면 해외판을 보고 짧은 영문 약어와 복합어를 모두 확인한다", async t => {
  const urls = mockReader(t, url => url.searchParams.get("gl") === "KR"
    ? rss(item(1, "paid 반도체"), item(2, "OpenAI 반도체"), item(3, "AI만 있는 글"))
    : rss(item(4, "반도체 분야 AI산업"), item(5, "AI·새 반도체 수출")));
  const result = await searchNews(" AI   반도체 ", NOW);
  assert.deepEqual(urls.map(url => url.searchParams.get("gl")), ["KR", "US"]);
  assert.equal(urls[1].searchParams.get("q"), '"AI" "반도체" when:1d');
  assert.equal(result.items.length, 2);
  assert.ok(result.items.every(article => !article.domestic));
});

test("한글 복합어는 띄어쓰기가 달라도 찾는다", async t => {
  mockReader(t, () => rss(item(1, "도시 농업 정책"), item(2, "도시농업 교육"), item(3, "도시 계획")));
  const result = await searchNews("도시농업", NOW);
  assert.deepEqual(result.items.map(row => row.title), ["도시 농업 정책", "도시농업 교육"]);
});

test("검색어를 리터럴로 취급하며 기술 용어를 URL에 안전하게 전달한다", async t => {
  const urls = mockReader(t, () => rss(item(1, "C++ · Node.js, R&amp;D 기술"), item(2, "C+ NodeXjs, R&amp;D 기술")));
  const result = await searchNews("C++ Node.js R&D", NOW);
  assert.equal(urls[0].searchParams.get("q"), '"C++" "Node.js" "R&D" when:1d');
  assert.equal(result.items.length, 1);
  for (const value of ["증시", "C#", ".NET", "ASP.NET", "Node.js", "R&D", "GPT-4.1", "AI/ML"]) {
    assert.equal(validNewsKeyword(value), true, value);
  }
});

test("URL·이메일·검색 연산자와 너무 긴 입력은 외부에 전달하지 않는다", async t => {
  const urls = mockReader(t, () => rss());
  for (const value of ["", null, "&", "x@y.com", "https://example.com", "www.abc.com", "site:abc.co.kr",
    '증시" OR other', "언론 when:3d", "한".repeat(41), "a\uD800"]) {
    assert.equal(validNewsKeyword(value), false, value);
    assert.deepEqual(await searchNews(value, NOW), { status: "error", reason: "keyword", items: [] });
  }
  assert.equal(urls.length, 0);
});

test("비공개·인증·평문·자체 주소와 HTML을 제외하고 실제 최신 10건을 고른다", async t => {
  const invalid = ["https://news.co.kr/", "http://news.co.kr/1", "https://127.0.0.1/n", "https://secret:pass@a.co.kr/n",
    "https://brief.aajoayo.com/settings", "https://news.google.com/search?q=a", "https://news.co.kr/n?token=sensitive",
    "https://host.internal/n", "javascript:alert(1)"];
  mockReader(t, () => rss(
    ...invalid.map((link, i) => item(i, "증시 비공개 " + i, 0, link)),
    item(0, "증시 &lt;img src=x onerror=x&gt;", 0),
    ...Array.from({length: 90}, (_, i) => item(i, "증시 " + i, 90 - i))
  ));
  const result = await searchNews("증시", NOW);
  assert.deepEqual(result.items.map(row => row.title), Array.from({length: 10}, (_, i) => "증시 " + (89 - i)));
});

test("첫 공급자가 응답하지 않으면 Bing에서 HTTPS 원문 주소와 출처만 꺼낸다", async t => {
  const urls = mockReader(t, url => url.hostname === "news.google.com" ? new Response(null, { status: 429 })
    : rss('<item><title>증시 동향</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3A%2F%2Fnews.co.kr%2Fstock</link>' +
      '<pubDate>' + at(20) + '</pubDate><News:Source>경제 언론</News:Source></item>'));
  const result = await searchNews("증시", NOW);
  assert.equal(urls.length, 2);
  assert.equal(result.provider, "Bing 뉴스");
  assert.equal(result.items[0].url, "https://news.co.kr/stock");
  assert.equal(result.items[0].source, "경제 언론");
  assert.equal(result.items[0].domestic, true);
});

test("정상 0건과 응답 오류를 구분하고 각 키워드 조회를 최대 세 번으로 제한한다", async t => {
  let failing = false;
  const urls = mockReader(t, (_, i) => {
    if (!failing) return rss();
    if (i === 4) return "<html>" + rss(item(1, "증시")) + "</html>";
    if (i === 5) return rss(item(2, "증시"), "a".repeat(512 * 1024));
    return new Response("잠시 후 다시 시도하세요", {status: 503});
  });
  assert.deepEqual(await searchNews("증시", NOW), { status: "empty", items: [] });
  assert.equal(urls.length, 3);
  failing = true;
  assert.deepEqual(await searchNews("증시", NOW), { status: "error", reason: "unavailable", items: [] });
  assert.equal(urls.length, 6);
});

test("일부 정상 0건과 일부 공급자 실패는 전체 0건과 구별한다", async t => {
  const urls = mockReader(t, (_,i) => i === 1 ? rss() : new Response(null,{status:503}));
  const result = await searchNews("증시",NOW);
  assert.equal(urls.length,3);
  assert.equal(result.status,"partial");
  assert.match(result.warning,/일부/);
  assert.equal(result.items.length,0);
});

test("같은 시각에 발행된 기사들의 순서가 바뀌어도 선택 결과가 같다",async t=>{
  const list = Array.from({length:18}, (_,i)=>item(i,"증시 "+i,1));
  mockReader(t,(_,idx)=>rss(...(idx===1 ? list : [...list].reverse())));
  const a=await searchNews("증시",NOW);
  const b=await searchNews("증시",NOW);
  assert.equal(a.items.length,10);
  assert.deepEqual(a,b);
});

import {summaryMarkup,summaryReader,summaryView,summaryStyles} from "./summary-view.js";
import { solarButton, solarPanel, solarCSS, solarClient } from "./solar-panel.js";
import { shelfClient, shelfCSS, shelfNote } from "./shelf.js";
import { topNav, navCSS, svg } from "./desk-shell.js";
import { issueLogic } from "./issue-analysis.js";
import { issueClient } from "./issue-client.js";
import { deskClient } from "./desk-client.js";
import { deskCSS } from "./desk-css.js";
import { naverShortcut } from "./naver-panel.js";

const escape = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
})[ch]).replaceAll("__CSP_NONCE__", "&#95;_CSP_NONCE__");
const dayName=day=>new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",month:"long",day:"numeric",weekday:"long"}).format(new Date(day+"T00:00:00+09:00"));

function editionCard(item,i) {
  return `<article data-edition-card data-posted="${escape(item.publishedAt||'')}" data-selection="${escape(item.selection||'')}" data-rank="${escape(item.rank||'')}">
    <div class="byline"><span class="number" aria-hidden="true">${String(i+1).padStart(2,"0")}</span>
      <span class="publisher">${escape(item.source)}</span>
      ${item.summary?'<span class="tag">Solar 요약</span>':''}
      ${item.rank?'<span class="tag">핵심 뉴스 '+item.rank+'</span>':''}</div>
    ${item.translation?'<p class="translated">'+escape(item.translation)+'</p>':''}
    <h2><a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.title)}</a></h2>
    ${item.summary?'<p class="summary">'+escape(item.summary)+'</p>':''}
    <div class="savebar"><a class="original" href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">원문 보기 <span aria-hidden="true">↗</span></a></div>
  </article>`;
}
export function readerPage({day,items,waiting,refreshAt,calendarDay=day,naver=false}){
  const summaryCount=items.filter(i=>i.summary).length;
  const stories=[...items].sort((a,b)=>(a.rank||999)-(b.rank||999)).map(editionCard).join("");
  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="visible-at" data-refresh-at="${escape(refreshAt)}">
<title>오늘의 이슈 | 아침 브리핑 · ${escape(dayName(calendarDay))}</title>
<style nonce="__CSP_NONCE__">${shelfCSS}${solarCSS}${navCSS}${deskCSS}${summaryStyles}
#desk-naver{color:#12673e;background:#e5f5ee;padding:2px 6px;font-size:12px;border-radius:5px}
#desk-naver[hidden]{display:none}</style></head>
<body class="desk-page">
${topNav("home")}
<main id="desk">
  <section class="desk-intro">
    <div><p class="eyebrow" id="desk-date">${escape(dayName(calendarDay))}</p>
    <h1 id="desk-title">오늘의 이슈</h1></div>
    <div class="desk-tools">
      <a class="desk-action" href="/now#x">${svg("x")}X 게시물 보기</a>
      <a class="desk-action" href="/now#run" id="desk-lookup">${svg("search")}즉시 조회${naver?'<span id="desk-naver" hidden>네이버 포함</span>':""}</a>
      ${solarButton}
    </div>
  </section>
  ${solarPanel}
  <section id="board" data-edition-day="${escape(day)}" aria-label="관심 이슈" hidden>
    ${summaryMarkup}
    <div class="viewline">
      <nav id="desk-tabs" aria-label="이슈 보기">
        <a href="/" data-view="today">전체 이슈 <span></span></a>
        <a href="/#summary" data-view="summary">AI 요약본 <span></span></a>
        <a href="/#changes" data-view="changes">어제와 비교 <span></span></a>
        <a href="/#cross" data-view="cross">X·공식 대조 <span></span></a>
        <a href="/#following" data-view="following">후속 추적 <span></span></a>
      </nav>
      <div class="status-line"><span id="checked-at" role="status">공개 자료 확인 중</span><button type="button" id="open-health" aria-controls="sources" aria-expanded="false">수집 상태</button><button id="reload-board" type="button" aria-label="이슈 새로고침" title="수집된 이슈 새로고침">${svg("refresh")}</button></div>
    </div>
    <section id="sources" class="surface" hidden aria-labelledby="health-title">
      <div class="health-bar"><div><h2 id="health-title">수집 상태</h2><span id="health-time" role="status"></span></div>
        <div class="health-tools"><div class="health-buttons" role="group" aria-label="출처 상태 필터">
          <button id="health-all" type="button" aria-pressed="true">전체</button>
          <button id="health-errors" type="button" aria-pressed="false">확인 필요</button>
        </div><button id="reload-health" type="button">상태 새로고침</button><button id="close-health" type="button">닫기</button></div>
      </div>
      <div id="health-rows"></div>
      <p class="health-note">이 창을 열어 두면 1분마다 수집 기록을 확인해요. 검색 서비스가 잠시 쉬는 동안에는 저장된 자료를 이용할 수 있어요. 정상 응답에 결과가 0건이어도 성공으로 표시합니다.</p>
    </section>
    ${summaryReader}
    <div id="filterline">
      <div id="topics" role="group" aria-label="주제 필터"></div>
      <a href="/now" class="desk-edit">${svg("edit")}키워드 수정</a>
    </div>
    <div id="view-help" hidden></div>
    <p id="board-alert" role="status" hidden></p>
    <div class="workspace" id="story-workspace">
      <section id="inbox" class="surface" aria-labelledby="list-title">
        <div class="list-head">
          <h2 id="list-title">주요 소식</h2>
          <select id="order" aria-label="정렬 순서"><option value="popular" hidden>인기순</option><option value="views" hidden>조회순</option><option value="likes" hidden>좋아요순</option><option value="rank" selected>중요도순</option><option value="time">최신순</option></select>
        </div>
        <div id="feed-list" aria-label="이슈 목록"><p class="pad">발표와 X 게시물을 불러오고 있어요.</p></div>
        <div id="pager" hidden></div>
      </section>
      <section id="story" aria-label="선택한 이슈 상세" tabindex="-1" class="surface">
        <div class="loading"><span></span><span></span><span></span></div>
      </section>
    </div>
    <details id="method" class="desk-footnote">
      <summary>${svg("help")}비교 기준과 출처 <span id="coverage"></span></summary>
      <div class="method-grid"><div><h3>어제와 비교</h3><p>한국 시간으로 어제와 오늘 공개된 제목을 비교해요. 날짜, 사건명, 지역 등 구체적인 단서가 겹치는 후속 발표와 같은 원문의 제목 수정을 구분해요. 삭제된 기사나 단순 재전송은 변경으로 세지 않아요.</p></div>
      <div><h3>X·공식 대조</h3><p>공개 색인의 일부 X 글과 최근 7일 이내에 수집한 기관 발표 제목을 비교해요. 표시한 숫자와 단어는 원문 확인을 돕기 위한 단서예요. 글 전체의 사실 여부를 판정하지 않아요. X 시각은 색인 또는 공유 기준입니다.</p></div>
      <div><h3>X 인기순</h3><p>공개 색인 링크를 Cloudflare에서 열어 게시물 번호를 확인하고 FxEmbed에서 공개 반응 수치를 받아요. 수치마다 로그를 적용해 좋아요 5, 조회 3, 재게시 2의 비중으로 합산합니다. 일부 수치만 있으면 확인한 항목만 반영해요. 정렬은 수집한 글 안에서 수행하며, 반응 수치가 없는 글은 뒤에 보여요.</p></div>
      <div><h3>AI 요약본</h3><p>이미 공개한 아침판이나 기본 5개 주제로 편집한 Solar 결과를 읽어요. 내 키워드로 만든 요약본은 이 탭에서 볼 수 있어요. 같은 공개 후보 묶음의 결과를 24시간 동안 재사용하며, 후보가 바뀌면 검증을 통과한 기존 요약을 먼저 확인합니다.</p></div>
      <div><h3>중요도와 추적</h3><p>저장 후 새 소식, 전날 대비 변화, 대조 가능한 자료, 구체적인 수치와 최신성을 기준으로 정렬해요. 저장한 기사와 요약은 이 브라우저에서 함께 추적해요. 보관함에서 추적을 멈출 수 있어요.</p></div>
      <div><h3>검색과 개인정보</h3><p>공개 출처는 서버에서 주기적으로 확인해요. 미리 모은 국내 기사와 X 글을 먼저 살펴봐요. 자료가 부족하거나 새로 찾을 때는 Google·Bing에 검색어가 전달돼요. 저장한 이슈의 후속 추적에도 같은 방식이 적용돼요. ${naver?'‘네이버 포함’으로 즉시 조회를 누르면 키워드가 네이버에도 전달돼요. <a href="/now">검색 화면</a>에서 끌 수 있어요. 네이버 결과는 따로 표시하고 저장하거나 요약하지 않아요. ':''} 저장한 글과 X 글을 Solar에 전송하지 않아요. ‘Solar 핵심 뉴스’는 별도 공식 자료로 한국어 요약을 만듭니다.</p></div></div>
      <div id="source-list"></div>
    </details>
  </section>
  <section id="edition" aria-label="아침판">
    <div class="edition-head">
      <div><h2>${escape(dayName(day))} 아침판</h2>
        <p>오전 8시 기준 · 오전 8시 30분 공개 예정 · 주요 소식 ${items.length}건 · Solar 요약 ${summaryCount}건</p>
        ${waiting?'<p class="wait">'+escape(waiting)+'</p>':''}
      </div>
      <div class="desk-tools"><a class="desk-action" href="/now#daily">개인 아침판 보기</a><a class="desk-action" href="/now#x-daily">X 아침판</a></div>
    </div>
    <div class="edition-grid">${stories}</div>
  </section>
  <noscript>이슈 비교와 추적을 사용하려면 자바스크립트를 켜 주세요.</noscript>
  <footer><span>한국 시간 기준 · 공개 원문과 함께 확인하세요.</span><a href="/saved">보관함 열기 ↗</a></footer>
</main>${shelfNote}
<script nonce="__CSP_NONCE__">
${shelfClient}
${issueLogic}
${issueClient}
${solarClient}
${summaryView}
${deskClient}
${naver?naverShortcut:""}
(function(){
  const due=Date.parse(document.querySelector('meta[name="visible-at"]').dataset.refreshAt);
  if(!Number.isFinite(due))return;
  let done=false;
  function update(){if(!done&&!document.hidden){done=true;location.reload();}}
  document.addEventListener('visibilitychange',()=>{if(Date.now()>=due)update();});
  setTimeout(update,Math.max(0,due-Date.now())+1200);
})();
</script></body></html>`;
}

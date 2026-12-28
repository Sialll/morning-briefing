// Public sources for reader-initiated editing. No private subscriptions,
// visitor-supplied URLs, search-service snippets or social posts enter this path.
import { parseFeedXml, readFeedBody } from "./feeds.js";
import { isOfficialArticle, readPublicFeed, normalizePublicUrl } from "./public-feed.js";
import { canonicalKeyword } from "./preferences.js";
import { fetchXml, literalQuery } from "./news-search.js";
import { eligibleArticle, solarText } from "./solar-editor.js";

const DAY = 86400000;
const TOPICS = new Map([
  ["우주", /우주|위성|달 탐사|천문|\b(?:NASA|astronauts?|spacecraft|spaceflight|lunar|moon|mars|telescope|rocket|satellite|universe|cosmic|space station|orbit|Artemis|rover|asteroid|galax(?:y|ies))\b/i],
  ["AI", /인공지능|기계\s*학습|생성형|\b(?:AI|artificial intelligence|machine learning|deep learning|neural networks?|LLMs?|language models?|generative|ChatGPT|OpenAI|Anthropic)\b/i],
  ["최신 기술",/기술|반도체|컴퓨팅|로봇|소재|배터리|인공지능|\b(?:new (?:devices?|materials?|tools?|systems?|techniques?|methods?)|AI|engineering|technolog(?:y|ies|ical)|computing|robots?|robotics|drones?|batter(?:y|ies)|quantum|chips?|semiconductors?|machine learning|prototype|sensors?|processors?)\b/i],
  ["반도체",/반도체|메모리칩|\b(?:semiconductors?|microchips?|chips?|transistors?|chipmaking|TSMC|HBM|DRAM)\b/i],
  ["지진",/지진|여진|\b(?:earthquakes?|aftershocks?|seismic)\b/i],
  ["증시",/증시|주식|증권|코스피|코스닥|상장|\b(?:market statistics|capital markets?|stock markets?|exchange.traded|Nasdaq|NYSE|equities|shareholders?|stock trading|market structure|broker.dealers?|IPOs?|public offerings?|securities trading|insider trading|market manipulation|Regulation NMS)\b/i],
  ["금리",/기준금리|이자율|\b(?:interest rate|federal funds|FOMC|monetary policy)\b/i],
  ["백신",/백신|예방\s*접종|\b(?:vaccin(?:e|es|ation|ations)|immunization)\b/i],
  ["바이오",/바이오|항체|치료제|신약|백신|유전자|면역|\b(?:biotech|biotechnology|vaccines?|antibod(?:y|ies)|genomics|immunology)\b/i],
  ["바이오 신약",/바이오|항체|치료제|신약|약물|\b(?:new drugs?|drug discovery|biopharmaceuticals?|antibodies)\b/i]
]);
const ALIASES=new Map([["주식","증시"],["stock market","증시"],["주식시장","증시"],["주식 시장","증시"],["바이오 백신","백신"],["예방접종","백신"],["vaccine","백신"],["vaccines","백신"]]);
function queryFor(keyword) {
  const key=ALIASES.get(keyword.toLowerCase())||canonicalKeyword(keyword);
  const checks=literalQuery(keyword)?.checks||[];
  return { key, matches: text => TOPICS.get(key)?.test(text) ?? (checks.length>0 && checks.every(re=>re.test(text))) };
}
const SOURCES = [
  { id:"nasa", name:"NASA", url:"https://www.nasa.gov/feed/", topics:["우주","최신 기술"], catalog:true },
  { id:"mit-ai", name:"MIT News", url:"https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml", topics:["AI","최신 기술","반도체","바이오 신약"], catalog:true },
  { id:"mit-eng", name:"MIT News", url:"https://news.mit.edu/rss/school/engineering", topics:["최신 기술","반도체","바이오","바이오 신약","백신","AI"],catalog:true },
  { id:"gdacs", name:"GDACS", url:"https://www.gdacs.org/xml/rss_24h.xml", topics:["지진"] },
  { id:"sec", name:"미국 증권거래위원회", url:"https://www.sec.gov/news/pressreleases.rss", topics:["증시"] },
  { id:"fed", name:"미 연방준비제도", url:"https://www.federalreserve.gov/feeds/press_all.xml", topics:["금리"] },
  { id:"ema", name:"유럽의약품청", url:"https://www.ema.europa.eu/en/news.xml", topics:["백신","바이오","바이오 신약"] },
  { id:"kdca", name:"질병관리청", url:"https://www.kdca.go.kr/kdcaBbs/kdca/41/rssList.do?row=50", topics:["백신","바이오","바이오 신약","AI","최신 기술"] },
];

async function readSource(source) {
  if (source.catalog) {
    // Read only complete entries in the bounded prefix of large MIT feeds.
    const {xml,finalUrl}=await readFeedBody(source.url);
    return parseFeedXml(xml,finalUrl,new Date().toISOString(),{preferDescription:true}).items;
  }
  if (source.id==="gdacs") {
    // The official feed advertises old HTTP links. Only the same report's
    // canonical HTTPS URL is emitted. Other schemes and domains stay blocked.
    const xml=(await fetchXml(source.url,5200))
      .replace(/<link>http:\/\/www\.gdacs\.org\/report\.aspx\?/g,"<link>https://www.gdacs.org/report.aspx?");
    return parseFeedXml(xml,source.url,new Date().toISOString(),{preferDescription:true}).items
      .filter(x=>/^https:\/\/www\.gdacs\.org\/report\.aspx\?eventtype=EQ&eventid=\d+$/i.test(x.url));
  }
  return (await readPublicFeed(source.url,{allowEmpty:true})).items;
}

async function openRelease(item) {
  // Check the individual KDCA release, including the site's own redirects.
  // Never keep or return its transient redirect/session URL.
  const first=new URL(item.url);
  if(first.hostname!=="www.kdca.go.kr"||!/^\/bbs\/kdca\/41\/\d+\/artclView\.do$/.test(first.pathname))return false;
  let next=first;
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(),4400);
  try {
    for(let step=0;step<3;step++) {
      if(next.origin!==first.origin || next.username || next.password || step && !/^\/(?:kdca\/\d+\/subview|bbs\/kdca\/41\/\d+\/artclView)\.do(?:;|$)/.test(next.pathname))return false;
      const response=await fetch(next.href,{signal:abort.signal,redirect:"manual",credentials:"omit"});
      if(response.status>=300&&response.status<400) {
        const target=response.headers.get("location");await response.body?.cancel();
        if(!target)return false;
        next=new URL(target,next);continue;
      }
      if(!response.ok||!response.body||Number(response.headers.get("content-length"))>320000){await response.body?.cancel();return false;}
      const reader=response.body.getReader(),decoder=new TextDecoder();
      let n=0,html="";
      for(;;) {
        const {done,value}=await reader.read();if(done)break;
        n+=value.length;if(n>320000){await reader.cancel();return false;}
        html+=decoder.decode(value,{stream:true});
      }
      const mark=html.match(/www\.kogl\.or\.kr\/info\/licenseType([01])\.do/i);
      return mark && html.includes("mark_type"+mark[1]+"_ko.") ? "공공누리 "+mark[1]+"유형" : false;
    }
  } finally { clearTimeout(timer); }
  return false;
}

// A routine stream of near-identical automatic bulletins would displace
// every other desk. In a mixed edition keep one green event by magnitude,
// retaining all higher alert levels. An earthquake-only search is unchanged.
export function mixBulletins(lists) {
  const mixed=lists.some(list=>list.some(x=>x.id!=="gdacs"));
  if(!mixed)return {lists,combined:false};
  const routine=x=>x.id==="gdacs" && /^Green earthquake\b/i.test(x.title);
  const magnitude=x=>Number(x.title.match(/\bMagnitude\s*:?\s*(\d+(?:\.\d+)?)/i)?.[1])||0;
  let combined=false;
  return {lists:lists.map(list=>{
    const candidates=list.filter(routine);
    if(candidates.length<2)return list;
    const main=candidates.sort((a,b)=>magnitude(b)-magnitude(a)||
      Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.url.localeCompare(b.url))[0];
    combined=true;
    return list.filter(x=>x===main||!routine(x));
  }),combined};
}
function asCandidate(source,item) {
  if(!item || Number(item.undated)||!isOfficialArticle(item.url,source.url))return;
  let url;
  try {url=normalizePublicUrl(item.url);}catch{return;}
  if(!eligibleArticle({...item,url}))return;
  const title=solarText(item.title,290).replace(/\}$/,"").trim();
  let text=solarText(item.text,900).replace(/&middot;/ig,"·").replace(/^Written by [^.!?]{1,210}[.!?]\s*/i,"").replace(/^\d{1,2}, 20\d\d\s+(?=[A-Z])/,"").trim();
  if(source.id==="sec" && text.endsWith("…")){
    // Some releases cut off in the middle of a second sentence.
    const end=text.match(/[a-z)]\.(?=[A-Z]| [A-Z])/);
    if(end && end.index>=60)text=text.slice(0,end.index+2);
  }
  if(/\bAPOD Archive Submissions Search APOD\b|^(?:Skip to (?:content|main content)|Site navigation)\b/i.test(text))return;
  if(title.length<6 || text.length<16 || /^(광고|advertisement|sponsored)|무단\s*전재|무단\s*복제|The post .+ appeared first on /i.test(title+" "+text))return;
  return {title,text,url,source:source.name,publishedAt:item.publishedAt,
    basis:text===title?"공개 제목":"공개 제목과 설명",id:source.id};
}

// First cover each keyword once, then take another pass. The same development
// may be reported under several topics but is offered to the editor only once.
export async function solarCandidates(keywords,cutoff,daily=false) {
  const queries=keywords.map(queryFor);
  const sources=SOURCES.filter(s=>queries.some(q=>!TOPICS.has(q.key)||s.topics.includes(q.key)));
  const collected=await Promise.allSettled(sources.map(async source=>{
    const rows=await readSource(source);
    return rows.map(x=>asCandidate(source,x)).filter(row=>{
      if(!row)return false;
      const age=+cutoff-Date.parse(row.publishedAt);
      return age>=0 && age<(daily?DAY:7*DAY) && queries.some(q=>q.matches(row.title+" "+row.text));
    });
  }));
  const pool=collected.flatMap(x=>x.status==="fulfilled"?x.value:[])
    .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.url.localeCompare(b.url));
  const korea=pool.filter(x=>x.id==="kdca").slice(0,3);
  await Promise.all(korea.map(async row=>{
    const mark=await openRelease(row).catch(()=>false);
    if(mark){row.source+=" · "+mark;row.allowed=true;}
  }));
  const {lists,combined}=mixBulletins(queries.map(q=>{
    const matches=pool.filter(r=>(r.id!=="kdca"||r.allowed) && q.matches(r.title+" "+r.text));
    const current=matches.filter(r=>+cutoff-Date.parse(r.publishedAt)<DAY);
    return (current.length?current:matches).slice(0,5);
  }));
  const items=[],seen=new Set();
  for(let i=0;i<5;i++)for(const list of lists) {
    const item=list[i];
    if(!item||seen.has(item.url)||seen.has(item.title)||items.length>=18)continue;
    seen.add(item.url);seen.add(item.title);
    // Indices are for local display only. Never put a visitor's terms in a
    // model prompt, stored edit, scheduled task or link to an external site.
    const matches=lists.flatMap((group,j)=>group.some(x=>x.url===item.url)?[j]:[]);
    items.push({...item,matches,recent:+cutoff-Date.parse(item.publishedAt)<DAY});
  }
  return {items,combined,matched:lists.map((_,i)=>items.some(row=>row.matches.includes(i))),unreachable:collected.filter(r=>r.status==="rejected").length,
    sourceCount:sources.length,expanded:items.some(item=>+cutoff-Date.parse(item.publishedAt)>=DAY)};
}

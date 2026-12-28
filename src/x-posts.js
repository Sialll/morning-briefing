// Read public indexes only. A topic match or a mention of X in a newspaper
// is not proof of an X post. The source domain or a canonical status URL is.
import { googleHealth, readSearch, relayHealth } from "./search-relay.js";
import { problemInfo, recordFailure, failureKey, indexHealth, withSharedWait } from "./search-health.js";
import { literalQuery, plain } from "./news-search.js";
import { isRejectedQuery } from "./discovery.js";

const DAY = 86400000;
const MAX_POSTS = 6;
export const PUBLIC_TOPICS = ["우주", "최신 기술", "AI", "지진", "증시"];
const known = /^(?:www\.)?(?:x|twitter)\.com$/i;
const fromIndex = /^https:\/\/news\.google\.com\/(?:rss\/)?(?:articles|read)\/[A-Za-z0-9_-]{8,1600}(?:\?oc=\d{1,3})?$/;
export const isIndexURL=value=>typeof value==="string" && fromIndex.test(value);
export function statusLink(value) {
  const match = /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{4,19})(?=$|[/?#])/i.exec(value);
  return match ? "https://x.com/" + match[1] + "/status/" + match[2] : "";
}

function preview(text, checks) {
  let s = text.normalize("NFKC").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ").trim();
  if (!s || /<\/?[a-z][^>]*>|^\s*(?:RT\s+@|광고[: ]|\[광고\])|(?:텔레그램|리딩방|오픈채팅|카톡문의|무료방|고수익 보장|수익률 보장|guaranteed returns|giveaway|join my group)/i.test(s)) return "";
  s = s.replace(/(?:https?:\/\/|www\.)\S+/ig," ").replace(/(?:^|\s)pic\.twitter\.com\/\S+/ig," ")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/ig,"[이메일 생략]").replace(/(?:\+?\d[ .-]*){9,20}/g,"[번호 생략]")
    .replace(/\b(?:sk-|up_)[A-Za-z0-9_-]{12,}\b/g,"[키 생략]").replace(/\s+/g," ").trim();
  if (s.length < 9 || !checks.every(re => re.test(s))) return "";
  if (s.replace(/#[^\s#]+/g,"").trim().length < 7 || (s.match(/#/g)||[]).length > 9) return "";
  const chars = Array.from(s);
  if (chars.length <= 148) return s;
  // Preserve the keyword in long excerpts whenever it fits.
  const hit = Math.min(...checks.map(re => s.search(re)));
  const start = Math.max(0,Math.min(chars.length-144,Array.from(s.slice(0,hit)).length-45));
  const excerpt = chars.slice(start,start+144).join("").trim();
  if (!checks.every(re => re.test(excerpt))) return "";
  return (start ? "…" : "") + excerpt + (start+144 < chars.length ? "…" : "");
}

// The Korean search words also occur in names (하우주), pop culture and
// unrelated verb endings. Require domain language for the broad default terms.
const contexts = new Map([
  ["우주", /우주(?:선|인|정거장|항|개발|산업|탐사|망원경|쓰레기|발사|기업|전파|군)|위성|과학|천문|항공|탐사|스타쉽|스타십|오리온|우주청|행성|태양계|지구|로켓|발사|달착륙|보름달|슈퍼문|반사경|코스모스|혜성|관측|중력|화성|궤도|은하|천체|누리호|아르테미스|스페이스[x엑]|블루오리진|nasa|artemis|spacex|starship|rocket|orbit|satellite/i],
  ["지진",/강진|규모|내진|기상청|진앙|피해|발생|여진|지진(?:파|계|해일|경보|대피|대비|재해|조기|관측|피해|활동)|재난|지각|경보|흔들|지반|시설|진도|해일|지진학적|단층|대피|긴급|재해|earthquake|tsunami|magnitude|USGS/i],
  ["신기술",/AI|오픈에이아이|인터넷|연구|발표|공개|산업|혁신|개발|도입|발명|시연|투자|디지털|과학|모델|자동차|드론|자율주행|배터리|제약|로봇|반도체|출시|수출|대학|기업|특허|양자|보안|소재|컴퓨팅|바이오|기술력/i],
  ["증시",/주식|지수|다우|선물|지표|코스피|코스닥|환율|연준|통화|뉴욕|증권|실적|상승|보합|하락|급등|반등|급락|매수|매도|개장|장중|마감|나스닥|달러|시장|투자자|통계|상장|금리|펀드|강세|약세|거래|증시(?:전망|분석|요약)|KOSPI|ETF|NASDAQ|MSCI|S&P/i],
]);
function inContext(term,title) {
  // Repeated trending words after a separator often advertise unrelated posts.
  if (/::/.test(title)&&!title.split("::")[0].includes(term))return false;
  if (/무단\s*전재|재배포\s*금지|[Aa][Ii]\s*학습\s*금지/.test(title))return false;
  if (/^@|(?:매수추천|선착순|팔로우이벤트|무료추천주|수익인증|비밀정보|무료체험|오픈카톡|지금가입|선착순|구독이벤트|야동|성인인증|코인방|링크클릭|종목공유방)/i.test(title.replace(/\s+/g,"")))return false;
  const rule=contexts.get(term);
  if (!rule)return true;
  const t=title.replace(/\s+/g,"");
  if(term==="우주"&&/하우주|우주소녀|팬미팅|fanmeeting|티켓예매|멜론티켓|직캠|메인예고편|시즌\d|팬콘서트/i.test(t))return false;
  return rule.test(t);
}
function compact(items) {
  const used = new Set(), result = [];
  const cmp = (a,b)=>a<b?-1:a>b?1:0;
  items.sort((a,b)=>cmp(b.publishedAt,a.publishedAt)||cmp(a.title,b.title)||cmp(a.url,b.url));
  for (const item of items) {
    const key = item.title.toLowerCase().replace(/[\s\p{P}\p{S}]/gu,"");
    const id = item.url.match(/\/status\/(\d+)$/)?.[1] || item.url;
    if (!key || used.has("t:"+key) || used.has("l:"+id)) continue;
    used.add("t:"+key); used.add("l:"+id);
    result.push(item);
    if(result.length === MAX_POSTS) break;
  }
  return result;
}

export function indexItems(xml, keyword, cutoff) {
  const input=literalQuery(keyword);
  if (!input || !/^\s*(?:<\?xml[^>]*>\s*)?<rss\b[^>]*>\s*<channel\b/i.test(xml) ||
      !/<\/channel>\s*<\/rss>\s*$/i.test(xml) || /<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw Error("index");
  const items=[];
  let cursor=0,parsed=0;
  for(let i=0;i<100;i++){
    const start=xml.indexOf("<item",cursor);
    if(start<0)break;
    const end=xml.indexOf("</item>",start);
    if(end<0)throw Error("index");
    cursor=end+7;
    if(end-start>32768)continue;
    const item=xml.slice(start,end);
    const time=Date.parse(item.match(/<pubDate>([^<]{1,80})<\/pubDate>/i)?.[1]);
    const source=item.match(/<source\b[^>]*\burl=["']https:\/\/([^/"']+)\/?["'][^>]*>/i);
    const link=plain(item.match(/<link>([\s\S]*?)<\/link>/i)?.[1]);
    if (!Number.isFinite(time)||!source||!link)continue;
    parsed++;
    if(time>+cutoff||+cutoff-time>=DAY||!known.test(source[1]))continue;
    const url=statusLink(link) || (fromIndex.test(link)?link:"");
    if(!url)continue;
    const raw=plain(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1]).replace(/\s+-\s+(?:X|Twitter|x\.com)$/i,"");
    const title=preview(raw,input.checks);
    if(title&&inContext(keyword,title))items.push({kind:"x",title,url,source:"X",provider:"Google 공개 색인",publishedAt:new Date(time).toISOString()});
  }
  if (!parsed && xml.includes("<item")) throw Error("index");
  return compact(items);
}

// Secondary source: public Hacker News shares of real status permalinks.
// Display the submitter's title as such, not as the words or time of the post.
export function sharedItems(data, keyword, cutoff) {
  const checks=literalQuery(keyword)?.checks;
  if(!checks||!Array.isArray(data?.hits))throw Error("shares");
  const items=[];
  for(const hit of data.hits.slice(0,100)){
    const url=statusLink(hit?.url);
    const time=Date.parse(hit?.created_at);
    if(!url||!Number.isFinite(time)||time>+cutoff||+cutoff-time>=DAY||typeof hit.title!=="string")continue;
    const title=preview(hit.title,checks);
    if(title)items.push({kind:"x",title,url,source:"X",provider:"Hacker News 공유 제목",publishedAt:new Date(time).toISOString()});
  }
  return compact(items);
}
function indexUrl(input,domestic,days) {
  const locale=domestic?"hl=ko&gl=KR&ceid=KR%3Ako":"hl=en-US&gl=US&ceid=US%3Aen";
  return "https://news.google.com/rss/search?q="+encodeURIComponent("site:x.com "+input.query+" when:"+days+"d")+"&"+locale;
}

async function shares(keyword, cutoff,env) {
  const url="https://hn.algolia.com/api/v1/search_by_date?query=x.com%2F&tags=story&restrictSearchableAttributes=url&hitsPerPage=80&attributesToRetrieve=url,title,created_at";
  return sharedItems(JSON.parse(await readSearch(env,url,3700)),keyword,cutoff);
}

// Keep retries bounded and identical to the original request. Do not
// retry a rate limit, a forbidden request, or an explicit Retry-After.
async function readIndex(url,timeout,started,retry=true,env={}){
  const budget=13800-(Date.now()-started);
  if(budget<800)throw Error("unavailable");
  return readSearch(env,url,Math.min(timeout,budget),{budget,retry});
}

export async function searchX(keyword,cutoff=new Date(),hasFallback=false,env={},fixed=false) {
  const input=literalQuery(keyword);
  if(!input||isRejectedQuery(keyword)||!Number.isFinite(+cutoff))return {status:"error",items:[]};
  const days=Math.max(1,Math.min(3,1+Math.ceil((Date.now()-cutoff-60000)/DAY)));
  let down=null;
  const started=Date.now();
  const options=[[keyword,true]];
  if(keyword==="최신 기술")options.push(["신기술",true]);
  else if(!/[가-힣]/.test(keyword))options.push([keyword,false]);
  for(const [term,domestic] of options){
    try{
      const xml=await readIndex(indexUrl(literalQuery(term),domestic,days),hasFallback?4900:domestic&&term===keyword?7200:4000,started,!hasFallback,env);
      const items=indexItems(xml,term,cutoff);
      if(term!==keyword)for(const item of items)item.viaKeyword=term;
      console.log("public-x-feed","ok",items.length,Date.now()-started);
      if(items.length)return {status:"ok",items};
    }catch(error){
      down=problemInfo(error);
      console.warn("public-x-feed",down.reason,Date.now()-started,error?.format||"unknown",down.deferred?"paused":error?.retry?"backoff":"");
      break;
    }
  }
  if(!down&&fixed)return {status:"empty",items:[]};
  const error={status:"error",items:[],...down,warning:"지금 X 공개 색인을 확인할 수 없어요. 잠시 후 다시 조회하거나 X에서 직접 확인하세요."};
  if(down&&(hasFallback||fixed))return error;
  // The second endpoint uses a fixed public query. No visitor terms leave
  // the Worker for this fallback.
  const extra=await shares(keyword,cutoff,env).catch(()=>{console.warn("public-x-feed","shares unavailable");return null;});
  if(extra?.length)return {status:down?"partial":"ok",items:extra,...down,
    ...(down?{warning:"Google 공개 색인에 연결하지 못해 Hacker News에서 공유한 X 링크를 보여 드려요."}:{})};
  if(down)return error;
  return {status:"empty",items:[]};
}

// There are five fixed public-reader topics. Do not persist visitor terms,
// private feeds, click history or anything copied from an alert.
const publicKey=keyword=>"reader-x-v1:"+PUBLIC_TOPICS.indexOf(keyword);
const dateValue=row=>Date.parse(row.publishedAt);
// A public index URL does not encode a trustworthy author. A verified
// destination requires matching both the excerpt and publication time.
// Automated matches are kept separately in x-signals.js.
function reviewed(rows) {
  const byStory=new Map();
  for(const row of rows||[]){
    const url=statusLink(row?.originalUrl);
    if(url && fromIndex.test(row?.url))byStory.set(row.publishedAt+"|"+row.title,url);
  }
  return byStory;
}
export function publicRows(items,prior){
  const urls=reviewed(prior);
  return items.map(item=>{
    const {originalUrl,...show}=item;
    const direct=urls.get(item.publishedAt+"|"+item.title);
    if(!direct || !fromIndex.test(item.url))return show;
    return {...show,url:direct,provider:"Google 공개 색인 · 원문 대조",author:direct.split("/")[3]};
  });
}
export function indexRecord(keyword, items, at) {
  const destinations=reviewed(items);
  const records=[], urls=new Set();
  if(!PUBLIC_TOPICS.includes(keyword))return null;
  for(const row of items.slice(0,96)){
    if(row?.kind!=="x"||row.source!=="X"||row.provider!=="Google 공개 색인"||
       typeof row.title!=="string"||typeof row.url!=="string"||!fromIndex.test(row.url)||
       !Number.isFinite(dateValue(row))||dateValue(row)>+at||+at-dateValue(row)>=2*DAY||urls.has(row.url))continue;
    const term=row.viaKeyword==="신기술"&&keyword==="최신 기술"?"신기술":keyword;
    const title=preview(row.title,literalQuery(term).checks);
    if(!title||!inContext(term,title))continue;
    urls.add(row.url);
    const originalUrl=destinations.get(row.publishedAt+"|"+title);
    records.push({kind:"x",source:"X",title,url:row.url,provider:row.provider,
      ...(originalUrl?{originalUrl}:{}),publishedAt:row.publishedAt,...(term===keyword?{}:{viaKeyword:term})});
    if(records.length===44)break;
  }
  if(!records.length)return null;
  return {key:publicKey(keyword),value:JSON.stringify(records),stamp:at.toISOString()};
}
async function priorIndex(db,keyword) {
  if(!db||!PUBLIC_TOPICS.includes(keyword))return null;
  try{
    const row=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(publicKey(keyword)).first();
    if(!row)return null;
    const at=Date.parse(row.updated_at);
    if(!Number.isFinite(at)||at>Date.now()+5000||Date.now()-at>=DAY)return null;
    const items=JSON.parse(row.value);
    return Array.isArray(items)?{items,at}:null;
  }catch{return null;}
}
export async function refreshIndex(db,keyword,stamp=new Date(),env={}){
  if(!db||!PUBLIC_TOPICS.includes(keyword))return false;
  const data=await searchX(keyword,stamp,false,env,true);
  if(data.status==="error"&&env.ISSUE_ARCHIVE==="1"){
    await recordFailure(db,publicKey(keyword),data,stamp);
  }
  return writePublicIndex(db,keyword,data,stamp);
}
async function writePublicIndex(db,keyword,data,stamp){
  if(!db||!PUBLIC_TOPICS.includes(keyword))return false;
  const indexed=data.status==="ok"&&data.items?.[0]?.provider==="Google 공개 색인";
  // A valid empty RSS document is a successful check. Keep earlier, still
  // relevant posts for the comparison view and expire them by publication
  // time. Never advance the check timestamp on a request failure.
  if(!indexed&&data.status!=="empty")return false;
  const prior=await priorIndex(db,keyword);
  const record=indexRecord(keyword,[...data.items,...(prior?.items||[])],stamp)||
    (data.status==="empty"?{key:publicKey(keyword),value:"[]",stamp:stamp.toISOString()}:null);
  if(!record)return false;
  const write=await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES (?,?,?) "+
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at "+
    "WHERE meta.updated_at<excluded.updated_at").bind(record.key,record.value,record.stamp).run();
  return !!write.meta?.changes;
}

async function delayedArchive(snapshot,health,env){
  const current=withSharedWait(health,googleHealth(await relayHealth(env).catch(()=>[])));
  return {...snapshot,status:"partial",mode:"archive",reason:current.reason,retryAt:current.retryAt,
    warning:"최근 수집이 지연돼 마지막으로 확인한 공개 글을 보여드려요."};
}

export async function xResult(keyword,cutoff,env={},retry=false){
  if(!literalQuery(keyword)||isRejectedQuery(keyword)||!Number.isFinite(+cutoff))return {status:"error",items:[]};
  const publicTopic=PUBLIC_TOPICS.includes(keyword);
  const archive=env?.ISSUE_ARCHIVE==="1"&&env.DB;
  const previous=await priorIndex(env.DB,keyword);
  const reviewed=previous&&indexRecord(keyword,previous.items.filter(Boolean),new Date(previous.at));
  const stored=reviewed?compact(JSON.parse(reviewed.value).filter(row=>dateValue(row)<=+cutoff&&+cutoff-dateValue(row)<DAY)):[];
  const cached=stored.length?{keyword,items:publicRows(stored,previous.items),status:"ok",indexAt:new Date(previous.at).toISOString(),
    mode:"archive",asOf:cutoff.toISOString()}:null;
  if(cached&&!retry&&Date.now()-previous.at<70*60000){
    if(archive){
      const fail=await env.DB.prepare("SELECT value,updated_at FROM meta WHERE key=?")
        .bind(failureKey(publicKey(keyword))).first().catch(()=>null);
      const health=indexHealth({updated_at:cached.indexAt},fail,new Date());
      if(health.reason)return delayedArchive(cached,health,env);
    }
    return cached;
  }
  const backup=archive&&!cached?await catalogMatches(env.DB,keyword,cutoff).catch(()=>null):null;
  // A single hit for a new topic is worth supplementing. At two matches
  // the reader can start from D1 and request a live refresh on demand.
  if(!retry&&backup?.items.length>=2&&Date.now()-Date.parse(backup.indexAt)<90*60000){
    const {warning,...snap}=backup;
    if(snap.reason)return delayedArchive(snap,snap,env);
    return {...snap,status:"ok",mode:"archive"};
  }
  const data=await searchX(keyword,cutoff,!!(cached||backup)&&!retry,env);
  // Only the present-day, fixed public topic can repair the shared edition.
  // A viewer's historical date or personal search can never change it.
  if(archive&&publicTopic&&Math.abs(Date.now()-cutoff)<60000){
    const checked=new Date();
    if(data.reason){
      await recordFailure(env.DB,publicKey(keyword),data,checked).catch(()=>{});
    }else if(["ok","empty"].includes(data.status)){
      await writePublicIndex(env.DB,keyword,data,checked).catch(()=>false);
    }
  }
  if((cached||backup)&&data.status==="error"){
    return {...(cached||backup),mode:"archive",status:"partial",reason:data.reason,retryAt:data.retryAt,
      warning:"검색 연결이 지연돼 미리 모은 공개 글 중 같은 키워드와 기간에 맞는 결과를 보여드려요."};
  }
  // A confirmed empty live search stays empty, even on a forced refresh.
  return {keyword,...data,mode:"live",items:publicRows(data.items,previous?.items),asOf:cutoff.toISOString()};
}

export const CATALOG_NAMES=["스포츠","경제","기술","생활"];
export const CATALOG_TOPICS=[
  ["스포츠","축구","야구","농구","배구"],
  ["시장","금리","증시","환율","주식","코스피"],
  ["인공지능","기술","신기술","우주","반도체","로봇","AI"],
  ["지진","날씨","재난","교통","바이오","백신"]
];
export const catalogKey=slot=>"reader-x-catalog:v1:"+slot;
export async function collectCatalog(slot,at=new Date(),env={}){
  if(!Number.isInteger(slot)||!CATALOG_TOPICS[slot]||!Number.isFinite(+at))return null;
  const terms=CATALOG_TOPICS[slot];
  const query="("+terms.map(w=>literalQuery(w).query).join(" OR ")+")";
  const feed=await readIndex(indexUrl({query},true,1),7200,Date.now(),true,env);
  const dedup=new Map();
  for(const term of terms){
    for(const row of indexItems(feed,term,at)){
      if(isIndexURL(row.url))dedup.set(row.url,row);
    }
  }

  return {key:catalogKey(slot),value:JSON.stringify([...dedup.values()]),stamp:at.toISOString()};
}
export async function refreshCatalog(db,at=new Date(),env={},slot=Math.floor(+at/3600000)%CATALOG_TOPICS.length){
  if(!db||!Number.isInteger(slot)||!CATALOG_TOPICS[slot])return false;
  const record=await collectCatalog(slot,at,env).catch(async err=>{
    const failure=problemInfo(err);
    console.warn("public-x-feed","catalog",slot,failure.reason);
    await recordFailure(db,catalogKey(slot),failure,at);
    return null;
  });
  if(!record)return false;
  await mergeCatalog(db,slot,record,at);
  const write=await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) "+
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at "+
    "WHERE meta.updated_at<excluded.updated_at").bind(record.key,record.value,record.stamp).run();
  return !!write.meta?.changes;
}
export async function mergeCatalog(db,slot,record,at){
  // Preserve still-current articles as the first page of an index changes.
  // Confirm the same publisher and category when carrying an older row.
  const prior=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(record.key).first();
  const rows=JSON.parse(record.value),seen=new Set(rows.map(x=>x.url));
  if(Date.parse(prior?.updated_at)<=+at&&+at-Date.parse(prior.updated_at)<DAY){
    let old;
    try{old=JSON.parse(prior.value);}catch{}
    const rules=CATALOG_TOPICS[slot].map(word=>[word,literalQuery(word).checks]);
    for(const item of Array.isArray(old)?old.slice(0,60):[]){
      if(rows.length>=60)break;
      const t=Date.parse(item?.publishedAt);
      if(item?.kind!=="x"||item.source!=="X"||item.provider!=="Google 공개 색인"||
        !isIndexURL(item.url)||seen.has(item.url)||typeof item.title!=="string"||item.title.length>320||
        !(t<=Date.parse(prior.updated_at)&&+at-t<DAY))continue;
      if(!rules.some(([word,checks])=>preview(item.title,checks)&&inContext(word,item.title)))continue;
      rows.push({kind:"x",source:"X",provider:"Google 공개 색인",title:item.title,url:item.url,publishedAt:new Date(t).toISOString()});
      seen.add(item.url);
    }
  }
  record.value=JSON.stringify(rows);
  return record;
}
export async function catalogMatches(db,keyword,cutoff){
  const query=literalQuery(keyword);
  if(!db||!query||isRejectedQuery(keyword)||!Number.isFinite(+cutoff))return null;
  const keys=CATALOG_TOPICS.map((_,i)=>catalogKey(i)).concat(PUBLIC_TOPICS.map(publicKey));
  // Fetch only a fixed set of public keys. The query is matched in memory.
  const records=await db.prepare("SELECT m.value,m.updated_at,f.value AS problem,f.updated_at AS attempted "+
    "FROM meta AS m LEFT JOIN meta AS f ON f.key='fail-v1:'||m.key "+
    "WHERE m.key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).all();
  const pool=[],stamps=new Map(),states=new Map();
  for(const row of records.results||[]){
    let items;
    try{items=JSON.parse(row.value);}catch{continue;}
    const at=Date.parse(row.updated_at);
    if(!(at<=Date.now()&&Date.now()-at<DAY)||!Array.isArray(items))continue;
    const health=indexHealth(row,{value:row.problem,updated_at:row.attempted},new Date());
    for(const item of items.slice(0,60)){
      if(item?.kind!=="x"||item.source!=="X"||item.provider!=="Google 공개 색인"||
        !isIndexURL(item.url)||typeof item.title!=="string"||item.title.length>320)continue;
      const date=dateValue(item);
      if(!(date<=+cutoff&&date<=at&&+cutoff-date<DAY))continue;
      const word=keyword==="최신 기술"&&item.title.includes("신기술")?"신기술":keyword;
      const title=preview(item.title,word===keyword?query.checks:literalQuery(word).checks);
      if(!title||!inContext(word,title))continue;
      const post={...(keyword!==word?{viaKeyword:word}:{}),kind:"x",source:"X",provider:"Google 공개 색인",url:item.url,title,publishedAt:new Date(date).toISOString()};
      pool.push(post);
      if(at>(stamps.get(post.url)||0)){stamps.set(post.url,at);states.set(post.url,health);}
    }
  }
  const items=compact(pool);
  if(!items.length)return null;
  const earliest=Math.min(...items.map(row=>stamps.get(row.url)));
  const failed=items.map(row=>states.get(row.url)).find(v=>v?.reason);
  return {keyword,items,indexAt:new Date(earliest).toISOString(),asOf:cutoff.toISOString(),status:"partial",
    ...(failed?{reason:failed.reason,retryAt:failed.retryAt}:{}),
    warning:"미리 모은 공개 글에서 키워드와 조회 기간에 맞는 결과를 찾았어요."};
}


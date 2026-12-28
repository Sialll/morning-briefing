// NAVER API HUB. The public results are a separate, user-requested view.
// Never send this response through ranking, watchlists, history or Solar.
import { isRejectedQuery } from "./discovery.js";
import { validNewsKeyword, plain } from "./news-search.js";
import { normalizePublicUrl } from "./public-feed.js";
import { naverReady, readSearch } from "./search-relay.js";
import { readTextLimited } from "./preferences.js";

const api="https://naverapihub.apigw.ntruss.com/search/v1/news";
const label="네이버 뉴스";
const headers={"cache-control":"private, no-store","referrer-policy":"no-referrer",
  "x-content-type-options":"nosniff","x-robots-tag":"noindex, noarchive"};
const answer=(payload,status=200)=>Response.json(payload,{status,headers});
const reject=(error,status=400)=>answer({ok:false,error},status);
const note=s=>plain(String(s??"").replace(/<\/?b>/gi,""));
// Never request a result URL from the Worker. Display the exact public link,
// validating it first. Prefer the HTTPS Naver link when the publisher
// only supplies HTTP. A direct public HTTP article can still be opened
// on an explicit click, with a visible notice. Never follow it here.
function safeLink(s,mirror=false){
  if(typeof s!=="string"||!/^https?:\/\/[^/?#]/.test(s)||/[\s\\\x00-\x1F\x7F]/.test(s))return "";
  try{
    const src=new URL(s);
    if(src.port||src.username||src.password||src.hash||mirror&&src.protocol!=="https:")return "";
    const link=new URL(normalizePublicUrl(src.href.replace(/^http:/,"https:")));
    if(mirror&&!/^(?:n\.|m\.)?news\.naver\.com$/.test(link.hostname))return "";
    if(link.pathname==="/"&&!link.search)return "";
    return s;
  }catch{return "";}
}
function readable(row){
  if(!row||typeof row.title!=="string"||row.title.length>1600)return null;
  const title=note(row.title),description=note(row.description);
  if(!title||description.length>4000||/[<>][\x00-\x1F]|<\/?[A-Za-z][^>]*>|[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(title+description))return null;
  const original=safeLink(row.originallink||row.link);
  const mirror=safeLink(row.link,true);
  const url=original.startsWith("https://")?original:(mirror||original);
  if(!url)return null;
  const source=new URL(original||url).hostname;
  const date=Date.parse(row.pubDate);
  return {title,description,source,url,provider:label,
    ...(Number.isFinite(date)?{publishedAt:new Date(date).toISOString()}:{}),
    ...(mirror&&mirror!==url?{naverUrl:mirror}:{})};
}

export async function naverItems(env,keyword){
  const query=typeof keyword==="string"?keyword.normalize("NFKC").trim().replace(/\s+/g," "):"";
  if(!query||isRejectedQuery(query)||!validNewsKeyword(query)||/[,，、\n\r]/.test(keyword))throw Error("keyword");
  if(!naverReady(env))throw Error("unconfigured");
  // Relevance order is the provider default. No editorial trimming, dedup,
  // re-sorting, translation or rolling-date filter on this separate view.
  const q=new URLSearchParams({query,display:"10",start:"1",sort:"sim",format:"json"});
  const body=await readSearch(env,api+"?"+q,5400);
  const rows=JSON.parse(body)?.items;
  if(!Array.isArray(rows)||rows.length>10)throw Error("format");
  // Keep each result in its original position. A single unusable URL
  // must not hide the other articles or make an invalid link clickable.
  const items=rows.map(row=>readable(row)||{unavailable:true});
  if(items.length&&items.every(item=>item.unavailable))throw Error("format");
  return {provider:label,items};
}

export async function naverReader(request,env){
  if(request.method!=="POST")return reject("검색 요청을 확인해 주세요.",405);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return reject("요청 형식을 확인해 주세요.",415);
  if(!naverReady(env))return reject("네이버 뉴스가 아직 연결되지 않았어요.",503);
  let data;
  try{data=JSON.parse(await readTextLimited(request,1024));}catch(e){return reject("검색어를 확인해 주세요.",e.status===413?413:400);}
  if(!data||Object.keys(data).length!==2||data.consent!==true||typeof data.keyword!=="string")
    return reject("검색어 한 개와 네이버 전송 동의가 필요해요.");
  try{
    return answer({ok:true,...await naverItems(env,data.keyword)});
  }catch(e){
    if(e?.message==="keyword")return reject("개인정보나 주소를 제외한 공개 주제 하나를 40자 이내로 입력하세요.");
    const retryAt=Number.isFinite(e?.until)&&e.until>Date.now()?new Date(e.until).toISOString():undefined;
    const error=e?.message==="format"?"응답의 원문 링크나 형식을 확인하기 어려워요.":e?.message==="RSS HTTP 429"?
      "네이버 검색 한도에 도달했어요.":"네이버 뉴스에 연결하지 못했어요.";
    return answer({ok:true,unavailable:true,error,retryAt,items:[]});
  }
}

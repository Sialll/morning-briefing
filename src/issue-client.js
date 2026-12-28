// Nonce-protected browser module. Render data only through text nodes.
export const issueClient = String.raw`
const Brief=(()=>{
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  const stamp=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const time=v=>Number.isFinite(+new Date(v))?stamp.format(new Date(v)):"";
  const external=(item,title,cls)=>{
    const url=Insights.link(item.url),a=el(url?"a":"span",title||item.translation||item.title,cls);
    if(url){a.href=url;a.target="_blank";a.rel="noopener noreferrer";}
    return a;
  };
  const keywords=()=>{
    try{
      const list=JSON.parse(localStorage.getItem("morning.reader.keywords.v1"));
      if(Array.isArray(list)&&list.length&&list.length<=12&&list.every(x=>typeof x==="string"&&x.trim()&&x.length<=40))return list;
    }catch{}
    return ["우주","최신 기술","AI","지진","증시"];
  };
  let inflight=null,latest=null;
  async function feed(refresh=false){
    if(inflight)return inflight;
    if(!refresh&&latest&&Date.now()-latest.at<300000)return latest.data;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),17000);
    inflight=fetch("/api/briefing",{signal:controller.signal,cache:"no-store",credentials:"omit"}).then(async res=>{
      if(!res.ok)throw Error("feed");
      const data=await res.json();
      if(!data?.ok||!Array.isArray(data.sources)||!Array.isArray(data.items)||!Number.isFinite(Date.parse(data.asOf)))throw Error("feed");
      latest={at:Date.now(),data};return data;
    }).finally(()=>{inflight=null;clearTimeout(timer);});
    return inflight;
  }
  function accounts(){
    try{return (localStorage.getItem("morning.reader.accounts.v1")||"").split(/[\s,，、]+/).map(s=>s.replace(/^@/,"").toLowerCase()).filter(s=>/^[a-z0-9_]{1,15}$/.test(s));}catch{return [];}
  }
  function allowed(item,handles){
    return !handles.length||item.kind!=="x"||handles.includes(item.url.match(/^https:\/\/x\.com\/(\w+)\/status\//i)?.[1]?.toLowerCase());
  }
  function reason(item,check,delta){
    const details=el("details",undefined,"reader-reason"),rank=Insights.priority(item,{check,delta});
    details.append(el("summary","중요도 "+rank.level+"  ·  선정 이유"+(check?"  ·  "+check.label:"")));
    if(item.selection)details.append(el("p","Solar 선정 이유 · "+item.selection));
    details.append(el("p",rank.reasons.slice(0,3).join(" ")));
    if(delta)details.append(el("p",delta.label+"  ·  "),external(delta.before,delta.before.title+" ↗"));
    if(check){
      details.append(el("p",check.note));
      for(const m of check.matches.slice(0,2)){
        details.append(external(m.item,m.item.source+"  ·  "+m.item.title+" ↗"),el("p","공통 단서  "+m.anchors.join(" · ")));
        for(const f of m.facts)details.append(el("p",f.key+"   X "+f.from+"  /  공식 "+f.to));
      }
    }
    return details;
  }
  function annotate(card,item){
    const base=reason(item);
    card.append(base);
    if(!document.documentElement||!item.publishedAt)return;
    const replace=next=>{
      if(!base.isConnected)return;
      next.open=base.open;base.replaceWith(next);
    };
    feed().then(d=>{
      const at=Date.parse(d.asOf),official=d.items.filter(x=>x.kind==="official");
      const saved=official.find(x=>x.url===item.url);
      const row=saved?{...item,...saved}:item;
      const older=d.items.filter(x=>Insights.kday(Insights.when(x))===Insights.kday(at)-1);
      const check=row.kind==="x"?Insights.comparison(row,official,d.sources):undefined;
      const delta=Insights.changed(row,older,at);
      replace(reason(row,check,delta));
    }).catch(()=>{if(item.kind==="x")replace(reason(item,Insights.comparison(item,[],[])));});
  }
  // The Worker calculates the score. On-screen controls only reorder the
  // current snapshot so changing sort never refetches or calls a model.
  const usableMetrics=item=>{
    const m=item?.metrics,t=Date.parse(m?.at),n=Date.now();
    return item?.kind==="x"&&Number.isSafeInteger(m?.score)&&m.score>=0&&
      t<=n+60000&&n-t<=10800000&&["views","likes","reposts"].every(k=>m[k]===null||
      Number.isSafeInteger(m[k])&&m[k]>=0)&&[m.views,m.likes].some(Number.isInteger)?m:null;
  };
  function comparePosts(a,b,key="popular"){
    const ma=usableMetrics(a),mb=usableMetrics(b);
    const field=key==="views"||key==="likes"?key:"score";
    const delta=key==="time"?0:((mb?.[field]??-1)-(ma?.[field]??-1));
    return delta||(key==="time"?0:(mb?.score??-1)-(ma?.score??-1))||
      Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||(a.url<b.url?-1:a.url>b.url?1:0);
  }
  function metricLine(item,compact=false){
    const m=usableMetrics(item),box=el(compact?"span":"div",undefined,"x-counts"+(compact?" compact":""));
    if(!m){
      box.className+=" missing";box.textContent=compact?"반응 수치 미확인":"반응 수치를 확인하지 못해 인기 순위에서 제외했어요.";
      return box;
    }
    for(const [k,label] of [["views","조회"],["likes","좋아요"],["reposts","재게시"]]){
      const field=el("span",label+" ");
      field.append(el("strong",m[k]===null?"미제공":m[k].toLocaleString("ko-KR")));
      box.append(field);
    }
    if(!compact)box.append(el("span","FxEmbed · "+time(m.at)+" 확인","metric-origin"));
    return box;
  }
  const storeName="morning.reader.issue-history.v1";
  const readHistory=()=>{
    try{
      const a=JSON.parse(localStorage.getItem(storeName)||"[]");
      return Array.isArray(a)?a.filter(x=>x&&Insights.link(x.url)&&typeof x.title==="string"&&typeof x.keyword==="string"&&
        typeof x.source==="string"&&["news","x"].includes(x.kind)&&Array.isArray(x.versions)&&
        x.versions.every(r=>typeof r?.title==="string"&&Number.isFinite(Date.parse(r.until)))&&Date.now()-Insights.when(x)<7*Insights.day).slice(0,260):[];
    }catch{return [];}
  };
  function remember(keyword,items,replaceAt){
    const permitted=new Set([...keywords(),...library.tracked().map(i=>i.keyword).filter(Boolean)]);
    if(!keyword||!permitted.has(keyword))return;
    try{
      const existing=readHistory().filter(r=>permitted.has(r.keyword));
      const pool=new Map(existing.map(x=>[x.keyword+"|"+x.url,x]));
      for(const row of items){
        if(!Insights.link(row?.url)||!row.title||!Number.isFinite(Date.parse(row.publishedAt)))continue;
        const id=keyword+"|"+row.url;
        if(row.kind==="x"&&usableMetrics(row)){
          for(const [oldKey,previous] of pool){
            if(previous.kind==="x"&&previous.keyword===keyword&&previous.publishedAt===row.publishedAt&&
               previous.title===row.title&&oldKey!==id)pool.delete(oldKey);
          }
        }
        const old=pool.get(id);
        if(old&&Date.parse(old.checkedAt)>Date.parse(replaceAt))continue;
        const kind=row.kind==="x"?"x":"news";
        const versions=old?.versions?.slice(-3)||[];
        if(old&&kind!=="x"&&Insights.compact(old.title)!==Insights.compact(row.title))versions.push({title:old.title,until:replaceAt});
        pool.set(id,{title:row.title.slice(0,320),source:row.source||"뉴스",url:row.url,publishedAt:row.publishedAt,topic:keyword,
          keyword,kind,versions,...(usableMetrics(row)?{metrics:row.metrics}:{}),checkedAt:replaceAt,provider:row.provider||"",author:row.author||""});
      }
      const rows=[...pool.values()].sort((a,b)=>Insights.when(b)-Insights.when(a)).slice(0,260);
      if(rows.length)localStorage.setItem(storeName,JSON.stringify(rows));
      else localStorage.removeItem(storeName);
    }catch{}
  }
  function historyRows(){
    const valid=new Set([...keywords(),...library.tracked().map(i=>i.keyword).filter(Boolean)]);
    return readHistory().filter(x=>valid.has(x.keyword));
  }
  async function lookup(word,path,signal,retry=false){
    const endpoint="/api/now/"+path;
    const res=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},credentials:"omit",cache:"no-store",signal,
      body:JSON.stringify({keyword:word,...(retry?{retry:true}:{})})});
    if(!res.ok)throw Error("not found");
    const r=await res.json();
    if(!r.ok||r.status==="error")throw Error("source");
    if(r.items?.length)remember(word,r.items,r.asOf);
    return r;
  }
  function editionItems(){
    const list=[];
    document.querySelectorAll?.("[data-edition-card]")?.forEach(card=>{
      const txt=s=>card.querySelector(s)?.textContent||"";
      const item={title:txt("h2 a"),source:txt(".publisher"),url:card.querySelector("h2 a")?.href,
        publishedAt:card.dataset.posted,selection:card.dataset.selection||"",rank:Number(card.dataset.rank)||0,translation:txt(".translated"),summary:txt(".summary"),kind:"news"};
      if(item.title&&item.url)list.push(item);
    });
    return list;
  }
  return {el,time,external,keywords,feed,allowed,accounts,annotate,remember,historyRows,lookup,editionItems,metricLine,comparePosts,usableMetrics};
})();
`;

// Load the same public Google News link a reader can open. Stop at the
// outgoing navigation. Do not open X, sign in, solve challenges or inspect
// any private endpoints. Only trusted Google News article links enter this code.
import { statusLink, isIndexURL } from "./x-posts.js";

export async function destination(browser, address, budget=7200) {
  if(!isIndexURL(address))return "";
  const page=await browser.newPage();
  let timer;
  try{
    let finish;
    const done=new Promise(resolve=>{finish=resolve;timer=setTimeout(()=>resolve(""),budget);});
    await page.setRequestInterception(true);
    page.on("request",request=>{
      let allow=false;
      try{
        const url=new URL(request.url()),type=request.resourceType();
        const top=request.isNavigationRequest()&&request.frame()===page.mainFrame();
        if(top&&url.origin!=="https://news.google.com"){
          finish(url.protocol==="https:"?statusLink(url.href):"");
        }else if(url.protocol==="https:"&&!url.username&&!url.password){
          allow=type==="document" ? top && url.origin==="https://news.google.com" && /^\/(?:rss\/)?(?:articles|read)\//.test(url.pathname)
            : ["script","xhr","fetch"].includes(type)&&["https://news.google.com","https://www.gstatic.com","https://news.googleusercontent.com"].includes(url.origin);
        }
      }catch{}
      (allow?request.continue():request.abort()).catch(()=>{});
    });
    page.goto(address,{waitUntil:"domcontentloaded",timeout:budget}).then(r=>{
      if(r&&r.status()>=400)finish("");
    }).catch(()=>finish(""));
    return await done;
  }finally{
    clearTimeout(timer);await page.close().catch(()=>{});
  }
}
export async function resolvePublicLinks(binding,addresses){
  const targets=[...new Set(addresses.filter(isIndexURL))].slice(0,8);
  const found=new Map();
  if(!binding||!targets.length)return found;
  const {default:puppeteer}=await import("@cloudflare/puppeteer");
  const browser=await puppeteer.launch(binding);
  let stop;
  try{
    await Promise.race([Promise.allSettled(targets.map(async url=>{
      const link=await destination(browser,url);
      if(link)found.set(url,link);
    })),new Promise(resolve=>{stop=setTimeout(resolve,10000);})]);
  }finally{clearTimeout(stop);await browser.close().catch(()=>{});}
  return found;
}

// Shared desktop navigation. No remote fonts, analytics or third-party assets.
const glyphs={
  sun:'<path d="M1 18h30M5 22h22M16 2v4M5 6l2.5 2.5M27 6l-2.5 2.5M1.5 13l3 1m26-1-3 1"/><path d="M8 18a8 8 0 0 1 16 0" fill="currentColor"/>',
  home:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  saved:'<path d="M5 3h14v18l-7-4-7 4z"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>',
  news:'<path d="M4 4h14v15a2 2 0 0 0 4 0V8h-4M4 4v15a2 2 0 0 0 2 2h14M8 8h6m-6 4h6m-6 4h3"/>',
  refresh:'<path d="M20 9a8 8 0 1 0-.8 8M20 3v6h-6"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5.9-1.5 2.4M12 17h.01"/>',
  edit:'<path d="M15 5l4 4M4 20l4.5-1L21 6.5 17.5 3 5 15.5 4 20z"/>',
  watch:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l8-8"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  change:'<path d="M3 6h13l-3-3M21 18H8l3 3M3 18v-8M21 6v8"/>',
  x:'<path d="M3 3h5l13 18h-5zM21 3l-7.5 8M3 21l7.5-8"/>'
};
export function svg(name){
  return '<svg viewBox="'+(name==="sun"?"0 0 32 25":"0 0 24 24")+'" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+glyphs[name]+'</svg>';
}
export function topNav(current){
  const link=(place,url,text)=>'<a href="'+url+'"'+(place===current?' aria-current="page"':'')+'>'+svg(place)+text+'</a>';
  return `<header class="desk-header"><div class="desk-wrap">
      <a class="desk-logo" href="/" aria-label="아침 브리핑 홈">${svg("sun")}<span>Morning Brief</span></a>
      <nav aria-label="주요 메뉴">
       ${link("home","/","이슈 보드")}
       ${link("news","/#edition","아침판")}
       ${link("search","/now","뉴스·X 검색")}
       ${link("saved","/saved",'보관함<span class="desk-tally" data-shelf-count></span>')}
      </nav>
    </div></header>`;
}
export const navCSS=`
:root{color-scheme:light;--paper:#f6f7f9;--ink:#16263b;--muted:#58677a;--quiet:#68768a;--line:#dfe4eb;--accent:#ba441e;--bright:#e65d29;--tint:#fff1e8;--surface:#fff;--navy:#172d48;--pearl:#edf2f8;--green:#0c7261;--mint:#e5f5ee;--gold:#8c5609;--butter:#fff3d9;--blue:#2f6093;--width:1256px;--gutter:clamp(20px,4vw,68px)}
[hidden]{display:none!important}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.56 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;letter-spacing:-.016em;-webkit-font-smoothing:antialiased;word-break:keep-all;overflow-wrap:anywhere}
*{box-sizing:border-box}
a{color:inherit;text-decoration:none}
button,textarea,select,input{font:inherit;color:inherit;letter-spacing:inherit}
button,summary,select{cursor:pointer}
button{background:none;border:0}
button[disabled]{cursor:default}
:focus-visible{outline:3px solid #b74526;outline-offset:3px}
p,h1,h2,h3,h4{margin:0}
.desk-header{display:block;background:var(--surface);border:0;border-bottom:1px solid var(--line);padding:0;color:var(--ink);font-size:15px}
.desk-wrap{width:min(var(--width),100% - var(--gutter) * 2);margin:auto;display:flex;align-items:center;justify-content:space-between;gap:36px}
.desk-header nav{display:flex;align-items:stretch;gap:30px;height:68px}
.desk-header nav a,.desk-logo{display:flex;align-items:center;gap:8px;position:relative;font-weight:650;color:var(--muted);padding:0 2px;white-space:nowrap}
.desk-logo{font:750 22px/1.2 ui-rounded,-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;letter-spacing:-.045em;color:var(--ink);gap:11px}
.desk-header nav a:hover,.desk-header nav a[aria-current=page]{color:var(--ink);text-decoration:none}
.desk-header nav a[aria-current=page]:after{content:"";height:3px;border-radius:2px;position:absolute;background:var(--bright);left:0;right:0;bottom:-1px}
.desk-header a:hover{text-decoration:none}
.desk-header nav a:hover svg,.desk-header nav a[aria-current=page] svg{color:var(--bright)}
.desk-tally:not(:empty){font-size:12px;line-height:20px;text-align:center;border-radius:20px;min-width:20px;padding:0 5px;color:var(--accent);background:var(--tint)}
.desk-tally:empty{display:none}
.desk-header a svg,.desk-icon{flex-shrink:0;width:18px;height:18px;color:currentColor}
.desk-header a.desk-logo svg{width:37px;height:31px;color:var(--bright);stroke-width:2.1}
.desk-action,.desk-page #solar-run{display:inline-flex;align-items:center;justify-content:center;gap:7px;font:650 14px/1.4 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;white-space:nowrap;background:var(--surface);color:var(--ink);border:1px solid #d7dfe8;border-radius:9px;padding:10px 15px;min-height:42px}
.desk-action svg{width:17px;height:17px}
.desk-action:hover,.smallAction:hover,.collect:hover{border-color:#a3afbd;background:#f3f6f9;color:var(--ink);text-decoration:none}
.desk-action.strong,.desk-page #solar-run{background:var(--navy);color:#fff;border-color:var(--navy)}
.desk-page #solar-run:before{content:"✦";color:#ffaf78;font-size:17px;line-height:1}
.desk-action.strong:hover,.desk-page #solar-run:hover{background:#2c4767}
.desk-page #solar-panel{background:var(--surface);border:1px solid var(--line);border-top:3px solid var(--bright);padding:26px 32px;border-radius:14px;box-shadow:0 4px 20px #1d345007}
.desk-page #solar-stories{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 36px}
.desk-page #solar-stories h3{font-size:20px}
.savebar .collect,.savebar .smallAction,.follow-toggle{min-height:36px;font-size:13px;border-radius:8px;background:#fff;border:1px solid #d9e0e8;padding:8px 12px;font-weight:650;white-space:nowrap}
.savebar .collect[aria-pressed=true],.follow-toggle[aria-pressed=true]{background:var(--tint);border-color:#f1c6b0;color:var(--accent)}
.savebar .collect:hover,.savebar .smallAction:hover{color:var(--accent);border-color:#e49d7c;background:#fff9f4}
.savebar .follow-toggle[aria-pressed=true],.follow-toggle[aria-pressed=true]{color:var(--green);border-color:#baded3;background:var(--mint)}
.desk-page #shelf-toast{z-index:15;background:#13283f;color:white}
.reader-reason{font-size:14px;line-height:1.65;color:var(--muted);margin-top:10px}
.reader-reason>summary{color:var(--blue);font-size:13px;font-weight:680;padding:5px 0}
.reader-reason p{font-size:14px;margin:0 0 7px}
.reader-reason a,.reader-reason a:hover,body[data-channel=x] .reader-reason a{font-size:14px;font-weight:600;color:var(--blue);text-decoration:underline;text-underline-offset:3px}
.x-counts{display:flex;align-items:baseline;gap:5px 18px;flex-wrap:wrap;color:#526780;font-size:13px;line-height:1.65;background:#f1f5fa;border-radius:10px;margin-top:14px;padding:11px 15px;letter-spacing:-.015em}
.x-counts strong{font-weight:710;color:#1a3657;font-variant-numeric:tabular-nums;font-size:15px}
.x-counts .metric-origin{font-size:12px;color:#596d85;white-space:normal;margin-left:auto}
.x-counts.compact{gap:3px 14px;background:transparent;border-radius:0;padding:0;margin-top:7px;font-size:12px;line-height:1.4}
.x-counts.compact strong{font-size:13px}
.x-counts.missing{font-size:13px;color:var(--muted)}
.x-counts.missing.compact{font-size:12px}
#x-orderbar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin:14px 0 4px;color:var(--muted);font-size:13px}
#x-response{font-size:13px;color:#3a526d;display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px}
#x-response>span:not(:empty){line-height:1.55;margin:6px 0}
#x-reactions{background:#f1f5fc;border:1px solid #d4dfed;font-size:13px;font-weight:620;color:var(--navy);padding:5px 10px;border-radius:7px}
#x-reactions:hover{background:#e9eff7}
#x-reactions:disabled{opacity:.55}
#x-orderbar select{padding:6px 10px;color:var(--navy);font-weight:650;border:1px solid var(--line);border-radius:8px;background:white}
#x-orderbar a{font-size:13px;font-weight:650;color:var(--accent)}
.desk-subtle{color:var(--muted);font-size:14px}
.issue-note{font-size:13px;line-height:1.65;color:var(--muted)}
@media(max-width:900px){.desk-header nav{gap:14px}.desk-wrap{gap:18px}.desk-header nav a{font-size:14px}.desk-header nav a svg{display:none}.desk-logo{font-size:20px}.desk-page #solar-stories{display:block}}
@media(max-width:670px){:root{--gutter:16px}.desk-header .desk-wrap{display:block}.desk-header .desk-logo{padding:15px 0 6px;font-size:18px}.desk-header a.desk-logo svg{width:29px;height:23px}.desk-header nav{height:46px;gap:4px;justify-content:space-between}.desk-header nav a{font-size:13px;gap:3px}.desk-page #solar-panel{padding:18px}.desk-action,.desk-page #solar-run{padding:9px 11px;font-size:13px}.savebar .collect{font-size:13px;padding:8px}}
@media(max-width:355px){.desk-header nav a{font-size:12px}.desk-tally:not(:empty){font-size:11px;min-width:15px;padding:0 2px}}
`;

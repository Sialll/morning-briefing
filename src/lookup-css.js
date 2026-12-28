// Nonce-protected browser module. Render data only through text nodes.
export const lookupCSS = String.raw`

body[data-view=reader] main{width:min(var(--width),100% - var(--gutter) * 2);padding:0 0 50px;margin:0 auto}
#lookup-grid{display:grid;grid-template-columns:minmax(326px,.78fr) minmax(0,1.4fr);align-items:start;gap:24px}
.lookup-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:30px 0 22px}
.lookup-top h1{font-size:34px;margin:0}
#search-controls,#results,.lookup-start{background:var(--surface);border-radius:15px;border:1px solid var(--line);padding:22px 24px}
#search-controls{position:sticky;top:16px}
#search-controls h1{font-size:33px}
#search-controls textarea{border-color:#c6d1dc;padding:12px 14px;min-height:105px;font-size:16px;line-height:1.6}
#search-controls .switcher{margin:0 0 20px;background:#f0f3f8;border:0;border-radius:10px}
#search-controls .switcher button{font-size:15px;min-height:40px;padding:7px}
#search-controls .switcher [aria-pressed=true]{color:var(--ink);background:white;box-shadow:0 1px 4px #20325222}
#search-controls .actions{grid-template-columns:1.15fr 1fr;gap:8px}
#search-controls .actions button{font-size:14px;min-height:43px}
#search-controls .actions #save{background:var(--navy);color:white}
#search-controls .actions #lookup{border-color:#becbd8;color:var(--ink)}
#search-controls .actions #solar-run{grid-column:1/-1;background:var(--tint);color:var(--accent);border:1px solid #f1c6b0}
#search-controls .actions #solar-run:before{color:var(--bright)}
#search-controls .actions #solar-run:hover,#search-controls .actions #lookup:hover{background:#fee6d5}
#search-controls .chip{background:#edf3f9;color:#2d5887;border-radius:8px;font-size:14px;padding:6px 10px}
#search-controls .chip:hover{box-shadow:inset 0 0 0 1px #739ebd}
#search-controls .hint{font-size:13px;margin:7px 0}
#search-controls details{border-top:1px solid var(--line);margin:13px 0 0;padding-top:7px}
#search-controls details>summary{font-weight:620;font-size:14px}
#lookup-output{min-width:0}
#lookup-output #solar-panel{margin-top:0;padding:23px 25px}
#lookup-output #solar-stories{display:block}
#results{margin-top:0;border-top:1px solid var(--line);padding-bottom:6px}
#results>.row{padding:0 0 14px;border-bottom:1px solid var(--line)}
#results .topic{padding:19px 0 16px;border-bottom:1px solid var(--line)}
#results .topic:last-child{border-bottom:0}
#results .topic h3{font-size:20px}
#results article{padding:18px 0}
#results article>a{font-size:18px;line-height:1.52}
#results article .savebar{margin-top:12px}
#results article .reader-reason>summary{padding:5px 0;color:var(--blue);font-size:14px}
#lookup-output:has(#results:not([hidden]),#solar-panel:not([hidden])) .lookup-start{display:none}
.lookup-start h2{font-size:24px;line-height:1.45;margin-bottom:10px}
.lookup-start p{line-height:1.7;color:var(--muted);font-size:15px;margin-bottom:20px}
.lookup-start .mini-link{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 0 14px;border-top:1px solid var(--line)}
.lookup-start .mini-link span{font-size:14px;color:var(--muted);display:block;margin-top:2px}
.lookup-start .mini-link svg{width:19px;height:19px;flex-shrink:0}
.lookup-start .mini-link:hover{color:var(--accent);text-decoration:none}
@media(min-width:941px) and (max-height:820px){#search-controls{position:static}}
@media(max-width:940px){#lookup-grid{grid-template-columns:minmax(0,1fr);gap:16px}#search-controls{position:static}.lookup-top h1{font-size:27px}.lookup-top{margin:20px 0 14px}#search-controls,#results,.lookup-start,#lookup-output #solar-panel{padding:18px}#search-controls textarea{min-height:76px}.lookup-top .desk-action{font-size:13px}.lookup-top .desk-action svg{display:none}}
@media(max-width:380px){#search-controls .actions button{font-size:13px}.lookup-top h1{font-size:22px}}


.lookup-mode{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;font-size:13px;color:#526780;margin:8px 0}
.lookup-mode .live,.lookup-mode .stored{border-radius:5px;font-weight:650;padding:4px 9px;line-height:1.45;font-size:12px}
.lookup-mode .live{background:#e6f5ed;color:#15634c}
.lookup-mode .stored{background:#e7effc;color:#234e8a}
#search-controls .health-link,.topic .health-link{display:inline-block;color:#234f8d;font-weight:640;text-decoration:underline;text-underline-offset:3px}
.topic .retry-time{display:flex;gap:5px 14px;flex-wrap:wrap;margin:4px 0 10px}
`;

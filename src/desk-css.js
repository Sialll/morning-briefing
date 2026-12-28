// Nonce-protected browser module. Render data only through text nodes.
export const deskCSS = String.raw`
#desk{width:min(var(--width),100% - var(--gutter) * 2);margin:auto;padding:0}
#desk a:hover,.text-action:hover{text-decoration:underline;text-underline-offset:4px}
#desk .desk-action:hover,#desk-tabs a:hover{text-decoration:none}
.desk-intro,.desk-tools,.viewline,#desk-tabs,#filterline,#topics,.status-line,.list-head,.choice-meta,.story-meta,.story-badges,.story-actions,.segment-title,.event-label,#pager,.edition-head,.byline,#view-help,.status-detail,.desk-footnote summary,footer{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.desk-intro,.viewline,#filterline,.list-head,#pager,.edition-head,#view-help,.segment-title,footer{justify-content:space-between}
.desk-intro{padding:32px 0 19px;align-items:end}
.eyebrow{display:flex;align-items:center;gap:9px;color:var(--accent);font-size:14px;line-height:1.5;font-weight:700;margin:0 0 5px}
h1{font-weight:790;letter-spacing:-.06em;font-size:38px;line-height:1.24}
.desk-tools{gap:9px}
.viewline{border-bottom:1px solid #ced6df;gap:8px}
#desk-tabs{gap:30px}
#desk-tabs a{display:inline-flex;align-items:center;gap:7px;font-size:16px;line-height:1.38;font-weight:650;color:var(--muted);position:relative;padding:15px 1px}
#desk-tabs span{font-size:13px;font-weight:660;color:#67788a;letter-spacing:0;font-variant-numeric:tabular-nums}
#desk-tabs a[aria-current=page],#desk-tabs a:hover{color:var(--ink)}
#desk-tabs a[aria-current=page]:after{position:absolute;content:"";height:3px;background:var(--navy);border-radius:3px;left:0;right:0;bottom:-1px}
#desk-tabs a[aria-current=page] span,#desk-tabs .unread{color:var(--accent)}
.status-line{font-size:13px;color:var(--muted);gap:6px}
#reload-board{display:inline-grid;width:32px;height:32px;border-radius:100%;place-items:center;padding:0}
#reload-board:hover{background:#e5eaf0}
#reload-board svg{width:17px;height:17px}
@keyframes clockturn{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:no-preference){#reload-board:disabled svg{animation:clockturn 1.3s linear infinite}}
#filterline{padding:17px 0 20px;gap:10px}
#topics{gap:7px;max-width:100%}
.filter{border:1px solid #dbe0e7;background:#fff;font-size:14px;font-weight:570;line-height:1.35;letter-spacing:-.02em;border-radius:22px;min-height:33px;padding:7px 15px;color:#445568}
.filter:hover{background:#edf1f6;border-color:#c1cddc}
.filter[aria-pressed=true]{border-color:var(--navy);background:var(--navy);color:white}
.desk-edit{display:inline-flex;align-items:center;gap:6px;font-weight:630;font-size:14px;color:var(--muted);padding:6px 0}
.desk-edit svg,.desk-footnote svg{width:16px;height:16px;flex-shrink:0}
#view-help,#board-alert{background:#e9eff6;color:#405573;border-radius:10px;line-height:1.6;font-size:14px;padding:12px 18px;margin:-3px 0 17px}
#board-alert{background:var(--butter);color:var(--gold)}
.workspace{display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:22px;align-items:start}
.surface,.edition-grid article{border:1px solid var(--line);border-radius:16px;background:var(--surface);box-shadow:0 3px 9px #1e385205}
#inbox{overflow:hidden;scroll-margin:20px}
.list-head{padding:14px 22px;border-bottom:1px solid var(--line)}
.list-head h2{font-size:16px;letter-spacing:-.034em}
#order{font-size:13px;font-weight:550;color:#435572;padding:5px 4px;border:none;background:white}
.story-choice{display:grid;grid-template-columns:26px minmax(0,1fr);gap:10px;align-items:start;text-align:left;width:100%;border-left:4px solid transparent;border-bottom:1px solid #ebeff3;padding:17px 23px 17px 17px;color:var(--ink)}
.story-choice:hover{background:#f7f9fc}
.story-choice:focus-visible{outline-offset:-4px}
.story-choice[aria-pressed=true]{border-left-color:var(--bright);background:#fff5ed}
.choice-number{font-size:14px;color:#728196;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.5}
.story-choice[aria-pressed=true] .choice-number{color:var(--accent)}
.choice-body{min-width:0}
.choice-meta,.story-meta,.byline{font-size:13px;color:var(--muted);line-height:1.55;gap:4px 9px}
.choice-meta strong{color:var(--blue);font-weight:680}
.choice-time{margin-left:auto;white-space:nowrap;font-size:12px;font-variant-numeric:tabular-nums}
.choice-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:17px;line-height:1.48;font-weight:660;letter-spacing:-.028em;margin-top:6px;text-wrap:pretty}
.status-tag,.tag{font-size:12px;display:inline-flex;align-items:center;gap:6px;font-weight:670;color:var(--muted);background:var(--paper);padding:3px 8px;border-radius:6px;line-height:1.42;max-width:100%}
.choice-tags .status-tag{padding:2px 7px}
.status-tag.section-label,.status-tag.blue{background:#eaf1fc;color:#295d95}
.status-tag.green{color:var(--green);background:var(--mint)}
.status-tag.orange,.tag{color:var(--accent);background:#ffeadc}
.status-tag.gold{color:var(--gold);background:var(--butter)}
#pager{padding:10px 20px;color:var(--muted);font-size:13px}
.plain-nav{font-size:14px;padding:6px 0;font-weight:630}
.plain-nav:not(:disabled):hover{color:var(--accent)}
.plain-nav:disabled{color:#8791a0}
#story{position:sticky;top:18px;padding:28px 31px 29px;scroll-margin-top:18px}
#story:focus{outline:none}
#story:focus-visible{outline:2px solid var(--accent)}
.story-badges{gap:7px;margin-bottom:13px}
.story-title,.blank-story h2{font-size:clamp(23px,2.1vw,29px);font-weight:730;letter-spacing:-.041em;line-height:1.43;text-wrap:pretty}
.story-title.x-title{font-size:clamp(20px,1.65vw,23px);line-height:1.58;font-weight:640}
.source-title{margin:6px 0;font-size:14px;color:var(--muted)}
.story-meta{margin-top:10px;gap:5px 13px}
.source-name{color:#32465e;font-weight:650}
.story-actions{margin-top:20px;gap:7px}
.original,.savebar .original,.text-action{display:inline-flex;align-items:center;gap:5px;font-size:14px;font-weight:670;color:var(--accent);padding:7px 0;white-space:nowrap}
.story-summary,.summary{font-size:16px;line-height:1.76;color:#354a60;margin-top:16px}
.story-segment{margin-top:23px;padding-top:21px;border-top:1px solid var(--line)}
.segment-title{font-weight:700;font-size:17px;letter-spacing:-.03em;margin-bottom:13px}
.why{margin-top:16px;padding:12px 14px;background:#f6f8fc;border-radius:10px}
.why summary{display:flex;align-items:baseline;gap:10px;font-size:14px;font-weight:520;line-height:1.6;color:#38506e;list-style:none}
.why summary strong{flex-shrink:0;font-size:13px;color:#244464}
.why summary:after{content:"﹀";font-size:12px;margin-left:auto}
.why[open] summary:after{content:"︿"}
.why>.annotation{font-size:12px}
.why ul{margin:9px 0 0;padding:0 0 0 19px;line-height:1.65;color:#42556b;font-size:14px}
.why li{padding-left:2px}
.why li+li{margin-top:5px}
.why li::marker{color:#dd6a3d}
.timeline,.pair,.hit{background:#f6f8fb;border-radius:12px;padding:17px 20px}
.event-point{position:relative;padding-left:23px;line-height:1.55}
.event-point:before{content:"";position:absolute;left:0;top:6px;background:white;border:2px solid #94a4b8;width:7px;height:7px;border-radius:12px;z-index:1}
.event-point.active:before{background:var(--bright);border-color:var(--bright);box-shadow:0 0 0 3px #ffe5d5}
.event-point:not(:last-child){padding-bottom:19px}
.event-point:not(:last-child):after{content:"";position:absolute;left:5px;top:11px;bottom:-11px;width:1px;background:#c1cedc}
.event-label,.annotation{font-size:13px;line-height:1.58;color:var(--muted)}
.event-label strong{color:#435973}
.event-point.active .event-label strong,.warn{color:var(--accent)}
.point-link{font-size:15px;font-weight:580;line-height:1.55;display:block;letter-spacing:-.018em;margin-top:4px}
.event-point.active .point-link{font-weight:700}
.annotation{margin-top:10px;overflow-wrap:anywhere}
.status-detail{font-size:13px;color:var(--muted)}
.check-note,.blank-story>p:not(.eyebrow){font-size:15px;line-height:1.65;color:#435672;margin:8px 0 4px}
.pair,.hit{margin-top:12px}
.pair .annotation{margin:0 0 7px}
.pair .story-meta{margin-top:7px}
.hit .event-point{padding-bottom:0}
.hit .event-point:after{display:none}
.change-grid{margin-top:9px;font-size:14px}
.change-grid>div{display:grid;grid-template-columns:1fr 2fr 1fr 2fr;align-items:center;gap:8px;padding:9px 0;color:var(--ink);border-top:1px solid #dee4ec}
.change-grid>div>span:first-child{font-size:13px;color:var(--muted)}
.match{color:var(--green)}
.empty-list,.pad{color:var(--muted);font-size:15px;text-align:center;padding:80px 22px}
.blank-story{padding:22px 3px}
.blank-story .desk-action{margin:20px 6px 0 0}
.loading{padding:20px 0}
.loading span{height:21px;width:89%;background:var(--paper);border-radius:10px;display:block;margin:13px 0}
.loading span:last-child{width:57%}
.desk-footnote{font-size:14px;color:var(--muted);margin-top:20px;background:#edf0f5;border-radius:12px;padding:2px 19px}
.desk-footnote summary{padding:13px 0;font-size:14px;font-weight:630}
.desk-footnote summary:after{content:"＋";margin-left:auto}
.desk-footnote[open] summary:after{content:"－"}
#coverage{font-size:12px;color:var(--muted);font-weight:480}
.method-grid,#source-list,.edition-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}
.method-grid{border-top:1px solid #d6dfe9;padding:18px 0}
.method-grid h3,#source-list strong{color:var(--ink);font-size:14px;margin-bottom:5px}
#source-list{gap:9px;padding:16px 0 20px;border-top:1px solid #d6dfe9;grid-template-columns:repeat(4,minmax(0,1fr))}
#source-list>div{display:grid;font-size:13px}
footer{font-size:13px;color:var(--muted);padding:24px 0 50px}
#edition{scroll-margin-top:220px}
.edition-head{padding:17px 0 20px;border-top:1px solid var(--line)}
.edition-head h2{font-size:20px}
.edition-head p{font-size:14px;color:var(--muted);margin-top:6px}
.edition-grid article{padding:25px 28px;display:flex;align-items:flex-start;flex-direction:column}
.edition-grid article .savebar{width:100%;padding-top:14px;margin-top:auto}
.edition-grid .number{color:var(--accent);font-weight:750}
.edition-grid h2,.translated{font-size:21px;font-weight:700;line-height:1.45;letter-spacing:-.033em;margin-top:12px}
.translated+h2{font-size:15px;font-weight:550;color:var(--muted)}
@media(min-width:940px) and (max-height:845px){.desk-header nav{height:60px}.desk-intro{padding:20px 0 10px}h1{font-size:33px}.eyebrow{margin-bottom:0}.story-title{font-size:24px}.story-badges{margin-bottom:9px}#filterline{padding:13px 0 15px}#story{padding:21px 24px}.story-actions{margin-top:12px}.story-segment{margin-top:16px;padding-top:15px}.segment-title{margin-bottom:10px}.timeline{padding:13px 16px}.event-point:not(:last-child){padding-bottom:15px}}
@media(max-width:1120px){.workspace{gap:16px}.story-choice{padding:15px 16px 15px 12px;grid-template-columns:21px 1fr}.choice-title{font-size:16px}.choice-meta{font-size:12px;gap:6px}#story{padding:24px}#desk-tabs{gap:20px}.list-head{padding:14px 17px}.edition-grid{gap:15px}.edition-grid article{padding:20px}}
@media(max-width:860px){.workspace,.method-grid,.edition-grid{grid-template-columns:minmax(0,1fr)}#story{position:static}.desk-intro{padding:25px 0 13px;align-items:center}h1{font-size:33px}.desk-intro .desk-tools{gap:6px}.status-line{font-size:12px}#source-list{grid-template-columns:repeat(2,minmax(0,1fr))}.story-title{font-size:23px}.choice-meta{gap:9px}.status-line{margin-left:auto}}
@media(max-width:710px){#desk-tabs{justify-content:space-between;gap:4px;width:100%}.viewline{border:0}.status-line{display:none}#desk-tabs a{font-size:14px;padding:11px 1px;gap:4px}#desk-tabs span{font-size:12px}#desk-tabs{border-bottom:1px solid var(--line)}.desk-intro{gap:14px}.desk-tools{width:100%}.desk-tools .desk-action,.desk-tools #solar-run{flex:1 1 auto}#filterline{padding:8px 0 13px;gap:5px}.filter{font-size:13px;padding:6px 11px;min-height:32px}#topics{gap:5px}.desk-edit{font-size:13px}.desk-intro{padding-top:20px}h1{font-size:31px}.desk-tools .desk-action svg{display:none}.desk-tools .desk-action,.desk-page .desk-tools #solar-run{font-size:13px;padding:8px 7px;gap:4px;min-height:37px}.choice-title{font-size:15px}.desk-footnote summary{font-size:13px}#story{padding:21px}.timeline,.pair{padding:14px}.choice-meta{gap:4px 7px}.story-actions .original{display:block;width:100%}.story-choice{grid-template-columns:1fr;padding:14px}.choice-number{display:none}.story-title{font-size:21px}.desk-footnote{padding:2px 12px}.desk-footnote summary{gap:6px}#coverage{order:3;width:100%}.surface{border-radius:12px}.story-title.x-title{font-size:18px}}
@media(max-width:450px){#desk-tabs a{font-size:13px;gap:4px;display:flex;flex-direction:column;align-items:start}#desk-tabs span{font-size:12px;line-height:1}.desk-tools .desk-action,.desk-page .desk-tools #solar-run{font-size:12px}.desk-page .desk-tools #solar-run:before{display:none}.choice-meta{gap:4px 6px}#desk-tabs{gap:4px}.choice-meta .choice-tags span{font-size:11px;padding:1px 5px}.change-grid{font-size:12px}}


#open-health{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:#395574;border-radius:20px;font-size:13px;font-weight:630;padding:6px 11px;background:#e9eef5}
#open-health:before{content:"";height:7px;width:7px;border-radius:50%;background:#318061}
#open-health.attention{color:#8e500c;background:#fff1d9}
#open-health.attention:before{background:#c17821}
#open-health:hover,#open-health[aria-expanded=true]{box-shadow:inset 0 0 0 1px currentColor}
#sources{padding:22px 24px 17px;margin:18px 0 20px;scroll-margin-top:15px}
#sources h2{font-size:21px;font-weight:760;letter-spacing:-.04em}
.health-bar,.health-tools,.health-head,.health-line,.health-buttons{display:flex;align-items:center;gap:9px}
.health-bar,.health-head,.health-line{justify-content:space-between}
.health-bar,.health-tools{flex-wrap:wrap}
.health-tools,#health-time,.health-note{font-size:13px;color:var(--muted);line-height:1.65}
#health-time{display:block;margin-top:5px;font-variant-numeric:tabular-nums}
.health-buttons{padding:3px;background:#edf1f6;border-radius:10px;gap:3px}
.health-tools button{padding:7px 11px;border-radius:8px;font-size:13px;color:#435572;font-weight:600}
.health-tools button:hover{color:#13294c;background:#e7eff8}
.health-tools button[aria-pressed=true]{color:#15345b;background:#fff;box-shadow:0 1px 3px #0c23331a}
.health-group{margin:19px 0 16px}
.health-group h3{font-size:15px;font-weight:700;margin-bottom:9px;color:#384e6a}
.health-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:9px}
.health-card{border:1px solid var(--line);border-radius:10px;background:#fbfcfe;padding:13px 14px;min-width:0}
.health-head{font-size:14px;letter-spacing:-.02em;min-height:24px;margin-bottom:8px}
.health-badge{display:inline-block;flex-shrink:0;padding:3px 7px;font-size:12px;border-radius:6px;font-weight:650;line-height:1.45;background:#fff0d4;color:#8e500c}
.health-card.ok .health-badge{color:#15654d;background:#e2f4eb}
.health-card.pending .health-badge{color:#4f6179;background:#e8edf2}
.health-line,.health-reason{font-size:13px;line-height:1.65;color:#596d86;font-variant-numeric:tabular-nums}
.health-line time{color:#354960}
.health-reason{color:#955016;margin:7px 0 0}
.health-note{border-top:1px solid var(--line);padding:13px 0 0;margin-top:15px}
@media (max-width:700px){#sources{padding:16px}.health-tools{gap:4px}.health-tools button{padding:6px}.health-bar{gap:13px}}

`;

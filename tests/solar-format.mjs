import test from 'node:test';
import assert from 'node:assert/strict';
import {solarPayload,parseSolarResults,verifiedTranslation} from '../src/solar-editor.js';

const row={id:"mit-ai",source:"MIT News",title:"Researchers reduce electrolyzer wear with AI",text:"The group used AI to select optimal settings and reduce wear in the hydrogen system."};
const correct={i:1,translation:"인공지능으로 수소 전해 장치의 마모를 줄인 연구진",summary:"연구진은 인공지능으로 전해 장치의 운전 조건을 선택해 마모를 줄였다.",evidence:"P1-1"};
test("방문자 편집은 한국어 제목과 요약, 원문 표지를 빠짐없이 명시하는 형태를 요구한다",()=>{
 const request=solarPayload([row]),format=request.response_format;
 assert.equal(format.type,"json_schema");assert.equal(format.json_schema.strict,true);
 assert.equal(request.temperature,0.1);
 const top=format.json_schema.schema,record=top.properties.items.items;
 assert.equal(top.additionalProperties,false);assert.equal(record.additionalProperties,false);
 assert.deepEqual(top.required,["priority","items"]);
 assert.deepEqual(record.required,["i","translation","summary","evidence","reason"]);
 assert.ok(record.properties.reason.enum.includes("discovery"));
 assert.match(request.messages[0].content,/영어 제목은 한국어로 번역/);
 assert.equal(parseSolarResults({items:[correct]},[row]).get(1).translation,correct.translation);
});
test("외국어 제목의 실패 사유만 세고 민감한 원문이나 입력을 진단에 남기지 않는다",()=>{
 for(const [translation,tag] of [[null,"missing"],["","missing"],["Engineers use AI","foreign"],["연구 https://example.com","unsafe"],["효율이 52% 개선","quantity"]]){
   const counts={};const result=parseSolarResults({items:[{...correct,translation}]},[row],false,counts);
   assert.equal(result.size,0);assert.deepEqual(counts,{title:1,[tag]:1});
 }
});
test("한국어 원제는 그대로 표시하고 불필요한 재번역을 버린다",()=>{
 const input={...row,title:"연구진, 인공지능으로 전해 장치 마모를 줄이는 방향 제시"};
 const results=parseSolarResults({items:[correct]},[input]);
 assert.equal(results.get(1).translation,"");assert.equal(results.get(1).summary,correct.summary);
 assert.equal(verifiedTranslation("연구진, 80% 성과","Researchers demonstrate results"),"");
});
test("아침판 응답에서 순위나 번역을 누락해도 근거와 수치 규칙을 지킨다",()=>{
 const base={i:1,evidence:row.text,summary:correct.summary};
 assert.equal(parseSolarResults({items:[base]},[row],true).size,1);
 for(const item of [{...base,evidence:"T"},{...base,summary:"연구팀이 40% 감소를 확인했다."},{...base,summary:"Only in English."}]){
  assert.equal(parseSolarResults({items:[item]},[row],true).size,0);
 }
});


import {mixBulletins} from '../src/solar-sources.js';
import {eligibleArticle} from '../src/solar-editor.js';
import {balancedPicks} from '../src/solar-reader.js';
const bulletin=(n,a="Green",t=0)=>({id:"gdacs",source:"GDACS",title:a+" earthquake (Magnitude "+n+"M, Depth:10km) in a region",text:"An earthquake occurred potentially affecting a region.",publishedAt:new Date(100000-t).toISOString(),url:"https://www.gdacs.org/report.aspx?eventtype=EQ&eventid="+(n*10+t)});
test("여러 주제는 녹색 지진 속보 하나만 남기며 높은 경보와 지진 단독 결과는 보존한다",()=>{
 const events=[bulletin(5),bulletin(5.1),bulletin(5.1,"Green",1000),bulletin(4.9,"Orange"),bulletin(4.8,"Red")];
 const one=mixBulletins([events]);assert.equal(one.combined,false);assert.deepEqual(one.lists,[events]);
 const mixed=mixBulletins([[row],events]);assert.equal(mixed.combined,true);
 assert.deepEqual(mixed.lists,[[row],[events[1],events[3],events[4]]]);
 const clean=mixBulletins([[row],[events[0]]]);assert.equal(clean.combined,false);
});
test("영향권 추정을 인명 피해가 확인됐거나 없다고 단정하지 않는다",()=>{
 const input=bulletin(5.1);
 for(const summary of ["주변에 인명 피해가 없다.","인명피해는 발생하지 않았다.","주변에 피해가 발생했다.","지진으로 사망자가 발생했다."]){
   const edit={...correct,translation:"해역에서 지진 발생",summary};
   assert.equal(parseSolarResults({items:[edit]},[input]).size,0);
 }
 assert.equal(parseSolarResults({items:[{...correct,translation:"해역에서 지진 발생",summary:"영향 범위는 추정값이다."}]},[input]).size,1);
});
test("대표 후보의 검증 실패 시 같은 호출에서 받은 검증된 예비 기사만 보충한다",()=>{
 const candidates=["NASA","NASA","SEC","MIT","GDACS","KDCA","MIT"].map(source=>({...row,source}));
 const edits=candidates.map((_,j)=>({...correct,i:j+1,evidence:"P"+(j+1)+"-1"}));
 edits[0].translation="";edits[6].summary="근거 없는 500회";
 const checked=parseSolarResults({priority:[1,2,3,4,5],items:edits},candidates);
 assert.deepEqual(balancedPicks(checked,candidates).map(v=>v.i),[2,3,4,5,6]);
});
test("공식 RSS에서 따온 항목이라도 X에 올린 글의 캡션을 재인용한 경우는 제외한다",()=>{
 assert.equal(eligibleArticle({url:"https://www.nasa.gov/story",title:"An image",text:"An astronaut posted this image to X on Wednesday with the caption “Quoted text”."}),false);
 assert.equal(eligibleArticle({url:"https://www.nasa.gov/story",title:"An X-ray image",text:"A public report on X-ray science."}),true);
});


import {test} from 'node:test';
import assert from 'node:assert/strict';
import {automaticSummary, sensitiveQuestion} from '../src/lib/questionConsent.ts';
import type {Question, QueryResult} from '../src/api.ts';
const input: Question = {question:'那如果排除周末呢？',date:'2026-12-26',days:91,topic:'sleep',service_id:'test'};
const plan = {mode:'summarize' as const,start:'2026-09-27',end:input.date,metrics:['sleep' as const],split:null,weekdays_only:true,weekdays:null,by:null};
const samples = Object.fromEntries(Array.from({length:5},(_,i)=>[String(i),'6:00']));
const row = {metric:'sleep' as const,eligible:true,change:null,label:'睡眠',unit:'时:分',cells:[{value:'6:00',samples}]};
const result: QueryResult = {plan,rows:[row],groups:['本段'],message:'汇总',comparisons:{},notes:[],context_id:'1',snapshot:'2',model:'test',elapsed_ms:0,total_tokens:null};
test('ordinary followup stays within the authorized date window',()=>{
  assert.ok(automaticSummary(input,result));
  for(const dates of [{start:'2026-09-26'},{end:'2026-12-27'}]) assert.ok(!automaticSummary(input,{...result,plan:{...plan,...dates}}));
});
test('weight requires manual review including previous conditions',()=>{
  for(const question of ['看体重','称重','weight','65kg','几公斤']) assert.ok(sensitiveQuestion({question}));
  assert.ok(sensitiveQuestion({...input,previous:{...plan,by:'weight'}}));
  assert.ok(!automaticSummary(input,{...result,rows:[{...row,metric:'weight'}]}));
  assert.ok(!automaticSummary(input,{...result,plan:{...plan,metrics:['weight']}}));
});
test('insufficient data or empty payload never triggers an explanation',()=>{
  assert.ok(!automaticSummary(input,{...result,message:''}));
  assert.ok(!automaticSummary(input,{...result,rows:[{...row,eligible:false}]}));
  assert.ok(!automaticSummary(input,{...result,rows:[{...row,cells:[...row.cells,{value:'—',samples:{}}]}]}));
});

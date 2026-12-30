import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionSummary } from '../src/lib/questionSummary.ts';
import type { QueryPlan, QueryRow } from '../src/api.ts';
const plan: QueryPlan = { mode: 'compare_short_sleep', split: null, weekdays: null, weekdays_only: false,
  start: '2026-10-01', end: '2026-12-26', metrics: ['sleep','wake'], by: null };
const samples = Object.fromEntries(Array.from({length: 6}, (_, i) => [String(i), '5:43']));
const sleep: QueryRow = {metric:'sleep', label:'睡眠时长', unit:'时:分', eligible:true, change:'-85 分',
  cells:[{value:'7:08',samples:{}},{value:'5:43',samples}]};
const groups = ['睡满 6 小时','不足 6 小时'];
test('short sleep uses the second group, correct units and table direction', () => {
  const wake = {...sleep, metric:'wake' as const,label:'醒来',change:'早 99 分'};
  assert.equal(questionSummary({plan, groups, rows:[sleep,wake]}),
    '有 6 晚没睡满 6 小时，平均睡了 5 小时 43 分钟。这几晚与睡满 6 小时的夜晚相比，平均少睡 85 分钟，醒来早 99 分钟。');
});
test('ineligible rows are never summarized', () => {
  assert.equal(questionSummary({plan, groups, rows:[{...sleep,eligible:false}]}),'');
});
test('single period and period comparison use different wording', () => {
  assert.equal(questionSummary({plan:{...plan,mode:'summarize'},groups:['本段'],rows:[{...sleep,cells:sleep.cells.slice(0,1),change:null}]}),'平均睡了 7 小时 8 分钟。');
  const periods = {...plan,mode:'compare_periods' as const,split:'2026-12-14'};
  assert.equal(questionSummary({plan:periods,groups,rows:[{...sleep,change:'持平'}]}),'后段比前段，睡眠时长持平。');
});

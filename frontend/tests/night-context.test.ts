import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nightContext } from '../src/lib/nightContext.ts';
const nights = ['10-26','11-21','12-15','12-17','12-23','12-24'].map((d,i)=>({day:`2026-${d}`,recent:i>=2,
  bed:['21:51','23:59','22:48','22:26','23:00','22:18'][i],wake:['03:26','05:51','04:28','03:54','04:57','04:01'][i],minutes:[335,352,340,328,357,343][i]}));
test('recent subset, net mean, shortest and return to all',()=>{
  for(const q of ['那四个晚上具体睡眠情况是怎么样的','那4晚具体怎么样','那四晚呢？','最后两周那 4 晚具体睡得怎么样？']){
    const a=nightContext(q,nights)!;
    assert.deepEqual(a.rows,nights.slice(2));assert.match(a.text,/5小时42分/);
    assert.deepEqual(nightContext('哪一晚睡得最短？',nights,a.scope)?.rows,[nights[3]]);
    assert.deepEqual(nightContext('哪晚醒得最早',nights,a.scope)?.rows,[nights[3]]);
    assert.deepEqual(nightContext('另外两晚呢',nights,a.scope)?.rows,nights.slice(0,2));
    assert.deepEqual(nightContext('全部6晚的明细',nights,a.scope)?.rows,nights);
  }
});
test('ambiguous counts ask rather than selecting the most recent N',()=>{
  assert.deepEqual(nightContext('那三晚具体情况',nights)?.rows,[]);
  assert.deepEqual(nightContext('那两晚明细',nights.slice(0,4))?.rows,[]);
});
test('do not intercept comparisons, general questions, new date windows or sensitive questions',()=>{
  for(const q of ['那四晚是入睡晚还是醒来早','那四晚怎么办','那四晚体重怎么样','最近7天睡眠情况','最近两周平均睡多久','昨天睡得怎么样','排除周末后呢？']) assert.equal(nightContext(q,nights),undefined);
});
test('weekend refinement keeps the preceding comparison or detail view',()=>{
  assert.equal(nightContext('排除周末后呢？',nights,nights,true),undefined);
  assert.deepEqual(nightContext('排除周末后呢？',nights,nights)?.rows,nights.filter((_,i)=>i!==1));
  assert.deepEqual(nightContext('哪一晚睡得最短？',nights,nights,true)?.rows,[nights[3]]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { mealChange, mealError, mealValue, type MealDraft } from "../src/lib/meal.ts";

const quick = { note: "午餐：豆腐", manual: "" };

test("快速记录没有热量，手填零不等于没填", () => {
  assert.equal(mealValue(quick), null);
  assert.equal(mealValue({ ...quick, manual: "0" }), 0);
  assert.equal(mealError({ ...quick, manual: "0" }), "");
  for (const manual of ["-1", "1e309", "abc", "Infinity", "1.2.3", "0x10"]) {
    assert.ok(mealError({ ...quick, manual }));
  }
});

test("没有重算或估算失败时只更新备注，不覆盖原来的来源", () => {
  const draft = { note: "午餐：少油", manual: "840" };
  assert.deepEqual(mealChange(draft, 840), { note: draft.note });
  assert.deepEqual(mealChange({ ...draft, error: "无法估算" }, 840), { note: draft.note });
  assert.deepEqual(mealChange(quick, null), { note: quick.note });
});

test("明确重算可替换同值依据，改为手填或清空时撤销依据", () => {
  const meal: MealDraft = { note: "米饭", manual: "", estimate: { value: 180, estimate_basis: { status: "estimated" }, matched: [], mock: false } };
  assert.deepEqual(mealChange(meal, 180), { note: "米饭", value: 180, estimated: true, estimate_basis: { status: "estimated" } });
  assert.deepEqual(mealChange({ ...quick, manual: "220" }, 180), { note: quick.note, value: 220, estimated: false, estimate_basis: null });
  assert.deepEqual(mealChange(quick, 180), { note: quick.note, value: null, estimated: false, estimate_basis: null });
});

import assert from "node:assert/strict";
import test from "node:test";
import { mealChange, mealError, mealNote, mealSlots, mealValue, portionEstimate, splitMeal, type MealDraft } from "../src/lib/meal.ts";

const quick = { note: "午餐：豆腐", manual: "" };
const rice = { name: "蒸米饭", portion_g: 150, edible_g: 150, edible_fraction: 1, kcal_per_100g: 118,
  energy_kcal: 177, low_g: 100, high_g: 200, assumption: "熟重", source_url: "https://nlc.chinanutri.cn/fq/foodinfo/287.html" };
const sample = { value: 177, mock: false, matched: [rice.name],
  estimate_basis: { status: "estimated" as const, input_type: "photo" as const, items: [rice], model: "test" } };

test("修改分量按原比例换算范围，恢复原量不改变识别结果", () => {
  const half = portionEstimate(sample, ["75"]);
  assert.equal(half?.value, 89);
  assert.equal(half?.estimate_basis?.low_kcal, 59);
  assert.equal(half?.estimate_basis?.high_kcal, 118);
  assert.equal(half?.estimate_basis?.items?.[0].edible_g, 75);
  assert.equal(half?.estimate_basis?.items?.[0].energy_kcal, 88.5);
  assert.match(half?.estimate_basis?.message ?? "", /调整/);
  assert.equal(half?.estimate_basis?.input_type, "photo");
  assert.equal(rice.portion_g, 150);
  const restored = portionEstimate(sample, ["150"]);
  assert.equal(restored?.value, 177);
  assert.equal(restored?.estimate_basis?.message, undefined);
});

test("不采用无效分量、缺项或超出整餐上限的结果", () => {
  for (const input of [[], ["1", "2"], [""], ["0"], ["-2"], ["1.5"], ["1e2"], ["2001"], ["1600"]]) {
    assert.equal(portionEstimate(sample, input), null);
  }
  const oil = { ...rice, name: "食用油", kcal_per_100g: 883, low_g: 5, portion_g: 10, high_g: 15 };
  const meal = { ...sample, estimate_basis: { ...sample.estimate_basis, items: [rice, oil] } };
  assert.equal(portionEstimate(meal, ["150", "10"])?.value, 265);
  assert.equal(portionEstimate(meal, ["150", "110"]), null);
});

test("三餐点选与菜名分开，保存再编辑不重复餐次", () => {
  for (const slot of mealSlots) {
    const draft = { slot, note: "米饭", manual: "" };
    assert.equal(mealNote(draft), `${slot} 米饭`);
    assert.deepEqual(splitMeal(mealNote(draft)), { slot, note: "米饭" });
    assert.equal(mealNote({ ...draft, note: "午餐：米饭" }), `${slot} 米饭`);
    assert.ok(mealError({ ...draft, note: " " }));
    assert.equal(mealChange({ ...draft, estimate: sample }, null).note, `${slot} 米饭`);
  }
});

test("旧餐次、模拟标记和未标餐次的记录不被重写，修改餐次不覆盖估值", () => {
  for (const note of ["午饭：米饭", "模拟 · 早餐 · 吐司", "加餐 香蕉", "没有吃晚餐", "午餐肉炒蛋", "牛肉面"]) {
    assert.deepEqual(mealChange({ ...splitMeal(note), manual: "200" }, 200, note), { note });
  }
  const original = "模拟 · 中饭 · 豆腐";
  const meal = { ...splitMeal(original), manual: "200" };
  assert.equal(meal.slot, "午餐");
  assert.deepEqual(mealChange({ ...meal, slot: "晚餐" }, 200, original), { note: "模拟 · 晚餐 豆腐" });
  assert.deepEqual(mealChange({ ...meal, slot: undefined }, 200, original), { note: "模拟 · 豆腐" });
});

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

test("AI 估算同时按分量和能量密度区间重算", () => {
  const item = { ...rice, name: "牛肉饼", source_url: undefined, low_density: 180, kcal_per_100g: 240, high_density: 300 };
  const adjusted = portionEstimate({ ...sample, estimate_basis: { ...sample.estimate_basis, items: [item] } }, ["75"]);
  assert.equal(adjusted?.value, 180);
  assert.equal(adjusted?.estimate_basis?.low_kcal, 90);
  assert.equal(adjusted?.estimate_basis?.high_kcal, 300);
});

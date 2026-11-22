import assert from "node:assert/strict";
import test from "node:test";
import { barHeightPercent, exceedsScale, exerciseScaleMax, scaleMaxFor, SLEEP_CHART_MAX_HOURS } from "../src/lib/chartScale.ts";

const emptyGoals = {
  target_weight_kg: null,
  target_sleep_hours: null,
  target_exercise_minutes: null,
};

test("sleep scale is stable and independent of the personal target", () => {
  assert.equal(scaleMaxFor("sleep", { ...emptyGoals, target_sleep_hours: 7 }), SLEEP_CHART_MAX_HOURS);
  assert.equal(scaleMaxFor("sleep", { ...emptyGoals, target_sleep_hours: 7.5 }), SLEEP_CHART_MAX_HOURS);
  assert.equal(scaleMaxFor("sleep", { ...emptyGoals, target_sleep_hours: 9 }), SLEEP_CHART_MAX_HOURS);
  assert.equal(SLEEP_CHART_MAX_HOURS, 12);
});

test("exercise scale is independent of the personal target and leaves headroom", () => {
  const scale = scaleMaxFor("exercise", { ...emptyGoals, target_exercise_minutes: 30 }, [61]);
  assert.equal(scale, 80);
  assert.equal(barHeightPercent(61, scale), 76.25);
  assert.equal(exceedsScale(61, scale), false);
  assert.equal(exerciseScaleMax([]), 60);
  assert.equal(exerciseScaleMax([180]), 250);
});

test("sleep bars use a zero baseline and distinguish 7 from 7.5 hours", () => {
  const seven = barHeightPercent(7, SLEEP_CHART_MAX_HOURS, 3);
  const sevenAndHalf = barHeightPercent(7.5, SLEEP_CHART_MAX_HOURS, 3);
  assert.equal(seven, 100 * (7 / 12));
  assert.equal(sevenAndHalf, 62.5);
  assert.notEqual(seven, sevenAndHalf);
});

test("over-range values remain detectable", () => {
  assert.equal(exceedsScale(14, SLEEP_CHART_MAX_HOURS), true);
  assert.equal(exceedsScale(12, SLEEP_CHART_MAX_HOURS), false);
});

test("zero and missing values do not draw a bar; over-range values remain detectable", () => {
  assert.equal(barHeightPercent(0, SLEEP_CHART_MAX_HOURS, 3), 0);
  assert.equal(barHeightPercent(Number.NaN, SLEEP_CHART_MAX_HOURS, 3), 0);
  assert.equal(barHeightPercent(15, SLEEP_CHART_MAX_HOURS, 3), 100);
  assert.equal(exceedsScale(15, SLEEP_CHART_MAX_HOURS), true);
});

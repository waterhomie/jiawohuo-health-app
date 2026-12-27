import assert from "node:assert/strict";
import test from "node:test";
import { overviewDateWindow } from "../src/lib/overviewPeriod.ts";
import { weightTrendDays } from "../src/lib/weightTrend.ts";
import { chartGeometry, stepScaleMax } from "../src/lib/chartScale.ts";

const week = overviewDateWindow("2026-11-22", "week");

test("weight trend uses the latest measurement per day and leaves date gaps missing", () => {
  const days = weightTrendDays([
    { occurred_at: "2026-11-20T06:40:00", value: 66.3 },
    { occurred_at: "2026-11-20T07:00:00", value: 65.5 },
    { occurred_at: "2026-11-18T07:00:00", value: 65.8 },
    { occurred_at: "2026-11-21T07:00:00", value: null },
    { occurred_at: "2026-11-25T07:00:00", value: 65.2 },
  ], week);

  assert.deepEqual(days.map((day) => day.date), [
    "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22",
  ]);
  assert.deepEqual(days.filter((day) => day.count > 0).map((day) => [day.date, day.total]), [
    ["2026-11-18", 65.8], ["2026-11-20", 65.5],
  ]);
  const chart = chartGeometry(days, "weight")!;
  assert.deepEqual(chart.segments.map((points) => points.length), [1, 1]);
  assert.equal(chart.points[3].y, null);
});

test("weight chart geometry handles empty, one-point, and sparse periods", () => {
  assert.equal(chartGeometry([{ date: "2026-11-20", total: 0, count: 0 }], "weight"), null);
  const single = chartGeometry([{ date: "2026-11-20", total: 65.3, count: 1 }], "weight")!;
  assert.equal(single.points[0].x, (single.left + single.right) / 2);
  assert.ok(Math.abs(single.points[0].y! - (single.top + single.bottom) / 2) < 5);
  assert.ok(single.min < 65.3 && single.max > 65.3);
  const sparse = chartGeometry([
    { date: "2026-11-20", total: 65.5, count: 1 },
    { date: "2026-11-21", total: 0, count: 0 },
    { date: "2026-11-22", total: 65.2, count: 1 },
    { date: "2026-11-23", total: 65.8, count: 1 },
  ], "weight")!;
  assert.deepEqual(sparse.segments.map((points) => points.length), [1, 2]);
});

test("step scale is independent of the exercise-minute scale", () => {
  assert.equal(stepScaleMax([]), 1000);
  assert.equal(stepScaleMax([8000]), 10000);
  assert.equal(stepScaleMax([1500]), 2000);
});

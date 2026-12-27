import assert from "node:assert/strict";
import test from "node:test";
import { chartGeometry, exerciseScaleMax } from "../src/lib/chartScale.ts";
import { dailyMetric, dayStats, duration } from "../src/lib/metrics.ts";
import { overviewDateWindow } from "../src/lib/overviewPeriod.ts";

const days = [
  { date: "2026-11-20", total: 7, count: 1 },
  { date: "2026-11-21", total: 7.5, count: 1 },
];

test("sleep separates 7 and 7.5 hours and includes high values and target", () => {
  const sleep = chartGeometry(days, "sleep", 7.5)!;
  assert.ok(sleep.points[0].y! > sleep.points[1].y!);
  assert.equal(sleep.goalY, sleep.points[1].y);
  const high = chartGeometry([{ ...days[0], total: 14 }], "sleep", 7)!;
  assert.ok(high.max > 14 && high.min < 7);
  assert.deepEqual(duration(7.999), { hours: 8, minutes: 0 });
});

test("exercise scale is independent of personal targets and leaves headroom", () => {
  assert.equal(exerciseScaleMax([61]), 80);
  assert.equal(exerciseScaleMax([]), 60);
  assert.equal(exerciseScaleMax([180]), 250);
  assert.equal(chartGeometry(days, "exercise", 999)?.max, 60);
});

test("all bars start at zero and expand for large readings", () => {
  for (const metric of ["diet", "exercise", "steps"] as const) {
    const scale = chartGeometry([{ ...days[0], total: 26120 }], metric)!;
    assert.equal(scale.min, 0);
    assert.ok(scale.max > 26120);
    assert.ok(scale.points[0].y! > scale.top);
  }
});

test("missing is a gap, not a measured zero or part of the mean", () => {
  const series = [...days, { date: "2026-11-22", total: 0, count: 0 }, { date: "2026-11-23", total: 0, count: 1 }];
  const chart = chartGeometry(series, "steps")!;
  assert.equal(chart.points[2].y, null);
  assert.equal(chart.points[3].y, chart.bottom);
  assert.equal(dayStats(series)?.mean, 14.5 / 3);
  assert.equal(dayStats([series[2]]), null);
  assert.equal(chartGeometry([series[2]], "sleep"), null);
});

test("compact seven-day charts agree with detail values, gaps, and axes", () => {
  const week = [3, 0, null, 2, 4, 6, 9].map((value, i) => ({
    date: `2026-12-${20 + i}`, total: value ?? 0, count: value == null ? 0 : 1,
  }));
  for (const metric of ["diet", "exercise", "steps", "sleep"] as const) {
    const goal = metric === "sleep" ? 7 : null;
    const preview = chartGeometry(week, metric, goal, true)!;
    const detail = chartGeometry(week, metric, goal)!;
    assert.equal(preview.line, metric === "sleep");
    assert.deepEqual(preview.ticks.map(t => t.value), detail.ticks.map(t => t.value));
    assert.equal(preview.points[1].y, preview.bottom);
    assert.equal(preview.points[2].y, null);
    assert.equal(dayStats(preview.points)?.mean, 4);
    assert.equal(preview.points.at(-1)?.date, "2026-12-26");
  }
});

test("calendar week and rolling seven days do not share the same start", () => {
  assert.deepEqual(overviewDateWindow("2026-12-26", "recent"), { days: 7, start: "2026-12-20", end: "2026-12-26" });
  assert.equal(overviewDateWindow("2026-12-26", "week").start, "2026-12-21");
});

test("daily journal separates step-only days, unquantified activities, zero and weight", () => {
  const step = { occurred_at: "2026-11-21T18:00:00", category: "exercise", kind: "walk", value: 2200, unit: "步" } as const;
  const rows = [step, { ...step, unit: "分钟", value: null }];
  assert.equal(dailyMetric(rows, "exercise").total, null);
  assert.equal(dailyMetric(rows, "steps").total, 2200);
  assert.equal(dailyMetric([...rows, { ...step, unit: "分钟", value: 0 }], "exercise").total, 0);
  const weight = { ...step, category: "diet", unit: "kg", kind: "weight", value: 68 } as const;
  assert.equal(dailyMetric([weight], "diet").total, null);
  assert.equal(dailyMetric([weight, { ...weight, value: 69, occurred_at: "2026-11-21T19:00:00" }], "weight").total, 69);
});

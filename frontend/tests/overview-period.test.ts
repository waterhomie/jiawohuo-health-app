import assert from "node:assert/strict";
import test from "node:test";
import { adviceRanges, adviceStart, initialAdviceRange, overviewDateWindow, weightPeriodSummary } from "../src/lib/overviewPeriod.ts";

test("advice uses the chart window, including partial weeks and months", () => {
  assert.deepEqual(initialAdviceRange("2026-12-26"), { range: "28", start: "2026-11-29" });
  assert.deepEqual(initialAdviceRange("2026-12-26", "recent"), { range: "7", start: "2026-12-20" });
  assert.deepEqual(initialAdviceRange("2026-12-26", "week"), { range: "custom", start: "2026-12-21" });
  assert.deepEqual(initialAdviceRange("2026-12-26", "month"), { range: "custom", start: "2026-12-01" });
  assert.deepEqual(initialAdviceRange("2026-01-01", "week"), { range: "custom", start: "2025-12-29" });
});

test("interpretation has a single rolling three-month preset, with inclusive month-end dates", () => {
  assert.deepEqual(Object.keys(adviceRanges), ["7", "14", "28", "quarter", "custom"]);
  assert.equal(adviceStart("2026-12-26", "quarter"), "2026-09-27");
  assert.equal(adviceStart("2026-05-31", "quarter"), "2026-03-01");
  assert.equal(adviceStart("2024-05-28", "quarter"), "2024-02-29");
  assert.equal(adviceStart("2026-01-05", "quarter"), "2025-10-06");
  assert.equal(adviceStart("2026-12-26", "7"), "2026-12-20");
  assert.equal(adviceStart("2026-12-26", "28"), "2026-11-29");
});

test("week period starts Monday and includes the selected day", () => {
  assert.deepEqual(overviewDateWindow("2026-11-22", "week"), {
    start: "2026-11-16", end: "2026-11-22", days: 7,
  });
  assert.deepEqual(overviewDateWindow("2026-11-18", "week"), {
    start: "2026-11-16", end: "2026-11-18", days: 3,
  });
  assert.deepEqual(overviewDateWindow("2026-11-16", "week"), {
    start: "2026-11-16", end: "2026-11-16", days: 1,
  });
});

test("weight period summary compares first and last days and skips null readings", () => {
  assert.deepEqual(weightPeriodSummary([]), { first: null, last: null, change: null });
  const single = { occurred_at: "2026-11-20T07:00:00", value: 68.4 };
  assert.deepEqual(weightPeriodSummary([single]), { first: single, last: single, change: null });
  const summary = weightPeriodSummary([
    { occurred_at: "2026-11-22T07:00:00", value: 67.9 },
    { occurred_at: "2026-11-18T07:00:00", value: 68.5 },
    { occurred_at: "2026-11-19T07:00:00", value: null },
  ]);
  assert.equal(summary.first?.value, 68.5);
  assert.equal(summary.last?.value, 67.9);
  assert.ok(Math.abs((summary.change ?? 0) + 0.6) < 1e-9);
});

test("weight period summary compares the latest valid reading from each day", () => {
  assert.deepEqual(weightPeriodSummary([]), { first: null, last: null, change: null });
  const readings = [
    { occurred_at: "2026-11-22T06:44:00", value: 64.9 },
    { occurred_at: "2026-11-16T06:36:00", value: 65.5 },
    { occurred_at: "2026-11-16T06:44:00", value: 65.3 },
    { occurred_at: "2026-11-20T07:00:00", value: null },
  ];
  const summary = weightPeriodSummary(readings);
  assert.equal(summary.first?.occurred_at, "2026-11-16T06:44:00");
  assert.equal(summary.last?.occurred_at, "2026-11-22T06:44:00");
  assert.ok(Math.abs((summary.change ?? 0) + 0.4) < 1e-9);
});

test("single-day weight period summary does not claim a trend", () => {
  const oneDay = weightPeriodSummary([
    { occurred_at: "2026-11-20T07:00:00", value: 68.4 },
    { occurred_at: "2026-11-20T08:00:00", value: 68.2 },
  ]);
  assert.equal(oneDay.first?.value, 68.2);
  assert.equal(oneDay.last?.value, 68.2);
  assert.equal(oneDay.change, null);
});

test("month period runs from day one through selected date", () => {
  assert.deepEqual(overviewDateWindow("2026-11-22", "month"), {
    start: "2026-11-01", end: "2026-11-22", days: 22,
  });
  assert.deepEqual(overviewDateWindow("2024-03-01", "month"), {
    start: "2024-03-01", end: "2024-03-01", days: 1,
  });
});

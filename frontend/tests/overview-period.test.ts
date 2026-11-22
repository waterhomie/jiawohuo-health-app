import assert from "node:assert/strict";
import test from "node:test";
import { overviewDateWindow, weightPeriodSummary } from "../src/lib/overviewPeriod.ts";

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

test("weight period summary compares earliest and latest valid readings only", () => {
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

test("month period runs from day one through selected date", () => {
  assert.deepEqual(overviewDateWindow("2026-11-22", "month"), {
    start: "2026-11-01", end: "2026-11-22", days: 22,
  });
  assert.deepEqual(overviewDateWindow("2024-03-01", "month"), {
    start: "2024-03-01", end: "2024-03-01", days: 1,
  });
});

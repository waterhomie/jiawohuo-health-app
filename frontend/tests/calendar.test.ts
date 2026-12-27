import assert from "node:assert/strict";
import test from "node:test";
import { calendarMonth, shiftMonth } from "../src/lib/time.ts";

test("calendar aligns to Monday and includes every date in leap and six-row months", () => {
  assert.equal(calendarMonth("2026-06-15").offset, 0);
  const march = calendarMonth("2026-03-29");
  assert.equal(march.offset, 6);
  assert.equal(march.days[0], "2026-03-01");
  assert.equal(march.days.at(-1), "2026-03-31");
  assert.equal(calendarMonth("2024-02-01").days.at(-1), "2024-02-29");
  assert.equal(calendarMonth("2025-02-10").days.length, 28);
});

test("month and year navigation clamps the day instead of skipping short months", () => {
  assert.equal(shiftMonth("2026-03-31", -1), "2026-02-28");
  assert.equal(shiftMonth("2024-01-31", 1), "2024-02-29");
  assert.equal(shiftMonth("2024-02-29", 12), "2025-02-28");
  assert.equal(shiftMonth("2026-01-01", -1), "2025-12-01");
  assert.equal(shiftMonth("2025-12-31", 1), "2026-01-31");
});

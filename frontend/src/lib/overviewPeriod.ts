export type OverviewPeriod = "week" | "month" | "recent";

export type DateWindow = { start: string; end: string; days: number };

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export const adviceRanges = { "7": "近 7 天", "14": "近 14 天", "28": "近 28 天", quarter: "近三个月", custom: "自定义日期" };
export type AdviceRange = keyof typeof adviceRanges;

export function adviceStart(end: string, range: Exclude<AdviceRange, "custom">): string {
  const d = new Date(end);
  if (range === "quarter") {
    const monthEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 0));
    monthEnd.setUTCDate(Math.min(d.getUTCDate(), monthEnd.getUTCDate()) + 1);
    return monthEnd.toISOString().slice(0, 10);
  }
  d.setUTCDate(d.getUTCDate() + 1 - Number(range));
  return d.toISOString().slice(0, 10);
}

export function initialAdviceRange(date: string, period?: OverviewPeriod): { range: AdviceRange; start: string } {
  if (!period) return { range: "28", start: adviceStart(date, "28") };
  return { range: period === "recent" ? "7" : "custom", start: overviewDateWindow(date, period).start };
}

export type WeightReading = { occurred_at: string; value: number | null };
export type WeightPeriodSummary = {
  first: WeightReading | null;
  last: WeightReading | null;
  change: number | null;
};

export function weightPeriodSummary(readings: WeightReading[]): WeightPeriodSummary {
  const latestByDay = new Map<string, WeightReading & { value: number }>();
  for (const reading of readings) {
    if (reading.value == null || !Number.isFinite(reading.value)) continue;
    const day = reading.occurred_at.slice(0, 10);
    const existing = latestByDay.get(day);
    if (!existing || reading.occurred_at > existing.occurred_at) {
      latestByDay.set(day, reading as WeightReading & { value: number });
    }
  }
  const ordered = [...latestByDay.values()].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const first = ordered[0] ?? null;
  const last = ordered.at(-1) ?? null;
  return {
    first,
    last,
    change: first && last && ordered.length > 1 ? last.value - first.value : null,
  };
}

/** Inclusive calendar period ending at the selected date. Weeks begin on Monday. */
export function overviewDateWindow(end: string, period: OverviewPeriod): DateWindow {
  const [year, month, day] = end.split("-").map(Number);
  const selected = new Date(year, month - 1, day);
  const start = new Date(year, month - 1, period === "month" ? 1 : day);
  if (period === "recent") start.setDate(start.getDate() - 6);
  if (period === "week") {
    const daysSinceMonday = (selected.getDay() + 6) % 7;
    start.setDate(selected.getDate() - daysSinceMonday);
  }
  const days = Math.round((selected.getTime() - start.getTime()) / 86_400_000) + 1;
  return { start: formatDate(start), end: formatDate(selected), days };
}

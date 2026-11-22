import type { TrendDay } from "@/api";
import type { DateWindow, WeightReading } from "@/lib/overviewPeriod";

export type WeightPoint = { date: string; value: number; x: number; y: number };
export type WeightTick = { value: number; y: number };
export type WeightChartGeometry = {
  points: WeightPoint[];
  ticks: WeightTick[];
  path: string;
  min: number | null;
  max: number | null;
};

function dateAtOffset(start: string, offset: number): string {
  const date = new Date(`${start}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** One chart value per calendar day: use its latest valid weighing, never a zero for missing. */
export function weightTrendDays(readings: WeightReading[], window: DateWindow): TrendDay[] {
  const latestByDate = new Map<string, WeightReading>();
  for (const reading of readings) {
    if (reading.value == null || !Number.isFinite(reading.value)) continue;
    const day = reading.occurred_at.slice(0, 10);
    const existing = latestByDate.get(day);
    if (!existing || reading.occurred_at > existing.occurred_at) latestByDate.set(day, reading);
  }
  return Array.from({ length: window.days }, (_, index) => {
    const date = dateAtOffset(window.start, index);
    const reading = latestByDate.get(date);
    return { date, total: reading?.value ?? 0, count: reading ? 1 : 0 };
  });
}

/** Build a compact, padded single-series line chart; missing days are omitted, not zeroed. */
export function weightChartGeometry(
  days: TrendDay[],
  width = 360,
  height = 150,
): WeightChartGeometry {
  const measured = days.flatMap((day, index) =>
    day.count > 0 && Number.isFinite(day.total) ? [{ day, index }] : [],
  );
  if (measured.length === 0) return { points: [], ticks: [], path: "", min: null, max: null };

  const values = measured.map(({ day }) => day.total);
  const observedMin = Math.min(...values);
  const observedMax = Math.max(...values);
  const pad = Math.max((observedMax - observedMin) * 0.15, 0.5);
  const min = Math.floor((observedMin - pad) * 2) / 2;
  const max = Math.ceil((observedMax + pad) * 2) / 2;
  const plot = { left: 42, right: width - 10, top: 8, bottom: height - 24 };
  const span = max - min || 1;
  const xForIndex = (index: number) =>
    plot.left + (days.length <= 1 ? 0.5 : index / (days.length - 1)) * (plot.right - plot.left);
  const yForValue = (value: number) => plot.top + ((max - value) / span) * (plot.bottom - plot.top);
  const points = measured.map(({ day, index }) => ({
    date: day.date,
    value: day.total,
    x: xForIndex(index),
    y: yForValue(day.total),
  }));
  const path = points.map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`).join(" ");
  return {
    points,
    ticks: [min, min + span / 2, max].map((value) => ({ value, y: yForValue(value) })),
    path,
    min,
    max,
  };
}

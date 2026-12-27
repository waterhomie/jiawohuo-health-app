import type { TrendDay } from "@/api";
import type { DateWindow, WeightReading } from "@/lib/overviewPeriod";

function dateAtOffset(start: string, offset: number): string {
  const date = new Date(`${start}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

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

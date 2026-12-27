import type { HealthRecord, TrendDay } from "../api";

export const metrics = ["diet", "exercise", "steps", "sleep", "weight"] as const;
export type Metric = typeof metrics[number];
export const names = { diet: "饮食", exercise: "运动", steps: "步数", sleep: "睡眠", weight: "体重" };
export const units = { diet: "kcal", exercise: "分钟", steps: "步", sleep: "小时", weight: "kg" };

type Reading = Pick<HealthRecord, "category" | "kind" | "unit" | "value" | "occurred_at">;

export function dailyMetric<T extends Reading>(records: T[], metric: Metric) {
  const category = metric === "steps" ? "exercise" : metric === "weight" ? "diet" : metric;
  const rows = records.filter((item) => item.category === category &&
    (metric === "weight") === (item.kind === "weight") && (item.unit || units[category]) === units[metric]);
  const measured = rows.filter((item) => item.value != null);
  const last = measured.at(-1);
  const total = last == null ? null : metric === "weight" ? last.value : measured.reduce((sum, row) => sum + row.value!, 0);
  return { rows, last, total };
}

export function dayStats(days: TrendDay[]) {
  const values = days.filter((day) => day.count > 0).map((day) => day.total);
  if (!values.length) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return { count: values.length, total, mean: total / values.length, min: Math.min(...values), max: Math.max(...values) };
}

export function duration(hours: number) {
  const minutes = Math.round(hours * 60);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

export function amount(value: number, metric: Metric) {
  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: metric === "weight" ? 1 : 0,
    maximumFractionDigits: metric === "steps" ? 0 : 2,
  });
}

export function formatValue(value: number, metric: Metric) {
  if (metric !== "sleep") return `${amount(value, metric)} ${units[metric]}`;
  const time = duration(value);
  return `${time.hours} 小时 ${String(time.minutes).padStart(2, "0")} 分`;
}

export function shortDate(iso: string) {
  return iso.slice(5, 10).replace("-", ".");
}

export function dayLabel(iso: string) {
  return `${Number(iso.slice(5, 7))} 月 ${Number(iso.slice(8, 10))} 日`;
}

export function weekday(iso: string) {
  return `周${"日一二三四五六"[new Date(iso).getUTCDay()]}`;
}

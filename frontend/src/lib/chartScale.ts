import type { TrendDay } from "../api";
import type { Metric } from "./metrics";

function roundedMax(values: number[], floor: number) {
  const target = Math.max(floor, ...values.map((v) => v * 1.2));
  const magnitude = 10 ** Math.floor(Math.log10(target));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= target) return candidate;
  }
  return magnitude * 10;
}

export function exerciseScaleMax(values: number[]) {
  return roundedMax(values, 60);
}

export function stepScaleMax(values: number[]) {
  return roundedMax(values, 1000);
}

function bounds(metric: Metric, values: number[], goal: number | null) {
  if (metric === "weight" || metric === "sleep") {
    const range = goal != null && metric === "sleep" ? [...values, goal] : values;
    const low = Math.min(...range);
    const high = Math.max(...range);
    if (metric === "sleep") {
      const min = Math.max(0, Math.floor(low - 0.25));
      return { min, max: Math.max(min + 2, Math.ceil(high + 0.25)) };
    }
    const pad = Math.max((high - low) * 0.15, 0.5);
    return { min: Math.max(0, Math.floor((low - pad) * 10) / 10), max: Math.ceil((high + pad) * 10) / 10 };
  }
  const max = metric === "steps" ? stepScaleMax(values) : metric === "exercise" ? exerciseScaleMax(values) : roundedMax(values, 2000);
  return { min: 0, max };
}

export function chartGeometry(days: TrendDay[], metric: Metric, goal: number | null = null, compact = false) {
  const values = days.filter((d) => d.count > 0).map((d) => d.total);
  if (!values.length) return null;
  const { min, max } = bounds(metric, values, goal);
  const line = metric === "sleep" || metric === "weight";
  const top = 10, bottom = compact ? 62 : 144;
  const left = 3, right = 282;
  const inset = line ? 11 : (right - left) / (2 * days.length);
  const step = days.length === 1 ? 0 : (right - left - inset * 2) / (days.length - 1);
  const y = (v: number) => top + (max - v) / (max - min) * (bottom - top);
  const ticks = [min, (min + max) / 2, max].map((value) => ({ value, y: y(value) }));
  const points = days.map((d, i) => ({ ...d, x: days.length === 1 ? (left + right) / 2 : left + inset + i * step, y: d.count ? y(d.total) : null }));
  const segments: { x: number; y: number }[][] = [];
  for (const [i, point] of points.entries()) {
    if (point.y == null) continue;
    if (!i || points[i - 1].y == null) segments.push([]);
    segments.at(-1)!.push({ x: point.x, y: point.y });
  }
  return { left, right, top, bottom, min, max, ticks, points, segments, line, goalY: metric === "sleep" && goal != null ? y(goal) : null };
}

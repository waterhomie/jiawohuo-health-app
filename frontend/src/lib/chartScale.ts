import type { Category, Goals } from "../api";

export const SLEEP_CHART_MAX_HOURS = 12;

const BASE_SCALE_MAX: Record<Category, number> = {
  diet: 2000,
  exercise: 60,
  sleep: SLEEP_CHART_MAX_HOURS,
};

/** Round the observed maximum upward to a readable tick and leave headroom. */
export function exerciseScaleMax(values: number[]): number {
  const observed = Math.max(0, ...values.filter((value) => Number.isFinite(value)));
  const target = Math.max(BASE_SCALE_MAX.exercise, observed * 1.2);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(target, 1)));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= target) return candidate;
  }
  return magnitude * 10;
}

/** Sleep keeps a comparable fixed scale; exercise goals never cap recorded values. */
export function scaleMaxFor(category: Category, _goals: Goals, values: number[] = []): number {
  if (category === "exercise") return exerciseScaleMax(values);
  return BASE_SCALE_MAX[category];
}

/** Step totals use a separate, zero-based magnitude scale from exercise minutes. */
export function stepScaleMax(values: number[]): number {
  const observed = Math.max(0, ...values.filter((value) => Number.isFinite(value)));
  const target = Math.max(1000, observed * 1.2);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(target, 1)));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= target) return candidate;
  }
  return magnitude * 10;
}

/** Bar percentage from a zero baseline; zero/missing values draw no fill. */
export function barHeightPercent(value: number, scaleMax: number, minimum = 0): number {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(scaleMax) || scaleMax <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(minimum, (value / scaleMax) * 100));
}

export function exceedsScale(value: number, scaleMax: number): boolean {
  return Number.isFinite(value) && value > scaleMax;
}

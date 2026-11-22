import type { Category, Goals } from "../api";

export const SLEEP_CHART_MAX_HOURS = 12;

const BASE_SCALE_MAX: Record<Category, number> = {
  diet: 2000,
  exercise: 60,
  sleep: SLEEP_CHART_MAX_HOURS,
};

/** Keep sleep magnitude comparable across periods; personal targets are separate annotations. */
export function scaleMaxFor(category: Category, goals: Goals): number {
  if (category === "exercise" && goals.target_exercise_minutes != null) {
    return goals.target_exercise_minutes;
  }
  return BASE_SCALE_MAX[category];
}

/** Bar percentage from a zero baseline; zero/missing values draw no fill. */
export function barHeightPercent(value: number, scaleMax: number, minimum = 0): number {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(scaleMax) || scaleMax <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(minimum, (value / scaleMax) * 100));
}

/** A goal line is only drawn when it lies inside the displayed domain. */
export function goalLinePercent(goal: number | null, scaleMax: number): number | null {
  if (goal == null || !Number.isFinite(goal) || goal <= 0 || scaleMax <= 0 || goal > scaleMax) {
    return null;
  }
  return (goal / scaleMax) * 100;
}

export function exceedsScale(value: number, scaleMax: number): boolean {
  return Number.isFinite(value) && value > scaleMax;
}

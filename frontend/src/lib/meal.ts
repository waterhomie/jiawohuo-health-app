import type { Estimate } from "../api";

export type MealDraft = {
  note: string;
  manual: string;
  estimate?: Estimate;
  error?: string;
  busy?: boolean;
};

export function mealValue(meal: MealDraft) {
  return meal.estimate?.value ?? (meal.manual.trim() ? Number(meal.manual) : null);
}

export function mealChange(meal: MealDraft, previous: number | null) {
  const value = mealValue(meal);
  const note = meal.note.trim();
  if (meal.estimate?.value != null) {
    return { note, value, estimated: true, estimate_basis: meal.estimate.estimate_basis };
  }
  if (value === previous) return { note };
  return { note, value, estimated: false, estimate_basis: null };
}

export function mealError(meal: MealDraft, editing = false) {
  if (!meal.note.trim() && !(editing && mealValue(meal) != null)) return "请先写下这餐吃了什么。";
  if (!meal.estimate && meal.manual.trim() && (!/^(?:\d+\.?\d*|\.\d+)$/.test(meal.manual.trim()) || Number(meal.manual) > Number.MAX_SAFE_INTEGER)) {
    return "热量请填写非负数，不确定时可以留空。";
  }
  return "";
}

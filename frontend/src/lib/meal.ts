import type { Estimate } from "../api";

export const mealSlots = ["早餐", "午餐", "晚餐"] as const;
type MealSlot = typeof mealSlots[number];

export type MealDraft = {
  slot?: MealSlot;
  note: string;
  manual: string;
  estimate?: Estimate;
  priorNote?: string;
  error?: string;
  busy?: boolean;
  reviewing?: boolean;
};

const slotPrefix = /^(模拟\s*·\s*)?(早餐|早饭|午餐|午饭|中饭|晚餐|晚饭)([\s：:·]+)(?=\S)/;

export function splitMeal(note: string): Pick<MealDraft, "slot" | "note"> {
  const match = slotPrefix.exec(note);
  if (!match) return { note };
  const slot = match[2].startsWith("早") ? "早餐" : match[2].startsWith("晚") ? "晚餐" : "午餐";
  return { slot, note: note.slice(match[0].length) };
}

export function mealNote({ note, slot }: MealDraft, original = "") {
  const prefix = original.match(slotPrefix);
  const dish = note.trim();
  if (!slot) return (prefix?.[1] ?? "") + dish;
  const label = splitMeal(original).slot === slot ? prefix![0] : `${prefix?.[1] ?? ""}${slot} `;
  return (label + splitMeal(dish).note).trim();
}

export function portionEstimate(original: Estimate, weights: string[]): Estimate | null {
  const basis = original.estimate_basis;
  if (!basis?.items?.length || basis.items.length !== weights.length ||
      weights.some(g => !/^\d{1,4}$/.test(g) || Number(g) < 1 || Number(g) > 2000)) return null;
  let total = 0, low = 0, high = 0;
  const items = basis.items.map((item, i) => {
    const g = Number(weights[i]);
    const factor = g / item.portion_g;
    const low_g = Math.max(1, Math.round((item.low_g ?? item.portion_g) * factor));
    const high_g = Math.round((item.high_g ?? item.portion_g) * factor);
    total += g * item.kcal_per_100g;
    low += low_g * (item.low_density ?? item.kcal_per_100g);
    high += high_g * (item.high_density ?? item.kcal_per_100g);
    return { ...item, low_g, high_g, edible_g: g, portion_g: g, energy_kcal: g * item.kcal_per_100g / 100 };
  });
  if (items.some(item => item.high_g > (["食用油", "白砂糖"].includes(item.reference ?? item.name) ? 150 : 2000)) ||
      high > 600000 || items.reduce((sum, item) => sum + item.portion_g, 0) > 3000) return null;
  const changed = items.some((item, i) => item.portion_g !== basis.items![i].portion_g);
  return { ...original, value: Math.max(1, Math.round(total / 100)), estimate_basis: {
    ...basis, items, low_kcal: Math.floor(low / 100), high_kcal: Math.ceil(high / 100),
    message: changed ? "分量已由用户调整，范围按原比例换算。" : undefined,
  } };
}

export function mealValue(meal: MealDraft) {
  return meal.estimate?.value ?? (meal.manual.trim() ? Number(meal.manual) : null);
}

export function mealChange(meal: MealDraft, previous: number | null, original = "") {
  const value = mealValue(meal);
  const note = mealNote(meal, original);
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

import { Activity, Moon, Utensils } from "lucide-react";
import type { Category, Goals } from "./api";

export const TABS: { key: Category; label: string; unit: string; hint: string }[] = [
  { key: "diet", label: "饮食", unit: "kcal", hint: "食堂午饭：米饭 + 鸡腿" },
  { key: "exercise", label: "运动", unit: "分钟", hint: "操场慢跑 3 公里" },
  { key: "sleep", label: "睡眠", unit: "小时", hint: "23:40 入睡，07:10 醒来" },
];

export const ICONS = { diet: Utensils, exercise: Activity, sleep: Moon } as const;

export const EXERCISE_KINDS = [
  { key: "run", label: "跑步", unit: "分钟" },
  { key: "walk", label: "步行", unit: "步" },
  { key: "other", label: "其他", unit: "分钟" },
] as const;

export const KIND_LABEL: Record<string, string> = {
  run: "跑步",
  walk: "步行",
  other: "其他",
};

// 柱高按固定参考值折算，而不是按本周最大值，否则只有一天有数据时那根柱子会顶格。
const BASE_REFERENCE: Record<Category, number> = { diet: 2000, exercise: 60, sleep: 8 };

export function referenceFor(cat: Category, goals: Goals): number {
  if (cat === "sleep" && goals.target_sleep_hours) return goals.target_sleep_hours;
  if (cat === "exercise" && goals.target_exercise_minutes) return goals.target_exercise_minutes;
  return BASE_REFERENCE[cat];
}

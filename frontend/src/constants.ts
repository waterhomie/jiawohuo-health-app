import { Activity, Moon, Utensils } from "lucide-react";
import type { Category } from "./api";
export { scaleMaxFor } from "./lib/chartScale";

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

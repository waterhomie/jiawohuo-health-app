import { Activity, Moon, Utensils } from "lucide-react";
import type { Category } from "./api";
export { scaleMaxFor } from "./lib/chartScale";

export const TABS = [
  { key: "diet", label: "饮食", title: "饮食记录", action: "记一餐", hint: "例如：午饭吃了米饭、鸡腿和青菜" },
  { key: "exercise", label: "运动", title: "运动记录", action: "记一次运动", hint: "例如：晚饭后在公园散步" },
  { key: "sleep", label: "睡眠", title: "睡眠记录", action: "记一晚睡眠", hint: "例如：夜里醒过一次" },
] as const satisfies readonly { key: Category; label: string; title: string; action: string; hint: string }[];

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

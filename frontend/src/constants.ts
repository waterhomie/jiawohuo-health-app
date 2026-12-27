import { Activity, Footprints, Moon, Scale, Utensils } from "lucide-react";
import type { Category } from "./api";
import diet from "./assets/diet.svg";
import exercise from "./assets/exercise.svg";
import sleep from "./assets/sleep.svg";

export const TABS = [
  { key: "diet", label: "饮食", action: "记一餐", image: diet, hint: "例如：午饭吃了米饭、鸡腿和青菜" },
  { key: "exercise", label: "运动", action: "记运动", image: exercise, hint: "例如：晚饭后在公园散步" },
  { key: "sleep", label: "睡眠", action: "记睡眠", image: sleep, hint: "例如：夜里醒过一次" },
] as const satisfies readonly { key: Category; label: string; action: string; image: string; hint: string }[];

export const ICONS = { diet: Utensils, exercise: Activity, steps: Footprints, sleep: Moon, weight: Scale } as const;

export const EXERCISE_KINDS = [
  { key: "run", label: "跑步", unit: "分钟" },
  { key: "walk", label: "步行", unit: "步" },
  { key: "other", label: "其他", unit: "分钟" },
] as const;

export const KIND_LABEL: Record<string, string> = {
  run: "跑步", walk: "步行", other: "其他运动", steps: "步数",
};

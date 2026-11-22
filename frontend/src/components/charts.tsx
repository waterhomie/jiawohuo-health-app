import { useState } from "react";
import type { Trend, TrendDay } from "../api";
import { cn } from "@/lib/utils";

function dayValue(day: TrendDay, unit: string) {
  return day.count > 0 ? `${day.total} ${unit} · ${day.count} 条记录` : "无记录";
}

function tooltipValue(day: TrendDay) {
  return day.count > 0 ? String(Number(day.total.toFixed(2))) : "无记录";
}

function tooltipPosition(index: number, length: number) {
  if (index === 0) return "left-0";
  if (index === length - 1) return "right-0";
  return "left-1/2 -translate-x-1/2";
}

const tooltipStyle =
  "pointer-events-none absolute top-1 z-30 w-max max-w-[180px] rounded-md border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-md";

/** 概览里的小柱：展示每天的记录量，支持鼠标悬停、键盘聚焦和触屏点击。 */
export function MiniBars({
  days,
  today,
  reference,
  unit,
}: {
  days: TrendDay[];
  today: string;
  reference: number;
  unit: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex h-6 flex-1 items-stretch gap-0.5">
      {days.map((d, index) => {
        const active = selected === d.date;
        return (
          <div key={d.date} className="group relative flex min-w-0 flex-1">
            <button
              type="button"
              aria-label={`${d.date}：${dayValue(d, unit)}${d.date === today ? "（今天）" : ""}`}
              aria-pressed={active}
              onClick={() => setSelected(active ? null : d.date)}
              className={cn(
                "relative flex-1 overflow-hidden rounded-sm p-0",
                d.date === today ? "bg-primary/10 ring-1 ring-inset ring-primary/40" : "bg-muted/60",
              )}
            >
              {d.count > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 bg-primary/70"
                  style={{ height: `${Math.min(100, Math.max(4, (d.total / reference) * 100))}%` }}
                />
              )}
            </button>
            <span
              role="tooltip"
              aria-hidden="true"
              className={cn(tooltipStyle, tooltipPosition(index, days.length), active ? "block" : "hidden group-hover:block group-focus-within:block")}
            >
              {tooltipValue(d)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 类别页里的大柱：带日期刻度，今天加重；触屏点击可固定/关闭数值提示。 */
export function TrendBars({
  trend,
  today,
  reference,
}: {
  trend: Trend;
  today: string;
  reference: number;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex h-24 items-stretch gap-1.5">
      {trend.days.map((d, index) => {
        const active = selected === d.date;
        return (
          <div key={d.date} className="group relative flex min-w-0 flex-1 flex-col gap-1">
            <button
              type="button"
              aria-label={`${d.date}：${dayValue(d, trend.unit)}${d.date === today ? "（今天）" : ""}`}
              aria-pressed={active}
              onClick={() => setSelected(active ? null : d.date)}
              className={cn(
                "relative min-h-0 flex-1 overflow-hidden rounded-sm p-0",
                d.date === today ? "bg-primary/10 ring-1 ring-inset ring-primary/40" : "bg-muted/60",
              )}
            >
              {d.count > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 rounded-sm bg-primary"
                  style={{ height: `${Math.min(100, Math.max(3, (d.total / reference) * 100))}%` }}
                />
              )}
            </button>
            <span
              aria-hidden="true"
              className={cn(
                "text-center text-[10px] tabular-nums",
                d.date === today ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {d.date.slice(8)}
            </span>
            <span
              role="tooltip"
              aria-hidden="true"
              className={cn(tooltipStyle, tooltipPosition(index, trend.days.length), active ? "block" : "hidden group-hover:block group-focus-within:block")}
            >
              {tooltipValue(d)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

import { useState } from "react";
import type { Category, Trend, TrendDay } from "../api";
import { barHeightPercent, exceedsScale } from "@/lib/chartScale";
import { cn } from "@/lib/utils";

function dayValue(day: TrendDay, unit: string, scaleMax: number) {
  if (day.count === 0) return "无记录";
  const overflow = exceedsScale(day.total, scaleMax) ? " · 超出图表刻度" : "";
  return `${day.total} ${unit} · ${day.count} 条记录${overflow}`;
}

function tooltipValue(day: TrendDay, scaleMax: number) {
  if (day.count === 0) return "无记录";
  const value = String(Number(day.total.toFixed(2)));
  return exceedsScale(day.total, scaleMax) ? `${value}（超出图表刻度）` : value;
}

function tooltipPosition(index: number, length: number) {
  if (index === 0) return "left-0";
  if (index === length - 1) return "right-0";
  return "left-1/2 -translate-x-1/2";
}

const tooltipStyle =
  "pointer-events-none absolute top-1 z-30 w-max max-w-[180px] rounded-md border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-md";

/** 概览里的小柱：按固定刻度展示每天的记录量，支持悬停、键盘聚焦和触屏点击。 */
export function MiniBars({
  days,
  today,
  scaleMax,
  unit,
  category,
  activeKey,
  onHoveredKeyChange,
}: {
  days: TrendDay[];
  today: string;
  scaleMax: number;
  unit: string;
  category: Category;
  activeKey: string | null;
  onHoveredKeyChange: (key: string | null) => void;
}) {
  return (
    <div className="flex h-6 flex-1 items-stretch gap-0.5">
      {days.map((d, index) => {
        const key = `${category}:${unit}:${d.date}`;
        const active = activeKey === key;
        return (
          <div key={d.date} className="relative flex min-w-0 max-w-4 flex-1">
            <button
              type="button"
              aria-label={`${d.date}：${dayValue(d, unit, scaleMax)}${d.date === today ? "（今天）" : ""}`}
              onPointerEnter={() => onHoveredKeyChange(key)}
              onPointerLeave={() => onHoveredKeyChange(null)}
              onPointerUp={(event) => {
                if (event.pointerType === "touch") onHoveredKeyChange(null);
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) onHoveredKeyChange(key);
              }}
              onBlur={() => onHoveredKeyChange(null)}
              className={cn(
                "relative flex-1 overflow-hidden rounded-sm p-0",
                d.date === today ? "bg-primary/10 ring-1 ring-inset ring-primary/40" : "bg-muted/60",
              )}
            >
              {d.count > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 bg-primary/70"
                  style={{ height: `${barHeightPercent(d.total, scaleMax, 4)}%` }}
                />
              )}
            </button>
            <span
              role="tooltip"
              aria-hidden="true"
              className={cn(tooltipStyle, tooltipPosition(index, days.length), active ? "block" : "hidden")}
            >
              {tooltipValue(d, scaleMax)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 类别页里的大柱：从零基线按稳定刻度比较每日总量。 */
export function TrendBars({
  trend,
  today,
  scaleMax,
}: {
  trend: Trend;
  today: string;
  scaleMax: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <span className="text-xs text-muted-foreground">每日 {trend.unit} · 纵轴 0–{scaleMax} {trend.unit}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{trend.recorded_days}/{trend.days.length} 天有记录</span>
      </div>
      <div className="grid h-24 grid-rows-[minmax(0,1fr)_auto] gap-y-1">
      <div className="relative flex min-h-0 items-stretch gap-1.5">
        {trend.days.map((d, index) => {
          const active = hovered === d.date;
          const overScale = d.count > 0 && exceedsScale(d.total, scaleMax);
          return (
            <div key={d.date} className="relative min-w-0 flex-1">
              <button
                type="button"
                aria-label={`${d.date}：${dayValue(d, trend.unit, scaleMax)}${d.date === today ? "（今天）" : ""}`}
                onPointerEnter={() => setHovered(d.date)}
                onPointerLeave={() => setHovered(null)}
                onPointerUp={(event) => {
                  if (event.pointerType === "touch") setHovered(null);
                }}
                onFocus={(event) => {
                  if (event.currentTarget.matches(":focus-visible")) setHovered(d.date);
                }}
                onBlur={() => setHovered(null)}
                className={cn(
                  "relative h-full w-full overflow-hidden rounded-sm p-0",
                  d.date === today ? "bg-primary/10 ring-1 ring-inset ring-primary/40" : "bg-muted/60",
                )}
              >
                {d.count > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 rounded-sm bg-primary"
                    style={{ height: `${barHeightPercent(d.total, scaleMax, 3)}%` }}
                  />
                )}
                {overScale && (
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 z-10 text-center text-xs font-semibold text-primary-foreground">
                    ↑
                  </span>
                )}
              </button>
              <span
                role="tooltip"
                aria-hidden="true"
                className={cn(tooltipStyle, tooltipPosition(index, trend.days.length), active ? "block" : "hidden")}
              >
                {tooltipValue(d, scaleMax)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5">
        {trend.days.map((d) => (
          <span
            key={d.date}
            aria-hidden="true"
            className={cn(
              "min-w-0 flex-1 text-center text-[10px] tabular-nums",
              d.date === today ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {d.date.slice(8)}
          </span>
        ))}
      </div>
      </div>
    </div>
  );
}

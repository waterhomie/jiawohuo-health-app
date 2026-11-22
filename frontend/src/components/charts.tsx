import { useState } from "react";
import type { Category, Trend, TrendDay } from "../api";
import { barHeightPercent, exceedsScale, goalLinePercent } from "@/lib/chartScale";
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
  selectedKey,
  onSelectedKeyChange,
  onHoveredKeyChange,
}: {
  days: TrendDay[];
  today: string;
  scaleMax: number;
  unit: string;
  category: Category;
  activeKey: string | null;
  selectedKey: string | null;
  onSelectedKeyChange: (key: string | null) => void;
  onHoveredKeyChange: (key: string | null) => void;
}) {
  return (
    <div className="flex h-6 flex-1 items-stretch gap-0.5">
      {days.map((d, index) => {
        const key = `${category}:${d.date}`;
        const selected = selectedKey === key;
        const active = activeKey === key;
        return (
          <div key={d.date} className="relative flex min-w-0 flex-1">
            <button
              type="button"
              aria-label={`${d.date}：${dayValue(d, unit, scaleMax)}${d.date === today ? "（今天）" : ""}`}
              aria-pressed={selected}
              onPointerEnter={() => onHoveredKeyChange(key)}
              onPointerLeave={() => onHoveredKeyChange(null)}
              onFocus={() => onHoveredKeyChange(key)}
              onBlur={() => onHoveredKeyChange(null)}
              onClick={() => onSelectedKeyChange(selected ? null : key)}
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

/** 类别页里的大柱：从零基线按稳定刻度比较每日总量；睡眠目标独立显示为参考线。 */
export function TrendBars({
  trend,
  today,
  scaleMax,
  goal = null,
}: {
  trend: Trend;
  today: string;
  scaleMax: number;
  goal?: number | null;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const goalPosition = goalLinePercent(goal, scaleMax);

  return (
    <div className="grid h-24 grid-rows-[minmax(0,1fr)_auto] gap-y-1">
      <div className="relative flex min-h-0 items-stretch gap-1.5">
        {trend.days.map((d, index) => {
          const active = selected === d.date;
          const overScale = d.count > 0 && exceedsScale(d.total, scaleMax);
          return (
            <div key={d.date} className="group relative min-w-0 flex-1">
              <button
                type="button"
                aria-label={`${d.date}：${dayValue(d, trend.unit, scaleMax)}${d.date === today ? "（今天）" : ""}`}
                aria-pressed={active}
                onClick={() => setSelected(active ? null : d.date)}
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
                className={cn(tooltipStyle, tooltipPosition(index, trend.days.length), active ? "block" : "hidden group-hover:block group-focus-within:block")}
              >
                {tooltipValue(d, scaleMax)}
              </span>
            </div>
          );
        })}
        {goalPosition != null && (
          <span
            aria-hidden="true"
            data-chart-goal-line
            className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-background"
            style={{ bottom: `${goalPosition}%` }}
          />
        )}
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
  );
}

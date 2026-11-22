import { useState } from "react";
import type { TrendDay } from "@/api";
import { weightChartGeometry } from "@/lib/weightTrend";

/** Dated body-mass line; hover/focus and a table expose every value. */
export function WeightLineChart({ days }: { days: TrendDay[] }) {
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const geometry = weightChartGeometry(days);
  const active = geometry.points.find((point) => point.date === activeDate);
  const width = 360;
  const height = 150;
  const left = 42;
  const right = width - 10;
  const bottom = height - 24;
  const xForIndex = (index: number) => left + (days.length <= 1 ? 0.5 : index / (days.length - 1)) * (right - left);
  const xLabels = [...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])]
    .filter((index) => index >= 0 && index < days.length);

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>体重（kg）</span>
        <span aria-live="polite" className="tabular-nums">
          {active ? `${active.date} · ${active.value.toFixed(1)} kg` : "每日最新测量"}
        </span>
      </div>
      {geometry.points.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">这个时间段还没有体重记录。</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full overflow-visible" role="group" aria-label="所选周期的体重变化折线图，缺失日期不按零计算">
            {geometry.ticks.map((tick) => (
              <g key={tick.value}>
                <line x1={left} x2={right} y1={tick.y} y2={tick.y} stroke="var(--border)" strokeWidth="1" />
                <text x={left - 6} y={tick.y + 3} textAnchor="end" className="fill-muted-foreground text-[9px]">{tick.value.toFixed(1)}</text>
              </g>
            ))}
            {geometry.points.length > 1 && <path d={geometry.path} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
            {geometry.points.map((point) => (
              <g key={point.date}>
                {activeDate === point.date && <line x1={point.x} x2={point.x} y1="8" y2={bottom} stroke="var(--border)" strokeWidth="1" />}
                <circle cx={point.x} cy={point.y} r="4" fill="var(--primary)" stroke="var(--card)" strokeWidth="2" aria-hidden="true" />
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="12"
                  fill="transparent"
                  role="button"
                  tabIndex={0}
                  aria-label={`${point.date}：${point.value.toFixed(1)} kg`}
                  onPointerEnter={() => setActiveDate(point.date)}
                  onPointerLeave={(event) => { if (event.pointerType !== "touch") setActiveDate(null); }}
                  onPointerUp={(event) => { if (event.pointerType === "touch") setActiveDate(point.date); }}
                  onFocus={() => setActiveDate(point.date)}
                  onBlur={() => setActiveDate(null)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setActiveDate(point.date);
                    }
                  }}
                  onClick={() => setActiveDate(point.date)}
                  className="cursor-pointer outline-none focus-visible:stroke-[var(--ring)] focus-visible:stroke-[3px]"
                />
              </g>
            ))}
            {xLabels.map((index) => (
              <text key={index} x={xForIndex(index)} y={height - 5} textAnchor={index === 0 ? "start" : index === days.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-[9px]">
                {days[index].date.slice(5)}
              </text>
            ))}
          </svg>
          <details className="border-t pt-2 text-xs">
            <summary className="cursor-pointer text-muted-foreground">查看每日体重数据</summary>
            <div className="mt-2 max-h-48 overflow-y-auto">
              <table className="w-full text-left">
                <caption className="sr-only">每日体重（kg），显示当天最新测量</caption>
                <thead><tr><th scope="col" className="py-1 font-medium">日期</th><th scope="col" className="py-1 text-right font-medium">最新体重</th></tr></thead>
                <tbody>{days.map((day) => (
                  <tr key={day.date} className="border-t">
                    <th scope="row" className="py-1 font-normal text-muted-foreground">{day.date}</th>
                    <td className="py-1 text-right tabular-nums">{day.count ? `${day.total.toFixed(1)} kg` : "无记录"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

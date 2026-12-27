import { useId, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Trend, TrendDay } from "@/api";
import { chartGeometry } from "@/lib/chartScale";
import { dayLabel, dayStats, formatValue, names, shortDate, units, weekday, type Metric } from "@/lib/metrics";

export function TrendChart({ days, metric, goal = null, compact = false, onOpen }: {
  days: TrendDay[];
  metric: Metric;
  goal?: number | null;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const fillId = useId();
  const [active, setActive] = useState<string | null>(null);
  const geometry = chartGeometry(days, metric, goal, compact);
  if (!geometry) return <p className="journal-empty">这段时间没有{names[metric]}数值</p>;
  const { left, right, top, bottom, ticks, points, segments, line, goalY } = geometry;
  const selected = points.find((p) => p.date === active);
  const width = 324;
  const count = points.length;
  const labels = Math.min(count, count > 7 ? 6 : 7);
  const indices = new Set(Array.from({ length: labels }, (_, i) => Math.round(i * (count - 1) / Math.max(1, labels - 1))));
  const barWidth = Math.min(compact ? 17 : 25, (right - left) / count * 0.7);
  const label = (d: TrendDay) => d.count ? formatValue(d.total, metric) : "无记录";
  return <div className="trend-chart" role="group" aria-label={`${names[metric]}（${units[metric]}）${line ? "折线图" : "柱状图"}`}>
    <svg viewBox={`0 0 ${width} ${bottom + 26}`} aria-hidden="true">
      <defs><linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--plot-bar)" stopOpacity=".2" /><stop offset="1" stopColor="var(--plot-bar)" stopOpacity="0" />
      </linearGradient></defs>
      {ticks.map((tick) => <g key={tick.value}>
        <line x1={left} x2={right} y1={tick.y} y2={tick.y} stroke="var(--border)" />
        <text x={width - 1} textAnchor="end" y={tick.y + 4}>{Number(tick.value.toFixed(2))}{metric === "sleep" && " h"}</text>
      </g>)}
      {goalY != null && <line x1={left} x2={right} y1={goalY} y2={goalY} stroke="var(--plot-guide)" strokeWidth="1.25" strokeDasharray="4 4" />}
      {line && segments.map((segment, i) => {
        const path = `M${segment.map((p) => `${p.x},${p.y}`).join("L")}`;
        return <g key={i}>
          {metric === "sleep" && <path d={`${path}V${bottom}H${segment[0].x}Z`} fill={`url(#${fillId})`} />}
          <path d={path} fill="none" stroke="var(--plot-line)" strokeWidth="2.2" strokeLinejoin="round" />
        </g>;
      })}
      {selected && <line x1={selected.x} x2={selected.x} y1={top} y2={bottom} stroke="var(--plot-guide)" strokeDasharray="2 2" />}
      {points.map((p, i) => {
        const last = i === count - 1;
        const hot = selected === p;
        const h = p.y == null ? 0 : bottom - p.y;
        const r = Math.min(4, barWidth / 2, h);
        const mark = hot || last ? "var(--plot-strong)" : "var(--plot-bar)";
        return <g key={p.date}>
          {p.y != null && (line ? <>
            {(last || hot) && <circle cx={p.x} cy={p.y} r="9" fill="var(--plot-bar)" opacity=".23" />}
            <circle cx={p.x} cy={p.y} r={hot || last ? 4.8 : count > 14 ? 2.5 : 3.8} strokeWidth="1.7" stroke="var(--plot-line)"
              fill={goalY != null && goal != null && p.total < goal ? "var(--card)" : "var(--plot-line)"} />
          </> : h === 0 ? <circle cx={p.x} cy={bottom} r="2.5" fill={mark} /> :
            <path fill={mark} d={`M${p.x - barWidth / 2},${bottom}v${r - h}q0,${-r} ${r},${-r}h${barWidth - r * 2}q${r},0 ${r},${r}V${bottom}Z`} />)}
          {indices.has(i) && <text x={p.x} y={bottom + 20} textAnchor="middle" className={last ? "latest" : ""}>
            {count > 7 ? `${Number(p.date.slice(-2))}日` : weekday(p.date)}
          </text>}
        </g>;
      })}
    </svg>
    <div className="chart-hit-area" style={{ left: `${left / width * 100}%`, width: `${(right - left) / width * 100}%` }}>
      {points.map((p, i) => {
        const start = i ? (points[i - 1].x + p.x) / 2 : left;
        const end = i === count - 1 ? right : (points[i + 1].x + p.x) / 2;
        return <button key={p.date} type="button" aria-label={`${p.date} ${label(p)}`} aria-haspopup={onOpen ? "dialog" : undefined}
          style={{ width: `${(end - start) / (right - left) * 100}%` }}
          onPointerEnter={() => setActive(p.date)} onPointerDown={() => setActive(p.date)} onPointerLeave={() => setActive(null)}
          onPointerUp={(event) => { if (event.pointerType !== "mouse") setActive(null); }} onPointerCancel={() => setActive(null)}
          onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setActive(p.date); }} onBlur={() => setActive(null)}
          onKeyDown={(event) => { if (event.key === "Escape") setActive(null); }}
          onClick={(event) => {
            if (onOpen) { setActive(null); onOpen(); }
            else if (!event.detail) setActive(p.date);
          }} />;
      })}
    </div>
    {selected && <div className="chart-tip" role="tooltip" style={{ top: !compact && selected.y != null && selected.y < bottom / 2 ? "52%" : "0", left: `clamp(4.4rem, ${selected.x / width * 100}%, ${right / width * 100}% - 4.4rem)` }}>
      {dayLabel(selected.date)} · {weekday(selected.date)}<strong>{label(selected)}</strong>
    </div>}
  </div>;
}

export function TrendPreview({ trend, metric, goal, onMetricChange, onOpen }: {
  trend: Trend;
  metric: Metric;
  goal: number | null;
  onMetricChange?: (metric: "exercise" | "steps") => void;
  onOpen: (metric: Metric) => void;
}) {
  const { days } = trend;
  const stats = dayStats(days);
  const dates = `${shortDate(days[0].date)} – ${shortDate(days.at(-1)!.date)}`;
  const heading = useRef<HTMLButtonElement>(null);
  function open() {
    // Return focus to the summary, not a data point that would reopen its tooltip.
    heading.current?.focus({ preventScroll: true });
    onOpen(metric);
  }
  return <section className="journal-panel trend-preview" aria-label={`近 7 天${names[metric]}趋势`}>
    <div className="preview-heading">
      <button ref={heading} className="preview-open" onClick={open} aria-haspopup="dialog">
        <span className="preview-summary">{stats ? <>近 7 天{stats.count === days.length ? "均值" : "记录日均"} <strong>{formatValue(stats.mean, metric)}</strong></> : "近 7 天暂无数值"}</span>
        {!onMetricChange && <span className="preview-dates">{dates}</span>}<ChevronRight />
      </button>
      {onMetricChange && <div className="journal-segment" role="group" aria-label="运动趋势指标">
        <button aria-pressed={metric === "exercise"} onClick={() => onMetricChange("exercise")}>时长</button>
        <button aria-pressed={metric === "steps"} onClick={() => onMetricChange("steps")}>步数</button>
      </div>}
    </div>
    {stats && <TrendChart key={metric} days={days} metric={metric} goal={goal} compact onOpen={open} />}
  </section>;
}

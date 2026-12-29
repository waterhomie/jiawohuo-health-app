import { ChevronRight } from "lucide-react";
import type { Category, HealthRecord, TrendDay } from "@/api";
import { MetricIcon } from "@/components/MetricIcon";
import { TABS } from "@/constants";
import { amount, dailyMetric, duration, metrics, names, units, type Metric } from "@/lib/metrics";

export function MetricValue({ value, metric }: { value: number | null; metric: Metric }) {
  if (value == null) return <span className="metric-value missing" aria-label="无数值">—</span>;
  const time = duration(value);
  return <span className="metric-value">
    {metric === "sleep" ? <>{time.hours}<small>小时</small>{String(time.minutes).padStart(2, "0")}<small>分</small></> :
      <>{amount(value, metric)}<small>{units[metric]}</small></>}
  </span>;
}

function description(metric: Metric, rows: HealthRecord[], last?: HealthRecord) {
  if (!rows.length) return metric === "exercise" ? "暂无计时记录" : "暂无记录";
  if (!last) return `${rows.length} 条记录 · 未填数值`;
  if (metric === "weight") return `最新 · ${last.occurred_at.slice(11, 16)}`;
  if (metric === "steps") return "全天累计";
  if (metric === "sleep") {
    if (rows.length > 1) return `${rows.length} 段睡眠`;
    return last.start_at && last.end_at ? `${last.start_at.slice(11, 16)} – ${last.end_at.slice(11, 16)}` : "按醒来日统计";
  }
  if (metric === "exercise") {
    const measured = rows.filter((r) => r.value != null).length;
    return measured === rows.length ? `${rows.length} 次计时活动` : `${measured} 次计时 · ${rows.length - measured} 次未填时长`;
  }
  const status = rows.some((r) => r.value == null) ? "部分未计入" : rows.some((r) => r.estimated) ? "含估算" : "";
  return `${rows.length} 条记录${status ? ` · ${status}` : ""}`;
}

export function OverviewPanel({ records, isToday, onTrend, onCategory }: {
  records: HealthRecord[];
  isToday: boolean;
  onTrend: (metric: Metric) => void;
  onCategory: (category: Category) => void;
}) {
  return <section aria-labelledby="overview-title">
    <div className="journal-section-heading">
      <h2 id="overview-title">{isToday ? "今日" : "当日"}概览</h2>
      <button onClick={() => onTrend("sleep")}>本周趋势<ChevronRight /></button>
    </div>
    <div className="journal-overview-data journal-panel">
      {metrics.map((metric) => {
        const { rows, total, last } = dailyMetric(records, metric);
        const label = metric === "sleep" && isToday && rows.length === 1 && last?.start_at && last.start_at.slice(0, 10) !== last.occurred_at.slice(0, 10)
          ? "昨夜睡眠" : metric === "exercise" ? "计时运动" : names[metric];
        return <button key={metric} data-category={metric} className="journal-row"
          onClick={() => metric === "weight" || metric === "steps" ? onTrend(metric) : onCategory(metric)}>
          <span className="metric-icon"><MetricIcon metric={metric} /></span>
          <span className="row-label"><strong>{label}</strong><small>{description(metric, rows, last)}</small></span>
          <MetricValue value={total} metric={metric} />
          <ChevronRight aria-hidden="true" />
        </button>;
      })}
    </div>
  </section>;
}

export function CategoryHero({ category, records, isToday, sleepDays, onTrend }: {
  category: Category;
  records: HealthRecord[];
  isToday: boolean;
  sleepDays?: TrendDay[];
  onTrend: () => void;
}) {
  const { rows, total, last } = dailyMetric(records, category);
  const caption = { diet: "已记热量", exercise: "计时运动", sleep: "睡眠时长" }[category];
  const previous = sleepDays?.at(-2);
  let detail = description(category, rows, last);
  if (previous?.count && total != null) {
    const difference = Math.round(total * 60) - Math.round(previous.total * 60);
    detail = difference === 0 ? "与前一天持平" : `比前一天${difference > 0 ? "多" : "少"} ${Math.abs(difference)} 分钟`;
  }
  return <section className="category-hero">
    <div>
      <div><h2>{isToday ? "今日" : "当日"}{caption}</h2><MetricValue metric={category} value={total} /></div>
      <img src={TABS.find((t) => t.key === category)!.image} alt="" />
    </div>
    <div><span>{detail}</span><button onClick={onTrend}>本周趋势<ChevronRight /></button></div>
  </section>;
}

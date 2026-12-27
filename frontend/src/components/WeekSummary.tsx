import type { TrendDay } from "@/api";
import { dayStats, formatValue, type Metric } from "@/lib/metrics";

export function WeekSummary({ days, metric, period }: { days: TrendDay[]; metric: Metric; period: string }) {
  const stats = dayStats(days);
  if (!stats) return null;
  const entries = metric === "sleep" ? ["日均睡眠", "单日最长", "单日最短"] : ["记录日均", "单日最高", "单日最低"];
  return <section>
    <div className="journal-section-heading"><h2>{period}小结</h2><small>按有数值的 {stats.count} 天计算</small></div>
    <dl className="journal-panel summary-list">
      {[stats.mean, stats.max, stats.min].map((n, i) => <div key={entries[i]}>
        <dt>{entries[i]}</dt><dd>{formatValue(n, metric)}</dd>
      </div>)}
    </dl>
  </section>;
}

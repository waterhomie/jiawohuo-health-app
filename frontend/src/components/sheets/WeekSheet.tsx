import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, List } from "lucide-react";
import { type Category, type Goals, type HealthRecord, type ModelConfig, type Trend, type TrendDay, errorMessage, listRecords, trends, weightRecords } from "@/api";
import { MetricIcon } from "@/components/MetricIcon";
import { dayLabel, dayStats, formatValue, metrics, names, shortDate, units, weekday, type Metric } from "@/lib/metrics";
import { overviewDateWindow, type OverviewPeriod } from "@/lib/overviewPeriod";
import { weightTrendDays } from "@/lib/weightTrend";
import { AdvicePanel } from "../AdviceCard";
import { TrendChart } from "../charts";
import { ErrorNotice, LoadingState } from "../Feedback";
import { MetricValue } from "../OverviewPanel";
import { RecordItem } from "../RecordItem";
import { WeekSummary } from "../WeekSummary";
import { WeightSummary } from "../WeightLineChart";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";

const periods = { week: "本周", month: "本月", recent: "近 7 天" };
type Data = { days: TrendDay[]; weights?: HealthRecord[]; steps?: HealthRecord[]; rhythm?: Trend["rhythm"] };

export function TrendSheet({ initial, date, goals, revision, model, onModelChange, onClose, onView, onAddWeight, onEdit, onDeleted }: {
  initial: { metric: Metric; period: OverviewPeriod };
  date: string;
  goals: Goals;
  revision: number;
  model: ModelConfig | null;
  onModelChange: (config: ModelConfig) => void;
  onClose: () => void;
  onView: (category: Category, date: string) => void;
  onAddWeight: () => void;
  onEdit: (record: HealthRecord) => void;
  onDeleted: () => void;
}) {
  const [metric, setMetric] = useState(initial.metric);
  const [period, setPeriod] = useState(initial.period);
  const [daily, setDaily] = useState(false);
  const [result, setResult] = useState<{ key: string; data?: Data; error?: string }>();
  const [retry, setRetry] = useState(0);
  const key = `${metric}/${period}/${date}`;
  const state = result?.key === key ? result : null;
  const data = state?.data;
  const category = metric === "steps" ? "exercise" : metric === "weight" ? "diet" : metric;
  const range = overviewDateWindow(date, period);
  const stats = data && dayStats(data.days);
  const latest = data?.days.filter((d) => d.count > 0).at(-1);
  const goal = metric === "sleep" ? goals.target_sleep_hours : metric === "exercise" ? goals.target_exercise_minutes : null;
  const title = metric === "weight" ? "最近体重" : metric === "sleep" ? "最近睡眠" : `${metric === "exercise" ? "计时运动" : names[metric]}合计`;
  const value = metric === "weight" || metric === "sleep" ? latest?.total : stats?.total;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const window = overviewDateWindow(date, period);
        let next: Data;
        if (metric === "weight") {
          const weights = await weightRecords(window.days, date);
          next = { weights, days: weightTrendDays(weights, window) };
        } else if (metric === "steps") {
          const [steps, records] = await Promise.all([trends("exercise", window.days, date, "步"), listRecords("exercise", date)]);
          next = { days: steps.days, steps: records.filter((r) => r.unit === "步").reverse() };
        } else {
          next = await trends(category, window.days, date, units[metric]);
        }
        if (active) setResult({ key, data: next });
      } catch (e) {
        if (active) setResult({ key, error: errorMessage(e) });
      }
    }
    void load();
    return () => { active = false; };
  }, [category, date, period, metric, key, revision, retry]);

  return <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
    <SheetContent side="bottom" className="journal-sheet trend-sheet" showCloseButton={false}>
      <header className="trend-heading">
        <button onClick={() => daily ? setDaily(false) : onClose()}><ChevronLeft />返回</button>
        <SheetTitle>{daily ? "逐日明细" : "健康趋势"}</SheetTitle>
        <button onClick={() => setDaily(!daily)}><List />{daily ? "图表" : "逐日"}</button>
      </header>
      <div className="journal-segment" role="group" aria-label="趋势指标">
        {metrics.map((m) => <button key={m} aria-pressed={m === metric} onClick={() => setMetric(m)}>{names[m]}</button>)}
      </div>
      <section className="journal-panel trend-main" data-category={metric}>
        <div className="trend-switch">
          <strong><MetricIcon metric={metric} />{daily ? names[metric] : title}</strong>
          <div className="journal-segment" role="group" aria-label="趋势时间范围">
            {(["week", "month", "recent"] as const).map((p) => <button key={p} aria-pressed={p === period} onClick={() => setPeriod(p)}>{periods[p]}</button>)}
          </div>
        </div>
        {!state && <LoadingState label="正在读取趋势…" />}
        <ErrorNotice message={state?.error} onRetry={() => setRetry((n) => n + 1)} />
        {data && (daily ? <table className="day-table">
          <caption>{range.start} 至 {range.end} · {metric === "weight" ? "每日最后一次测量" : "按日合计"}</caption>
          <thead><tr><th scope="col">日期</th><th scope="col">{names[metric]}（{units[metric]}）</th></tr></thead>
          <tbody>{data.days.map((day) => <tr key={day.date}>
            <th scope="row">{dayLabel(day.date)} · {weekday(day.date)}</th>
            <td>{day.count ? formatValue(day.total, metric) : "无记录"}</td>
          </tr>)}</tbody>
        </table> : <>
          <div className="trend-value">
            <MetricValue metric={metric} value={value ?? null} />
            <small>{shortDate(range.start)} – {shortDate(range.end)}</small>
          </div>
          <TrendChart key={key} days={data.days} metric={metric} goal={goal} />
          {stats && <div className="plot-caption">
            {metric === "weight" ? `${stats.count} 天有测量，取每天最后一次读数` : goal != null ?
              `${stats.count} 天中有 ${data.days.filter((d) => d.count && d.total >= goal).length} 天达到 ${goal} ${units[metric]}目标` :
              `${stats.count} / ${data.days.length} 天有数值，缺失日期留空`}
            {latest && (metric === "sleep" || metric === "weight") && latest.date !== date && ` · 最近 ${shortDate(latest.date)}`}
          </div>}
        </>)}
      </section>
      {data && !daily && (data.weights ?
        <WeightSummary weights={data.weights} date={date} period={periods[period]} goal={goals.target_weight_kg} onAddWeight={onAddWeight} onEdit={onEdit} onDeleted={onDeleted} /> :
        <>
          <WeekSummary metric={metric} days={data.days} period={periods[period]} />
          {!!data.steps?.length && <section>
            <div className="journal-section-heading"><h2>{dayLabel(date)}的步数记录</h2></div>
            <div className="journal-panel journal-records">
              {data.steps.map((r) => <RecordItem key={r.id} record={r} onEdit={onEdit} onDeleted={onDeleted} />)}
            </div>
          </section>}
          <div className="action-pair">
            <button onClick={() => onView(category, date)}>{names[category]}记录<ChevronRight /></button>
            <AdvicePanel key={`${key}/${revision}`} category={category} date={date} period={period} compact model={model} onModelChange={onModelChange} />
          </div>
          <div className="trend-notes">
            {metric === "sleep" && <p>按醒来日累计时长，另一次短睡不计入平均作息。{goal != null && "虚线是你的睡眠目标，空心点低于目标。"}</p>}
            {data.rhythm && data.rhythm.samples > 0 && <p>平均 {data.rhythm.avg_bedtime} 入睡 · {data.rhythm.avg_wake} 醒来</p>}
            {metric === "exercise" && <p>只统计时长，步数单独展示。</p>}
            {metric === "diet" && <p>只统计有热量数值的记录，可能包含估算。</p>}
          </div>
        </>)}
    </SheetContent>
  </Sheet>;
}

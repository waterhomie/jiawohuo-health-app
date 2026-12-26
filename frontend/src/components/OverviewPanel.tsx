import { useState } from "react";
import { ChartNoAxesCombined, ChevronRight, Plus, Sparkles } from "lucide-react";
import { stepScaleMax } from "@/lib/chartScale";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/Feedback";
import { RecordItem } from "@/components/RecordItem";
import type { Category, Goals, HealthRecord, Overview } from "@/api";
import { ICONS, TABS, scaleMaxFor } from "@/constants";
import type { OverviewPeriod } from "@/lib/overviewPeriod";
import { weightPeriodSummary, overviewDateWindow } from "@/lib/overviewPeriod";
import { weightTrendDays } from "@/lib/weightTrend";
import { WeightLineChart } from "@/components/WeightLineChart";
import { MiniBars } from "@/components/charts";

export function OverviewPanel({
  period,
  onPeriodChange,
  summary,
  weights,
  loading,
  goals,
  selectedDate,
  confirmingDelete,
  onEditWeight,
  onDeleteWeight,
  onCancelDelete,
  deleting,
  deleteError,
  onAddWeight,
  onOpenCategory,
  onImport,
}: {
  period: OverviewPeriod;
  onPeriodChange: (period: OverviewPeriod) => void;
  summary: Overview | null;
  weights: HealthRecord[];
  loading: boolean;
  goals: Goals;
  selectedDate: string;
  confirmingDelete: string | null;
  onEditWeight: (record: HealthRecord) => void;
  onDeleteWeight: (record: HealthRecord) => void;
  onCancelDelete: () => void;
  deleting: boolean;
  deleteError: string;
  onAddWeight: () => void;
  onOpenCategory: (category: Category) => void;
  onImport: () => void;
}) {
  const [hoveredBar, setHoveredBar] = useState<string | null>(null);
  const weightSummary = weightPeriodSummary(weights);
  const firstWeight = weightSummary.first;
  const lastWeight = weightSummary.last;
  const weightChange = weightSummary.change;
  const weightDays = weightTrendDays(weights, overviewDateWindow(selectedDate, period));
  const hasRecords = summary && TABS.some((tab) => summary.categories[tab.key].recorded_days > 0);

  return (
    <div className="journal-overview">
      <section aria-labelledby="overview-trends">
        <div className="journal-section-heading">
          <div>
            <h2 id="overview-trends">记录概览</h2>
            {summary && <span className="journal-period-range">{summary.start} 至 {summary.end}</span>}
          </div>
          <div className="journal-segment" role="group" aria-label="概览时间范围">
            {([["week", "本周"], ["month", "本月"]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={period === key} onClick={() => onPeriodChange(key)}>{label}</button>
            ))}
          </div>
        </div>
        {loading ? <LoadingState label="正在读取概览…" /> : summary && (
          hasRecords ? (
            <div className="journal-overview-data">
              {TABS.filter((tab) => summary.categories[tab.key].recorded_days > 0).map((tab) => {
                const Icon = ICONS[tab.key];
                const data = summary.categories[tab.key];
                const series = tab.key === "exercise" && summary.extra_steps ? [data, summary.extra_steps] : [data];
                const hasRecent = series.some((item) => item.days.slice(-7).some((day) => day.count > 0));
                return (
                  <div key={tab.key} data-category={tab.key}>
                    <button className="grid gap-1 text-left" type="button" onClick={() => onOpenCategory(tab.key)}>
                      <span className="journal-overview-link">
                        <span className="journal-quick-icon"><Icon className="size-4" aria-hidden="true" /></span>
                        <strong>{tab.label}</strong>
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs text-muted-foreground">{data.all_recorded_days} 天有记录</span>
                      {hasRecent && <span className="flex items-center gap-1 text-xs text-primary"><Sparkles className="size-3.5" aria-hidden="true" />AI 解读</span>}
                    </button>
                    <div className="min-w-0 space-y-2">
                      {series.map((item) => {
                        const values = item.days.map((day) => day.total);
                        const max = item.unit === "步" ? stepScaleMax(values) : scaleMaxFor(tab.key, goals, values);
                        return (
                          <div key={item.unit} className="space-y-1">
                            <MiniBars days={item.days} today={selectedDate} scaleMax={max} unit={item.unit}
                              category={tab.key} activeKey={hoveredBar} onHoveredKeyChange={setHoveredBar} />
                            <p>{item.total.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} {item.unit}{series.length > 1 && ` · ${item.recorded_days} 天`}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="journal-overview-empty">
              <span className="journal-quick-icon"><ChartNoAxesCombined className="size-5" aria-hidden="true" /></span>
              <h3>这段时间还没有记录</h3>
              <Button variant="outline" className="journal-utility" onClick={onImport}>导入记录</Button>
            </div>
          )
        )}
      </section>
      {!loading && <section aria-labelledby="overview-weight">
        <div className="journal-section-heading">
          <h2 id="overview-weight">体重记录</h2>
          {firstWeight && <Button variant="outline" className="journal-utility" onClick={onAddWeight}><Plus />记录体重</Button>}
        </div>
        {!firstWeight ? (
          <div className="journal-overview-empty">
            <h3>这段时间还没有体重记录</h3>
            <Button variant="outline" className="journal-utility" onClick={onAddWeight}><Plus />记录体重</Button>
          </div>
        ) : (
          <div className="journal-panel space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">最早记录</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{firstWeight?.value?.toFixed(1)} kg</p>
                  <p className="text-xs text-muted-foreground">{firstWeight?.occurred_at.slice(0, 10)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">最近记录</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{lastWeight?.value?.toFixed(1)} kg</p>
                  <p className="text-xs text-muted-foreground">{lastWeight?.occurred_at.slice(0, 10)}</p>
                </div>
              </div>
              <WeightLineChart days={weightDays} />
              {weightChange != null && (
                <p className="border-t pt-3 text-sm">
                  期间变化 <span className="font-medium tabular-nums">{weightChange > 0 ? "+" : ""}{weightChange.toFixed(1)} kg</span>
                  {goals.target_weight_kg != null && <span className="text-xs text-muted-foreground"> · 目标 {goals.target_weight_kg} kg</span>}
                </p>
              )}
          </div>
        )}
        {weights.slice(0, 5).map((record) => (
          <RecordItem
            key={record.id}
            record={record}
            confirming={confirmingDelete === record.id}
            onEdit={() => onEditWeight(record)}
            onDelete={() => onDeleteWeight(record)}
            onCancelDelete={onCancelDelete}
            deleting={deleting}
            deleteError={deleteError}
          />
        ))}
      </section>}
    </div>
  );
}

import { useState } from "react";
import { Card } from "@/components/ui/card";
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
}) {
  const [hoveredBar, setHoveredBar] = useState<string | null>(null);
  const weightSummary = weightPeriodSummary(weights);
  const firstWeight = weightSummary.first;
  const lastWeight = weightSummary.last;
  const weightChange = weightSummary.change;
  const weightDays = weightTrendDays(weights, overviewDateWindow(selectedDate, period));
  const periodLabel = period === "week" ? "本周概览" : "本月概览";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/50 p-1" role="tablist" aria-label="概览时间范围">
        {([
          ["week", "本周"],
          ["month", "本月"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={period === key}
            className={`rounded-lg px-3 py-2 text-sm ${period === key ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}
            onClick={() => onPeriodChange(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium">{periodLabel}</h2>
          {summary && <span className="text-xs text-muted-foreground">{summary.start} 至 {summary.end} · {summary.days} 天</span>}
        </div>
        {!summary ? (
          <div className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            {loading ? "正在读取概览…" : "暂时无法读取概览，请稍后重试。"}
          </div>
        ) : (
          <Card className="gap-0 divide-y p-0">
            {TABS.map((tab) => {
              const Icon = ICONS[tab.key];
              const data = summary.categories[tab.key as Category];
              const max = scaleMaxFor(tab.key, goals, data.days.map((day) => day.total));
              return (
                <div key={tab.key} className="flex items-center gap-2 px-3 py-3">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="w-10 shrink-0 text-sm">{tab.label}</span>
                  <div className="min-w-0 flex-1">
                    <MiniBars
                      days={data.days}
                      today={selectedDate}
                      scaleMax={max}
                      unit={data.unit}
                      category={tab.key}
                      activeKey={hoveredBar}
                      onHoveredKeyChange={setHoveredBar}
                    />
                  </div>
                  <span className="w-[5.5rem] shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {data.recorded_days > 0 ? `${Math.round(data.total)} ${data.unit}` : "无记录"}
                  </span>
                </div>
              );
            })}
          </Card>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium">体重变化</h2>
          <span className="text-xs text-muted-foreground">{period === "week" ? "本周" : "本月"}</span>
        </div>
        <Card className="space-y-3 p-4">
          {!firstWeight ? (
            <p className="text-sm text-muted-foreground">
              {loading ? "正在读取体重记录…" : "这个时间段还没有体重记录。"}
            </p>
          ) : (
            <>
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
              {weightChange == null ? (
                <p className="border-t pt-3 text-xs text-muted-foreground">本周期只有一条测量记录，暂不能计算变化。</p>
              ) : (
                <p className="border-t pt-3 text-sm">
                  期间变化 <span className="font-medium tabular-nums">{weightChange > 0 ? "+" : ""}{weightChange.toFixed(1)} kg</span>
                  {goals.target_weight_kg != null && <span className="text-xs text-muted-foreground"> · 目标 {goals.target_weight_kg} kg</span>}
                </p>
              )}
            </>
          )}
        </Card>
        {weights.slice(0, 5).map((record) => (
          <RecordItem
            key={record.id}
            record={record}
            confirming={confirmingDelete === record.id}
            onEdit={() => onEditWeight(record)}
            onDelete={() => onDeleteWeight(record)}
          />
        ))}
        {weights.length === 0 && (
          <p className="px-1 text-xs text-muted-foreground">可在饮食页点「记一条」并切换到体重添加测量。</p>
        )}
      </section>
    </div>
  );
}

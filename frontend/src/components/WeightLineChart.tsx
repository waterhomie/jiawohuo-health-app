import { Plus } from "lucide-react";
import type { HealthRecord } from "@/api";
import { amount, dayLabel } from "@/lib/metrics";
import { weightPeriodSummary } from "@/lib/overviewPeriod";
import { RecordItem } from "./RecordItem";

export function WeightSummary({ weights, date, period, goal, onAddWeight, onEdit, onDeleted }: {
  weights: HealthRecord[];
  date: string;
  period: string;
  goal: number | null;
  onAddWeight: () => void;
  onEdit: (record: HealthRecord) => void;
  onDeleted: () => void;
}) {
  const { first, last, change } = weightPeriodSummary(weights);
  const selected = weights.filter((r) => r.occurred_at.startsWith(date));
  return <>
    {first?.value != null && last?.value != null && <section>
      <div className="journal-section-heading"><h2>{period}小结</h2>{goal != null && <small>目标 {goal} kg</small>}</div>
      <dl className="journal-panel weight-summary">
        <div><dt>起始体重</dt><dd>{amount(first.value, "weight")} kg</dd></div>
        <div><dt>最近一次</dt><dd>{amount(last.value, "weight")} kg</dd></div>
        <div><dt>首尾变化</dt><dd>{change == null ? "—" : change === 0 ? "持平" : `${change > 0 ? "+" : ""}${amount(change, "weight")} kg`}</dd></div>
      </dl>
    </section>}
    <section>
      <div className="journal-section-heading"><h2>{dayLabel(date)}的测量</h2><button onClick={onAddWeight}><Plus />记录体重</button></div>
      <div className="journal-panel journal-records">
        {selected.length ? selected.map((r) => <RecordItem key={r.id} record={r} onEdit={onEdit} onDeleted={onDeleted} />) : <p className="journal-empty">当天还没有测量</p>}
      </div>
      {weights.length > selected.length && <details className="other-weights journal-panel">
        <summary>其他日期的测量（{weights.length - selected.length} 条）</summary>
        {weights.filter((r) => !r.occurred_at.startsWith(date)).map((r) => <RecordItem key={r.id} record={r} onEdit={onEdit} onDeleted={onDeleted} />)}
      </details>}
    </section>
  </>;
}

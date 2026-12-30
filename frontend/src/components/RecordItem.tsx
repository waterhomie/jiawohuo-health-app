import { useState } from "react";
import { ChevronRight, Moon, Pencil, Sunrise, Trash2 } from "lucide-react";
import { ErrorNotice } from "@/components/Feedback";
import { Button } from "@/components/ui/button";
import { deleteRecord, errorMessage, type HealthRecord } from "@/api";
import { MetricIcon } from "@/components/MetricIcon";
import { KIND_LABEL } from "@/constants";
import { dayLabel, formatValue } from "@/lib/metrics";

export function RecordItem({ record, onEdit, onDeleted }: {
  record: HealthRecord;
  onEdit: (record: HealthRecord) => void;
  onDeleted: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { category, start_at: start, end_at: end, estimate_basis: basis } = record;
  const weight = record.kind === "weight";
  const steps = record.unit === "步";
  const metric = steps ? "steps" : category;
  const label = record.note || (weight ? "体重" : category === "sleep" ? "睡眠" : category === "diet" ? "餐食" : KIND_LABEL[record.kind ?? ""] || "运动");
  const time = record.occurred_at.slice(11, 16);
  const source = record.source === "import" ? "导入" : "手记";

  async function remove() {
    setBusy(true);
    try {
      await deleteRecord(record.id);
      onDeleted();
    } catch (e) {
      setError(`删除失败。${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return <details className="journal-record" onToggle={(event) => {
    if (!event.currentTarget.open) { setConfirm(false); setError(""); }
  }}>
    <summary>
      {category === "sleep" && start && end ? <div className="sleep-window">
        <div><strong>{dayLabel(start)}</strong><strong>{dayLabel(end)}</strong></div>
        <div><Moon /><b>{start.slice(11, 16)}</b><i /><b>{end.slice(11, 16)}</b><Sunrise /></div>
        <div><small>入睡</small><small>醒来</small></div>
        <div><span>查看或编辑记录</span><ChevronRight /></div>
      </div> : <div className="journal-row">
        {category === "diet" ? <time dateTime={record.occurred_at}>{weight && <>{record.occurred_at.slice(5, 10)}<br /></>}{time}</time> :
          <span className="metric-icon" data-category={metric}><MetricIcon metric={metric} /></span>}
        <span className="row-label"><strong>{label}</strong><small>
          {category !== "diet" && `${start && end ? `${start.slice(11, 16)} – ${end.slice(11, 16)}` : time} · `}
          {source}{record.estimated && " · 估算"}{basis && " · 查看依据"}
        </small></span>
        <strong className="record-amount">{record.value == null ? (category === "diet" && !weight ? "未填热量" : "未填数值") : category === "sleep" && record.unit === "小时" ? formatValue(record.value, "sleep") :
          <>{record.value.toLocaleString("zh-CN")} <small>{record.unit}</small></>}</strong>
        <ChevronRight aria-hidden="true" />
      </div>}
    </summary>
    <div className="record-actions">
      <p>{record.occurred_at.slice(0, 10)} · {source}{category === "exercise" && record.kind && KIND_LABEL[record.kind] && ` · ${KIND_LABEL[record.kind]}`}</p>
      {record.note && <p className="text-sm text-foreground">{record.note}</p>}
      {category === "sleep" && start && end && record.value != null && <p>{formatValue(record.value, "sleep")}</p>}
      {basis && <div className="space-y-1">
        <strong>估算依据</strong>
        {basis.input_type && <p>{basis.input_type === "photo" ? "照片" : "文字"}识别 · {basis.model} · {basis.title}</p>}
        {basis.low_kcal != null && basis.high_kcal != null && <p>估算范围 {basis.low_kcal}–{basis.high_kcal} kcal</p>}
        {basis.message && <p>{basis.message}</p>}
        {basis.method && <p>{basis.method}</p>}
        {basis.items?.map((item, index) => <p key={index}>
          {item.name}：{item.portion_g} g × {Math.round(item.edible_fraction * 100)}% 可食部 × {item.kcal_per_100g} kcal/100 g ≈ {Math.round(item.energy_kcal)} kcal。{item.assumption}{" "}
          {item.source_url && <a className="underline" href={item.source_url} target="_blank" rel="noreferrer">数据来源</a>}
        </p>)}
        {basis.source_name && <p>来源：{basis.source_name} {basis.source_url && <a className="underline" href={basis.source_url} target="_blank" rel="noreferrer">平台说明</a>}</p>}
      </div>}
      {confirm ? <>
        <p className="text-sm text-foreground">删除这条记录？</p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} onClick={() => { setConfirm(false); setError(""); }}>取消</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void remove()}>{busy ? "删除中…" : "确认删除"}</Button>
        </div>
        <ErrorNotice message={error} />
      </> : <div className="flex gap-2">
        <Button variant="outline" onClick={() => onEdit(record)}><Pencil />编辑</Button>
        <Button variant="ghost" className="text-destructive" onClick={() => setConfirm(true)}><Trash2 />删除</Button>
      </div>}
    </div>
  </details>;
}

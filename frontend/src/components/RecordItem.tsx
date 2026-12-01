import { Pencil, Trash2 } from "lucide-react";
import { ErrorNotice } from "@/components/Feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { HealthRecord } from "@/api";
import { ICONS, KIND_LABEL } from "@/constants";

export function RecordItem({
  record,
  confirming,
  onEdit,
  onDelete,
  onCancelDelete,
  deleting,
  deleteError,
}: {
  record: HealthRecord;
  confirming: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onCancelDelete: () => void;
  deleting: boolean;
  deleteError?: string;
}) {
  const isSleep = record.category === "sleep";
  const isWeight = record.category === "diet" && record.kind === "weight";
  const Icon = ICONS[record.category];
  const label = record.note || (isSleep ? "睡眠记录" : isWeight ? "体重记录"
    : record.category === "exercise" ? KIND_LABEL[record.kind ?? ""] ?? "运动记录" : "餐食记录");
  return (
    <Card className="journal-record">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="journal-record-icon" data-category={record.category}><Icon className="size-4" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h3 className="break-words text-sm font-semibold sm:text-base">{label}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {isSleep && record.start_at && record.end_at ? (
                <span className="tabular-nums">
                  {record.start_at.slice(11, 16)} → {record.end_at.slice(11, 16)}
                </span>
              ) : (
                <span className="tabular-nums">{record.occurred_at.slice(11, 16)}</span>
              )}
              {record.category === "exercise" && record.kind && (
                <Badge variant="outline">{KIND_LABEL[record.kind] ?? "其他"}</Badge>
              )}
              {isWeight && <Badge variant="outline">体重</Badge>}
              {record.value != null ? (
                <span className="tabular-nums">
                  {record.estimated ? `约 ${record.value} ${record.unit ?? ""}` : `${record.value} ${record.unit ?? ""}`}
                </span>
              ) : (
                !isSleep && <span>未填数值</span>
              )}
              {record.estimated && <Badge variant="secondary">估算</Badge>}
              {record.source === "import" && <span>已导入</span>}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" className="journal-record-edit" title="编辑记录" aria-label={`编辑：${label}`} disabled={deleting} onClick={onEdit}>
            <Pencil className="size-4" /><span>编辑</span>
          </Button>
          <Button variant="ghost" className="size-9 text-muted-foreground" aria-label={`删除：${label}`} title="删除记录" disabled={deleting} onClick={onDelete}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
      {confirming && (
        <div className="journal-reveal grid gap-2 rounded-xl bg-destructive/5 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-foreground">删除这条记录？</p>
            <div className="flex gap-2">
              <Button variant="ghost" disabled={deleting} onClick={onCancelDelete}>取消</Button>
              <Button variant="destructive" disabled={deleting} onClick={onDelete}>{deleting ? "删除中…" : "确认删除"}</Button>
            </div>
          </div>
          <ErrorNotice message={deleteError} />
        </div>
      )}
      {record.estimate_basis && (
        <details className="border-t pt-2 text-xs text-muted-foreground">
          <summary className="w-fit cursor-pointer">查看估算依据</summary>
          <div className="mt-2 space-y-1">
            {record.estimate_basis.message && <p>{record.estimate_basis.message}</p>}
            {record.estimate_basis.method && <p>{record.estimate_basis.method}</p>}
            {record.estimate_basis.items?.map((item) => (
              <p key={`${item.name}-${item.portion_g}`}>
                {item.name}：{item.portion_g} g × {item.edible_fraction === 1 ? "100%" : `${Math.round(item.edible_fraction * 100)}%`} 可食部 × {item.kcal_per_100g} kcal/100 g ≈ {Math.round(item.energy_kcal)} kcal。{item.assumption}{" "}
                <a className="underline underline-offset-2" href={item.source_url} target="_blank" rel="noreferrer">数据来源</a>
              </p>
            ))}
            {record.estimate_basis.source_name && (
              <p>
                来源：{record.estimate_basis.source_name}{" "}
                {record.estimate_basis.source_url && <a className="underline underline-offset-2" href={record.estimate_basis.source_url} target="_blank" rel="noreferrer">平台说明</a>}
              </p>
            )}
          </div>
        </details>
      )}
    </Card>
  );
}

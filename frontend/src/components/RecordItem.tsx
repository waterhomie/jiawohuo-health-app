import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { HealthRecord } from "@/api";
import { KIND_LABEL } from "@/constants";

export function RecordItem({
  record,
  confirming,
  onEdit,
  onDelete,
}: {
  record: HealthRecord;
  confirming: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const isSleep = record.category === "sleep";
  const isWeight = record.category === "diet" && record.kind === "weight";
  return (
    <Card className="flex flex-row items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {record.note || (isSleep ? "睡眠" : isWeight ? "体重记录" : "（未填写说明）")}
        </p>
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
          <span>来源：{record.source === "manual" ? "手动" : "导入"}</span>
        </p>
      </div>
      {record.estimate_basis && (
        <details className="mt-2 w-full min-w-0 basis-full text-xs text-muted-foreground">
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
      <div className="flex shrink-0 gap-2">
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onEdit}>
          改
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-destructive hover:text-destructive"
          onClick={onDelete}
        >
          {confirming ? "确认删除" : "删除"}
        </Button>
      </div>
    </Card>
  );
}

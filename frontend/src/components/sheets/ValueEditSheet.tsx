import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InfoPopover } from "@/components/InfoPopover";
import { ErrorNotice } from "@/components/Feedback";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { HealthRecord, updateRecord } from "@/api";

export function ValueEditSheet({
  record, open, onOpenChange, onOpenChangeComplete, onSave, saving, error,
}: {
  record: HealthRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete: (open: boolean) => void;
  onSave: (changes: Parameters<typeof updateRecord>[1]) => void;
  saving: boolean;
  error: string;
}) {
  const [value, setValue] = useState(record.value == null ? "" : String(record.value));
  const [note, setNote] = useState(record.note);
  const [validation, setValidation] = useState("");
  const weight = record.kind === "weight";
  const label = weight ? "体重" : record.category === "diet" ? "餐食" : "运动";
  const valueLabel = weight ? "体重（kg）"
    : record.category === "diet" ? "热量（kcal，选填）"
    : record.unit === "步" ? "步数" : record.unit ? `数值（${record.unit}）` : "数值";

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader>
          <SheetTitle>编辑{label}记录</SheetTitle>
          <SheetDescription>{record.occurred_at.slice(0, 16).replace("T", " ")}</SheetDescription>
        </SheetHeader>
        <form className="journal-form" noValidate onChange={() => setValidation("")} onSubmit={(event) => {
          event.preventDefault();
          const nextValue = value === "" ? null : Number(value);
          if (weight && (nextValue === null || !Number.isFinite(nextValue) || nextValue <= 0)) {
            setValidation("请填写大于 0 的体重数值。");
            return;
          }
          if (nextValue !== null && nextValue !== record.value && (!Number.isFinite(nextValue) || nextValue < 0 || (record.unit === "步" && !Number.isInteger(nextValue)))) {
            setValidation(record.unit === "步" ? "请填写大于或等于 0 的整数步数。" : "请填写大于或等于 0 的有效数值。");
            return;
          }
          const keepEstimate = nextValue === record.value && (record.category !== "diet" || note.trim() === record.note || weight);
          onSave({ value: nextValue, note: note.trim(), estimated: keepEstimate && record.estimated, estimate_basis: keepEstimate ? record.estimate_basis : null });
        }}>
          <div className="grid gap-2">
            <Label htmlFor="edit-note">{record.category === "diet" && !weight ? "餐食内容" : "备注（选填）"}</Label>
            <Input id="edit-note" value={note} onChange={(event) => setNote(event.target.value)} disabled={saving} />
          </div>
          <div className="grid gap-2">
            <div className="journal-label-row">
              <Label htmlFor="edit-value">{valueLabel}</Label>
              {record.estimate_basis && record.category === "diet" && !weight && (
                <InfoPopover label="热量估算说明">修改餐食内容并保留原数值时，系统会重新估算。</InfoPopover>
              )}
            </div>
            <Input id="edit-value" type="number" inputMode={record.unit === "步" ? "numeric" : "decimal"}
              value={value} onChange={(event) => setValue(event.target.value)} disabled={saving} required={weight} />
          </div>
          <ErrorNotice message={validation || error} />
          <Button type="submit" className="journal-primary" disabled={saving}>{saving ? "保存中…" : "保存修改"}</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

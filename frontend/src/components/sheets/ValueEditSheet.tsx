import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MealFields } from "@/components/MealFields";
import { mealChange, mealError, splitMeal, type MealDraft } from "@/lib/meal";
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
  const isMeal = record.category === "diet" && record.kind !== "weight";
  const [meal, setMeal] = useState<MealDraft>(() => ({ ...splitMeal(record.note), manual: value }));
  const [note, setNote] = useState(record.note);
  const [validation, setValidation] = useState("");
  const weight = record.kind === "weight";
  const label = weight ? "体重" : record.category === "diet" ? "餐食" : "运动";
  const valueLabel = weight ? "体重（kg）"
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
          if (saving || meal.busy || meal.reviewing) return;
          if (isMeal) {
            const issue = mealError(meal, true);
            if (issue) return setValidation(issue);
            onSave(mealChange(meal, record.value, record.note));
            return;
          }
          const nextValue = value === "" ? null : Number(value);
          if (weight && (nextValue === null || !Number.isFinite(nextValue) || nextValue <= 0)) {
            setValidation("请填写大于 0 的体重数值。");
            return;
          }
          if (nextValue !== null && nextValue !== record.value && (!Number.isFinite(nextValue) || nextValue < 0 || (record.unit === "步" && !Number.isInteger(nextValue)))) {
            setValidation(record.unit === "步" ? "请填写大于或等于 0 的整数步数。" : "请填写大于或等于 0 的有效数值。");
            return;
          }
          onSave(nextValue === record.value ? { note: note.trim() } : { value: nextValue, note: note.trim() });
        }}>
          {isMeal ? <MealFields original={record} meal={meal} onChange={(next) => { setValidation(""); setMeal(next); }} saving={saving} /> : <>
            <div className="grid gap-2">
              <Label htmlFor="edit-note">备注（选填）</Label>
              <Input id="edit-note" value={note} onChange={(event) => setNote(event.target.value)} disabled={saving} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="edit-value">{valueLabel}</Label>
              <Input id="edit-value" type="number" inputMode={record.unit === "步" ? "numeric" : "decimal"}
                value={value} onChange={(event) => setValue(event.target.value)} disabled={saving} required={weight} />
            </div>
          </>}
          <ErrorNotice message={validation || error} />
          {!meal.reviewing && <Button type="submit" className="journal-primary" disabled={saving || meal.busy}>{saving ? "保存中…" : "保存修改"}</Button>}
        </form>
      </SheetContent>
    </Sheet>
  );
}

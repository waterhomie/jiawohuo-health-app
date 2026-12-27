import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorNotice } from "@/components/Feedback";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { HealthRecord, updateRecord } from "@/api";
import { sleepWindow } from "@/lib/time";

export function SleepEditSheet({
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
  const previousBed = record.start_at?.slice(11, 16) ?? "";
  const previousWake = record.end_at?.slice(11, 16) ?? "";
  const hasWindow = Boolean(previousBed && previousWake);
  const wakeDate = record.end_at?.slice(0, 10) ?? record.occurred_at.slice(0, 10);
  const [bed, setBed] = useState(previousBed);
  const [wake, setWake] = useState(previousWake);
  const [hours, setHours] = useState(record.value == null ? "" : String(record.value));
  const [note, setNote] = useState(record.note);
  const [validation, setValidation] = useState("");

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader>
          <SheetTitle>编辑睡眠记录</SheetTitle>
          <SheetDescription>{wakeDate} 醒来</SheetDescription>
        </SheetHeader>
        <form className="journal-form" noValidate onChange={() => setValidation("")} onSubmit={(event) => {
          event.preventDefault();
          const nextNote = note.trim();
          if (hasWindow) {
            if (!bed || !wake || (bed === wake && (bed !== previousBed || wake !== previousWake))) {
              setValidation(!bed || !wake ? "请填写入睡和醒来的时间。" : "入睡和醒来的时间需要不同。");
              return;
            }
            if (bed === previousBed && wake === previousWake) {
              onSave({ note: nextNote });
              return;
            }
            const { startAt, endAt } = sleepWindow(wakeDate, bed, wake);
            onSave({ note: nextNote, start_at: startAt, end_at: endAt });
          } else {
            const value = hours === "" ? null : Number(hours);
            if (value !== null && (!Number.isFinite(value) || value < 0)) {
              setValidation("请填写大于或等于 0 的睡眠时长。");
              return;
            }
            onSave(value === record.value ? { note: nextNote } : { value, note: nextNote });
          }
        }}>
          {hasWindow ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="edit-bed">入睡时间</Label>
                <Input id="edit-bed" type="time" required value={bed} onChange={(event) => setBed(event.target.value)} disabled={saving} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-wake">醒来时间</Label>
                <Input id="edit-wake" type="time" required value={wake} onChange={(event) => setWake(event.target.value)} disabled={saving} />
              </div>
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="edit-hours">睡眠时长（{record.unit ?? "小时"}）</Label>
              <Input id="edit-hours" type="number" inputMode="decimal" min="0" step="any" value={hours}
                onChange={(event) => setHours(event.target.value)} disabled={saving} />
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="edit-sleep-note">备注（选填）</Label>
            <Input id="edit-sleep-note" value={note} onChange={(event) => setNote(event.target.value)} disabled={saving} />
          </div>
          {hasWindow && (bed !== previousBed || wake !== previousWake) && (
            <p className="sheet-hint">修改起止时间后，将按时间跨度重新计算时长，不扣除中途清醒时间。</p>
          )}
          <ErrorNotice message={validation || error} />
          <Button type="submit" className="journal-primary" disabled={saving}>{saving ? "保存中…" : "保存修改"}</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { HealthRecord } from "../../api";
import { sleepWindow } from "../../lib/time";

/** 睡眠记录只改起止时间，时长由后端重算。 */
export function SleepEditSheet({
  record,
  onOpenChange,
  onSave,
}: {
  record: HealthRecord | null;
  onOpenChange: (open: boolean) => void;
  onSave: (startAt: string, endAt: string) => void;
}) {
  const [bed, setBed] = useState("23:30");
  const [wake, setWake] = useState("07:00");

  useEffect(() => {
    if (!record) return;
    setBed(record.start_at?.slice(11, 16) ?? "23:30");
    setWake(record.end_at?.slice(11, 16) ?? "07:00");
  }, [record]);

  return (
    <Sheet open={record !== null} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[430px] rounded-t-2xl px-4 pb-8">
        <SheetHeader className="px-0">
          <SheetTitle>修改睡眠时间</SheetTitle>
        </SheetHeader>
        <form
          className="mt-4 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!record) return;
            const wakeDate = record.end_at?.slice(0, 10) ?? record.occurred_at.slice(0, 10);
            const { startAt, endAt } = sleepWindow(wakeDate, bed, wake);
            onSave(startAt, endAt);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="edit-bed">入睡</Label>
              <Input
                id="edit-bed"
                type="time"
                value={bed}
                onChange={(e) => setBed(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="edit-wake">醒来</Label>
              <Input
                id="edit-wake"
                type="time"
                value={wake}
                onChange={(e) => setWake(e.target.value)}
              />
            </div>
          </div>
          <Button type="submit">保存</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

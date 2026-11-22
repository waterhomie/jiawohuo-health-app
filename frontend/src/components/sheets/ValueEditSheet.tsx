import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { HealthRecord } from "../../api";

/** 饮食/运动记录改数值。 */
export function ValueEditSheet({
  record,
  onOpenChange,
  onSave,
}: {
  record: HealthRecord | null;
  onOpenChange: (open: boolean) => void;
  onSave: (value: number | null) => void;
}) {
  const [value, setValue] = useState("");

  useEffect(() => {
    if (!record) return;
    setValue(record.value != null ? String(record.value) : "");
  }, [record]);

  return (
    <Sheet open={record !== null} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[430px] rounded-t-2xl px-4 pb-8">
        <SheetHeader className="px-0">
          <SheetTitle>修改数值</SheetTitle>
          <SheetDescription>{record?.note || "（未填写说明）"}</SheetDescription>
        </SheetHeader>
        <form
          className="mt-4 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (record?.kind === "weight" && (!value || Number(value) <= 0)) return;
            onSave(value ? Number(value) : null);
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="edit-value">数值（{record?.unit ?? ""}）</Label>
            <Input
              id="edit-value"
              autoFocus
              type="number"
              inputMode="decimal"
              required={record?.kind === "weight"}
              min={record?.kind === "weight" ? "0.1" : undefined}
              step={record?.kind === "weight" ? "0.1" : "any"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <Button type="submit">保存</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

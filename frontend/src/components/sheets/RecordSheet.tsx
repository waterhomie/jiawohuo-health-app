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
import type { Category, NewRecord } from "../../api";
import { EXERCISE_KINDS } from "../../constants";
import { nowTime, sleepWindow } from "../../lib/time";

const HINT: Record<Category, string> = {
  diet: "食堂午饭：米饭 + 鸡腿",
  exercise: "操场慢跑 3 公里",
  sleep: "23:40 入睡，07:10 醒来",
};

const LABEL: Record<Category, string> = { diet: "饮食", exercise: "运动", sleep: "睡眠" };

export function RecordSheet({
  open,
  onOpenChange,
  category,
  date,
  saving,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: Category;
  date: string;
  saving: boolean;
  onSubmit: (payload: NewRecord) => void;
}) {
  const [note, setNote] = useState("");
  const [value, setValue] = useState("");
  const [time, setTime] = useState(nowTime());
  const [kind, setKind] = useState<string>("run");
  const [dietMode, setDietMode] = useState<"meal" | "weight">("meal");
  const [bedtime, setBedtime] = useState("23:30");
  const [wake, setWake] = useState("07:00");
  const unit =
    category === "exercise"
      ? (EXERCISE_KINDS.find((k) => k.key === kind)?.unit ?? "分钟")
      : category === "sleep"
        ? "小时"
        : dietMode === "weight"
          ? "kg"
          : "kcal";

  // 每次打开清空，避免上次输入残留
  useEffect(() => {
    if (!open) return;
    setNote("");
    setValue("");
    setTime(nowTime());
    setDietMode("meal");
  }, [open]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (category === "sleep") {
      const { startAt, endAt } = sleepWindow(date, bedtime, wake);
      onSubmit({
        category,
        occurred_at: endAt,
        value: null,
        unit: "小时",
        note: note.trim(),
        start_at: startAt,
        end_at: endAt,
      });
      return;
    }
    if (category === "diet" && dietMode === "weight") {
      const weight = Number(value);
      if (!Number.isFinite(weight) || weight <= 0) return;
      onSubmit({
        category,
        occurred_at: `${date}T${time}:00`,
        value: weight,
        unit: "kg",
        note: note.trim(),
        kind: "weight",
      });
      return;
    }
    onSubmit({
      category,
      occurred_at: `${date}T${time}:00`,
      value: value ? Number(value) : null,
      unit,
      note: note.trim(),
      kind: category === "exercise" ? kind : null,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[430px] rounded-t-2xl px-4 pb-8">
        <SheetHeader className="px-0">
          <SheetTitle>
            {category === "diet" && dietMode === "weight" ? "记录体重" : `记录${LABEL[category]}`}
          </SheetTitle>
          <SheetDescription>
            {category === "diet"
              ? dietMode === "weight"
                ? "填写体重数值（kg），也可以补充说明。"
                : "只写吃了什么就行，热量由系统估，估完可以改。"
              : category === "sleep"
                ? "填入睡和醒来的时间，时长自动算。"
                : HINT[category]}
          </SheetDescription>
        </SheetHeader>

        {category === "diet" && (
          <div role="group" aria-label="记录类型" className="mt-4 grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={dietMode === "meal" ? "default" : "outline"}
              onClick={() => {
                setDietMode("meal");
                setValue("");
              }}
            >
              餐食
            </Button>
            <Button
              type="button"
              variant={dietMode === "weight" ? "default" : "outline"}
              onClick={() => {
                setDietMode("weight");
                setValue("");
              }}
            >
              体重
            </Button>
          </div>
        )}

        <form className="mt-4 grid gap-4" onSubmit={submit}>
          {category === "exercise" && (
            <div className="grid gap-2">
              <Label>类型</Label>
              <div className="grid grid-cols-3 gap-2">
                {EXERCISE_KINDS.map((k) => (
                  <Button
                    key={k.key}
                    type="button"
                    variant={kind === k.key ? "default" : "outline"}
                    size="sm"
                    onClick={() => setKind(k.key)}
                  >
                    {k.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="note">说明</Label>
            <Input
              id="note"
              autoFocus
              value={note}
              placeholder={category === "diet" && dietMode === "weight" ? "例如：晨起空腹" : HINT[category]}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {category === "sleep" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="bedtime">入睡</Label>
                <Input
                  id="bedtime"
                  type="time"
                  value={bedtime}
                  onChange={(e) => setBedtime(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="wake">醒来</Label>
                <Input id="wake" type="time" value={wake} onChange={(e) => setWake(e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {(category === "exercise" || (category === "diet" && dietMode === "weight")) && (
                <div className="grid gap-2">
                  <Label htmlFor="value">数值（{unit}）</Label>
                  <Input
                    id="value"
                    type="number"
                    inputMode="decimal"
                    required={category === "diet" && dietMode === "weight"}
                    min={category === "diet" && dietMode === "weight" ? "0.1" : undefined}
                    step={category === "diet" && dietMode === "weight" ? "0.1" : "any"}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="time">时间</Label>
                <Input id="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </div>
            </div>
          )}

          <Button type="submit" disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

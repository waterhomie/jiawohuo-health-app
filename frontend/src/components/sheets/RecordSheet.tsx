import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorNotice } from "@/components/Feedback";
import { MealFields } from "@/components/MealFields";
import { mealError, mealNote, mealValue, type MealDraft } from "@/lib/meal";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Category, NewRecord } from "@/api";
import { EXERCISE_KINDS, TABS } from "@/constants";
import { nowTime, sleepWindow } from "@/lib/time";

export function RecordSheet({
  open, onOpenChange, onOpenChangeComplete, category, date, initialWeight, saving, error, onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete: (open: boolean) => void;
  category: Category;
  date: string;
  initialWeight?: boolean;
  saving: boolean;
  error: string;
  onSubmit: (payload: NewRecord) => void;
}) {
  const [meal, setMeal] = useState<MealDraft>({ note: "", manual: "" });
  const [note, setNote] = useState("");
  const [value, setValue] = useState("");
  const [time, setTime] = useState(nowTime);
  const [kind, setKind] = useState<(typeof EXERCISE_KINDS)[number]["key"]>("run");
  const [walkUnit, setWalkUnit] = useState<"步" | "分钟">("步");
  const [weightMode, setWeightMode] = useState(Boolean(initialWeight));
  const [bedtime, setBedtime] = useState("");
  const [wake, setWake] = useState("");
  const [validation, setValidation] = useState("");
  const tab = TABS.find((item) => item.key === category)!;
  const isWeight = category === "diet" && weightMode;
  const isMeal = category === "diet" && !isWeight;
  const isSleep = category === "sleep";
  const unit = isWeight ? "kg" : isSleep ? "小时" : isMeal ? "kcal" : kind === "walk" ? walkUnit : "分钟";
  const dateLabel = new Date(`${date}T12:00:00`).toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  const window = bedtime && wake ? sleepWindow(date, bedtime, wake) : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || meal.busy || meal.reviewing) return;
    const description = isMeal ? mealNote(meal) : note.trim();
    const amount = isMeal ? mealValue(meal) : value === "" ? null : Number(value);
    const issue = isMeal && mealError(meal);
    if (issue) return setValidation(issue);
    if (isSleep && (!window || bedtime === wake)) {
      setValidation(!window ? "请填写入睡和醒来的时间。" : "入睡和醒来的时间需要不同。");
      return;
    }
    if (category === "exercise" && !description && amount === null) {
      setValidation("请填写运动数值，或用一句话描述这次运动。");
      return;
    }
    if ((isWeight && (amount === null || amount <= 0)) || (amount !== null && (!Number.isFinite(amount) || amount < 0 || (unit === "步" && !Number.isInteger(amount))))) {
      setValidation(isWeight ? "请填写大于 0 的体重数值。" : unit === "步" ? "请填写大于或等于 0 的整数步数。" : "请填写大于或等于 0 的有效数值。");
      return;
    }
    if (!isSleep && !time) {
      setValidation("请选择记录时间。");
      return;
    }
    setValidation("");
    onSubmit({
      category, occurred_at: window?.endAt ?? `${date}T${time}:00`,
      value: amount, unit, note: description,
      ...(isMeal && meal.estimate ? { estimated: true, estimate_basis: meal.estimate.estimate_basis } : {}),
      kind: isWeight ? "weight" : category === "exercise" ? kind : null,
      start_at: window?.startAt, end_at: window?.endAt,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader>
          <SheetTitle>{isWeight ? "记录体重" : tab.action}</SheetTitle>
          <SheetDescription>{dateLabel}{isSleep ? "醒来" : ""}</SheetDescription>
        </SheetHeader>
        <form className="journal-form" noValidate onSubmit={submit} onChange={() => setValidation("")}>
          {category === "diet" && !meal.reviewing && (
            <div role="group" aria-label="记录类型" className="journal-segment">
              {([["餐食", false], ["体重", true]] as const).map(([label, weight]) => (
                <button key={label} type="button" aria-pressed={weightMode === weight} disabled={saving || meal.busy} onClick={() => {
                  if (weightMode === weight) return;
                  setWeightMode(weight);
                  setValue("");
                  setValidation("");
                }}>{label}</button>
              ))}
            </div>
          )}
          {category === "exercise" && (
            <div className="grid gap-2">
              <Label>运动类型</Label>
              <div role="group" aria-label="运动类型" className="journal-segment">
                {EXERCISE_KINDS.map((item) => (
                  <button key={item.key} type="button" aria-pressed={item.key === kind} disabled={saving} onClick={() => {
                    if (kind === item.key) return;
                    if ((item.key === "walk" ? walkUnit : "分钟") !== unit) setValue("");
                    setValidation("");
                    setKind(item.key);
                  }}>{item.label}</button>
                ))}
              </div>
              {kind === "walk" && <div className="journal-segment" role="group" aria-label="步行记录方式">
                {(["步", "分钟"] as const).map((next) => <button key={next} type="button" disabled={saving}
                  aria-pressed={walkUnit === next} onClick={() => {
                    if (next === walkUnit) return;
                    setValue("");
                    setValidation("");
                    setWalkUnit(next);
                  }}>{next === "步" ? "按步数" : "按时长"}</button>)}
              </div>}
            </div>
          )}
          {isSleep ? (
            <div className="grid gap-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="bedtime">入睡时间{window && window.startAt.slice(0, 10) !== date && bedtime !== wake ? "（前一晚）" : ""}</Label>
                  <Input id="bedtime" type="time" required value={bedtime} onChange={(event) => setBedtime(event.target.value)} disabled={saving} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="wake">醒来时间</Label>
                  <Input id="wake" type="time" required value={wake} onChange={(event) => setWake(event.target.value)} disabled={saving} />
                </div>
              </div>
              <p className="sheet-hint">按醒来日记录。入睡时间晚于醒来时间时，自动按前一晚计算。</p>
            </div>
          ) : isMeal ? null : (
            <div className="grid gap-2">
              <Label htmlFor="record-value">{isWeight ? "体重（kg）" : unit === "步" ? "步数" : "时长（分钟）"}</Label>
              <Input id="record-value" type="number" inputMode={unit === "步" ? "numeric" : "decimal"} required={isWeight}
                min={isWeight ? "0.1" : "0"} step={unit === "步" ? "1" : "any"} value={value}
                 onChange={(event) => setValue(event.target.value)} disabled={saving} />
            </div>
          )}
          {isMeal ? <MealFields meal={meal} onChange={(next) => { setValidation(""); setMeal(next); }} saving={saving} /> : (
            <div className="grid gap-2">
              <Label htmlFor="record-note">备注（选填）</Label>
              <Input id="record-note" value={note} placeholder={isWeight ? "例如：晨起测量" : tab.hint}
                onChange={(event) => setNote(event.target.value)} disabled={saving} />
            </div>
          )}
          {!isSleep && !meal.reviewing && (
            <div className="grid gap-2">
              <Label htmlFor="record-time">记录时间</Label>
              <Input id="record-time" type="time" required value={time} onChange={(event) => setTime(event.target.value)} disabled={saving} />
            </div>
          )}
          <ErrorNotice message={validation || error} />
          {!meal.reviewing && <Button type="submit" className="journal-primary w-full" disabled={saving || meal.busy}>{saving ? "保存中…" : "保存记录"}</Button>}
        </form>
      </SheetContent>
    </Sheet>
  );
}

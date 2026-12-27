import { Calculator } from "lucide-react";
import { errorMessage, estimate, type HealthRecord } from "@/api";
import { TABS } from "@/constants";
import type { MealDraft } from "@/lib/meal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function MealFields({ meal, onChange, original, saving }: {
  meal: MealDraft;
  onChange: (meal: MealDraft) => void;
  original?: HealthRecord;
  saving: boolean;
}) {
  const prefix = original ? "edit" : "record";
  const disabled = saving || meal.busy;
  const result = meal.estimate;
  const retained = original?.estimated && meal.manual === String(original.value);
  const changed = original && meal.note.trim() !== original.note;

  async function calculate() {
    onChange({ ...meal, busy: true, error: undefined });
    try {
      const answer = await estimate(meal.note.trim());
      if (answer.value == null) {
        onChange({ ...meal, error: meal.manual ? "无法估算整餐，已保留原热量。可手动修改。" : "无法估算整餐。可手填热量，或留空直接保存。" });
      } else {
        onChange({ ...meal, estimate: answer, error: undefined });
      }
    } catch (err) {
      onChange({ ...meal, error: errorMessage(err) });
    }
  }

  return <>
    <div className="grid gap-2">
      <Label htmlFor={`${prefix}-note`}>这餐吃了什么？</Label>
      <Input id={`${prefix}-note`} value={meal.note} placeholder={TABS[0].hint} required disabled={disabled}
        onChange={e => onChange({ note: e.target.value, manual: meal.manual })} />
    </div>
    <div className="grid gap-2">
      <Label htmlFor={`${prefix}-value`}>热量（kcal，选填）</Label>
      <div className="meal-energy">
        <Input id={`${prefix}-value`} inputMode="decimal" placeholder="手填或留空" disabled={disabled}
          value={result?.value ?? meal.manual} aria-describedby="meal-hint"
          onChange={e => onChange({ note: meal.note, manual: e.target.value })} />
        <Button type="button" variant="secondary" disabled={disabled || !meal.note.trim()} onClick={calculate}>
          <Calculator />{meal.busy ? "估算中…" : result || retained ? "重新估算" : "估算热量"}
        </Button>
      </div>
      <div id="meal-hint" className="sheet-hint" aria-live="polite">
        {meal.error ? <p>{meal.error}</p> : result ? <>
          <p className="text-primary">本机估算约 {result.value} kcal · <button type="button" disabled={disabled} className="underline"
            onClick={() => onChange({ note: meal.note, manual: meal.manual })}>撤销估算</button></p>
          <p>{result.matched.join("；")}。{(result.value ?? 0) >= 10 && "总量按 10 kcal 取整。"}</p>
        </> : retained ? <p>{changed ? "内容已修改，仍保留原估算。分量有变时请重新估算或手填。" : "当前为估算值，手动修改热量后将不再标为估算。"}</p> :
          <p>只记食物可直接保存。本机可估算蒸米饭和带骨鸡腿，默认每份 150 g。</p>}
      </div>
    </div>
  </>;
}

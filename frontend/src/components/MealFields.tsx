import { useRef, useState } from "react";
import { Calculator, Camera, ImagePlus, Sparkles } from "lucide-react";
import { ConfirmationChanged, errorMessage, estimate, estimateMeal, getModelConfig, type Estimate, type HealthRecord, type ModelConfig } from "@/api";
import { TABS } from "@/constants";
import { mealNote, mealSlots, portionEstimate, type MealDraft } from "@/lib/meal";
import { mealPhoto } from "@/lib/mealPhoto";
import { ErrorNotice } from "@/components/Feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Review = { model: ModelConfig; input: { text: string } | { image: string }; expired?: boolean };

export function MealFields({ meal, onChange, original, saving }: {
  meal: MealDraft;
  onChange: (meal: MealDraft) => void;
  original?: HealthRecord;
  saving: boolean;
}) {
  const prefix = original ? "edit" : "record";
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<Review>();
  const [answer, setAnswer] = useState<Estimate>();
  const [weights, setWeights] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const disabled = saving || meal.busy;
  const result = meal.estimate;
  const retained = original?.estimated && meal.manual === String(original.value);
  const changed = original && mealNote(meal, original.note) !== original.note;

  function resetEstimate(note: string, manual: string) {
    onChange({ slot: meal.slot, note, manual });
  }

  async function calculate() {
    onChange({ ...meal, busy: true, error: undefined });
    try {
      const local = await estimate(meal.note.trim());
      if (local.value == null) {
        onChange({ ...meal, error: "本机只支持蒸米饭和带骨鸡腿。可用文字估算，也可留空保存。" });
      } else {
        onChange({ ...meal, estimate: local, error: undefined });
      }
    } catch (err) {
      onChange({ ...meal, error: errorMessage(err) });
    }
  }

  async function prepare(file?: File) {
    const text = meal.note.trim();
    if (!review && !file && text.length > 500) return onChange({ ...meal, error: "请把餐食描述缩短到 500 字以内。" });
    onChange({ ...meal, busy: true, error: undefined });
    try {
      const input = review?.input ?? (file ? { image: await mealPhoto(file) } : { text });
      const model = await getModelConfig();
      if (!model.api_key_set || !model.base_url || !model.model) {
        throw new Error("请先在「概览 → 设置 → 模型服务」配置模型。未发送餐食信息。");
      }
      setReview({ model, input });
      onChange({ ...meal, reviewing: true, error: undefined });
    } catch (err) {
      onChange({ ...meal, error: errorMessage(err) });
    }
  }

  function choose(field: HTMLInputElement) {
    const file = field.files?.[0];
    field.value = "";
    if (file) void prepare(file);
  }

  async function recognize() {
    if (disabled || !review) return;
    onChange({ ...meal, busy: true, error: undefined });
    try {
      const response = await estimateMeal(review.input, review.model.service_id);
      const basis = response.estimate_basis!;
      setWeights(basis.items!.map(item => String(item.portion_g)));
      setTitle("text" in review.input ? review.input.text : basis.title!);
      setAnswer(response);
      onChange({ ...meal, error: undefined });
    } catch (err) {
      if (err instanceof ConfirmationChanged) setReview({ ...review, expired: true });
      onChange({ ...meal, error: errorMessage(err) });
    }
  }

  function finish(accepted?: Estimate) {
    setReview(undefined);
    setAnswer(undefined);
    onChange({ ...meal, error: undefined, reviewing: false,
      ...(accepted ? { note: title.trim(), priorNote: meal.priorNote ?? meal.note, estimate: accepted } : {}) });
  }

  if (review) {
    const photo = "image" in review.input;
    const basis = answer?.estimate_basis;
    const adjusted = answer && portionEstimate(answer, weights);
    const range = adjusted?.estimate_basis;
    return <>
      <section className="meal-check" aria-label="核对热量估算">
        {!answer ? <>
          <h3>确认发送{photo ? "照片" : "餐食描述"}</h3>
          {"image" in review.input ? <img src={review.input.image} alt="将发送的餐食照片" /> :
            <p className="meal-sample">{review.input.text}</p>}
          <p><strong>{review.model.model}</strong><br /><span className="sheet-hint">{review.model.base_url}</span></p>
          <p className="sheet-hint">{photo ? "只发送上方压缩照片，不附菜名。请避开人脸和个人信息。应用不保存照片，服务商可能留存。" : "只发送上方文字，不附其他日记。"} 本次请求可能收费。</p>
          <ErrorNotice message={meal.error} />
          {review.expired ? <Button type="button" disabled={disabled} onClick={() => void prepare()}>重新核对模型</Button> :
            <Button type="button" disabled={disabled} onClick={recognize}>
              <Sparkles />{meal.busy ? "正在识别食材和分量…" : photo ? "发送照片并估算" : "发送文字并估算"}
            </Button>}
        </> : <>
          <div><h3>{basis?.title}</h3>
            <div aria-live="polite">{adjusted ? <>
              <strong className="meal-kcal">约 {adjusted.value} kcal</strong>
              <p className="sheet-hint">估算范围 {range?.low_kcal}–{range?.high_kcal} kcal · 非实测</p>
            </> : <p role="alert">请检查各项克数和一餐总量。</p>}</div>
          </div>
          <div role="group" aria-label="调整整餐分量" className="journal-segment">
            {[0.5, 1, 1.5].map((ratio, i) => {
              const preset = basis!.items!.map(item => String(Math.max(1, Math.round(item.portion_g * ratio))));
              return <button key={ratio} type="button" aria-pressed={preset.every((g, j) => weights[j] === g)}
                onClick={() => setWeights(preset)}>{["半份", "原份量", "一份半"][i]}</button>;
            })}
          </div>
          <div className="meal-parts">
            {basis?.items?.map((item, i) => <label className="meal-part" key={item.name}>
              <span>{item.name}<small className="block text-muted-foreground">{item.reference ? `近似 · 参考${item.reference}` : item.low_density ? "AI 估算" : "食物成分表"}</small></span><span><Input inputMode="numeric" aria-label={`${item.name}克数`} value={weights[i]}
                onChange={e => setWeights(weights.map((g, j) => j === i ? e.target.value : g))} />g</span>
              <span>{range?.items ? `${Math.round(range.items[i].energy_kcal)} kcal` : "—"}</span>
              {item.low_density && <small className="col-span-3 text-muted-foreground">每 100 g 约 {item.low_density}–{item.high_density} kcal · 非成分表数据</small>}
            </label>)}
          </div>
          <p className="sheet-hint">{basis?.model} · {photo ? "照片" : "文字"}识别{basis?.elapsed_ms != null && ` · ${(basis.elapsed_ms / 1000).toFixed(2)} 秒`}<br />可调整可食克数，面条按下锅前重量。配方和用油会影响估值。</p>
          <Label htmlFor={`${prefix}-meal-title`}>保存的菜名</Label>
          <Input id={`${prefix}-meal-title`} value={title} onChange={e => setTitle(e.target.value)} />
          <Button type="button" disabled={!adjusted || !title.trim()} onClick={() => adjusted && finish(adjusted)}>采用估值，返回记录</Button>
        </>}
      </section>
      <button type="button" className="meal-return" disabled={disabled} onClick={() => finish()}>{answer ? "不采用，返回记录" : "取消，返回记录"}</button>
    </>;
  }

  return <>
    <div className="journal-segment" role="group" aria-label="餐次">
      {mealSlots.map(slot => <button key={slot} type="button" aria-pressed={meal.slot === slot} disabled={disabled}
        onClick={() => onChange({ ...meal, slot: meal.slot === slot ? undefined : slot })}>{slot}</button>)}
    </div>
    <div className="grid gap-2">
      <Label htmlFor={`${prefix}-note`}>这餐吃了什么？</Label>
      <Input id={`${prefix}-note`} value={meal.note} placeholder={TABS[0].hint} required disabled={disabled}
        onChange={e => resetEstimate(e.target.value, meal.manual)} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden disabled={disabled} onChange={e => choose(e.currentTarget)} />
      <input ref={album} type="file" accept="image/*" hidden disabled={disabled} onChange={e => choose(e.currentTarget)} />
      <div className="meal-tools" role="group" aria-label="AI 估算热量">
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => camera.current?.click()}><Camera />拍照</Button>
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => album.current?.click()}><ImagePlus />相册</Button>
        <Button type="button" variant="secondary" disabled={disabled || !meal.note.trim()} onClick={() => void prepare()}><Sparkles />文字估算</Button>
      </div>
      <p className="sheet-hint">可只记菜名。拍照或文字估算需确认后才发给 AI。</p>
    </div>
    <div className="grid gap-2">
      <Label htmlFor={`${prefix}-value`}>热量（kcal，选填）</Label>
      <div className="meal-energy">
        <Input id={`${prefix}-value`} inputMode="decimal" placeholder="手填或留空" disabled={disabled}
          value={result?.value ?? meal.manual} aria-describedby="meal-hint"
          onChange={e => resetEstimate(meal.note, e.target.value)} />
        <Button type="button" variant="secondary" disabled={disabled || !meal.note.trim()} onClick={calculate}>
          <Calculator />本机估算
        </Button>
      </div>
      <ErrorNotice message={meal.error} />
      <div id="meal-hint" className="sheet-hint" aria-live="polite">
        {result ? <>
          <p className="text-primary">{result.estimate_basis?.input_type ? "AI 辅助估算" : "本机估算"}约 {result.value} kcal · <button type="button" disabled={disabled} className="underline"
            onClick={() => resetEstimate(meal.priorNote ?? meal.note, meal.manual)}>撤销估算</button></p>
          <p>{result.matched.join("、")}。{!result.estimate_basis?.input_type && (result.value ?? 0) >= 10 && "总量按 10 kcal 取整。"}</p>
        </> : retained ? <p>{changed ? "内容已修改，仍保留原估算。分量有变时请重新估算或手填。" : "当前为估算值，手动修改热量后将不再标为估算。"}</p> :
          <p>本机估算仅支持蒸米饭和带骨鸡腿，每份默认 150 g。</p>}
      </div>
    </div>
  </>;
}

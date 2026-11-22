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
import { checkModelConnection, type Goals, type ModelCheck } from "../../api";

export function GoalsSheet({
  open,
  onOpenChange,
  goals,
  onSave,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goals: Goals;
  onSave: (next: Goals) => void;
  onReset: () => void;
}) {
  const [weight, setWeight] = useState("");
  const [sleep, setSleep] = useState("");
  const [exercise, setExercise] = useState("");
  const [modelCheck, setModelCheck] = useState<ModelCheck | null>(null);
  const [checkingModel, setCheckingModel] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWeight(goals.target_weight_kg != null ? String(goals.target_weight_kg) : "");
    setSleep(goals.target_sleep_hours != null ? String(goals.target_sleep_hours) : "");
    setExercise(
      goals.target_exercise_minutes != null ? String(goals.target_exercise_minutes) : "",
    );
  }, [open, goals]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[430px] rounded-t-2xl px-4 pb-8">
        <SheetHeader className="px-0">
          <SheetTitle>我的目标</SheetTitle>
          <SheetDescription>设置后会用于生成建议。</SheetDescription>
        </SheetHeader>
        <form
          className="mt-4 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave({
              target_weight_kg: weight ? Number(weight) : null,
              target_sleep_hours: sleep ? Number(sleep) : null,
              target_exercise_minutes: exercise ? Number(exercise) : null,
            });
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="goal-weight">目标体重（kg）</Label>
            <Input
              id="goal-weight"
              type="number"
              min="0.1"
              step="0.1"
              inputMode="decimal"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="goal-sleep">每晚睡眠（小时）</Label>
            <Input
              id="goal-sleep"
              type="number"
              min="0.1"
              step="0.1"
              inputMode="decimal"
              value={sleep}
              onChange={(e) => setSleep(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="goal-exercise">每天运动（分钟）</Label>
            <Input
              id="goal-exercise"
              type="number"
              min="0.1"
              step="0.1"
              inputMode="decimal"
              value={exercise}
              onChange={(e) => setExercise(e.target.value)}
            />
          </div>
          <Button type="submit">保存目标</Button>
        </form>
        <section className="mt-6 grid gap-2 border-t pt-4">
          <h3 className="text-sm font-medium">模型服务</h3>
          <p className="text-xs text-muted-foreground">检查会向已配置的服务发送一条最小请求，不包含健康记录，可能产生少量费用。</p>
          <Button
            type="button"
            variant="outline"
            disabled={checkingModel}
            onClick={async () => {
              setCheckingModel(true);
              try {
                setModelCheck(await checkModelConnection());
              } catch {
                setModelCheck({ status: "failed", message: "连接检查失败。" });
              } finally {
                setCheckingModel(false);
              }
            }}
          >
            {checkingModel ? "检查中…" : "检查模型连接"}
          </Button>
          {modelCheck && <p role="status" className="text-xs text-muted-foreground">{modelCheck.message}</p>}
        </section>
        <section className="mt-4 grid gap-2 border-t pt-4">
          <h3 className="text-sm font-medium">数据管理</h3>
          <p className="text-xs text-muted-foreground">清空所有健康记录和目标；不会触发自动清除。</p>
          <Button type="button" variant="destructive" onClick={onReset}>清空全部数据…</Button>
        </section>
      </SheetContent>
    </Sheet>
  );
}

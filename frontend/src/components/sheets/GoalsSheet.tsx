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
import { checkModelConnection, getModelConfig, saveModelConfig, type Goals, type ModelCheck, type ModelConfig } from "../../api";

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
  const [modelConfig, setModelConfig] = useState<ModelConfig | null>(null);
  const [modelBaseUrl, setModelBaseUrl] = useState("");
  const [modelName, setModelName] = useState("");
  const [modelKey, setModelKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [configMessage, setConfigMessage] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [checkingModel, setCheckingModel] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWeight(goals.target_weight_kg != null ? String(goals.target_weight_kg) : "");
    setSleep(goals.target_sleep_hours != null ? String(goals.target_sleep_hours) : "");
    setExercise(
      goals.target_exercise_minutes != null ? String(goals.target_exercise_minutes) : "",
    );
  }, [open, goals]);

  useEffect(() => {
    if (!open) return;
    setModelKey("");
    setClearKey(false);
    setConfigMessage("");
    getModelConfig()
      .then((config) => {
        setModelConfig(config);
        setModelBaseUrl(config.base_url);
        setModelName(config.model);
      })
      .catch(() => setConfigMessage("读取模型配置失败，请确认后端服务正在运行。"));
  }, [open]);

  async function saveModelSettings() {
    setSavingConfig(true);
    setConfigMessage("");
    try {
      const saved = await saveModelConfig({
        base_url: modelBaseUrl,
        model: modelName,
        ...(modelKey ? { api_key: modelKey } : {}),
        clear_api_key: clearKey,
      });
      setModelConfig(saved);
      setModelKey("");
      setClearKey(false);
      setConfigMessage("模型配置已保存在本机后端。密钥不会回传到页面。 ");
    } catch (error) {
      setConfigMessage(`保存失败：${(error as Error).message}`);
    } finally {
      setSavingConfig(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-h-[calc(100dvh-1rem)] max-w-[430px] overflow-y-auto overscroll-contain rounded-t-2xl px-4 pb-8">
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
        <section className="mt-6 grid gap-3 border-t pt-4">
          <div>
            <h3 className="text-sm font-medium">模型服务（OpenAI 兼容）</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              填服务基础地址（通常到 /v1）和模型名称。密钥由本机后端保存到操作系统凭据保管库，不会写入 .env 或回传到页面。
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-base-url">服务基础地址</Label>
            <Input id="llm-base-url" type="url" value={modelBaseUrl} onChange={(event) => setModelBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-model">模型名称</Label>
            <Input id="llm-model" value={modelName} onChange={(event) => setModelName(event.target.value)} placeholder="模型 ID" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-key">API 密钥</Label>
            <Input
              id="llm-key"
              type="password"
              autoComplete="new-password"
              value={modelKey}
              onChange={(event) => setModelKey(event.target.value)}
              placeholder={modelConfig?.api_key_set ? "已有密钥；留空表示不更改" : "输入 API 密钥"}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={clearKey} onChange={(event) => setClearKey(event.target.checked)} />
            显式清除系统凭据保管库中的密钥
          </label>
          {modelConfig?.environment_overrides.length ? (
            <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
              后端环境变量 {modelConfig.environment_overrides.join("、")} 优先于页面配置；环境变量存在时需先在启动环境中修改它。
            </p>
          ) : null}
          <Button type="button" disabled={savingConfig || !modelBaseUrl.trim() || !modelName.trim()} onClick={saveModelSettings}>
            {savingConfig ? "保存中…" : "保存模型配置"}
          </Button>
          {configMessage && <p role="status" className="text-xs text-muted-foreground">{configMessage}</p>}
          <div className="grid gap-2 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              连接检查发送一条不含健康数据的测试消息，但供应商可能收费。生成建议会把所选日期和近 7 天相关健康记录发送给所选服务，也可能产生费用。
            </p>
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
          </div>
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

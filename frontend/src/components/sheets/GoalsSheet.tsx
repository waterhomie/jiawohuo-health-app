import { useEffect, useState } from "react";
import { InfoPopover } from "@/components/InfoPopover";
import { ErrorNotice } from "@/components/Feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { checkModelConnection, errorMessage, getModelConfig, saveModelConfig, type Goals, type ModelCheck, type ModelConfig } from "../../api";

export function GoalsSheet({
  open,
  onOpenChange,
  goals,
  onSave,
  onReset,
  saving,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goals: Goals;
  onSave: (next: Goals) => void;
  onReset: () => void;
  saving: boolean;
  error: string;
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
  const modelChanged = modelConfig && (modelBaseUrl !== modelConfig.base_url || modelName !== modelConfig.model || Boolean(modelKey) || clearKey);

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
    setModelCheck(null);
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
    setModelCheck(null);
    try {
      const saved = await saveModelConfig({
        base_url: modelBaseUrl,
        model: modelName,
        ...(modelKey ? { api_key: modelKey } : {}),
        clear_api_key: clearKey,
      });
      setModelConfig(saved);
      setModelBaseUrl(saved.base_url);
      setModelName(saved.model);
      setModelKey("");
      setClearKey(false);
      setConfigMessage("模型配置已保存。");
    } catch (error) {
      setConfigMessage(`保存失败：${errorMessage(error)}`);
    } finally {
      setSavingConfig(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader><SheetTitle>设置</SheetTitle></SheetHeader>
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
          <h3 className="font-semibold">我的目标</h3>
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
          <ErrorNotice message={error} />
          <Button type="submit" disabled={saving}>{saving ? "保存中…" : "保存目标"}</Button>
        </form>
        <section className="mt-6 grid gap-3 border-t pt-4" onChange={() => { setModelCheck(null); setConfigMessage(""); }}>
          <div className="journal-label-row">
            <h3 className="font-semibold">模型服务</h3>
            <InfoPopover label="模型配置说明">
              需要 OpenAI 兼容服务的基础地址（通常以 /v1 结尾）和模型名称。密钥保存在本机系统凭据保管库。
            </InfoPopover>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-base-url">服务基础地址</Label>
            <Input id="llm-base-url" type="url" value={modelBaseUrl} onChange={(event) => setModelBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-model">模型 ID</Label>
            <Input id="llm-model" value={modelName} onChange={(event) => setModelName(event.target.value)} placeholder="填写 API 文档中的 model 值" />
            <p className="text-xs text-muted-foreground">填写服务商 API 文档中的 model 值，不是模型版本展示名。</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-key">API 密钥</Label>
            <Input
              id="llm-key"
              type="password"
              autoComplete="new-password"
              value={modelKey}
              onChange={(event) => setModelKey(event.target.value)}
              placeholder={modelConfig?.api_key_set ? "留空保留现有密钥" : undefined}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={clearKey} onChange={(event) => setClearKey(event.target.checked)} />
            清除已保存的密钥
          </label>
          {modelConfig?.environment_overrides.length ? (
            <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
              后端环境变量 {modelConfig.environment_overrides.join("、")} 优先于页面配置；环境变量存在时需先在启动环境中修改它。
            </p>
          ) : null}
          <Button type="button" disabled={savingConfig || checkingModel || !modelBaseUrl.trim() || !modelName.trim()} onClick={saveModelSettings}>
            {savingConfig ? "保存中…" : "保存模型配置"}
          </Button>
          {configMessage && <p role="status" className="text-xs text-muted-foreground">{configMessage}</p>}
          <div className="grid gap-2 border-t pt-3">
            <div className="journal-label-row">
              <Button
                type="button"
                variant="outline"
                disabled={checkingModel || savingConfig || Boolean(modelChanged)}
                onClick={async () => {
                  setModelCheck(null);
                  setCheckingModel(true);
                  try {
                    setModelCheck(await checkModelConnection());
                  } catch (error) {
                    setModelCheck({ status: "failed", message: `连接检查失败：${errorMessage(error)}` });
                  } finally {
                    setCheckingModel(false);
                  }
                }}
              >
                {checkingModel ? "检查中…" : "检查模型连接"}
              </Button>
              <InfoPopover label="连接检查说明">检查会发送一条测试消息，可能产生费用。测试消息不包含健康记录。</InfoPopover>
            </div>
            {modelChanged ? (
              <p role="status" className="text-xs text-muted-foreground">请先保存修改，再检查模型连接。</p>
            ) : modelCheck && (
              <p role="status" className={modelCheck.status === "failed" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{modelCheck.message}</p>
            )}
          </div>
        </section>
        <section className="mt-4 grid gap-2 border-t pt-4">
          <h3 className="text-sm font-medium">数据管理</h3>
          <Button type="button" variant="destructive" onClick={onReset}>清空全部数据…</Button>
        </section>
      </SheetContent>
    </Sheet>
  );
}

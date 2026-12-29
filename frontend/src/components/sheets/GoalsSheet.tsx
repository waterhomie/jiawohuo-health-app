import { useEffect, useState } from "react";
import { ChevronRight, Cpu, Target, Trash2 } from "lucide-react";
import { ErrorNotice } from "@/components/Feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { checkModelConnection, errorMessage, getModelConfig, saveModelConfig, type Goals, type ModelCheck, type ModelConfig } from "../../api";

export function ModelSettings({ onModelChange }: { onModelChange: (config: ModelConfig) => void }) {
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
    let active = true;
    getModelConfig().then((config) => {
      if (!active) return;
      setModelConfig(config);
      setModelBaseUrl(config.base_url);
      setModelName(config.model);
      onModelChange(config);
    }).catch(() => { if (active) setConfigMessage("读取模型配置失败，请确认后端服务正在运行。"); });
    return () => { active = false; };
  }, [onModelChange]);

  async function saveModelSettings() {
    setSavingConfig(true);
    setConfigMessage("");
    setModelCheck(null);
    try {
      const saved = await saveModelConfig({
        base_url: modelBaseUrl, model: modelName,
        ...(modelKey ? { api_key: modelKey } : {}), clear_api_key: clearKey,
      });
      setModelConfig(saved);
      onModelChange(saved);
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

  async function check() {
    setCheckingModel(true);
    try {
      setModelCheck(await checkModelConnection());
    } catch (error) {
      setModelCheck({ status: "failed", message: `连接检查失败：${errorMessage(error)}` });
    } finally {
      setCheckingModel(false);
    }
  }

  return <section className="journal-form">
    <p className="sheet-hint">使用兼容 Chat Completions 的服务。密钥保存在本机系统凭据保管库，只有本机可以修改配置。</p>
    <fieldset className="journal-form" disabled={!modelConfig || savingConfig || checkingModel} onChange={() => { setModelCheck(null); setConfigMessage(""); }}>
      <div className="grid gap-2">
        <Label htmlFor="llm-base-url">服务基础地址</Label>
        <Input id="llm-base-url" type="url" value={modelBaseUrl} onChange={(event) => setModelBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="llm-model">模型 ID</Label>
        <Input id="llm-model" value={modelName} onChange={(event) => setModelName(event.target.value)} placeholder="填写 API 文档中的 model 值" />
        <p className="sheet-hint">请填写服务商的模型 ID。拍照估算还需模型支持图片输入，文字连通不代表能识图。</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="llm-key">API 密钥</Label>
        <Input id="llm-key" type="password" autoComplete="new-password" value={modelKey} disabled={clearKey}
          onChange={(event) => setModelKey(event.target.value)} placeholder={modelConfig?.api_key_set ? "留空保留现有密钥" : undefined} />
      </div>
      {modelConfig?.api_key_set && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={clearKey} onChange={(event) => { setClearKey(event.target.checked); setModelKey(""); }} />清除已保存的密钥
      </label>}
      {!!modelConfig?.environment_overrides.length && <p className="sheet-hint">后端环境变量 {modelConfig.environment_overrides.join("、")} 优先于页面配置，请在启动环境中修改。</p>}
      <Button disabled={!modelBaseUrl.trim() || !modelName.trim()} onClick={saveModelSettings}>{savingConfig ? "保存中…" : "保存模型配置"}</Button>
    </fieldset>
    {configMessage && <p role="status">{configMessage}</p>}
    <div className="grid gap-2 border-t pt-3">
      <p className="sheet-hint">检查会发送一条不含健康记录的测试消息，可能产生费用。</p>
      <Button variant="outline" disabled={checkingModel || savingConfig || !modelConfig || !!modelChanged} onClick={check}>
        {checkingModel ? "检查中…" : "检查模型连接"}
      </Button>
      {modelChanged ? <p role="status" className="sheet-hint">请先保存修改，再检查模型连接。</p> : modelCheck &&
        <p role="status" className={modelCheck.status === "failed" ? "text-destructive" : "text-primary"}>{modelCheck.message}</p>}
    </div>
  </section>;
}

const goalFields = [
  ["target_weight_kg", "weight", "目标体重（kg）"],
  ["target_sleep_hours", "sleep", "每晚睡眠（小时）"],
  ["target_exercise_minutes", "exercise", "每天运动（分钟）"],
] as const;

export function GoalsSheet({ open, onOpenChange, goals, onSave, onReset, onModelChange, saving, error }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goals: Goals;
  onSave: (next: Goals) => void;
  onReset: () => void;
  onModelChange: (model: ModelConfig) => void;
  saving: boolean;
  error: string;
}) {
  const [page, setPage] = useState<"设置" | "我的目标" | "模型服务">("设置");
  return <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={(next) => { if (!next) setPage("设置"); }}>
    <SheetContent side="bottom" className="journal-sheet">
      <SheetHeader><SheetTitle>{page}</SheetTitle></SheetHeader>
      {page === "设置" && <div className="journal-panel sheet-menu">
        <button onClick={() => setPage("我的目标")}><Target /><span>我的目标<small>体重、睡眠和运动时长</small></span><ChevronRight /></button>
        <button onClick={() => setPage("模型服务")}><Cpu /><span>模型服务<small>选择供应商、模型和密钥，检查连接</small></span><ChevronRight /></button>
        <button className="text-destructive" onClick={onReset}><Trash2 /><span>清空全部数据…<small>查看影响范围后再确认</small></span><ChevronRight /></button>
      </div>}
      {page === "我的目标" && <form className="journal-form" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const next = { ...goals };
        for (const [field] of goalFields) next[field] = fields.get(field) ? Number(fields.get(field)) : null;
        onSave(next);
      }}>
        {goalFields.map(([field, name, label]) => <div className="grid gap-2" key={field}>
          <Label htmlFor={`goal-${name}`}>{label}</Label>
          <Input id={`goal-${name}`} name={field} type="number" min="0.1" step="0.1" inputMode="decimal" defaultValue={goals[field] ?? ""} placeholder="未设置" />
        </div>)}
        <ErrorNotice message={error} />
        <Button type="submit" disabled={saving}>{saving ? "保存中…" : "保存目标"}</Button>
      </form>}
      {page === "模型服务" && <ModelSettings onModelChange={onModelChange} />}
      {page !== "设置" && <Button variant="ghost" disabled={saving} onClick={() => setPage("设置")}>返回设置</Button>}
    </SheetContent>
  </Sheet>;
}

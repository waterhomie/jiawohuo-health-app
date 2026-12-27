import { useEffect, useState } from "react";
import { ChevronRight, Info, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorNotice } from "@/components/Feedback";
import { ModelSettings } from "./sheets/GoalsSheet";
import { errorMessage, getModelConfig, interpret, type Category, type Interpret, type ModelConfig } from "@/api";
import { shortDate } from "@/lib/metrics";
import { today } from "@/lib/time";

function rangeStart(end: string, range: string) {
  const d = new Date(end);
  if (range !== "quarter") {
    d.setUTCDate(d.getUTCDate() + 1 - Number(range));
    return d.toISOString().slice(0, 10);
  }
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 0));
  last.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()) + 1);
  return last.toISOString().slice(0, 10);
}

const focus = {
  diet: { title: "饮食解读", hint: "饮食的统计摘要，包括热量、进餐时点和常见食物词提及天数" },
  exercise: { title: "运动解读", hint: "运动时长、步数和活动频率的统计摘要及运动目标" },
  sleep: { title: "睡眠解读", hint: "睡眠时长、短睡天数和作息波动的统计摘要及睡眠目标" },
  overview: { title: "综合解读", hint: "饮食、运动、睡眠的统计摘要和相关目标" },
};

export function AdvicePanel({ category, date, model, onModelChange, compact = false }: {
  category: Category | "overview";
  date: string;
  model: ModelConfig | null;
  onModelChange: (model: ModelConfig) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<"confirm" | "model" | "range" | "preview" | "result">("confirm");
  const [range, setRange] = useState("28");
  const [from, setFrom] = useState(() => rangeStart(date, "28"));
  const [until, setUntil] = useState(date);
  const [preview, setPreview] = useState<{ key: string; data?: Interpret; error?: string }>();
  const [verified, setVerified] = useState(false);
  const [result, setResult] = useState<Interpret>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const custom = range === "custom";
  const end = custom ? until : date;
  const start = custom ? from : rangeStart(date, range);
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const valid = days >= 1 && days <= 92 && end <= today();
  const rangeName = custom ? "自定义日期" : range === "quarter" ? "近三个月" : `近 ${range} 天`;
  const key = `${category}/${start}/${end}`;
  const local = preview?.key === key ? preview.data : undefined;
  const canRead = valid && !!local?.basis.length;
  const configured = !!(model?.base_url && model.model && model.api_key_set);
  const title = `AI ${focus[category].title}`;
  const invalid = "请按先后顺序选择日期，最多 92 天，不能晚于今天。";
  const heading = { confirm: `确认 ${title}`, model: "模型服务", range: "解读范围", preview: "将发送的摘要", result: result?.mock ? "本机统计" : title };

  useEffect(() => {
    if (!open || !valid) return;
    let active = true;
    interpret(category, end, days, "preview").then((data) => {
      if (active) setPreview({ key, data });
    }).catch((e) => { if (active) setPreview({ key, error: errorMessage(e) }); });
    return () => { active = false; };
  }, [category, days, end, key, open, valid]);

  useEffect(() => {
    if (!open || panel !== "confirm") return;
    let active = true;
    setVerified(false);
    getModelConfig().then((config) => {
      if (active) { onModelChange(config); setVerified(true); }
    }).catch(() => { if (active) setError("未能读取模型配置，仍可查看本机统计。"); });
    return () => { active = false; };
  }, [open, panel, onModelChange]);

  async function ask() {
    if (busy || !canRead || !configured || !verified) return;
    setBusy(true);
    setError("");
    try {
      setResult(await interpret(category, end, days, "send"));
      setPanel("result");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className={compact ? "compact-advice" : "advice-link"} onClick={() => { setVerified(false); setPreview(undefined); setOpen(true); setError(""); }}>
      <Sparkles aria-hidden="true" />
      {compact ? title : <>
        <span><strong>{title}</strong>{category === "overview" && <em>确认后发送</em>}
          <small>{category === "overview" && `${configured ? model.model : "未配置模型"}　·　`}{rangeName}{valid && `（${shortDate(start)} – ${shortDate(end)}）`}</small>
        </span>
        <span>{busy ? "生成中…" : panel === "result" ? "查看结果" : "选模型和范围"}<ChevronRight /></span>
      </>}
    </button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" className="journal-sheet advice-sheet" key={panel}>
        <SheetHeader><SheetTitle>{heading[panel]}</SheetTitle></SheetHeader>
        {panel === "confirm" && <>
          <div className="journal-panel sheet-menu">
            <button disabled={busy} onClick={() => setPanel("model")}>
              <span><small>模型服务{model?.base_url && ` · ${model.base_url}`}</small>{configured ? model.model : "未配置模型"}</span>
              <b>更换服务或模型</b><ChevronRight />
            </button>
            <button disabled={busy} onClick={() => setPanel("range")}>
              <span><small>解读范围 · {rangeName}</small>{valid ? `${start.replaceAll("-", ".")} – ${end.replaceAll("-", ".")}` : "请检查日期"}</span>
              <b>更改日期</b><ChevronRight />
            </button>
          </div>
          <section className="journal-panel disclosure">
            <h3>会发送哪些数据？</h3>
            <p>仅发送{focus[category].hint}。</p>
            <p>不发送原始备注、逐日明细或体重。</p>
            <p aria-live="polite">{!valid ? invalid : local ? local.basis.length ? local.text : "这段时间暂无相关记录，换个日期试试。" : preview?.key === key && preview.error || "正在核对记录…"}</p>
            <button disabled={busy || !canRead} onClick={() => setPanel("preview")}>预览将发送的摘要<ChevronRight /></button>
          </section>
          <ErrorNotice message={error} />
          <p className="sheet-hint flex items-center gap-2"><Info className="size-4" />{configured ? "模型服务商可能会收取费用。" : "未配置模型时，可直接查看本机统计。"}</p>
          <Button disabled={busy || !canRead || !verified || !configured} onClick={ask}>
            {busy ? "正在生成解读…" : "发送摘要并生成解读"}
          </Button>
          <Button variant={configured ? "ghost" : "secondary"} disabled={!canRead || busy} onClick={() => { setResult(local); setPanel("result"); }}>只看本机统计</Button>
        </>}
        {panel === "range" && <fieldset className="journal-form">
          <div className="range-grid">
            {["7", "14", "28", "90", "quarter", "custom"].map((r) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>
              {r === "quarter" ? "近三个月" : r === "custom" ? "自定义日期" : `近 ${r} 天`}
            </button>)}
          </div>
          {custom ? <>
            <label>开始日期<input aria-label="解读开始日期" type="date" value={from} max={until || today()} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>结束日期<input aria-label="解读结束日期" type="date" value={until} max={today()} onChange={(e) => setUntil(e.target.value)} /></label>
          </> : <p>{start} 至 {end}</p>}
          <ErrorNotice message={valid ? "" : invalid} />
          <p className="sheet-hint">解读范围独立于趋势图表，最多可选 92 天。</p>
        </fieldset>}
        {panel === "model" && <ModelSettings onModelChange={onModelChange} />}
        {panel === "preview" && <div className="journal-panel advice-result">
          <p className="sheet-hint">以下为本机计算的统计摘要，尚未发送。</p>
          {local?.statistics.map((line, i) => <p key={i}>{line}</p>)}
        </div>}
        {panel === "result" && result && <AdviceCard result={result} />}
        {panel !== "confirm" && <Button variant={panel === "range" ? "default" : "ghost"} disabled={panel === "range" && !valid}
          onClick={() => { setError(""); setPanel("confirm"); }}>{panel === "range" ? "使用这个范围" : "返回确认"}</Button>}
      </SheetContent>
    </Sheet>
  </>;
}

function AdviceCard({ result }: { result: Interpret }) {
  return <section className="journal-panel advice-result" aria-live="polite">
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant="secondary">{result.mock ? "本机统计 · 非 AI 生成" : "AI 生成"}</Badge>
      {result.model && <span>请求模型：{result.model}</span>}
      {result.elapsed_ms != null && <span>{(result.elapsed_ms / 1000).toFixed(2)} 秒</span>}
      {result.total_tokens != null && <span>{result.total_tokens.toLocaleString()} tokens</span>}
    </div>
    {result.mock && result.fallback_reason && <p role="status" className="sheet-hint">{result.fallback_reason}</p>}
    <p className="text-lg font-semibold">{result.text}</p>
    {result.observation && <p>{result.observation}</p>}
    <div className="rounded-xl bg-accent px-3 py-2.5">
      <h3 className="mb-1 text-xs font-semibold text-primary">{result.mock ? "下一步" : "下周试一件事"}</h3>
      <p>{result.suggestion}</p>
    </div>
    {result.statistics.length > 0 && <details>
      <summary>查看统计依据</summary>
      <ul>{result.statistics.map((line, index) => <li key={index}>{line}</li>)}</ul>
    </details>}
    {result.basis.length > 0 && <details>
      <summary>查看逐日依据（{result.basis.length} 天）</summary>
      <ul>{result.basis.map((b) => <li key={b}>{b}</li>)}</ul>
    </details>}
  </section>;
}

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorNotice } from "@/components/Feedback";
import { InfoPopover } from "@/components/InfoPopover";
import { errorMessage, interpret, overview, type Category, type Interpret } from "@/api";
import { TABS } from "@/constants";
import { today } from "@/lib/time";

function offsetDay(iso: string, offset: number) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function rangeStart(end: string, range: string) {
  if (range !== "quarter") return offsetDay(end, 1 - Number(range));
  const d = new Date(end);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 0));
  last.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()) + 1);
  return last.toISOString().slice(0, 10);
}

const focus = {
  diet: { title: "饮食解读", hint: "记录热量、进餐时点与常见食物" },
  exercise: { title: "运动解读", hint: "活动频率、计时时长与步数变化" },
  sleep: { title: "睡眠解读", hint: "睡眠时长、短睡天数与作息波动" },
  overview: { title: "综合解读", hint: "分段趋势、同日对照与次日睡眠" },
};

export function AdvicePanel({ category, date }: { category: Category | "overview"; date: string }) {
  const [range, setRange] = useState("28");
  const [from, setFrom] = useState(() => rangeStart(date, "28"));
  const [until, setUntil] = useState(date);
  const [preview, setPreview] = useState<{ key: string; label?: string; empty?: boolean; error?: string }>();
  const [result, setResult] = useState<Interpret>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const custom = range === "custom";
  const end = custom ? until : date;
  const start = custom ? from : rangeStart(date, range);
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const valid = days >= 1 && days <= 92 && end <= today();
  const key = `${category}/${start}/${end}`;
  const coverage = preview?.key === key ? preview : undefined;
  const combined = category === "overview";

  useEffect(() => {
    if (!valid) return;
    let active = true;
    overview(days, end).then(({ categories }) => {
      if (!active) return;
      const counts = TABS.filter((tab) => category === "overview" || tab.key === category)
        .map((tab) => ({ label: tab.label, n: categories[tab.key].all_recorded_days }));
      setPreview({ key, empty: counts.every((item) => !item.n), label: counts.map(({ label, n }) => `${label} ${n}/${days} 天`).join(" · ") });
    }).catch((e) => { if (active) setPreview({ key, error: errorMessage(e) }); });
    return () => { active = false; };
  }, [category, days, end, key, valid]);

  async function ask() {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await interpret(category, end, days));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="advice-title" className={`journal-panel grid min-w-0 gap-2 ${combined ? "mb-5" : ""}`}>
      <div className="journal-section-heading">
        <div className="flex items-center gap-1">
          <h2 id="advice-title" className="journal-panel-title"><Sparkles aria-hidden="true" />AI {focus[category].title}</h2>
          <InfoPopover label="记录解读说明">解读范围独立于下方图表。{combined ? "只在概览对照不同类别：按配对日的中位数分组，每组至少 5 个样本，只描述差异，不推断因果。" : "只分析本页类别。"}模型只收到本机计算的统计摘要和相关目标，不发送原始备注、体重或逐日明细。{category === "diet" && "常见食物词在本机匹配，仅发送提及天数，不能代表完整食谱。"}</InfoPopover>
        </div>
        <Button className="journal-primary" onClick={() => void ask()} disabled={!valid || busy || !coverage?.label || coverage.empty}>
          {busy ? "生成中…" : result ? "重新生成" : "生成解读"}
        </Button>
      </div>
      <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-center gap-2 text-sm" onChange={() => { setResult(undefined); setError(""); }}>
        <select className="rounded-lg border bg-background px-2 py-2" aria-label="解读范围" value={range} onChange={(e) => setRange(e.target.value)}>
          {[7, 14, 28, 90].map((n) => <option key={n} value={n}>近 {n} 天</option>)}
          <option value="quarter">近三个月</option>
          <option value="custom">自定义日期</option>
        </select>
        {custom ? <>
          <label className="flex items-center gap-1">从<input aria-label="解读开始日期" className="min-w-0 rounded-lg border px-2 py-2" type="date" value={from} max={until || today()} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex items-center gap-1">至<input aria-label="解读结束日期" className="min-w-0 rounded-lg border px-2 py-2" type="date" value={until} max={today()} onChange={(e) => setUntil(e.target.value)} /></label>
        </> : <span className="text-xs text-muted-foreground tabular-nums">{start} 至 {end}</span>}
      </fieldset>
      <p className="text-sm">{focus[category].hint}</p>
      <p className="text-xs text-muted-foreground" aria-live="polite">{!valid ? "请按先后顺序选择日期，最多 92 天，不能晚于今天。" : coverage?.error || (coverage?.empty ? "这段时间暂无相关记录，换个日期试试。" : coverage?.label || "正在核对记录…")}</p>
      <p className="text-xs text-muted-foreground">生成时会发送统计摘要{category === "diet" && "（含常见食物词提及天数）"}至模型服务，可能产生费用。</p>
      {error && <ErrorNotice message={error} />}
      {result && <div className="journal-reveal" aria-live="polite"><AdviceCard result={result} /></div>}
    </section>
  );
}

function AdviceCard({ result }: { result: Interpret }) {
  return (
    <Card className="gap-2 border-l-2 border-l-primary p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary">{result.mock ? "本地统计 · 非 AI 生成" : "AI 生成"}</Badge>
        {result.model && <span>请求模型：{result.model}</span>}
        {result.elapsed_ms != null && <span>{(result.elapsed_ms / 1000).toFixed(2)} 秒</span>}
        {result.total_tokens != null && <span>{result.total_tokens.toLocaleString()} tokens</span>}
      </div>
      {result.mock && result.fallback_reason && <p role="status" className="text-xs text-muted-foreground">{result.fallback_reason}</p>}
      <p className="text-base font-semibold text-pretty">{result.text}</p>
      {result.observation && <p className="text-sm text-pretty">{result.observation}</p>}
      <div className="rounded-xl bg-muted px-3 py-2.5">
        <h3 className="mb-1 text-xs font-semibold text-primary">{result.mock ? "下一步" : "下周试一件事"}</h3>
        <p className="text-sm text-pretty">{result.suggestion}</p>
      </div>
      {result.statistics.length > 0 && (
        <details className="border-t text-xs text-muted-foreground">
          <summary className="cursor-pointer py-2 font-medium">查看统计依据</summary>
          <ul className="max-h-64 space-y-2 overflow-y-auto leading-relaxed">
            {result.statistics.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </details>
      )}
      {result.basis.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer py-2">查看逐日依据（{result.basis.length} 天）</summary>
          <ul className="max-h-48 space-y-2 overflow-y-auto">
            {result.basis.map((b) => <li key={b}>{b}</li>)}
          </ul>
        </details>
      )}
    </Card>
  );
}

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Info, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorNotice } from "@/components/Feedback";
import { ModelSettings } from "./sheets/GoalsSheet";
import { errorMessage, getModelConfig, interpret, type Category, type Interpret, type ModelConfig } from "@/api";
import { names, shortDate } from "@/lib/metrics";
import { today } from "@/lib/time";
import { adviceRanges, adviceStart, initialAdviceRange, type AdviceRange, type OverviewPeriod } from "@/lib/overviewPeriod";
import { DatePicker } from "./DatePicker";

const topics = ["diet", "exercise", "sleep"] as const;
const focus = {
  diet: { title: "饮食解读", hint: "餐次、食物与常见搭配、记录热量和时间的汇总" },
  exercise: { title: "运动解读", hint: "活动类型、频率、时长、步数的汇总和运动目标" },
  sleep: { title: "睡眠解读", hint: "睡眠时长、作息时间的汇总和睡眠目标" },
  overview: { title: "综合解读", hint: "三项统计与对照，包括餐次和食物搭配、活动类型、作息、相关目标和本次优先项" },
};
const sources = {
  diet: { name: "世卫组织 · 健康饮食", url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet", principle: "食物多样化，适当搭配蔬果、豆类和全谷物。" },
  exercise: { name: "世卫组织 · 身体活动", url: "https://www.who.int/news-room/fact-sheets/detail/physical-activity", principle: "日常步行和骑行也算身体活动，尽量减少久坐。" },
  sleep: { name: "美国 NHLBI · 健康睡眠习惯", url: "https://www.nhlbi.nih.gov/health/sleep-deprivation/healthy-sleep-habits", principle: "给睡眠留出时间，睡前安静放松，减少强光干扰。" },
};

export function AdvicePanel({ category, date, period, model, onModelChange, compact = false }: {
  category: Category | "overview";
  date: string;
  period?: OverviewPeriod;
  model: ModelConfig | null;
  onModelChange: (model: ModelConfig) => void;
  compact?: boolean;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<"confirm" | "model" | "range" | "preview" | "result">("confirm");
  const initial = initialAdviceRange(date, period);
  const [range, setRange] = useState<AdviceRange>(initial.range);
  const [from, setFrom] = useState(initial.start);
  const [until, setUntil] = useState(date);
  const [priority, setPriority] = useState<Category | null>(null);
  const [preview, setPreview] = useState<{ key: string; data?: Interpret; error?: string }>();
  const [verified, setVerified] = useState(false);
  const [result, setResult] = useState<Interpret>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const custom = range === "custom";
  const end = custom ? until : date;
  const start = custom ? from : adviceStart(date, range);
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const valid = days >= 1 && days <= 92 && end <= today();
  const calendarRange = custom && start === initial.start && end === date && (period === "week" || period === "month");
  const rangeName = calendarRange ? (period === "week" ? "本周" : "本月") : adviceRanges[range];
  const dates = `${start.replaceAll("-", ".")} – ${end.replaceAll("-", ".")}`;
  const key = `${category}/${start}/${end}/${priority}`;
  const local = preview?.key === key ? preview.data : undefined;
  const missing = category === "overview" && local ? topics.filter(t => local.priority !== t && !local.others[t]) : [];
  const canRead = valid && !!local?.basis.length && (!priority || priority === local.priority);
  const configured = !!(model?.base_url && model.model && model.api_key_set);
  const title = `AI ${focus[category].title}`;
  const invalid = "请按先后顺序选择日期，最多 92 天，不能晚于今天。";
  const heading = { confirm: `确认 ${title}`, model: "模型服务", range: "解读范围", preview: "将发送的摘要", result: result?.mock ? "本机建议" : title };

  useEffect(() => {
    if (!open || !valid) return;
    let active = true;
    interpret(category, end, days, "preview", priority).then((data) => {
      if (active) setPreview({ key, data });
    }).catch((e) => { if (active) setPreview({ key, error: errorMessage(e) }); });
    return () => { active = false; };
  }, [category, days, end, key, open, priority, valid]);

  useEffect(() => {
    if (!open || panel !== "confirm") return;
    let active = true;
    setVerified(false);
    getModelConfig().then((config) => {
      if (active) { onModelChange(config); setVerified(true); }
    }).catch(() => { if (active) setError("未能读取模型配置，仍可查看本机建议。"); });
    return () => { active = false; };
  }, [open, panel, onModelChange]);

  async function ask() {
    if (busy || !canRead || !configured || !verified) return;
    setBusy(true);
    setError("");
    try {
      setResult(await interpret(category, end, days, "send", priority));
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
      <SheetContent side="bottom" className="journal-sheet advice-sheet" key={panel} initialFocus={headingRef}>
        <SheetHeader><SheetTitle ref={headingRef} tabIndex={-1} className="outline-none">{heading[panel]}</SheetTitle></SheetHeader>
        {panel === "confirm" && <>
          <div className="journal-panel sheet-menu">
            <button disabled={busy} onClick={() => setPanel("model")}>
              <span><small>模型服务{model?.base_url && ` · ${model.base_url}`}</small>{configured ? model.model : "未配置模型"}</span>
              <b>更换服务或模型</b><ChevronRight />
            </button>
            <button disabled={busy} onClick={() => setPanel("range")}>
              <span><small>解读范围 · {rangeName}{valid && (custom || range === "quarter") && ` · ${days} 天`}</small>{valid ? dates : "请检查日期"}</span>
              <b>更改日期</b><ChevronRight />
            </button>
          </div>
          {category === "overview" && <fieldset className="advice-priority" disabled={busy}>
            <legend>这次优先改善<span>有记录的项目都会解读</span></legend>
            <div className="journal-segment">
              <button aria-pressed={!priority} onClick={() => setPriority(null)}>自动</button>
              {topics.map(t => <button key={t} aria-pressed={priority === t} disabled={!local || missing.includes(t)}
                onClick={() => setPriority(t)}>{names[t]}</button>)}
            </div>
          </fieldset>}
          <section className="journal-panel disclosure">
            <h3>会发送哪些数据？</h3>
            <p>仅发送{focus[category].hint}。不发送原始备注、逐日明细或体重。</p>
            <p aria-live="polite">{!valid ? invalid : local ? local.basis.length ? `所选范围内有 ${local.basis.length} 天的相关记录。` : "这段时间暂无相关记录，换个日期试试。" : preview?.key === key && preview.error || "正在核对记录…"}
              {!!local?.basis.length && !!missing.length && `暂无${missing.map(t => names[t]).join("、")}记录。${canRead ? "" : "请选择自动或其他项目。"}`}
            </p>
            <button disabled={busy || !canRead} onClick={() => setPanel("preview")}>预览将发送的摘要<ChevronRight /></button>
          </section>
          <ErrorNotice message={error} />
          <p className="sheet-hint flex items-center gap-2"><Info className="size-4" />{configured ? "模型服务商可能会收取费用。" : "未配置模型时，可直接查看本机建议。"}</p>
          <Button disabled={busy || !canRead || !verified || !configured} onClick={ask}>
            {busy ? "正在生成解读…" : "发送摘要并生成解读"}
          </Button>
          <Button variant={configured ? "ghost" : "secondary"} disabled={!canRead || busy} onClick={() => { setResult(local); setPanel("result"); }}>只看本机建议，不发送</Button>
        </>}
        {panel === "range" && <fieldset className="journal-form">
          <div className="range-grid">
            {(Object.keys(adviceRanges) as AdviceRange[]).map((r) => <button key={r} aria-pressed={range === r} onClick={() => {
              if (r === "custom" && !custom) { setFrom(start); setUntil(end); }
              setRange(r);
            }}>{adviceRanges[r]}</button>)}
          </div>
          {custom && <>
            <div className="range-field">开始日期<DatePicker label="解读开始日期" value={from} max={until} onChange={setFrom} /></div>
            <div className="range-field">结束日期<DatePicker label="解读结束日期" value={until} onChange={setUntil} /></div>
          </>}
          {valid && <p className="range-dates" aria-live="polite">{dates}<strong>共 {days} 天</strong></p>}
          <ErrorNotice message={valid ? "" : invalid} />
          <p className="sheet-hint">{range === "quarter" ? "按日历回推三个月，天数随月份变化。" : "起止日期都计入，最多选择 92 天。"}</p>
        </fieldset>}
        {panel === "model" && <ModelSettings onModelChange={onModelChange} />}
        {panel === "preview" && <div className="journal-panel advice-result">
          <p className="sheet-hint">以下为本机计算的统计摘要，尚未发送。</p>
          {local?.statistics.map((line, i) => <p key={i}>{line}</p>)}
        </div>}
        {panel === "result" && result && <AdviceCard result={result} dates={dates} overview={category === "overview"} />}
        {panel !== "confirm" && <Button variant={panel === "range" ? "default" : "ghost"} disabled={panel === "range" && !valid}
          onClick={() => { setVerified(false); setError(""); setPanel("confirm"); }}>{panel === "range" ? "使用这个范围" : "返回确认"}</Button>}
      </SheetContent>
    </Sheet>
  </>;
}

function AdviceCard({ result, dates, overview }: { result: Interpret; dates: string; overview: boolean }) {
  const { priority, others } = result;
  const shown = topics.filter(t => t === priority || others[t]);
  const absent = topics.filter(t => !shown.includes(t));
  const evidence = shown.map(t => <div key={t} className="advice-evidence">
    {(t === priority ? result : others[t])?.evidence.map(line => <p key={line}>{line}</p>)}
  </div>);
  return <section className="journal-panel advice-result" aria-live="polite">
    <div className="advice-meta">
      <Badge variant="secondary">{result.mock ? "本机建议 · 非 AI 生成" : "AI 生成"}</Badge>
      <span>{dates}</span>
    </div>
    {result.mock && result.fallback_reason && <p role="status" className="sheet-hint">{result.fallback_reason}</p>}
    <section className="advice-point advice-action" data-category={priority}>
      <h3>{priority ? `${names[priority]} · ${overview ? "优先尝试" : "下一步"}` : result.text}</h3>
      <strong>{result.suggestion}</strong>
      {priority && <p>{result.text}</p>}
    </section>
    {shown.map(t => {
      const point = others[t];
      return point && <section key={t} className="advice-point" data-category={t}>
        <h3>{names[t]}</h3>
        <strong>{point.suggestion}</strong>
        <p>{point.text}</p>
      </section>;
    })}
    {overview && !!absent.length && priority && <p className="sheet-hint">本期暂无{absent.map(t => names[t]).join("、")}记录。</p>}
    {result.alternative && <section className="advice-followup"><h3>换个做法</h3><p>{result.alternative}</p></section>}
    {!overview && !!result.evidence.length && <section className="advice-followup"><h3>本机数据对照</h3>{evidence}</section>}
    {overview && shown.length > 1 && <section className="advice-followup">
      <h3>跨项对照</h3>
      {result.observation ? <><p>{result.observation}</p><p className="sheet-hint">只能比较两组记录，不能据此推断因果。</p></>
        : <p>优先项和其他项目之间缺少足够的可比记录，暂不判断关联。</p>}
    </section>}
    {priority && result.review && <section className="advice-followup">
      <h3>一周后怎么看{overview && ` · ${names[priority]}`}</h3><p>{result.review}</p>
    </section>}
    {result.model && <div className="advice-source">
      <span>请求模型：{result.model}</span>
      {result.elapsed_ms != null && <span>{(result.elapsed_ms / 1000).toFixed(2)} 秒</span>}
      {result.total_tokens != null && <span>{result.total_tokens.toLocaleString()} tokens</span>}
    </div>}
    {priority && <div className="advice-details">
      {overview && <details><summary>本机数据对照</summary>{evidence}</details>}
      <details>
        <summary>查看统计依据</summary>
        <ul>{result.statistics.map((line, index) => <li key={index}>{line}</li>)}</ul>
      </details>
      <details>
        <summary>查看逐日依据（{result.basis.length} 天）</summary>
        <ul>{result.basis.map((b) => <li key={b}>{b}</li>)}</ul>
      </details>
      <details>
        <summary>参考指南</summary>
        <p>以下为通用原则，具体做法是建议，不是医疗处方。</p>
        {shown.map(t => <p key={t}>
          <a href={sources[t].url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{sources[t].name}</a>
          {sources[t].principle}
        </p>)}
      </details>
    </div>}
  </section>;
}

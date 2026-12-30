import { ReplyText, InlineText } from "./ReplyText";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Info, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorNotice } from "@/components/Feedback";
import { ModelSettings } from "./sheets/GoalsSheet";
import { ConfirmationChanged, errorMessage, getModelConfig, interpret, type Category, type Finding, type Interpret, type ModelConfig } from "@/api";
import { names, shortDate, weekday } from "@/lib/metrics";
import { today } from "@/lib/time";
import { adviceRanges, adviceStart, initialAdviceRange, type AdviceRange, type OverviewPeriod } from "@/lib/overviewPeriod";
import { QuestionThread, type ViewDay } from "./QuestionThread";
import { DatePicker } from "./DatePicker";

const topics = ["diet", "exercise", "sleep"] as const;
const focus = {
  diet: { title: "饮食解读", hint: "餐次、食物与常见搭配、记录热量和时间的汇总" },
  exercise: { title: "运动解读", hint: "活动类型、频率、时长、步数的汇总和运动目标" },
  sleep: { title: "睡眠解读", hint: "睡眠时长、作息时间的汇总和睡眠目标" },
  overview: { title: "综合解读", hint: "饮食、运动、睡眠的统计、对照与候选发现，包括常见搭配、活动类型、作息、相关目标和关注项" },
};
const sources = {
  diet: { name: "世卫组织 · 健康饮食", url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet", principle: "食物多样化，适当搭配蔬果、豆类和全谷物。" },
  exercise: { name: "世卫组织 · 身体活动", url: "https://www.who.int/news-room/fact-sheets/detail/physical-activity", principle: "日常步行和骑行也算身体活动，尽量减少久坐。" },
  sleep: { name: "美国 NHLBI · 健康睡眠习惯", url: "https://www.nhlbi.nih.gov/health/sleep-deprivation/healthy-sleep-habits", principle: "给睡眠留出时间，睡前安静放松，减少强光干扰。" },
};

export function AdvicePanel({ category, date, period, model, onModelChange, onView, compact = false }: {
  onView?: ViewDay;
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
  const limited = category === "overview" && canRead && !local?.findings.length;
  const configured = !!(model?.base_url && model.model && model.api_key_set);
  const title = `AI ${focus[category].title}`;
  const invalid = "请按先后顺序选择日期，最多 92 天，不能晚于今天。";
  const localLabel = category === "overview" ? "本机解读" : "本机建议";
  const heading = { confirm: `确认 ${title}`, model: "模型服务", range: "解读范围", preview: limited ? "本机统计摘要" : "将发送的摘要", result: result?.mock ? localLabel : title };

  useEffect(() => {
    if (!open || !valid) return;
    let active = true;
    interpret(category, end, days, priority).then((data) => {
      if (active) setPreview({ key, data });
    }).catch((e) => { if (active) setPreview({ key, error: errorMessage(e) }); });
    return () => { active = false; };
  }, [category, days, end, key, open, priority, valid]);

  useEffect(() => {
    if (!open || panel !== "confirm") return;
    let active = true;
    getModelConfig().then((config) => {
      if (active) { onModelChange(config); setVerified(true); }
    }).catch(() => { if (active) setError("未能读取模型配置，仍可查看本机建议。"); });
    return () => { active = false; };
  }, [open, panel, onModelChange]);

  async function ask() {
    if (busy || !canRead || limited || !local?.snapshot || !model?.service_id || !configured || !verified) return;
    setBusy(true);
    setError("");
    try {
      setResult(await interpret(category, end, days, priority, { snapshot: local.snapshot, service_id: model.service_id }));
      setPanel("result");
    } catch (e) {
      if (e instanceof ConfirmationChanged) {
        setPreview({ key, error: errorMessage(e) });
        setVerified(false);
      } else {
        setError(errorMessage(e));
      }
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
            <legend>这次想看什么<span>先看一条值得留意的发现</span></legend>
            <div className="journal-segment">
              <button aria-pressed={!priority} onClick={() => setPriority(null)}>自动</button>
              {topics.map(t => <button key={t} aria-pressed={priority === t} disabled={!local || missing.includes(t)}
                onClick={() => setPriority(t)}>{names[t]}</button>)}
            </div>
          </fieldset>}
          <section className="journal-panel disclosure">
            <h3>会发送哪些数据？</h3>
            <p>本次解读仅发送{focus[category].hint}。不发送原始备注、逐日明细或体重。</p>
            <p aria-live="polite">{!valid ? invalid : local ? local.basis.length ? `所选范围内有 ${local.basis.length} 天的相关记录。` : "这段时间暂无相关记录，换个日期试试。" : preview?.key === key && preview.error || "正在核对记录…"}
              {!!local?.basis.length && !!missing.length && `暂无${missing.map(t => names[t]).join("、")}记录。${canRead ? "" : "请选择自动或其他项目。"}`}
            </p>
            <button disabled={busy || !canRead} onClick={() => setPanel("preview")}>{limited ? "查看本机统计摘要" : "预览将发送的摘要"}<ChevronRight /></button>
          </section>
          <ErrorNotice message={error} />
          <p className="sheet-hint flex items-center gap-2"><Info className="size-4" />{limited ? "可比记录不足或没有明显变化，先看本机结果，不发送。" : configured ? "模型服务商可能会收取费用。" : `未配置模型时，可直接查看${localLabel}。`}</p>
          <Button disabled={busy || limited || !canRead || !verified || !configured} onClick={ask}>
            {busy ? "正在生成解读…" : "发送摘要并生成解读"}
          </Button>
          <Button variant={limited ? "default" : configured ? "ghost" : "secondary"} disabled={!canRead || busy} onClick={() => { setResult(local); setPanel("result"); }}>只看{localLabel}，不发送</Button>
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
        {panel === "result" && result && <AdviceCard result={result} dates={dates} overview={category === "overview"} onView={onView}>
          {open && category === "overview" && <QuestionThread key={JSON.stringify([model?.service_id, model?.base_url, model?.model, end, days, result.findings[0]?.topic])} date={end} days={days}
            topic={result.findings[0]?.topic ?? null} model={model}
            nights={result.findings.find(f => f.short_nights?.length)?.short_nights}
            onView={onView && ((target, day) => { setOpen(false); onView(target, day); })} onConfigure={() => setPanel("model")} />}
        </AdviceCard>}
        {panel !== "confirm" && <Button variant={panel === "range" ? "default" : "ghost"} disabled={panel === "range" && !valid}
          onClick={() => { setVerified(false); setError(""); setPanel("confirm"); }}>{panel === "range" ? "使用这个范围" : "返回确认"}</Button>}
      </SheetContent>
    </Sheet>
  </>;
}

function FindingCard({ item, reading, question, onView }: {
  item: Finding;
  reading?: string;
  question?: string;
  onView?: ViewDay;
}) {
  const days = Object.entries(item.samples).reverse();
  return <section className="advice-finding" data-category={item.topic}>
    {reading ? <div className="advice-point advice-action">
      <h3>{names[item.topic]} · 值得留意</h3>
      <strong>{item.title}</strong>
      <ReplyText text={reading} />
      {question && <ReplyText text={question} />}
    </div> : <p>{item.reading}</p>}
    <div className="advice-evidence">
      {item.evidence.map(line => <p key={line}>{line}</p>)}
    </div>
    {onView && <details>
      <summary>回看对应记录（{days.length} 天）</summary>
      <div className="finding-days">
        {days.map(([day, label]) => <button type="button" key={day} onClick={() => onView(item.topic, day)}>
          <span><time dateTime={day}>{shortDate(day)} {weekday(day)}</time><small>{label}</small></span>
          <ChevronRight aria-hidden="true" />
        </button>)}
      </div>
    </details>}
  </section>;
}

function AdviceCard({ result, dates, overview, onView, children }: { result: Interpret; dates: string; overview: boolean; onView?: ViewDay; children?: ReactNode }) {
  const { priority, others, findings } = result;
  const source = overview ? (result.mock ? "本机统计 · 非 AI 生成" : "本机统计 · AI 解读") : (result.mock ? "本机建议 · 非 AI 生成" : "AI 生成");
  const shown = topics.filter(t => t === priority || others[t]);
  const absent = topics.filter(t => !shown.includes(t));
  const evidence = shown.map(t => <div key={t} className="advice-evidence">
    {(t === priority ? result : others[t])?.evidence.map(line => <p key={line}>{line}</p>)}
  </div>);
  return <section className="journal-panel advice-result" aria-live="polite">
    <div className="advice-meta">
      <Badge variant="secondary">{source}</Badge>
      <span>{dates}</span>
    </div>
    {result.mock && result.fallback_reason && <p role="status" className="sheet-hint">{result.fallback_reason}</p>}
    {overview ? <>
      {findings.length ? <FindingCard item={findings[0]} reading={result.text} question={result.suggestion} onView={onView} />
        : <div className="advice-action"><ReplyText text={result.text} /></div>}
      {children}
      {findings.length > 1 && <section className="advice-details">
        <h3 className="sheet-hint">其他发现 · 本机统计</h3>
        {findings.slice(1).map(item => <details key={item.topic}>
          <summary>{names[item.topic]} · {item.title}</summary>
          <FindingCard item={item} onView={onView} />
        </details>)}
      </section>}
      {!!absent.length && priority && <p className="sheet-hint">本期暂无{absent.map(t => names[t]).join("、")}记录。</p>}
    </> : <>
      <section className="advice-point advice-action" data-category={priority}>
        <h3>{priority ? `${names[priority]} · 下一步` : <InlineText text={result.text} />}</h3>
        <strong><InlineText text={result.suggestion} /></strong>
        {priority && <ReplyText text={result.text} />}
      </section>
      {result.alternative && <section className="advice-followup"><h3>换个做法</h3><ReplyText text={result.alternative} /></section>}
      {!!result.evidence.length && <section className="advice-followup"><h3>本机数据对照</h3>{evidence}</section>}
      {priority && result.review && <section className="advice-followup">
        <h3>一周后怎么看</h3><ReplyText text={result.review} />
      </section>}
    </>}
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
      {!overview && <details>
        <summary>参考指南</summary>
        <p>以下为通用原则，具体做法是建议，不是医疗处方。</p>
        {shown.map(t => <p key={t}>
          <a href={sources[t].url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{sources[t].name}</a>
          {sources[t].principle}
        </p>)}
      </details>}
    </div>}
  </section>;
}

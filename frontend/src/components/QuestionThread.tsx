import { ReplyText } from "./ReplyText";
import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight, Sparkles } from "lucide-react";
import {
  AnswerRejected, answerQuestion, errorMessage, planQuestion, previewQuestion,
  type Category, type DiaryReply, type SleepDetail, type ModelConfig, type Question, type QuestionPreview, type QueryAnswer, type QueryMetric, type QueryResult,
} from "@/api";
import { shortDate, weekday, type Metric } from "@/lib/metrics";
import { automaticSummary, sensitiveQuestion } from "@/lib/questionConsent";
import { nightContext, nightDuration, type NightAnswer } from "@/lib/nightContext";
import { questionSummary } from "@/lib/questionSummary";
import { ErrorNotice } from "./Feedback";
import { Button } from "./ui/button";

export type ViewDay = (category: Metric, day: string) => void;
type Turn = { input: Question; queryMessage: string; attempted?: boolean; result: QueryResult; answer?: QueryAnswer; failure?: string; local?: string };
type ChatTurn = Turn | { input: Question; nights: NightAnswer } | { input: Question; queryMessage: string; direct: DiaryReply };
type Check = { input: Question; preview: QuestionPreview };
const destination: Record<QueryMetric, Metric> = {
  sleep: "sleep", bed: "sleep", wake: "sleep", short: "sleep", steps: "steps", exercise: "exercise",
  meals: "diet", diet: "diet", weight: "weight",
};

function Source({ data, task }: { data: QueryResult | QueryAnswer | DiaryReply; task: string }) {
  return <p className="sheet-hint">{task} · {data.model} · {(data.elapsed_ms / 1000).toFixed(2)} 秒
    {data.total_tokens != null && ` · ${data.total_tokens.toLocaleString()} tokens`}</p>;
}

function ResponseCard({ turn, onView }: { turn: ChatTurn; onView?: ViewDay }) {
  if ("nights" in turn) return <div className="question-report">
    <h4>{turn.input.question}</h4>
    <section className="question-answer" role="status"><strong>睡眠明细 · 本机记录</strong><p>{turn.nights.text}</p></section>
    {turn.nights.rows.length > 0 && <div className="night-list">
      <div><span>醒来日</span><span>入睡 – 醒来</span><span>净睡眠</span></div>
      {turn.nights.rows.map(n => <button type="button" key={n.day} disabled={!onView} onClick={() => onView?.("sleep", n.day)}>
        <time dateTime={n.day}>{shortDate(n.day)}</time><span>{n.bed} – {n.wake}</span><span>{nightDuration(n.minutes)}</span><ChevronRight aria-hidden="true" />
      </button>)}
    </div>}
  </div>;
  if (!("direct" in turn)) return <Comparison turn={turn} onView={onView} />;
  const { direct } = turn;
  return <div className="question-report">
    <h4>{turn.input.question}</h4>
    <div className="question-answer" role="status">
      <strong>{direct.source === "model" ? "AI 回复" : "本机提示"}</strong>
      <ReplyText text={direct.reply} />
    </div>
    {direct.requested && <details className="question-payload"><summary>查看本次发送内容</summary>
      <Source data={direct} task="问题" /><p>{turn.queryMessage}</p></details>}
  </div>;
}

function Comparison({ turn, onView }: { turn: Turn; onView?: ViewDay }) {
  const { input, result, answer } = turn;
  const { plan, groups, rows, notes } = result;
  const comparisons = Object.values(result.comparisons);
  const [selected, setSelected] = useState<QueryMetric>();
  const evidence = rows.find(row => row.metric === selected);
  const paired = groups.length === 2;
  const headers = plan.split ? ["前段", "后段"] : paired ? ["甲", "乙"] : ["统计"];
  const samplesRef = useRef<HTMLElement>(null);
  const smallGroup = !result.message && plan.mode === "compare_short_sleep" &&
    rows.find(r => r.metric === "wake" || r.metric === "bed" || r.metric === "sleep")?.cells[1];
  return <div className="question-report">
    <h4>{input.question}</h4>

    {result.timing && (answer || turn.failure) &&
      (!answer || answer.partial || !answer.references.includes("bed") || !answer.references.includes("wake") ||
        !/醒/.test(answer.text) || !/入睡|睡晚|睡得/.test(answer.text)) &&
      <div className="question-answer"><strong>本机对照</strong><p>{result.timing}</p></div>}
    {answer && <div className="question-answer" role="status">
      <strong><Sparkles aria-hidden="true" />AI 解读{answer.partial && " · 已保留可核对的内容"}</strong>
      <ReplyText text={answer.text} />
      <small>依据：{answer.references.map(ref => rows.find(r => r.metric === ref)?.label).join("、")}</small>

    </div>}
    {turn.local && <div className="question-answer" role="status">
      <strong>AI 解读未通过核验 · 本机统计摘要</strong>
      <p>{turn.local}</p>
    </div>}
    {smallGroup && Object.keys(smallGroup.samples).length > 0 &&
      <div className="question-answer"><strong>本机记录 · 不足 6 小时的夜晚</strong>
        <p>{Object.keys(smallGroup.samples).sort().reverse().map(shortDate).join("、")}</p>
      </div>}
    <div className="question-groups">
      <strong>本机统计{plan.weekdays_only && " · 仅周一至周五"}</strong>
      {!plan.split && paired && <span>{plan.start} 至 {plan.end}</span>}
      {groups.map((g, i) => <span key={i}>{paired && <b>{headers[i]}</b>}{g}</span>)}
    </div>
    {comparisons.length > 0 && <details className="question-continuity">
      <summary>对比上轮 · {plan.weekdays_only ? "排除周末" : "计入周末"}</summary>
      {comparisons.map(text => <p key={text} className="sheet-hint">{text}</p>)}
    </details>}
    <table className="question-table" aria-label="本机计算的记录对照">
      <thead><tr><th scope="col">指标</th>{headers.map(h => <th scope="col" key={h}>{h}</th>)}
        {paired && <th scope="col">{plan.split ? "后段变化" : "乙比甲"}</th>}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.metric} data-cited={answer?.references.includes(row.metric)}>
        <th scope="row"><button type="button" aria-expanded={selected === row.metric}
          disabled={!row.cells.some(c => Object.keys(c.samples).length)}
          onClick={() => {
            setSelected(selected === row.metric ? undefined : row.metric);
            requestAnimationFrame(() => samplesRef.current?.scrollIntoView({ block: "nearest" }));
          }}>
          {row.label}<small>{row.unit}</small>
        </button></th>
        {row.cells.map((cell, i) => <td key={i}>{cell.value}<small>{Object.keys(cell.samples).length} 天</small></td>)}
        {paired && <td>{row.metric === "short" && row.change?.endsWith(" 个百分点") ?
          <>{row.change.split(" ")[0]}<small>个百分点</small></> : row.change ?? "—"}</td>}
      </tr>)}</tbody>
    </table>
    {evidence ? <section ref={samplesRef} className="question-evidence">
      <strong>{evidence.label} · 回看原记录</strong>
      {evidence.cells.map((cell, i) => ({ cell, i }))
        .sort((a, b) => plan.mode === "compare_short_sleep" ? b.i - a.i : 0)
        .map(({ cell, i }) => <div key={i}>
        <p className="sheet-hint">{groups[i]} · {Object.keys(cell.samples).length} 天</p>
        <div className="finding-days">
          {Object.entries(cell.samples).reverse().map(([day, value]) => <button key={day} type="button"
            disabled={!onView} onClick={() => onView?.(destination[evidence.metric], day)}>
            <span><time dateTime={day}>{shortDate(day)} {weekday(day)}</time><small>{value}</small></span>
            <ChevronRight aria-hidden="true" />
          </button>)}
        </div>
      </div>)}
      <button type="button" className="question-link" onClick={() => setSelected(undefined)}>收起记录</button>
    </section> : <p className="sheet-hint">点指标回看日期。{paired && rows.some(row => !row.eligible) && "任一组不足 5 天不算差值。"}缺失不补零。</p>}
    {!result.message && <p className="sheet-hint">可比记录不足，统计仅留在本机。点指标可以查看具体日期和单日记录。</p>}
    <details className="question-payload">
      <summary>查看依据</summary>
      {turn.local && <small>AI 解读未通过核验，摘要来自本机统计。</small>}
      {notes.map(line => <small key={line}>{line}</small>)}
      <Source data={result} task="AI 选取条件" />
      {answer && <Source data={answer} task="解释" />}
      <strong>问题与查询条件</strong><p>{turn.queryMessage}</p>
      {turn.attempted ? <><strong>解读请求内容</strong><p>{result.message}</p></> : <small>未请求 AI 解读汇总。</small>}
    </details>
    <ErrorNotice message={turn.failure} />
  </div>;
}

function Confirmation({ message, model, result, busy, send, cancel }: {
  message: string; model: ModelConfig; result?: QueryResult; busy: boolean; send: () => void; cancel: () => void;
}) {
  const summary = !!result;
  const pairedTurns = result && Object.keys(result.comparisons).length > 0;
  const weight = result?.plan.by === "weight" || result?.rows.some(r => r.metric === "weight" && r.eligible);
  return <section className="question-check">
    <strong>{pairedTurns ? "确认发送本次问题和两轮汇总" : summary ? "确认发送问题和以下汇总" : "确认发送问题和查询条件"}</strong>
    <p>{message}</p>
    <small>{model.model} · {model.base_url}</small>
    <Button type="button" disabled={busy} onClick={send}>
      {summary ? `发送${weight ? "含体重的" : ""}${pairedTurns ? "两轮" : ""}汇总并解读` : "发送问题，查询本机记录"}</Button>
    <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>{summary ? "只看表格，不发送汇总" : "返回修改，不发送"}</Button>
  </section>;
}

export function QuestionThread({ date, days, topic, model, onView, onConfigure, nights = [] }: {
  nights?: SleepDetail[]; date: string; days: number; topic: Category | null; model: ModelConfig | null; onView?: ViewDay; onConfigure: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [check, setCheck] = useState<Check>();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [showSummary, setShowSummary] = useState(false);
  const [phase, setPhase] = useState("");
  const busy = !!phase;
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { pending.current?.abort(); }, []);
  const [error, setError] = useState("");
  const active = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const last = turns.at(-1);
  const scope = turns.findLast(turn => "nights" in turn || "result" in turn);
  const context = scope && "result" in scope ? scope.result : undefined;
  const shortGroup = context?.plan.mode === "compare_short_sleep" && context.rows.find(r => ["bed", "wake", "sleep"].includes(r.metric))?.cells[1];
  const matched = shortGroup && nights.filter(n => Object.hasOwn(shortGroup.samples, n.day));
  const priorNights = scope && "nights" in scope ? scope.nights.scope :
    shortGroup && matched && matched.length && matched.length === Object.keys(shortGroup.samples).length ? matched : undefined;
  const plan = context?.plan;
  const recentCount = nights.filter(n => n.recent).length;
  const example = priorNights && !plan ? "哪一晚睡得最短？" : plan ? (!plan.weekdays_only && !plan.weekdays ? "排除周末后呢？" : "再看看同一时期的步数呢？") :
    topic === "sleep" && recentCount > 0 && recentCount < nights.length ? `最后两周那 ${recentCount} 晚具体睡得怎么样？` :
    topic === "exercise" ? "步数较多的日子，计时运动也更长吗？" :
    topic === "diet" ? "这段时间平均每天记了多少条饮食、多少热量？" :
    topic === "sleep" && days >= 10 ? "睡得短的那几晚，是入睡晚还是醒得早？" :
    days >= 14 ? "最近一周和前一周相比，作息变了吗？" : "这段时间平均睡多久、几点醒？";

  function reveal() {
    requestAnimationFrame(() => active.current?.scrollIntoView({ block: "start" }));
  }

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    reveal();
    try {
      await action(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) {
        setPhase("");
        reveal();
      }
    }
  }

  async function preview(signal: AbortSignal) {
    if (!model || !draft.trim()) return;
    setPhase("正在核对本机查询范围…");
    const input = { question: draft.trim(), service_id: model.service_id, date, days, topic,
      short_sleep_context: scope && "nights" in scope && scope.nights.rows.length > 0 ? true : undefined,
      conversation: last && "direct" in last ? last.direct.conversation : undefined,
      previous: plan, previous_focus: context?.focus ?? undefined, previous_id: context?.context_id };
    const details = !sensitiveQuestion(input) && nightContext(input.question, nights, priorNights, !!context);
    if (details) {
      setTurns(previous => [...previous.slice(-3), { input, nights: details }]);
      setDraft("");
      return;
    }
    const next = { input, preview: await previewQuestion(input, signal) };
    if (signal.aborted) return;
    if (!sensitiveQuestion(input)) await query(next, signal);
    else setCheck(next);
  }

  async function query(next: Check, signal: AbortSignal) {
    setCheck(undefined);
    setPhase("正在理解问题…");
    const { input, preview } = next;
    const result = await planQuestion({ ...input, snapshot: preview.snapshot }, signal);
    if (signal.aborted) return;
    if ("reply" in result) {
      setTurns(previous => [...previous.slice(-3), { input, direct: result, queryMessage: preview.message }]);
      setDraft("");
      return;
    }
    const turn = { input, result, queryMessage: preview.message };
    setTurns(previous => [...previous.slice(-3), turn]);
    setDraft("");
    if (automaticSummary(input, result)) await explain(turn, signal);
    else if (result.message) setShowSummary(true);
  }

  async function explain(turn: Turn, signal: AbortSignal) {
    if (signal.aborted) return;
    setShowSummary(false);
    setPhase("本机统计完成，正在生成 AI 解读…");
    const { input, result } = turn;
    let update: Partial<Turn>;
    try {
      const answer = await answerQuestion({ ...input, plan: result.plan, snapshot: result.snapshot }, signal);
      update = { answer };
    } catch (e) {
      const local = e instanceof AnswerRejected ? questionSummary(result) : "";
      update = local ? { local } : { failure: errorMessage(e) };
    }
    if (!signal.aborted) setTurns(previous => previous.map(t => t === turn ? { ...turn, attempted: true, ...update } : t));
  }

  const needsCheck = sensitiveQuestion({ question: draft, previous: plan });
  if (!model?.base_url || !model.model || !model.api_key_set) return <div className="question-thread">
    <strong>追问日记</strong><p className="sheet-hint">想按自己的问题查记录？请先配置支持工具调用的模型。</p>
    <button type="button" className="question-link" onClick={onConfigure}>配置模型服务<ChevronRight /></button>
  </div>;

  return <section className="question-thread" aria-label="追问日记">
    <div className="question-title"><strong>追问日记</strong>
      {last && <button type="button" className="question-link" disabled={busy} onClick={() => {
        setTurns([]); setCheck(undefined); setDraft(""); setError(""); setShowSummary(false);
      }}>清空追问</button>}
    </div>
    {turns.slice(0, check ? turns.length : -1).map((turn, i) => <details key={`${"result" in turn ? turn.result.snapshot : turn.input.question}-${i}`}>
      <summary>{turn.input.question}</summary><ResponseCard turn={turn} onView={onView} />
    </details>)}
    <div ref={active} className="question-active">
      {busy && <p role="status" className="sheet-hint">{phase}</p>}
      {check ? <Confirmation message={check.preview.message} model={model} busy={busy}
        send={() => run(signal => query(check, signal))} cancel={() => setCheck(undefined)} /> : <>
        {last && !showSummary && <ResponseCard key={"result" in last ? last.result.snapshot : last.input.question} turn={last} onView={onView} />}
        {!busy && last && "result" in last && !last.answer && !last.local && !last.failure && last.result.message && (showSummary ?
          <Confirmation message={last.result.message} model={model} result={last.result} busy={busy}
            send={() => run(signal => explain(last, signal))} cancel={() => { setShowSummary(false); reveal(); }} /> :
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setShowSummary(true); reveal(); }}>
            <Sparkles />{Object.keys(last.result.comparisons).length ? "预览两轮汇总，请 AI 解读" : "预览汇总，请 AI 解读"}</Button>)}
        {!showSummary && <>
          <ErrorNotice message={error} />
          <div className="question-compose">
            <textarea ref={inputRef} aria-label="关于健康记录的问题" maxLength={300} rows={2} value={draft} disabled={busy}
              placeholder={last ? "接着问，或换个问题…" : "向 AI 提问…"} autoComplete="off"
              onChange={e => { setDraft(e.target.value); setError(""); }} />
            <button type="button" disabled={busy || !draft.trim()} onClick={() => run(preview)} aria-label={needsCheck ? "预览问题" : "发送给 AI"}><ArrowUp /></button>
          </div>
          {!busy && !draft && !(last && "direct" in last) && <button type="button" className="question-example" onClick={() => { setDraft(example); inputRef.current?.focus(); }}>试试问：{example}</button>}
        </>}
      </>}
    </div>
  </section>;
}

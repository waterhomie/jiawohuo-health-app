import { useRef, useState } from "react";
import { ArrowUp, ChevronRight, Sparkles } from "lucide-react";
import {
  answerQuestion, errorMessage, planQuestion, previewQuestion,
  type Category, type ModelConfig, type Question, type QuestionPreview, type QueryAnswer, type QueryMetric, type QueryResult,
} from "@/api";
import { shortDate, weekday, type Metric } from "@/lib/metrics";
import { ErrorNotice } from "./Feedback";
import { Button } from "./ui/button";

export type ViewDay = (category: Metric, day: string) => void;
type Turn = { input: Question; result: QueryResult; answer?: QueryAnswer; failure?: string };
type Check = { input: Question; preview: QuestionPreview };
const destination: Record<QueryMetric, Metric> = {
  sleep: "sleep", bed: "sleep", wake: "sleep", short: "sleep", steps: "steps", exercise: "exercise",
  meals: "diet", diet: "diet", weight: "weight",
};

function Source({ data, task }: { data: QueryResult | QueryAnswer; task: string }) {
  return <p className="sheet-hint">{task} · {data.model} · {(data.elapsed_ms / 1000).toFixed(2)} 秒
    {data.total_tokens != null && ` · ${data.total_tokens.toLocaleString()} tokens`}</p>;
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
  return <div className="question-report">
    <h4>{input.question}</h4>
    <Source data={result} task="AI 选取条件" />
    {answer && <div className="question-answer" role="status">
      <strong><Sparkles aria-hidden="true" />AI 解读{answer.partial && " · 仅展示首句"}</strong>
      <p>{answer.text}</p>
      <small>依据：{answer.references.map(ref => rows.find(r => r.metric === ref)?.label).join("、")}</small>
      <Source data={answer} task="解释" />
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
      {evidence.cells.map((cell, i) => <div key={i}>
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
    <details><summary>统计口径与限制</summary>{notes.map(line => <p className="sheet-hint" key={line}>{line}</p>)}</details>
    {!result.message && <p className="sheet-hint">可比记录不足，统计仅留在本机。可以换个范围或分组。</p>}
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
    <small>{summary ? "不附历史问答、逐日记录或日记备注。" : "不附记录。请删去问题中的隐私信息。"}本次请求可能收费，服务商可能留存内容。</small>
    <Button type="button" disabled={busy} onClick={send}>{busy ? (summary ? "正在解读…" : "正在选择查询条件…") :
      summary ? `发送${weight ? "含体重的" : ""}${pairedTurns ? "两轮" : ""}汇总并解读` : "发送问题，查询本机记录"}</Button>
    <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>{summary ? "只看表格，不发送汇总" : "返回修改，不发送"}</Button>
  </section>;
}

export function QuestionThread({ date, days, topic, model, onView, onConfigure }: {
  date: string; days: number; topic: Category | null; model: ModelConfig | null; onView?: ViewDay; onConfigure: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [check, setCheck] = useState<Check>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [showSummary, setShowSummary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const last = turns.at(-1);
  const plan = last?.result.plan;
  const example = plan ? (!plan.weekdays_only && !plan.weekdays ? "排除周末后呢？" : "再看看同一时期的步数呢？") :
    topic === "exercise" ? "步数较多的日子，计时运动也更长吗？" :
    topic === "diet" ? "这段时间平均每天记了多少条饮食、多少热量？" :
    topic === "sleep" && days >= 10 ? "睡得短的那几晚，是入睡晚还是醒得早？" :
    days >= 14 ? "最近一周和前一周相比，作息变了吗？" : "这段时间平均睡多久、几点醒？";

  function reveal() {
    requestAnimationFrame(() => active.current?.scrollIntoView({ block: "start" }));
  }

  async function preview() {
    if (!model || !draft.trim() || busy) return;
    setBusy(true);
    setError("");
    const input = { question: draft.trim(), service_id: model.service_id, date, days, topic,
      previous: plan, previous_id: last?.result.context_id };
    try {
      setCheck({ input, preview: await previewQuestion(input) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      reveal();
    }
  }

  async function query() {
    if (!check || busy) return;
    setBusy(true);
    try {
      const result = await planQuestion({ ...check.input, snapshot: check.preview.snapshot });
      setTurns([...turns.slice(-3), { input: check.input, result }]);
      setDraft("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCheck(undefined);
      setBusy(false);
      reveal();
    }
  }

  async function explain() {
    if (!last || busy) return;
    setBusy(true);
    const { input, result } = last;
    try {
      const answer = await answerQuestion({ ...input, plan: result.plan, snapshot: result.snapshot });
      setTurns([...turns.slice(0, -1), { input, result, answer }]);
    } catch (e) {
      setTurns([...turns.slice(0, -1), { input, result, failure: errorMessage(e) }]);
    } finally {
      setShowSummary(false);
      setBusy(false);
      reveal();
    }
  }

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
    {turns.slice(0, check ? turns.length : -1).map((turn, i) => <details key={`${turn.result.snapshot}-${i}`}>
      <summary>{turn.input.question}</summary><Comparison turn={turn} onView={onView} />
    </details>)}
    <div ref={active} className="question-active">
      {check ? <Confirmation message={check.preview.message} model={model} busy={busy}
        send={query} cancel={() => setCheck(undefined)} /> : <>
        {last && !showSummary && <Comparison key={last.result.snapshot} turn={last} onView={onView} />}
        {last && !last.answer && !last.failure && last.result.message && (showSummary ?
          <Confirmation message={last.result.message} model={model} result={last.result} busy={busy}
            send={explain} cancel={() => { setShowSummary(false); reveal(); }} /> :
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setShowSummary(true); reveal(); }}>
            <Sparkles />{Object.keys(last.result.comparisons).length ? "预览两轮汇总，请 AI 解读" : "预览汇总，请 AI 解读"}</Button>)}
        {!showSummary && <>
          <ErrorNotice message={error} />
          <div className="question-compose">
            <textarea ref={inputRef} aria-label="关于健康记录的问题" maxLength={300} rows={2} value={draft} disabled={busy}
              placeholder={last ? "接着问，或换个问题…" : "关于这些记录，还想问什么？"} autoComplete="off"
              onChange={e => { setDraft(e.target.value); setError(""); }} />
            <button type="button" disabled={busy || !draft.trim()} onClick={preview} aria-label="预览问题"><ArrowUp /></button>
          </div>
          {!draft && <button type="button" className="question-example" onClick={() => { setDraft(example); inputRef.current?.focus(); }}>试试问：{example}</button>}
          <p className="sheet-hint">{busy ? "本机预览中…" : last ? "沿用上次条件。可对比时另行确认两轮汇总，关闭后清空。" : "先预览再发送。问题和汇总分开确认，关闭后清空。"}</p>
        </>}
      </>}
    </div>
  </section>;
}

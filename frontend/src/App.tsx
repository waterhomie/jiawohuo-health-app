import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Check, ChevronRight, HeartPulse, LayoutDashboard, Plus, Scale, Settings, Square, Timer, X } from "lucide-react";
import { DatePicker } from "@/components/DatePicker";
import { Button } from "@/components/ui/button";
import { AdvicePanel } from "@/components/AdviceCard";
import { ErrorNotice, LoadingState } from "@/components/Feedback";
import { RecordItem } from "@/components/RecordItem";
import { TrendPreview } from "@/components/charts";
import { CategoryHero, OverviewPanel } from "@/components/OverviewPanel";
import { StepTrend } from "@/components/StepTrend";
import { ExportSheet } from "@/components/sheets/ExportSheet";
import { GoalsSheet } from "@/components/sheets/GoalsSheet";
import { ImportSheet } from "@/components/sheets/ImportSheet";
import { ResetSheet } from "@/components/sheets/ResetSheet";
import { RecordSheet } from "@/components/sheets/RecordSheet";
import { SleepEditSheet } from "@/components/sheets/SleepEditSheet";
import { ValueEditSheet } from "@/components/sheets/ValueEditSheet";
import { TrendSheet } from "@/components/sheets/WeekSheet";
import {
  createRecord, errorMessage, estimate, getGoals, getModelConfig, listRecords, putGoals, trends, updateRecord,
  type Category, type Goals, type HealthRecord, type ModelConfig, type NewRecord, type Trend,
} from "./api";
import { ICONS, TABS } from "./constants";
import { clock, nowTime, today } from "./lib/time";
import { dayLabel, units, weekday, type Metric } from "./lib/metrics";
import type { OverviewPeriod } from "./lib/overviewPeriod";

type Page = "overview" | Category;
type ViewData = { key: string; records?: HealthRecord[]; error?: string };
type RecentData = { key: string; trend?: Trend; steps?: Trend; error?: string };
const noGoals: Goals = { target_weight_kg: null, target_sleep_hours: null, target_exercise_minutes: null };
const navItems = [{ key: "overview", label: "概览", icon: LayoutDashboard }, ...TABS.map((item) => ({ ...item, icon: ICONS[item.key] }))] as const;

export default function App() {
  const todayDate = today();
  const [date, setDate] = useState(today);
  const [page, setPage] = useState<Page>("overview");
  const [trend, setTrend] = useState<{ metric: Metric; period: OverviewPeriod } | null>(null);
  const [view, setView] = useState<ViewData | null>(null);
  const [recent, setRecent] = useState<RecentData>();
  const [exerciseMetric, setExerciseMetric] = useState<"exercise" | "steps">();
  const [revision, setRevision] = useState(0);
  const [goals, setGoals] = useState<Goals>(noGoals);
  const [model, setModel] = useState<ModelConfig | null>(null);
  const [notice, setNotice] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<{ category: Category; weight: boolean; open: boolean } | null>(null);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [editing, setEditing] = useState<{ record: HealthRecord; open: boolean } | null>(null);
  const [runStart, setRunStart] = useState<number | null>(() => {
    try {
      const saved = Number(sessionStorage.getItem("jiawohuo.runStart"));
      return Number.isFinite(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  const [elapsed, setElapsed] = useState(0);
  const [stoppingRun, setStoppingRun] = useState(false);
  const [runError, setRunError] = useState("");

  const current = TABS.find((item) => item.key === page);
  const isToday = date === todayDate;
  const title = current?.label ?? (isToday ? "今天" : "日记");
  const viewKey = `${page}/${date}`;
  const activeView = view?.key === viewKey ? view : null;
  const recentKey = `${viewKey}/${revision}`;
  const preview = recent?.key === recentKey ? recent : null;
  const metric = page === "exercise"
    ? exerciseMetric ?? (!preview?.trend?.recorded_days && preview?.steps?.recorded_days ? "steps" : "exercise")
    : page;
  const series = metric === "steps" ? preview?.steps : preview?.trend;
  const records = activeView?.records;
  const entries = page === "exercise" ? records?.filter((row) => row.unit !== "步") : records;

  useEffect(() => {
    document.title = `${title} · 交我活`;
  }, [title]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const rows = page === "overview"
          ? (await Promise.all(TABS.map(({ key }) => listRecords(key, date)))).flat()
          : await listRecords(page, date);
        if (active) setView({ key: viewKey, records: page === "overview" ? rows : rows.filter((row) => row.kind !== "weight").reverse() });
      } catch (error) {
        if (active) setView({ key: viewKey, error: `无法读取记录。${errorMessage(error)}` });
      }
    }
    void load();
    if (page !== "overview") {
      Promise.all([
        trends(page, 7, date, units[page]),
        page === "exercise" ? trends(page, 7, date, units.steps) : undefined,
      ]).then(([trend, steps]) => {
        if (active) setRecent({ key: recentKey, trend, steps });
      }).catch((error) => {
        if (active) setRecent({ key: recentKey, error: `无法读取近期趋势。${errorMessage(error)}` });
      });
    }
    return () => { active = false; };
  }, [page, date, viewKey, recentKey]);

  useEffect(() => {
    let active = true;
    getGoals().then((next) => { if (active) setGoals(next); }).catch(() => undefined);
    getModelConfig().then((next) => { if (active) setModel(next); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (runStart == null) return;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - runStart) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [runStart]);

  function refresh() {
    setRevision((previous) => previous + 1);
  }

  function navigate(next: Page, animate = true) {
    function changePage() {
      setPage(next);
      setTrend(null);
      setNotice("");
      window.scrollTo(0, 0);
    }

    if (animate && next !== page && document.startViewTransition &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(() => flushSync(changePage));
    } else {
      changePage();
    }
  }

  function chooseDate(next: string) {
    if (!next || next > todayDate) return;
    setDate(next);
    setNotice("");
  }

  function openTrend(metric: Metric, period: OverviewPeriod = "week") {
    setTrend({ metric, period });
  }

  function openRecord(category: Category, weight = false) {
    setSheetError("");
    setForm({ category, weight, open: true });
  }

  function openEdit(record: HealthRecord) {
    setSheetError("");
    setEditing({ record, open: true });
  }

  function hideRecord() {
    setForm((previous) => previous && { ...previous, open: false });
  }

  function hideEdit() {
    setEditing((previous) => previous && { ...previous, open: false });
  }

  function closeSheet(close: () => void) {
    if (saving) return;
    setSheetError("");
    close();
  }

  async function saveSheet(action: () => Promise<void>, success: string) {
    if (saving) return;
    setSaving(true);
    setSheetError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      refresh();
    } catch (error) {
      setSheetError(`保存失败。${errorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  }

  function submit(payload: NewRecord) {
    void saveSheet(async () => {
      if (payload.category === "diet" && payload.value == null && payload.note) {
        const result = await estimate(payload.note);
        payload = { ...payload, value: result.value, estimated: result.value != null, estimate_basis: result.estimate_basis };
      }
      await createRecord(payload);
      hideRecord();
      if (payload.kind === "weight" && page !== "overview" && !trend) navigate("overview", false);
    }, payload.kind === "weight" ? "体重已保存。" : "记录已保存。");
  }

  function startRun() {
    const startedAt = Date.now();
    setRunError("");
    setRunStart(startedAt);
    setElapsed(0);
    try { sessionStorage.setItem("jiawohuo.runStart", String(startedAt)); } catch { /* Keep the timer in memory. */ }
  }

  async function stopRun() {
    if (runStart == null || stoppingRun) return;
    const minutes = Math.max(1, Math.round((Date.now() - runStart) / 60000));
    const stoppedOn = today();
    setStoppingRun(true);
    setRunError("");
    try {
      await createRecord({
        category: "exercise", occurred_at: `${stoppedOn}T${nowTime()}:00`,
        value: minutes, unit: "分钟", note: "", kind: "run",
      });
      setRunStart(null);
      setElapsed(0);
      try { sessionStorage.removeItem("jiawohuo.runStart"); } catch { /* The in-memory timer is stopped. */ }
      setDate(stoppedOn);
      setNotice("跑步记录已保存。");
      refresh();
    } catch (error) {
      setRunError(`跑步记录保存失败。${errorMessage(error)}`);
    } finally {
      setStoppingRun(false);
    }
  }

  function onDeleted() {
    setNotice("记录已删除。");
    refresh();
  }

  function saveEdit(changes: Parameters<typeof updateRecord>[1]) {
    if (!editing?.open) return;
    const { record } = editing;
    void saveSheet(async () => {
      if (record.category === "diet" && record.kind !== "weight" && record.estimate_basis &&
          changes.note !== undefined && changes.note !== record.note && changes.value === record.value) {
        const result = changes.note ? await estimate(changes.note) : null;
        changes = { ...changes, value: result?.value ?? null, estimated: result?.value != null, estimate_basis: result?.estimate_basis ?? null };
      }
      await updateRecord(record.id, changes);
      hideEdit();
    }, "修改已保存。");
  }

  return (
    <div className="journal-shell">
      <nav aria-label="页面导航" className="journal-nav">
        {navItems.map(({ key, label, icon: Icon }) => (
          <button key={key} data-category={key} aria-current={page === key ? "page" : undefined} onClick={() => navigate(key)}>
            <Icon aria-hidden="true" /><span>{label}</span>
          </button>
        ))}
      </nav>
      <main key={page} className="journal-main" data-category={page}>
        {page === "overview" && <div className="journal-tools">
          <div className="journal-brand"><span><HeartPulse aria-hidden="true" /></span>交我活</div>
          <button aria-label="导入记录" onClick={() => setImportOpen(true)}>导入</button>
          <button aria-label="导出记录" onClick={() => setExportOpen(true)}>导出</button>
          <button aria-label="设置" onClick={() => { setSheetError(""); setGoalsOpen(true); }}><Settings /></button>
        </div>}
        <header className="journal-header">
          <h1>{title}</h1>
          <div className="journal-date">
            <DatePicker label={page === "sleep" ? "选择醒来日期" : "选择记录日期"} value={date} onChange={chooseDate}>
              {date.slice(0, 4) !== todayDate.slice(0, 4) && `${date.slice(0, 4)} 年 `}{dayLabel(date)}　{weekday(date)}
            </DatePicker>
            {/* The demo launcher selects its initial day through the native field. */}
            <input hidden type="date" value={date} max={todayDate} onChange={(e) => chooseDate(e.target.value)} />
          </div>
          {!isToday && <button onClick={() => chooseDate(todayDate)}>今天</button>}
        </header>
        {notice && <div role="status" className="journal-notice"><Check />{notice}<button aria-label="关闭提示" onClick={() => setNotice("")}><X /></button></div>}
        {page === "overview" && <section className="journal-quick-grid" aria-label="添加记录">
          {TABS.map((item) => <button key={item.key} data-category={item.key} onClick={() => { navigate(item.key, false); openRecord(item.key); }}>
            <img src={item.image} alt="" /><strong>{item.action}</strong>
          </button>)}
        </section>}
        {!activeView && <LoadingState label="正在读取记录…" />}
        <ErrorNotice message={activeView?.error} onRetry={() => { setView(null); refresh(); }} />
        {records && page === "overview" && <OverviewPanel records={records} isToday={isToday} onTrend={openTrend} onCategory={navigate} />}
        {records && current && <>
          <CategoryHero category={current.key} records={records} isToday={isToday} sleepDays={page === "sleep" ? preview?.trend?.days : undefined} onTrend={() => openTrend(current.key)} />
          {page === "exercise" && <>
            <StepTrend records={records} onOpen={() => openTrend("steps")} />
            <div className="action-pair">
              <Button onClick={() => openRecord("exercise")}><Plus />记运动</Button>
              {runStart == null ? isToday && <Button variant="secondary" onClick={startRun}><Timer />跑步计时</Button> :
                <Button variant="secondary" disabled={stoppingRun} onClick={() => void stopRun()}><Square />{clock(elapsed)} {stoppingRun ? "保存中…" : "结束并保存"}</Button>}
            </div>
            <ErrorNotice message={runError} />
          </>}
          <section aria-labelledby="records-title">
            <div className="journal-section-heading">
              <h2 id="records-title">{page === "sleep" ? "睡眠时段" : page === "diet" ? (isToday ? "今天吃了什么" : "当日饮食") : (isToday ? "今天的运动" : "当日运动")}</h2>
              {page !== "exercise" && <button onClick={() => openRecord(current.key)}><Plus />{current.action}</button>}
            </div>
            <div className="journal-panel journal-records">
              {entries?.length ? entries.map((record) => <RecordItem key={record.id} record={record} onEdit={openEdit} onDeleted={onDeleted} />) :
                <p className="journal-empty">{isToday ? "今天" : "当天"}还没有{page === "exercise" ? "计时运动" : current.label}记录</p>}
            </div>
          </section>
          <ErrorNotice message={preview?.error} onRetry={refresh} />
          {series && metric !== "overview" && <TrendPreview trend={series} metric={metric} goal={page === "sleep" ? goals.target_sleep_hours : null}
            onMetricChange={page === "exercise" ? setExerciseMetric : undefined} onOpen={(selected) => openTrend(selected, "recent")} />}
        </>}
        <AdvicePanel key={`${date}/${revision}`} category={page} date={date} period={page === "overview" ? undefined : "recent"}
          model={model} onModelChange={setModel} />
        {page === "diet" && <div className="journal-links">
          <button onClick={() => openTrend("weight")}><Scale />体重记录<ChevronRight /></button>
        </div>}
        <footer className="journal-footer">健康记录与解读仅供参考，不作为医疗诊断依据。</footer>
      </main>
      {trend && <TrendSheet initial={trend} date={date} goals={goals} revision={revision} model={model} onModelChange={setModel}
        onClose={() => setTrend(null)} onView={(category, day) => { chooseDate(day); navigate(category, false); }}
        onAddWeight={() => openRecord("diet", true)} onEdit={openEdit} onDeleted={onDeleted} />}
      {form && <RecordSheet open={form.open} onOpenChange={(open) => !open && closeSheet(hideRecord)}
        onOpenChangeComplete={(open) => { if (!open) setForm((previous) => previous?.open ? previous : null); }}
        category={form.category} initialWeight={form.weight} date={date} saving={saving} error={sheetError} onSubmit={submit} />}
      {editing && (editing.record.category === "sleep" ? (
        <SleepEditSheet record={editing.record} open={editing.open} onOpenChange={(open) => !open && closeSheet(hideEdit)}
          onOpenChangeComplete={(open) => { if (!open) setEditing((previous) => previous?.open ? previous : null); }}
          onSave={saveEdit} saving={saving} error={sheetError} />
      ) : (
        <ValueEditSheet record={editing.record} open={editing.open} onOpenChange={(open) => !open && closeSheet(hideEdit)}
          onOpenChangeComplete={(open) => { if (!open) setEditing((previous) => previous?.open ? previous : null); }}
          onSave={saveEdit} saving={saving} error={sheetError} />
      ))}
      <GoalsSheet open={goalsOpen} onOpenChange={(open) => !open && closeSheet(() => setGoalsOpen(false))}
        goals={goals} saving={saving} error={sheetError} onModelChange={setModel}
        onSave={(next) => void saveSheet(async () => { setGoals(await putGoals(next)); setGoalsOpen(false); }, "目标已保存。")}
        onReset={() => { setGoalsOpen(false); setResetOpen(true); }} />
      <ResetSheet open={resetOpen} onOpenChange={setResetOpen} onReset={() => { setGoals(noGoals); refresh(); }} />
      <ImportSheet open={importOpen} onOpenChange={setImportOpen} onImported={refresh} />
      <ExportSheet open={exportOpen} onOpenChange={setExportOpen} />
    </div>
  );
}

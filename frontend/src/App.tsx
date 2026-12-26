import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  ArrowDownToLine, ArrowUpFromLine, CalendarDays, ChartNoAxesColumnIncreasing, Check, ChevronRight,
  HeartPulse, LayoutDashboard, Play, Plus, Settings, Sparkles, Square, Timer, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdviceCard } from "@/components/AdviceCard";
import { InfoPopover } from "@/components/InfoPopover";
import { ErrorNotice, LoadingState } from "@/components/Feedback";
import { RecordItem } from "@/components/RecordItem";
import { TrendBars } from "@/components/charts";
import { OverviewPanel } from "@/components/OverviewPanel";
import { StepTrend } from "@/components/StepTrend";
import { ExportSheet } from "@/components/sheets/ExportSheet";
import { GoalsSheet } from "@/components/sheets/GoalsSheet";
import { ImportSheet } from "@/components/sheets/ImportSheet";
import { ResetSheet } from "@/components/sheets/ResetSheet";
import { RecordSheet } from "@/components/sheets/RecordSheet";
import { SleepEditSheet } from "@/components/sheets/SleepEditSheet";
import { ValueEditSheet } from "@/components/sheets/ValueEditSheet";
import {
  createRecord, deleteRecord, errorMessage, estimate, getGoals, interpret, listRecords, overview,
  putGoals, trends, updateRecord, weightRecords, type Category, type Goals, type HealthRecord,
  type Interpret, type NewRecord, type Overview, type Trend,
} from "./api";
import { ICONS, TABS, scaleMaxFor } from "./constants";
import { clock, nowTime, today } from "./lib/time";
import { overviewDateWindow, type OverviewPeriod } from "./lib/overviewPeriod";

type Page = "overview" | Category;
type OverviewData = { summary: Overview; weights: HealthRecord[] };
type CategoryData = { records: HealthRecord[]; trend: Trend; steps: Trend | null };
type ViewData = { key: string; data?: OverviewData | CategoryData; error?: string };
const noGoals: Goals = { target_weight_kg: null, target_sleep_hours: null, target_exercise_minutes: null };
const navItems = [{ key: "overview", label: "概览", icon: LayoutDashboard }, ...TABS.map((item) => ({ ...item, icon: ICONS[item.key] }))] as const;

export default function App() {
  const todayDate = today();
  const [date, setDate] = useState(today);
  const [page, setPage] = useState<Page>("overview");
  const [period, setPeriod] = useState<OverviewPeriod>("week");
  const [view, setView] = useState<ViewData | null>(null);
  const [revision, setRevision] = useState(0);
  const [goals, setGoals] = useState<Goals>(noGoals);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<{ category: Category; weight: boolean; open: boolean } | null>(null);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [editing, setEditing] = useState<{ record: HealthRecord; open: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [advice, setAdvice] = useState<{ key: string; result?: Interpret; error?: string } | null>(null);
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
  const CategoryIcon = current ? ICONS[current.key] : HeartPulse;
  const title = current?.title ?? "健康日记";
  const viewKey = `${page}/${date}/${page === "overview" ? period : ""}`;
  const activeView = view?.key === viewKey ? view : null;
  const overviewData = activeView?.data && "summary" in activeView.data ? activeView.data : null;
  const categoryData = activeView?.data && "records" in activeView.data ? activeView.data : null;
  const activeAdvice = advice?.key === `${viewKey}/${revision}` ? advice : null;
  const dateLabel = date === todayDate ? "今天" : new Date(`${date}T12:00:00`).toLocaleDateString("zh-CN", { month: "long", day: "numeric" });

  useEffect(() => {
    document.title = `${title} · 交我活`;
  }, [title]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        let data: OverviewData | CategoryData;
        if (page === "overview") {
          const { days } = overviewDateWindow(date, period);
          const [summary, weights] = await Promise.all([overview(days, date), weightRecords(days, date)]);
          data = { summary, weights };
        } else {
          const [records, trend, steps] = await Promise.all([
            listRecords(page, date), trends(page, 7, date),
            page === "exercise" ? trends(page, 7, date, "步") : Promise.resolve(null),
          ]);
          data = { records: records.filter((record) => record.kind !== "weight"), trend, steps };
        }
        if (active) setView({ key: viewKey, data });
      } catch (error) {
        if (active) setView({ key: viewKey, error: `无法读取记录。${errorMessage(error)}` });
      }
    }
    void load();
    return () => { active = false; };
  }, [page, date, period, viewKey, revision]);

  useEffect(() => {
    let active = true;
    getGoals().then((next) => { if (active) setGoals(next); }).catch(() => undefined);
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
      setNotice("");
      setActionError("");
      setConfirmDelete(null);
      setAdvice(null);
      window.scrollTo(0, 0);
    }

    if (animate && next !== page && document.startViewTransition &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(() => flushSync(changePage));
    } else {
      changePage();
    }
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
      if (payload.kind === "weight" && page !== "overview") navigate("overview", false);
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

  async function remove(record: HealthRecord) {
    if (confirmDelete !== record.id) {
      setActionError("");
      setConfirmDelete(record.id);
      return;
    }
    if (deleting) return;
    setDeleting(true);
    setActionError("");
    try {
      await deleteRecord(record.id);
      setConfirmDelete(null);
      setNotice("记录已删除。");
      refresh();
    } catch (error) {
      setActionError(`删除失败。${errorMessage(error)}`);
    } finally {
      setDeleting(false);
    }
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

  async function ask() {
    if (!current || (activeAdvice && !activeAdvice.error && !activeAdvice.result)) return;
    const key = `${viewKey}/${revision}`;
    setAdvice({ key });
    try {
      const result = await interpret(current.key, date);
      setAdvice((previous) => previous?.key === key ? { key, result } : previous);
    } catch (error) {
      setAdvice((previous) => previous?.key === key ? { key, error: `暂时无法生成建议。${errorMessage(error)}` } : previous);
    }
  }

  const hasSteps = Boolean(categoryData?.steps?.recorded_days);
  const hasTrend = categoryData && categoryData.trend.all_recorded_days > 0;
  const showHeaderAdd = !categoryData || categoryData.records.length > 0 || hasTrend;
  const showMainTrend = categoryData && categoryData.trend.recorded_days > 0 &&
    !(hasSteps && categoryData.trend.unit === categoryData.steps?.unit);

  return (
    <div className="journal-shell">
      <aside className="journal-sidebar" aria-label="导航与设置">
        <button type="button" className="journal-brand" onClick={() => navigate("overview")}>
          <span><HeartPulse className="size-5" aria-hidden="true" /></span>
          <strong>交我活</strong>
        </button>
        <nav aria-label="页面导航" className="journal-nav">
          {navItems.map(({ key, label, icon: Icon }) => (
            <button key={key} type="button" data-category={key} aria-current={page === key ? "page" : undefined} onClick={() => navigate(key)}>
              <Icon className="size-[19px]" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="journal-tools">
          <Button variant="ghost" aria-label="导入记录" title="导入记录" onClick={() => setImportOpen(true)}><ArrowDownToLine /><span>导入</span></Button>
          <Button variant="ghost" aria-label="导出记录" title="导出记录" onClick={() => setExportOpen(true)}><ArrowUpFromLine /><span>导出</span></Button>
          <Button variant="ghost" aria-label="设置" title="设置" onClick={() => { setSheetError(""); setGoalsOpen(true); }}><Settings /><span>设置</span></Button>
        </div>
      </aside>

      <main key={page} className="journal-main" data-category={page}>
        <header className="journal-header">
          <h1>{current && <span className="journal-quick-icon"><CategoryIcon className="size-5" aria-hidden="true" /></span>}{title}</h1>
          <div className="journal-header-actions">
            <div className="journal-date">
              <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
              <input
                aria-label={page === "sleep" ? "选择醒来日期" : "选择记录日期"}
                type="date" value={date} max={todayDate}
                onChange={(event) => {
                  if (!event.target.value || event.target.value > todayDate) return;
                  setDate(event.target.value);
                  setAdvice(null);
                  setNotice("");
                  setActionError("");
                  setConfirmDelete(null);
                }}
              />
              {page === "sleep" && <InfoPopover label="睡眠日期说明">睡眠记录归入醒来的日期。</InfoPopover>}
            </div>
            {date !== todayDate && <Button type="button" variant="ghost" className="journal-utility" onClick={() => {
              setDate(todayDate);
              setAdvice(null);
              setNotice("");
              setActionError("");
              setConfirmDelete(null);
            }}>今天</Button>}
            {current && showHeaderAdd && <Button className="journal-primary" onClick={() => openRecord(current.key)}><Plus />{current.action}</Button>}
          </div>
        </header>

        {notice && <div role="status" className="journal-notice"><Check className="size-4" />{notice}<Button variant="ghost" size="icon-sm" aria-label="关闭提示" onClick={() => setNotice("")}><X /></Button></div>}

        {page === "overview" && (
          <section className="journal-quick" aria-labelledby="quick-title">
            <h2 id="quick-title">添加记录</h2>
            <div className="journal-quick-grid">
              {TABS.map((item) => {
                const Icon = ICONS[item.key];
                return (
                  <button key={item.key} type="button" data-category={item.key} onClick={() => { navigate(item.key, false); openRecord(item.key); }}>
                    <span className="journal-quick-icon"><Icon className="size-5" aria-hidden="true" /></span>
                    <strong>{item.action}</strong>
                    <span className="journal-quick-add"><Plus className="size-3.5" aria-hidden="true" /></span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {activeView?.error && <ErrorNotice message={activeView.error} onRetry={() => { setView(null); refresh(); }} />}

        {page === "overview" ? (
          !activeView?.error && <OverviewPanel
            period={period} onPeriodChange={(next) => { setPeriod(next); setConfirmDelete(null); setActionError(""); }} summary={overviewData?.summary ?? null}
            weights={overviewData?.weights ?? []} loading={!activeView} goals={goals}
            selectedDate={date} confirmingDelete={confirmDelete} deleting={deleting} deleteError={actionError}
            onEditWeight={openEdit} onDeleteWeight={(record) => void remove(record)}
            onCancelDelete={() => { setConfirmDelete(null); setActionError(""); }}
            onAddWeight={() => openRecord("diet", true)} onOpenCategory={navigate}
            onImport={() => setImportOpen(true)}
          />
        ) : current && (
          <div className="journal-detail-grid">
            <div className="journal-insights">
              {page === "exercise" && (runStart != null || date === todayDate) && (
                <div className="journal-panel">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="journal-panel-title"><Timer aria-hidden="true" />{runStart == null ? "跑步计时" : <span aria-label="跑步计时中" className="tabular-nums">{clock(elapsed)}</span>}</h2>
                    {runStart == null
                      ? <Button variant="outline" className="journal-utility" onClick={startRun}><Play />开始计时</Button>
                      : <Button className="journal-utility" disabled={stoppingRun} onClick={() => void stopRun()}><Square />{stoppingRun ? "正在保存…" : "结束并保存"}</Button>}
                  </div>
                  {runError && <div className="mt-3"><ErrorNotice message={runError} /></div>}
                </div>
              )}

              {categoryData && hasTrend && (
                <section aria-labelledby="advice-title" className="journal-panel">
                  <div className="journal-section-heading">
                    <div className="flex items-center gap-1">
                      <h2 id="advice-title" className="journal-panel-title"><Sparkles aria-hidden="true" />AI 解读</h2>
                      <InfoPopover label="记录解读说明">生成时会结合所选日期的记录、近 7 天汇总和目标。配置外部模型后，相关数据会发送给该服务，可能产生费用。未连接模型时展示本地示例。</InfoPopover>
                    </div>
                    <Button className="journal-primary" onClick={() => void ask()} disabled={Boolean(activeAdvice && !activeAdvice.result && !activeAdvice.error)}>
                      {activeAdvice?.result ? "重新生成" : activeAdvice && !activeAdvice.error ? "生成中…" : "生成解读"}
                    </Button>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">近 7 天有 {categoryData.trend.all_recorded_days} 天记录了{current.label}</p>
                  {activeAdvice?.error && <div className="mt-3"><ErrorNotice message={activeAdvice.error} /></div>}
                  {activeAdvice?.result && <div className="journal-reveal mt-3"><AdviceCard result={activeAdvice.result} /></div>}
                </section>
              )}

              {categoryData && hasTrend && (
                <section aria-labelledby="trend-title" className="journal-panel">
                  <div className="journal-section-heading">
                    <h2 id="trend-title" className="journal-panel-title"><ChartNoAxesColumnIncreasing aria-hidden="true" />7 天趋势</h2>
                  </div>
                  {showMainTrend && (
                    <div className="mt-3">
                      <TrendBars trend={categoryData.trend} today={date} scaleMax={scaleMaxFor(page, goals, categoryData.trend.days.map((day) => day.total))} />
                      {categoryData.trend.total > 0 && <p>合计 {Math.round(categoryData.trend.total).toLocaleString()} {categoryData.trend.unit}</p>}
                      {page === "sleep" && goals.target_sleep_hours != null && <p>每晚目标 {goals.target_sleep_hours} 小时</p>}
                      {categoryData.trend.rhythm && categoryData.trend.rhythm.samples > 0 && (
                        <p>平均 {categoryData.trend.rhythm.avg_bedtime} 入睡 · {categoryData.trend.rhythm.avg_wake} 醒来</p>
                      )}
                    </div>
                  )}
                  {categoryData.steps && categoryData.steps.recorded_days > 0 && <StepTrend trend={categoryData.steps} selectedDate={date} />}
                </section>
              )}

              {page === "diet" && (
                <button type="button" className="journal-secondary-link" onClick={() => openRecord("diet", true)}>
                  记录体重 <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <section aria-labelledby="records-title" className="journal-records">
              <div className="journal-section-heading">
                <h2 id="records-title">{dateLabel}的记录</h2>
                {categoryData && categoryData.records.length > 0 && <span>{categoryData.records.length} 条记录</span>}
              </div>
              {!activeView && <LoadingState label="正在读取记录…" />}
              {categoryData && (categoryData.records.length ? (
                <div className="grid gap-2.5">
                  {categoryData.records.map((record) => <RecordItem
                    key={record.id} record={record} confirming={confirmDelete === record.id}
                    deleting={deleting} deleteError={actionError}
                    onEdit={() => openEdit(record)} onDelete={() => void remove(record)}
                    onCancelDelete={() => { setConfirmDelete(null); setActionError(""); }}
                  />)}
                </div>
              ) : (
                <div className="journal-empty">
                  <span className="journal-quick-icon"><CategoryIcon className="size-6" aria-hidden="true" /></span>
                  <h3>{dateLabel}还没有{current.label}记录</h3>
                  {!showHeaderAdd && <Button className="journal-primary" onClick={() => openRecord(current.key)}><Plus />{current.action}</Button>}
                </div>
              ))}
            </section>
          </div>
        )}
        <footer className="journal-footer">
          <p>健康记录与解读仅供参考，不作为医疗诊断依据。</p>
          <p>更新于 <time dateTime="2026-12-01">2026.12.01</time></p>
        </footer>
      </main>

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
        goals={goals} saving={saving} error={sheetError}
        onSave={(next) => void saveSheet(async () => { setGoals(await putGoals(next)); setGoalsOpen(false); }, "目标已保存。")}
        onReset={() => { setGoalsOpen(false); setResetOpen(true); }} />
      <ResetSheet open={resetOpen} onOpenChange={setResetOpen} onReset={() => { setGoals(noGoals); refresh(); }} />
      <ImportSheet open={importOpen} onOpenChange={setImportOpen} onImported={refresh} />
      <ExportSheet open={exportOpen} onOpenChange={setExportOpen} />
    </div>
  );
}

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AdviceCard } from "@/components/AdviceCard";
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
  createRecord,
  deleteRecord,
  estimate,
  getGoals,
  interpret,
  listRecords,
  overview,
  putGoals,
  trends,
  updateRecord,
  weightRecords,
  type Category,
  type Goals,
  type HealthRecord,
  type Interpret,
  type NewRecord,
  type Overview,
  type Trend,
} from "./api";
import { ICONS, TABS, scaleMaxFor } from "./constants";
import { clock, nowTime, today } from "./lib/time";
import { overviewDateWindow, type OverviewPeriod } from "./lib/overviewPeriod";
import { cn } from "./lib/utils";
import { Download, LayoutDashboard, Play, Plus, Settings, Sparkles, Square, Upload } from "lucide-react";

export default function App() {
  const [date, setDate] = useState(today());
  const todayDate = today();
  const [page, setPage] = useState<"overview" | Category>("overview");
  const [tab, setTab] = useState<Category>("diet");
  const [period, setPeriod] = useState<OverviewPeriod>("week");
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [weightHistory, setWeightHistory] = useState<HealthRecord[]>([]);
  const [trend, setTrend] = useState<Trend | null>(null);
  const [stepTrend, setStepTrend] = useState<Trend | null>(null);
  const [summary, setSummary] = useState<Overview | null>(null);
  const [result, setResult] = useState<Interpret | null>(null);
  const [goals, setGoals] = useState<Goals>({
    target_weight_kg: null,
    target_sleep_hours: null,
    target_exercise_minutes: null,
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [editingValue, setEditingValue] = useState<HealthRecord | null>(null);
  const [editingSleep, setEditingSleep] = useState<HealthRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const [runStart, setRunStart] = useState<number | null>(() => {
    try {
      const saved = Number(sessionStorage.getItem("jiawohuo.runStart"));
      return Number.isFinite(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  const [elapsed, setElapsed] = useState(() =>
    runStart == null ? 0 : Math.max(0, Math.floor((Date.now() - runStart) / 1000)),
  );

  const current = TABS.find((t) => t.key === tab)!;

  async function load(category: Category, endDate = date) {
    setLoading(true);
    setError("");
    setStepTrend(null);
    try {
      const [list, trendData, stepTrendData] = await Promise.all([
        listRecords(category, endDate),
        trends(category, 7, endDate),
        category === "exercise" ? trends(category, 7, endDate, "步") : Promise.resolve(null),
      ]);
      setRecords(category === "diet" ? list.filter((record) => record.kind !== "weight") : list);
      setTrend(trendData);
      setStepTrend(stepTrendData);
    } catch (e) {
      setError(`读取失败：${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadSummary(endDate = date, selectedPeriod = period) {
    const window = overviewDateWindow(endDate, selectedPeriod);
    setSummary(null);
    setWeightHistory([]);
    setLoading(true);
    setError("");
    try {
      const [summaryData, weights] = await Promise.all([
        overview(window.days, endDate),
        weightRecords(window.days, endDate),
      ]);
      setSummary(summaryData);
      setWeightHistory(weights);
    } catch (e) {
      setError(`读取概览失败：${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }

  function refreshCurrent() {
    if (page === "overview") return loadSummary();
    return load(tab);
  }

  useEffect(() => {
    setConfirmDelete(null);
    if (page === "overview") {
      setResult(null);
      void loadSummary(date, period);
      document.title = "概览 · 交我活";
    } else {
      setResult(null);
      void load(tab, date);
      document.title = `${current.label} · 交我活`;
    }
  }, [page, tab, current.label, date, period]);


  useEffect(() => {
    getGoals()
      .then(setGoals)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(""), 6000);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (runStart == null) return;
    const tick = () => setElapsed(Math.floor((Date.now() - runStart) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [runStart]);

  async function submit(payload: NewRecord) {
    setSaving(true);
    try {
      // 饮食不填热量：按说明估算，估完仍可改
      if (payload.category === "diet" && payload.value == null && payload.note) {
        const est = await estimate(payload.note);
        payload = {
          ...payload,
          value: est.value,
          estimated: est.value != null,
          estimate_basis: est.estimate_basis,
        };
      }
      await createRecord(payload);
      setFormOpen(false);
      await refreshCurrent();
    } catch (err) {
      setError(`保存失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  async function stopRun() {
    const minutes = Math.max(1, Math.round(elapsed / 60));
    const stoppedOn = today();
    try {
      await createRecord({
        category: "exercise",
        occurred_at: `${stoppedOn}T${nowTime()}:00`,
        value: minutes,
        unit: "分钟",
        note: `跑步 ${minutes} 分钟`,
        kind: "run",
      });
      setRunStart(null);
      setElapsed(0);
      try {
        sessionStorage.removeItem("jiawohuo.runStart");
      } catch {
        // 会话存储不可用时，仍正常结束并保存运动记录。
      }
      if (date !== stoppedOn) setDate(stoppedOn);
      else await load("exercise", stoppedOn);
    } catch (err) {
      setError(`保存失败：${(err as Error).message}`);
    }
  }

  async function remove(id: string) {
    setConfirmDelete(null);
    try {
      await deleteRecord(id);
      await refreshCurrent();
    } catch (err) {
      setError(`删除失败：${(err as Error).message}`);
    }
  }

  async function saveValue(value: number | null) {
    if (!editingValue) return;
    try {
      await updateRecord(editingValue.id, value);
      setEditingValue(null);
      await refreshCurrent();
    } catch (err) {
      setError(`修改失败：${(err as Error).message}`);
    }
  }

  async function saveSleep(startAt: string, endAt: string) {
    if (!editingSleep) return;
    try {
      await updateRecord(editingSleep.id, null, { start_at: startAt, end_at: endAt });
      setEditingSleep(null);
      await refreshCurrent();
    } catch (err) {
      setError(`修改失败：${(err as Error).message}`);
    }
  }

  async function saveGoals(next: Goals) {
    try {
      setGoals(await putGoals(next));
      setGoalsOpen(false);
      await refreshCurrent();
    } catch (err) {
      setError(`保存目标失败：${(err as Error).message}`);
    }
  }

  function resetCompleted() {
    setGoals({ target_weight_kg: null, target_sleep_hours: null, target_exercise_minutes: null });
    setRecords([]);
    setWeightHistory([]);
    setResult(null);
    void refreshCurrent();
  }

  async function ask() {
    setError("");
    try {
      setResult(await interpret(tab, date));
    } catch (err) {
      setError(`解读失败：${(err as Error).message}`);
    }
  }

  return (
    <div className="mx-auto min-h-screen w-full max-w-[430px] px-4 pt-6 pb-28">
      <header className="mb-6 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{page === "overview" ? "概览" : current.label}</h1>
          <div className="mt-1 flex items-center gap-2">
            <input
              aria-label="选择日期"
              type="date"
              value={date}
              max={todayDate}
              onChange={(event) => setDate(event.target.value)}
              className="h-8 rounded-md border bg-background px-2 text-sm text-muted-foreground"
            />
            {date !== todayDate && (
              <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setDate(todayDate)}>
                今天
              </Button>
            )}
          </div>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" title="导入" aria-label="导入" onClick={() => setImportOpen(true)}>
            <Download className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" title="导出" aria-label="导出" onClick={() => setExportOpen(true)}>
            <Upload className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" title="目标设置" aria-label="目标设置" onClick={() => setGoalsOpen(true)}>
            <Settings className="size-4" />
          </Button>
        </div>
      </header>

      {error && (
        <p className="fixed bottom-24 left-1/2 z-[60] w-[min(398px,calc(100vw-2rem))] -translate-x-1/2 rounded-lg bg-destructive px-3 py-2 text-sm text-white shadow-lg">
          {error}
        </p>
      )}

      {page === "overview" ? (
        <OverviewPanel
          period={period}
          onPeriodChange={setPeriod}
          summary={summary}
          weights={weightHistory}
          loading={loading}
          goals={goals}
          selectedDate={date}
          confirmingDelete={confirmDelete}
          onEditWeight={setEditingValue}
          onDeleteWeight={(record) =>
            confirmDelete === record.id ? void remove(record.id) : setConfirmDelete(record.id)
          }
        />
      ) : (
        <>
          {tab === "exercise" && stepTrend && <StepTrend trend={stepTrend} selectedDate={date} />}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">{date === todayDate ? "今日记录" : `${date} 记录`}</h2>
              <Button size="sm" variant="outline" onClick={() => setFormOpen(true)}>
                <Plus className="size-4" />
                记一条
              </Button>
            </div>

            {tab === "exercise" && (runStart != null || date === todayDate) && (
              <Card className="flex flex-row items-center justify-between p-4">
                {runStart == null ? (
                  <>
                    <div>
                      <p className="text-sm font-medium">跑步</p>
                      <p className="text-xs text-muted-foreground">点开始计时</p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        const startedAt = Date.now();
                        setRunStart(startedAt);
                        setElapsed(0);
                        try {
                          sessionStorage.setItem("jiawohuo.runStart", String(startedAt));
                        } catch {
                          // 计时仍可在当前页面使用，只是不保留刷新恢复能力。
                        }
                      }}
                    >
                      <Play className="size-4" />
                      开始
                    </Button>
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-2xl font-semibold tabular-nums">{clock(elapsed)}</p>
                      <p className="text-xs text-muted-foreground">计时中</p>
                    </div>
                    <Button size="sm" variant="destructive" onClick={stopRun}>
                      <Square className="size-4" />
                      结束
                    </Button>
                  </>
                )}
              </Card>
            )}

            {loading ? (
              <p className="py-8 text-center text-sm text-muted-foreground">读取中…</p>
            ) : records.length === 0 ? (
              <div className="rounded-xl border border-dashed px-4 py-8 text-center">
                <p className="text-sm">{date === todayDate ? "今天还没有" : "这一天还没有"}{current.label}记录。</p>
                <p className="mt-1 text-sm text-muted-foreground">点右上角的「记一条」开始。</p>
              </div>
            ) : (
              records.map((record) => (
                <RecordItem
                  key={record.id}
                  record={record}
                  confirming={confirmDelete === record.id}
                  onEdit={() => (record.category === "sleep" ? setEditingSleep(record) : setEditingValue(record))}
                  onDelete={() => (confirmDelete === record.id ? void remove(record.id) : setConfirmDelete(record.id))}
                />
              ))
            )}
          </section>

          {trend && (
            <section className="mt-6 space-y-2">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-medium text-muted-foreground">近 7 天</h2>
                <span className="text-xs tabular-nums text-muted-foreground">{trend.recorded_days}/7 天有记录</span>
                {tab === "sleep" && goals.target_sleep_hours != null && (
                  <span className="text-xs text-muted-foreground">目标 {goals.target_sleep_hours} h</span>
                )}
              </div>
              <Card className="p-4">
                <TrendBars
                  trend={trend}
                  today={date}
                  scaleMax={scaleMaxFor(tab, goals, trend.days.map((day) => day.total))}
                />
                <p className="mt-3 text-xs text-muted-foreground">
                  合计 {Math.round(trend.total)} {trend.unit}
                  {trend.other_units.map((other) => ` · 另有 ${Math.round(other.total)} ${other.unit}`).join("")}
                </p>
                {trend.rhythm && trend.rhythm.samples > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    平均 {trend.rhythm.avg_bedtime} 入睡 · {trend.rhythm.avg_wake} 醒来
                  </p>
                )}
              </Card>
            </section>
          )}

          <section className="mt-6 space-y-2">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">下一步建议</h2>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={ask}>
                <Sparkles className="size-3.5" />
                生成
              </Button>
            </div>
            {result ? (
              <AdviceCard result={result} />
            ) : (
              <div className="rounded-xl border border-dashed px-4 py-6 text-center">
                <p className="text-sm text-muted-foreground">还没有建议，点右上角生成。</p>
              </div>
            )}
          </section>
        </>
      )}


      <nav className="fixed bottom-0 left-1/2 w-full max-w-[430px] -translate-x-1/2 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="grid grid-cols-4">
          <button
            className={cn(
              "flex flex-col items-center gap-1 py-2.5 text-xs transition-colors",
              page === "overview" ? "font-medium text-primary" : "text-muted-foreground",
            )}
            aria-current={page === "overview" ? "page" : undefined}
            onClick={() => setPage("overview")}
          >
            <LayoutDashboard className="size-5" />
            概览
          </button>
          {TABS.map((t) => {
            const Icon = ICONS[t.key];
            return (
              <button
                key={t.key}
                className={cn(
                  "flex flex-col items-center gap-1 py-2.5 text-xs transition-colors",
                  page === t.key ? "font-medium text-primary" : "text-muted-foreground",
                )}
                aria-current={page === t.key ? "page" : undefined}
                onClick={() => {
                  setTab(t.key);
                  setPage(t.key);
                }}
              >
                <Icon className="size-5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <RecordSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        category={tab}
        date={date}
        saving={saving}
        onSubmit={submit}
      />
      <ValueEditSheet
        record={editingValue}
        onOpenChange={(open) => !open && setEditingValue(null)}
        onSave={saveValue}
      />
      <SleepEditSheet
        record={editingSleep}
        onOpenChange={(open) => !open && setEditingSleep(null)}
        onSave={saveSleep}
      />
      <GoalsSheet
        open={goalsOpen}
        onOpenChange={setGoalsOpen}
        goals={goals}
        onSave={saveGoals}
        onReset={() => {
          setGoalsOpen(false);
          setResetOpen(true);
        }}
      />
      <ResetSheet
        open={resetOpen}
        onOpenChange={setResetOpen}
        onReset={resetCompleted}
        onError={setError}
      />
      <ImportSheet
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => void refreshCurrent()}
        onError={setError}
      />
      <ExportSheet open={exportOpen} onOpenChange={setExportOpen} />
    </div>
  );
}

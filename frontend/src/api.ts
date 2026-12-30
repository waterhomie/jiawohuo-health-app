export type Category = "diet" | "exercise" | "sleep";

export type EstimateBasis = {
  status: "estimated" | "unsupported";
  title?: string;
  input_type?: "text" | "photo";
  model?: string;
  elapsed_ms?: number;
  total_tokens?: number | null;
  low_kcal?: number;
  high_kcal?: number;
  message?: string;
  method?: string;
  source_name?: string;
  source_url?: string;
  items?: {
    name: string;
    portion_g: number;
    low_g?: number;
    high_g?: number;
    edible_fraction: number;
    edible_g: number;
    kcal_per_100g: number;
    energy_kcal: number;
    assumption: string;
    source_url: string;
  }[];
};

export type HealthRecord = {
  id: string;
  category: Category;
  occurred_at: string;
  value: number | null;
  unit: string | null;
  source: "manual" | "import";
  note: string;
  created_at: string;
  estimated: boolean;
  estimate_basis: EstimateBasis | null;
  kind: string | null;
  start_at: string | null;
  end_at: string | null;
};

export type NewRecord = {
  category: Category;
  occurred_at: string;
  value: number | null;
  unit: string | null;
  note: string;
  estimated?: boolean;
  estimate_basis?: EstimateBasis | null;
  kind?: string | null;
  start_at?: string | null;
  end_at?: string | null;
};

export type TrendDay = { date: string; total: number; count: number };

export type Trend = {
  category: Category;
  unit: string;
  days: TrendDay[];
  missing: string[];
  total: number;
  recorded_days: number;
  all_recorded_days: number;
  other_units: { unit: string; total: number }[];
  rhythm?: {
    samples: number;
    avg_bedtime: string | null;
    avg_wake: string | null;
    bedtime_spread_minutes: number;
  };
};

export type Estimate = {
  value: number | null;
  matched: string[];
  estimate_basis: EstimateBasis | null;
  mock: boolean;
};

export type AdvicePoint = {
  text: string;
  suggestion: string;
  evidence: string[];
};

export type SleepDetail = { day: string; bed: string; wake: string; minutes: number; recent: boolean };
export type Finding = {
  short_nights?: SleepDetail[];
  topic: Category;
  title: string;
  evidence: string[];
  reading: string;
  samples: Record<string, string>;
};

export type Interpret = AdvicePoint & {
  findings: Finding[];
  snapshot: string;
  priority: Category | null;
  others: Partial<Record<Category, AdvicePoint>>;
  alternative: string | null;
  observation: string | null;
  review: string | null;
  model: string | null;
  elapsed_ms: number | null;
  total_tokens: number | null;
  statistics: string[];
  basis: string[];
  mock: boolean;
  fallback_reason: string | null;
};

export class ConfirmationChanged extends Error {}
export class AnswerRejected extends Error {}

async function read<T>(res: Response): Promise<T> {
  if (!res.ok) {
    if (res.status >= 500) throw new Error("暂时无法连接服务，请稍后重试。");
    const body = await res.json().catch(() => null);
    if (res.status === 400 && (res.headers.has("X-Answer-Rejected") ||
        body?.detail === "回复缺少可核对的依据或超出统计范围，已保留本机对照。")) throw new AnswerRejected(body.detail);
    if (res.status === 409) throw new ConfirmationChanged(body?.detail || "信息已变化，未发送。请重新确认。");
    if (typeof body?.detail === "string") throw new Error(body.detail);
    if (res.status === 422) throw new Error("请检查填写的内容后重试。");
    throw new Error("请求未完成，请重试。");
  }
  return res.json().catch(() => { throw new Error("服务返回异常，请稍后重试。"); }) as Promise<T>;
}

export function errorMessage(error: unknown) {
  if (error instanceof TypeError) return "暂时无法连接服务，请检查连接后重试。";
  return error instanceof Error && error.message ? error.message : "请稍后重试。";
}

export const listRecords = (category: Category, date: string) =>
  fetch(`/api/records?category=${category}&date=${date}`).then((r) => read<HealthRecord[]>(r));

export const createRecord = (input: NewRecord) =>
  fetch("/api/records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }).then((r) => read<HealthRecord>(r));

export const deleteRecord = (id: string) =>
  fetch(`/api/records/${id}`, { method: "DELETE" }).then((r) => {
    if (!r.ok) return read<never>(r);
  });

export const interpret = (category: Category | "overview", date: string, days: number, priority: Category | null,
  confirmation?: { snapshot: string; service_id: string }) =>
  fetch(confirmation ? "/api/interpret" : "/api/interpret/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category, date, days, priority, ...confirmation }),
  }).then((r) => read<Interpret>(r));

export type QueryMetric = "sleep" | "bed" | "wake" | "short" | "steps" | "exercise" | "diet" | "meals" | "weight";

export type QueryPlan = {
  mode: "summarize" | "compare_periods" | "compare_weekdays" | "compare_short_sleep" | "compare_levels";
  start: string;
  end: string;
  metrics: QueryMetric[];
  weekdays_only: boolean;
  split: string | null;
  weekdays: number[] | null;
  by: QueryMetric | null;
};

export type QueryFocus = "sleep_timing" | "duration" | "activity" | "diet";
export type Question = {
  short_sleep_context?: boolean;
  conversation?: "clarification" | "advice" | "discussion";
  previous_focus?: QueryFocus;
  date: string;
  days: number;
  topic: Category | null;
  question: string;
  previous?: QueryPlan;
  previous_id?: string;
  service_id: string;
};

export type QuestionPreview = { message: string; snapshot: string };
type QuerySource = { model: string; elapsed_ms: number; total_tokens: number | null };
export type QueryRow = {
  metric: QueryMetric;
  label: string;
  unit: string;
  cells: { value: string; samples: Record<string, string> }[];
  change: string | null;
  eligible: boolean;
};
export type DiaryReply = QuerySource & { conversation: Question["conversation"]; reply: string; source: "local" | "model"; requested: boolean };
export type QueryResult = QuestionPreview & QuerySource & {
  focus?: QueryFocus | null;
  timing?: string | null;
  plan: QueryPlan;
  context_id: string;
  comparisons: Partial<Record<QueryMetric, string>>;
  groups: string[];
  rows: QueryRow[];
  notes: string[];
};
export type QueryAnswer = QuerySource & { text: string; references: QueryMetric[]; partial: boolean };

const questionRequest = <T,>(action: string, body: Question, signal?: AbortSignal) =>
  fetch(`/api/interpret/question/${action}`, {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => read<T>(r));

export const previewQuestion = (input: Question, signal?: AbortSignal) => questionRequest<QuestionPreview>("preview", input, signal);
export const planQuestion = (input: Question & { snapshot: string }, signal?: AbortSignal) => questionRequest<QueryResult | DiaryReply>("plan", input, signal);
export const answerQuestion = (input: Question & { snapshot: string; plan: QueryPlan }, signal?: AbortSignal) => questionRequest<QueryAnswer>("answer", input, signal);

export const estimateMeal = (input: { text: string } | { image: string }, serviceId: string) =>
  fetch("/api/estimate/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, service_id: serviceId }),
  }).then((r) => read<Estimate>(r));

export const estimate = (text: string) =>
  fetch("/api/estimate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  }).then((r) => read<Estimate>(r));

export const updateRecord = (
  id: string,
  changes: Partial<Pick<HealthRecord, "value" | "note" | "start_at" | "end_at" | "estimated" | "estimate_basis">>,
) =>
  fetch(`/api/records/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(changes),
  }).then((r) => read<HealthRecord>(r));

export const trends = (category: Category, days = 7, end?: string, unit?: string) =>
  fetch(`/api/trends?category=${category}&days=${days}${end ? `&end=${end}` : ""}${unit ? `&unit=${encodeURIComponent(unit)}` : ""}`).then((r) => read<Trend>(r));

export const weightRecords = (days = 30, end?: string) =>
  fetch(`/api/weight-records?days=${days}${end ? `&end=${end}` : ""}`).then((r) => read<HealthRecord[]>(r));

export const exportUrl = (format: "csv" | "json" | "md") => `/api/export?format=${format}`;

export type ImportPreview = {
  total: number;
  sample: { category: string; occurred_at: string; value: number | null; unit: string; note: string }[];
  errors: { line: number; reason: string }[];
  duplicates: number;
  ignored: Record<string, number>;
};

export type ImportResult = {
  inserted: number;
  skipped: number;
  errors: { line: number; reason: string }[];
  ignored: Record<string, number>;
};

export const templateUrl = "/api/import/template";

const postImport = <T,>(path: string, text: string) =>
  fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  }).then((r) => read<T>(r));

export const importPreview = (text: string) => postImport<ImportPreview>("/api/import/preview", text);

export const importCommit = (text: string) => postImport<ImportResult>("/api/import/commit", text);

const postAppleHealth = <T,>(path: string, file: File) =>
  fetch(`${path}?filename=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  }).then((r) => read<T>(r));

export const appleHealthPreview = (file: File) =>
  postAppleHealth<ImportPreview>("/api/import/apple-health/preview", file);

export const appleHealthCommit = (file: File) =>
  postAppleHealth<ImportResult>("/api/import/apple-health/commit", file);

export type ResetPreview = { records: number; goals: number };
export type ResetResult = { deleted_records: number; deleted_goals: number };
export const resetPreview = () => fetch("/api/reset/preview").then((r) => read<ResetPreview>(r));
export const resetAll = (confirmation: string) =>
  fetch("/api/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirmation }),
  }).then((r) => read<ResetResult>(r));

export type ModelConfig = {
  service_id: string;
  base_url: string;
  model: string;
  api_key_set: boolean;
  environment_overrides: string[];
};

export type ModelConfigUpdate = {
  base_url: string;
  model: string;
  api_key?: string;
  clear_api_key?: boolean;
};

export const getModelConfig = () =>
  fetch("/api/model/config").then((r) => read<ModelConfig>(r));

export const saveModelConfig = (config: ModelConfigUpdate) =>
  fetch("/api/model/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  }).then((r) => read<ModelConfig>(r));

export type ModelCheck = { status: "not_configured" | "connected" | "failed"; message: string };
export const checkModelConnection = () =>
  fetch("/api/model/check", { method: "POST" }).then((r) => read<ModelCheck>(r));

export type Overview = {
  start: string;
  end: string;
  days: number;
  categories: Record<Category, Omit<Trend, "category">>;
  extra_steps: Omit<Trend, "category"> | null;
};

export const overview = (days = 7, end?: string) =>
  fetch(`/api/overview?days=${days}${end ? `&end=${end}` : ""}`).then((r) => read<Overview>(r));

export type Goals = {
  target_weight_kg: number | null;
  target_sleep_hours: number | null;
  target_exercise_minutes: number | null;
};

export const getGoals = () => fetch("/api/goals").then((r) => read<Goals>(r));

export const putGoals = (goals: Goals) =>
  fetch("/api/goals", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(goals),
  }).then((r) => read<Goals>(r));

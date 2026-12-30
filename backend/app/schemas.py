"""接口的输入与输出形状。改字段先改这里。"""

import json
import math
import re
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, Field, HttpUrl, field_validator, model_validator

Category = Literal["diet", "exercise", "sleep"]
DEFAULT_UNIT = {"diet": "kcal", "exercise": "分钟", "sleep": "小时"}
UNIT_ALIASES = {"step": "步", "steps": "步", "min": "分钟", "minute": "分钟", "minutes": "分钟",
                "h": "小时", "hour": "小时", "hours": "小时", "kg": "kg", "kcal": "kcal"}


def validation_message(error) -> str:
    first = error.errors()[0]
    reason = first.get("ctx", {}).get("error")
    if isinstance(reason, ValueError):
        return str(reason)
    field = first["loc"][-1] if first["loc"] else None
    return {"value": "请输入有效数值。", "date": "请选择有效的日期。", "end": "请选择有效的截止日期。",
            "target_sleep_hours": "睡眠目标需大于 0 且不超过 24 小时。",
            "target_exercise_minutes": "每天的运动目标需大于 0 且不超过 1440 分钟。",
            "target_weight_kg": "请填写有效的正数体重目标。",
            "days": "请选择有效的天数。"}.get(field, "请检查填写的内容和格式。")


def canonical_unit(category: Category, unit: str | None) -> str:
    unit = (unit or "").strip() or DEFAULT_UNIT[category]
    return UNIT_ALIASES.get(unit.casefold(), unit)


def validate_amount(value: float, unit: str) -> None:
    if not math.isfinite(value) or value > 2**53 - 1:
        raise ValueError("数值无效或过大，请检查数值和单位。")
    if value < 0:
        raise ValueError("数值不能为负数。")
    if unit == "步" and not value.is_integer():
        raise ValueError("步数必须是非负整数。")
    if unit == "kg" and not value:
        raise ValueError("体重必须大于 0 kg。")
    if unit == "小时" and value > 24:
        raise ValueError("单条睡眠时长不能超过 24 小时。")


def reject_boolean(value):
    if isinstance(value, bool):
        raise ValueError("请输入数值，不能使用布尔值。")
    return value


Amount = Annotated[float, BeforeValidator(reject_boolean)]


class EstimateItem(BaseModel):
    name: str
    low_g: float | None = Field(default=None, gt=0)
    high_g: float | None = Field(default=None, gt=0)
    portion_g: float = Field(gt=0)
    edible_fraction: float = Field(ge=0, le=1)
    kcal_per_100g: float = Field(ge=0)
    energy_kcal: float = Field(ge=0)
    assumption: str
    source_url: HttpUrl


class EstimateDetails(BaseModel):
    title: str | None = None
    input_type: Literal["photo", "text"] | None = None
    model: str | None = None
    low_kcal: int | None = Field(default=None, ge=0)
    high_kcal: int | None = Field(default=None, ge=0)
    message: str | None = None
    method: str | None = None
    source_name: str | None = None
    source_url: HttpUrl | None = None
    items: list[EstimateItem] | None = None


class RecordFields(BaseModel):
    category: Category
    occurred_at: str
    value: Amount | None = None
    unit: str | None = None
    source: Literal["manual", "import"] = "manual"
    note: str = ""
    estimated: bool = False
    estimate_basis: dict | None = None
    kind: str | None = None
    start_at: str | None = None
    end_at: str | None = None


class RecordIn(RecordFields):
    @field_validator("occurred_at", "start_at", "end_at")
    @classmethod
    def local_time(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            match = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,6}))?)?)?", value)
            if not match:
                raise ValueError
            *parts, fraction = match.groups("0")
            return datetime(*map(int, parts), microsecond=int(fraction.ljust(6, "0"))).isoformat()
        except ValueError:
            raise ValueError("请填写有效的本地日期和时间，例如 2026-11-15 12:30。") from None

    @model_validator(mode="after")
    def validate_record(self):
        self.unit = canonical_unit(self.category, self.unit)
        if self.kind == "weight" or self.unit == "kg":
            if self.category != "diet" or self.kind != "weight" or self.unit != "kg" or self.value is None:
                raise ValueError("体重记录必须使用饮食类别、weight 类型、正数数值和 kg 单位。")
        elif self.category != "exercise" and self.unit != DEFAULT_UNIT[self.category]:
            raise ValueError(f"该类别应使用 {DEFAULT_UNIT[self.category]} 单位。")
        elif self.category == "exercise" and self.unit in ("小时", "kcal"):
            raise ValueError("计时运动请填写分钟，步数请使用步。")
        if self.kind == "steps" and self.unit != "步":
            raise ValueError("步数记录请使用步。")
        if self.value is not None:
            validate_amount(self.value, self.unit)
        if bool(self.start_at) != bool(self.end_at):
            raise ValueError("开始时间和结束时间需要同时填写。")
        if self.start_at and self.end_at:
            seconds = (datetime.fromisoformat(self.end_at) - datetime.fromisoformat(self.start_at)).total_seconds()
            if seconds <= 0:
                raise ValueError("结束时间必须晚于开始时间，跨夜请填写正确的日期。")
            if self.category == "sleep" and seconds > 86400:
                raise ValueError("单条睡眠区间不能超过 24 小时。")
        if self.estimated and self.value is None:
            raise ValueError("估算记录需要填写数值。")
        if self.estimate_basis is not None:
            try:
                json.dumps(self.estimate_basis, allow_nan=False)
                EstimateDetails.model_validate(self.estimate_basis, strict=True)
            except ValueError:
                raise ValueError("请检查估算依据中的食物明细、数值和来源。") from None
        return self


class Record(RecordFields):
    id: str
    created_at: str


class RecordPatch(BaseModel):
    value: Amount | None = None
    estimated: bool = False
    estimate_basis: dict | None = None
    note: str | None = None
    start_at: str | None = None
    end_at: str | None = None


class EstimateIn(BaseModel):
    text: str = Field(max_length=1000)


class MealEstimateIn(BaseModel):
    text: str = Field(default="", max_length=500)
    image: str = Field(default="", max_length=2_000_000)
    service_id: str = Field(pattern=r"^[0-9a-f]{64}$")

    @model_validator(mode="after")
    def one_meal(self):
        if bool(self.text.strip()) == bool(self.image):
            raise ValueError("请只提供一张照片或一段餐食描述。")
        if self.image and not self.image.startswith("data:image/jpeg;base64,"):
            raise ValueError("请选择处理后的 JPEG 照片。")
        return self


class EstimateOut(BaseModel):
    value: float | None
    matched: list[str]
    estimate_basis: dict | None = None
    mock: bool = True


class InterpretIn(BaseModel):
    category: Category | Literal["overview"]
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    days: int = Field(default=7, ge=1, le=92)
    priority: Category | None = None


class SendInterpretIn(InterpretIn):
    snapshot: str = Field(pattern=r"^[0-9a-f]{64}$")
    service_id: str = Field(pattern=r"^[0-9a-f]{64}$")


QueryMetric = Literal["sleep", "bed", "wake", "short", "steps", "exercise", "diet", "meals", "weight"]
QueryMode = Literal["summarize", "compare_periods", "compare_weekdays", "compare_short_sleep", "compare_levels"]
Day = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Fingerprint = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class QueryPlan(BaseModel, extra="forbid", strict=True):
    mode: QueryMode
    start: Day
    end: Day
    metrics: list[QueryMetric] = Field(min_length=1, max_length=9)
    weekdays_only: bool = False
    split: Day | None = None
    weekdays: list[Annotated[int, Field(ge=1, le=7)]] | None = Field(default=None, min_length=1, max_length=6)
    by: Literal["sleep", "steps", "exercise", "diet", "weight"] | None = None

    @model_validator(mode="after")
    def validate_groups(self):
        if (len(set(self.metrics)) != len(self.metrics)
                or (self.mode == "compare_periods") != (self.split is not None)
                or (self.mode == "compare_weekdays") != (self.weekdays is not None)
                or (self.mode == "compare_levels") != (self.by is not None)
                or (self.weekdays and len(set(self.weekdays)) != len(self.weekdays))):
            raise ValueError("请检查分组方式和指标。")
        return self


class QuestionIn(BaseModel, extra="forbid", strict=True):
    date: Day
    days: int = Field(ge=1, le=92)
    topic: Category | None = None
    question: str = Field(min_length=1, max_length=300)
    previous: QueryPlan | None = None
    short_sleep_context: bool = False
    conversation: Literal["clarification", "advice", "discussion"] | None = None
    previous_focus: Literal["sleep_timing", "duration", "activity", "diet"] | None = None
    previous_id: Fingerprint | None = None
    service_id: Fingerprint

    @field_validator("question")
    @classmethod
    def clean_question(cls, text: str) -> str:
        if not text.strip():
            raise ValueError("请先写下想了解的问题。")
        return text.strip()


class PlanIn(QuestionIn):
    snapshot: Fingerprint


class AnswerIn(PlanIn):
    plan: QueryPlan


class QuestionPreview(BaseModel):
    message: str
    snapshot: str


class QueryCell(BaseModel):
    value: str
    samples: dict[str, str]


class QueryRow(BaseModel):
    metric: QueryMetric
    label: str
    unit: str
    cells: list[QueryCell]
    change: str | None
    delta: float | None = Field(default=None, exclude=True)
    previous_delta: float | None = Field(default=None, exclude=True)
    eligible: bool


class DiaryReply(BaseModel):
    conversation: Literal["clarification", "advice", "discussion"] = "discussion"
    reply: str
    source: Literal["model", "local"]
    requested: bool
    model: str = ""
    elapsed_ms: int = 0
    total_tokens: int | None = None


class QueryResult(QuestionPreview):
    focus: str | None = None
    timing: str | None = None
    plan: QueryPlan
    context_id: Fingerprint
    comparisons: dict[QueryMetric, str]
    groups: list[str]
    rows: list[QueryRow]
    notes: list[str]
    model: str
    elapsed_ms: int
    total_tokens: int | None


class QueryAnswer(BaseModel):
    text: str
    partial: bool = False
    references: list[QueryMetric] = Field(min_length=1, max_length=9)
    model: str
    elapsed_ms: int
    total_tokens: int | None


class AdvicePoint(BaseModel):
    text: str
    suggestion: str
    evidence: list[str] = Field(default_factory=list)


class SleepDetail(BaseModel):
    day: Day
    bed: str
    wake: str
    minutes: int
    recent: bool


class Finding(BaseModel):
    short_nights: list[SleepDetail] = Field(default_factory=list)
    topic: Category
    title: str
    evidence: list[str]
    reading: str
    samples: dict[str, str]
    deltas: dict[str, float] = Field(default_factory=dict, exclude=True)


class InterpretOut(AdvicePoint):
    findings: list[Finding] = Field(default_factory=list)
    snapshot: str | None = None
    priority: Category | None = None
    others: dict[Category, AdvicePoint] = Field(default_factory=dict)
    observation: str | None = None
    alternative: str | None = None
    review: str | None = None
    model: str | None = None
    elapsed_ms: int | None = None
    total_tokens: int | None = None
    statistics: list[str] = Field(default_factory=list)
    basis: list[str]
    mock: bool = True
    fallback_reason: str | None = None


class ImportIn(BaseModel):
    text: str


class ImportPreview(BaseModel):
    total: int
    sample: list[dict]
    errors: list[dict]
    duplicates: int
    ignored: dict[str, int] = Field(default_factory=dict)


class ImportResult(BaseModel):
    inserted: int
    skipped: int
    errors: list[dict]
    ignored: dict[str, int] = Field(default_factory=dict)


class ResetIn(BaseModel):
    confirmation: str


class ModelCheckOut(BaseModel):
    status: Literal["not_configured", "connected", "failed"]
    message: str


class ModelConfigIn(BaseModel):
    base_url: str = Field(min_length=8, max_length=500)
    model: str = Field(min_length=1, max_length=200)
    api_key: str | None = Field(default=None, max_length=2000)
    clear_api_key: bool = False


class ModelConfigOut(BaseModel):
    service_id: str
    base_url: str = ""
    model: str = ""
    api_key_set: bool = False
    environment_overrides: list[str] = Field(default_factory=list)


class Goals(BaseModel):
    target_weight_kg: float | None = Field(default=None, gt=0)
    target_sleep_hours: float | None = Field(default=None, gt=0)
    target_exercise_minutes: float | None = Field(default=None, gt=0)


class GoalInput(Goals):
    target_weight_kg: Amount | None = Field(default=None, gt=0, le=2**53 - 1)
    target_sleep_hours: Amount | None = Field(default=None, gt=0, le=24)
    target_exercise_minutes: Amount | None = Field(default=None, gt=0, le=1440)

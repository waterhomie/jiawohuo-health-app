"""接口的输入与输出形状。改字段先改这里。"""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

Category = Literal["diet", "exercise", "sleep"]


class RecordIn(BaseModel):
    category: Category
    occurred_at: str
    value: float | None = None
    unit: str | None = None
    source: Literal["manual", "import"] = "manual"
    note: str = ""
    estimated: bool = False
    estimate_basis: dict | None = None
    kind: str | None = None
    start_at: str | None = None
    end_at: str | None = None

    @model_validator(mode="after")
    def validate_weight_record(self):
        if self.kind == "weight":
            if self.category != "diet" or self.unit != "kg" or self.value is None or self.value <= 0:
                raise ValueError("体重记录必须属于饮食类别，填写正数数值并使用 kg 单位")
        return self


class Record(RecordIn):
    id: str
    created_at: str


class RecordPatch(BaseModel):
    value: float | None = None
    estimated: bool = False
    estimate_basis: dict | None = None
    note: str | None = None
    start_at: str | None = None
    end_at: str | None = None


class EstimateIn(BaseModel):
    text: str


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


class AdvicePoint(BaseModel):
    text: str
    suggestion: str
    evidence: list[str] = Field(default_factory=list)


class InterpretOut(AdvicePoint):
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
    base_url: str = ""
    model: str = ""
    api_key_set: bool = False
    environment_overrides: list[str] = Field(default_factory=list)


class Goals(BaseModel):
    target_weight_kg: float | None = Field(default=None, gt=0)
    target_sleep_hours: float | None = Field(default=None, gt=0)
    target_exercise_minutes: float | None = Field(default=None, gt=0)

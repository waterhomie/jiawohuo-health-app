"""交我活后端：记录存取 + 解读（阶段 1 为假模型）。"""

import ipaddress
import json
import sqlite3
import uuid
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from datetime import date as Date, timedelta
from fastapi import FastAPI, HTTPException, Query, Request, Response

from app import advisor, apple_health, db, importer, llm, mock, stats
from app.schemas import (
    Category,
    EstimateIn,
    EstimateOut,
    Goals,
    ImportIn,
    ImportPreview,
    ImportResult,
    InterpretIn,
    InterpretOut,
    Record,
    RecordIn,
    RecordPatch,
    ResetIn,
    ModelCheckOut,
    ModelConfigIn,
    ModelConfigOut,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="交我活", lifespan=lifespan)


def _record_model(row) -> Record:
    data = dict(row)
    basis = data.get("estimate_basis")
    if isinstance(basis, str):
        data["estimate_basis"] = json.loads(basis) if basis else None
    return Record(**data)


def _require_local_config_request(request: Request) -> None:
    client_host = request.client.host if request.client else ""
    try:
        client_is_local = ipaddress.ip_address(client_host.split("%", 1)[0]).is_loopback
    except ValueError:
        client_is_local = client_host.casefold() == "localhost"
    if not client_is_local:
        raise HTTPException(status_code=403, detail="模型配置只能从本机修改")

    origin = request.headers.get("origin")
    if origin:
        parsed = urlsplit(origin)
        origin_host = (parsed.hostname or "").casefold()
        allowed_hosts = {"localhost", "127.0.0.1", "::1"}
        if parsed.scheme not in {"http", "https"} or origin_host not in allowed_hosts:
            raise HTTPException(status_code=403, detail="模型配置请求来源不受信任")


def _validate_model_base_url(value: str) -> str:
    parsed = urlsplit(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        raise HTTPException(status_code=422, detail="服务地址必须是有效的 http(s) URL，且不能包含用户名或密码")
    if parsed.query or parsed.fragment or parsed.path.rstrip("/").endswith("/chat/completions"):
        raise HTTPException(status_code=422, detail="请填写服务基础地址（通常以 /v1 结尾），不要填写 chat/completions 路径")
    if parsed.scheme == "http":
        try:
            local_host = parsed.hostname.casefold() == "localhost" or ipaddress.ip_address(parsed.hostname).is_loopback
        except ValueError:
            local_host = False
        if not local_host:
            raise HTTPException(status_code=422, detail="远程服务地址必须使用 HTTPS；本机兼容服务可使用 HTTP")
    return value.strip().rstrip("/")


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "mode": "mock"}


@app.get("/api/records", response_model=list[Record])
def list_records(
    category: Category,
    date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
) -> list[Record]:
    sql = "SELECT * FROM records WHERE category = ?"
    params: list[str] = [category]
    if date:
        sql += " AND substr(occurred_at, 1, 10) = ?"
        params.append(date)
    sql += " ORDER BY occurred_at"
    with db.connect() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [_record_model(row) for row in rows]


@app.get("/api/weight-records", response_model=list[Record])
def weight_records(
    days: int = Query(default=30, ge=1, le=365),
    end: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
) -> list[Record]:
    end_date = Date.fromisoformat(end) if end else Date.today()
    start = (end_date - timedelta(days=days - 1)).isoformat()
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT * FROM records WHERE category = 'diet' AND kind = 'weight'"
            " AND unit = 'kg' AND value > 0 AND substr(occurred_at, 1, 10) >= ?"
            " AND substr(occurred_at, 1, 10) <= ? ORDER BY occurred_at DESC LIMIT 365",
            (start, end_date.isoformat()),
        ).fetchall()
    return [_record_model(row) for row in rows]


@app.post("/api/records", response_model=Record, status_code=201)
def create_record(payload: RecordIn) -> Record:
    data = payload.model_dump()
    if data["category"] == "sleep" and data["start_at"] and data["end_at"] and data["value"] is None:
        data["value"] = stats.duration_hours(data["start_at"], data["end_at"])
    if data["category"] == "exercise" and not data["kind"]:
        data["kind"] = "other"
    record = Record(**data, id=uuid.uuid4().hex, created_at=payload.occurred_at)
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO records (id, category, occurred_at, value, unit, source, note, created_at,"
            " estimated, estimate_basis, kind, start_at, end_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                record.id,
                record.category,
                record.occurred_at,
                record.value,
                record.unit,
                record.source,
                record.note,
                record.created_at,
                int(record.estimated),
                json.dumps(record.estimate_basis, ensure_ascii=False) if record.estimate_basis else None,
                record.kind,
                record.start_at,
                record.end_at,
            ),
        )
    return record


@app.delete("/api/records/{record_id}", status_code=204)
def delete_record(record_id: str) -> None:
    with db.connect() as conn:
        cur = conn.execute("DELETE FROM records WHERE id = ?", (record_id,))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="记录不存在")


@app.patch("/api/records/{record_id}", response_model=Record)
def patch_record(record_id: str, payload: RecordPatch) -> Record:
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM records WHERE id = ?", (record_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="记录不存在")

        value = payload.value if "value" in payload.model_fields_set else row["value"]
        if row["kind"] == "weight" and (value is None or value <= 0):
            raise HTTPException(status_code=422, detail="体重记录必须大于 0 kg")
        note = payload.note if payload.note is not None else row["note"]
        start_at = payload.start_at or row["start_at"]
        end_at = payload.end_at or row["end_at"]
        estimate_basis = json.dumps(payload.estimate_basis, ensure_ascii=False) if payload.estimated and payload.estimate_basis else None
        if row["category"] == "sleep" and start_at and end_at:
            value = stats.duration_hours(start_at, end_at)

        conn.execute(
            "UPDATE records SET value = ?, estimated = ?, estimate_basis = ?, note = ?, start_at = ?, end_at = ?"
            " WHERE id = ?",
            (value, int(payload.estimated), estimate_basis, note, start_at, end_at, record_id),
        )
        row = conn.execute("SELECT * FROM records WHERE id = ?", (record_id,)).fetchone()
    return _record_model(row)


@app.post("/api/estimate", response_model=EstimateOut)
def estimate(payload: EstimateIn) -> EstimateOut:
    return EstimateOut(**mock.estimate(payload.text))


@app.get("/api/goals", response_model=Goals)
def get_goals() -> Goals:
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM goals WHERE id = 1").fetchone()
    if not row:
        return Goals()
    return Goals(
        target_weight_kg=row["target_weight_kg"],
        target_sleep_hours=row["target_sleep_hours"],
        target_exercise_minutes=row["target_exercise_minutes"],
    )


@app.put("/api/goals", response_model=Goals)
def put_goals(payload: Goals) -> Goals:
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO goals (id, target_weight_kg, target_sleep_hours, target_exercise_minutes, updated_at)"
            " VALUES (1, ?, ?, ?, ?)"
            " ON CONFLICT(id) DO UPDATE SET target_weight_kg = excluded.target_weight_kg,"
            " target_sleep_hours = excluded.target_sleep_hours,"
            " target_exercise_minutes = excluded.target_exercise_minutes,"
            " updated_at = excluded.updated_at",
            (
                payload.target_weight_kg,
                payload.target_sleep_hours,
                payload.target_exercise_minutes,
                Date.today().isoformat(),
            ),
        )
    return payload


@app.post("/api/interpret", response_model=InterpretOut)
def interpret(payload: InterpretIn) -> InterpretOut:
    day = Date.fromisoformat(payload.date)
    week_start = (day - timedelta(days=6)).isoformat()
    with db.connect() as conn:
        day_rows = conn.execute(
            "SELECT * FROM records WHERE category = ? AND substr(occurred_at, 1, 10) = ?"
            " ORDER BY occurred_at",
            (payload.category, payload.date),
        ).fetchall()
        week_rows = conn.execute(
            "SELECT * FROM records WHERE category = ? AND substr(occurred_at, 1, 10) >= ?"
            " AND substr(occurred_at, 1, 10) <= ? ORDER BY occurred_at",
            (payload.category, week_start, payload.date),
        ).fetchall()
    records = [_record_model(r) for r in day_rows]
    week_records = [_record_model(r) for r in week_rows]
    if payload.category == "diet":
        records = [r for r in records if r.kind != "weight"]
        week_records = [r for r in week_records if r.kind != "weight"]
    goals = get_goals()
    # 趋势必须用最近 7 天的记录，不能只用当天，否则"近 7 天"写出来是假的
    trend = stats.trend(week_records, 7, day, stats.UNIT[payload.category])
    return InterpretOut(**advisor.build(payload.category, records, trend, goals))


@app.get("/api/trends")
def trends(
    category: Category,
    days: int = Query(default=7, ge=1, le=90),
    end: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    unit: str | None = Query(default=None, min_length=1, max_length=20),
) -> dict:
    end_date = Date.fromisoformat(end) if end else Date.today()
    start = (end_date - timedelta(days=days - 1)).isoformat()
    sql = (
        "SELECT * FROM records WHERE category = ? AND substr(occurred_at, 1, 10) >= ?"
        " AND substr(occurred_at, 1, 10) <= ?"
    )
    params = [category, start, end_date.isoformat()]
    if unit is not None:
        sql += " AND unit = ?"
        params.append(unit)
    with db.connect() as conn:
        rows = conn.execute(sql, params).fetchall()
    records = [_record_model(r) for r in rows]
    if category == "diet":
        records = [r for r in records if r.kind != "weight"]
    result = {"category": category, **stats.trend(records, days, end_date, unit or stats.UNIT[category])}
    if category == "sleep":
        result["rhythm"] = stats.sleep_rhythm(records)
    return result


@app.get("/api/export")
def export(format: str = Query(default="csv", pattern=r"^(csv|json|md)$")) -> Response:
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM records ORDER BY occurred_at").fetchall()
    records = [_record_model(r) for r in rows]
    body, media, ext = {
        "csv": (stats.to_csv(records), "text/csv; charset=utf-8", "csv"),
        "json": (stats.to_json(records), "application/json; charset=utf-8", "json"),
        "md": (stats.to_markdown(records), "text/markdown; charset=utf-8", "md"),
    }[format]
    return Response(
        content=body,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="jiawohuo.{ext}"'},
    )


def _existing_keys(conn: sqlite3.Connection) -> set[tuple]:
    rows = conn.execute(
        "SELECT category, occurred_at, value, unit, kind, start_at, end_at, note FROM records"
    )
    return {_row_key(row) for row in rows}


@app.get("/api/import/template")
def import_template() -> Response:
    return Response(
        content="﻿" + importer.TEMPLATE,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="jiawohuo_import_template.csv"'},
    )


@app.post("/api/import/preview", response_model=ImportPreview)
def import_preview(payload: ImportIn) -> ImportPreview:
    return _preview_import(importer.parse(payload.text))


def _row_key(row: dict | sqlite3.Row) -> tuple:
    return (row["category"], row["occurred_at"], row["value"], row["unit"], row["kind"], row["start_at"], row["end_at"], row["note"])


def _preview_import(parsed: dict) -> ImportPreview:
    with db.connect() as conn:
        known = _existing_keys(conn)
    duplicates = 0
    for row in parsed["rows"]:
        key = _row_key(row)
        if key in known:
            duplicates += 1
        known.add(key)
    return ImportPreview(
        total=len(parsed["rows"]), sample=parsed["rows"][:5],
        errors=parsed["errors"], duplicates=duplicates,
        ignored=parsed.get("ignored", {}),
    )


def _commit_import(parsed: dict) -> ImportResult:
    inserted = skipped = 0
    with db.connect() as conn:
        # Reserve the write transaction before checking for duplicates.
        conn.execute("BEGIN IMMEDIATE")
        known = _existing_keys(conn)
        for row in parsed["rows"]:
            key = _row_key(row)
            if key in known:
                skipped += 1
                continue
            conn.execute(
                "INSERT INTO records (id, category, occurred_at, value, unit, source, note, created_at, estimated, estimate_basis, kind, start_at, end_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    uuid.uuid4().hex, row["category"], row["occurred_at"], row["value"],
                    row["unit"], row["source"], row["note"], row["occurred_at"],
                    int(row["estimated"]), json.dumps(row["estimate_basis"], ensure_ascii=False) if row.get("estimate_basis") else None,
                    row["kind"], row["start_at"], row["end_at"],
                ),
            )
            known.add(key)
            inserted += 1
    return ImportResult(
        inserted=inserted, skipped=skipped, errors=parsed["errors"],
        ignored=parsed.get("ignored", {}),
    )


def _upload_name(filename: str) -> str:
    return filename.replace("\\\\", "/").rsplit("/", 1)[-1]


async def _read_bounded_upload(request: Request) -> bytes:
    content_length = request.headers.get("content-length")
    if content_length and content_length.isdigit() and int(content_length) > apple_health.UPLOAD_LIMIT:
        raise HTTPException(status_code=413, detail="文件超过 50 MB 上传上限")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > apple_health.UPLOAD_LIMIT:
            raise HTTPException(status_code=413, detail="文件超过 50 MB 上传上限")
        body.extend(chunk)
    return bytes(body)


@app.post("/api/import/apple-health/preview", response_model=ImportPreview)
async def apple_health_preview(request: Request, filename: str = Query(min_length=1, max_length=255)) -> ImportPreview:
    try:
        parsed = apple_health.parse(await _read_bounded_upload(request), _upload_name(filename))
    except apple_health.AppleHealthError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _preview_import(parsed)


@app.post("/api/import/apple-health/commit", response_model=ImportResult)
async def apple_health_commit(request: Request, filename: str = Query(min_length=1, max_length=255)) -> ImportResult:
    try:
        parsed = apple_health.parse(await _read_bounded_upload(request), _upload_name(filename))
    except apple_health.AppleHealthError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _commit_import(parsed)


@app.post("/api/import/commit", response_model=ImportResult)
def import_commit(payload: ImportIn) -> ImportResult:
    return _commit_import(importer.parse(payload.text))


@app.get("/api/reset/preview")
def reset_preview() -> dict:
    with db.connect() as conn:
        records = conn.execute("SELECT COUNT(*) FROM records").fetchone()[0]
        goals = conn.execute("SELECT COUNT(*) FROM goals").fetchone()[0]
    return {"records": records, "goals": goals}


@app.post("/api/reset")
def reset_all(payload: ResetIn) -> dict:
    if payload.confirmation != "清空全部数据":
        raise HTTPException(status_code=400, detail="确认文字不匹配，未删除任何数据")
    with db.connect() as conn:
        records = conn.execute("SELECT COUNT(*) FROM records").fetchone()[0]
        goals = conn.execute("SELECT COUNT(*) FROM goals").fetchone()[0]
        conn.execute("DELETE FROM records")
        conn.execute("DELETE FROM goals")
    return {"deleted_records": records, "deleted_goals": goals}


@app.get("/api/model/config", response_model=ModelConfigOut)
def model_config() -> ModelConfigOut:
    return ModelConfigOut(**llm.public_config())


@app.put("/api/model/config", response_model=ModelConfigOut)
def save_model_config(payload: ModelConfigIn, request: Request) -> ModelConfigOut:
    _require_local_config_request(request)
    base_url = _validate_model_base_url(payload.base_url)
    if not payload.model.strip() or any(char in payload.model for char in "\r\n"):
        raise HTTPException(status_code=422, detail="请填写有效的模型名称")
    try:
        saved = llm.save_config(base_url, payload.model.strip(), payload.api_key, payload.clear_api_key)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return ModelConfigOut(**saved)


@app.post("/api/model/check", response_model=ModelCheckOut)
def model_check() -> ModelCheckOut:
    status, message = llm.check_connection()
    return ModelCheckOut(status=status, message=message)


@app.get("/api/overview")
def overview(
    days: int = Query(default=7, ge=1, le=90),
    end: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
) -> dict:
    """三类放一起看：回答"最近几天发生了什么"。"""
    end_date = Date.fromisoformat(end) if end else Date.today()
    start = (end_date - timedelta(days=days - 1)).isoformat()
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT * FROM records WHERE substr(occurred_at, 1, 10) >= ?"
            " AND substr(occurred_at, 1, 10) <= ?",
            (start, end_date.isoformat()),
        ).fetchall()
    records = [_record_model(r) for r in rows]
    categories = {
        cat: stats.trend(
            [r for r in records if r.category == cat and not (cat == "diet" and r.kind == "weight")], days, end_date, stats.UNIT[cat]
        )
        for cat in ("diet", "exercise", "sleep")
    }
    extra_steps = None
    if any(item["unit"] == "步" for item in categories["exercise"]["other_units"]):
        steps = [r for r in records if r.category == "exercise" and r.unit == "步"]
        extra_steps = stats.trend(steps, days, end_date, "步")
    return {
        "start": start,
        "end": end_date.isoformat(),
        "days": days,
        "categories": categories,
        "extra_steps": extra_steps,
    }

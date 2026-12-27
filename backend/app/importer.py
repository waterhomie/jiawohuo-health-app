"""CSV 导入：先解析并报告问题，用户确认后再写库。"""

import csv
import io
import json
import re

from pydantic import ValidationError

from app.schemas import RecordIn, validation_message

CATEGORY_MAP = {
    "饮食": "diet", "diet": "diet",
    "运动": "exercise", "exercise": "exercise",
    "睡眠": "sleep", "sleep": "sleep",
}
HEADER = ["日期时间", "类别", "数值", "单位", "说明"]
# 有限、明确的别名集合，不根据模糊相似度猜测表头含义。
HEADER_ALIASES = {
    "日期时间": {"日期时间", "时间", "datetime", "date time", "timestamp", "occurred_at"},
    "类别": {"类别", "分类", "category", "type_category"},
    "数值": {"数值", "数值/时长", "值", "value", "amount"},
    "单位": {"单位", "unit"},
    "说明": {"说明", "备注", "描述", "note", "notes", "description"},
    "来源": {"来源", "source"},
    "是否估算": {"是否估算", "估算", "estimated"},
    "类型": {"类型", "kind", "record_kind"},
    "开始时间": {"开始时间", "start_at", "start time"},
    "结束时间": {"结束时间", "end_at", "end time"},
    "估算依据": {"估算依据", "estimate_basis"},
}
TEMPLATE = """日期时间,类别,数值,单位,说明
2026-11-15 08:10,运动,3200,步,早上去食堂
2026-11-15 12:30,饮食,520,kcal,食堂午饭
2026-11-16 07:00,睡眠,7.5,小时,23:40 入睡
"""


def _header_key(text: str) -> str:
    return re.sub(r"\s+", " ", text.lstrip("﻿").strip()).casefold()


ALIAS_LOOKUP = {_header_key(alias): canonical for canonical, aliases in HEADER_ALIASES.items() for alias in aliases}


def parse(text: str) -> dict:
    """返回 {rows, errors}。errors 带行号，便于用户改完重传。"""
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    try:
        raw_headers = next(reader)
    except StopIteration:
        return {"rows": [], "errors": [{"line": 1, "reason": "CSV 文件为空"}]}

    normalized: list[str | None] = [ALIAS_LOOKUP.get(_header_key(h)) for h in raw_headers]
    seen: dict[str, int] = {}
    collisions = []
    for index, canonical in enumerate(normalized):
        if canonical is None:
            continue
        if canonical in seen:
            collisions.append(canonical)
        seen[canonical] = index
    if collisions:
        names = "、".join(dict.fromkeys(collisions))
        return {"rows": [], "errors": [{"line": 1, "reason": f"表头别名冲突：多列映射到 {names}，请每个字段只保留一列"}]}

    missing = [h for h in HEADER if h not in seen]
    if missing:
        return {"rows": [], "errors": [{"line": 1, "reason": f"缺列：{'、'.join(missing)}"}]}

    rows, errors = [], []
    for i, values in enumerate(reader, start=2):
        raw = {canonical: values[index] if index < len(values) else "" for index, canonical in enumerate(normalized) if canonical}
        category = CATEGORY_MAP.get((raw.get("类别") or "").strip().casefold())
        if not category:
            errors.append({"line": i, "reason": "类别只能是 饮食/运动/睡眠"})
            continue

        source = (raw.get("来源") or "").strip() or "import"
        if source not in ("manual", "import"):
            errors.append({"line": i, "reason": "来源只能是 manual 或 import"})
            continue

        estimated_text = (raw.get("是否估算") or "").strip().lower()
        if estimated_text not in ("", "是", "否", "true", "false", "1", "0"):
            errors.append({"line": i, "reason": "是否估算只能是 是 或 否"})
            continue
        estimated = estimated_text in ("是", "true", "1")

        basis_text = (raw.get("估算依据") or "").strip()
        try:
            estimate_basis = json.loads(basis_text) if basis_text else None
        except json.JSONDecodeError:
            errors.append({"line": i, "reason": "估算依据不是有效 JSON"})
            continue
        if estimate_basis is not None and not isinstance(estimate_basis, dict):
            errors.append({"line": i, "reason": "估算依据必须是 JSON 对象"})
            continue

        try:
            record = RecordIn.model_validate({
                "category": category, "occurred_at": raw["日期时间"].strip(),
                "value": raw["数值"].strip() or None, "unit": raw["单位"],
                "source": source, "estimated": estimated, "estimate_basis": estimate_basis,
                "kind": raw.get("类型", "").strip() or None,
                "start_at": raw.get("开始时间", "").strip() or None,
                "end_at": raw.get("结束时间", "").strip() or None,
                "note": raw["说明"].strip(),
            })
        except ValidationError as exc:
            errors.append({"line": i, "reason": validation_message(exc)})
            continue
        rows.append(record.model_dump())

    return {"rows": rows, "errors": errors}

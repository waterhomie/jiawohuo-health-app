"""趋势与导出：先由规则算事实，再交给界面或模型解释。"""

import csv
import io
import json
from datetime import date, datetime, timedelta

from app.schemas import DEFAULT_UNIT as UNIT, Record


def trend(records: list[Record], days: int, end: date, default_unit: str = "") -> dict:
    """按天汇总。不同单位的记录不能相加，先按单位分开，再取主单位作图。"""
    units: dict[str, int] = {}
    for r in records:
        unit = r.unit or default_unit
        units[unit] = units.get(unit, 0) + 1
    # 主单位先取该类别的默认单位（饮食 kcal、运动 分钟、睡眠 小时），
    # 同一类别下不同单位（如「步」）不参与主图，避免两处数字不一致。
    primary = default_unit if units.get(default_unit) else (max(units, key=units.get) if units else default_unit)

    start = end - timedelta(days=days - 1)
    buckets: dict[str, dict] = {}
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        buckets[d] = {"date": d, "total": 0.0, "count": 0}
    others: dict[str, float] = {}
    recorded_dates: set[str] = set()
    for r in records:
        unit = r.unit or default_unit
        day = r.occurred_at[:10]
        if day not in buckets:
            continue
        recorded_dates.add(day)
        if unit != primary:
            others[unit] = others.get(unit, 0) + (r.value or 0)
            continue
        if r.value is not None:
            buckets[day]["total"] += r.value
            buckets[day]["count"] += 1

    days_list = list(buckets.values())
    return {
        "unit": primary,
        "days": days_list,
        "missing": [d["date"] for d in days_list if d["count"] == 0],
        "total": sum(d["total"] for d in days_list),
        "recorded_days": sum(1 for d in days_list if d["count"] > 0),
        "all_recorded_days": len(recorded_dates),
        "other_units": [{"unit": u, "total": round(t, 1)} for u, t in others.items()],
    }


def to_csv(records: list[Record]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["日期时间", "类别", "数值", "单位", "来源", "是否估算", "估算依据", "类型", "开始时间", "结束时间", "说明"])
    for r in records:
        writer.writerow([
            r.occurred_at,
            r.category,
            "" if r.value is None else r.value,
            r.unit or "",
            r.source,
            "是" if r.estimated else "否",
            json.dumps(r.estimate_basis, ensure_ascii=False) if r.estimate_basis else "",
            r.kind or "",
            r.start_at or "",
            r.end_at or "",
            r.note,
        ])
    return buf.getvalue()


def to_json(records: list[Record]) -> str:
    return json.dumps([r.model_dump() for r in records], ensure_ascii=False, indent=2)


def to_markdown(records: list[Record]) -> str:
    headers = ["日期时间", "类别", "数值", "单位", "来源", "估算", "估算依据", "类型", "开始时间", "结束时间", "说明"]
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join(["---"] * len(headers)) + "|"]
    for r in records:
        cells = [
            r.occurred_at,
            r.category,
            "" if r.value is None else str(r.value),
            r.unit or "",
            r.source,
            "是" if r.estimated else "否",
            json.dumps(r.estimate_basis, ensure_ascii=False) if r.estimate_basis else "",
            r.kind or "",
            r.start_at or "",
            r.end_at or "",
            r.note,
        ]
        safe = [str(cell).replace("|", chr(92) + "|").replace("\r\n", " ").replace("\n", " ").replace("\r", " ") for cell in cells]
        lines.append("| " + " | ".join(safe) + " |")
    return "\n".join(lines) + "\n"

def duration_hours(start_iso: str, end_iso: str) -> float:
    """睡眠时长：跨午夜也能算对。"""
    start = datetime.fromisoformat(start_iso)
    end = datetime.fromisoformat(end_iso)
    if end <= start:
        raise ValueError("结束时间必须晚于开始时间。")
    return round((end - start).total_seconds() / 3600, 2)


def _minutes_of_day(iso: str) -> float:
    dt = datetime.fromisoformat(iso)
    return dt.hour * 60 + dt.minute + dt.second / 60


def sleep_rhythm(records: list[Record]) -> dict:
    """以中午为界，合并午夜前后的入睡时刻。"""
    bedtimes, wakes = [], []
    primary: dict[str, Record] = {}
    for r in records:
        if r.start_at and r.end_at:
            day = r.end_at[:10]
            if day not in primary or (r.value or 0) > (primary[day].value or 0):
                primary[day] = r
    for r in records:
        if not (r.start_at and r.end_at):
            continue
        # 作息不混入同日另一次短睡；同一时段的重叠手记仍按原样取平均。
        main = primary[r.end_at[:10]]
        if r.end_at <= main.start_at or r.start_at >= main.end_at:
            continue
        try:
            bed = _minutes_of_day(r.start_at)
            wake = _minutes_of_day(r.end_at)
        except ValueError:
            continue
        bedtimes.append(bed + 1440 if bed < 720 else bed)
        wakes.append(wake)

    def fmt(minutes: float) -> str:
        m = int(minutes + 0.5) % 1440
        return f"{m // 60:02d}:{m % 60:02d}"

    return {
        "samples": len(bedtimes),
        "avg_bedtime": fmt(sum(bedtimes) / len(bedtimes)) if bedtimes else None,
        "avg_wake": fmt(sum(wakes) / len(wakes)) if wakes else None,
        "bedtime_spread_minutes": round(max(bedtimes) - min(bedtimes)) if len(bedtimes) > 1 else 0,
    }

from collections import defaultdict
from datetime import date, timedelta
from statistics import mean, median

from app.insights import clock, duration, night_window
from app.schemas import QueryCell, QueryPlan, QueryRow, Record


METRICS = {
    "sleep": ("睡眠时长", "时:分"), "bed": ("入睡", "时刻"), "wake": ("醒来", "时刻"),
    "short": ("不足 6 小时", "晚数/总晚"), "steps": ("步数", "步"), "exercise": ("计时运动", "分钟"),
    "diet": ("已记热量", "kcal"), "meals": ("饮食记录", "条"), "weight": ("体重", "kg"),
}


def _daily(records: list[Record]) -> dict[str, dict[str, float]]:
    series = {key: {} for key in METRICS}
    nights = defaultdict(list)
    for r in records:
        day = r.occurred_at[:10]
        if r.kind == "weight":
            if r.unit == "kg" and r.value is not None:
                series["weight"][day] = r.value
            continue
        if r.category == "diet":
            series["meals"][day] = series["meals"].get(day, 0) + 1
        if r.category == "sleep":
            nights[day].append(r)
        if r.value is None:
            continue
        key = r.category
        if key == "exercise":
            if r.unit not in ("步", "分钟", None):
                continue
            key = "steps" if r.unit == "步" else "exercise"
        value = r.value * 60 if key == "sleep" else r.value
        series[key][day] = series[key].get(day, 0) + value
    for day, items in nights.items():
        if len(items) == 1 and (window := night_window(items[0])):
            series["bed"][day], series["wake"][day] = window
            series["short"][day] = int(items[0].value < 6)
    return series


def _show(metric: str, value: float) -> str:
    if metric in ("bed", "wake"):
        return clock(value)
    if metric == "sleep":
        hours, minutes = divmod(round(value), 60)
        return f"{hours}:{minutes:02}"
    if metric in ("weight", "meals"):
        return f"{value:.2f}".rstrip("0").rstrip(".")
    return f"{value:,.0f}"


def _period(start: str, end: str) -> str:
    return start if start == end else f"{start} 至 {end}"


def grouping(plan: QueryPlan) -> list[str]:
    if plan.split:
        before = (date.fromisoformat(plan.split) - timedelta(days=1)).isoformat()
        return [_period(plan.start, before), _period(plan.split, plan.end)]
    if plan.weekdays:
        which = "、".join("周" + "一二三四五六日"[n - 1] for n in plan.weekdays)
        return ["其余日期", which]
    if plan.mode == "compare_short_sleep":
        return ["睡满 6 小时", "不足 6 小时"]
    if plan.by:
        label = METRICS[plan.by][0]
        return [label + "不高于中位数", label + "高于中位数"]
    return [_period(plan.start, plan.end)]


def _buckets(plan: QueryPlan, series: dict) -> tuple[list[str], list[list[str]]]:
    labels = grouping(plan)
    groups = [[] for _ in labels]
    start, end = date.fromisoformat(plan.start), date.fromisoformat(plan.end)
    days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
    if plan.weekdays_only:
        days = [day for day in days if day.isoweekday() <= 5]
    if plan.by:
        values = series[plan.by]
        available = [values[d.isoformat()] for d in days if d.isoformat() in values]
        if not available:
            return labels, groups
        cut = median(available)
        unit = "分钟" if plan.by == "sleep" else METRICS[plan.by][1]
        threshold = f"{cut:.3f}".rstrip("0").rstrip(".")
        labels = [f"{METRICS[plan.by][0]} {op} {threshold} {unit}" for op in ("≤", ">")]
    for day in days:
        key = day.isoformat()
        second = False
        if plan.split:
            second = key >= plan.split
        elif plan.weekdays:
            second = day.isoweekday() in plan.weekdays
        elif plan.mode == "compare_short_sleep":
            if key not in series["short"]:
                continue
            second = bool(series["short"][key])
        elif plan.by:
            if key not in values:
                continue
            second = values[key] > cut
        groups[int(second)].append(key)
    return labels, groups


def _cell(metric: str, days: list[str], series: dict) -> tuple[QueryCell, float | None]:
    values = {d: series[metric][d] for d in days if d in series[metric]}
    if not values:
        return QueryCell(value="—", samples={}), None
    if metric == "short":
        samples = {d: duration(series["sleep"][d] / 60) + (" · 不足 6 小时" if v else "") for d, v in values.items()}
        count = sum(values.values())
        return QueryCell(value=f"{count}/{len(values)}", samples=samples), round(100 * count / len(values), 1)
    unit = "" if metric in ("bed", "wake") else " " + METRICS[metric][1]
    samples = {d: duration(v / 60) if metric == "sleep" else _show(metric, v) + unit for d, v in values.items()}
    value = mean(values.values())
    # Round both endpoints before subtraction so visible clocks and deltas agree across midnight.
    if metric in ("bed", "wake"):
        rounded = int(value % 1440 + .5) - (1440 if value < 0 else 0)
    else:
        rounded = round(value, 2) if metric in ("weight", "meals") else round(value)
    return QueryCell(value=_show(metric, value), samples=samples), rounded


def _change(metric: str, diff: float) -> str:
    if not diff:
        return "持平"
    if metric in ("bed", "wake"):
        return f"{'晚' if diff > 0 else '早'} {abs(diff)} 分"
    if metric == "sleep":
        return f"{diff:+} 分"
    if metric == "short":
        return f"{diff:+.1f} 个百分点"
    return ("+" if diff > 0 else "−") + _show(metric, abs(diff))


def calculate(plan: QueryPlan, records: list[Record]) -> tuple[list[str], list[QueryRow], list[str]]:
    series = _daily(records)
    labels, groups = _buckets(plan, series)
    rows = []
    for metric in plan.metrics:
        cells, averages = zip(*(_cell(metric, group, series) for group in groups))
        eligible = all(len(cell.samples) >= 5 for cell in cells)
        delta = round(averages[1] - averages[0], 2) if eligible and len(groups) == 2 else None
        change = _change(metric, delta) if delta is not None else None
        label, unit = METRICS[metric]
        rows.append(QueryRow(metric=metric, label=label, unit=unit, cells=list(cells), change=change, delta=delta, eligible=eligible))
    notes = ["按有数值的日期取日均，缺失不补零。差异不能说明因果。"]
    used = set(plan.metrics) | {plan.by}
    if "sleep" in used:
        notes.append("睡眠按醒来日累计已记时长，含午睡。")
    if used & {"bed", "wake", "short"} or plan.mode == "compare_short_sleep":
        notes.append("入睡、醒来和短睡只算可核对的单段夜间睡眠，按醒来日分组。6 小时仅为筛选条件。")
    if "short" in used and len(groups) == 2:
        notes.append("短睡为不足 6 小时的晚数 / 可核对晚数，差值单位为百分点。")
    if "meals" in used:
        notes.append("饮食条数包含未填热量的记录，不等于餐次。")
    if "diet" in used:
        notes.append("仅合计已填热量，可能含估算，不代表完整摄入。")
    if "weight" in used:
        notes.append("体重取每日最后一次测量，再按日期平均。")
    if plan.by:
        notes.append("按分组指标的中位数划分，只对照同日记录，不比较次日。")
    if not all(row.eligible for row in rows):
        notes.append("任一组少于 5 天的指标仅在本机列出，不计算差值，也不发给模型。")
    return labels, rows, notes


def compare_rows(before: QueryRow, current: QueryRow) -> str:
    metric = current.metric
    subject = {"sleep": "睡眠时长", "bed": "入睡时间", "wake": "醒来时间", "short": "短睡占比",
               "meals": "每日饮食记录数", "exercise": "计时运动时长"}.get(metric, current.label)
    a, b = before.delta, current.delta
    if a is None:
        unit = "" if metric in ("bed", "wake", "short") else current.unit
        if metric == "sleep":
            subject, unit = "平均睡眠时长", ""
        x, y = before.cells[0].value, current.cells[0].value
        if metric == "sleep":
            x, y = [f"{int(t.split(':')[0])}小时{int(t.split(':')[1])}分" for t in (x, y)]
        return f"{subject}仍为{y}{unit}" if x == y else f"{subject}从{x}{unit}变为{y}{unit}"

    unit = {"sleep": "分钟", "bed": "分钟", "wake": "分钟", "short": "个百分点"}.get(metric, current.unit)
    def magnitude(value):
        return f"{abs(value):,.2f}".rstrip("0").rstrip(".") + unit

    if a * b < 0:
        def direction(value):
            if metric in ("bed", "wake"):
                return "晚" if value > 0 else "早"
            return "多" if value > 0 else "少"
        return f"{subject}由{direction(a)}{magnitude(a)}变为{direction(b)}{magnitude(b)}"
    if a == b:
        return f"{subject}的差距仍是{magnitude(b)}" if b else f"{subject}两轮均持平"
    if not a:
        return f"{subject}从持平变为相差{magnitude(b)}"
    if not b:
        return f"{subject}从相差{magnitude(a)}变为持平"
    verb = "扩大" if abs(b) > abs(a) else "缩小"
    return f"{subject}的差距从{magnitude(a)}{verb}到{magnitude(b)}"

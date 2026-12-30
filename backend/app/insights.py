from datetime import date, datetime
from statistics import mean, median

from app.schemas import Finding, Record, SleepDetail


def clock(minutes: float) -> str:
    hours, minute = divmod(int(minutes % 1440 + 0.5) % 1440, 60)
    return f"{hours:02}:{minute:02}"


def duration(hours: float) -> str:
    h, m = divmod(round(hours * 60), 60)
    return f"{h} 小时 {m} 分" if m else f"{h} 小时"


def night_window(row: Record) -> tuple[int, int] | None:
    if not (row.start_at and row.end_at and row.value):
        return None
    bed, wake = datetime.fromisoformat(row.start_at), datetime.fromisoformat(row.end_at)
    if row.occurred_at[:10] != row.end_at[:10] or wake.hour >= 12:
        return None
    # Relative to midnight of the wake date, 23:50 is -10, not 1430.
    start = (bed.date() - wake.date()).days * 1440 + bed.hour * 60 + bed.minute
    stop = wake.hour * 60 + wake.minute
    if not -360 <= start < 360 or stop <= start or row.value * 60 > stop - start + 1:
        return None
    return start, stop


def short_sleep(end: date, hours: dict[str, float], clocks: dict[str, tuple[int, int]],
                steps: dict[str, float]) -> Finding | None:
    short = sorted(d for d in clocks if hours[d] < 6)
    other = sorted(d for d in clocks if hours[d] >= 6)
    if len(clocks) < 5 or len(short) < 2:
        return None
    total = len(short)
    deltas = {}
    average = duration(mean(hours[d] for d in clocks))
    title = f"平均睡了 {average}，有 {total} 晚不足 6 小时"
    facts = [f"按醒来日统计，有 {len(clocks)} 晚可核对入睡和醒来时间。"]
    recent = {d for d in clocks if (end - date.fromisoformat(d)).days < 14}
    count = len(recent.intersection(short))
    previous = len(clocks) - len(recent)
    reading = "这里用 6 小时找出睡得较短的夜晚，不代表你的睡眠目标。"
    if min(len(recent), previous) >= 7:
        facts.append(f"最后两周有记录的 {len(recent)} 晚中有 {count} 晚不足 6 小时，此前 {previous} 晚中有 {total - count} 晚。")
        if count >= 2 and count * previous > (total - count) * len(recent):
            when = "都在最后两周" if total == count else f"其中 {count} 晚在最后两周"
            title = f"{total} 晚没睡满 6 小时，{when}"
            facts[0] = f"按醒来日统计，{len(clocks)} 晚平均睡了 {average}。"
            reading = "只看整段时间的平均值，很容易忽略最近睡得短的夜晚更集中了。"
    if min(total, len(other)) >= 5:
        bed, wake = (median(pair[i] for pair in clocks.values()) for i in (0, 1))
        deltas["入睡"] = median(clocks[d][0] for d in short) - bed
        deltas["醒来"] = median(clocks[d][1] for d in short) - wake
        early = sum(clocks[d][1] < wake for d in short)
        not_late = sum(clocks[d][0] <= bed for d in short)
        facts.append(f"睡得短的 {total} 晚里，{early} 晚早于 {clock(wake)} 醒来，"
                     f"{not_late} 晚不晚于 {clock(bed)} 入睡。两个时刻分别是本期醒来和入睡时间的中位数。")
        if early > total / 2 and not_late > total / 2:
            reading = "睡得短的几晚，多数并没有比平时晚睡。想回顾作息变化，可以先看那几天的清晨。"
        elif not_late < total / 2:
            reading = "多数短睡夜的入睡时间也偏晚。先回看这些夜晚的安排，不能从时刻推断原因。"
    # Sleep is already stored under its wake date. Never shift it a second time.
    a = [steps[d] for d in short if d in steps]
    b = [steps[d] for d in other if d in steps]
    if min(len(a), len(b)) >= 5:
        deltas["步数"] = round(mean(a)) - round(mean(b))
        facts.append(f"醒来当天的步数：不足 6 小时组 {len(a)} 天日均 {mean(a):,.0f} 步，"
                     f"其余 {len(b)} 天日均 {mean(b):,.0f} 步。只比较两项都有记录的日子，不能推断因果。")
    elif steps:
        facts.append(f"能配到醒来当天步数的短睡日有 {len(a)} 天，其余有 {len(b)} 天。至少一组不足 5 天，暂不比较。")
    samples = {d: f"{clock(clocks[d][0])} – {clock(clocks[d][1])} · {duration(hours[d])}" +
               (f" · {steps[d]:,.0f} 步" if d in steps else "") for d in short}
    # Local drill-down only. The model receives the aggregate evidence, not these dates.
    nights = [SleepDetail(day=d, bed=clock(clocks[d][0]), wake=clock(clocks[d][1]),
                          minutes=round(hours[d] * 60), recent=d in recent) for d in short]
    return Finding(topic="sleep", title=title, evidence=facts, reading=reading, samples=samples,
                   deltas=deltas, short_nights=nights)


def weekend_activity(steps: dict[str, float], minutes: dict[str, float]) -> Finding | None:
    paired = sorted(steps.keys() & minutes.keys())
    weekdays = [d for d in paired if date.fromisoformat(d).weekday() < 5]
    weekend = [d for d in paired if date.fromisoformat(d).weekday() >= 5]
    if min(len(weekdays), len(weekend)) < 5:
        return None
    facts = []
    for label, days in [("周六日", weekend), ("周一至五", weekdays)]:
        facts.append(f"{label} {len(days)} 天：日均 {mean(steps[d] for d in days):,.0f} 步，"
                     f"日均计时运动 {mean(minutes[d] for d in days):.0f} 分钟。")
    gap, time = [mean(metric[d] for d in weekend) - mean(metric[d] for d in weekdays) for metric in (steps, minutes)]
    if abs(gap) < 1000 or abs(time) < 10 or gap * time >= 0:
        return None
    title = "周末步数更少，计时运动反而更长" if gap < 0 else "周末步数更多，计时运动反而更短"
    return Finding(topic="exercise", title=title, evidence=facts, deltas={"步数": gap, "计时运动": time},
                   reading="只看步数容易漏掉计时活动。这里只对比两项都记录的日子，不代表运动强度或消耗。",
                   samples={d: f"{steps[d]:,.0f} 步 · {minutes[d]:g} 分钟" for d in paired})


def recent_change(end: date, values: dict[str, float], unit: str) -> Finding | None:
    last, prior = [], []
    for d in sorted(values):
        age = (end - date.fromisoformat(d)).days
        if age < 14:
            (last if age < 7 else prior).append(d)
    if min(len(last), len(prior)) < 5:
        return None
    label, topic, threshold = {"小时": ("睡眠", "sleep", 0.5), "步": ("步数", "exercise", 1000),
                               "分钟": ("计时运动", "exercise", 10)}[unit]
    current, before = [mean(values[d] for d in days) for days in (last, prior)]
    if abs(current - before) < threshold:
        return None

    def display(value):
        return duration(value) if unit == "小时" else f"{value:,.0f} {unit}"

    direction = "多" if current > before else "少"
    return Finding(topic=topic, title=f"近 7 天的日均{label}比前 7 天{direction}了约 {display(abs(current - before))}",
                   evidence=[f"近 7 天有 {len(last)} 天可用，平均 {display(current)}；前 7 天有 {len(prior)} 天，平均 {display(before)}。"],
                   reading="只比较有数值的日子。两周的差别还不能说明长期趋势。",
                   deltas={label: current - before}, samples={d: display(values[d]) for d in prior + last})

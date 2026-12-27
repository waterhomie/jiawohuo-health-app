import json
import re
from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import mean, median

from app import llm, stats
from app.schemas import Goals, InterpretIn, Record

LABEL = {"diet": "饮食", "exercise": "运动", "sleep": "睡眠"}
FOCUS = {
    "diet": "只解读饮食。对比各段已记录能量、记录时点和常见食物提及情况。食物词只是部分匹配，不能当成份量、搭配或实际摄入。不要推断营养缺乏。建议针对具体餐次或记录模式。",
    "exercise": "只解读运动。分别比较步数、计时运动的记录频率与时长，区分记录覆盖变化和活动变化。不要相加、互换或推断强度、消耗。根据记录分布提出可行的小调整。",
    "sleep": "只解读睡眠。比较各段时长均值、短睡记录占比和作息时点，优先解释均值与波动是否一致。不足6小时仅是描述性分组，不判断睡眠质量或疾病。",
    "overview": "联合解读饮食、运动与睡眠。先看全期分段，再选一个有足够配对的对照，说明分组、样本量和差异。仅使用给定配对，区分当日与次日醒来，不暗示因果。差异小或无法配对就直说，不强找关系。",
}
SYSTEM = """你是健康日记助手。只用给定统计，用自然中文回答，不做诊断或治疗建议。
{focus}
只讨论本次指定的范围，不得补充、索要或声称缺少范围外的数据。未记录不等于零。记录日均不代表所有日期。部分记录含估算时不要当作精确值。
多段时比较整个区间的首尾与中间变化，结合覆盖率。只有一天或记录稀疏时只描述事实。不要罗列报表、编造原因或给出没有来源的目标。
只输出 JSON，不要 Markdown。每段只讲一件事，不重复。数字用原有单位，正文最多引用4个关键数值，避免无意义的小数。
{{"text":"最值得关注的发现，一句话，不超过45字","observation":"用具体比较支持发现，必要时说明局限，不超过90字","suggestion":"下周只尝试一个具体行动，并指出一个复盘指标，不超过65字"}}"""

FOODS = re.compile(
    "杂粮饭|米饭|燕麦|吐司|面包|面条|牛肉面|意面|玉米|红薯|杂粮粥|粥|包子|水饺|饺子|三明治|"
    "鸡蛋|鸡腿|鸡肉|牛肉|猪肉|鱼|虾仁|豆腐|豆浆|牛奶|酸奶|青菜|蔬菜|黄瓜|番茄|西兰花|"
    "紫菜|香菇|香蕉|苹果|橙子|沙拉|咖啡|奶茶|可乐|蛋糕|坚果"
)


def _clock(minutes: float) -> str:
    hours, minute = divmod(round(minutes) % 1440, 60)
    return f"{hours:02}:{minute:02}"


def _amount(value: float, unit: str) -> str:
    if unit == "小时":
        return f"{round(value, 2):g} 小时"
    return f"{round(value)} {unit}"


def _periods(start: date, days: int):
    count = 3 if days >= 60 else 2 if days >= 14 else 1
    for index in range(count):
        first = start + timedelta(days=days * index // count)
        last = start + timedelta(days=days * (index + 1) // count - 1)
        yield first.isoformat(), last.isoformat()


def _compare(driver: dict, outcome: dict, label: str, unit: str, next_day: bool) -> str:
    pairs = []
    for day, value in outcome.items():
        if next_day:
            day = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
        if day in driver:
            pairs.append((driver[day], value))
    if len(pairs) < 10:
        return f"{label}：仅 {len(pairs)} 对，暂不分组"
    cut = median(x for x, _ in pairs)
    low = [y for x, y in pairs if x <= cut]
    high = [y for x, y in pairs if x > cut]
    if min(len(low), len(high)) < 5:
        return f"{label}：共 {len(pairs)} 对，分组后有一组不足 5 对，不比较"
    boundary = _clock(int(cut)) if unit == "时刻" else f"{cut:g} {unit}"
    target = "小时" if next_day else "kcal"
    return (f"{label}：按 {boundary} 分组，≤ 组 {len(low)} 天均值 {_amount(mean(low), target)}，"
            f"> 组 {len(high)} 天均值 {_amount(mean(high), target)}（仅描述差异）")


def _facts(request: InterpretIn, records: list[Record], goals: Goals) -> tuple[list[str], list[str]]:
    end = date.fromisoformat(request.date)
    start = end - timedelta(days=request.days - 1)
    categories = LABEL if request.category == "overview" else [request.category]
    summary = [f"{LABEL.get(request.category, '综合')}解读：{start} 至 {end}"]
    daily = defaultdict(list)
    series = defaultdict(dict)
    last_meals, nights = {}, {}
    periods = list(_periods(start, request.days))
    for category in categories:
        grouped = defaultdict(list)
        for row in records:
            if row.category == category and row.kind != "weight":
                grouped[row.occurred_at[:10]].append(row)
        label = LABEL[category]
        summary.append(f"{len(grouped)}/{request.days} 天有{label}记录")
        if not grouped:
            continue
        units = [stats.UNIT[category]] + (["步"] if category == "exercise" else [])
        foods = Counter()
        first_times = []
        estimated = unknown = 0
        timed_sleep = []
        for day, items in grouped.items():
            parts = []
            for unit in units:
                values = [r.value for r in items if r.value is not None and (r.unit or stats.UNIT[category]) == unit]
                if values:
                    series[unit][day] = sum(values)
                    parts.append(f"{round(sum(values), 2):g} {unit}")
            if category == "diet":
                times = sorted(r.occurred_at[11:16] for r in items)
                parts.append(f"{len(items)} 条，记录时间 {times[0]}" + (f"–{times[-1]}" if len(times) > 1 else ""))
                if len(set(times)) >= 2 and all(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", t) for t in times):
                    first_times.append(int(times[0][:2]) * 60 + int(times[0][3:]))
                    last_meals[day] = int(times[-1][:2]) * 60 + int(times[-1][3:])
                if any(r.estimated for r in items):
                    parts.append("含估算")
                estimated += sum(r.estimated for r in items)
                unknown += sum(r.value is None for r in items)
                if request.category == "diet":
                    words = sorted({word for r in items for word in FOODS.findall(r.note)})
                    foods.update(words)
                    if words:
                        parts.append("提及" + "、".join(words))
            elif category == "sleep":
                if len(items) > 1:
                    parts.append(f"{len(items)} 段，按日合计")
                else:
                    r = items[0]
                    if r.start_at and r.end_at:
                        try:
                            bed, wake = stats._minutes_of_day(r.start_at), stats._minutes_of_day(r.end_at)
                        except ValueError:
                            pass
                        else:
                            parts.append(f"{_clock(bed)} 入睡，{_clock(wake)} 醒来")
                            timed_sleep.append(r)
                    if day in series["小时"]:
                        nights[day] = series["小时"][day]
            daily[day].append(label + " " + ("，".join(parts) or "未量化"))

        for unit in units:
            values = series[unit]
            if not values:
                continue
            total = sum(values.values())
            summary.append(f"{label}：{len(values)} 天有数值，合计 {_amount(total, unit)}，记录日均 {_amount(total / len(values), unit)}")
            for first, last in periods:
                segment = [v for d, v in values.items() if first <= d <= last]
                if not segment:
                    continue
                length = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
                detail = f"{first[5:]} 至 {last[5:]} · {len(segment)}/{length} 天记录日均 {_amount(mean(segment), unit)}"
                if unit == "小时":
                    detail += f"，不足 6 小时 {sum(v < 6 for v in segment)} 天"
                if unit == "分钟":
                    detail += f"，有计时活动 {sum(v > 0 for v in segment)} 天"
                if len(periods) > 1 or unit in ("小时", "分钟"):
                    summary.append(detail)
            if len(values) > 1 and min(values.values()) != max(values.values()):
                low, high = min(values, key=values.get), max(values, key=values.get)
                summary.append(f"最低 {low[5:]} {_amount(values[low], unit)}，最高 {high[5:]} {_amount(values[high], unit)}")
        if category == "diet":
            summary.append(f"共 {sum(map(len, grouped.values()))} 条饮食记录，{estimated} 条估算，{unknown} 条没有热量数值；不等于完整摄入")
            if last_meals:
                last_times = list(last_meals.values())
                summary.append(f"有多个记录时点的 {len(last_meals)} 天，首次记录中位时间 {_clock(median(first_times))}，"
                               f"末次记录中位时间 {_clock(median(last_times))}，记录时间不一定等于进餐时间")
            if foods:
                summary.append("常见食物词提及天数（部分匹配）：" + "、".join(f"{w} {n} 天" for w, n in foods.most_common(8)))
        elif category == "sleep":
            if timed_sleep:
                rhythm = stats.sleep_rhythm(timed_sleep)
                summary.append(f"单段且有起止时间 {len(timed_sleep)} 天，平均 {rhythm['avg_bedtime']} 入睡、{rhythm['avg_wake']} 醒来，入睡时间跨度 {rhythm['bedtime_spread_minutes']} 分钟")
            if goals.target_sleep_hours and nights:
                met = sum(v >= goals.target_sleep_hours for v in nights.values())
                summary.append(f"单段睡眠达到目标 {goals.target_sleep_hours:g} 小时：{met}/{len(nights)} 天")
        elif goals.target_exercise_minutes and series["分钟"]:
            met = sum(v >= goals.target_exercise_minutes for v in series["分钟"].values())
            summary.append(f"计时运动达到目标 {goals.target_exercise_minutes:g} 分钟：{met}/{len(series['分钟'])} 天")

    if request.category == "overview":
        if series["步"] and series["kcal"]:
            summary.append(_compare(series["步"], series["kcal"], "步数与同日已记录能量", "步", False))
        if nights:
            for unit in ("步", "分钟"):
                if series[unit]:
                    summary.append(_compare(series[unit], nights, f"{'步数' if unit == '步' else '计时运动'}与次日醒来的单段睡眠", unit, True))
            if last_meals:
                summary.append(_compare(last_meals, nights, "末次饮食记录时间与次日醒来的单段睡眠", "时刻", True))
    basis = [f"{day} · {'；'.join(daily[day])}" for day in sorted(daily)]
    return summary, basis


def build(request: InterpretIn, records: list[Record], goals: Goals, *, local_only: bool = False) -> dict:
    if not records:
        return {"text": "所选范围没有相关记录。", "suggestion": "请调整解读日期或补充记录。",
                "basis": [], "mock": True, "fallback_reason": "没有向模型发送请求。"}
    summary, basis = _facts(request, records, goals)
    result = {"basis": basis, "statistics": summary}
    if local_only:
        reason = "仅在本机统计，未向模型发送请求。"
    elif not llm.configured():
        reason = "尚未配置模型服务，请在设置中填写模型 ID 和 API 密钥。"
    else:
        try:
            raw, metadata = llm.chat(SYSTEM.format(focus=FOCUS[request.category]), "\n".join(summary))
            result.update(metadata)
            data = json.loads(raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip())
            if not isinstance(data, dict) or not all(isinstance(data.get(k), str) and data[k].strip() for k in ("text", "suggestion")):
                raise llm.ModelServiceError("模型返回的内容不符合解读格式，请重新生成。")
            observation = data.get("observation")
            observation = observation.strip() if isinstance(observation, str) else None
            if request.category != "overview":
                answer = "\n".join([data["text"], observation or "", data["suggestion"]])
                if any(label in answer for key, label in LABEL.items() if key != request.category):
                    raise llm.ModelServiceError("模型回答超出本页解读范围，已改为显示本地统计。")
            return {**result, "text": data["text"].strip(), "suggestion": data["suggestion"].strip(),
                    "observation": observation, "mock": False}
        except json.JSONDecodeError:
            reason = "模型返回的内容不符合解读格式，请重新生成。"
        except llm.ModelServiceError as exc:
            reason = str(exc)
    totals = [line for line in summary if "合计" in line]
    return {**result, "text": f"所选 {request.days} 天中，有 {len(basis)} 天有相关记录。",
            "observation": "；".join(totals) or None, "suggestion": "展开统计依据查看这段时间的记录分布。",
            "mock": True, "fallback_reason": reason}

import json
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from statistics import mean, median

from app import llm, stats
from app.guidance import Plan, diet_plan, exercise_plan, meal_terms, sleep_plan
from app.schemas import AdvicePoint, Goals, InterpretIn, Record

LABEL = {"diet": "饮食", "exercise": "运动", "sleep": "睡眠"}
FOCUS = {
    "diet": "饮食（diet）：帮人决定下一餐怎么吃。若‘饮食依据’提到食物，action 至少原样点出其中一种，并具体说搭配什么、换成什么或和哪道菜轮换。优先用已出现的搭配。说出具体要加、换的食物或做法，不能重复原食物或只说注意搭配。若没识别到食物，给条件式的通用示例。只有明确标签才称早午晚餐；同条提及不代表完整餐盘。不要从没写到某食物推断没吃，也不根据估算热量建议少吃。原则（WHO Healthy diet）：食物多样，蔬果、全谷物和豆类可轮换，减少含糖饮料。",
    "exercise": "运动（exercise）：参考已经做过的活动和自己的目标，说明何时、在哪里、怎么动。只有步数就只谈走动，不凑分钟目标。不要从步数推断强度、热量或要求加量。原则（WHO Physical activity）：日常走动也算身体活动，减少久坐，按能力安排。",
    "sleep": "睡眠（sleep）：区分时长、入睡和醒来时间，不把时刻差当作原因或睡眠质量。针对具体情况设计睡前准备或环境调整；早醒不等于闹钟叫醒，不能要求硬睡。原则（NHLBI Healthy Sleep Habits）：给休息留出时间，睡前安静放松、减少亮屏，保持安静昏暗的环境。",
}


@dataclass
class Evidence:
    statistics: list[str]
    basis: list[str]
    plans: dict[str, Plan]
    cross: list[str]
    local_priority: str | None


def _clock(minutes: float) -> str:
    hours, minute = divmod(int(minutes + 0.5) % 1440, 60)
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


def _duration(hours: float) -> str:
    h, m = divmod(round(hours * 60), 60)
    return f"{h} 小时 {m} 分" if m else f"{h} 小时"


def _difference(delta: float, unit: str, more: str, less: str) -> str:
    if not delta:
        return "相同"
    if abs(delta) < 1:
        return f"相差不到 1 {unit}"
    return f"{more if delta > 0 else less}约 {round(abs(delta))} {unit}"


def _sleep_comparisons(nights: dict, timed: list[Record], goal: float | None) -> tuple[list[str], bool]:
    if len(nights) < 2:
        return [], False
    avg = _duration(mean(nights.values()))
    if goal:
        gaps = [(goal - v) * 60 for v in nights.values() if v < goal]
        text = f"有 {len(nights)} 天只记录了一段睡眠，平均 {avg}，其中 {len(nights) - len(gaps)} 天睡满了 {_duration(goal)}"
        if len(gaps) >= 3:
            text += f"，未达标时通常还差 {round(median(gaps))} 分钟（中位数）"
        result = [text + "。"]
    else:
        result = [f"{len(nights)} 天有单段睡眠，平均 {avg}，其中 {sum(v < 6 for v in nights.values())} 天不足 6 小时。"]
    windows = []
    for row in timed:
        day = row.occurred_at[:10]
        if day not in nights or row.end_at[:10] != day:
            continue
        # Anchor both clocks to the wake date so 23:55 and 00:05 are ten minutes apart.
        bed, wake = datetime.fromisoformat(row.start_at), datetime.fromisoformat(row.end_at)
        start = (bed.date() - wake.date()).days * 1440 + bed.hour * 60 + bed.minute
        stop = wake.hour * 60 + wake.minute
        if 0 < stop - start < 1440 and abs(stop - start - nights[day] * 60) <= 1:
            windows.append((nights[day], start, stop))
    if len(windows) < 10:
        return result, False
    cut = goal or median(v for v, _, _ in windows)
    shorter, longer = [], []
    for v, start, stop in windows:
        below = v < cut if goal else v <= cut
        (shorter if below else longer).append((start, stop))
    if min(len(shorter), len(longer)) < 5:
        return result, False
    labels = (f"没睡满 {_duration(goal)}的", "达标的") if goal else ("时长较短的", "较长的")
    bed_diff, wake_diff = (mean(a) - mean(b) for a, b in zip(zip(*shorter), zip(*longer)))
    result.append(f"{labels[0]} {len(shorter)} 天与{labels[1]} {len(longer)} 天相比，平均入睡{_difference(bed_diff, '分钟', '晚', '早')}，"
                  f"醒来{_difference(wake_diff, '分钟', '晚', '早')}。")
    return result, -wake_diff > abs(bed_diff)


def _compare(driver: dict, outcome: dict, label: str, unit: str, target: str) -> tuple[str, str | None]:
    pairs = []
    for day, value in outcome.items():
        if target == "小时":
            if day == date.min.isoformat():
                continue
            day = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
        if day in driver:
            pairs.append((driver[day], value))
    if len(pairs) < 10:
        return f"{label}：仅 {len(pairs)} 对，暂不分组", None
    cut = median(x for x, _ in pairs)
    low = [(x, y) for x, y in pairs if x <= cut]
    high = [(x, y) for x, y in pairs if x > cut]
    if min(len(low), len(high)) < 5:
        return f"{label}：共 {len(pairs)} 对，分组后有一组不足 5 对，不比较", None
    boundary = _clock(int(cut)) if unit == "时刻" else f"{cut:g} {unit}"
    x0, y0 = map(mean, zip(*low))
    x1, y1 = map(mean, zip(*high))
    detail = (f"{label}：按 {boundary} 分组，≤ 组 {len(low)} 天均值 {_amount(y0, target)}，"
              f"> 组 {len(high)} 天均值 {_amount(y1, target)}（按中位数划分，不代表因果）")
    subject = {"时刻": "末次饮食记录较晚", "步": "步数较多", "分钟": "计时运动较长"}[unit]
    gap = _difference(x1 - x0, "分钟" if unit == "时刻" else unit, "晚" if unit == "时刻" else "多", "少")
    if target == "小时":
        delta = "按次日醒来的记录，平均" + _difference((y1 - y0) * 60, "分钟", "多睡", "少睡")
    else:
        delta = ("同日已记热量平均" if target == "kcal" else "同日步数平均") + _difference(y1 - y0, target, "多", "少")
    note = ""
    if unit == "时刻":
        note = "记账晚不等于吃得晚，不必据此改变饭点。"
    elif target == "kcal":
        note = "记录热量不代表完整摄入，不能据此增减饭量。"
    elif target == "小时":
        note = "不宜只根据这个差别调整运动量。"
    return detail, f"{subject}的 {len(high)} 天比另外 {len(low)} 天平均{gap}，{delta}。{note}"


def _facts(request: InterpretIn, records: list[Record], goals: Goals) -> Evidence:
    end = date.fromisoformat(request.date)
    start = end - timedelta(days=request.days - 1)
    categories = LABEL if request.category == "overview" else [request.category]
    summary = [f"{LABEL.get(request.category, '综合')}解读：{start} 至 {end}"]
    daily = defaultdict(list)
    series = defaultdict(dict)
    last_meals, nights = {}, {}
    timed_sleep = []
    plans = {}
    coverage = {}
    periods = list(_periods(start, request.days))
    for category in categories:
        grouped = defaultdict(list)
        for row in records:
            day = row.occurred_at[:10]
            if row.category == category and row.kind != "weight" and start.isoformat() <= day <= request.date:
                grouped[day].append(row)
        label = LABEL[category]
        summary.append(f"{len(grouped)}/{request.days} 天有{label}记录")
        if not grouped:
            continue
        units = [stats.UNIT[category]] + (["步"] if category == "exercise" else [])
        first_times = []
        estimated = unknown = 0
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
                for row in items:
                    tag, foods = meal_terms(row.note)
                    if foods:
                        parts.append(tag + "：" + "、".join(foods))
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
            metric = "步数" if unit == "步" else "计时运动" if unit == "分钟" else label
            average = _duration(total / len(values)) if unit == "小时" else _amount(total / len(values), unit)
            summary.append(f"{metric}：{len(values)} 天有数值，合计 {_amount(total, unit)}，记录日均 {average}")
            for first, last in periods:
                segment = [v for d, v in values.items() if first <= d <= last]
                if not segment:
                    continue
                length = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
                daily_avg = _duration(mean(segment)) if unit == "小时" else _amount(mean(segment), unit)
                detail = f"{metric} {first[5:]} 至 {last[5:]} · {len(segment)}/{length} 天记录日均 {daily_avg}"
                if unit == "小时":
                    detail += f"，不足 6 小时 {sum(v < 6 for v in segment)} 天"
                    single = [v for d, v in nights.items() if first <= d <= last]
                    if goals.target_sleep_hours and single:
                        detail += f"，单段睡眠达标 {sum(v >= goals.target_sleep_hours for v in single)}/{len(single)} 天"
                if unit == "分钟":
                    detail += f"，有计时活动 {sum(v > 0 for v in segment)} 天"
                if len(periods) > 1 or unit in ("小时", "分钟"):
                    summary.append(detail)
        if category == "diet":
            summary.append(f"共 {sum(map(len, grouped.values()))} 条饮食记录，{estimated} 条估算，{unknown} 条没有热量数值；不等于完整摄入")
            if last_meals:
                summary.append(f"有多个记录时点的 {len(last_meals)} 天，首次记录中位时间 {_clock(median(first_times))}，"
                               f"末次记录中位时间 {_clock(median(last_meals.values()))}，记录时间不一定等于进餐时间")
            plans[category] = diet_plan(grouped, summary)
        elif category == "sleep":
            if timed_sleep:
                rhythm = stats.sleep_rhythm(timed_sleep)
                summary.append(f"单段且有起止时间 {len(timed_sleep)} 天，平均 {rhythm['avg_bedtime']} 入睡、{rhythm['avg_wake']} 醒来，入睡时间跨度 {rhythm['bedtime_spread_minutes']} 分钟")
            if goals.target_sleep_hours and nights:
                met = sum(v >= goals.target_sleep_hours for v in nights.values())
                summary.append(f"单段睡眠达到目标 {goals.target_sleep_hours:g} 小时：{met}/{len(nights)} 天")
            evidence, earlier_wake = _sleep_comparisons(nights, timed_sleep, goals.target_sleep_hours)
            plans[category] = sleep_plan(grouped, nights, goals.target_sleep_hours, evidence, earlier_wake)
        else:
            minutes, steps = series["分钟"], series["步"]
            contrast = None
            if minutes and steps:
                detail, contrast = _compare(minutes, steps, "计时运动与同日步数", "分钟", "步")
                summary.append(detail)
            plans[category] = exercise_plan(grouped, minutes, steps, goals.target_exercise_minutes, contrast, summary)
        coverage[category] = len(grouped)
        summary.extend(f"{label}依据：{line}" for line in plans[category].point.evidence)

    missed = {
        "exercise": sum(v < goals.target_exercise_minutes for v in series["分钟"].values()) if goals.target_exercise_minutes else 0,
        "sleep": sum(v < goals.target_sleep_hours for v in nights.values()) if goals.target_sleep_hours else 0,
    }
    priority = max(plans, key=lambda k: (missed.get(k, 0), coverage[k]), default=None)
    cross = []
    if request.category == "overview":
        if request.priority in plans:
            priority = request.priority
            summary.insert(1, f"本次优先改善：{LABEL[priority]}，仍需覆盖其他有记录的项目。")
        remaining = []
        for topics, driver, outcome, label, unit, target in [
            (("exercise", "sleep"), series["步"], nights, "步数与次日醒来的单段睡眠", "步", "小时"),
            (("diet", "sleep"), last_meals, nights, "末次饮食记录时间与次日醒来的单段睡眠", "时刻", "小时"),
            (("exercise", "sleep"), series["分钟"], nights, "计时运动与次日醒来的单段睡眠", "分钟", "小时"),
            (("exercise", "diet"), series["步"], series["kcal"], "步数与同日已记录能量", "步", "kcal"),
        ]:
            if driver and outcome:
                detail, contrast = _compare(driver, outcome, label, unit, target)
                summary.append(detail)
                if contrast and priority in topics:
                    cross.append(contrast)
                elif contrast and not request.priority:
                    remaining.append(contrast)
        cross.extend(remaining)
        summary.extend(f"跨项 {i}：{line}" for i, line in enumerate(cross, 1))
    basis = [f"{day} · {'；'.join(daily[day])}" for day in sorted(daily)]
    return Evidence(summary, basis, plans, cross, priority)


def _prompt(facts: Evidence, overview: bool, preferred: str | None) -> str:
    keys = list(facts.plans)
    shape = {"priority": preferred or " | ".join(keys),
             "points": {key: {"why": "具体发现和取舍", "action": "下次在什么场景怎么做"} for key in keys},
             "review": "一周后用什么行为或指标判断是否值得继续"}
    if facts.cross:
        shape["cross"] = 1
    if not overview:
        shape["alternative"] = "不方便时换一种做法"
    rules = "\n".join(FOCUS[k] for k in keys)
    task = ("综合解读：每个有记录的项目都要有自己的发现和行动，不得只围绕一个项目解释其他项。尊重本次优先选择，否则按可改善的空间和可操作性选一项优先，why 说清为何先试它。" if overview else
            "单项解读：只谈本页。给一个具体场景和首选做法；alternative 是另一种可行替代，不是第二个任务。")
    cross = f"cross 只填一个跨项编号（整数 1 至 {len(facts.cross)}），选对优先项最有参考价值的一条，原文由本机显示。" if facts.cross else "没有可用跨项对照，不推断关联。"
    return f"""你帮助用户决定下一步怎么做，而不是改进记账。用简洁自然的中文，不诊断、开处方、建议用药或承诺效果。
{task}
{rules}
每项只谈对应的依据。why 一句话说明什么个人习惯或目标使这个做法值得试；action 和备选都要直接写怎么做，如“下次…时，试着…”。不能是记录、标注、检查、计算或空泛口号。每段 4–55 字。
数值由本机原样展示，why 不写数字。只把摘要当作个人事实，其他做法须表述为可选尝试。缺记录不是零，单日不概括习惯，不假设目标或不适。关联不能证明因果，不能说无关。
{cross} review 只针对 priority 的实际行动，问一周后有几次做到或是否更方便、舒适，不要求填表、写备注或手算分组。不要输出额外字段、Markdown 或引用链接。
只返回一个 JSON 对象，priority 只填一个英文键，points 必须恰好包含 {', '.join(keys)}：
{json.dumps(shape, ensure_ascii=False)}"""


ACTION = {
    "diet": r"加(?!工|班)|搭配|配[一份上点些个]|点[一份些]|另点|多[给要放选]|添|换|拌入|轮流|替代|改[为用成吃喝点]|少糖|无糖|选用|少放|试试|试着选",
    "exercise": r"走|散步|散散步|步行|骑|拉伸|伸展|活动一下|起身|慢跑|游泳|瑜伽|打球|爬楼|舒展|训练|跳绳|散一圈|动一动",
    "sleep": r"关掉|关灯|关闭|调[低暗]|放[下远到在]|收起|提前|预留|留出|放松|阅读|读[书几一]|看书|降噪|遮光|移开|上床|熄灯|少看|减少|远离|收尾|拉上|挪到|静音",
}
INTENT = re.compile(
    r"下[次一回周]|今[天晚夜]|明[天早晚]|可以|尝试|试[着试]|不妨|建议|如果|尽量|安排|[把将让]|[一几][份圈段道盘碟杯遍页趟种些小]|"
    r"[时前后]，|午休|[饭餐班床]后|\d+\s*分钟|^(?:改|用|选|加|换|起身|调暗|关|提前|预留|减少)"
)
FIGURE = re.compile(r"\d+(?:\.\d+)?(?:小时|分钟|天|步|次|晚|餐|分|%|％)?")
OFF_TOPIC = {"diet": r"饮食|食物|热量|进餐|配菜", "exercise": r"运动|步数|锻炼|跑步|训练|步行|骑行", "sleep": r"睡眠|入睡|早醒|起床(?!后|时)|睡前"}
BOOKKEEPING = r"补记|标注|备注|标签|打卡|填表|手动|分组|手算|写下|记下|记一[笔下]|做记录|记录下来"


def _off_topic(text: str, key: str) -> bool:
    return any(re.search(pattern, text) for other, pattern in OFF_TOPIC.items() if other != key)


def _field(data: dict, key: str) -> str:
    value = data.get(key)
    if not isinstance(value, str) or not 4 <= len(value.strip()) <= 55:
        raise llm.ModelServiceError("模型没有给出完整、简洁的行动方案，已切换到本机建议。")
    if re.search(r"https?://|诊断为|处方|服药|停药|治疗|治愈|保证|一定能|导致|证明了|节食|断食|减肥|减脂|跳过.{0,2}餐|不吃[早午晚]餐|空腹训练|\d+\s*(?:千卡|大卡|kcal|公斤|kg)", value, re.I):
        raise llm.ModelServiceError("模型给出的结论超出数据能支持的范围，已切换到本机建议。")
    return value.strip()


def _action(data: dict, field: str, key: str, anchors: tuple[str, ...] = ()) -> str:
    value = _field(data, field)
    if key == "diet":
        change = value.rstrip("。！!， ")
        for food in anchors:
            change = change.replace(food, "")
        if re.search(r"(?:试试|试着选|换成|改成|换换搭配|注意搭配|合理搭配|均衡搭配|均衡饮食)(?:就好|即可)?$", change):
            raise llm.ModelServiceError("模型没有说明具体换什么或怎么搭配，已切换到本机建议。")
    if (not re.search(ACTION[key], value) or not INTENT.search(value) or _off_topic(value, key)
            or re.search(BOOKKEEPING, value)
            or re.search(r"记录|核对|统计|复盘|记账|回看|(?:较多|较少|增加|下降|单一|更高|更低|不足|合理搭配|均衡搭配|注意搭配)[。！]?$", value)):
        raise llm.ModelServiceError(f"模型没有给出可执行的{LABEL[key]}做法，已切换到本机建议。")
    return value


def _model_result(raw: str, facts: Evidence, preferred: str | None, overview: bool) -> dict:
    data = json.loads(raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip())
    if not isinstance(data, dict) or not isinstance(data.get("points"), dict) or data["points"].keys() != facts.plans.keys():
        raise llm.ModelServiceError("模型未按本次范围逐项解读，已切换到本机建议。")
    key = data.get("priority")
    if not isinstance(key, str) or key not in facts.plans or (preferred and key != preferred):
        raise llm.ModelServiceError("模型未遵循本次优先方向，已切换到本机建议。")
    points = {}
    for topic, plan in facts.plans.items():
        item = data["points"][topic]
        if not isinstance(item, dict):
            raise llm.ModelServiceError("模型返回的解读格式不完整，已切换到本机建议。")
        why, action = _field(item, "why"), _action(item, "action", topic, plan.anchors)
        if plan.anchors and not any(food in action for food in plan.anchors):
            raise llm.ModelServiceError("模型没有结合记录里的食物给出建议，已切换到本机建议。")
        figures = set(FIGURE.findall(why.replace(" ", "")))
        known = FIGURE.findall("".join(plan.point.evidence).replace(" ", ""))
        if _off_topic(why, topic) or why == action or not figures.issubset(known):
            raise llm.ModelServiceError("模型的解释重复了行动或超出本项依据，已切换到本机建议。")
        points[topic] = AdvicePoint(text=why, suggestion=action, evidence=plan.point.evidence)
    observation = None
    if facts.cross or data.get("cross") is not None:
        n = data.get("cross")
        if type(n) is not int or not 1 <= n <= len(facts.cross):
            raise llm.ModelServiceError("模型引用的跨项对照无法核对，已切换到本机建议。")
        observation = facts.cross[n - 1]
    review = _field(data, "review")
    if (re.search(BOOKKEEPING, review) or _off_topic(review, key)
            or not re.search(r"[几多少哪]|是否|有没有|能否|有无|如何|次数|频率|比例|天数|感受|感觉|变化|更容易|更方便|吗", review)):
        raise llm.ModelServiceError("模型没有给出可观察的回顾标准，已切换到本机建议。")
    primary = points.pop(key)
    alternative = None if overview else _action(data, "alternative", key, facts.plans[key].anchors)
    if alternative == primary.suggestion:
        raise llm.ModelServiceError("模型未给出不同的替代做法，已切换到本机建议。")
    return {**primary.model_dump(), "priority": key, "others": points, "observation": observation,
            "review": review, "alternative": alternative, "mock": False}


def build(request: InterpretIn, records: list[Record], goals: Goals, *, local_only: bool = False) -> dict:
    facts = _facts(request, records, goals)
    if not facts.plans:
        return {"text": "所选范围没有相关记录。", "suggestion": "请调整解读日期或补充记录。",
                "basis": [], "mock": True, "fallback_reason": "没有向模型发送请求。"}
    result = {"basis": facts.basis, "statistics": facts.statistics}
    overview = request.category == "overview"
    preferred = request.priority if overview and request.priority in facts.plans else None
    if overview and request.priority and not preferred:
        reason = f"所选范围暂无{LABEL[request.priority]}记录，未发送请求。以下仅展示有记录的项目。"
    elif local_only:
        reason = "仅在本机分析，未向模型发送请求。"
    elif not llm.configured():
        reason = "尚未配置模型服务，以下是本机建议。"
    else:
        try:
            raw, metadata = llm.chat(_prompt(facts, overview, preferred), "\n".join(facts.statistics))
            result.update(metadata)
            return {**result, **_model_result(raw, facts, preferred, overview)}
        except json.JSONDecodeError:
            reason = "模型返回的内容不符合解读格式，已切换到本机建议。"
        except llm.ModelServiceError as exc:
            reason = str(exc)
    key = facts.local_priority
    plan = facts.plans[key]
    return {**result, **plan.point.model_dump(), "priority": key, "mock": True, "fallback_reason": reason,
            "others": {k: v.point for k, v in facts.plans.items() if k != key},
            "observation": facts.cross[0] if facts.cross else None,
            "alternative": None if overview else plan.alternative, "review": plan.review}

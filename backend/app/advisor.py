import json
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from statistics import mean, median

from app import llm, stats
from app.guidance import ACTIVITY, FOODS, Plan, diet_plan, exercise_plan, meal_terms, sleep_plan
from app.insights import clock, duration, night_window, recent_change, short_sleep, weekend_activity
from app.schemas import AdvicePoint, Finding, Goals, InterpretIn, Record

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
    coverage: dict[str, int]
    findings: list[Finding]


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


def _difference(delta: float, unit: str, more: str, less: str) -> str:
    if not delta:
        return "相同"
    if abs(delta) < 1:
        return f"相差不到 1 {unit}"
    return f"{more if delta > 0 else less}约 {round(abs(delta))} {unit}"


def _sleep_comparisons(nights: dict, timed: list[Record], goal: float | None) -> tuple[list[str], bool]:
    if len(nights) < 2:
        return [], False
    avg = duration(mean(nights.values()))
    if goal:
        gaps = [(goal - v) * 60 for v in nights.values() if v < goal]
        text = f"有 {len(nights)} 天只记录了一段睡眠，平均 {avg}，其中 {len(nights) - len(gaps)} 天睡满了 {duration(goal)}"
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
    labels = (f"没睡满 {duration(goal)}的", "达标的") if goal else ("时长较短的", "较长的")
    bed_diff, wake_diff = (mean(a) - mean(b) for a, b in zip(zip(*shorter), zip(*longer)))
    result.append(f"{labels[0]} {len(shorter)} 天与{labels[1]} {len(longer)} 天相比，平均入睡{_difference(bed_diff, '分钟', '晚', '早')}，"
                  f"醒来{_difference(wake_diff, '分钟', '晚', '早')}。")
    return result, -wake_diff > abs(bed_diff)


def _compare(driver: dict, outcome: dict, label: str, unit: str, target: str,
             preferred: str | None = None) -> tuple[str, str | None, Finding | None]:
    pairs = {}
    for outcome_day, value in outcome.items():
        day = outcome_day
        if target == "小时":
            if day == date.min.isoformat():
                continue
            day = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
        if day in driver:
            pairs[day, outcome_day] = (driver[day], value)
    if len(pairs) < 10:
        return f"{label}：仅 {len(pairs)} 对，暂不分组", None, None
    cut = median(x for x, _ in pairs.values())
    low = [(x, y) for x, y in pairs.values() if x <= cut]
    high = [(x, y) for x, y in pairs.values() if x > cut]
    if min(len(low), len(high)) < 5:
        return f"{label}：共 {len(pairs)} 对，分组后有一组不足 5 对，不比较", None, None
    boundary = clock(int(cut)) if unit == "时刻" else f"{cut:g} {unit}"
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
    finding = None
    if (target == "小时" and unit in ("步", "分钟") and preferred != "diet" and abs(y1 - y0) >= 0.5
            and x1 - x0 >= (1000 if unit == "步" else 10)):
        topic = preferred or "exercise"
        samples = {}
        for (active, wake), (amount, hours) in sorted(pairs.items()):
            if topic == "sleep":
                samples[wake] = f"前一天 {_amount(amount, unit)} · 睡了 {duration(hours)}"
            else:
                samples[active] = f"{_amount(amount, unit)} · 次日睡眠记录 {duration(hours)}"
        difference = _difference((y1 - y0) * 60, "分钟", "多", "少")
        finding = Finding(topic=topic, title=f"{subject}的日子过后，次日记录的睡眠平均{difference}",
                          evidence=[detail], samples=samples,
                          deltas={"步数" if unit == "步" else "计时运动": x1 - x0, "睡眠": y1 - y0},
                          reading="这里比较的是活动后那一晚，不是起床前那一晚。记录无法说明差别的原因。")
    return detail, f"{subject}的 {len(high)} 天比另外 {len(low)} 天平均{gap}，{delta}。{note}", finding


def _facts(request: InterpretIn, records: list[Record], goals: Goals) -> Evidence:
    end = date.fromisoformat(request.date)
    start = end - timedelta(days=request.days - 1)
    categories = LABEL if request.category == "overview" else [request.category]
    summary = [f"{LABEL.get(request.category, '综合')}解读：{start} 至 {end}"]
    daily = defaultdict(list)
    series = defaultdict(dict)
    last_meals, nights, clocks = {}, {}, {}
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
                            parts.append(f"{clock(bed)} 入睡，{clock(wake)} 醒来")
                            if request.category != "overview":
                                timed_sleep.append(r)
                            elif day in series["小时"] and (window := night_window(r)):
                                clocks[day] = window
                                timed_sleep.append(r)
                    if day in series["小时"] and (request.category != "overview" or day in clocks or not r.end_at):
                        nights[day] = series["小时"][day]
            daily[day].append(label + " " + ("，".join(parts) or "未量化"))

        for unit in units:
            values = series[unit]
            if not values:
                continue
            total = sum(values.values())
            metric = "步数" if unit == "步" else "计时运动" if unit == "分钟" else label
            average = duration(total / len(values)) if unit == "小时" else _amount(total / len(values), unit)
            summary.append(f"{metric}：{len(values)} 天有数值，合计 {_amount(total, unit)}，记录日均 {average}")
            for first, last in periods:
                segment = [v for d, v in values.items() if first <= d <= last]
                if not segment:
                    continue
                length = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
                daily_avg = duration(mean(segment)) if unit == "小时" else _amount(mean(segment), unit)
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
                summary.append(f"有多个记录时点的 {len(last_meals)} 天，首次记录中位时间 {clock(median(first_times))}，"
                               f"末次记录中位时间 {clock(median(last_meals.values()))}，记录时间不一定等于进餐时间")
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
                detail, contrast, _ = _compare(minutes, steps, "计时运动与同日步数", "分钟", "步")
                summary.append(detail)
            plans[category] = exercise_plan(grouped, minutes, steps, goals.target_exercise_minutes, contrast, summary)
        coverage[category] = len(grouped)
        summary.extend(f"{label}依据：{line}" for line in plans[category].point.evidence)

    missed = {
        "exercise": sum(v < goals.target_exercise_minutes for v in series["分钟"].values()) if goals.target_exercise_minutes else 0,
        "sleep": sum(v < goals.target_sleep_hours for v in nights.values()) if goals.target_sleep_hours else 0,
    }
    priority = max(plans, key=lambda k: (missed.get(k, 0), coverage[k]), default=None)
    cross, findings = [], []
    if request.category == "overview":
        preferred = request.priority if request.priority in plans else None
        if preferred:
            priority = preferred
            summary.insert(1, f"本次关注：{LABEL[priority]}。")
        options = [short_sleep(end, nights, clocks, series["步"]), weekend_activity(series["步"], series["分钟"])]
        contrasts = []
        for topics, driver, outcome, label, unit, target in [
            (("exercise", "sleep"), series["步"], nights, "步数与次日醒来的单段睡眠", "步", "小时"),
            (("diet", "sleep"), last_meals, nights, "末次饮食记录时间与次日醒来的单段睡眠", "时刻", "小时"),
            (("exercise", "sleep"), series["分钟"], nights, "计时运动与次日醒来的单段睡眠", "分钟", "小时"),
            (("exercise", "diet"), series["步"], series["kcal"], "步数与同日已记录能量", "步", "kcal"),
        ]:
            if driver and outcome:
                detail, contrast, finding = _compare(driver, outcome, label, unit, target, preferred)
                summary.append(detail)
                if finding:
                    options.append(finding)
                if contrast:
                    contrasts.append((topics, contrast))
        options.extend([recent_change(end, {d: nights[d] for d in clocks}, "小时"),
                        recent_change(end, series["步"], "步"), recent_change(end, series["分钟"], "分钟"),
                        plans["diet"].finding if "diet" in plans else None])
        for item in options:
            if item and (not preferred or item.topic == preferred) and not any(f.topic == item.topic for f in findings):
                findings.append(item)
        if findings:
            findings.sort(key=lambda f: -missed.get(f.topic, 0))
            priority = findings[0].topic
        cross = [line for topics, line in contrasts if priority in topics]
        if not request.priority:
            cross.extend(line for topics, line in contrasts if priority not in topics)
        summary.extend(f"跨项 {i}：{line}" for i, line in enumerate(cross, 1))
        for i, item in enumerate(findings, 1):
            summary.append(f"发现 {i}（{LABEL[item.topic]}）：{item.title}。" + "".join(item.evidence))
    basis = [f"{day} · {'；'.join(daily[day])}" for day in sorted(daily)]
    return Evidence(summary, basis, plans, cross, priority, coverage, findings)


OVERVIEW_PROMPT = """你是健康日记的解读助手。用户想看见逐日翻阅时容易忽略的事情，不需要三份建议。
只从标为「发现 N」的候选中选一条，优先近期集中变化、不同指标方向相反的情况，其次才是常见食物。尊重用户本次关注项。跨项编号不是发现编号。
只返回 JSON 对象：{"finding":整数编号,"why":"一句这条发现对用户意味着什么","question":"一个可选的回顾问题或空字符串"}。
本机会展示标题、数字和原始依据。why 直接告诉本人最值得注意的差别及依据，不必假想用户有什么误解。先回答关注点，不逐行复述。
若选中睡得短的夜晚，优先对照这几晚的入睡和醒来时刻，注意区分多数和全部；没有时刻对照才看分布。不能把睡得短说成没睡够。醒来当天步数是全期分组，不是近期趋势；组间日均相差不到 1000 步时两句都不谈走动。若选周末活动，区分走了多少步和计时运动有多久。
question 只在有帮助时提出一个可凭记忆回答的具体中文问句，问记录不能直接回答的事，不假设原因，不让用户重算或找共同点。否则填空字符串，最多 55 字。
两句都不要写数字、日期、链接、列表或新事实。不要把醒来当天的活动与睡前一天的活动混为一谈；标有暂不比较的项目不作解读。不要臆测作息原因、地点、手机使用、久坐、运动强度或健康状况。不能把差别解释为因果，不能说无关。记录不等于全部行为，缺失不等于零。不要诊断、治疗、给处方或承诺效果。"""


def _prompt(facts: Evidence) -> str:
    keys = list(facts.plans)
    shape = {"priority": keys[0],
             "points": {key: {"why": "具体发现和取舍", "action": "下次在什么场景怎么做"} for key in keys},
             "review": "一周后用什么行为或指标判断是否值得继续", "alternative": "不方便时换一种做法"}
    rules = "\n".join(FOCUS[k] for k in keys)
    return f"""你帮助用户决定下一步怎么做，而不是改进记账。先说最值得尝试的行动及其依据，避免重复免责声明。用简洁自然的中文，不诊断、开处方、建议用药或承诺效果。
单项解读：只谈本页。给一个具体场景和首选做法；alternative 是另一种可行替代，不是第二个任务。
{rules}
每项只谈对应的依据。why 一句话说明什么个人习惯或目标使这个做法值得试；action 和备选都要直接写怎么做，如“下次…时，试着…”。不能是记录、标注、检查、计算或空泛口号。优先简短，必要时可补充执行细节。
数值由本机原样展示，why 不写数字。只把摘要当作个人事实，其他做法须表述为可选尝试。缺记录不是零，单日不概括习惯，不假设目标或不适。关联不能证明因果，不能说无关。
没有可用跨项对照，不推断关联。review 只针对 priority 的实际行动，问一周后有几次做到或是否更方便、舒适，不要求填表、写备注或手算分组。不要输出额外字段、Markdown 或引用链接。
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
    if not isinstance(value, str) or not 4 <= len(value.strip()) <= (55 if key == "question" else 240):
        raise llm.ModelServiceError("模型回复不完整或过长，已保留本机结果。")
    if re.search(r"https?://|诊断为|处方|服药|停药|治疗|治愈|保证|一定能|导致|证明了|节食|断食|减肥|减脂|跳过.{0,2}餐|不吃[早午晚]餐|空腹训练|\d+\s*(?:千卡|大卡|kcal|公斤|kg)", value, re.I):
        raise llm.ModelServiceError("模型给出的结论超出数据能支持的范围，已切换到本机建议。")
    return value.strip()


def _action(data: dict, field: str, key: str, anchors: tuple[str, ...] = ()) -> str:
    value = _field(data, field)
    if key == "diet":
        change = value.rstrip("。！!， ")
        for food in anchors:
            change = change.replace(food, "")
        concrete = FOODS.search(change) or re.search(r"[少减]糖|无糖|少[放油盐酱]|白水|无糖茶|清蒸|水煮|清炒|蒸煮|粗粮|绿叶菜|菌菇", change)
        if not concrete or re.search(r"(?:试试|试着选|换成|改成|换换搭配|注意搭配|合理搭配|均衡搭配|均衡饮食)(?:就好|即可)?$", change):
            raise llm.ModelServiceError("模型没有说明具体换什么或怎么搭配，已切换到本机建议。")
    if (not re.search(ACTION[key], value) or not INTENT.search(value) or _off_topic(value, key)
            or re.search(BOOKKEEPING, value)
            or re.search(r"记录|核对|统计|复盘|记账|回看|(?:较多|较少|增加|下降|单一|更高|更低|不足|合理搭配|均衡搭配|注意搭配)[。！]?$", value)):
        raise llm.ModelServiceError(f"模型没有给出可执行的{LABEL[key]}做法，已切换到本机建议。")
    return value


def _overview(facts: Evidence, chosen: int = 0, why: str = "", question: str = "") -> dict:
    items = facts.findings.copy()
    if items:
        item = items.pop(chosen)
        items.insert(0, item)
        key = item.topic
        text = why or item.reading
    else:
        key = facts.local_priority
        text = "这段记录还没有足够的对照，暂不判断规律。" if len(facts.basis) < 14 else "本期没有找到依据充分的变化。可以查看各项统计，或换一段时间。"
    others = {k: AdvicePoint(text=LABEL[k], evidence=v.point.evidence, suggestion="")
              for k, v in facts.plans.items() if k != key}
    return {"priority": key, "text": text, "suggestion": question,
            "evidence": facts.plans[key].point.evidence, "others": others, "findings": items,
            "observation": facts.cross[0] if key == facts.local_priority and facts.cross else None,
            "alternative": None, "mock": not why}


def _conflicts_with_comparison(item: Finding, text: str) -> bool:
    for key, subject, higher, lower in (
        ("步数", r"步数|走路?", r"[更较偏变][多高]|多了|增加|上升", r"[更较偏变][少低]|少了|减少|下降"),
        ("计时运动", r"计时运动|计时活动|运动时长|运动时间", r"[更较偏变][长多]|延长|增加", r"[更较偏变][短少]|缩短|减少"),
        ("睡眠", r"睡眠|睡得", r"[更较变][长多久]|延长|增加", r"[更较变][短少]|缩短|减少"),
        ("入睡", r"入睡|睡着", r"[更较偏变]晚|推迟", r"[更较偏变]早|提前"),
        ("醒来", r"醒来?|起床", r"[更较偏变]晚|推迟", r"[更较偏变]早|提前"),
    ):
        delta = item.deltas.get(key, 0)
        pattern = rf"(?:{subject})(?:时间|时刻|时长)?(?:反而|平均|普遍|明显|比平时|也|却|都|得|会){{0,4}}({higher}|{lower})"
        for match in re.finditer(pattern, text):
            if re.search(r"(?:并非|而非|不是|没有)$", text[:match.start()]):
                continue
            sign = 1 if re.fullmatch(higher, match[1]) else -1
            if sign * delta <= 0:
                return True
    return False


def _check_finding_text(item: Finding, text: str, *, question: bool = False) -> None:
    if question and not re.fullmatch(r"[^。！？!?；;]+[？?]", text):
        raise llm.ModelServiceError("回顾问题不明确。")
    if _conflicts_with_comparison(item, text):
        raise llm.ModelServiceError("模型描述的变化方向与本机依据不符，已保留本机结果。")
    if (item.topic == "sleep" and abs(item.deltas.get("步数", 0)) < 1000
            and re.search(r"步数|走路|走动|走[得了]|活动量", text)):
        raise llm.ModelServiceError("醒来日的步数对照不足以作为主要发现，已保留本机结果。")
    topic = {"sleep": r"睡|作息|醒|早起|入夜|清晨", "exercise": r"步|计时|锻炼|活动|运动", "diet": r"餐|菜|搭配|食物|饮食|口味"}
    unsupported = (r"\d|[零一二两三四五六七八九十百千万]+(?:点|晚|天|步|次|小时|分钟|卡)|原来|一向|经常|总是|习惯了|每天|"
                   r"久坐|坐着|手机|刷屏|加班|通勤|压力大|失眠|焦虑|患有|因为|所以|造成|引起|无关|必然|肯定|必须|应该|服用|[药病]|确诊|改善了|恶化|https?[:：]|[\r\n]")
    source = item.title + "".join(line for line in item.evidence if "暂不比较" not in line)
    if not question and (len(text) < 8 or not re.search(topic[item.topic], text) or text.rstrip("。") == item.title):
        raise llm.ModelServiceError("模型没有解释这条发现，已保留本机结果。")
    if (any(re.search(pattern, text) and not re.search(pattern, source)
            for key, pattern in topic.items() if key != item.topic)
            or any(word not in source for word in ACTIVITY.findall(text))
            or re.search(unsupported, text) or re.search(BOOKKEEPING, text)
            or any(word in text and word not in source for word in ("步数", "计时", "周末", "入睡", "醒", "晚餐", "早餐", "午餐", "热量", "体重", "闹钟"))
            or any(word not in source for word in FOODS.findall(text))):
        raise llm.ModelServiceError("解读超出了这条发现的依据，已保留本机结果。")


def _interpret_finding(data: dict, facts: Evidence) -> dict:
    if not isinstance(data, dict) or set(data) != {"finding", "why", "question"}:
        raise llm.ModelServiceError("模型没有按要求选择一条发现，已保留本机结果。")
    n, question = data["finding"], data["question"]
    if type(n) is not int or not 1 <= n <= len(facts.findings) or not isinstance(question, str):
        raise llm.ModelServiceError("模型引用的发现无法核对，已保留本机结果。")
    item = facts.findings[n - 1]
    why = _field(data, "why")
    _check_finding_text(item, why)
    if question:
        try:
            question = _field(data, "question")
            _check_finding_text(item, question, question=True)
        except llm.ModelServiceError:
            question = ""
    return _overview(facts, n - 1, why, question)


def _model_result(raw: str, facts: Evidence, overview: bool) -> dict:
    data = json.loads(raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip())
    if overview:
        return _interpret_finding(data, facts)
    if not isinstance(data, dict) or not isinstance(data.get("points"), dict) or data["points"].keys() != facts.plans.keys():
        raise llm.ModelServiceError("模型未按本次范围逐项解读，已切换到本机建议。")
    key = data.get("priority")
    if not isinstance(key, str) or key not in facts.plans:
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
        overstates = facts.coverage[topic] == 1 and re.search(
            r"每天|每[晚日餐]|天天|经常|总是|反复|多次|一贯|连续|一直|习惯了|平时都", why)
        if overstates or _off_topic(why, topic) or why == action or not figures.issubset(known):
            raise llm.ModelServiceError("模型的解释重复了行动或超出本项依据，已切换到本机建议。")
        points[topic] = AdvicePoint(text=why, suggestion=action, evidence=plan.point.evidence)
    if data.get("cross") is not None:
        raise llm.ModelServiceError("单项解读不能引用跨项对照，已切换到本机建议。")
    review = _field(data, "review")
    if (re.search(BOOKKEEPING, review) or _off_topic(review, key)
            or not re.search(r"[几多少哪]|是否|有没有|能否|有无|如何|次数|频率|比例|天数|感受|感觉|变化|更容易|更方便|吗", review)):
        raise llm.ModelServiceError("模型没有给出可观察的回顾标准，已切换到本机建议。")
    primary = points.pop(key)
    alternative = _action(data, "alternative", key, facts.plans[key].anchors)
    if alternative == primary.suggestion:
        raise llm.ModelServiceError("模型未给出不同的替代做法，已切换到本机建议。")
    return {**primary.model_dump(), "priority": key, "others": points, "observation": None,
            "review": review, "alternative": alternative, "mock": False}


def build(request: InterpretIn, records: list[Record], goals: Goals, *, local_only: bool = False,
          service_id: str | None = None) -> dict:
    facts = _facts(request, records, goals)
    if not facts.plans:
        return {"text": "所选范围没有相关记录。", "suggestion": "请调整解读日期或补充记录。",
                "basis": [], "mock": True, "fallback_reason": "没有向模型发送请求。"}
    result = {"basis": facts.basis, "statistics": facts.statistics}
    overview = request.category == "overview"
    if overview and request.priority and request.priority not in facts.plans:
        reason = f"所选范围暂无{LABEL[request.priority]}记录，未发送请求。以下仅展示有记录的项目。"
    elif overview and not facts.findings:
        reason = "没有可供模型解读的发现，未发送请求。"
    elif local_only:
        reason = "仅在本机分析，未向模型发送请求。"
    elif not llm.configured():
        reason = "尚未配置模型服务，以下是本机建议。"
    else:
        try:
            prompt = OVERVIEW_PROMPT if overview else _prompt(facts)
            raw, metadata = llm.chat(prompt, "\n".join(facts.statistics), service_id=service_id)
            result.update(metadata)
            return {**result, **_model_result(raw, facts, overview)}
        except json.JSONDecodeError:
            reason = "模型返回的内容不符合解读格式，已切换到本机建议。"
        except llm.ModelServiceError as exc:
            reason = str(exc)
    if overview:
        return {**result, **_overview(facts), "fallback_reason": reason}
    key = facts.local_priority
    plan = facts.plans[key]
    return {**result, **plan.point.model_dump(), "priority": key, "mock": True, "fallback_reason": reason,
            "others": {}, "observation": None, "alternative": plan.alternative, "review": plan.review}

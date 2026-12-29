import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from statistics import median

from app.schemas import AdvicePoint, Finding, Record


@dataclass
class Plan:
    point: AdvicePoint
    alternative: str
    review: str
    anchors: tuple[str, ...] = ()
    finding: Finding | None = None


MEALS = {"早餐": "早餐", "早饭": "早餐", "午餐": "午餐", "午饭": "午餐", "中饭": "午餐",
         "晚餐": "晚餐", "晚饭": "晚餐", "加餐": "加餐", "夜宵": "夜宵"}
MEAL_TAG = re.compile("(?!午餐肉)(?:" + "|".join(MEALS) + ")")
FOODS = re.compile(
    "番茄牛肉面|鸡蛋三明治|全麦吐司|蔬菜沙拉|番茄炒蛋|牛肉盖饭|香菇鸡腿饭|鸡肉饭|鸡肉卷|凉拌黄瓜|豆腐汤|紫菜汤|青菜汤|"
    "杂粮饭|米饭|糙米饭|燕麦|吐司|面包|面条|牛肉面|意面|玉米|红薯|杂粮粥|粥|包子|水饺|饺子|三明治|馒头|米粉|"
    "鸡蛋|鸡腿|鸡肉|牛肉|猪肉|烤鱼|鱼|虾仁|豆腐|豆浆|牛奶|酸奶|青菜|蔬菜|时蔬|黄瓜|番茄|西兰花|菠菜|胡萝卜|"
    "紫菜|香菇|香蕉|苹果|橙子|水果|沙拉|咖啡|奶茶|可乐|蛋糕|坚果|藜麦|糙米|全谷物|全麦面包|豆类|豆制品|西红柿|土豆|生菜|花生"
)
VEGETABLE = re.compile("青菜|蔬菜|时蔬|黄瓜|菠菜|胡萝卜|西兰花|沙拉")
ACTIVITY = re.compile("力量训练|综合训练|跑步机|跑步|步行|散步|快走|骑行|游泳|瑜伽|徒步|椭圆机|跳绳|羽毛球|篮球|拉伸")


def meal_terms(note: str) -> tuple[str, tuple[str, ...]]:
    tags = {MEALS[t] for t in MEAL_TAG.findall(note)}
    if len(tags) > 1 or re.search("过敏|忌口|(?:不|不能|没|没有|未|不想|不再)(?:吃|喝)|不含|不要|去掉|计划|打算", note):
        return "未标餐次", ()
    return next(iter(tags), "未标餐次"), tuple(dict.fromkeys(FOODS.findall(note)))[:5]


def diet_plan(grouped: dict[str, list[Record]], summary: list[str]) -> Plan:
    words = Counter()
    portions = defaultdict(set)
    patterns = defaultdict(set)
    dinners = defaultdict(set)
    combinations = {}
    recognized = 0
    for day, rows in grouped.items():
        seen = {}
        for row in rows:
            tag, foods = meal_terms(row.note)
            portions[tag].add(day)
            if foods:
                recognized += 1
                seen.update(dict.fromkeys(foods))
                if tag == "晚餐":
                    for food in foods:
                        dinners[food].add(day)
                ordered = combinations.setdefault((tag, frozenset(foods)), foods)
                patterns[tag, ordered].add(day)
        words.update(seen.keys())
    summary.append(f"本机词表在 {recognized} 条记录中识别到食物；只统计提及，不推断完整成分、份量或实际摄入。")
    if words:
        summary.append("食物词提及天数：" + "、".join(f"{word} {n} 天" for word, n in words.most_common(8)))
    # Only repeated combinations leave the device; a timestamp is not a meal label.
    repeated = sorted((k for k, days in patterns.items() if len(days) >= 2), key=lambda k: -len(patterns[k]))
    for tag in portions:
        combos = [f"{'＋'.join(f)} {len(patterns[t, f])} 天" for t, f in repeated if t == tag][:3]
        label = "未标餐次" if tag == "未标餐次" else f"明确标为{tag}"
        summary.append(f"{label} {len(portions[tag])} 天" + ("，同条记录提及：" + "；".join(combos) if combos else ""))
    if not words:
        fact = f"有 {len(grouped)} 天饮食记录，未识别到具体食物，不能从热量推断搭配。"
        return Plan(AdvicePoint(text="单看数值不能判断一餐吃了什么，先试一种通用搭配。",
                                suggestion="下一餐如果只有主食，可以加一份自己平时吃得惯的蔬菜。", evidence=[fact]),
                    "也可以把一餐里的部分精制主食换成自己能接受的全谷物。", "这周尝试了几餐新搭配，哪一种愿意再吃？")
    dinner_count = max(map(len, dinners.values()), default=0)
    if dinner_count >= 2:
        leaders = [f for f, days in dinners.items() if len(days) == dinner_count]
        tag, foods = "晚餐", (leaders[0],)
        fact = f"{len(portions[tag])} 天的晚餐记录中，有 {dinner_count} 天提到{leaders[0]}。"
        if len(leaders) > 1:
            fact += f"{'、'.join(leaders[1:4])}等食物并列。"
        summary.append("晚餐单项按日去重，不同配菜合并计数：" + fact)
    elif repeated:
        tag, foods = repeated[0]
        label = "未标明餐次的饮食" if tag == "未标餐次" else tag
        fact = f"{len(portions[tag])} 天的{label}记录中，有 {len(patterns[tag, foods])} 天提到{'、'.join(foods)}。"
    else:
        food, count = words.most_common(1)[0]
        tag, foods = "未标餐次", (food,)
        fact = f"{len(grouped)} 天的饮食记录中，有 {count} 天提到{food}。暂时看不出固定搭配。"
    name = "、".join(foods)
    meal = tag if tag != "未标餐次" else ""
    other = next((f for t, f in repeated if meal and t == tag and not set(f).intersection(foods)), None)
    finding = None
    if meal and len(portions[tag]) >= 5 and other:
        days = dinners[foods[0]] if dinner_count >= 2 else patterns[tag, foods]
        swap = "、".join(other)
        other_days = patterns[tag, other]
        samples = {}
        for d in sorted(days | other_days):
            labels = [label for label, dates in ((name, days), (swap, other_days)) if d in dates]
            samples[d] = f"{meal} · " + "；".join(labels)
        finding = Finding(topic="diet", title=f"{meal}里反复出现的，不只有{name}",
                          evidence=[fact, f"另有 {len(other_days)} 天的{meal}记录提到{swap}。"],
                          reading=f"想换换口味时，{swap}就是记过的选择。菜名不能说明整餐的分量。",
                          samples=samples)
    if any(f in ("奶茶", "可乐") for f in foods):
        why = "饮料的含糖量不一定相同，点单时可以从甜度下手。"
        action = f"下次选{name}时，如果饮料含糖，可以换成水或无糖茶。"
        alternative = "如果想保留原来的饮料，可以先选不另外加糖的版本。"
        review = "这周有几次点了不额外加糖的饮料，口味能接受吗？"
        return Plan(AdvicePoint(text=why, suggestion=action, evidence=[fact]), alternative, review, foods, finding)
    if VEGETABLE.search(name):
        why = "这份搭配里已经提到了蔬菜，可以从变化品种开始。"
        action = f"下次{meal}选{name}时，试着把其中一种蔬菜换成另一种当季菜。"
    elif all(f in ("牛奶", "豆浆", "酸奶", "咖啡", "香蕉", "苹果", "橙子", "水果", "蛋糕", "坚果") for f in foods):
        why = "单看饮品或点心看不出一餐的搭配，可以从食物种类入手。"
        action = f"下次{meal}选{name}时，如果还想吃点主食，可以搭配全麦面包。"
    else:
        why = ("这份餐食多次出现在记录里，保留喜欢的菜、换个搭配更容易坚持。" if dinner_count >= 2 or repeated
               else "仅凭菜名看不出完整搭配，可以按实际情况决定。")
        action = f"下次{meal}选{name}时，若配菜少，顺手加一碟青菜。"
    alternative = (f"也可以换成{meal}记录里出现过的{'、'.join(other)}。" if other else
                   "也可以把一餐里的部分精制主食换成自己吃得惯的全谷物。")
    return Plan(AdvicePoint(text=why, suggestion=action, evidence=[fact]), alternative,
                f"这周再选{name}时，有几次换了搭配？哪种方便又合口味？", foods, finding)


def exercise_plan(grouped: dict[str, list[Record]], minutes: dict, steps: dict, goal: float | None,
                  contrast: str | None, summary: list[str]) -> Plan:
    activities = Counter()
    for rows in grouped.values():
        names = set()
        for row in rows:
            if (row.unit or '分钟') != '分钟' or not row.value:
                continue
            match = ACTIVITY.search(row.note)
            if row.kind == 'run':
                names.add('跑步')
            elif row.kind == 'walk':
                names.add('步行')
            elif match and not re.search('没做|没有|不适|受伤|取消|计划', row.note):
                names.add(match.group())
        activities.update(sorted(names))
    if activities:
        summary.append("计时活动类型（按天去重）：" + "、".join(f"{k} {n} 天" for k, n in activities.most_common(5)))
    evidence = []
    if minutes and goal:
        gaps = [goal - v for v in minutes.values() if v < goal]
        text = f"有计时记录的 {len(minutes)} 天里，{len(minutes) - len(gaps)} 天达到 {goal:g} 分钟目标"
        if len(gaps) >= 3:
            text += f"，未达标时通常还差 {round(median(gaps))} 分钟（中位数）"
        evidence.append(text + "。")
    if contrast:
        evidence.append(contrast)
    if not evidence and minutes:
        evidence.append(f"{len(minutes)} 天有计时记录，每天的时长中位数为 {round(median(minutes.values()))} 分钟。")
    if not evidence and steps:
        evidence.append(f"{len(steps)} 天有步数，中位数为 {round(median(steps.values()))} 步；没有可比的计时数据。")
    if not evidence:
        evidence.append(f"有 {len(grouped)} 天运动记录，但没有时长或步数，不能判断活动量。")
    if minutes and goal and min(minutes.values()) >= goal:
        why = "有计时的日子都达到了你的目标，没必要追着数字继续加量。"
        action = "下一次按原来的运动时长安排，最后留一小段轻松慢走。"
        review = "看看本周有计时的日子里，有几天在感觉舒适的前提下达到了自己的目标。"
    elif minutes:
        why = "有些日子没达到你的时长目标，可以试着把活动拆开。" if goal else "不一定要等到有整段空闲才能活动。"
        if activities:
            activity, count = activities.most_common(1)[0]
            if count >= 2 and goal:
                why = f"你多次记过{activity}。没时间完成整段锻炼时，短途步行也算活动。"
            elif count >= 2:
                why = f"计时活动里多次有{activity}，也可以在日常活动间隙走一走。"
        action = "挑一个时间紧的日子，午休和傍晚各安排一小段轻松步行，按体感调整。"
        review = "这周有几天能分段活动？午休和傍晚哪个时段更方便坚持？"
    else:
        why = "步数能反映走动，但不能替代锻炼时长。" if steps else "先从方便的小段活动试起，不用追求时长。"
        action = "下次久坐告一段落时，如果身体允许，起身慢走一小圈再回来。"
        review = "这周有几天在久坐后起身走了一圈，走完感觉如何？"
    alternative = "不方便出门时，可以在室内做一小段舒适的伸展。"
    return Plan(AdvicePoint(text=why, suggestion=action, evidence=evidence), alternative, review)


def sleep_plan(grouped: dict, hours: dict, goal: float | None, evidence: list[str], earlier_wake: bool) -> Plan:
    if not evidence:
        evidence = [f"{len(grouped)} 天有睡眠记录，可用的单段睡眠不足两天，无法比较作息。"]
    if earlier_wake:
        why = "时长差别更多出现在醒来时刻，记录并不能说明早醒原因。"
        action = "如果次日确实需要早起，前一晚把琐事往前挪，给自己留出安静放松的时间。"
    elif len(hours) == 1:
        why = "单晚记录不能反映平时作息，可以先试一种放松的方式。"
        action = "今晚睡前把手机放远，安静读几页书，困了再上床。"
    elif goal and hours and min(hours.values()) >= goal:
        why = "已有的单段睡眠都达到了时长目标，不必为了数字刻意延长。"
        action = "选一个周末，延续平日舒适的睡前节奏，困了再上床。"
    else:
        why = "可以先保护睡前的休息时间，不用为凑够时长强迫自己入睡。"
        action = "今晚把最后一段刷屏时间换成安静阅读，感到困倦再上床。"
    review = ("这周需要早起的前一晚，有几次能提前收尾？第二天醒来感觉如何？" if earlier_wake else
              "这周有几晚能从容地结束一天，第二天醒来感觉如何？")
    return Plan(AdvicePoint(text=why, suggestion=action, evidence=evidence),
                "不方便调整日程时，可以先调暗卧室灯光，减少睡前噪声。", review)

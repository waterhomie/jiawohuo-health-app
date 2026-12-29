"""规则解读与可追溯的食物估算。"""

import re

from app.schemas import Category, Goals, Record

LABEL = {"diet": "饮食", "exercise": "运动", "sleep": "睡眠"}
UNIT_HINT = {"diet": "kcal", "exercise": "分钟", "sleep": "小时"}


def build(category: Category, records: list[Record], goals: Goals | None = None) -> dict:
    label = LABEL[category]
    if not records:
        return {
            "text": f"所选日期还没有{label}记录，先记一条再看解读。",
            "basis": [],
            "suggestion": "可以先记下一次所选日期的饮食、运动或睡眠情况，再结合记录回顾。",
            "mock": True,
        }

    totals: dict[str, float] = {}
    for r in records:
        if r.value is None:
            continue
        unit = r.unit or UNIT_HINT[category]
        totals[unit] = totals.get(unit, 0) + r.value

    basis = []
    for r in records:
        value = f"{r.value:g} {r.unit or ''}" if r.value is not None else ""
        basis.append(f"{r.occurred_at[11:16]} {r.note or label} {value}".strip())

    text = f"所选日期记录了 {len(records)} 条{label}。"
    if totals:
        amounts = "、".join(f"{amount:g} {unit}" for unit, amount in totals.items())
        text += f" 有数值的记录分别合计为 {amounts}。"
    suggestion = {
        "diet": "如果之后还会进食，可以记下餐次和主要食物，方便回顾。",
        "exercise": "若要补充运动记录，可按实际情况分别记步数或运动时长。",
        "sleep": "记录入睡和醒来时间，积累几天后再回顾作息变化。",
    }[category]

    if goals:
        goal = {
            "exercise": (goals.target_exercise_minutes, "分钟"),
            "sleep": (goals.target_sleep_hours, "小时"),
        }.get(category)
        if goal and goal[0] and goal[1] in totals:
            total = totals[goal[1]]
            if total < goal[0]:
                suggestion = f"你设的目标是 {goal[0]:g} {goal[1]}，所选日期还差 {goal[0] - total:g} {goal[1]}。{suggestion}"
            else:
                suggestion = f"所选日期已达到你设的 {goal[0]:g} {goal[1]} 目标。{suggestion}"

    return {"text": text, "basis": basis, "suggestion": suggestion, "mock": True}


NUTRITION_SOURCE = {
    "name": "中国营养学会/中国疾控中心食物营养成分查询平台",
    "overview_url": "https://www.chinanutri.cn/yyzyxxpt/sjzx/swcfsjk/201911/t20191128_207183.html",
}
FOODS = [
    {
        "name": "蒸米饭",
        "aliases": ("蒸米饭", "米饭"),
        "kcal_per_100g": 118,
        "portion_g": 150,
        "edible_fraction": 1.0,
        "url": "https://nlc.chinanutri.cn/fq/foodinfo/287.html",
        "assumption": "默认一碗熟米饭 150 g；实际份量可按记录调整。",
    },
    {
        "name": "鸡腿",
        "aliases": ("鸡腿",),
        "kcal_per_100g": 180,
        "portion_g": 150,
        "edible_fraction": 0.69,
        "url": "https://nlc.chinanutri.cn/fq/foodinfo/882.html",
        "assumption": "默认带骨鸡腿 150 g，按条目可食部 69% 计算；来源未说明烹调状态，实际热量会受做法影响。",
    },
]
BY_NAME = {alias: food for food in FOODS for alias in food["aliases"]}
MEAL_PREFIX = re.compile(r"^(?:(?:食堂|早餐|早饭|午餐|午饭|晚餐|晚饭|加餐|今天|记录|吃了)[\s:：]*)+")
SERVING = r"(?:\d{1,5}(?:\.\d{1,3})?\s*(?:g|克|份)|[一二两三四五六七八九十]份)"
ITEM = re.compile(rf"({SERVING})?\s*({'|'.join(map(re.escape, BY_NAME))})\s*({SERVING})?", re.I)
COUNTS = dict(zip("一二三四五六七八九十", range(1, 11))) | {"两": 2}


def _portions(text: str) -> list[tuple[dict, float]] | None:
    description = MEAL_PREFIX.sub("", text.strip().rstrip("。！!"))
    description = re.sub(r"(半|[一二两三四五六七八九十])碗(?=(?:蒸)?米饭)",
                         lambda m: ("0.5" if m[1] == "半" else m[1]) + "份", description)
    portions = []
    for part in re.split(r"[、,，;；+＋]|以及|还有|加上|和|与|及|加", description):
        part = part.strip()
        if not part:
            return None
        # 分隔符两侧各自完整匹配，不能把同一个克数借给相邻食物。
        for token in ([part] if ITEM.fullmatch(part) else part.split()):
            match = ITEM.fullmatch(token)
            if not match:
                return None
            before, name, after = match.groups()
            if before and after:
                return None
            food = BY_NAME[name]
            size = before or after or "1份"
            number = size[:-1].strip()
            quantity = COUNTS[number] if number in COUNTS else float(number)
            grams = quantity * food["portion_g"] if size.endswith("份") else quantity
            if not 1 <= grams <= 10000:
                return None
            portions.append((food, grams))
    return portions


def estimate(text: str) -> dict:
    """Estimate only listed foods; unsupported or ambiguous text gets no calorie number."""
    portions = _portions(text)
    if not portions:
        return {
            "value": None, "matched": [], "mock": False,
            "estimate_basis": {
                "status": "unsupported",
                "message": "无法估算整餐。仅支持蒸米饭和带骨鸡腿，请用顿号分开，按克或份填写。也可手填热量或留空。",
                "source_name": NUTRITION_SOURCE["name"],
                "source_url": NUTRITION_SOURCE["overview_url"],
            },
        }

    items = []
    matched = []
    total = 0.0
    for food, portion_g in portions:
        edible_g = portion_g * food["edible_fraction"]
        energy = food["kcal_per_100g"] * edible_g / 100
        total += energy
        items.append({
            "name": food["name"],
            "portion_g": portion_g,
            "edible_fraction": food["edible_fraction"],
            "edible_g": round(edible_g, 1),
            "kcal_per_100g": food["kcal_per_100g"],
            "energy_kcal": round(energy, 1),
            "assumption": food["assumption"],
            "source_url": food["url"],
        })
        matched.append(f"{food['name']}：{portion_g:g} g，约 {round(energy)} kcal")

    return {
        "value": float(round(total) if total < 10 else round(total, -1)),
        "matched": matched,
        "estimate_basis": {
            "status": "estimated",
            "method": "食物成分表每 100 g 能量 × 可食重量；总量按 10 kcal 取整，不足 10 kcal 时按 1 kcal 取整。",
            "source_name": NUTRITION_SOURCE["name"],
            "source_url": NUTRITION_SOURCE["overview_url"],
            "items": items,
        },
        "mock": False,
    }

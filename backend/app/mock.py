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
UNSUPPORTED_FOODS = (
    "炒饭", "面条", "馒头", "包子", "粥", "饺子", "牛肉", "鱼", "鸡蛋", "牛奶",
    "酸奶", "豆浆", "青菜", "沙拉", "汉堡", "薯条", "可乐", "咖啡", "苹果", "香蕉",
    "面包", "蛋糕", "坚果", "麻辣烫", "火锅", "盖饭", "鸡腿饭", "套餐", "便当",
)
CONTEXT_WORDS = ("食堂", "早餐", "午餐", "午饭", "晚餐", "晚饭", "加餐", "今天", "记录", "吃了")


def _portion_grams(text: str, aliases: tuple[str, ...], default: float) -> float:
    for alias in aliases:
        escaped = re.escape(alias)
        match = re.search(rf"{escaped}\s*(\d+(?:\.\d+)?)\s*(?:g|克)", text, re.IGNORECASE)
        if match:
            return float(match.group(1))
        match = re.search(rf"(\d+(?:\.\d+)?)\s*(?:g|克)\s*{escaped}", text, re.IGNORECASE)
        if match:
            return float(match.group(1))
    return default


def estimate(text: str) -> dict:
    """Estimate only listed foods; unsupported or ambiguous text gets no calorie number."""
    normalized = text.strip()
    no_estimate = {
        "value": None,
        "matched": [],
        "estimate_basis": {
            "status": "unsupported",
            "message": "目前只支持有来源的蒸米饭和鸡腿单项估算；复合菜或其他食物不提供猜测值。",
            "source_name": NUTRITION_SOURCE["name"],
            "source_url": NUTRITION_SOURCE["overview_url"],
        },
        "mock": False,
    }
    if not normalized or any(food in normalized for food in UNSUPPORTED_FOODS):
        return no_estimate

    found = [food for food in FOODS if any(alias in normalized for alias in food["aliases"])]
    residue = normalized
    for food in sorted(FOODS, key=lambda item: max(map(len, item["aliases"])), reverse=True):
        for alias in food["aliases"]:
            residue = residue.replace(alias, "")
    for word in CONTEXT_WORDS:
        residue = residue.replace(word, "")
    residue = re.sub(r"\d+(?:\.\d+)?\s*(?:g|克|份)?", "", residue, flags=re.IGNORECASE)
    residue = re.sub(r"[\s+、,，:：;；×xX*()（）]", "", residue)
    if not found or residue:
        no_estimate["estimate_basis"]["message"] = "未能把整条说明可靠地拆分为已收录的单项食物，因此不生成热量数值。"
        return no_estimate

    items = []
    matched = []
    total = 0.0
    for food in found:
        portion_g = _portion_grams(normalized, food["aliases"], food["portion_g"])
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
        "value": float(round(total / 10) * 10),
        "matched": matched,
        "estimate_basis": {
            "status": "estimated",
            "method": "食物成分表每 100 g 能量 × 可食重量；总值按约 10 kcal 取整。",
            "source_name": NUTRITION_SOURCE["name"],
            "source_url": NUTRITION_SOURCE["overview_url"],
            "items": items,
        },
        "mock": False,
    }

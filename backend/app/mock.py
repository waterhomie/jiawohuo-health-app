"""阶段 1 的假模型：依据从真实记录算，建议是写死的。

接真模型时只替换 build() 内部，接口形状不变。
"""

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

    # 有目标时把目标写进建议，让建议看得出"结合了个人目标"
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


# 阶段 1 的食物估算表：粗略值，按常见一份计。接模型后替换这段。
FOODS: list[tuple[str, int]] = [
    ("米饭", 230), ("炒饭", 550), ("面条", 280), ("馒头", 220), ("包子", 200),
    ("粥", 100), ("饺子", 300), ("鸡腿", 200), ("牛肉", 250), ("鱼", 200),
    ("鸡蛋", 70), ("牛奶", 130), ("酸奶", 100), ("豆浆", 80), ("青菜", 50),
    ("沙拉", 150), ("汉堡", 500), ("薯条", 320), ("可乐", 140), ("咖啡", 5),
    ("苹果", 90), ("香蕉", 100), ("面包", 250), ("蛋糕", 350), ("坚果", 180),
    ("麻辣烫", 600), ("火锅", 800),
]


def estimate(text: str) -> dict:
    """按关键词粗估一份热量。认不出时返回空值，让用户自己填。"""
    matched: list[str] = []
    total = 0
    for name, kcal in FOODS:
        if name in text:
            matched.append(f"{name} 约 {kcal} kcal")
            total += kcal
    return {
        "value": float(total) if matched else None,
        "matched": matched,
        "mock": True,
    }

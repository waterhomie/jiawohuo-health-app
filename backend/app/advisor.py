"""把记录、趋势和目标交给模型；没配置模型时退回示例。"""

import json

from app import llm, mock
from app.schemas import Category, Goals, Record

LABEL = {"diet": "饮食", "exercise": "运动", "sleep": "睡眠"}

SYSTEM = """你是一个健康记录助手，只根据用户提供的记录说话。
规则：
1. 只用给定数据，不臆测没有记录的日期，不说"你一定是"。
2. 不做医学诊断，不给治疗建议。
3. 中文，简短，不煽情。
4. 只输出 JSON，格式：{"text": "对现状的一句话描述", "suggestion": "一条具体可执行的建议"}"""


def _facts(category: Category, records: list[Record], trend: dict, goals: Goals) -> str:
    lines = [f"类别：{LABEL[category]}"]
    if records:
        lines.append("今日记录：")
        for r in records:
            value = f"{r.value:g} {r.unit or ''}" if r.value is not None else ""
            lines.append(f"- {r.occurred_at[11:16]} {r.note or '（无说明）'} {value}".strip())
    else:
        lines.append("今日记录：无")

    lines.append(
        f"近 7 天：{trend['all_recorded_days']}/7 天有{LABEL[category]}记录，"
        f"其中 {trend['recorded_days']} 天记录了以{trend['unit']}计的数值，合计 {round(trend['total'], 1)} {trend['unit']}。"
    )
    for other in trend.get("other_units", []):
        lines.append(f"另有 {round(other['total'], 1)} {other['unit']}（单位不同，不能与上面相加）")

    goal_text = {
        "diet": f"目标体重 {goals.target_weight_kg} kg" if goals.target_weight_kg else "",
        "exercise": f"目标每天运动 {goals.target_exercise_minutes} 分钟" if goals.target_exercise_minutes else "",
        "sleep": f"目标睡眠 {goals.target_sleep_hours} 小时" if goals.target_sleep_hours else "",
    }[category]
    lines.append(f"用户目标：{goal_text or '未设置'}")
    return "\n".join(lines)


def build(category: Category, records: list[Record], trend: dict, goals: Goals) -> dict:
    basis = []
    for r in records:
        value = f"{r.value:g} {r.unit or ''}" if r.value is not None else ""
        basis.append(f"{r.occurred_at[11:16]} {r.note or LABEL[category]} {value}".strip())

    if llm.configured():
        try:
            raw = llm.chat(SYSTEM, _facts(category, records, trend, goals))
        except llm.ModelServiceError as exc:
            return {**mock.build(category, records, goals), "fallback_reason": str(exc)}
        if raw:
            cleaned = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            try:
                data = json.loads(cleaned)
                if isinstance(data, dict):
                    text = data.get("text")
                    suggestion = data.get("suggestion")
                    if isinstance(text, str) and text.strip() and isinstance(suggestion, str) and suggestion.strip():
                        return {
                            "text": text.strip(),
                            "basis": basis,
                            "suggestion": suggestion.strip(),
                            "mock": False,
                        }
            except json.JSONDecodeError:
                pass

        reason = "模型返回的内容不符合解读格式，请重新生成。"
    else:
        reason = "尚未配置模型服务，请在设置中填写模型 ID 和 API 密钥。"
    return {**mock.build(category, records, goals), "fallback_reason": reason}

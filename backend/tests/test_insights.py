import json
import unittest
from datetime import date, timedelta
from unittest.mock import patch

from app import advisor, insights, llm
from app.schemas import Goals, InterpretIn, Record


def row(day, unit, value, note="", **times):
    stamp = day + "T12:00:00"
    category = {"小时": "sleep", "kcal": "diet"}.get(unit, "exercise")
    return Record(id=day + unit, category=category, occurred_at=times.get("end_at", stamp), created_at=stamp,
                  unit=unit, value=value, note=note, **times)


def night(day, short):
    previous = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
    return row(day, "小时", 5.5 if short else 7, start_at=previous + ("T22:30:00" if short else "T23:00:00"),
               end_at=day + ("T04:00:00" if short else "T06:00:00"))


class InsightTests(unittest.TestCase):
    def setUp(self):
        self.request = InterpretIn(category="overview", date="2026-11-28", days=28)
        self.dates = [f"2026-11-{i:02}" for i in range(1, 29)]
        self.short = {self.dates[i] for i in (0, 14, 18, 22, 26)}
        self.nights = [night(d, d in self.short) for d in self.dates]
        self.steps = [row(d, "步", 0 if i == 0 else 10000 if d in self.short else 3000)
                      for i, d in enumerate(self.dates)]

    def facts(self, rows, priority=None):
        return advisor._facts(self.request.model_copy(update={"priority": priority}), rows, Goals())

    def test_short_sleep_matches_wake_day_not_next_day_and_keeps_measured_zero(self):
        facts = self.facts(self.nights + self.steps)
        item = facts.findings[0]
        self.assertEqual(item.topic, "sleep")
        self.assertEqual(item.title, "5 晚没睡满 6 小时，其中 4 晚在最后两周")
        self.assertEqual(set(item.samples), self.short)
        self.assertEqual([n.day for n in item.short_nights if n.recent], sorted(self.short)[1:])
        self.assertEqual({(n.bed, n.wake, n.minutes) for n in item.short_nights}, {("22:30", "04:00", 330)})
        self.assertNotIn("short_nights", str(facts.statistics))
        self.assertIn("· 0 步", item.samples[self.dates[0]])
        self.assertIn("5 晚早于 06:00 醒来，5 晚不晚于 23:00 入睡", "".join(item.evidence))
        self.assertIn("5 天日均 8,000 步，其余 23 天日均 3,000 步", item.evidence[-1])
        self.assertIn("不能推断因果", item.evidence[-1])
        self.assertNotIn("2026-11-19", "".join(facts.statistics))
        self.assertNotIn(item.reading, "".join(facts.statistics))
        partial = self.facts(self.nights + self.steps[1:]).findings[0]
        self.assertNotIn("步", partial.samples[self.dates[0]])
        self.assertIn("4 天", partial.evidence[-1])
        self.assertIn("暂不比较", partial.evidence[-1])
        self.assertNotIn("日均", partial.evidence[-1])

    def test_only_single_night_with_valid_wake_day_gets_clock_evidence(self):
        first = self.nights[0]
        invalid = [
            [row(self.dates[0], "小时", 1, start_at="2026-11-01T13:00:00", end_at="2026-11-01T14:00:00")],
            [first.model_copy(update={"occurred_at": "2026-10-31T22:30:00"})],
            [first.model_copy(update={"value": 7})], [first.model_copy(update={"value": None})],
            [first, row(self.dates[0], "小时", 1)], [row(self.dates[0], "小时", 5)],
        ]
        for replace in invalid:
            with self.subTest(replace=replace):
                item = self.facts(replace + self.nights[1:] + self.steps).findings[0]
                self.assertNotIn(self.dates[0], item.samples)
                self.assertEqual(len(item.samples), 4)
                self.assertNotIn("中位", "".join(item.evidence))
        net = first.model_copy(update={"value": 5})
        self.assertIn("5 小时", self.facts([net] + self.nights[1:]).findings[0].samples[self.dates[0]])
        self.assertEqual(insights.clock(-0.5), "00:00")
        self.assertEqual(insights.clock(-10), "23:50")

    def test_weekend_counts_only_dates_with_both_units_and_requires_opposite_directions(self):
        weekend = [d for d in self.dates if date.fromisoformat(d).weekday() >= 5][:5]
        weekdays = [d for d in self.dates if date.fromisoformat(d).weekday() < 5][:5]
        steps = {d: 4000 if d in weekend else 8000 for d in self.dates}
        minutes = {d: 70 if d in weekend else 50 for d in weekend + weekdays}
        item = insights.weekend_activity(steps, minutes)
        self.assertEqual(set(item.samples), set(minutes))
        self.assertIn("周末步数更少", item.title)
        self.assertIn("周六日 5 天", item.evidence[0])
        self.assertIn("8,000 步", item.evidence[1])
        self.assertIsNone(insights.weekend_activity(steps, {**minutes, **dict.fromkeys(weekend, 40)}))
        self.assertIsNone(insights.weekend_activity(steps, {**minutes, **dict.fromkeys(weekend, 59)}))
        del minutes[weekend[0]]
        self.assertIsNone(insights.weekend_activity(steps, minutes))

    def test_calendar_weeks_do_not_pull_in_older_values_or_fill_gaps(self):
        end = date.fromisoformat(self.request.date)
        values = {d: 100 if i < 14 else 8000 if i < 21 else 10000 for i, d in enumerate(self.dates)}
        item = insights.recent_change(end, values, "步")
        self.assertIn("2,000 步", item.title)
        self.assertEqual(set(item.samples), set(self.dates[-14:]))
        for day in self.dates[-3:]:
            del values[day]
        self.assertIsNone(insights.recent_change(end, values, "步"))

    def test_model_selects_one_available_finding_and_cannot_override_focus(self):
        rows = self.nights + [row(d, "kcal", None, "晚餐 " + ("鸡蛋" if i % 2 else "米饭") + " private-note")
                              for i, d in enumerate(self.dates)]
        reply = {"finding": 2, "why": "晚餐有不同搭配，单看最常吃的菜会漏掉其他选择。", "question": ""}
        with patch.object(llm, "configured", return_value=True), patch.object(llm, "chat", return_value=(json.dumps(reply), {})) as chat:
            result = advisor.build(self.request, rows, Goals())
            self.assertFalse(result["mock"])
            self.assertEqual([f.topic for f in result["findings"]], ["diet", "sleep"])
            self.assertEqual(result["priority"], "diet")
            self.assertEqual(result["suggestion"], "")
            self.assertEqual(set(result["others"]), {"sleep"})
            self.assertNotIn("private-note", chat.call_args.args[1])
            self.request.priority = "sleep"
            result = advisor.build(self.request, rows, Goals())
            self.assertTrue(result["mock"])
            self.assertEqual([f.topic for f in result["findings"]], ["sleep"])
            self.assertIn("本次关注：睡眠", chat.call_args.args[1])
            self.assertNotIn("发现 2", chat.call_args.args[1])
            self.assertEqual(chat.call_count, 2)

    def test_step_direction_checked_against_paired_days_not_a_fixed_rule(self):
        more = "睡得短的日子，醒来当天的步数反而更多。"
        less = "睡得短的日子，醒来当天的步数反而更少。"
        for value, valid, invalid in [(9000, more, less), (1000, less, more), (3000, None, less)]:
            rows = self.nights + [row(d, "步", value if d in self.short else 3000) for d in self.dates]
            with self.subTest(value=value), patch.object(llm, "configured", return_value=True), patch.object(llm, "chat") as chat:
                for why in [invalid, valid or more]:
                    chat.return_value = (json.dumps({"finding": 1, "why": why, "question": ""}), {})
                    result = advisor.build(self.request, rows, Goals())
                    self.assertEqual(result["mock"], why != valid)
                    self.assertNotIn("deltas", result["findings"][0].model_dump())
                    if result["mock"]:
                        self.assertIn("方向", result["fallback_reason"])
                        self.assertEqual(result["text"], result["findings"][0].reading)
                self.assertEqual(chat.call_count, 2)

    def test_small_step_gap_stays_in_sleep_evidence_not_model_story(self):
        reply = {"finding": 1, "why": "睡得短的几晚，醒来当天的步数反而偏多。", "question": ""}
        clock = "只看时长很容易想到晚睡，但这些夜晚醒得更早，入睡并不晚。"
        for gap in (-999, 369, 999, 1000):
            rows = self.nights + [row(d, "步", 6000 + gap if d in self.short else 6000) for d in self.dates]
            facts = self.facts(rows)
            self.assertIn("醒来当天的步数", facts.findings[0].evidence[-1])
            self.assertFalse(advisor._interpret_finding({**reply, "why": clock}, facts)["mock"])
            if gap == 1000:
                self.assertFalse(advisor._interpret_finding(reply, facts)["mock"])
            else:
                with self.assertRaises(llm.ModelServiceError):
                    advisor._interpret_finding(reply, facts)
                trimmed = advisor._interpret_finding({**reply, "why": clock, "question": "醒来当天走路有什么不同？"}, facts)
                self.assertEqual((trimmed["text"], trimmed["suggestion"]), (clock, ""))

    def test_model_cannot_reverse_clocks_or_weekend_comparisons_in_either_field(self):
        sleep = self.facts(self.nights)
        why = "这些短睡的夜晚醒得更早，而非入睡更晚。"
        good = {"finding": 1, "why": why, "question": ""}
        self.assertFalse(advisor._interpret_finding(good, sleep)["mock"])
        with self.assertRaisesRegex(llm.ModelServiceError, "方向"):
            advisor._interpret_finding({**good, "why": "这些短睡的夜晚主要是入睡更晚了。"}, sleep)
        trimmed = advisor._interpret_finding({**good, "question": "醒来更晚的那些日子有何不同？"}, sleep)
        self.assertEqual((trimmed["text"], trimmed["suggestion"]), (why, ""))
        rows = []
        for d in self.dates:
            weekend = date.fromisoformat(d).weekday() >= 5
            rows.extend([row(d, "步", 4000 if weekend else 8000), row(d, "分钟", 70 if weekend else 50)])
        exercise = self.facts(rows)
        for text in ["周末走得更多，计时运动时间容易被忽略。", "周末步数更少，计时运动也更短。"]:
            with self.assertRaisesRegex(llm.ModelServiceError, "方向"):
                advisor._interpret_finding({**good, "why": text}, exercise)
        reply = {**good, "why": "周末的步数更少，但运动时长更长，只看走动会漏掉后者。"}
        self.assertFalse(advisor._interpret_finding(reply, exercise)["mock"])

    def test_luncheon_meat_does_not_set_or_override_a_meal_slot(self):
        self.assertEqual(advisor.meal_terms("午餐肉炒鸡蛋"), ("未标餐次", ("鸡蛋",)))
        self.assertEqual(advisor.meal_terms("晚餐 午餐肉炒鸡蛋"), ("晚餐", ("鸡蛋",)))
        self.assertEqual(advisor.meal_terms("午餐 午餐肉炒鸡蛋"), ("午餐", ("鸡蛋",)))

    def test_question_never_overrides_a_checked_explanation(self):
        why = "睡得短不一定是晚睡，这几晚反而醒得更早。"
        expected = self.facts(self.nights).findings
        for question in ("请先早点睡。", "醒得早吗？困吗？", "你睡前经常看手机吗？", "你是被闹钟叫醒的吗？",
                         "那几晚第二天白天的感受如何？", "服药了吗？", "你有几晚醒得早？" * 9):
            reply = {"finding": 1, "why": why, "question": question}
            with self.subTest(question=question), patch.object(llm, "configured", return_value=True), patch.object(
                    llm, "chat", return_value=(json.dumps(reply), {"total_tokens": 23})) as chat:
                result = advisor.build(self.request, self.nights, Goals())
                self.assertFalse(result["mock"])
                self.assertEqual((result["text"], result["suggestion"]), (why, ""))
                self.assertEqual(result["findings"], expected)
                self.assertEqual(result["total_tokens"], 23)
                chat.assert_called_once()

    def test_unsupported_explanations_keep_verified_evidence_without_retry(self):
        good = {"finding": 1, "why": "只看平均睡眠时长，容易忽略早醒集中出现的几晚。", "question": "那些清晨有什么共同之处？"}
        bad = [{"why": s} for s in ("你原来坐着的时间影响了睡眠。", "因为加班才会睡得更短。", "你有3晚没有睡好。",
                                  "晚餐换成米饭会让你睡得更久。", "睡前跑步让你感觉更好。", "周末运动时间有变化。",
                                  "每天早醒说明你需要治疗。", "睡得短的日子步数更少。")]
        bad += [{"question": None}, {"cross": 1}, {"observation": "替换本机结果"},
                {"why": "只看一个指标会忽略很多事情。", "question": "那几晚睡得如何？"}]
        expected = self.facts(self.nights).findings
        for update in [{}, *bad]:
            with self.subTest(update=update), patch.object(llm, "configured", return_value=True), patch.object(
                    llm, "chat", return_value=(json.dumps({**good, **update}), {"total_tokens": 17})) as chat:
                result = advisor.build(self.request, self.nights, Goals())
                self.assertEqual(result["mock"], bool(update))
                self.assertEqual(result["findings"], expected)
                self.assertEqual(result["text"], expected[0].reading if update else good["why"])
                self.assertEqual(result["suggestion"], "" if update else good["question"])
                self.assertEqual(result["total_tokens"], 17)
                chat.assert_called_once()

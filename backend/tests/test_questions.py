import json
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app import db, llm, main


BASE = "/api/interpret/question/"
MODEL = {"LLM_MODEL": "fixture", "LLM_BASE_URL": "https://fixture.example", "LLM_API_KEY": "test-only"}
SPLIT = {"split": "2026-01-16", "metrics": ["sleep", "bed", "wake", "short", "steps", "exercise"]}


def tool(name, **args):
    return {"type": "function", "function": {"name": name, "arguments": json.dumps(args)}}


class Questions(TestCase):
    def setUp(self):
        tmp = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", tmp / "test.sqlite"))
        self.config = MODEL.copy()
        self.enterContext(patch.object(llm, "_load_env", return_value=self.config))
        self.http = self.enterContext(patch.object(llm.httpx, "post"))
        self.client = self.enterContext(TestClient(main.app))
        self.input = {"question": "假设从一月十六日开始上早课，和之前的作息相比呢？", "topic": "sleep",
                      "date": "2026-01-28", "days": 28, "service_id": llm.public_config()["service_id"]}
        self.days = [date(2026, 1, n) for n in range(1, 29)]
        for d in self.days:
            early = d.day >= 16
            bed = str(d - timedelta(days=1)) + "T23:00:00"
            wake = str(d) + ("T04:30:00" if early else "T06:00:00")
            self.add(d, "sleep", "小时", 5.5 if early else 7, start_at=bed, end_at=wake, occurred_at=wake)
            self.add(d, "exercise", "步", 0 if d.day == 16 else 8000)
            if d.day < 19:
                self.add(d, "exercise", "分钟", 12)
            self.add(d, "diet", "kg", 67.3, kind="weight")

    def add(self, d, category, unit, value, **more):
        data = {"occurred_at": f"{d}T10:00:00", "note": "private-note", "unit": unit,
                "category": category, "value": value, **more}
        return main.create_record(main.RecordIn(**data))

    def respond(self, message, finish="stop", status=200):
        self.http.return_value = httpx.Response(status, request=httpx.Request("POST", MODEL["LLM_BASE_URL"]),
            json={"choices": [{"message": message, "finish_reason": finish}], "usage": {"total_tokens": 130},
                  "error": {"message": "do-not-show"}})

    def post(self, action, data, status=200):
        r = self.client.post(BASE + action, json=data)
        self.assertEqual(r.status_code, status, r.text[:350])
        return r.json()

    def preview(self, payload=None):
        payload = payload or self.input
        n = self.http.call_count
        result = self.post("preview", payload)
        self.assertEqual(self.http.call_count, n)
        return {**payload, "snapshot": result["snapshot"]}, result["message"]

    def plan(self, name="compare_periods", args=SPLIT, payload=None):
        request, message = self.preview(payload)
        self.respond({"tool_calls": [tool(name, **args)], "reasoning_content": "private-thought"}, "tool_calls")
        result = self.post("plan", request)
        body = self.http.call_args.kwargs["json"]
        self.assertEqual(body["messages"][1]["content"], message)
        self.assertNotIn("private-", str(result))
        self.assertNotIn("private-", str(body))
        self.assertNotIn("67.3", str(body))
        return result, {**request, "snapshot": result["snapshot"], "plan": result["plan"]}

    def test_question_selects_native_tool_then_separately_confirmed_aggregate_only(self):
        result, confirmation = self.plan()
        self.assertEqual(self.http.call_count, 1)
        tools = self.http.call_args.kwargs["json"]["tools"]
        self.assertIn("compare_periods", [t["function"]["name"] for t in tools])
        self.assertNotIn("weight", str(tools))
        self.assertEqual(result["groups"], ["2026-01-03 至 2026-01-15", "2026-01-16 至 2026-01-28"])
        sleep, bed, wake, short, steps, exercise = result["rows"]
        self.assertEqual([x["value"] for x in sleep["cells"]], ["7:00", "5:30"])
        self.assertEqual([sleep["change"], bed["change"], wake["change"]], ["-90 分", "持平", "早 90 分"])
        self.assertEqual(short["cells"][1]["value"], "13/13")
        self.assertEqual(steps["cells"][1]["samples"]["2026-01-16"], "0 步")
        self.assertEqual(len(exercise["cells"][1]["samples"]), 3)
        self.assertIsNone(exercise["change"])
        self.assertNotIn("计时运动", result["message"])
        self.assertNotIn("2026-01-18", result["message"])
        self.respond({"content": json.dumps({"text": "后段醒来更早，入睡时间持平，不能据此判断原因。", "references": ["wake", "bed"]})})
        answer = self.post("answer", confirmation)
        self.assertEqual(answer["references"], ["wake", "bed"])
        self.assertEqual(self.http.call_count, 2)
        body = self.http.call_args.kwargs["json"]
        self.assertNotIn("tools", body)
        self.assertEqual(body["messages"][1]["content"], result["message"])
        for term in ("samples", "private-note", "private-thought", "67.3", "test-only", "service_id", "snapshot"):
            self.assertNotIn(term, str(body))

    def test_refine_preserves_split_and_metrics_but_not_personal_words(self):
        result, _ = self.plan()
        follow = {**self.input, "previous": result["plan"], "question": "排除周末呢？"}
        weekdays, _ = self.plan("refine", {"weekdays_only": True}, follow)
        request = self.http.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertNotIn("早课", request)
        self.assertIn("上次条件", request)
        self.assertEqual(weekdays["plan"], {**result["plan"], "weekdays_only": True})
        for cell in weekdays["rows"][0]["cells"]:
            self.assertTrue(cell["samples"])
            self.assertTrue(all(date.fromisoformat(d).weekday() < 5 for d in cell["samples"]))
        weight, _ = self.plan("refine", {"metrics": ["weight", "wake"]},
                              {**self.input, "question": "加上体重呢？", "previous": weekdays["plan"]})
        self.assertTrue(weight["plan"]["weekdays_only"])
        self.assertIn("体重", weight["message"])
        self.assertEqual(weight["rows"][0]["cells"][0]["value"], "67.3")

    def followup(self, result):
        return {**self.input, "previous": result["plan"], "previous_id": result["context_id"], "question": "排除周末呢？"}

    def test_followup_compares_both_results_only_after_second_confirmation(self):
        with db.connect() as conn:
            for day in (17, 18, 24, 25):
                wake = f"2026-01-{day}T06:00:00"
                conn.execute("UPDATE records SET value=7, occurred_at=?, end_at=? WHERE category='sleep' AND substr(occurred_at,1,10)=?",
                             (wake, wake, wake[:10]))
        first, _ = self.plan()
        self.assertFalse(first["comparisons"])
        follow = self.followup(first)
        second, request = self.plan("refine", {"weekdays_only": True}, follow)
        planning = self.http.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertEqual(self.http.call_count, 2)
        for s in ("上轮汇总", "早课", "7:00", "5:58", "62 分", first["context_id"]):
            self.assertNotIn(s, planning)
        self.assertIn("上轮汇总（含周末", second["message"])
        self.assertIn("5:58（13 天）", second["message"])
        self.assertIn("5:30（9 天）", second["message"])
        phrase = "睡眠时长的差距从62分钟扩大到90分钟"
        self.assertEqual(second["comparisons"]["sleep"], phrase)
        self.assertEqual(second["comparisons"]["bed"], "入睡时间两轮均持平")
        self.assertNotIn("计时运动", second["message"])
        self.assertNotIn("delta", second["rows"][0])
        text = f"排除周末后，{phrase}。入睡持平，醒来更早。"
        self.respond({"content": json.dumps({"text": text, "references": ["sleep", "bed", "wake"]})})
        answer = self.post("answer", request)
        self.assertEqual(answer["text"], text)
        self.assertFalse(answer["partial"])
        delivered = self.http.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertEqual(delivered, second["message"])
        for s in ("早课", "2026-01-17", "private-note", first["context_id"], "samples", "67.3"):
            self.assertNotIn(s, delivered)
        third, _ = self.plan("refine", {"weekdays_only": False}, {**self.followup(second), "question": "把周末加回来呢？"})
        self.assertEqual(third["comparisons"]["sleep"], "睡眠时长的差距从90分钟缩小到62分钟")
        self.assertEqual(third["message"].count("上轮汇总"), 1)

    def test_followup_rejects_invented_or_wrongly_cited_comparisons(self):
        first, _ = self.plan()
        second, request = self.plan("refine", {"weekdays_only": True}, self.followup(first))
        phrase = second["comparisons"]["sleep"]
        self.assertEqual(phrase, "睡眠时长的差距仍是90分钟")
        for text, refs in [(phrase.replace("90", "19"), ["sleep"]), (phrase, ["wake"]),
                           (phrase + "，又少了30分钟。", ["sleep"]), (phrase + "，你的猜测是对的。", ["sleep"]),
                           (phrase + "，醒来更晚了。", ["sleep", "wake"]), ("醒来比之前更早了。", ["wake"])]:
            with self.subTest(text=text):
                self.respond({"content": json.dumps({"text": text, "references": refs})})
                self.post("answer", request, 400)

    def test_followup_keeps_only_the_supported_original_sentence_and_its_references(self):
        first, _ = self.plan()
        second, request = self.plan("refine", {"weekdays_only": True}, self.followup(first))
        sentence = f"排除周末后，{second['comparisons']['sleep']}，后段醒得更早是主要变化。"
        for extra in ("入睡时间只提前12分钟。", "很多人看到睡眠缩短容易先怪入睡晚。"):
            with self.subTest(extra=extra):
                self.respond({"content": json.dumps({"text": sentence + extra, "references": ["sleep", "wake", "bed"]})})
                answer = self.post("answer", request)
                self.assertEqual(answer["text"], sentence)
                self.assertTrue(answer["partial"])
                self.assertEqual(answer["references"], ["sleep", "wake"])
        self.assertEqual(self.http.call_count, 4)

    def test_comparison_may_follow_the_conclusion_but_must_match_facts(self):
        first, _ = self.plan()
        second, request = self.plan("refine", {"weekdays_only": True}, self.followup(first))
        phrase = second["comparisons"]["sleep"]
        self.check_reading(request, f"后段醒得更早。{phrase}。", ["sleep", "wake"])
        for text, refs in [(f"{phrase}，后段醒得更晚。入睡提前12分钟。", ["sleep", "wake", "bed"]),
                           (f"{phrase}。入睡提前12分钟。", ["wake", "bed"]),
                           (f"{phrase}。计时运动减少12分钟。", ["sleep", "exercise"]),
                           (f"{phrase}。{phrase}。", ["sleep"])]:
            with self.subTest(text=text):
                self.respond({"content": json.dumps({"text": text, "references": refs})})
                self.post("answer", request, 400)

    def test_independent_findings_survive_speculation_but_not_unsafe_content(self):
        _, request = self.plan()
        first = "从均值看，近期睡眠确实变短，醒得更早，入睡时间持平。"
        extra = "容易让人误以为睡得晚，但睡眠时长仍缩短。"
        refs = ["sleep", "bed", "wake"]
        self.respond({"content": json.dumps({"text": first + extra, "references": refs})})
        answer = self.post("answer", request)
        self.assertEqual(answer["text"], first)
        self.assertEqual(answer["references"], refs)
        self.assertTrue(answer["partial"])
        for text in ("我来看看这份记录。" + extra, "睡眠确实变长，醒得更早。" + extra,
                     first + "请服药治疗。",
                     first + "请看https://example.org。"):
            with self.subTest(text=text):
                self.respond({"content": json.dumps({"text": text, "references": refs})})
                self.post("answer", request, 400)

        self.respond({"content": json.dumps({"text": first + "入睡晚了5分钟。还有很多变化。", "references": refs})})
        kept = self.post("answer", request)
        self.assertTrue(kept["partial"])
        self.assertEqual(kept["text"], first)

    def test_timing_focus_survives_filter_and_keeps_verified_later_evidence(self):
        first, _ = self.plan("compare_short_sleep", {"metrics": ["bed", "wake"]})
        self.assertEqual(first["focus"], "sleep_timing")
        follow = {**self.followup(first), "previous_focus": first["focus"], "question": "排除周末后呢？"}
        result, request = self.plan("refine", {"weekdays_only": True, "metrics": ["bed"]}, follow)
        self.assertEqual(result["plan"]["metrics"], ["bed", "wake"])
        self.assertIn("上轮关注", result["message"])
        self.assertNotIn("早课", result["message"])
        self.assertIn("醒来时间的差别更大", result["timing"])
        self.check_reading(request, "排除周末后，主要是醒得更早。醒来提前1小时30分钟。入睡时间持平。", ["wake", "bed"])
        self.check_reading(request, "入睡时间的差别更大。", ["wake", "bed"], 400)
        self.check_reading(request, "醒来提前1小时31分钟。", ["wake"], 400)
        self.check_reading(request, "短睡组平均04:30醒来。入睡持平。", ["bed", "wake"])
        self.check_reading(request, "短睡组平均06:00醒来。", ["wake"], 400)
        self.respond({"content": json.dumps({"text":"醒来更早。入睡推迟30分钟。醒来提前90分钟。", "references":["bed","wake"]})})
        kept = self.post("answer", request)
        self.assertEqual(kept["text"], "醒来更早。醒来提前90分钟。")
        self.assertEqual(kept["references"], ["wake"])
        self.assertTrue(kept["partial"])

    def test_timing_follows_values_not_row_order(self):
        with db.connect() as conn:
            conn.execute("UPDATE records SET value=4.5, "
                         "start_at=substr(occurred_at,1,10)||'T01:30:00',end_at=substr(occurred_at,1,10)||'T06:00:00', "
                         "occurred_at=substr(occurred_at,1,10)||'T06:00:00' WHERE category='sleep' AND occurred_at >= '2026-01-16'")
        result, _ = self.plan("compare_short_sleep", {"metrics":["wake", "bed"]})
        self.assertIn("入睡时间的差别更大", result["timing"])

    def test_early_bedtime_is_not_shorter_sleep_and_clock_magnitudes_must_match(self):
        with db.connect() as conn:
            conn.execute("UPDATE records SET start_at=substr(start_at,1,10)||'T22:45:00', value=5.75 "
                         "WHERE category='sleep' AND occurred_at >= '2026-01-16'")
        _, request = self.plan()
        self.check_reading(request, "从1月16日开始，你平均少睡75分钟。入睡仅提前15分钟，但醒来提前了90分钟。",
                           ["sleep", "bed", "wake"])
        self.check_reading(request, "主要变化是醒来提前了90分钟，而入睡只提前了15分钟。", ["bed", "wake"])
        self.check_reading(request, "入睡提前90分钟，而醒来仅提前15分钟。", ["bed", "wake"], 400)
        text = "后段睡得更早，醒来提前的幅度明显大于入睡提前。"
        for reading, status in [(text, 200), (text.replace("更早", "更晚"), 400), (text.replace("大于", "小于"), 400)]:
            with self.subTest(reading=reading):
                self.respond({"content": json.dumps({"text": reading, "references": ["bed", "wake"]})})
                result = self.post("answer", request, status)
                if status == 200:
                    self.assertEqual(result["text"], text)
                    self.assertFalse(result["partial"])

    def test_followup_does_not_forward_dropped_weight_or_unrelated_groups(self):
        first, _ = self.plan("compare_periods", {**SPLIT, "metrics": ["weight", "sleep"]}, {**self.input, "question": "看体重和睡眠"})
        follow = self.followup(first)
        second, _ = self.plan("refine", {"weekdays_only": True, "metrics": ["sleep", "bed"]}, follow)
        self.assertEqual(set(second["comparisons"]), {"sleep"})
        self.assertNotIn("体重", second["message"])
        self.assertNotIn("67.3", second["message"])
        for tool_name, args in [("refine", {"metrics": ["sleep"]}), ("refine", {"metrics": ["bed"], "weekdays_only": True}),
                                ("compare_periods", {"metrics": ["sleep"], "split": "2026-01-14", "weekdays_only": True}),
                                ("summarize", {"metrics": ["sleep"], "weekdays_only": True})]:
            result, _ = self.plan(tool_name, args, follow)
            self.assertFalse(result["comparisons"])
            self.assertNotIn("上轮汇总", result["message"])

    def test_followup_insufficient_weekdays_and_changed_median_stay_separate(self):
        first, _ = self.plan("compare_periods", {"metrics": ["sleep"], "split": "2026-01-06"})
        self.assertTrue(first["message"])
        second, _ = self.plan("refine", {"weekdays_only": True}, self.followup(first))
        self.assertFalse(second["comparisons"])
        self.assertFalse(second["message"])
        for d in self.days:
            if d.weekday() >= 5:
                self.add(d, "exercise", "步", 10000)
            self.add(d, "exercise", "步", d.day)
        levels, _ = self.plan("compare_levels", {"metrics": ["wake"], "by": "steps"})
        filtered, _ = self.plan("refine", {"weekdays_only": True}, self.followup(levels))
        self.assertTrue(filtered["message"])
        self.assertNotEqual(levels["groups"], filtered["groups"])
        self.assertFalse(filtered["comparisons"])

    def test_followup_checks_context_and_snapshot_before_sending(self):
        first, _ = self.plan()
        follow = self.followup(first)
        self.post("preview", {**follow, "previous_id": "0" * 64}, 422)
        self.post("preview", {**follow, "previous": {**first["plan"], "metrics": ["sleep"]}}, 422)
        self.assertEqual(self.http.call_count, 1)
        _, request = self.plan("refine", {"weekdays_only": True}, follow)
        self.post("answer", {**request, "previous_id": None}, 409)
        self.add(self.days[3], "exercise", "步", 123)
        self.post("preview", follow, 422)
        self.post("answer", request, 422)
        self.assertEqual(self.http.call_count, 2)

    def test_followup_mean_does_not_claim_a_period_gap(self):
        first, _ = self.plan("summarize", {"metrics": ["sleep", "bed", "steps"]})
        second, _ = self.plan("refine", {"weekdays_only": True}, self.followup(first))
        self.assertIn("平均睡眠时长", second["comparisons"]["sleep"])
        self.assertNotIn("差距", second["comparisons"]["sleep"])
        self.assertEqual(second["comparisons"]["bed"], "入睡时间仍为23:00")

    def test_tiny_weekday_groups_keep_counts_but_never_send_them(self):
        result, request = self.plan("compare_weekdays", {"metrics": ["short"], "recent_days": 14, "weekdays": [2, 4]})
        self.assertEqual(result["groups"], ["其余日期", "周二、周四"])
        cell = result["rows"][0]["cells"][1]
        self.assertEqual(cell["value"], "3/4")
        self.assertEqual(len(cell["samples"]), 4)
        self.assertFalse(result["message"])
        self.post("answer", request, 422)
        self.assertEqual(self.http.call_count, 1)

    def test_summary_uses_daily_totals_last_weight_and_meals_without_calories(self):
        for d in self.days:
            self.add(d, "diet", "kg", 65.12, kind="weight", occurred_at=f"{d}T22:30:00")
            self.add(d, "diet", "kcal", None)
            self.add(d, "diet", "kcal", 100)
            self.add(d, "diet", "kcal", 210)
        result, _ = self.plan("summarize", {"metrics": ["diet", "meals", "weight"]},
                              {**self.input, "question": "体重和饮食呢？"})
        self.assertEqual([row["cells"][0]["value"] for row in result["rows"]], ["310", "3", "65.12"])
        self.assertTrue(all(r["change"] is None for r in result["rows"]))

    def test_short_nights_and_levels_align_with_same_day_not_next_day(self):
        result, _ = self.plan("compare_short_sleep", {"metrics": ["sleep", "steps"]})
        low, high = result["rows"][1]["cells"]
        self.assertEqual(len(low["samples"]), 15)
        self.assertEqual(high["samples"]["2026-01-16"], "0 步")
        by_sleep, _ = self.plan("compare_levels", {"by": "sleep", "metrics": ["steps"]})
        self.assertEqual(by_sleep["rows"][0]["cells"][0]["samples"]["2026-01-16"], "0 步")
        self.assertEqual(by_sleep["rows"][0]["cells"][1]["value"], "—")
        self.assertEqual(by_sleep["message"], "")

    def test_clock_straddles_midnight_net_sleep_kept_and_naps_excluded_from_rhythm(self):
        with db.connect() as conn:
            conn.execute("UPDATE records SET start_at=substr(occurred_at,1,10)||'T00:10:00', value=5 WHERE category='sleep' AND occurred_at LIKE '2026-01-01%'")
            conn.execute("UPDATE records SET start_at='2026-01-01T23:50:00', value=5.5 WHERE category='sleep' AND occurred_at LIKE '2026-01-02%'")
        self.add(self.days[2], "sleep", "小时", 1)
        result, _ = self.plan("summarize", {"end": "2026-01-03", "metrics": ["sleep", "bed", "short"]})
        sleep, bed, short = [r["cells"][0] for r in result["rows"]]
        self.assertEqual(sleep["samples"]["2026-01-03"], "8 小时")
        self.assertEqual(sleep["samples"]["2026-01-01"], "5 小时")
        self.assertEqual(bed["value"], "00:00")
        self.assertEqual(short["value"], "2/2")

    def test_stale_plan_or_changed_service_never_leaks_stats(self):
        result, request = self.plan()
        self.post("answer", {**request, "plan": {**result["plan"], "metrics": ["weight"]}}, 409)
        self.post("answer", {**request, "question": "换个问题"}, 409)
        self.config["LLM_MODEL"] = "changed"
        self.post("answer", request, 409)
        self.config.update(MODEL)
        self.add(self.days[0], "exercise", "步", 50)
        self.post("answer", request, 409)
        self.assertEqual(self.http.call_count, 1)

    def test_changed_input_and_unrelated_dates_do_not_send_question(self):
        request, _ = self.preview()
        self.post("plan", {**request, "topic": "diet"}, 409)
        self.post("plan", {**request, "days": 27}, 409)
        self.post("plan", {**request, "snapshot": "0" * 64}, 409)
        self.config["LLM_MODEL"] = "different"
        self.post("plan", request, 409)
        self.http.assert_not_called()

    def test_missing_or_invalid_scope_never_calls_model(self):
        for change in ({"date": "2025-04-01"}, {"date": "2026-02-30"}, {"days": 93}, {"question": "  "},
                       {"question": "a" * 301}, {"date": "9999-12-31"}, {"previous": {"mode": "sql"}}):
            self.post("preview", {**self.input, **change}, 422)
        self.http.assert_not_called()

    def test_unsafe_or_unavailable_tool_never_executes_or_retries(self):
        request, _ = self.preview()
        calls = [[], [tool("read_sql", query="sensitive")], [tool("refine")], [tool("summarize", metrics=["weight"])],
                 [tool("summarize", metrics=["notes"])], [tool("summarize", metrics=["wake"], start="2025-01-01")],
                 [tool("summarize", metrics=["wake"], recent_days=True)], [tool("summarize", metrics=["bed"], sql="secret")],
                 [tool("compare_periods", metrics=["bed"], split="2026-01-01")], [tool("summarize"), tool("summarize")],
                 [tool("compare_weekdays", metrics=["bed"], weekdays=[8])], [tool("summarize", metrics=["steps", "steps"])]]
        for collection in calls:
            self.respond({"content": "private-text", "tool_calls": collection})
            result = self.post("plan", request, 400)
            self.assertNotIn("private-text", str(result))
        self.assertEqual(self.http.call_count, len(calls))
        self.respond({"tool_calls": [tool("clarify")]})
        self.assertEqual(self.post("plan", request)["conversation"], "clarification")

    def test_general_advice_and_clarification_need_no_statistics(self):
        request, _ = self.preview({**self.input, "question": "睡前我能做些什么？"})
        text = "可以先把屏幕收起来，调暗卧室灯光。"
        for message in ({"tool_calls": [tool("reply", text=text)]}, {"content": text}):
            self.respond(message)
            result = self.post("plan", request)
            self.assertEqual(result["reply"], text)
            self.assertEqual(result["source"], "model")
            self.assertNotIn("rows", result)
        self.respond({"tool_calls": [tool("clarify", question="你是想看醒来时间还是睡眠时长？")]})
        self.assertIn("醒来时间", self.post("plan", request)["reply"])
        self.respond({"content": "你的记录显示你昨晚只睡了2小时。"})
        self.assertEqual(self.post("plan", request)["source"], "local")
        self.assertEqual(self.http.call_count, 4)

    def test_explanations_use_one_plain_reply_without_sending_night_details(self):
        for question in ("这几天为什么会起的这么早 我应该是自然醒的，白天也没啥事呀", "那我该怎么办？", "最近早醒正常吗？"):
            request, _ = self.preview({**self.input, "short_sleep_context": True, "question": question})
            text = "如果白天精神还好，可以先观察。\n\n**试试看**：你每天可以用1分钟记下醒后的感受。"
            self.respond({"content": text})
            result = self.post("plan", request)
            self.assertEqual(result["reply"], text)
            self.assertEqual(result["source"], "model")
            body = self.http.call_args.kwargs["json"]
            self.assertNotIn("tools", body)
            self.assertIn("逐晚明细", body["messages"][1]["content"])
            for private in ("04:30", "private-note", "2026-01-16", "67.3"):
                self.assertNotIn(private, str(body))
        self.assertEqual(self.http.call_count, 3)
        self.plan(payload={**self.input, "question": "先对比前后醒来时间，再解释为什么"})

    def test_immediate_concerns_do_not_require_a_query_or_model_call(self):
        for question, term in [("那很糟糕了，我该怎么办，我是不是要死了", "身体不舒服"),
                               ("我现在呼吸困难", "急救"), ("我不想活了", "安全吗")]:
            request, _ = self.preview({**self.input, "question": question})
            result = self.post("plan", request)
            self.assertFalse(result["requested"])
            self.assertEqual(result["source"], "local")
            self.assertIn(term, result["reply"])
        self.http.assert_not_called()

    def test_incompatible_or_incomplete_responses_are_sanitized(self):
        request, _ = self.preview()
        self.respond({}, status=400)
        message = self.post("plan", request, 400)["detail"]
        self.assertIn("工具", message)
        self.assertNotIn("do-not-show", message)
        self.respond({"tool_calls": [tool("summarize", metrics=["steps"])]}, finish="length")
        self.post("plan", request, 400)
        self.assertEqual(self.http.call_count, 2)

    def test_answer_cannot_reference_sparse_or_unknown_data_invent_numbers_or_reverse_direction(self):
        _, request = self.plan()
        for text, refs in [("醒来时间比之前更早。", ["weight"]), ("计时运动时间更短。", ["exercise"]),
                           ("醒来时间提前了九十分钟。", ["wake"]), ("醒来更晚，所以要早睡。", ["wake"]),
                           ("早课导致醒来更早。", ["wake"]), ("后段入睡推迟。", ["bed"]),
                           ("醒来更早，体重下降。", ["wake"]), ("醒来时间提前了45分钟。", ["wake"])]:
            self.respond({"content": json.dumps({"text": text, "references": refs})})
            self.post("answer", request, 400)

    def check_reading(self, request, text, refs, status=200):
        self.respond({"content": json.dumps({"text": text, "references": refs})})
        result = self.post("answer", request, status)
        if status == 200:
            self.assertEqual(result["text"], text)
            self.assertFalse(result["partial"])

    def test_numeric_date_must_be_the_split_or_the_exact_window(self):
        _, request = self.plan()
        for start in ("从1月16日开始", "自2026年01月16日起", "2026-01-16以来", "1月3日至1月28日，"):
            with self.subTest(start=start):
                self.check_reading(request, f"是的，{start}你平均睡得更少了。入睡持平，醒得更早。", ["sleep", "bed", "wake"])
        for bad in ("从1月3日开始", "从1月15日开始", "从2025年1月16日开始", "从1月16日开始持续16天",
                    "1月3日至1月27日，", "1月16日当天", "从一月十五日开始"):
            with self.subTest(bad=bad):
                self.check_reading(request, bad + "睡眠时长缩短。", ["sleep"], 400)

    def test_numeric_deltas_require_correct_metric_direction_units_and_citation(self):
        _, request = self.plan()
        self.check_reading(request, "从1月16日开始，平均少睡了90分钟。醒来时间提前90分钟，入睡时间持平。", ["sleep", "wake", "bed"])
        self.check_reading(request, "后段睡眠时长缩短90分钟，步数减少615步。", ["sleep", "steps"])
        self.check_reading(request, "短睡占比增加100个百分点。", ["short"])
        for bad in ("入睡提前90分钟", "醒来提前13分钟", "醒来推迟90分钟", "醒来提前90小时", "入睡提前0分钟",
                    "前段比后段醒来提前90分钟", "醒来提前90分钟以上", "醒来提前190分钟", "醒来时间为04:30",
                    "平均多睡90分钟", "平均少睡90分钟，另少睡了30分钟", "醒来提前90分钟，说明失眠"):
            with self.subTest(bad=bad):
                self.check_reading(request, bad + "。", ["sleep", "bed", "wake"], 400)
        self.check_reading(request, "醒来提前90分钟。", ["sleep"], 400)
        self.check_reading(request, "短睡占比增加100%。", ["short"], 400)
        self.check_reading(request, "短睡占比增加五十个百分点。", ["short"], 400)

    def test_numeric_endpoints_cannot_switch_periods_or_mistake_duration_for_clock(self):
        _, request = self.plan()
        self.check_reading(request, "睡眠时长从7小时0分变为5小时30分。醒来时间从06:00变为04:30。", ["sleep", "wake"])
        self.check_reading(request, "前段平均入睡时间为23:00，后段平均醒来时间为04:30。", ["bed", "wake"])
        for text in ("睡眠时长从5:30变为7:00。", "醒来时间从7:00变为5:30。", "前段醒来时间为04:30。",
                     "后段睡眠时长为04:30。", "后段前段醒来时间为06:00。", "醒来时间从06:00变为04:30，变化了13分钟。"):
            with self.subTest(text=text):
                self.check_reading(request, text, ["sleep", "wake"], 400)

    def test_summary_reading_can_explain_without_repeating_numbers(self):
        _, request = self.plan("summarize", {"metrics": ["sleep", "bed", "wake", "short"]})
        self.check_reading(request, "平均睡眠时长不一定能代表每一晚的情况。可以回看短睡那几晚的记录。", ["sleep", "short"])
        self.check_reading(request, "你平均睡了6小时18分钟，平均入睡时间为23:00。28晚里有13晚不足6小时。", ["sleep", "bed", "short"])
        for text in ("你平均睡了8小时18分钟。", "28晚里有14晚不足6小时。", "睡眠越来越少。", "醒来更早。", "睡眠时长缩短了。"):
            self.check_reading(request, text, ["sleep", "wake", "short"], 400)

    def test_bad_first_claim_does_not_hide_independent_facts_and_advice(self):
        _, request = self.plan()
        for bad in ("入睡提前999分钟。", "你的猜测是对的，醒来更早。"):
            good = "入睡时间持平。可以回看睡前的安排。"
            self.respond({"content": json.dumps({"text": bad + good, "references": ["bed", "wake"]})})
            result = self.post("answer", request)
            self.assertEqual(result["text"], good)
            self.assertEqual(result["references"], ["bed"])
            self.assertTrue(result["partial"])

    def test_numeric_single_period_checks_values_without_inventing_changes(self):
        for d in self.days:
            self.add(d, "diet", "kcal", 1440)
        _, request = self.plan("summarize", {"metrics": ["diet", "weight", "meals"]}, {**self.input, "question": "体重与饮食？"})
        self.check_reading(request, "平均体重为67.3公斤，日均已记热量为1,440千卡，平均饮食记录为1条。", ["weight", "diet", "meals"])
        for text in ("平均体重为67.4公斤。", "平均体重为67.3斤。", "平均体重减少67.3公斤。", "平均饮食记录为28条。",
                     "日均已记热量为1440公斤。", "日均热量为三千卡。", "平均体重为67.3公斤，实际为70公斤。"):
            with self.subTest(text=text):
                self.check_reading(request, text, ["weight", "diet", "meals"], 400)

    def test_numeric_followup_cannot_use_previous_delta_as_the_current_result(self):
        with db.connect() as conn:
            for day in (17, 18, 24, 25):
                wake = f"2026-01-{day}T06:00:00"
                conn.execute("UPDATE records SET value=7, occurred_at=?, end_at=? WHERE category='sleep' AND substr(occurred_at,1,10)=?",
                             (wake, wake, wake[:10]))
        first, _ = self.plan()
        second, request = self.plan("refine", {"weekdays_only": True}, self.followup(first))
        sentence = f"排除周末后，{second['comparisons']['sleep']}。"
        self.check_reading(request, sentence + "本轮醒来提前了90分钟，入睡持平。", ["sleep", "wake", "bed"])
        self.assertNotIn("previous_delta", second["rows"][2])
        self.check_reading(request, sentence + "醒来提前的幅度也从62分钟扩大到90分钟，入睡持平。", ["sleep", "wake", "bed"])
        self.check_reading(request, sentence + "醒来时间的差距从62分钟扩大到90分钟。", ["sleep", "wake"])
        for wrong in ("醒来推迟的幅度从62分钟扩大到90分钟", "醒来提前的幅度从90分钟扩大到62分钟",
                      "醒来提前的幅度从62分钟缩小到90分钟", "醒来提前的幅度从62分钟扩大到91分钟",
                      "入睡提前的幅度从62分钟扩大到90分钟"):
            with self.subTest(wrong=wrong):
                self.respond({"content": json.dumps({"text": sentence + wrong + "。", "references": ["sleep", "wake", "bed"]})})
                kept = self.post("answer", request)
                self.assertEqual(kept["text"], sentence)
                self.assertTrue(kept["partial"])
                self.assertEqual(kept["references"], ["sleep"])

        self.respond({"content": json.dumps({"text": sentence + "本轮醒来提前了62分钟。", "references": ["sleep", "wake"]})})
        answer = self.post("answer", request)
        self.assertEqual(answer["text"], sentence)
        self.assertTrue(answer["partial"])
        self.assertEqual(answer["references"], ["sleep"])
        self.check_reading(request, sentence[:-1] + "，醒来提前62分钟。", ["sleep", "wake"], 400)

    def test_short_sleep_can_be_the_group_not_a_repeated_outcome(self):
        result, request = self.plan("compare_short_sleep", {"metrics": ["short", "bed", "wake"]})
        self.assertEqual(result["plan"]["metrics"], ["bed", "wake"])
        self.respond({"content": json.dumps({"text": "短睡组醒来更早，入睡时间持平。", "references": ["bed", "wake"]})})
        self.assertIn("更早", self.post("answer", request)["text"])
        self.respond({"content": json.dumps({"text": "短睡组醒来更早，入睡推迟。", "references": ["wake"]})})
        self.post("answer", request, 400)

    def test_short_night_label_is_not_a_duration_claim(self):
        _, request = self.plan("compare_short_sleep", {"metrics": ["bed", "wake"]})
        text = "睡得短的那几晚，醒来更早，入睡时间持平。"
        self.respond({"content": json.dumps({"text": text, "references": ["bed", "wake"]})})
        self.assertEqual(self.post("answer", request)["text"], text)

    def test_short_sleep_bucket_and_private_rejection_reason(self):
        _, request = self.plan("compare_short_sleep", {"metrics": ["bed", "wake"]})
        self.check_reading(request, "睡眠不足6小时的那几晚，醒来提前90分钟。", ["wake"])
        self.assertIn("短睡组", self.http.call_args.kwargs["json"]["messages"][0]["content"])
        for text, stage in [("不足5小时的几晚，醒来提前90分钟。", "claim"),
                            ("不足6小时的几晚，醒来推迟90分钟。", "claim"),
                            ("醒来提前90分钟，导致失眠。", "scope")]:
            self.respond({"content": json.dumps({"text": text, "references": ["wake"]})})
            r = self.client.post(BASE + "answer", json=request)
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.headers["X-Answer-Rejected"], stage)
            self.assertNotIn(text, r.text)
        self.respond({"content": "not-json"})
        self.assertEqual(self.client.post(BASE + "answer", json=request).headers["X-Answer-Rejected"], "format")
        changed = self.client.post(BASE + "answer", json={**request, "question": "改了问题"})
        self.assertEqual(changed.status_code, 409)
        self.assertNotIn("X-Answer-Rejected", changed.headers)

    def test_short_night_label_does_not_hide_contradictions(self):
        _, request = self.plan("compare_short_sleep", {"metrics": ["bed", "wake"]})
        for text in ("短睡组醒来时间持平，入睡也持平。", "睡得短的那几晚，醒来更晚，入睡时间持平。",
                     "短睡组的睡眠时长更长，醒来更早。"):
            with self.subTest(text=text):
                self.respond({"content": json.dumps({"text": text, "references": ["bed", "wake"]})})
                self.post("answer", request, 400)

    def test_explicit_all_dates_and_positive_level_comparison(self):
        result, _ = self.plan("compare_periods", {**SPLIT, "equal": False})
        self.assertEqual(result["plan"]["start"], "2026-01-01")
        self.assertEqual(result["rows"][3]["change"], "+100.0 个百分点")
        for d in self.days:
            self.add(d, "exercise", "步", d.day * 100)
        levels, _ = self.plan("compare_levels", {"by": "steps", "metrics": ["steps", "sleep"]})
        self.assertEqual(levels["plan"]["metrics"], ["sleep"])
        self.assertTrue(levels["rows"][0]["eligible"])
        self.assertTrue(levels["message"])
        self.assertTrue(all(len(c["samples"]) == 14 for c in levels["rows"][0]["cells"]))

    def test_short_connection_probe_keeps_its_original_semantics(self):
        self.respond({"content": "", "reasoning_content": "private-thought"}, finish="length")
        state, _ = llm.check_connection()
        self.assertEqual(state, "connected")
        self.assertNotIn("tools", self.http.call_args.kwargs["json"])

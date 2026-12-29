"""Regression tests for date/unit aggregation and CSV import parsing."""
import json
import unittest
from datetime import date
from io import BytesIO
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import zipfile

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import advisor, apple_health, db, importer, llm, main, mock, stats
from app.schemas import Goals, InterpretIn, Record


def record(*, category="exercise", occurred_at="2026-11-21T12:00:00", value=1,
           unit="分钟", start_at=None, end_at=None, note=""):
    return Record(
        id=f"{occurred_at}-{unit}-{value}-{note}", category=category,
        occurred_at=occurred_at, value=value, unit=unit, source="manual",
        note=note, created_at="2026-11-21T12:00:00", estimated=False,
        kind=None, start_at=start_at, end_at=end_at,
    )


class TrendTests(unittest.TestCase):
    def test_different_units_are_separate_and_missing_days_stay_missing(self):
        result = stats.trend([
            record(occurred_at="2026-11-20T08:00:00", value=30),
            record(occurred_at="2026-11-20T09:00:00", value=2400, unit="步"),
        ], 3, date(2026, 11, 21), "分钟")
        self.assertEqual(result["unit"], "分钟")
        self.assertEqual(result["total"], 30)
        self.assertEqual(result["recorded_days"], 1)
        self.assertEqual(result["missing"], ["2026-11-19", "2026-11-21"])
        self.assertEqual(result["other_units"], [{"unit": "步", "total": 2400}])

    def test_text_only_day_is_not_a_measured_zero(self):
        result = stats.trend([
            record(occurred_at="2026-11-20T08:00:00", value=None, note="步行"),
            record(value=0),
        ], 2, date(2026, 11, 21), "分钟")
        self.assertEqual(result["all_recorded_days"], 2)
        self.assertEqual(result["recorded_days"], 1)
        self.assertEqual(result["missing"], ["2026-11-20"])
        self.assertEqual(result["days"][1]["count"], 1)

    def test_mixed_exercise_counts_each_date_once_and_keeps_minutes_separate(self):
        steps = [record(occurred_at=f"2026-11-{day}T08:00:00", value=6000, unit="步") for day in range(16, 22)]
        end = date(2026, 11, 21)
        self.assertEqual(stats.trend([], 7, end, "分钟")["all_recorded_days"], 0)
        self.assertEqual(stats.trend(steps, 7, end, "分钟")["all_recorded_days"], 6)
        mixed = stats.trend([*steps, record(value=30)], 7, end, "分钟")
        self.assertEqual(mixed["all_recorded_days"], 6)
        self.assertEqual(mixed["recorded_days"], 1)
        self.assertEqual(mixed["total"], 30)
        self.assertEqual(mixed["other_units"], [{"unit": "步", "total": 36000}])
        summary = advisor._facts(InterpretIn(category="exercise", date=str(end)), [*steps, record(value=30)], Goals())
        facts = "\n".join(summary.statistics)
        self.assertIn("6/7 天有运动记录", facts)
        self.assertIn("36000", facts)

    def test_uses_most_common_unit_when_default_unit_absent(self):
        result = stats.trend([
            record(value=3000, unit="步"), record(value=12, unit="步"),
            record(value=20, unit="公里"),
        ], 1, date(2026, 11, 21), "分钟")
        self.assertEqual(result["unit"], "步")
        self.assertEqual(result["total"], 3012)
        self.assertEqual(result["other_units"], [{"unit": "公里", "total": 20}])

    def test_sleep_duration_and_rhythm_cross_midnight(self):
        self.assertEqual(stats.duration_hours("2026-11-20T23:40:00", "2026-11-21T07:10:00"), 7.5)
        rhythm = stats.sleep_rhythm([record(
            category="sleep", unit="小时", start_at="2026-11-20T23:40:00",
            end_at="2026-11-21T07:10:00")])
        self.assertEqual(rhythm["avg_bedtime"], "23:40")
        self.assertEqual(rhythm["avg_wake"], "07:10")


class ImporterTests(unittest.TestCase):
    def test_bom_and_supported_chinese_category_parse(self):
        parsed = importer.parse("\ufeff日期时间,类别,数值,单位,说明\n2026-11-21 08:10,运动,3200,步,晨跑\n")
        self.assertEqual(parsed["errors"], [])
        self.assertEqual(parsed["rows"][0]["category"], "exercise")
        self.assertEqual(parsed["rows"][0]["unit"], "步")
        self.assertEqual(parsed["rows"][0]["note"], "晨跑")

    def test_reports_missing_headers_and_invalid_rows_with_line_numbers(self):
        missing = importer.parse("类别,数值\n运动,3\n")
        self.assertIn("缺列", missing["errors"][0]["reason"])
        bad = importer.parse(
            "日期时间,类别,数值,单位,说明\n"
            "not-a-date,睡眠,7,小时,\n"
            "2026-11-21 08:10,运动,abc,分钟,\n"
            "2026-11-21 08:10,其他,2,次,\n"
        )
        self.assertEqual([e["line"] for e in bad["errors"]], [2, 3, 4])
        self.assertEqual(bad["rows"], [])
    def test_header_aliases_normalize_case_and_whitespace_and_detect_collisions(self):
        aliases = importer.parse(
            " DATETIME , CATEGORY , AMOUNT , UNIT , DESCRIPTION \n"
            "2026-11-21 08:10, EXERCISE , 35 , minutes , Walk \n"
        )
        self.assertEqual(aliases["errors"], [])
        self.assertEqual(aliases["rows"][0]["category"], "exercise")
        self.assertEqual(aliases["rows"][0]["value"], 35)
        collision = importer.parse(
            "datetime,timestamp,category,value,unit,note\n"
            "2026-11-21 08:10,2026-11-21 08:10,diet,1,kcal,test\n"
        )
        self.assertIn("冲突", collision["errors"][0]["reason"])


class AppleHealthParserTests(unittest.TestCase):
    XML = b'''<?xml version="1.0"?><HealthData>
      <Record type="HKQuantityTypeIdentifierBodyMass" startDate="2026-11-20 07:00:00 +0800" endDate="2026-11-20 07:00:00 +0800" value="150" unit="lb"/>
      <Record type="HKQuantityTypeIdentifierStepCount" startDate="2026-11-20 08:00:00 +0800" endDate="2026-11-20 08:00:00 +0800" value="3200" unit="count"/>
      <Workout workoutActivityType="HKWorkoutActivityTypeRunning" startDate="2026-11-20 09:00:00 +0800" endDate="2026-11-20 09:30:00 +0800" duration="30" durationUnit="min"/>
      <Record type="HKCategoryTypeIdentifierSleepAnalysis" startDate="2026-11-19 23:00:00 +0800" endDate="2026-11-20 01:00:00 +0800" value="HKCategoryValueSleepAnalysisAsleepCore"/>
      <Record type="HKCategoryTypeIdentifierSleepAnalysis" startDate="2026-11-20 00:30:00 +0800" endDate="2026-11-20 03:00:00 +0800" value="HKCategoryValueSleepAnalysisAsleepREM"/>
      <Record type="HKCategoryTypeIdentifierSleepAnalysis" startDate="2026-11-20 03:00:00 +0800" endDate="2026-11-20 03:10:00 +0800" value="HKCategoryValueSleepAnalysisAwake"/>
      <Record type="HKQuantityTypeIdentifierHeartRate" startDate="2026-11-20 10:00:00 +0800" endDate="2026-11-20 10:00:00 +0800" value="70" unit="count/min"/>
    </HealthData>'''

    def test_maps_supported_types_merges_sleep_and_reports_ignored_types(self):
        parsed = apple_health.parse(self.XML, "export.xml")
        self.assertEqual(len(parsed["rows"]), 4)
        weight = next(row for row in parsed["rows"] if row["kind"] == "weight")
        self.assertAlmostEqual(weight["value"], 68.0388555, places=5)
        sleep = next(row for row in parsed["rows"] if row["category"] == "sleep")
        self.assertEqual(sleep["value"], 4.0)
        self.assertEqual(sleep["start_at"], "2026-11-19T23:00:00")
        self.assertEqual(parsed["ignored"]["HKQuantityTypeIdentifierHeartRate"], 1)

    def test_sleep_stages_cross_midnight_without_joining_nap_or_next_night(self):
        intervals = [("26 23:30", "27 06:30"), ("25 22:30", "25 23:30"), ("25 23:30", "26 06:30"),
                     ("26 13:00", "26 13:30"), ("26 22:30", "26 23:30"), ("26 00:15", "26 01:00")]
        xml = "<HealthData>" + "".join(
            f'<Record type="HKCategoryTypeIdentifierSleepAnalysis" value="HKCategoryValueSleepAnalysisAsleepCore" '
            f'startDate="2026-12-{start}:00 +0800" endDate="2026-12-{end}:00 +0800"/>'
            for start, end in intervals) + "</HealthData>"
        parsed = apple_health.parse(xml.encode(), "export.xml")
        self.assertEqual(parsed["errors"], [])
        self.assertEqual([(r["occurred_at"], r["value"]) for r in parsed["rows"]], [
            ("2026-12-26T06:30:00", 8), ("2026-12-26T13:30:00", .5), ("2026-12-27T06:30:00", 8)])

    def test_bounded_apple_internal_doctype_is_accepted_for_xml_and_zip(self):
        dtd_xml = (b"<!DOCTYPE HealthData [\n<!ELEMENT HealthData ANY>\n"
                   b"<!ELEMENT Record EMPTY>\n<!ATTLIST Record type CDATA #IMPLIED>\n]>\n"
                   + self.XML.split(b"?>", 1)[-1])
        self.assertEqual(len(apple_health.parse(dtd_xml, "health.xml")["rows"]), 4)
        archive = BytesIO()
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as zipped:
            zipped.writestr("apple_health_export/export.xml", dtd_xml)
        self.assertEqual(len(apple_health.parse(archive.getvalue(), "health.zip")["rows"]), 4)

    def test_rejects_entities_external_or_malformed_oversized_doctypes(self):
        dangerous = (
            b"<!DOCTYPE HealthData [<!ENTITY x 'bad'>]><HealthData/>",
            b"<!DOCTYPE HealthData [<!ENTITY % x SYSTEM 'file:///etc/passwd'>]><HealthData/>",
            b"<!DOCTYPE HealthData SYSTEM 'https://example.invalid/health.dtd'><HealthData/>",
            b"<!DOCTYPE HealthData [<!ELEMENT HealthData ANY><!NOTATION x SYSTEM 'x'>]><HealthData/>",
            b"<!DOCTYPE HealthData [<!ELEMENT HealthData ANY><HealthData/>",
        )
        for xml in dangerous:
            with self.subTest(xml=xml[:32]), self.assertRaises(apple_health.AppleHealthError):
                apple_health.parse(xml, "bad.xml")
        oversized = b"<!DOCTYPE HealthData [" + b" " * apple_health.MAX_APPLE_DOCTYPE + b"]><HealthData/>"
        with self.assertRaises(apple_health.AppleHealthError):
            apple_health.parse(oversized, "large-dtd.xml")

    def test_rejects_wrong_root_and_preserves_upload_limit(self):
        with self.assertRaises(apple_health.AppleHealthError):
            apple_health.parse(b"<NotHealthData/>", "bad.xml")
        with patch.object(apple_health, "UPLOAD_LIMIT", 4):
            with self.assertRaisesRegex(apple_health.AppleHealthError, "50 MB"):
                apple_health.parse(b"12345", "too-big.xml")


class AdviceTests(unittest.TestCase):
    def test_mock_never_adds_steps_to_minutes_or_applies_minutes_goal_to_steps(self):
        result = mock.build("exercise", [
            record(value=45, unit="分钟"),
            record(occurred_at="2026-11-21T13:00:00", value=6000, unit="步"),
        ], Goals(target_exercise_minutes=60))
        self.assertIn("45 分钟", result["text"])
        self.assertIn("6000 步", result["text"])
        self.assertIn("还差 15 分钟", result["suggestion"])

        steps_only = mock.build("exercise", [record(value=6000, unit="步")], Goals(target_exercise_minutes=60))
        self.assertNotIn("目标", steps_only["suggestion"])
        self.assertNotIn("分钟", steps_only["text"])

    def test_zero_values_are_visible_and_empty_advice_does_not_claim_unobserved_facts(self):
        zero = record(category="diet", value=0, unit="kcal")
        self.assertIn("0 kcal", mock.build("diet", [zero])["basis"][0])
        basis = advisor._facts(InterpretIn(category="diet", date="2026-11-21"), [zero], Goals()).basis
        self.assertIn("0 kcal", basis[0])
        empty = mock.build("sleep", [])
        self.assertNotIn("右下角", empty["suggestion"])
        self.assertIn("所选日期还没有睡眠记录", empty["text"])

    def test_goals_reject_zero_and_negative_targets(self):
        for field in ("target_weight_kg", "target_sleep_hours", "target_exercise_minutes"):
            with self.subTest(field=field), self.assertRaises(ValidationError):
                Goals(**{field: 0})
            with self.subTest(field=field, value=-1), self.assertRaises(ValidationError):
                Goals(**{field: -1})

    def test_malformed_model_responses_fall_back_and_valid_json_is_accepted(self):
        request = InterpretIn(category="diet", date="2026-11-21")
        rows = [record(category="diet", unit="kcal")]
        for raw in ("not json", "[]", "null", '{"text": 4, "suggestion": "ok"}', '{"text": "", "suggestion": "ok"}'):
            with self.subTest(raw=raw), patch("app.advisor.llm.configured", return_value=True), patch(
                "app.advisor.llm.chat", return_value=(raw, {})
            ):
                self.assertTrue(advisor.build(request, rows, Goals())["mock"])

        reply = json.dumps({"priority": "diet", "points": {"diet": {
            "why": "  只有热量，不能判断搭配。  ", "action": "  下一餐若只有主食，可以加一份青菜。  "}},
            "alternative": "也可以用糙米替换一部分白米。", "review": "一周里尝试了几餐新搭配？"})
        with patch.object(llm, "configured", return_value=True), patch.object(
            llm, "chat", return_value=(f"```json\n{reply}\n```", {})
        ):
            result = advisor.build(request, rows, Goals())
        self.assertFalse(result["mock"])
        self.assertEqual(result["text"], "只有热量，不能判断搭配。")
        self.assertEqual(result["suggestion"], "下一餐若只有主食，可以加一份青菜。")
        self.assertIn("糙米", result["alternative"])


    def test_category_prompts_use_only_selected_facts_and_no_raw_notes(self):
        day = "2026-11-21"
        rows = [record(category="diet", unit="kcal", value=420, note="鸡蛋、牛奶、鸡蛋 private-note"),
                record(category="diet", unit="kcal", value=None, note="牛奶", occurred_at=day + "T19:30:00"),
                record(value=31), record(category="sleep", unit="小时", value=7.5)]
        for category, exclude in [("diet", ("睡眠", "运动")), ("sleep", ("饮食", "运动")), ("exercise", ("饮食", "睡眠"))]:
            with self.subTest(category=category), patch.object(llm, "configured", return_value=True), patch.object(
                llm, "chat", return_value=('{"text":"发现","suggestion":"建议"}', {})
            ) as chat:
                result = advisor.build(InterpretIn(category=category, date=day), rows, Goals())
                system, prompt = chat.call_args.args
                self.assertEqual(prompt, "\n".join(result["statistics"]))
                for token in (*exclude, "private-note", "2026-11-21 ·"):
                    self.assertNotIn(token, system + prompt)
                if category == "diet":
                    for token in ("鸡蛋 1 天", "牛奶 1 天", "19:30", "1 条没有热量数值"):
                        self.assertIn(token, prompt)
                else:
                    self.assertNotIn("鸡蛋", prompt)

    def test_wrong_category_response_falls_back_without_another_request(self):
        raw = '{"text":"缺少运动和睡眠记录","suggestion":"请补充信息"}'
        with patch.object(llm, "configured", return_value=True), patch.object(llm, "chat", return_value=(raw, {})) as chat:
            result = advisor.build(InterpretIn(category="diet", date="2026-11-21"), [record(category="diet", unit="kcal")], Goals())
            self.assertTrue(result["mock"])
            self.assertNotIn("睡眠", result["text"])
            self.assertIn("范围", result["fallback_reason"])
            chat.assert_called_once()

    def test_full_period_and_midnight_sleep(self):
        request = InterpretIn(category="sleep", date="2026-12-26", days=90)
        rows = [record(category="sleep", unit="小时", value=hours, occurred_at=day + "T07:00:00",
                       start_at=bed, end_at=day + "T07:00:00")
                for day, hours, bed in [("2026-09-28", 7.17, "2026-09-27T23:50:00"),
                                        ("2026-11-10", 6.83, "2026-11-10T00:10:00"),
                                        ("2026-12-26", 5.5, "2026-12-26T01:30:00")]]
        facts = advisor._facts(request, rows, Goals(target_sleep_hours=7))
        text = "\n".join(facts.statistics)
        for term in ("09-28 至 10-27", "10-28 至 11-26", "11-27 至 12-26", "不足 6 小时 1 天",
                     "入睡时间跨度 100 分钟", "达到目标 7 小时：1/3 天"):
            self.assertIn(term, text)

    def test_overview_pairs_next_day_sleep_and_requires_enough_samples(self):
        request = InterpretIn(category="overview", date="2026-11-21", days=14)
        rows = []
        for i in range(10):
            rows.append(record(occurred_at=f"2026-11-{10+i}T12:00:00", unit="步", value=1000 if i%2 else 6000))
            rows.append(record(category="sleep", occurred_at=f"2026-11-{11+i}T07:00:00", unit="小时", value=6 if i%2 else 8))
        facts = advisor._facts(request, rows, Goals())
        self.assertIn("≤ 组 5 天均值 6 小时，> 组 5 天均值 8 小时", "\n".join(facts.statistics))
        self.assertIn("多睡约 120 分钟", "\n".join(facts.cross))
        self.assertEqual(len(facts.findings), 1)
        self.assertIn("120 分钟", facts.findings[0].title)
        self.assertIn("次日睡眠记录 8 小时", facts.findings[0].samples["2026-11-10"])
        sleep = advisor._facts(request.model_copy(update={"priority": "sleep"}), rows, Goals())
        self.assertIn("前一天 6000 步", sleep.findings[0].samples["2026-11-11"])
        reply = {"finding": 1, "why": "只看当天的步数，会漏掉随后那晚的睡眠差别。", "question": ""}
        with patch.object(llm, "configured", return_value=True), patch.object(llm, "chat") as chat:
            for number in (1, 0, 2, True, "1", [], None):
                with self.subTest(number=number):
                    chat.return_value = (json.dumps({**reply, "finding": number}), {})
                    result = advisor.build(request, rows, Goals())
                    self.assertEqual(result["mock"], type(number) is not int or number != 1)
                    self.assertEqual(result["observation"], facts.cross[0])
                    self.assertEqual(result["findings"], facts.findings)
                    self.assertEqual(set(result["others"]), {"sleep"})
            self.assertEqual(chat.call_count, 7)
            chat.reset_mock()
            sleep_only = request.model_copy(update={"priority": "sleep"})
            partial = advisor.build(sleep_only, rows[:-1], Goals())
            self.assertTrue(partial["mock"])
            self.assertFalse(partial["findings"])
            chat.assert_not_called()
        facts = advisor._facts(request, rows[:-1], Goals())
        self.assertIn("仅 9 对，暂不分组", "\n".join(facts.statistics))
        self.assertIn("近 7 天的日均步数", facts.findings[0].title)
        self.assertNotIn("计时运动与", "\n".join(facts.statistics))
        self.assertFalse(facts.cross)
        rows[0].value = 1000
        self.assertFalse(advisor._facts(request, rows, Goals()).cross)
        self.assertFalse(advisor._facts(request, rows, Goals()).findings)

    def test_goal_gap_separates_bedtime_and_wake_time_across_midnight(self):
        rows = []
        for i in range(1, 11):
            day = f"2026-11-{i + 1:02}"
            bed = day + "T00:05:00" if i <= 5 else f"2026-11-{i:02}T23:55:00"
            wake = day + ("T06:05:00" if i <= 5 else "T07:55:00")
            rows.append(record(category="sleep", occurred_at=wake, unit="小时", start_at=bed, end_at=wake,
                               value=6 if i <= 5 else 8))
        request = InterpretIn(category="sleep", date="2026-11-11", days=10)
        goal = Goals(target_sleep_hours=7)
        result = advisor.build(request, rows, goal, local_only=True)
        self.assertIn("平均 7 小时", result["evidence"][0])
        self.assertIn("5 天睡满了 7 小时", result["evidence"][0])
        self.assertIn("入睡晚约 10 分钟，醒来早约 110 分钟", result["evidence"][1])
        self.assertIn("如果", result["suggestion"])
        self.assertNotIn("达标", "".join(advisor.build(request, rows, Goals(), local_only=True)["evidence"]))
        for extra in [record(category="sleep", occurred_at=rows[0].occurred_at, unit="小时", value=1), None]:
            subset = rows + [extra] if extra else rows[:-1]
            self.assertNotIn("醒来早", "".join(advisor.build(request, subset, goal, local_only=True)["evidence"]))
        rows[0].value = 5
        self.assertNotIn("醒来早", "".join(advisor.build(request, rows, goal, local_only=True)["evidence"]))

    def test_diet_uses_explicit_meals_and_same_record_combinations_not_calorie_rankings(self):
        rows = [record(category="diet", unit="kcal", occurred_at=f"2026-11-{i:02}T08:00:00",
                       note="private-note 晚饭 " + dish, value=None if i == 4 else 600)
                for i, dish in enumerate(["番茄牛肉面"] * 3 + ["杂粮饭和青菜", "青菜、杂粮饭"], 1)]
        rows += [rows[0], record(category="diet", unit="kcal", occurred_at="2026-11-01T19:00:00", note="鸡蛋")]
        request = InterpretIn(category="diet", date="2026-11-10", days=10)
        result = advisor.build(request, rows, Goals(), local_only=True)
        text = "\n".join(result["statistics"])
        for term in ("明确标为晚餐 5 天", "番茄牛肉面 3 天", "杂粮饭＋青菜 2 天", "1 条没有热量数值", "未标餐次 1 天"):
            self.assertIn(term, text)
        for term in ("增加最多", "第 1 条", "早餐", "private-note", "番茄牛肉面＋鸡蛋"):
            self.assertNotIn(term, text)
        self.assertIn("晚餐选番茄牛肉面", result["suggestion"])
        self.assertIn("加一碟青菜", result["suggestion"])
        self.assertIn("杂粮饭、青菜", result["alternative"])
        self.assertIn("未标餐次：鸡蛋", result["basis"][0])

    def test_dinner_counts_distinct_days_across_side_dishes_and_excludes_breakfast(self):
        meals = ["番茄牛肉面、青菜"] * 3 + ["番茄牛肉面、鸡蛋"] * 3 + ["水饺"] * 4
        rows = [record(category="diet", unit="kcal", occurred_at=f"2026-11-{day:02}T18:00:00", note="晚饭 " + food)
                for day, food in enumerate(meals, 1)]
        rows += [record(category="diet", unit="kcal", occurred_at=f"2026-11-{day:02}T08:00:00", note="早饭 豆浆")
                 for day in range(1, 9)]
        req = InterpretIn(category="diet", date="2026-11-10", days=10)
        result = advisor.build(req, [*rows, rows[0]], Goals(), local_only=True)
        self.assertEqual(result["evidence"], ["10 天的晚餐记录中，有 6 天提到番茄牛肉面。"])
        self.assertIn("豆浆 8 天", "".join(result["statistics"]))

    def test_uncertain_food_is_not_inferred_from_time_calories_or_negative_notes(self):
        request = InterpretIn(category="diet", date="2026-11-21")
        for note in ["", "早餐和晚餐 鸡蛋", "牛奶过敏", "没吃牛肉", "今天没有吃鸡蛋", "计划买鸡肉"]:
            with self.subTest(note=note):
                result = advisor.build(request, [record(category="diet", unit="kcal", value=450, note=note)], Goals(), local_only=True)
                self.assertIn("未识别到具体食物", result["evidence"][0])
                self.assertIn("如果", result["suggestion"])
                self.assertNotIn("午餐", result["suggestion"])
        tea = record(category="diet", unit="kcal", value=None, note="奶茶")
        self.assertIn("如果饮料含糖", advisor.build(request, [tea], Goals(), local_only=True)["suggestion"])

    def test_diet_rejects_restatements_logging_wrong_food_and_unsafe_advice(self):
        request = InterpretIn(category="diet", date="2026-11-21")
        rows = [record(category="diet", unit="kcal", note="晚餐 番茄牛肉面")]
        point = {"why": "单看面名不清楚实际配菜。", "action": "下次选番茄牛肉面时，配菜少就加一碟青菜。"}
        reply = {"priority": "diet", "points": {"diet": point}, "review": "这周有几次给面加了配菜？",
                 "alternative": "也可以用杂粮饭和时蔬换换口味。"}
        bad = [{"points": {"diet": {**point, "action": action}}} for action in [
            "持续记录", "下次吃番茄牛肉面，备注是否加了青菜再分组。", "你吃番茄牛肉面比较多。",
            "番茄牛肉面的搭配较单一。", "下次鸡肉饭加一份青菜。", "吃番茄牛肉面时，加餐控制在 200 kcal。",
            "跳过晚餐，明天改吃番茄牛肉面。", "下次吃番茄牛肉面时，试试更好的搭配吧。", None, [], 7]]
        bad.extend([{"points": {"diet": {**point, "why": "你每天晚餐都吃番茄牛肉面。"}}},
                    {"priority": []}, {"points": {"diet": []}}, {"alternative": point["action"]},
                    {"review": "继续保持"}, {"review": "一周后按热量手动分组"},
                    {"points": {"diet": {**point, "why": "你连续 43 天只吃面。"}}},
                    {"points": {"diet": {**point, "why": point["action"]}}}])
        with patch.object(llm, "configured", return_value=True), patch.object(llm, "chat") as chat:
            for update in [{}, *bad]:
                with self.subTest(update=update):
                    chat.return_value = (json.dumps({**reply, **update}), {"model": "test"})
                    result = advisor.build(request, rows, Goals())
                    self.assertEqual(result["mock"], bool(update))
                    self.assertIn("青菜", result["suggestion"])
                    self.assertEqual(result["model"], "test")
            self.assertEqual(chat.call_count, len(bad) + 1)

    def test_actions_allow_concrete_alternatives_not_descriptions_of_existing_habits(self):
        for category, good, bad in [
            ("diet", "下次吃面时，让店家多给些青菜。", "牛肉面的搭配比较固定。"),
            ("diet", "不吃面时，试试杂粮饭、虾仁和青菜。", "牛肉面的搭配还有提升空间。"),
            ("diet", "下次吃面时，同时点一份清炒时蔬。", "下次吃面时，注意合理搭配。"),
            ("exercise", "起床后到小区步行一圈。", "你有步行的习惯。"),
            ("exercise", "饭后去小区里散散步。", "你步行的天数比较多。"),
            ("sleep", "临睡前把手机放到客厅。", "你的上床时间并不稳定。"),
            ("sleep", "睡前把刷短视频换成读几页纸质书。", "睡前阅读较少。"),
        ]:
            with self.subTest(category=category, good=good):
                self.assertEqual(advisor._action({"alternative": good}, "alternative", category), good)
                with self.assertRaises(llm.ModelServiceError):
                    advisor._action({"action": bad}, "action", category)

    def test_model_cites_local_comparisons_not_model_written_numbers(self):
        request = InterpretIn(category="exercise", date="2026-11-10", days=10)
        rows = [record(occurred_at=f"2026-11-{i:02}T10:00:00", unit=unit, value=value)
                for i in range(1, 11) for unit, value in [("分钟", 40 if i <= 5 else 70), ("步", 3500 if i <= 5 else 6000)]]
        goals = Goals(target_exercise_minutes=60)
        preview = advisor.build(request, rows, goals, local_only=True)
        self.assertIn("还差 20 分钟", preview["evidence"][0])
        reply = {"priority": "exercise", "points": {"exercise": {
            "why": "有些日子离自己设的 60 分钟目标还有差距。", "action": "午休后步行一小段，按体感调整。", "evidence": ["编造的数值"]}},
            "alternative": "不出门时，在室内做轻松拉伸。", "review": "这周有几天午休后能轻松走一段？"}
        with patch.object(llm, "configured", return_value=True), patch.object(llm, "chat", return_value=(json.dumps(reply), {})) as chat:
            result = advisor.build(request, rows, goals)
            self.assertFalse(result["mock"])
            self.assertEqual(result["review"], reply["review"])
            self.assertEqual(result["evidence"], preview["evidence"])
            self.assertIn("同日步数平均多约 2500 步", result["evidence"][1])
            self.assertIn(result["evidence"][0], chat.call_args.args[1])
            chat.return_value = (json.dumps(reply).replace("60 ", "90 "), {})
            self.assertTrue(advisor.build(request, rows, goals)["mock"])
            chat.return_value = (json.dumps({**reply, "review": "睡眠时长是否增加？"}), {})
            self.assertTrue(advisor.build(request, rows, goals)["mock"])

    def test_walk_by_time_counts_as_an_activity_but_walk_by_steps_does_not(self):
        steps = record(value=1200, unit="步", occurred_at="2026-11-20T09:00:00").model_copy(update={"kind": "walk"})
        timed = record(value=25, unit="分钟").model_copy(update={"kind": "walk"})
        request = InterpretIn(category="exercise", date="2026-11-21")
        result = advisor.build(request, [steps, timed], Goals(), local_only=True)
        self.assertIn("计时活动类型（按天去重）：步行 1 天", result["statistics"])
        self.assertIn("25 分钟", "".join(result["evidence"]))
        only_steps = advisor.build(request, [steps], Goals(), local_only=True)
        self.assertNotIn("计时活动类型", "".join(only_steps["statistics"]))

    def test_local_only_partial_coverage_steps_and_unavailable_priority(self):
        rows = [record(value=6200, unit="步", note="步行 private-note")]
        goals = Goals(target_exercise_minutes=60)
        request = InterpretIn(category="overview", date="2026-11-21", priority="sleep")
        with patch.object(llm, "configured", side_effect=AssertionError("unexpected credential read")), patch.object(llm, "chat") as chat:
            for local_only in (True, False):
                result = advisor.build(request, rows, goals, local_only=local_only)
                self.assertEqual(result["priority"], "exercise")
                self.assertFalse(result["others"])
                self.assertFalse(result["suggestion"])
                self.assertFalse(result["findings"])
                self.assertIn("6200 步", "".join(result["evidence"]))
                self.assertNotIn("60 分钟", "".join(result["statistics"]))
                self.assertIn("暂无睡眠", result["fallback_reason"])
            chat.assert_not_called()
        with patch.object(llm, "configured", return_value=False):
            result = advisor.build(InterpretIn(category="exercise", date="2026-11-21"), [record(value=60)], goals)
            self.assertTrue(result["mock"])
            self.assertIn("达到了", result["text"])
            self.assertIn("伸展", result["alternative"])

    def test_local_priority_uses_goal_gaps_and_selected_topic_guides_comparison(self):
        rows = []
        for i in range(10):
            day = f"2026-11-{10+i}T12:00:00"
            rows.extend([record(occurred_at=day, unit="步", value=1000 if i % 2 else 6000),
                         record(occurred_at=day, unit="分钟", value=35),
                         record(category="diet", occurred_at=day, unit="kcal", value=500, note="午饭 米饭"),
                         record(category="sleep", occurred_at=f"2026-11-{11+i}T07:00:00", unit="小时", value=8)])
        request = InterpretIn(category="overview", date="2026-11-21", days=14)
        goals = Goals(target_exercise_minutes=60, target_sleep_hours=7)
        auto = advisor.build(request, rows, goals, local_only=True)
        self.assertEqual(auto["priority"], "exercise")
        request.priority = "diet"
        chosen = advisor.build(request, rows, goals, local_only=True)
        self.assertEqual(chosen["priority"], "diet")
        self.assertIn("已记热量", chosen["observation"])
        self.assertNotIn("睡", chosen["observation"])
        self.assertEqual(set(chosen["others"]), {"exercise", "sleep"})
        request.priority = "sleep"
        self.assertIn("次日醒来", advisor.build(request, rows, goals, local_only=True)["observation"])

    def test_overview_does_not_send_or_invent_actions_for_a_single_day(self):
        rows = [record(category="diet", unit="kcal", note="午饭 米饭"), record(value=40, note="户外骑行 private-note"),
                record(category="sleep", unit="小时", value=6)]
        with patch.object(llm, "configured", side_effect=AssertionError("unexpected credential read")), patch.object(llm, "chat") as chat:
            for topic in (None, "exercise", "sleep", "diet"):
                request = InterpretIn(category="overview", date="2026-11-21", priority=topic)
                result = advisor.build(request, rows, Goals())
                self.assertTrue(result["mock"])
                if topic:
                    self.assertEqual(result["priority"], topic)
                self.assertEqual(set(result["others"]) | {result["priority"]}, {"diet", "exercise", "sleep"})
                self.assertEqual(result["findings"], [])
                self.assertFalse(result["suggestion"])
                self.assertTrue(all(not point.suggestion and point.evidence for point in result["others"].values()))
                self.assertIsNone(result["observation"])
                self.assertIsNone(result["alternative"])
                self.assertIn("骑行 1 天", "".join(result["statistics"]))
                self.assertNotIn("private-note", str(result))
                self.assertIn("未发送", result["fallback_reason"])
            chat.assert_not_called()

    def test_overview_scopes_daily_evidence_and_reports_call_metadata(self):
        config = {"LLM_API_KEY": "fake-only", "LLM_BASE_URL": "https://model.example", "LLM_MODEL": "demo-model"}
        reply = {"finding": 1, "why": "只看常见的菜名，容易忽略晚餐里已经有的其他搭配。", "question": "哪种搭配更合口味？"}
        response = httpx.Response(200, request=httpx.Request("POST", config["LLM_BASE_URL"]), json={
            "choices": [{"message": {"content": json.dumps(reply)}}],
            "usage": {"total_tokens": 375},
        })
        with TemporaryDirectory() as tmp, patch.object(db, "DB_PATH", Path(tmp) / "range.sqlite"), patch.object(
            llm, "_load_env", return_value=config
        ), patch("app.llm.httpx.post", return_value=response) as post, TestClient(main.app) as client:
            for day, category, unit, value, kind in [
                ("09-26", "diet", "kcal", 333, None), ("09-27", "diet", "kcal", 420, None),
                ("12-24", "diet", "kg", 67, "weight"), ("12-25", "exercise", "步", 6500, "steps"),
                ("12-25", "exercise", "分钟", 30, "run"), ("12-26", "sleep", "小时", 7.3, "sleep"),
                ("12-27", "sleep", "小时", 9, "sleep"),
            ]:
                created = client.post("/api/records", json={"category": category, "occurred_at": f"2026-{day}T08:00:00",
                    "kind": kind, "unit": unit, "value": value, "note": "private-note"})
                created.raise_for_status()
            for day, dish in enumerate(["米饭", "米饭", "米饭", "鸡蛋", "鸡蛋"], 1):
                client.post("/api/records", json={"category": "diet", "occurred_at": f"2026-10-{day:02}T18:00:00",
                            "unit": "kcal", "note": f"晚餐 {dish} private-note"}).raise_for_status()
            request = {"category": "overview", "date": "2026-12-26", "days": 91}
            with patch.object(llm, "configured", side_effect=AssertionError("preview must stay local")):
                preview = client.post("/api/interpret/preview", json=request).json()
            self.assertTrue(preview["mock"])
            post.assert_not_called()
            service_id = client.get("/api/model/config").json()["service_id"]
            result = client.post("/api/interpret", json={**request, "snapshot": preview["snapshot"], "service_id": service_id}).json()
            self.assertEqual("\n".join(preview["statistics"]), post.call_args.kwargs["json"]["messages"][1]["content"])
            self.assertFalse(result["mock"])
            self.assertEqual(len(result["basis"]), 8)
            self.assertEqual(result["priority"], "diet")
            self.assertEqual(result["text"], reply["why"])
            self.assertEqual(result["suggestion"], reply["question"])
            self.assertEqual(result["findings"], preview["findings"])
            self.assertEqual(len(result["findings"][0]["samples"]), 5)
            self.assertIn("鸡蛋", result["findings"][0]["samples"]["2026-10-05"])
            self.assertEqual(set(result["others"]), {"exercise", "sleep"})
            self.assertFalse(result["others"]["sleep"]["suggestion"])
            self.assertIsNone(result["observation"])
            self.assertEqual(result["total_tokens"], 375)
            self.assertGreaterEqual(result["elapsed_ms"], 0)
            self.assertEqual(result["model"], "demo-model")
            post.assert_called_once()
            prompt = post.call_args.kwargs["json"]["messages"][1]["content"]
            for term in ("420 kcal", "6500 步", "30 分钟", "7.3 小时", "6/91 天有饮食记录", "发现 1（饮食）"):
                self.assertIn(term, prompt)
            for term in ("333 kcal", "kg", "private-note", "9 小时", "fake-only", "2026-10-05", "samples", "晚餐 · 鸡蛋"):
                self.assertNotIn(term, prompt)
            def confirmed(change):
                payload = {**request, **change}
                preview = client.post("/api/interpret/preview", json=payload).json()
                payload.update(snapshot=preview["snapshot"], service_id=service_id)
                return client.post("/api/interpret", json=payload).json()

            single = confirmed({"category": "sleep"})
            self.assertEqual(len(single["basis"]), 1)
            self.assertNotIn("6500", post.call_args.kwargs["json"]["messages"][1]["content"])
            post.reset_mock()
            signed = {**request, "snapshot": preview["snapshot"], "service_id": service_id}
            for days in (0, 93):
                self.assertEqual(client.post("/api/interpret", json={**signed, "days": days}).status_code, 422)
            self.assertEqual(client.post("/api/interpret", json={**signed, "date": "2026-02-30"}).status_code, 422)
            empty = confirmed({"category": "diet", "days": 7})
            self.assertTrue(empty["mock"])
            self.assertEqual(empty["basis"], [])
            post.assert_not_called()


class NutritionEstimateTests(unittest.TestCase):
    def test_official_food_values_show_explicit_portion_assumptions_and_rounding(self):
        result = mock.estimate("食堂午饭：米饭 + 鸡腿")
        self.assertEqual(result["value"], 360)
        self.assertEqual([item["name"] for item in result["estimate_basis"]["items"]], ["蒸米饭", "鸡腿"])
        self.assertEqual(result["estimate_basis"]["items"][0]["energy_kcal"], 177.0)
        self.assertEqual(result["estimate_basis"]["items"][1]["edible_g"], 103.5)
        self.assertIn("烹调状态", result["estimate_basis"]["items"][1]["assumption"])
        self.assertTrue(result["estimate_basis"]["items"][0]["source_url"].startswith("https://nlc.chinanutri.cn/"))

    def test_custom_portion_is_used_but_unknown_and_composite_foods_are_not_guessed(self):
        custom = mock.estimate("米饭200g")
        self.assertEqual(custom["value"], 240)
        for text in ("米饭加青菜", "麻辣烫", ""):
            with self.subTest(text=text):
                result = mock.estimate(text)
                self.assertIsNone(result["value"])
                self.assertEqual(result["estimate_basis"]["status"], "unsupported")

    def test_estimate_basis_persists_exports_imports_and_clears_on_manual_edit(self):
        with TemporaryDirectory() as temp_dir:
            with patch.object(db, "DB_PATH", Path(temp_dir) / "nutrition.sqlite"):
                with TestClient(main.app) as client:
                    estimate = client.post("/api/estimate", json={"text": "米饭 + 鸡腿"}).json()
                    created = client.post("/api/records", json={
                        "category": "diet", "occurred_at": "2026-11-21T12:00:00",
                        "value": estimate["value"], "unit": "kcal", "note": "米饭 + 鸡腿",
                        "estimated": True, "estimate_basis": estimate["estimate_basis"],
                    })
                    self.assertEqual(created.status_code, 201, created.text)
                    record_id = created.json()["id"]
                    self.assertEqual(created.json()["estimate_basis"], estimate["estimate_basis"])
                    csv_text = client.get("/api/export?format=csv").text
                    self.assertIn("估算依据", csv_text)
                    self.assertIn("nlc.chinanutri.cn", csv_text)
                    edited = client.patch(f"/api/records/{record_id}", json={"value": 400})
                    self.assertEqual(edited.json()["estimate_basis"], None)
                    client.post("/api/reset", json={"confirmation": "清空全部数据"})

                    # Recreate and verify that estimate metadata survives CSV import.
                    recreated = client.post("/api/records", json={
                        "category": "diet", "occurred_at": "2026-11-21T12:00:00",
                        "value": estimate["value"], "unit": "kcal", "note": "米饭 + 鸡腿",
                        "estimated": True, "estimate_basis": estimate["estimate_basis"],
                    })
                    self.assertEqual(recreated.status_code, 201)
                    exported = client.get("/api/export?format=csv").text
                    client.post("/api/reset", json={"confirmation": "清空全部数据"})
                    imported = client.post("/api/import/commit", json={"text": exported}).json()
                    self.assertEqual(imported["inserted"], 1, imported)
                    restored = client.get("/api/records?category=diet&date=2026-11-21").json()[0]
                    self.assertEqual(restored["estimate_basis"], estimate["estimate_basis"])


class ImportEndpointTests(unittest.TestCase):
    def test_deduplication_distinguishes_units_and_skips_exact_reimports(self):
        csv_text = (
            "日期时间,类别,数值,单位,说明\n"
            "2026-11-21 08:10,运动,3000,步,晨间活动\n"
            "2026-11-21 08:10,运动,3000,米,晨间活动\n"
        )
        with TemporaryDirectory() as temp_dir:
            isolated_db = Path(temp_dir) / "test.sqlite"
            with patch.object(db, "DB_PATH", isolated_db):
                with TestClient(main.app) as client:
                    preview = client.post("/api/import/preview", json={"text": csv_text}).json()
                    self.assertEqual(preview["total"], 2, preview)
                    self.assertEqual(preview["duplicates"], 0)

                    first = client.post("/api/import/commit", json={"text": csv_text}).json()
                    self.assertEqual((first["inserted"], first["skipped"]), (2, 0))
                    second = client.post("/api/import/commit", json={"text": csv_text}).json()
                    self.assertEqual((second["inserted"], second["skipped"]), (0, 2))


    def test_concurrent_imports_insert_the_same_record_once(self):
        csv_text = "日期时间,类别,数值,单位,说明\n2026-11-21 08:10,运动,3000,步,晨间活动\n"
        with TemporaryDirectory() as temp_dir:
            with patch.object(db, "DB_PATH", Path(temp_dir) / "concurrent.sqlite"):
                with TestClient(main.app) as client, ThreadPoolExecutor(max_workers=2) as pool:
                    requests = [
                        pool.submit(client.post, "/api/import/commit", json={"text": csv_text})
                        for _ in range(2)
                    ]
                    outcomes = []
                    for request in requests:
                        response = request.result()
                        self.assertEqual(response.status_code, 200, response.text)
                        result = response.json()
                        outcomes.append((result["inserted"], result["skipped"]))
                    self.assertCountEqual(outcomes, [(1, 0), (0, 1)])
                    records = client.get("/api/records", params={"category": "exercise"})
                    self.assertEqual(records.status_code, 200, records.text)
                    self.assertEqual(len(records.json()), 1)

    def test_apple_health_preview_then_commit_reuses_import_deduplication(self):
        with TemporaryDirectory() as temp_dir:
            with patch.object(db, "DB_PATH", Path(temp_dir) / "apple-import.sqlite"):
                with TestClient(main.app) as client:
                    url = "/api/import/apple-health/preview?filename=health.xml"
                    preview = client.post(url, content=AppleHealthParserTests.XML)
                    self.assertEqual(preview.status_code, 200, preview.text)
                    self.assertEqual(preview.json()["total"], 4)
                    committed = client.post(
                        "/api/import/apple-health/commit?filename=health.xml",
                        content=AppleHealthParserTests.XML,
                    )
                    self.assertEqual(committed.status_code, 200, committed.text)
                    self.assertEqual(committed.json()["inserted"], 4)
                    again = client.post(url, content=AppleHealthParserTests.XML)
                    self.assertEqual(again.json()["duplicates"], 4)

    def test_csv_export_import_preserves_sleep_times_and_record_metadata(self):
        with TemporaryDirectory() as temp_dir:
            isolated_db = Path(temp_dir) / "roundtrip.sqlite"
            with patch.object(db, "DB_PATH", isolated_db):
                with TestClient(main.app) as client:
                    created = client.post("/api/records", json={
                        "category": "sleep",
                        "occurred_at": "2026-11-20T07:00:00",
                        "value": 7.5,
                        "unit": "小时",
                        "source": "manual",
                        "estimated": False,
                        "note": "跨夜,睡眠记录",
                        "start_at": "2026-11-19T23:30:00",
                        "end_at": "2026-11-20T07:00:00",
                    })
                    self.assertEqual(created.status_code, 201)
                    record_id = created.json()["id"]
                    exported = client.get("/api/export?format=csv").text
                    self.assertIn("开始时间", exported)
                    self.assertIn('"跨夜,睡眠记录"', exported)
                    client.delete(f"/api/records/{record_id}")

                    imported = client.post("/api/import/commit", json={"text": exported}).json()
                    self.assertEqual((imported["inserted"], imported["skipped"]), (1, 0))
                    restored = client.get("/api/records?category=sleep&date=2026-11-20").json()[0]
                    self.assertEqual(restored["start_at"], "2026-11-19T23:30:00")
                    self.assertEqual(restored["end_at"], "2026-11-20T07:00:00")
                    self.assertEqual(restored["note"], "跨夜,睡眠记录")
                    self.assertEqual(restored["source"], "manual")
                    self.assertFalse(restored["estimated"])

    def test_sleep_record_round_trip_and_cross_midnight_edit(self):
        with TemporaryDirectory() as temp_dir:
            isolated_db = Path(temp_dir) / "records.sqlite"
            with patch.object(db, "DB_PATH", isolated_db):
                with TestClient(main.app) as client:
                    created = client.post("/api/records", json={
                        "category": "sleep",
                        "occurred_at": "2026-11-20T07:00:00",
                        "value": None,
                        "unit": "小时",
                        "note": "睡眠测试",
                        "start_at": "2026-11-19T23:30:00",
                        "end_at": "2026-11-20T07:00:00",
                    })
                    self.assertEqual(created.status_code, 201)
                    record_id = created.json()["id"]
                    self.assertEqual(created.json()["value"], 7.5)
                    self.assertEqual(len(client.get("/api/records?category=sleep&date=2026-11-20").json()), 1)

                    edited = client.patch(f"/api/records/{record_id}", json={
                        "value": None,
                        "start_at": "2026-11-19T22:45:00",
                        "end_at": "2026-11-20T06:45:00",
                    })
                    self.assertEqual(edited.status_code, 200)
                    self.assertEqual(edited.json()["value"], 8.0)
                    self.assertEqual(edited.json()["occurred_at"], "2026-11-20T07:00:00")
                    self.assertEqual(client.delete(f"/api/records/{record_id}").status_code, 204)
                    self.assertEqual(client.get("/api/records?category=sleep&date=2026-11-20").json(), [])


class WeightRecordTests(unittest.TestCase):
    def test_steps_trend_filters_to_steps_and_keeps_empty_days(self):
        with TemporaryDirectory() as temp_dir:
            with patch.object(db, "DB_PATH", Path(temp_dir) / "steps.sqlite"):
                with TestClient(main.app) as client:
                    def create(occurred_at, value, unit, kind):
                        return client.post("/api/records", json={
                            "category": "exercise",
                            "occurred_at": occurred_at,
                            "value": value,
                            "unit": unit,
                            "kind": kind,
                        })

                    create("2026-11-19T08:00:00", 1200, "步", "steps")
                    create("2026-11-19T09:00:00", 300, "步", "steps")
                    create("2026-11-20T09:00:00", 45, "分钟", "run")
                    create("2026-11-22T08:00:00", 2400, "步", "steps")

                    steps = client.get("/api/trends?category=exercise&days=4&end=2026-11-22&unit=%E6%AD%A5").json()
                    self.assertEqual(steps["unit"], "步")
                    self.assertEqual(steps["total"], 3900)
                    self.assertEqual([day["date"] for day in steps["days"]], [
                        "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22",
                    ])
                    self.assertEqual([day["total"] for day in steps["days"]], [1500, 0, 0, 2400])
                    self.assertEqual(steps["missing"], ["2026-11-20", "2026-11-21"])

                    regular = client.get("/api/trends?category=exercise&days=4&end=2026-11-22").json()
                    self.assertEqual(regular["unit"], "分钟")
                    self.assertEqual(regular["days"][1]["total"], 45)
                    self.assertEqual(regular["other_units"], [{"unit": "步", "total": 3900.0}])

                    summary = client.get("/api/overview?days=4&end=2026-11-22").json()
                    self.assertEqual(summary["categories"]["exercise"]["all_recorded_days"], 3)
                    self.assertEqual(summary["extra_steps"]["days"], steps["days"])
                    self.assertEqual(summary["extra_steps"]["recorded_days"], 2)
                    single = client.get("/api/overview?days=1&end=2026-11-19").json()
                    self.assertEqual(single["categories"]["exercise"]["unit"], "步")
                    self.assertEqual(single["categories"]["exercise"]["all_recorded_days"], 1)
                    self.assertIsNone(single["extra_steps"])

                    create("2026-11-21T08:00:00", 15, None, "run")
                    minutes = client.get("/api/trends?category=exercise&days=4&end=2026-11-22&unit=分钟").json()
                    self.assertEqual([day["total"] for day in minutes["days"]], [0, 45, 15, 0])

    def test_weight_validation_history_edit_and_food_aggregates(self):
        with TemporaryDirectory() as temp_dir:
            isolated_db = Path(temp_dir) / "weight.sqlite"
            with patch.object(db, "DB_PATH", isolated_db):
                with TestClient(main.app) as client:
                    def create(category, occurred_at, value, unit, kind=None, note=""):
                        return client.post("/api/records", json={
                            "category": category,
                            "occurred_at": occurred_at,
                            "value": value,
                            "unit": unit,
                            "kind": kind,
                            "note": note,
                        })

                    early = create("diet", "2026-11-18T07:30:00", 69.2, "kg", "weight")
                    latest = create("diet", "2026-11-20T07:45:00", 68.8, "kg", "weight")
                    food = create("diet", "2026-11-20T12:00:00", 520, "kcal", note="午饭")
                    old = create("diet", "2026-11-01T07:30:00", 70, "kg", "weight")
                    start_boundary = create("exercise", "2026-11-15T07:30:00", 30, "分钟", "run")
                    end_boundary = create("exercise", "2026-11-21T07:30:00", 60, "分钟", "run")
                    self.assertEqual(
                        [r.status_code for r in (early, latest, food, old, start_boundary, end_boundary)],
                        [201] * 6,
                    )

                    self.assertEqual(
                        create("diet", "2026-11-21T07:30:00", 0, "kg", "weight").status_code,
                        422,
                    )
                    self.assertEqual(
                        create("diet", "2026-11-21T07:30:00", 60, "kcal", "weight").status_code,
                        422,
                    )
                    self.assertEqual(
                        create("exercise", "2026-11-21T07:30:00", 60, "kg", "weight").status_code,
                        422,
                    )

                    history = client.get("/api/weight-records?days=7&end=2026-11-21")
                    self.assertEqual([r["value"] for r in history.json()], [68.8, 69.2])
                    self.assertTrue(all(r["kind"] == "weight" and r["unit"] == "kg" for r in history.json()))

                    trend = client.get("/api/trends?category=diet&days=7&end=2026-11-21").json()
                    overview = client.get("/api/overview?days=7&end=2026-11-21").json()
                    self.assertEqual(trend["total"], 520)
                    self.assertEqual(overview["categories"]["diet"]["total"], 520)
                    exercise_window = overview["categories"]["exercise"]
                    self.assertEqual(exercise_window["total"], 90)
                    self.assertEqual(exercise_window["days"][0]["date"], "2026-11-15")
                    self.assertEqual(exercise_window["days"][0]["total"], 30)
                    self.assertEqual(exercise_window["days"][-1]["date"], "2026-11-21")
                    self.assertEqual(exercise_window["days"][-1]["total"], 60)

                    record_id = latest.json()["id"]
                    self.assertEqual(client.patch(f"/api/records/{record_id}", json={"value": 0}).status_code, 422)
                    edited = client.patch(f"/api/records/{record_id}", json={"note": "晨起"})
                    self.assertEqual(edited.status_code, 200)
                    self.assertEqual(edited.json()["value"], 68.8)
                    self.assertEqual(edited.json()["note"], "晨起")

                    exported = client.get("/api/export?format=csv").text
                    self.assertIn("weight", exported)
                    self.assertIn("kg", exported)

    def test_weight_csv_requires_diet_positive_kg(self):
        header = "日期时间,类别,数值,单位,说明,类型"
        valid = importer.parse(
            header + chr(10) + "2026-11-21 07:30,饮食,68.5,kg,晨起,weight" + chr(10)
        )
        self.assertEqual(valid["errors"], [])
        self.assertEqual(valid["rows"][0]["kind"], "weight")

        invalid = importer.parse(
            header + chr(10)
            + "2026-11-21 07:30,饮食,0,kg,晨起,weight" + chr(10)
            + "2026-11-21 07:30,饮食,68,kcal,晨起,weight" + chr(10)
        )
        self.assertEqual(len(invalid["errors"]), 2)
        self.assertEqual(invalid["rows"], [])


class ResetAndModelEndpointTests(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", directory / "settings.sqlite"))
        self.enterContext(patch.object(llm, "ENV_PATH", directory / "settings.env"))
        self.enterContext(patch.object(llm, "keyring", None))

    def test_model_config_uses_system_vault_redacts_key_and_supports_retain_replace_clear(self):
        class FakeKeyring:
            def __init__(self):
                self.values = {}

            def get_password(self, service, username):
                return self.values.get((service, username))

            def set_password(self, service, username, password):
                self.values[(service, username)] = password

            def delete_password(self, service, username):
                self.values.pop((service, username), None)

        fake_vault = FakeKeyring()
        env_path = llm.ENV_PATH
        env_path.write_text("OTHER_SETTING=preserve\n", encoding="utf-8")
        cleared_environment = {key: value for key, value in os.environ.items() if not key.startswith("LLM_")}
        try:
            with patch.object(llm, "ENV_PATH", env_path), patch.object(llm, "keyring", fake_vault), patch.dict(
                os.environ, cleared_environment, clear=True
            ), TestClient(main.app, client=("127.0.0.1", 32100)) as client:
                payload = {
                    "base_url": "https://provider.example/v1", "model": "test-model",
                    "api_key": "synthetic-only-secret", "clear_api_key": False,
                }
                saved = client.put("/api/model/config", json=payload, headers={"Origin": "http://localhost:5173"})
                self.assertEqual(saved.status_code, 200, saved.text)
                self.assertTrue(saved.json()["api_key_set"])
                self.assertNotIn("synthetic-only-secret", saved.text)
                self.assertNotIn("synthetic-only-secret", env_path.read_text(encoding="utf-8"))
                self.assertIn("OTHER_SETTING=preserve", env_path.read_text(encoding="utf-8"))

                retained = client.put("/api/model/config", json={
                    "base_url": "https://provider.example/v1", "model": "next-model", "clear_api_key": False,
                })
                self.assertEqual(retained.status_code, 200, retained.text)
                self.assertTrue(retained.json()["api_key_set"])
                self.assertEqual(fake_vault.get_password(llm.CREDENTIAL_SERVICE, llm.CREDENTIAL_NAME), "synthetic-only-secret")

                cleared = client.put("/api/model/config", json={
                    "base_url": "http://localhost:11434/v1", "model": "local-model", "clear_api_key": True,
                })
                self.assertFalse(cleared.json()["api_key_set"])
                self.assertIsNone(fake_vault.get_password(llm.CREDENTIAL_SERVICE, llm.CREDENTIAL_NAME))
        finally:
            env_path.unlink(missing_ok=True)

    def test_model_config_rejects_untrusted_origins_and_invalid_base_urls(self):
        with TestClient(main.app, client=("127.0.0.1", 32100)) as client:
            body = {"base_url": "https://provider.example/v1", "model": "test", "clear_api_key": False}
            remote_origin = client.put("/api/model/config", json=body, headers={"Origin": "https://attacker.example"})
            self.assertEqual(remote_origin.status_code, 403)
            insecure_remote = client.put("/api/model/config", json={**body, "base_url": "http://provider.example/v1"})
            self.assertEqual(insecure_remote.status_code, 422)
            final_endpoint = client.put("/api/model/config", json={**body, "base_url": "https://provider.example/v1/chat/completions"})
            self.assertEqual(final_endpoint.status_code, 422)

    def test_reset_requires_exact_phrase_and_clears_records_and_goals_transactionally(self):
        with TemporaryDirectory() as temp_dir:
            with patch.object(db, "DB_PATH", Path(temp_dir) / "reset.sqlite"):
                with TestClient(main.app) as client:
                    created = client.post("/api/records", json={
                        "category": "diet", "occurred_at": "2026-11-21T12:00:00",
                        "value": 500, "unit": "kcal", "note": "synthetic test",
                    })
                    self.assertEqual(created.status_code, 201)
                    client.put("/api/goals", json={
                        "target_weight_kg": 60, "target_sleep_hours": 8,
                        "target_exercise_minutes": 30,
                    })
                    self.assertEqual(client.get("/api/reset/preview").json(), {"records": 1, "goals": 1})
                    rejected = client.post("/api/reset", json={"confirmation": "清空记录"})
                    self.assertEqual(rejected.status_code, 400)
                    self.assertEqual(client.get("/api/reset/preview").json(), {"records": 1, "goals": 1})
                    cleared = client.post("/api/reset", json={"confirmation": "清空全部数据"})
                    self.assertEqual(cleared.json(), {"deleted_records": 1, "deleted_goals": 1})
                    self.assertEqual(client.get("/api/reset/preview").json(), {"records": 0, "goals": 0})
                    self.assertEqual(client.get("/api/goals").json(), {
                        "target_weight_kg": None, "target_sleep_hours": None,
                        "target_exercise_minutes": None,
                    })

    def test_connection_errors_give_safe_actionable_hints(self):
        secret = "synthetic-secret-not-for-display"
        config = {"LLM_API_KEY": secret, "LLM_BASE_URL": "https://model.example", "LLM_MODEL": "sample"}
        request = httpx.Request("POST", "https://model.example/chat/completions")
        for status, code, hint in [
            (400, "model_not_found", "模型 ID"), (401, "", "API 密钥"), (402, "", "余额"),
            (403, "", "权限"), (404, "", "基础地址"), (422, "", "请求参数"),
            (429, "", "频繁"), (429, "insufficient_quota", "额度"), (503, "", "稍后重试"),
        ]:
            response = httpx.Response(status, request=request, json={"error": {"code": code, "message": secret}})
            with self.subTest(status=status, code=code), patch.object(llm, "_load_env", return_value=config), patch(
                "app.llm.httpx.post", return_value=response
            ):
                state, message = llm.check_connection()
                self.assertEqual(state, "failed")
                self.assertIn(str(status), message)
                self.assertIn(hint, message)
                self.assertNotIn(secret, message)
                result = advisor.build(InterpretIn(category="exercise", date="2026-11-21"), [record()], Goals())
                self.assertTrue(result["mock"])
                self.assertEqual(result["fallback_reason"], message)

    def test_connection_distinguishes_network_timeout_and_bad_response(self):
        config = {"LLM_API_KEY": "sample", "LLM_BASE_URL": "https://model.example", "LLM_MODEL": "sample"}
        with patch.object(llm, "_load_env", return_value=config):
            for exc, hint in [(httpx.ReadTimeout("private"), "超时"), (httpx.ConnectError("private"), "网络")]:
                with patch("app.llm.httpx.post", side_effect=exc):
                    state, message = llm.check_connection()
                    self.assertEqual(state, "failed")
                    self.assertIn(hint, message)
                    self.assertNotIn("private", message)
            response = httpx.Response(200, request=httpx.Request("POST", config["LLM_BASE_URL"]), text="<html>private")
            with patch("app.llm.httpx.post", return_value=response):
                self.assertIn("响应格式", llm.check_connection()[1])

    def test_model_check_is_sanitized_and_does_not_require_live_credentials(self):
        with patch("app.llm._load_env", return_value={}):
            status, message = llm.check_connection()
        self.assertEqual(status, "not_configured")
        self.assertIn("未发送", message)

        class Response:
            def raise_for_status(self):
                pass

            @staticmethod
            def json():
                return {"choices": [{"message": {"content": "OK"}}]}

        secret = "synthetic-secret-that-must-not-leak"
        with patch("app.llm._load_env", return_value={
            "LLM_API_KEY": secret, "LLM_BASE_URL": "https://model.example/v1", "LLM_MODEL": "test-model",
        }), patch("app.llm.httpx.post", return_value=Response()) as send:
            status, message = llm.check_connection()
        self.assertEqual(status, "connected")
        self.assertNotIn(secret, message)
        sent_body = send.call_args.kwargs["json"]
        self.assertNotIn("health", str(sent_body).lower())

        class BrokenResponse:
            def raise_for_status(self):
                raise RuntimeError(f"provider leaked {secret}")

        with patch("app.llm._load_env", return_value={
            "LLM_API_KEY": secret, "LLM_BASE_URL": "https://model.example/v1", "LLM_MODEL": "test-model",
        }), patch("app.llm.httpx.post", return_value=BrokenResponse()):
            status, message = llm.check_connection()
        self.assertEqual(status, "failed")
        self.assertNotIn(secret, message)


if __name__ == "__main__":
    unittest.main()

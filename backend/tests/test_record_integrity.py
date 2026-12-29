import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import advisor, db, llm, main, mock
from app.schemas import Goals, InterpretIn, Record


DAY = "2026-11-20"
WHEN = f"{DAY}T07:00:00"
SLEEP = {"category": "sleep", "occurred_at": WHEN, "unit": "小时",
         "start_at": "2026-11-19T23:30:00", "end_at": WHEN}


class PortionTests(TestCase):
    def test_connectors_repetitions_and_explicit_servings(self):
        for text, expected in [("午饭吃了米饭和鸡腿", 360), ("蒸米饭加鸡腿", 360), ("米饭2份", 350),
                               ("两份米饭", 350), ("米饭、米饭", 350), ("米饭1.5份", 270),
                               ("一碗米饭", 180), ("半碗米饭", 90), ("晚餐 两碗蒸米饭", 350),
                               ("午餐 米饭150g、鸡腿100g", 300), ("晚餐：100 克米饭与鸡腿 150 g", 300)]:
            with self.subTest(text=text):
                self.assertEqual(mock.estimate(text)["value"], expected)

    def test_small_portion_does_not_become_a_measured_zero(self):
        self.assertGreater(mock.estimate("米饭1克")["value"], 0)

    def test_quantity_never_belongs_to_two_foods(self):
        for text in ("米饭100g 鸡腿", "米饭100g、鸡腿", "100克米饭和鸡腿"):
            estimate = mock.estimate(text)
            self.assertEqual(estimate["value"], 300)
            self.assertEqual([x["portion_g"] for x in estimate["estimate_basis"]["items"]], [100, 150])

    def test_ambiguous_or_unlisted_food_gives_no_partial_total(self):
        for text in ("米饭和鸡腿和青菜", "鸡腿饭", "没吃米饭", "米饭100", "200g米饭100g", "米饭2份100g",
                     "米饭 100g 鸡腿", "米饭0份", "米饭-1克", "米饭+", "米饭100g鸡腿", "米饭9999999999g"):
            with self.subTest(text=text):
                estimate = mock.estimate(text)
                self.assertIsNone(estimate["value"])
                self.assertEqual(estimate["matched"], [])


class RecordIntegrityTests(TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", directory / "records.sqlite"))
        self.enterContext(patch.object(llm, "_load_env", side_effect=AssertionError("not a model request")))
        self.client = self.enterContext(TestClient(main.app))

    def create(self, data):
        response = self.client.post("/api/records", json={"occurred_at": WHEN, **data})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_imported_estimate_survives_note_edit_in_summary_and_csv(self):
        text = f"日期时间,类别,数值,单位,说明,是否估算\n{WHEN},饮食,840,kcal,午餐,是\n"
        self.assertEqual(self.client.post("/api/import/commit", json={"text": text}).json()["inserted"], 1)
        meal = self.client.get("/api/records?category=diet").json()[0]
        updated = self.client.patch(f"/api/records/{meal['id']}", json={"note": "午餐，少油", "value": 840}).json()
        self.assertEqual(updated, {**meal, "note": "午餐，少油"})
        facts = self.client.post("/api/interpret/preview", json={"category": "diet", "date": DAY}).json()
        self.assertIn("1 条估算", "\n".join(facts["statistics"]))
        csv = self.client.get("/api/export?format=csv").text
        self.assertEqual(self.client.post("/api/import/preview", json={"text": csv}).json()["duplicates"], 1)
        self.assertIn("840.0,kcal,import,是", csv)

    def test_note_only_manual_override_and_explicit_recalculation(self):
        estimate = mock.estimate("米饭")
        meal = self.create({"category": "diet", "note": "米饭", "value": estimate["value"], "unit": "kcal",
                            "estimated": True, "estimate_basis": estimate["estimate_basis"]})
        url = f"/api/records/{meal['id']}"
        self.assertEqual(self.client.patch(url, json={"note": "午餐：米饭"}).json(), {**meal, "note": "午餐：米饭"})
        new = mock.estimate("米饭200g")
        result = self.client.patch(url, json={"note": "米饭200g", "value": new["value"], "estimated": True,
                                              "estimate_basis": new["estimate_basis"]}).json()
        self.assertEqual((result["value"], result["estimate_basis"]), (240, new["estimate_basis"]))
        for change, value in [({"value": 270}, 270), ({"value": None}, None)]:
            result = self.client.patch(url, json=change).json()
            self.assertEqual((result["value"], result["estimated"], result["estimate_basis"]), (value, False, None))

    def test_apple_awake_gap_not_added_back_by_note_edit(self):
        xml = '<HealthData>' + ''.join(
            f'<Record type="HKCategoryTypeIdentifierSleepAnalysis" value="HKCategoryValueSleepAnalysis{stage}" '
            f'startDate="{DAY} {a}:00:00 +0800" endDate="{DAY} {b}:00:00 +0800"/>'
            for stage, a, b in [("AsleepCore", "00", "03"), ("Awake", "03", "04"), ("AsleepREM", "04", "07")]
        ) + '</HealthData>'
        path = "/api/import/apple-health/commit"
        result = self.client.post(path, params={"filename": r"C:\demo\export.xml"}, content=xml).json()
        self.assertEqual(result["inserted"], 1)
        sleep = self.client.get("/api/records?category=sleep").json()[0]
        self.assertEqual(sleep["value"], 6)
        url = f"/api/records/{sleep['id']}"
        for data in [{"note": "醒了一次"}, {"note": "清醒一小时", "start_at": sleep["start_at"], "end_at": WHEN}]:
            self.assertEqual(self.client.patch(url, json=data).json()["value"], 6)
        trend = self.client.get(f"/api/trends?category=sleep&days=1&end={DAY}").json()
        self.assertEqual(trend["total"], 6)
        self.assertEqual(self.client.get("/api/export?format=json").json()[0]["value"], 6)
        self.assertEqual(self.client.patch(url, json={"end_at": f"{DAY}T07:30:00"}).json()["value"], 7.5)

    def test_blank_sleep_duration_remains_blank_after_note_edit(self):
        text = f"日期时间,类别,数值,单位,说明,开始时间,结束时间\n{WHEN},睡眠,,小时,夜间,{SLEEP['start_at']},{WHEN}\n"
        self.assertEqual(self.client.post("/api/import/commit", json={"text": text}).json()["inserted"], 1)
        row = self.client.get("/api/records?category=sleep").json()[0]
        updated = self.client.patch(f"/api/records/{row['id']}", json={"note": "只修改说明"}).json()
        self.assertIsNone(updated["value"])

    def test_note_patch_preserves_original_clock_format_and_net_duration(self):
        sleep = self.create({**SLEEP, "value": 6})
        legacy = f"{DAY} 07:00"
        with db.connect() as conn:
            conn.execute("UPDATE records SET unit = NULL, occurred_at = ?, end_at = ? WHERE id = ?",
                         (legacy, legacy, sleep["id"]))
        url = f"/api/records/{sleep['id']}"
        patched = self.client.patch(url, json={"note": "仅改备注"}).json()
        self.assertEqual(patched, {**sleep, "unit": None, "occurred_at": legacy, "end_at": legacy, "note": "仅改备注"})
        csv = self.client.get("/api/export?format=csv").text
        self.assertEqual(self.client.post("/api/import/preview", json={"text": csv}).json()["duplicates"], 1)
        self.assertEqual(self.client.patch(url, json={"end_at": WHEN}).json()["value"], 6)

    def test_apple_preview_and_commit_skip_invalid_records_with_chinese_reasons(self):
        xml = '<HealthData>' + ''.join(
            f'<Record type="HKQuantityTypeIdentifier{kind}" value="{value}" unit="{unit}" startDate="{day} 07:00:00 +0800"/>'
            for kind, value, unit, day in [("StepCount", "1.5", "count", DAY), ("BodyMass", "NaN", "kg", DAY),
                                          ("StepCount", "abc", "count", DAY), ("BodyMass", "65", "kg", "2026-02-30"),
                                          ("BodyMass", "100", "other", DAY), ("StepCount", "0", "count", DAY)]
        ) + '</HealthData>'
        preview, commit = [self.client.post(f"/api/import/apple-health/{op}?filename=export.xml", content=xml).json()
                           for op in ("preview", "commit")]
        self.assertEqual(commit["errors"], preview["errors"])
        self.assertEqual([err["line"] for err in preview["errors"]], [1, 2, 3, 4, 5])
        self.assertIn("数值", preview["errors"][2]["reason"])
        self.assertIn("时间", preview["errors"][3]["reason"])
        self.assertEqual((preview["total"], commit["inserted"], preview["sample"][0]["value"]), (1, 1, 0))

    def test_invalid_targets_do_not_replace_valid_goals(self):
        valid = {"target_sleep_hours": 7, "target_exercise_minutes": 30, "target_weight_kg": 62}
        self.assertEqual(self.client.put("/api/goals", json=valid).status_code, 200)
        for field, value in [("target_sleep_hours", 25), ("target_exercise_minutes", 1441), ("target_weight_kg", "inf")]:
            response = self.client.put("/api/goals", json={field: value})
            self.assertEqual(response.status_code, 422)
            self.assertIn("目标", response.json()["detail"])
            self.assertEqual(self.client.get("/api/goals").json(), valid)

    def test_minimum_date_with_steps_and_sleep_has_no_prior_day_pair(self):
        day = "0001-01-01"
        self.create({"category": "exercise", "unit": "步", "occurred_at": day, "value": 123})
        self.create({"category": "sleep", "unit": "小时", "occurred_at": day, "value": 6})
        result = self.client.post("/api/interpret/preview", json={"category": "overview", "date": day, "days": 1}).json()
        self.assertIsNone(result["observation"])
        self.assertEqual({result["priority"], *result["others"]}, {"exercise", "sleep"})

    def test_invalid_writes_are_rejected_without_mutating_original(self):
        steps = self.create({"category": "exercise", "unit": "步", "value": 0})
        sleep = self.create(SLEEP)
        for data in [
            {"category": "exercise", "value": -5}, {"category": "exercise", "value": 1.5, "unit": "步"},
            {"category": "diet", "value": 1e308}, {"category": "diet", "value": "NaN"},
            {"category": "exercise", "unit": "步", "value": True},
            {"category": "diet", "estimate_basis": {"items": "待补"}},
            {"category": "diet", "occurred_at": "2026-02-30T20:00:00"},
            {"category": "sleep", "value": -1}, {**SLEEP, "start_at": WHEN},
            {**SLEEP, "start_at": "2026-11-20T25:00:00"}, {**SLEEP, "end_at": None},
            {**SLEEP, "end_at": "2026-11-18T07:00:00"},
            {"category": "diet", "kind": "weight", "unit": "kg", "value": "Infinity"},
        ]:
            with self.subTest(data=data):
                response = self.client.post("/api/records", json={"occurred_at": WHEN, **data})
                self.assertEqual(response.status_code, 422)
                self.assertIsInstance(response.json()["detail"], str)
        for row, change in [(steps, {"value": 1.5}), (steps, {"value": -1}), (steps, {"value": "nan"}),
                            (sleep, {"start_at": WHEN}), (sleep, {"end_at": "bad"}), (sleep, {"start_at": None})]:
            response = self.client.patch(f"/api/records/{row['id']}", json=change)
            self.assertEqual(response.status_code, 422)
            self.assertEqual(self.client.get(f"/api/records?category={row['category']}").json(), [row])
        self.assertEqual(self.client.get("/api/records?category=diet").json(), [])

    def test_preview_and_commit_report_same_bad_rows_and_keep_zero(self):
        text = ("日期时间,类别,数值,单位,说明,开始时间,结束时间\n"
                f"{WHEN},运动,1.5,步,小数,,\n{WHEN},运动,-5,分钟,负时长,,\n"
                f"{WHEN},饮食,inf,kcal,非有限,,\n{WHEN},饮食,1e308,kcal,过大,,\n"
                f"{WHEN},睡眠,,小时,相同时间,{WHEN},{WHEN}\n2026-02-30,饮食,500,kcal,日期,,\n"
                f"{WHEN},运动,0,步,零,,\n{WHEN},运动,,分钟,未填,,\n")
        preview, commit = [self.client.post(f"/api/import/{route}", json={"text": text}).json()
                           for route in ("preview", "commit")]
        self.assertEqual([item["line"] for item in preview["errors"]], list(range(2, 8)))
        self.assertEqual(commit["errors"], preview["errors"])
        self.assertEqual((preview["total"], commit["inserted"]), (2, 2))
        self.assertEqual([r["value"] for r in preview["sample"]], [0, None])

    def test_csv_accepts_unpadded_local_dates_and_rejects_invalid_estimate_details(self):
        text = ('日期时间,类别,数值,单位,说明,估算依据\n'
                '2026-1-3 7:15,饮食,,kcal,模拟早饭,\n'
                '2026-1-3 8:15,饮食,180,kcal,错误分项,"{""items"": [null]}"\n'
                '2026-1-3 9:15,饮食,200,kcal,错误说明,"{""message"": {}}"\n')
        result = self.client.post("/api/import/preview", json={"text": text}).json()
        self.assertEqual([err["line"] for err in result["errors"]], [3, 4])
        self.assertEqual(result["sample"][0]["occurred_at"], "2026-01-03T07:15:00")
        self.assertIsNone(result["sample"][0]["value"])

    def test_csv_round_trip_keeps_missing_duration_and_real_zero(self):
        for value, note in [(None, "只有说明"), (0, "明确填零")]:
            self.create({"category": "exercise", "value": value, "note": note, "unit": "分钟"})
        text = self.client.get("/api/export?format=csv").text
        result = self.client.post("/api/import/preview", json={"text": text}).json()
        self.assertEqual(result["duplicates"], 2)
        self.assertEqual({row["note"]: row["value"] for row in result["sample"]}, {"只有说明": None, "明确填零": 0})

    def test_invalid_dates_leap_day_and_range_limits(self):
        for path in ("records?category=diet&date=", "trends?category=diet&end=", "overview?end=", "weight-records?end="):
            self.assertEqual(self.client.get(f"/api/{path}2026-02-30").status_code, 422)
            self.assertEqual(self.client.get(f"/api/{path}2024-02-29").status_code, 200)
        for path in ("trends?category=sleep&", "overview?"):
            self.assertEqual(self.client.get(f"/api/{path}days=92").status_code, 200)
            self.assertEqual(self.client.get(f"/api/{path}days=93").status_code, 422)
            self.assertEqual(self.client.get(f"/api/{path}end=0001-01-01&days=2").status_code, 422)
        for path in ("interpret", "interpret/preview"):
            self.assertEqual(self.client.post(f"/api/{path}", json={"category": "sleep", "date": "2026-02-30"}).status_code, 422)

    def test_csv_utf8_signature_roundtrip_and_local_health(self):
        self.create({"category": "diet", "note": "米饭，炒菜", "value": 0})
        for path in ("export?format=csv", "import/template"):
            content = self.client.get("/api/" + path).content
            self.assertTrue(content.startswith(b"\xef\xbb\xbf"))
            self.assertTrue(content.decode("utf-8-sig").startswith("日期时间,"))
        self.assertTrue(self.client.get("/api/export?format=md").content.startswith(b"|"))
        self.assertEqual(json.loads(self.client.get("/api/export?format=json").content)[0]["note"], "米饭，炒菜")
        self.assertEqual(self.client.get("/api/health").json(), {"status": "ok"})
        self.assertEqual(main._upload_name(r"C:\demo\export.xml"), "export.xml")

    def test_apple_separate_nap_counts_for_duration_but_not_main_sleep_clock(self):
        xml = ("<HealthData>" + "".join(
            f'<Record type="HKCategoryTypeIdentifierSleepAnalysis" value="HKCategoryValueSleepAnalysisAsleepREM" '
            f'startDate="{start}:00 +0800" endDate="{end}:00 +0800"/>'
            for start, end in [("2026-11-19 22:30", "2026-11-19 23:30"), ("2026-11-19 23:30", f"{DAY} 06:30"),
                               (f"{DAY} 13:00", f"{DAY} 13:30")]) + "</HealthData>").encode()
        path = "/api/import/apple-health/commit?filename=export.xml"
        self.assertEqual(self.client.post(path, content=xml).json()["inserted"], 2)
        self.assertEqual(self.client.post(path, content=xml).json()["skipped"], 2)
        trend = self.client.get(f"/api/trends?category=sleep&days=1&end={DAY}").json()
        self.assertEqual(trend["total"], 8.5)
        self.assertEqual(trend["rhythm"], {"samples": 1, "avg_bedtime": "22:30", "avg_wake": "06:30",
                                           "bedtime_spread_minutes": 0})

    def test_sleep_average_rounds_seconds_and_wraps_midnight(self):
        self.create({**SLEEP, "start_at": "2026-11-19T23:59:00", "end_at": f"{DAY}T05:56:35"})
        self.create({**SLEEP, "start_at": f"{DAY}T00:00:00", "end_at": f"{DAY}T05:56:25"})
        rhythm = self.client.get(f"/api/trends?category=sleep&end={DAY}").json()["rhythm"]
        self.assertEqual((rhythm["avg_bedtime"], rhythm["avg_wake"]), ("00:00", "05:57"))


class AdviceQualityTests(TestCase):
    def test_diet_actions_need_a_real_change_not_just_the_original_food(self):
        request = InterpretIn(category="diet", date=DAY)
        rows = [Record(category="diet", id="meal", occurred_at=WHEN, created_at=WHEN, note="午餐 米饭", value=180, estimated=True)]
        good = ["下次吃米饭时，加一点炒青菜。", "下次吃米饭时，试试把一部分换成藜麦。"]
        bad = ["下次吃米饭时，试试米饭。", "下次吃米饭时，注意搭配就好。", "下次选米饭时，试试均衡饮食。",
               "下次吃米饭时，可以换换搭配。", "下次吃米饭时，把米饭换成米饭。"]
        with patch.object(llm, "configured", return_value=True), patch.object(llm, "chat") as chat:
            for action in good + bad:
                with self.subTest(action=action):
                    reply = {"priority": "diet", "points": {"diet": {"why": "无法判断配菜的量。", "action": action}},
                             "alternative": "也可以把米饭换成一份杂粮饭。", "review": "这周有几次换了配菜？"}
                    chat.return_value = json.dumps(reply), {}
                    result = advisor.build(request, rows, Goals())
                    self.assertEqual(result["mock"], action in bad)
                    if action in bad:
                        self.assertIn("青菜", result["suggestion"])
                        self.assertIn("本机建议", result["fallback_reason"])
            self.assertEqual(chat.call_count, len(good + bad))

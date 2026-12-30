import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app import db, importer, llm, main


JPEG = ("data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a"
        "HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAA"
        "AAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP7//2Q==")
RICE = {"name": "蒸米饭", "low_g": 100, "grams": 150, "high_g": 200}
EGG = {"name": "鸡蛋", "low_g": 40, "grams": 50, "high_g": 60}
MEAL = {"title": "米饭、鸡蛋", "complete": True, "items": [RICE, EGG]}
RECORD = {"category": "diet", "occurred_at": "2026-12-25T18:00:00", "note": "晚饭 米饭、鸡蛋"}


class MealEstimateTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(db, "DB_PATH", Path(tmp) / "test.sqlite"))
        self.config = {"LLM_API_KEY": "fake-only", "LLM_MODEL": "test", "LLM_BASE_URL": "https://model.example"}
        self.enterContext(patch.object(llm, "_load_env", return_value=self.config))
        self.post = self.enterContext(patch("app.llm.httpx.post"))
        self.client = self.enterContext(TestClient(main.app))
        self.service = self.client.get("/api/model/config").json()["service_id"]

    def estimate(self, **params):
        return self.client.post("/api/estimate/ai", json={"service_id": self.service, **params})

    def reply(self, meal):
        self.post.return_value = httpx.Response(200, request=httpx.Request("POST", self.config["LLM_BASE_URL"]),
            json={"choices": [{"message": {"content": json.dumps(meal)}}], "usage": {"total_tokens": 230}})

    def test_text_sends_only_the_selected_description_and_does_not_save(self):
        self.client.post("/api/records", json={**RECORD, "note": "其他日记"}).raise_for_status()
        self.reply(MEAL)
        res = self.estimate(text="  一碗米饭和一个鸡蛋  ")
        res.raise_for_status()
        self.post.assert_called_once()
        messages = self.post.call_args.kwargs["json"]["messages"]
        self.assertEqual(messages[1], {"role": "user", "content": "一碗米饭和一个鸡蛋"})
        self.assertNotIn("其他日记", str(messages))
        self.assertEqual(len(self.client.get("/api/export?format=json").json()), 1)
        data = res.json()
        self.assertFalse(data["mock"])
        basis = data["estimate_basis"]
        self.assertEqual((data["value"], basis["low_kcal"], basis["high_kcal"]), (249, 175, 322))
        self.assertEqual((basis["model"], basis["input_type"], basis["total_tokens"]), ("test", "text", 230))
        self.assertEqual([i["kcal_per_100g"] for i in basis["items"]], [118, 143])

    def test_mixed_sources_and_adjustable_energy_range(self):
        cake = {**RICE, "name": "牛肉饼", "kcal_range": [180, 240, 300]}
        porridge = {**RICE, "name": "黑米粥", "reference": "粳米粥"}
        self.reply({"title": "鸡蛋、牛肉饼、黑米粥", "complete": True, "items": [EGG, cake, porridge]})
        result = self.estimate(text="鸡蛋，牛肉饼，黑米粥").json()
        basis = result["estimate_basis"]
        self.assertEqual((result["value"], basis["low_kcal"], basis["high_kcal"]), (502, 284, 780))
        self.assertNotIn("source_url", basis["items"][1])
        self.assertEqual(basis["items"][2]["reference"], "粳米粥")
        self.client.post("/api/records", json={**RECORD, "value": 502, "estimated": True, "estimate_basis": basis}).raise_for_status()
        self.post.assert_called_once()
        for bad in ({"kcal_range": [300, 240, 180]}, {"kcal_range": [1, 2, 901]}, {"reference": "鸡蛋"}):
            self.reply({**MEAL, "items": [{**cake, **bad}]})
            self.assertEqual(self.estimate(text="牛肉饼").status_code, 400)

    def test_photo_request_returns_and_roundtrips_only_the_basis(self):
        self.reply(MEAL)
        res = self.estimate(image=JPEG)
        res.raise_for_status()
        data = res.json()
        content = self.post.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertEqual([c["type"] for c in content], ["text", "image_url"])
        self.assertEqual(content[1]["image_url"]["url"], JPEG)
        self.assertEqual(data["estimate_basis"]["input_type"], "photo")
        self.assertNotIn("data:image", res.text)
        self.client.post("/api/records", json={**RECORD, "value": data["value"], "estimated": True,
            "estimate_basis": data["estimate_basis"]}).raise_for_status()
        csv = self.client.get("/api/export?format=csv").content.decode("utf-8-sig")
        for excluded in ("data:image", "fake-only", self.service):
            self.assertNotIn(excluded, csv)
        parsed = importer.parse(csv)
        self.assertFalse(parsed["errors"])
        self.assertEqual(parsed["rows"][0]["estimate_basis"], data["estimate_basis"])
        self.post.assert_called_once()

    def test_no_model_request_for_invalid_or_unconfirmed_input(self):
        for params in ({}, {"text": " "}, {"text": "米" * 501}, {"image": JPEG, "text": "米饭"},
                       {"image": "https://example.invalid/food"}, {"image": "data:image/jpeg;base64,AA=="},
                       {"image": "data:image/jpeg;base64,!!"}, {"text": "饭", "service_id": "bad"}):
            with self.subTest(params=params):
                self.assertEqual(self.estimate(**params).status_code, 422)
        self.assertEqual(self.client.post("/api/estimate/ai", json={"text": "米饭"}).status_code, 422)
        self.config.clear()
        self.service = self.client.get("/api/model/config").json()["service_id"]
        self.assertIn("配置模型", self.estimate(text="米饭").json()["detail"])
        self.post.assert_not_called()

    def test_incomplete_unknown_duplicate_and_unsafe_portions_are_not_adopted(self):
        for change in ({"complete": False}, {"items": []}, {"items": [RICE, RICE]}, {"kcal": 123},
                       {"items": [RICE, {**EGG, "name": "未知"}]}, {"items": [{**EGG, "grams": 70}]},
                       {"items": [{**RICE, "grams": "150"}]}, {"items": [{**RICE, "name": "食用油"}]},
                       {"items": [{**RICE, "name": "花生仁", "grams": 1500, "high_g": 1600}]},
                       {"items": [{**RICE, "name": "牛奶", "grams": 1800, "high_g": 2000},
                                  {**RICE, "grams": 1800, "high_g": 2000}]}):
            with self.subTest(change=change):
                self.reply({**MEAL, **change})
                res = self.estimate(text="米饭和鸡蛋")
                self.assertEqual(res.status_code, 400)
                self.assertNotIn("value", res.json())
        self.assertEqual(self.client.get("/api/export?format=json").json(), [])

    def test_rejected_image_surfaces_safe_hint_without_retry(self):
        self.post.return_value = httpx.Response(400, request=httpx.Request("POST", self.config["LLM_BASE_URL"]),
                                               json={"error": {"message": "private message"}})
        res = self.estimate(image=JPEG)
        self.assertEqual(res.status_code, 400)
        self.assertIn("图片输入", res.json()["detail"])
        self.assertNotIn("private message", res.text)
        self.post.assert_called_once()

    def test_changed_model_endpoint_or_key_stops_both_kinds_of_request(self):
        self.client.post("/api/records", json=RECORD).raise_for_status()
        req = {"category": "overview", "date": "2026-12-26"}
        snapshot = self.client.post("/api/interpret/preview", json=req).json()["snapshot"]
        for key in self.config:
            with self.subTest(key=key), patch.dict(self.config, {key: self.config[key] + "-new"}):
                self.assertEqual(self.estimate(text="米饭").status_code, 409)
                self.assertEqual(self.estimate(image=JPEG).status_code, 409)
                res = self.client.post("/api/interpret", json={**req, "snapshot": snapshot, "service_id": self.service})
                self.assertEqual(res.status_code, 409)
        self.post.assert_not_called()

    def test_changed_records_goals_or_scope_require_another_preview(self):
        req = {"category": "overview", "date": "2026-12-26", "days": 91}
        self.assertEqual(self.client.post("/api/interpret", json=req).status_code, 422)
        for operation in ("add", "goals", "scope"):
            preview = self.client.post("/api/interpret/preview", json=req).json()
            if operation == "add":
                self.client.post("/api/records", json=RECORD).raise_for_status()
            elif operation == "goals":
                self.client.put("/api/goals", json={"target_sleep_hours": 8}).raise_for_status()
            else:
                req["priority"] = "diet"
            res = self.client.post("/api/interpret", json={**req, "service_id": self.service, "snapshot": preview["snapshot"]})
            self.assertEqual(res.status_code, 409)
            self.assertIn("未发送", res.json()["detail"])
        self.post.assert_not_called()

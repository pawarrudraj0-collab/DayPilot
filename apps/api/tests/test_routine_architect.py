import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.services.ai_service import AiService, get_ai_service


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _make_jwt(user_id: str) -> str:
    secret = get_settings().supabase_jwt_secret
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = _b64url(json.dumps({"sub": user_id, "exp": int(time.time()) + 300}).encode())
    signing_input = f"{header}.{payload}".encode()
    sig = _b64url(hmac.new(secret.encode(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


class FakeArchitectProvider:
    def __init__(
        self,
        response_text: str | None = None,
        transcript_text: str | None = None,
        should_fail: bool = False,
    ) -> None:
        self.response_text = response_text or "{}"
        self.transcript_text = transcript_text or ""
        self.should_fail = should_fail

    def generate_structured_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_schema: dict[str, Any],
    ) -> str:
        if self.should_fail:
            raise RuntimeError("Gemini unavailable")
        return self.response_text

    def transcribe_audio(self, audio_bytes: bytes, mime_type: str) -> str:
        if self.should_fail:
            raise RuntimeError("Transcription unavailable")
        return self.transcript_text


def test_routine_architect_requires_auth() -> None:
    client = TestClient(app)
    res = client.post("/v1/ai/routine-architect", json={"transcript": "Wake up at 6 AM"})
    assert res.status_code == 401


def test_routine_architect_gemini_structured_plan() -> None:
    payload = {
        "wake_time": "05:45",
        "sleep_time": "22:30",
        "water_goal_liters": 3.0,
        "fixed_blocks": [
            {
                "title": "College (Lunch included)",
                "estimated_minutes": 420,
                "priority_level": 1,
                "category": "anchor",
                "is_fixed": True,
                "fixed_start_time": "09:00",
                "fixed_end_time": "16:00",
                "loud_reminder": True,
            }
        ],
        "flexible_tasks": [
            {
                "title": "Revision",
                "estimated_minutes": 60,
                "priority_level": 1,
                "category": "study",
                "is_fixed": False,
                "loud_reminder": True,
            },
            {
                "title": "Home Workout",
                "estimated_minutes": 45,
                "priority_level": 2,
                "category": "fitness",
                "is_fixed": False,
                "loud_reminder": True,
            },
        ],
        "hydration_reminders": [
            {"time": "06:30", "amount_ml": 500, "label": "Morning water"},
            {"time": "16:30", "amount_ml": 500, "label": "Post-college water"},
        ],
        "variants": [
            {
                "id": "option_a",
                "name": "Option A: Study-First Evening",
                "summary": "Revision before workout",
                "items": [
                    {
                        "title": "Revision",
                        "estimated_minutes": 60,
                        "priority_level": 1,
                        "category": "study",
                        "is_fixed": True,
                        "fixed_start_time": "17:30",
                        "fixed_end_time": "18:30",
                        "loud_reminder": True,
                    }
                ],
            },
            {
                "id": "option_b",
                "name": "Option B: Workout-First Evening",
                "summary": "Workout before revision",
                "items": [
                    {
                        "title": "Home Workout",
                        "estimated_minutes": 45,
                        "priority_level": 2,
                        "category": "fitness",
                        "is_fixed": True,
                        "fixed_start_time": "17:30",
                        "fixed_end_time": "18:15",
                        "loud_reminder": True,
                    }
                ],
            },
        ],
    }
    fake_service = AiService(provider=FakeArchitectProvider(response_text=json.dumps(payload)))
    app.dependency_overrides[get_ai_service] = lambda: fake_service
    try:
        client = TestClient(app)
        token = _make_jwt("architect-user-1")
        res = client.post(
            "/v1/ai/routine-architect",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "transcript": "Wake up at 5:45 AM, college 9 AM to 4 PM with lunch, drink 3L water",
                "timezone": "Asia/Kolkata",
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "ok"
        assert body["plan"]["wake_time"] == "05:45"
        assert body["plan"]["water_goal_liters"] == 3.0
        assert len(body["plan"]["variants"]) == 2
        assert len(body["plan"]["hydration_reminders"]) == 2
    finally:
        app.dependency_overrides.clear()


def test_routine_architect_deterministic_fallback_and_hydration() -> None:
    fake_service = AiService(
        provider=FakeArchitectProvider(should_fail=True),
        fallback_provider=FakeArchitectProvider(should_fail=True),
    )
    app.dependency_overrides[get_ai_service] = lambda: fake_service
    try:
        client = TestClient(app)
        token = _make_jwt("architect-user-2")
        res = client.post(
            "/v1/ai/routine-architect",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "transcript": (
                    "Wake up at 5:45 AM, college 9 AM to 4 PM with lunch included, "
                    "home at 5 PM, freshen up, chores, revision, home workout, dinner, "
                    "and drink 3L water."
                ),
                "timezone": "Asia/Kolkata",
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "fallback"
        plan = body["plan"]
        assert plan["wake_time"] == "05:45"
        assert plan["water_goal_liters"] == 3.0
        assert any("College" in blk["title"] for blk in plan["fixed_blocks"])
        assert len(plan["variants"]) == 2
        assert plan["variants"][0]["id"] == "option_a"
        assert plan["variants"][1]["id"] == "option_b"

        total_ml = sum(h["amount_ml"] for h in plan["hydration_reminders"])
        assert total_ml == 3000
        # Hydration checkpoints avoid 09:00-16:00 busy window
        for checkpoint in plan["hydration_reminders"]:
            hh, mm = map(int, checkpoint["time"].split(":"))
            minute_of_day = hh * 60 + mm
            assert not (9 * 60 <= minute_of_day < 16 * 60)
    finally:
        app.dependency_overrides.clear()


def test_transcribe_endpoint_ok_and_fallback() -> None:
    fake_service = AiService(
        provider=FakeArchitectProvider(transcript_text="Wake up at 6 AM and study")
    )
    app.dependency_overrides[get_ai_service] = lambda: fake_service
    try:
        client = TestClient(app)
        token = _make_jwt("architect-user-3")
        res = client.post(
            "/v1/ai/transcribe",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "audio_base64": base64.b64encode(b"fake-audio-bytes").decode("ascii"),
                "mime_type": "audio/m4a",
            },
        )
        assert res.status_code == 200
        assert res.json()["status"] == "ok"
        assert res.json()["transcript"] == "Wake up at 6 AM and study"
    finally:
        app.dependency_overrides.clear()


def test_routine_architect_rejects_invalid_dates_and_times() -> None:
    client = TestClient(app)
    token = _make_jwt("architect-user-4")

    res_bad_wake = client.post(
        "/v1/ai/routine-architect",
        headers={"Authorization": f"Bearer {token}"},
        json={"transcript": "Study", "wake_time": "25:99"},
    )
    assert res_bad_wake.status_code == 422

    res_bad_ref = client.post(
        "/v1/ai/routine-architect",
        headers={"Authorization": f"Bearer {token}"},
        json={"transcript": "Study", "reference_date": "not-a-date"},
    )
    assert res_bad_ref.status_code == 422

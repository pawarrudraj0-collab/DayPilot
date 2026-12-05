import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.services.push_service import PushService, get_push_service
from app.services.sync_service import SyncService, get_sync_service


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _make_jwt(user_id: str) -> str:
    secret = get_settings().supabase_jwt_secret
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = _b64url(json.dumps({"sub": user_id, "exp": int(time.time()) + 300}).encode())
    signing_input = f"{header}.{payload}".encode()
    sig = _b64url(hmac.new(secret.encode(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


class FakePushTransport:
    def __init__(self) -> None:
        self.sent_batches: list[list[dict[str, Any]]] = []

    def send_messages(self, messages: list[dict[str, Any]]) -> tuple[int, int]:
        self.sent_batches.append(messages)
        return (len(messages), 0)


def test_push_endpoints_require_auth() -> None:
    client = TestClient(app)
    assert (
        client.post(
            "/v1/devices/push-token",
            json={"expo_push_token": "ExponentPushToken[abc]", "platform": "android"},
        ).status_code
        == 401
    )
    assert client.post("/v1/notifications/dispatch-due", json={}).status_code == 401


def test_register_push_token_and_dispatch_due_notifications() -> None:
    transport = FakePushTransport()
    push_service = PushService(transport=transport)
    sync_service = SyncService()
    app.dependency_overrides[get_push_service] = lambda: push_service
    app.dependency_overrides[get_sync_service] = lambda: sync_service

    headers = {"Authorization": f"Bearer {_make_jwt('user-push-1')}"}
    client = TestClient(app)

    try:
        reg_res = client.post(
            "/v1/devices/push-token",
            headers=headers,
            json={
                "expo_push_token": "ExponentPushToken[device-1]",
                "platform": "android",
                "device_name": "Pixel 8",
            },
        )
        assert reg_res.status_code == 200
        token_id = reg_res.json()["token_id"]

        # Re-registering same token is idempotent
        reg_res2 = client.post(
            "/v1/devices/push-token",
            headers=headers,
            json={
                "expo_push_token": "ExponentPushToken[device-1]",
                "platform": "android",
            },
        )
        assert reg_res2.status_code == 200
        assert reg_res2.json()["token_id"] == token_id
        assert len(push_service.list_tokens("user-push-1")) == 1

        # Push one due block and one far-future block
        client.post(
            "/v1/sync/push",
            headers=headers,
            json={
                "operations": [
                    {
                        "op_id": "op-due",
                        "entity_type": "schedule_block",
                        "entity_id": "blk-due",
                        "operation": "create",
                        "client_version": 1,
                        "payload": {
                            "id": "blk-due",
                            "title": "Study Session",
                            "startAt": "2026-12-05T09:02:00Z",
                            "endAt": "2026-12-05T10:02:00Z",
                            "status": "planned",
                        },
                    },
                    {
                        "op_id": "op-later",
                        "entity_type": "schedule_block",
                        "entity_id": "blk-later",
                        "operation": "create",
                        "client_version": 1,
                        "payload": {
                            "id": "blk-later",
                            "title": "Evening Gym",
                            "startAt": "2026-12-05T18:00:00Z",
                            "endAt": "2026-12-05T19:00:00Z",
                            "status": "planned",
                        },
                    },
                ]
            },
        )

        dispatch_res = client.post(
            "/v1/notifications/dispatch-due",
            headers=headers,
            json={"now_iso": "2026-12-05T09:00:00Z", "window_minutes": 5},
        )
        assert dispatch_res.status_code == 200
        body = dispatch_res.json()
        assert body["status"] == "ok"
        assert body["sent_count"] == 1
        assert body["failed_count"] == 0
        assert len(transport.sent_batches) == 1
        assert transport.sent_batches[0][0]["to"] == "ExponentPushToken[device-1]"
        assert "Study Session" in transport.sent_batches[0][0]["title"]
    finally:
        app.dependency_overrides.clear()

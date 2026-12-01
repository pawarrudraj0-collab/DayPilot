import base64
import hashlib
import hmac
import json
import time

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.services.sync_service import SyncService, get_sync_service


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _make_hs256_jwt(user_id: str, secret: str) -> str:
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    payload = _b64url(
        json.dumps({"sub": user_id, "exp": int(time.time()) + 3600}).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode()
    sig = _b64url(hmac.new(secret.encode(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def _setup_client() -> tuple[TestClient, dict[str, str]]:
    service = SyncService()
    app.dependency_overrides[get_sync_service] = lambda: service
    secret = get_settings().supabase_jwt_secret
    token = _make_hs256_jwt("user-123", secret)
    return TestClient(app), {"Authorization": f"Bearer {token}"}


def test_sync_and_profile_reject_unauthenticated() -> None:
    client = TestClient(app)
    assert client.post("/v1/sync/push", json={"operations": []}).status_code == 401
    assert client.get("/v1/sync/pull").status_code == 401
    assert client.get("/v1/profile/preferences").status_code == 401


def test_sync_push_idempotency_and_version_conflict() -> None:
    client, headers = _setup_client()
    try:
        push_payload = {
            "operations": [
                {
                    "op_id": "op-1",
                    "entity_type": "task",
                    "entity_id": "task-1",
                    "operation": "create",
                    "client_version": 1,
                    "base_updated_at": None,
                    "payload": {
                        "id": "task-1",
                        "title": "Plan sprint",
                        "estimatedMinutes": 45,
                        "updatedAt": "2026-12-01T10:00:00.000Z",
                    },
                }
            ]
        }

        res1 = client.post("/v1/sync/push", json=push_payload, headers=headers)
        assert res1.status_code == 200
        assert res1.json()["acked_op_ids"] == ["op-1"]
        assert res1.json()["conflicts"] == []

        # Replay same op_id -> idempotent ack
        res_replay = client.post("/v1/sync/push", json=push_payload, headers=headers)
        assert res_replay.status_code == 200
        assert res_replay.json()["acked_op_ids"] == ["op-1"]
        assert res_replay.json()["conflicts"] == []

        # Push stale client_version=1 with a new op_id -> version_conflict
        conflict_payload = {
            "operations": [
                {
                    "op_id": "op-2",
                    "entity_type": "task",
                    "entity_id": "task-1",
                    "operation": "update",
                    "client_version": 1,
                    "base_updated_at": "2026-12-01T09:00:00.000Z",
                    "payload": {
                        "id": "task-1",
                        "title": "Stale edit",
                        "updatedAt": "2026-12-01T10:05:00.000Z",
                    },
                }
            ]
        }

        res_conflict = client.post("/v1/sync/push", json=conflict_payload, headers=headers)
        assert res_conflict.status_code == 200
        body = res_conflict.json()
        assert body["acked_op_ids"] == []
        assert len(body["conflicts"]) == 1
        assert body["conflicts"][0]["reason"] == "version_conflict"
        assert body["conflicts"][0]["server_version"] == 1
    finally:
        app.dependency_overrides.clear()


def test_sync_incremental_pull_and_profile_preferences() -> None:
    client, headers = _setup_client()
    try:
        client.post(
            "/v1/sync/push",
            headers=headers,
            json={
                "operations": [
                    {
                        "op_id": "op-a",
                        "entity_type": "task",
                        "entity_id": "task-a",
                        "operation": "create",
                        "client_version": 1,
                        "base_updated_at": None,
                        "payload": {
                            "id": "task-a",
                            "title": "First",
                            "updatedAt": "2026-12-01T10:00:00.000Z",
                        },
                    },
                    {
                        "op_id": "op-b",
                        "entity_type": "task",
                        "entity_id": "task-b",
                        "operation": "create",
                        "client_version": 1,
                        "base_updated_at": None,
                        "payload": {
                            "id": "task-b",
                            "title": "Second",
                            "updatedAt": "2026-12-01T11:00:00.000Z",
                        },
                    },
                ]
            },
        )

        pull_all = client.get("/v1/sync/pull", headers=headers)
        assert pull_all.status_code == 200
        assert [c["entity_id"] for c in pull_all.json()["changes"]] == ["task-a", "task-b"]

        pull_since = client.get(
            "/v1/sync/pull",
            params={"since": "2026-12-01T10:00:00.000Z"},
            headers=headers,
        )
        assert pull_since.status_code == 200
        assert [c["entity_id"] for c in pull_since.json()["changes"]] == ["task-b"]

        put_prefs = client.put(
            "/v1/profile/preferences",
            headers=headers,
            json={"work_start_minute": 480, "default_buffer_minutes": 15, "timezone": "UTC"},
        )
        assert put_prefs.status_code == 200
        assert put_prefs.json()["work_start_minute"] == 480

        get_prefs = client.get("/v1/profile/preferences", headers=headers)
        assert get_prefs.status_code == 200
        assert get_prefs.json()["default_buffer_minutes"] == 15
    finally:
        app.dependency_overrides.clear()

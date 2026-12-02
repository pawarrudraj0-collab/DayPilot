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


def _make_jwt(payload_dict: dict[str, object], secret: str) -> str:
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = _b64url(json.dumps(payload_dict).encode())
    signing_input = f"{header}.{payload}".encode()
    sig = _b64url(hmac.new(secret.encode(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def test_request_id_header_is_attached_and_preserved() -> None:
    client = TestClient(app)
    res_generated = client.get("/v1/health")
    assert res_generated.status_code == 200
    assert "X-Request-ID" in res_generated.headers
    assert len(res_generated.headers["X-Request-ID"]) > 0

    res_echoed = client.get("/v1/health", headers={"X-Request-ID": "req-custom-123"})
    assert res_echoed.status_code == 200
    assert res_echoed.headers["X-Request-ID"] == "req-custom-123"


def test_malformed_and_expired_auth_headers_rejected() -> None:
    client = TestClient(app)
    secret = get_settings().supabase_jwt_secret

    assert client.get("/v1/sync/pull", headers={"Authorization": "Basic abc"}).status_code == 401
    assert (
        client.get("/v1/sync/pull", headers={"Authorization": "Bearer not-a-jwt"}).status_code
        == 401
    )

    wrong_sig = _make_jwt({"sub": "user-1", "exp": int(time.time()) + 300}, "wrong-secret")
    assert (
        client.get("/v1/sync/pull", headers={"Authorization": f"Bearer {wrong_sig}"}).status_code
        == 401
    )

    expired = _make_jwt({"sub": "user-1", "exp": int(time.time()) - 60}, secret)
    assert (
        client.get("/v1/sync/pull", headers={"Authorization": f"Bearer {expired}"}).status_code
        == 401
    )

    missing_sub = _make_jwt({"exp": int(time.time()) + 300}, secret)
    assert (
        client.get("/v1/sync/pull", headers={"Authorization": f"Bearer {missing_sub}"}).status_code
        == 401
    )

    alg_none_header = _b64url(json.dumps({"alg": "none", "typ": "JWT"}).encode())
    alg_none_payload = _b64url(
        json.dumps({"sub": "user-1", "exp": int(time.time()) + 300}).encode()
    )
    alg_none_token = f"{alg_none_header}.{alg_none_payload}."
    assert (
        client.get(
            "/v1/sync/pull", headers={"Authorization": f"Bearer {alg_none_token}"}
        ).status_code
        == 401
    )


def test_production_rejects_default_dev_jwt_secret() -> None:
    from app.core.config import Settings, get_settings

    app.dependency_overrides[get_settings] = lambda: Settings(
        app_env="production",
        supabase_jwt_secret="dev-insecure-jwt-secret-change-in-prod",
    )
    client = TestClient(app)
    try:
        res = client.get("/v1/sync/pull", headers={"Authorization": "Bearer any.token.here"})
        assert res.status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_invalid_payloads_rejected_with_422() -> None:
    secret = get_settings().supabase_jwt_secret
    token = _make_jwt({"sub": "user-valid", "exp": int(time.time()) + 300}, secret)
    headers = {"Authorization": f"Bearer {token}"}
    client = TestClient(app)

    bad_push = client.post(
        "/v1/sync/push",
        headers=headers,
        json={
            "operations": [
                {
                    "op_id": "op-bad",
                    "entity_type": "unknown_table",
                    "entity_id": "id-1",
                    "operation": "create",
                    "client_version": 0,
                    "payload": {},
                }
            ]
        },
    )
    assert bad_push.status_code == 422

    bad_prefs = client.put(
        "/v1/profile/preferences",
        headers=headers,
        json={"work_start_minute": 2000, "default_buffer_minutes": -5},
    )
    assert bad_prefs.status_code == 422


def test_cross_user_isolation() -> None:
    service = SyncService()
    app.dependency_overrides[get_sync_service] = lambda: service
    secret = get_settings().supabase_jwt_secret
    token_a = _make_jwt({"sub": "user-a", "exp": int(time.time()) + 300}, secret)
    token_b = _make_jwt({"sub": "user-b", "exp": int(time.time()) + 300}, secret)
    client = TestClient(app)

    try:
        client.post(
            "/v1/sync/push",
            headers={"Authorization": f"Bearer {token_a}"},
            json={
                "operations": [
                    {
                        "op_id": "op-a-1",
                        "entity_type": "task",
                        "entity_id": "secret-task-a",
                        "operation": "create",
                        "client_version": 1,
                        "payload": {"id": "secret-task-a", "title": "Private A"},
                    }
                ]
            },
        )
        client.put(
            "/v1/profile/preferences",
            headers={"Authorization": f"Bearer {token_a}"},
            json={"default_buffer_minutes": 25},
        )

        pull_b = client.get("/v1/sync/pull", headers={"Authorization": f"Bearer {token_b}"})
        assert pull_b.status_code == 200
        assert pull_b.json()["changes"] == []

        prefs_b = client.get(
            "/v1/profile/preferences", headers={"Authorization": f"Bearer {token_b}"}
        )
        assert prefs_b.status_code == 200
        assert prefs_b.json()["default_buffer_minutes"] == 10
    finally:
        app.dependency_overrides.clear()

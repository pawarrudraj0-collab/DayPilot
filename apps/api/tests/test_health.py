from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_check() -> None:
    response = client.get("/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_cors_preflight_allowed_origin() -> None:
    response = client.options(
        "/v1/health",
        headers={
            "Origin": "http://localhost:8081",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:8081"


def test_readiness_check_returns_non_secret_booleans() -> None:
    response = client.get("/v1/health/ready")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert "app_env" in body
    assert isinstance(body["supabase_configured"], bool)
    assert isinstance(body["ai_configured"], bool)
    assert "supabase_jwt_secret" not in body
    assert "gemini_api_key" not in body

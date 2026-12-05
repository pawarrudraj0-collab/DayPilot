from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/health/ready")
def readiness_check(
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict[str, object]:
    return {
        "status": "ok",
        "app_env": settings.app_env,
        "supabase_configured": bool(settings.supabase_url and settings.supabase_anon_key),
        "ai_configured": bool(settings.gemini_api_key or settings.gemini_fallback_api_key),
    }

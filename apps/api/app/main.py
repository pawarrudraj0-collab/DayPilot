from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.routes.ai import router as ai_router
from app.api.v1.routes.health import router as health_router
from app.api.v1.routes.notifications import router as notifications_router
from app.api.v1.routes.profile import router as profile_router
from app.api.v1.routes.sync import router as sync_router
from app.core.config import get_settings
from app.core.middleware import RequestIdAndErrorMiddleware


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        debug=settings.debug,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(RequestIdAndErrorMiddleware)
    app.include_router(health_router, prefix=settings.api_v1_prefix)
    app.include_router(profile_router, prefix=settings.api_v1_prefix)
    app.include_router(sync_router, prefix=settings.api_v1_prefix)
    app.include_router(ai_router, prefix=settings.api_v1_prefix)
    app.include_router(notifications_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()

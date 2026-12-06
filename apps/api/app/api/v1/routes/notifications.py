import hmac
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.notifications import (
    DispatchDueRequest,
    DispatchDueResponse,
    RegisterPushTokenRequest,
    RegisterPushTokenResponse,
)
from app.services.push_service import PushService, get_push_service
from app.services.sync_service import SyncService, get_sync_service

router = APIRouter(tags=["notifications"])


@router.post("/devices/push-token", response_model=RegisterPushTokenResponse)
def register_device_push_token(
    body: RegisterPushTokenRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    push_service: Annotated[PushService, Depends(get_push_service)],
) -> RegisterPushTokenResponse:
    return push_service.register_token(user.user_id, body)


@router.post("/notifications/dispatch-due", response_model=DispatchDueResponse)
def dispatch_due_notifications(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    push_service: Annotated[PushService, Depends(get_push_service)],
    sync_service: Annotated[SyncService, Depends(get_sync_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_cron_secret: Annotated[str | None, Header(alias="X-Cron-Secret")] = None,
    body: DispatchDueRequest | None = None,
) -> DispatchDueResponse:
    if settings.cron_secret and x_cron_secret is not None:
        if not hmac.compare_digest(x_cron_secret, settings.cron_secret):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid cron secret",
            )
    req = body or DispatchDueRequest()
    return push_service.dispatch_due_notifications(
        user_id=user.user_id,
        sync_service=sync_service,
        now_iso=req.now_iso,
        window_minutes=req.window_minutes,
    )

from typing import Annotated

from fastapi import APIRouter, Depends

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
    body: DispatchDueRequest | None = None,
) -> DispatchDueResponse:
    req = body or DispatchDueRequest()
    return push_service.dispatch_due_notifications(
        user_id=user.user_id,
        sync_service=sync_service,
        now_iso=req.now_iso,
        window_minutes=req.window_minutes,
    )

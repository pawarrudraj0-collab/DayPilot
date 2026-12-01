from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.sync import SyncPullResponse, SyncPushRequest, SyncPushResponse
from app.services.sync_service import SyncService, get_sync_service

router = APIRouter(prefix="/sync", tags=["sync"])


@router.post("/push", response_model=SyncPushResponse)
def push_sync_operations(
    body: SyncPushRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    sync_service: Annotated[SyncService, Depends(get_sync_service)],
) -> SyncPushResponse:
    return sync_service.push_operations(user.user_id, body.operations)


@router.get("/pull", response_model=SyncPullResponse)
def pull_sync_changes(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    sync_service: Annotated[SyncService, Depends(get_sync_service)],
    since: str | None = Query(default=None),
) -> SyncPullResponse:
    return sync_service.pull_changes(user.user_id, since=since)

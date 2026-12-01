from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.sync import ProfilePreferencesResponse, ProfilePreferencesUpdate
from app.services.sync_service import SyncService, get_sync_service

router = APIRouter(prefix="/profile", tags=["profile"])


@router.get("/preferences", response_model=ProfilePreferencesResponse)
def get_preferences(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    sync_service: Annotated[SyncService, Depends(get_sync_service)],
) -> ProfilePreferencesResponse:
    return sync_service.get_preferences(user.user_id)


@router.put("/preferences", response_model=ProfilePreferencesResponse)
def update_preferences(
    body: ProfilePreferencesUpdate,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    sync_service: Annotated[SyncService, Depends(get_sync_service)],
) -> ProfilePreferencesResponse:
    return sync_service.upsert_preferences(user.user_id, body)

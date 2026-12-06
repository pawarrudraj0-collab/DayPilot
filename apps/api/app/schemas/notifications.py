from typing import Literal

from pydantic import BaseModel, Field


class RegisterPushTokenRequest(BaseModel):
    expo_push_token: str = Field(min_length=10, max_length=255, pattern=r"^[^\s]+$")
    platform: Literal["android", "ios", "web"]
    device_name: str | None = Field(default=None, max_length=120)


class RegisterPushTokenResponse(BaseModel):
    status: Literal["ok"]
    token_id: str
    platform: Literal["android", "ios", "web"]


class DispatchDueRequest(BaseModel):
    now_iso: str | None = Field(default=None, max_length=64)
    window_minutes: int = Field(default=5, ge=1, le=60)


class DispatchDueResponse(BaseModel):
    status: Literal["ok", "skipped"]
    sent_count: int = 0
    failed_count: int = 0
    reason: str | None = None

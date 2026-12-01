from typing import Any, Literal

from pydantic import BaseModel, Field

SyncEntityType = Literal[
    "user_preferences",
    "task",
    "recurrence_rule",
    "schedule_block",
    "notification_schedule",
]
SyncOperationType = Literal["create", "update", "delete"]


class SyncPushOperation(BaseModel):
    op_id: str = Field(min_length=1)
    entity_type: SyncEntityType
    entity_id: str = Field(min_length=1)
    operation: SyncOperationType
    payload: dict[str, Any]
    client_version: int = Field(ge=1)
    base_updated_at: str | None = None


class SyncPushRequest(BaseModel):
    operations: list[SyncPushOperation] = Field(default_factory=list)


class SyncConflict(BaseModel):
    op_id: str
    entity_type: SyncEntityType
    entity_id: str
    reason: Literal["version_conflict"]
    server_version: int
    server_updated_at: str
    server_record: dict[str, Any]


class SyncPushResponse(BaseModel):
    acked_op_ids: list[str]
    conflicts: list[SyncConflict]
    server_time: str


class SyncChangeRecord(BaseModel):
    entity_type: SyncEntityType
    entity_id: str
    version: int
    updated_at: str
    deleted_at: str | None = None
    payload: dict[str, Any]


class SyncPullResponse(BaseModel):
    changes: list[SyncChangeRecord]
    server_cursor: str


class ProfilePreferencesResponse(BaseModel):
    id: str = "default"
    work_start_minute: int = Field(default=540, ge=0, lt=1440)
    work_end_minute: int = Field(default=1020, gt=0, le=1440)
    default_buffer_minutes: int = Field(default=10, ge=0)
    timezone: str = "UTC"
    notifications_enabled: bool = True
    version: int = 1
    updated_at: str


class ProfilePreferencesUpdate(BaseModel):
    work_start_minute: int | None = Field(default=None, ge=0, lt=1440)
    work_end_minute: int | None = Field(default=None, gt=0, le=1440)
    default_buffer_minutes: int | None = Field(default=None, ge=0)
    timezone: str | None = None
    notifications_enabled: bool | None = None

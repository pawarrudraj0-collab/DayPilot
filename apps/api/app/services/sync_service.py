from datetime import UTC, datetime
from typing import Any

from app.schemas.sync import (
    ProfilePreferencesResponse,
    ProfilePreferencesUpdate,
    SyncChangeRecord,
    SyncConflict,
    SyncEntityType,
    SyncPullResponse,
    SyncPushOperation,
    SyncPushResponse,
)


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


class SyncService:
    """In-memory per-user sync & profile store for V1 API and tests."""

    def __init__(self) -> None:
        self._receipts: dict[str, set[str]] = {}
        self._entities: dict[str, dict[tuple[SyncEntityType, str], SyncChangeRecord]] = {}

    def _user_entities(self, user_id: str) -> dict[tuple[SyncEntityType, str], SyncChangeRecord]:
        return self._entities.setdefault(user_id, {})

    def _user_receipts(self, user_id: str) -> set[str]:
        return self._receipts.setdefault(user_id, set())

    def push_operations(
        self, user_id: str, operations: list[SyncPushOperation]
    ) -> SyncPushResponse:
        receipts = self._user_receipts(user_id)
        entities = self._user_entities(user_id)

        acked_op_ids: list[str] = []
        conflicts: list[SyncConflict] = []

        for op in operations:
            if op.op_id in receipts:
                acked_op_ids.append(op.op_id)
                continue

            key = (op.entity_type, op.entity_id)
            existing = entities.get(key)

            if existing is not None and op.client_version <= existing.version:
                conflicts.append(
                    SyncConflict(
                        op_id=op.op_id,
                        entity_type=op.entity_type,
                        entity_id=op.entity_id,
                        reason="version_conflict",
                        server_version=existing.version,
                        server_updated_at=existing.updated_at,
                        server_record=existing.payload,
                    )
                )
                continue

            now_iso = _utc_now_iso()
            updated_at = str(op.payload.get("updatedAt") or op.payload.get("updated_at") or now_iso)
            deleted_at = op.payload.get("deletedAt") or op.payload.get("deleted_at")
            if op.operation == "delete" and not deleted_at:
                deleted_at = now_iso

            entities[key] = SyncChangeRecord(
                entity_type=op.entity_type,
                entity_id=op.entity_id,
                version=op.client_version,
                updated_at=updated_at,
                deleted_at=str(deleted_at) if deleted_at else None,
                payload=dict(op.payload),
            )
            receipts.add(op.op_id)
            acked_op_ids.append(op.op_id)

        return SyncPushResponse(
            acked_op_ids=acked_op_ids,
            conflicts=conflicts,
            server_time=_utc_now_iso(),
        )

    def pull_changes(self, user_id: str, since: str | None = None) -> SyncPullResponse:
        entities = self._user_entities(user_id)
        changes = [
            record
            for record in entities.values()
            if since is None or record.updated_at > since
        ]
        changes.sort(key=lambda r: (r.updated_at, r.entity_type, r.entity_id))
        cursor = changes[-1].updated_at if changes else (since or _utc_now_iso())
        return SyncPullResponse(changes=changes, server_cursor=cursor)

    def get_preferences(self, user_id: str) -> ProfilePreferencesResponse:
        entities = self._user_entities(user_id)
        record = entities.get(("user_preferences", "default"))
        if not record:
            return ProfilePreferencesResponse(updated_at=_utc_now_iso())
        payload: dict[str, Any] = record.payload
        return ProfilePreferencesResponse(
            id="default",
            work_start_minute=int(
                payload.get("workStartMinute", payload.get("work_start_minute", 540))
            ),
            work_end_minute=int(
                payload.get("workEndMinute", payload.get("work_end_minute", 1020))
            ),
            default_buffer_minutes=int(
                payload.get("defaultBufferMinutes", payload.get("default_buffer_minutes", 10))
            ),
            timezone=str(payload.get("timezone", "UTC")),
            notifications_enabled=bool(
                payload.get("notificationsEnabled", payload.get("notifications_enabled", True))
            ),
            version=record.version,
            updated_at=record.updated_at,
        )

    def upsert_preferences(
        self, user_id: str, update: ProfilePreferencesUpdate
    ) -> ProfilePreferencesResponse:
        current = self.get_preferences(user_id)
        entities = self._user_entities(user_id)
        existing = entities.get(("user_preferences", "default"))
        next_version = (existing.version + 1) if existing else 1
        now_iso = _utc_now_iso()

        merged = ProfilePreferencesResponse(
            id="default",
            work_start_minute=update.work_start_minute
            if update.work_start_minute is not None
            else current.work_start_minute,
            work_end_minute=update.work_end_minute
            if update.work_end_minute is not None
            else current.work_end_minute,
            default_buffer_minutes=update.default_buffer_minutes
            if update.default_buffer_minutes is not None
            else current.default_buffer_minutes,
            timezone=update.timezone if update.timezone is not None else current.timezone,
            notifications_enabled=update.notifications_enabled
            if update.notifications_enabled is not None
            else current.notifications_enabled,
            version=next_version,
            updated_at=now_iso,
        )

        entities[("user_preferences", "default")] = SyncChangeRecord(
            entity_type="user_preferences",
            entity_id="default",
            version=next_version,
            updated_at=now_iso,
            payload=merged.model_dump(),
        )
        return merged


_sync_service = SyncService()


def get_sync_service() -> SyncService:
    return _sync_service

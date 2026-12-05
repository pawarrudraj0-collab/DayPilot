import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

import httpx

from app.schemas.notifications import (
    DispatchDueResponse,
    RegisterPushTokenRequest,
    RegisterPushTokenResponse,
)
from app.services.sync_service import SyncService

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


class PushTransport(Protocol):
    def send_messages(self, messages: list[dict[str, Any]]) -> tuple[int, int]: ...


class ExpoPushTransport:
    def __init__(self, timeout_seconds: float = 10.0) -> None:
        self._timeout_seconds = timeout_seconds

    def send_messages(self, messages: list[dict[str, Any]]) -> tuple[int, int]:
        if not messages:
            return (0, 0)
        try:
            with httpx.Client(timeout=self._timeout_seconds) as client:
                response = client.post(
                    EXPO_PUSH_URL,
                    json=messages,
                    headers={"Content-Type": "application/json"},
                )
                if response.status_code >= 400:
                    return (0, len(messages))
                return (len(messages), 0)
        except Exception:
            return (0, len(messages))


@dataclass
class StoredDeviceToken:
    token_id: str
    user_id: str
    expo_push_token: str
    platform: str
    device_name: str | None
    updated_at: str


def _parse_iso(ts: str) -> datetime | None:
    try:
        normalized = ts.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
    except ValueError:
        return None


class PushService:
    def __init__(self, transport: PushTransport | None = None) -> None:
        self._transport: PushTransport = transport or ExpoPushTransport()
        self._tokens: dict[str, dict[str, StoredDeviceToken]] = {}

    def register_token(
        self, user_id: str, req: RegisterPushTokenRequest
    ) -> RegisterPushTokenResponse:
        user_tokens = self._tokens.setdefault(user_id, {})
        token_hash = hashlib.sha256(f"{user_id}:{req.expo_push_token}".encode()).hexdigest()[:16]
        token_id = f"dpt_{token_hash}"
        user_tokens[req.expo_push_token] = StoredDeviceToken(
            token_id=token_id,
            user_id=user_id,
            expo_push_token=req.expo_push_token,
            platform=req.platform,
            device_name=req.device_name,
            updated_at=datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        )
        return RegisterPushTokenResponse(
            status="ok",
            token_id=token_id,
            platform=req.platform,
        )

    def list_tokens(self, user_id: str) -> list[StoredDeviceToken]:
        return list(self._tokens.get(user_id, {}).values())

    def dispatch_due_notifications(
        self,
        user_id: str,
        sync_service: SyncService,
        now_iso: str | None = None,
        window_minutes: int = 5,
    ) -> DispatchDueResponse:
        tokens = self.list_tokens(user_id)
        if not tokens:
            return DispatchDueResponse(
                status="skipped",
                sent_count=0,
                failed_count=0,
                reason="No registered push tokens for user",
            )

        now_dt = _parse_iso(now_iso) if now_iso else datetime.now(UTC)
        if now_dt is None:
            now_dt = datetime.now(UTC)
        window_start = now_dt - timedelta(minutes=1)
        window_end = now_dt + timedelta(minutes=window_minutes)

        pull_res = sync_service.pull_changes(user_id, since=None)
        messages: list[dict[str, Any]] = []

        for change in pull_res.changes:
            if change.entity_type != "schedule_block" or change.deleted_at is not None:
                continue
            status_val = change.payload.get("status", "planned")
            if status_val != "planned":
                continue

            start_raw = str(
                change.payload.get("startAt") or change.payload.get("start_at") or ""
            )
            start_dt = _parse_iso(start_raw)
            if start_dt is None:
                continue

            if window_start <= start_dt <= window_end:
                title = str(change.payload.get("title") or "Scheduled Block")
                for token in tokens:
                    messages.append(
                        {
                            "to": token.expo_push_token,
                            "sound": "default",
                            "title": f"DayPilot: {title}",
                            "body": f"{title} is starting now.",
                            "data": {
                                "scheduleBlockId": change.entity_id,
                                "taskId": change.payload.get("taskId")
                                or change.payload.get("task_id"),
                                "title": title,
                            },
                        }
                    )

        if not messages:
            return DispatchDueResponse(
                status="skipped",
                sent_count=0,
                failed_count=0,
                reason="No due blocks in dispatch window",
            )

        sent_count, failed_count = self._transport.send_messages(messages)
        return DispatchDueResponse(
            status="ok",
            sent_count=sent_count,
            failed_count=failed_count,
        )


_push_service = PushService()


def get_push_service() -> PushService:
    return _push_service

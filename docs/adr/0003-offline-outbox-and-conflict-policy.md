# ADR 0003: Offline Outbox & Non-Destructive Conflict Policy

- **Status**: Accepted
- **Date**: 2026-12-01

## Context

Students using DayPilot on mobile devices frequently move between Wi-Fi, cellular dead zones, and airplane mode. A naive last-write-wins sync would silently overwrite local edits made offline.

## Decision

1. **SQLite as Local Source of Truth**: All mutations write to local SQLite tables and atomically append a `sync_queue` entry with a UUID `op_id`, `client_version`, and `base_updated_at` inside the same database transaction.
2. **Idempotent Push & Exponential Backoff**: The FastAPI `/v1/sync/push` endpoint records processed `op_id` receipts in `sync_receipts` so retries never duplicate mutations. Failed pushes schedule `next_retry_at` using exponential backoff.
3. **Non-Destructive Conflict Handling**: When the server reports a `version_conflict` on push or when an incremental `/v1/sync/pull` returns an entity that still has a pending local outbox operation, the mobile sync engine preserves the local SQLite record and records a `SyncConflictRecord` for explicit user inspection/acknowledgement in Settings.

## Consequences

- Offline edits are never silently clobbered by stale server state.
- Network failures recover cleanly via outbox retries without losing user actions.
- Conflict resolution stays transparent and auditable.

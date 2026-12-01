# DayPilot

**V1 Core Loop First** — Offline-first deterministic day planner mobile app (`apps/mobile`) with a FastAPI sync & profile backend (`apps/api`).

## Architecture Overview

```text
+-------------------------------------------------------------------+
| apps/mobile (Expo + TypeScript + Expo Router)                     |
|                                                                   |
|  features/ (Onboarding, Today Timeline, Planner, Settings)        |
|      |                                                            |
|      v                                                            |
|  state/routineStore.ts (Zustand)                                  |
|      |--------------------+--------------------+                  |
|      v                    v                    v                  |
|  domain/scheduler/    data/db/            platform/               |
|  (Pure TS, zero IO)   (SQLite + Outbox)   (Notifications, Errors) |
|                           |                                       |
|                           v                                       |
|                       data/sync/ (Supabase Auth + Push/Pull)      |
+-------------------------------------------------------------------+
                            | HTTPS (Bearer JWT)
                            v
+-------------------------------------------------------------------+
| apps/api (FastAPI + Pydantic + Ruff + Pytest)                     |
|  - /v1/health                                                     |
|  - /v1/profile/preferences                                        |
|  - /v1/sync/push (idempotent op_id receipts + version conflicts)  |
|  - /v1/sync/pull (incremental cursor pull)                        |
+-------------------------------------------------------------------+
```

## V1 Core Loop Scope

- **Included in V1**:
  - Local-first SQLite persistence with atomic `sync_queue` outbox
  - Pure TypeScript deterministic scheduler, recurrence expansion, and conflict detector
  - Preview-first rescheduling (`ReschedulePreviewModal`) before saving changes
  - Android local notifications with 48h reconciliation, quiet hours, and `COMPLETE` / `SNOOZE_15M` actions
  - Supabase JWT auth + non-destructive offline-first sync
- **Deferred to V2**:
  - AI / Gemini natural-language task parsing or chat assistant
  - TTS spoken reminders
  - Habit analytics dashboards and microservices

## Architecture Decision Records & Validation

- [ADR 0001: Core Loop Offline-First](docs/adr/0001-core-loop-offline-first.md)
- [ADR 0002: Deterministic Scheduler & Preview](docs/adr/0002-deterministic-scheduler-and-preview.md)
- [ADR 0003: Offline Outbox & Conflict Policy](docs/adr/0003-offline-outbox-and-conflict-policy.md)
- [Validation Notes & Android Checklist](docs/validation-notes.md)

## Setup & Verification

### Mobile (`apps/mobile`)
```bash
cd apps/mobile
npm install
npx tsc --noEmit
npm test -- --ci
```

### API (`apps/api`)
```bash
cd apps/api
python -m venv .venv
# Activate .venv, then:
pip install -e ".[dev]"
ruff check .
pytest
```

# DayPilot

**V1 Core Loop First + V2 Structured AI Gate** — Offline-first deterministic day planner mobile app (`apps/mobile`) with a FastAPI sync, profile, and AI proposal backend (`apps/api`).

## Architecture Overview

```text
+-------------------------------------------------------------------+
| apps/mobile (Expo + TypeScript + Expo Router)                     |
|                                                                   |
|  features/ (Onboarding, Today Timeline, Planner, Settings, AI)    |
|      |                                                            |
|      v                                                            |
|  state/routineStore.ts (Zustand)                                  |
|      |--------------------+--------------------+                  |
|      v                    v                    v                  |
|  domain/scheduler/    data/db/            platform/               |
|  (Pure TS, zero IO)   (SQLite + Outbox)   (Notifications, Errors) |
|                           |                                       |
|                           v                                       |
|                       data/sync/ (Supabase Auth + Push/Pull/AI)   |
+-------------------------------------------------------------------+
                            | HTTPS (Bearer JWT)
                            v
+-------------------------------------------------------------------+
| apps/api (FastAPI + Pydantic + Ruff + Pytest)                     |
|  - /v1/health                                                     |
|  - /v1/profile/preferences                                        |
|  - /v1/sync/push & /v1/sync/pull                                  |
|  - /v1/ai/parse-task & /v1/ai/propose-reschedule                  |
+-------------------------------------------------------------------+
```

## V1 Core Loop & V2 AI Scope

- **V1 Core Loop**:
  - Local-first SQLite persistence with atomic `sync_queue` outbox
  - Pure TypeScript deterministic scheduler, recurrence expansion, and conflict detector
  - Preview-first rescheduling (`ReschedulePreviewModal`) before saving changes
  - Android local notifications with 48h reconciliation, quiet hours, and `COMPLETE` / `SNOOZE_15M` actions
  - Supabase JWT auth + non-destructive offline-first sync
- **V2 AI Layer (Phase 8)**:
  - Structured Gemini JSON proposals (`POST /v1/ai/parse-task`, `POST /v1/ai/propose-reschedule`) gated by Zod validation, deterministic scheduler preview, and explicit user confirmation
- **Still Deferred**:
  - TTS spoken reminders, habit analytics dashboards, and microservices

## Architecture Decision Records & Validation

- [ADR 0001: Core Loop Offline-First](docs/adr/0001-core-loop-offline-first.md)
- [ADR 0002: Deterministic Scheduler & Preview](docs/adr/0002-deterministic-scheduler-and-preview.md)
- [ADR 0003: Offline Outbox & Conflict Policy](docs/adr/0003-offline-outbox-and-conflict-policy.md)
- [Validation Notes & Android Checklist](docs/validation-notes.md)

## Running on Android (Emulator or Physical Device)

### 1. Start or Deploy the FastAPI Backend (`apps/api`)
Local development:
```bash
cd apps/api
cp .env.example .env
# Fill SUPABASE_* and optional GEMINI_API_KEY in .env
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
For hosted deployment, `apps/api/Procfile` and `apps/api/render.yaml` are provided (configure secrets via environment variables, never in git).

### 2. Run the Mobile App (`apps/mobile`)
```bash
cd apps/mobile
cp .env.example .env
# Android Emulator: EXPO_PUBLIC_API_URL=http://10.0.2.2:8000
# Physical Android (USB): run `adb reverse tcp:8000 tcp:8000` and use http://localhost:8000
# Physical Android (Wi-Fi): EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:8000 (allow TCP 8000 in firewall)
# Hosted Backend: EXPO_PUBLIC_API_URL=https://<your-api-domain>
npm install
npx expo start --android
```
In the app's **Settings** tab, tap **Test API Connection** (which probes `GET /v1/health/ready`) to confirm connectivity before testing sync or AI Quick Capture.

For testing local notifications and exact alarms on a physical Android device, build an internal APK via EAS (`apps/mobile/eas.json`):
```bash
eas build --platform android --profile preview
```

## Verification Commands

### Mobile (`apps/mobile`)
```bash
npx tsc --noEmit
npm test -- --ci
```

### API (`apps/api`)
```bash
ruff check .
pytest
```

# DayPilot Agent Guidelines

## Architecture & Layer Boundaries

- **Pure Domain Scheduler**: Keep `apps/mobile/src/domain/scheduler/` strictly pure TypeScript. Do **not** import React, React Native, Expo, SQLite (`expo-sqlite`), notifications (`expo-notifications`), or any network/IO modules inside `apps/mobile/src/domain/scheduler/`.
- **Clean Layer Separation**: Keep the following layers cleanly separated:
  - `apps/mobile/src/data/db/` — SQLite persistence
  - `apps/mobile/src/data/sync/` — Offline mutation queue & sync engine
  - `apps/mobile/src/platform/notifications/` — Local notification scheduling & permissions
  - `apps/mobile/src/features/` — UI features, screens, and state hooks
- **Deterministic Scheduling**: Keep scheduling deterministic and unit-testable. Do **not** use LLMs in scheduling, time-blocking, or conflict-resolution logic.
- **Sync Safety**: Never overwrite pending local edits blindly in sync designs. Always respect local pending/dirty state and surface or resolve conflicts explicitly.

## Scope Guardrails (V1 Core Loop First)

- Do not add features from later phases (no AI chat/parsing, no TTS reminders, no analytics, no microservices) unless explicitly requested.

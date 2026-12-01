# ADR 0001: V1 Core Loop Offline-First Architecture

- **Status**: Accepted
- **Date**: 2026-12-01

## Context

DayPilot's primary value proposition is a reliable, fast daily planning loop that works even when the device is offline or on flaky mobile networks. Early complexity (AI chat parsing, TTS, analytics, distributed microservices) risks slowing down delivery of the core scheduling experience.

## Decision

1. **V1 Core Loop First**: Focus strictly on core task/block scheduling, local persistence, offline sync, and local reminders. Defer AI chat/parsing, TTS reminders, analytics, and microservices to later phases.
2. **Pure TypeScript Scheduler Domain**: Isolate all scheduling and conflict-detection logic in `apps/mobile/src/domain/scheduler/` with zero dependencies on React, React Native, Expo, SQLite, or network APIs. All scheduling must be deterministic and covered by fast unit tests.
3. **Offline-First Data & Sync**: Persist state locally in SQLite (`apps/mobile/src/data/db/`) and queue mutations in `apps/mobile/src/data/sync/`. Sync designs must never blindly overwrite pending local edits.
4. **Monolithic Lightweight API**: Use a single FastAPI service (`apps/api/`) with `pydantic-settings`, `ruff`, and `pytest`.

## Consequences

- Scheduling logic can be tested in milliseconds via Jest without native device or simulator overhead.
- Clean boundaries prevent UI or storage coupling from leaking into domain rules.
- Later phases can layer on top of a verified, deterministic core loop.

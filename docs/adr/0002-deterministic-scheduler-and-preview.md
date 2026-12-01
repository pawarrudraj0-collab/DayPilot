# ADR 0002: Deterministic Scheduler & Preview-First Rescheduling

- **Status**: Accepted
- **Date**: 2026-12-01

## Context

Automatic day planners lose user trust when tasks silently jump around or produce unpredictable results across runs. In a mobile-first routine app, scheduling must work offline, behave identically on repeated runs, and let the user review any ripple effects before committing changes.

## Decision

1. **Pure TypeScript Domain Engine**: All time-window resolution, recurrence expansion, conflict classification, slot placement, and reschedule diff generation live in `apps/mobile/src/domain/scheduler/` with zero imports from React, React Native, Expo, SQLite, or network libraries.
2. **Deterministic Ordering & Placement**: Flexible tasks are kept unsplit in V1 and sorted deterministically by deadline urgency, priority, preferred window, `createdAt`, and `id`. Fixed/locked blocks are never moved by the flexible solver.
3. **Preview-First Rescheduling**: Overruns (`+15m Late`), manual replans, or conflicting additions produce a `RescheduleProposal` (`movedDiffs` + `conflicts`) rendered in `ReschedulePreviewModal`. SQLite is only updated after explicit user confirmation.

## Consequences

- Scheduling logic is 100% unit-testable in milliseconds via Jest.
- Users always see before/after times and unresolved conflicts before their timeline changes.
- Multi-block splitting and AI-assisted rescheduling remain deferred to V2.

import type { SQLiteDatabase } from 'expo-sqlite';

import {
  getDatabase,
  listDueSyncOperations,
  listPendingSyncOperations,
  markSyncOperationsAcked,
  scheduleSyncOperationRetry,
} from '@/data/db';

import { createSyncApiClient } from './apiClient';
import type {
  SyncApiClient,
  SyncChangeRecordDto,
  SyncConflictRecord,
  SyncPushOperationDto,
  SyncRunResult,
} from './types';

async function applyRemoteChangeToSqlite(
  db: SQLiteDatabase,
  change: SyncChangeRecordDto,
): Promise<void> {
  const p = change.payload;
  const now = change.updated_at;

  if (change.entity_type === 'user_preferences') {
    await db.runAsync(
      `INSERT INTO user_preferences (
        id, work_start_minute, work_end_minute, default_buffer_minutes,
        timezone, notifications_enabled, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        work_start_minute = excluded.work_start_minute,
        work_end_minute = excluded.work_end_minute,
        default_buffer_minutes = excluded.default_buffer_minutes,
        timezone = excluded.timezone,
        notifications_enabled = excluded.notifications_enabled,
        version = excluded.version,
        updated_at = excluded.updated_at`,
      [
        change.entity_id,
        Number(p.workStartMinute ?? p.work_start_minute ?? 540),
        Number(p.workEndMinute ?? p.work_end_minute ?? 1020),
        Number(p.defaultBufferMinutes ?? p.default_buffer_minutes ?? 10),
        String(p.timezone ?? 'UTC'),
        p.notificationsEnabled === false || p.notifications_enabled === false ? 0 : 1,
        change.version,
        String(p.createdAt ?? p.created_at ?? now),
        now,
      ],
    );
    return;
  }

  if (change.entity_type === 'recurrence_rule') {
    await db.runAsync(
      `INSERT INTO recurrence_rules (
        id, rrule, timezone, dtstart, until, count, version, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        rrule = excluded.rrule,
        timezone = excluded.timezone,
        dtstart = excluded.dtstart,
        until = excluded.until,
        count = excluded.count,
        version = excluded.version,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at`,
      [
        change.entity_id,
        String(p.rrule ?? 'FREQ=DAILY;INTERVAL=1'),
        String(p.timezone ?? 'UTC'),
        String(p.dtstart ?? now),
        (p.until as string | null | undefined) ?? null,
        (p.count as number | null | undefined) ?? null,
        change.version,
        String(p.createdAt ?? p.created_at ?? now),
        now,
        change.deleted_at,
      ],
    );
    return;
  }

  if (change.entity_type === 'task') {
    await db.runAsync(
      `INSERT INTO tasks (
        id, title, notes, estimated_minutes, priority, status,
        due_at, completed_at, recurrence_rule_id, version, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        notes = excluded.notes,
        estimated_minutes = excluded.estimated_minutes,
        priority = excluded.priority,
        status = excluded.status,
        due_at = excluded.due_at,
        completed_at = excluded.completed_at,
        recurrence_rule_id = excluded.recurrence_rule_id,
        version = excluded.version,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at`,
      [
        change.entity_id,
        String(p.title ?? 'Untitled'),
        (p.notes as string | null | undefined) ?? null,
        Number(p.estimatedMinutes ?? p.estimated_minutes ?? 30),
        String(p.priority ?? 'medium'),
        String(p.status ?? 'pending'),
        (p.dueAt ?? p.due_at ?? null) as string | null,
        (p.completedAt ?? p.completed_at ?? null) as string | null,
        (p.recurrenceRuleId ?? p.recurrence_rule_id ?? null) as string | null,
        change.version,
        String(p.createdAt ?? p.created_at ?? now),
        now,
        change.deleted_at,
      ],
    );
    return;
  }

  if (change.entity_type === 'schedule_block') {
    await db.runAsync(
      `INSERT INTO schedule_blocks (
        id, task_id, title, start_at, end_at, status, is_locked,
        version, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        task_id = excluded.task_id,
        title = excluded.title,
        start_at = excluded.start_at,
        end_at = excluded.end_at,
        status = excluded.status,
        is_locked = excluded.is_locked,
        version = excluded.version,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at`,
      [
        change.entity_id,
        (p.taskId ?? p.task_id ?? null) as string | null,
        String(p.title ?? 'Scheduled Block'),
        String(p.startAt ?? p.start_at ?? now),
        String(p.endAt ?? p.end_at ?? now),
        String(p.status ?? 'planned'),
        p.isLocked === true || p.is_locked === 1 ? 1 : 0,
        change.version,
        String(p.createdAt ?? p.created_at ?? now),
        now,
        change.deleted_at,
      ],
    );
  }
}

export interface RunSyncCycleOptions {
  db?: SQLiteDatabase;
  token: string;
  since?: string | null;
  apiClient?: SyncApiClient;
  nowIso?: string;
}

export async function runSyncCycle(options: RunSyncCycleOptions): Promise<SyncRunResult> {
  const db = options.db ?? getDatabase();
  const apiClient = options.apiClient ?? createSyncApiClient();
  const nowIso = options.nowIso ?? new Date().toISOString();

  const dueOps = await listDueSyncOperations(db, nowIso);
  const conflicts: SyncConflictRecord[] = [];
  let pushedAckedCount = 0;

  if (dueOps.length > 0) {
    const dtos: SyncPushOperationDto[] = dueOps.map((op) => ({
      op_id: op.opId,
      entity_type: op.entityType,
      entity_id: op.entityId,
      operation: op.operation,
      payload: JSON.parse(op.payloadJson) as Record<string, unknown>,
      client_version: op.clientVersion,
      base_updated_at: op.baseUpdatedAt,
    }));

    try {
      const pushRes = await apiClient.pushSyncOperations(options.token, dtos);
      await markSyncOperationsAcked(db, pushRes.acked_op_ids, nowIso);
      pushedAckedCount = pushRes.acked_op_ids.length;

      for (const c of pushRes.conflicts) {
        conflicts.push({
          opId: c.op_id,
          entityType: c.entity_type,
          entityId: c.entity_id,
          reason: c.reason,
          serverVersion: c.server_version,
          serverUpdatedAt: c.server_updated_at,
          serverRecord: c.server_record,
          detectedAt: nowIso,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync push error';
      for (const op of dueOps) {
        await scheduleSyncOperationRetry(db, op.opId, message, { nowIso });
      }
      throw err;
    }
  }

  const pullRes = await apiClient.pullSyncChanges(options.token, options.since);
  const pendingAfterPush = await listPendingSyncOperations(db);
  const pendingEntityKeys = new Set(
    pendingAfterPush.map((op) => `${op.entityType}:${op.entityId}`),
  );

  let pulledAppliedCount = 0;
  let skippedPendingCount = 0;

  if (pullRes.changes.length > 0) {
    await db.withTransactionAsync(async () => {
      for (const change of pullRes.changes) {
        const entityKey = `${change.entity_type}:${change.entity_id}`;
        if (pendingEntityKeys.has(entityKey)) {
          skippedPendingCount += 1;
          const alreadyRecorded = conflicts.some(
            (c) => c.entityType === change.entity_type && c.entityId === change.entity_id,
          );
          if (!alreadyRecorded) {
            conflicts.push({
              opId: null,
              entityType: change.entity_type,
              entityId: change.entity_id,
              reason: 'pending_local_edit',
              serverVersion: change.version,
              serverUpdatedAt: change.updated_at,
              serverRecord: change.payload,
              detectedAt: nowIso,
            });
          }
          continue;
        }

        await applyRemoteChangeToSqlite(db, change);
        pulledAppliedCount += 1;
      }
    });
  }

  return {
    pushedAckedCount,
    pulledAppliedCount,
    skippedPendingCount,
    conflicts,
    serverCursor: pullRes.server_cursor,
  };
}

import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from './database';
import { enqueueSyncOperation } from './outbox';
import type {
  CreateNotificationScheduleInput,
  NotificationScheduleRecord,
  NotificationScheduleStatus,
  UpdateNotificationScheduleInput,
} from './types';
import { generateUuid, nowUtcIso } from './utils';

interface NotificationScheduleRow {
  id: string;
  schedule_block_id: string;
  platform_notification_id: string | null;
  trigger_at: string;
  status: NotificationScheduleStatus;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapNotificationRow(row: NotificationScheduleRow): NotificationScheduleRecord {
  return {
    id: row.id,
    scheduleBlockId: row.schedule_block_id,
    platformNotificationId: row.platform_notification_id,
    triggerAt: row.trigger_at,
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export async function getNotificationScheduleById(
  id: string,
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<NotificationScheduleRecord | null> {
  const query = includeDeleted
    ? 'SELECT * FROM notification_schedules WHERE id = ?'
    : 'SELECT * FROM notification_schedules WHERE id = ? AND deleted_at IS NULL';
  const row = await db.getFirstAsync<NotificationScheduleRow>(query, [id]);
  return row ? mapNotificationRow(row) : null;
}

export async function listNotificationSchedulesByBlock(
  scheduleBlockId: string,
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<NotificationScheduleRecord[]> {
  const query = includeDeleted
    ? 'SELECT * FROM notification_schedules WHERE schedule_block_id = ? ORDER BY trigger_at ASC'
    : 'SELECT * FROM notification_schedules WHERE schedule_block_id = ? AND deleted_at IS NULL ORDER BY trigger_at ASC';
  const rows = await db.getAllAsync<NotificationScheduleRow>(query, [scheduleBlockId]);
  return rows.map(mapNotificationRow);
}

export async function listActiveNotificationSchedules(
  db: SQLiteDatabase = getDatabase(),
): Promise<NotificationScheduleRecord[]> {
  const rows = await db.getAllAsync<NotificationScheduleRow>(
    `SELECT * FROM notification_schedules
     WHERE deleted_at IS NULL AND status IN ('pending', 'scheduled')
     ORDER BY trigger_at ASC`,
  );
  return rows.map(mapNotificationRow);
}

export async function createNotificationSchedule(
  input: CreateNotificationScheduleInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<NotificationScheduleRecord> {
  let created!: NotificationScheduleRecord;

  await db.withTransactionAsync(async () => {
    const now = nowUtcIso();
    const record: NotificationScheduleRecord = {
      id: input.id ?? generateUuid(),
      scheduleBlockId: input.scheduleBlockId,
      platformNotificationId: input.platformNotificationId ?? null,
      triggerAt: input.triggerAt,
      status: input.status ?? 'pending',
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    await db.runAsync(
      `INSERT INTO notification_schedules (
        id, schedule_block_id, platform_notification_id, trigger_at, status,
        version, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        record.id,
        record.scheduleBlockId,
        record.platformNotificationId,
        record.triggerAt,
        record.status,
        record.version,
        record.createdAt,
        record.updatedAt,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'notification_schedule',
      entityId: record.id,
      operation: 'create',
      payload: record,
      clientVersion: record.version,
      baseUpdatedAt: null,
      timestamp: now,
    });

    created = record;
  });

  return created;
}

export async function updateNotificationSchedule(
  id: string,
  input: UpdateNotificationScheduleInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<NotificationScheduleRecord> {
  let updated!: NotificationScheduleRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getNotificationScheduleById(id, db, false);
    if (!existing) {
      throw new Error(`NotificationSchedule not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: NotificationScheduleRecord = {
      ...existing,
      platformNotificationId:
        input.platformNotificationId !== undefined
          ? input.platformNotificationId
          : existing.platformNotificationId,
      triggerAt: input.triggerAt ?? existing.triggerAt,
      status: input.status ?? existing.status,
      version: existing.version + 1,
      updatedAt: now,
    };

    await db.runAsync(
      `UPDATE notification_schedules
       SET platform_notification_id = ?, trigger_at = ?, status = ?, version = ?, updated_at = ?
       WHERE id = ?`,
      [
        record.platformNotificationId,
        record.triggerAt,
        record.status,
        record.version,
        record.updatedAt,
        record.id,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'notification_schedule',
      entityId: record.id,
      operation: 'update',
      payload: record,
      clientVersion: record.version,
      baseUpdatedAt: existing.updatedAt,
      timestamp: now,
    });

    updated = record;
  });

  return updated;
}

export async function softDeleteNotificationSchedule(
  id: string,
  db: SQLiteDatabase = getDatabase(),
): Promise<NotificationScheduleRecord> {
  let deleted!: NotificationScheduleRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getNotificationScheduleById(id, db, false);
    if (!existing) {
      throw new Error(`NotificationSchedule not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: NotificationScheduleRecord = {
      ...existing,
      version: existing.version + 1,
      updatedAt: now,
      deletedAt: now,
    };

    await db.runAsync(
      `UPDATE notification_schedules SET version = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
      [record.version, record.updatedAt, record.deletedAt, record.id],
    );

    await enqueueSyncOperation(db, {
      entityType: 'notification_schedule',
      entityId: record.id,
      operation: 'delete',
      payload: record,
      clientVersion: record.version,
      baseUpdatedAt: existing.updatedAt,
      timestamp: now,
    });

    deleted = record;
  });

  return deleted;
}

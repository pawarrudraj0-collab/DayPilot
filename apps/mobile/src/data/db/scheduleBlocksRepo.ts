import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from './database';
import { enqueueSyncOperation } from './outbox';
import type {
  CreateScheduleBlockInput,
  ScheduleBlockRecord,
  ScheduleBlockStatus,
  UpdateScheduleBlockInput,
} from './types';
import { generateUuid, nowUtcIso } from './utils';

interface ScheduleBlockRow {
  id: string;
  task_id: string | null;
  title: string;
  start_at: string;
  end_at: string;
  status: ScheduleBlockStatus;
  is_locked: number;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapScheduleBlockRow(row: ScheduleBlockRow): ScheduleBlockRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    title: row.title,
    startAt: row.start_at,
    endAt: row.end_at,
    status: row.status,
    isLocked: row.is_locked === 1,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export async function getScheduleBlockById(
  id: string,
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<ScheduleBlockRecord | null> {
  const query = includeDeleted
    ? 'SELECT * FROM schedule_blocks WHERE id = ?'
    : 'SELECT * FROM schedule_blocks WHERE id = ? AND deleted_at IS NULL';
  const row = await db.getFirstAsync<ScheduleBlockRow>(query, [id]);
  return row ? mapScheduleBlockRow(row) : null;
}

export async function listScheduleBlocks(
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<ScheduleBlockRecord[]> {
  const query = includeDeleted
    ? 'SELECT * FROM schedule_blocks ORDER BY start_at ASC'
    : 'SELECT * FROM schedule_blocks WHERE deleted_at IS NULL ORDER BY start_at ASC';
  const rows = await db.getAllAsync<ScheduleBlockRow>(query);
  return rows.map(mapScheduleBlockRow);
}

export async function createScheduleBlock(
  input: CreateScheduleBlockInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<ScheduleBlockRecord> {
  let created!: ScheduleBlockRecord;

  await db.withTransactionAsync(async () => {
    const now = nowUtcIso();
    const record: ScheduleBlockRecord = {
      id: input.id ?? generateUuid(),
      taskId: input.taskId ?? null,
      title: input.title,
      startAt: input.startAt,
      endAt: input.endAt,
      status: input.status ?? 'planned',
      isLocked: input.isLocked ?? false,
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    await db.runAsync(
      `INSERT INTO schedule_blocks (
        id, task_id, title, start_at, end_at, status, is_locked,
        version, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        record.id,
        record.taskId,
        record.title,
        record.startAt,
        record.endAt,
        record.status,
        record.isLocked ? 1 : 0,
        record.version,
        record.createdAt,
        record.updatedAt,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'schedule_block',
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

export async function updateScheduleBlock(
  id: string,
  input: UpdateScheduleBlockInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<ScheduleBlockRecord> {
  let updated!: ScheduleBlockRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getScheduleBlockById(id, db, false);
    if (!existing) {
      throw new Error(`ScheduleBlock not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: ScheduleBlockRecord = {
      ...existing,
      taskId: input.taskId !== undefined ? input.taskId : existing.taskId,
      title: input.title ?? existing.title,
      startAt: input.startAt ?? existing.startAt,
      endAt: input.endAt ?? existing.endAt,
      status: input.status ?? existing.status,
      isLocked: input.isLocked ?? existing.isLocked,
      version: existing.version + 1,
      updatedAt: now,
    };

    await db.runAsync(
      `UPDATE schedule_blocks
       SET task_id = ?, title = ?, start_at = ?, end_at = ?, status = ?, is_locked = ?,
           version = ?, updated_at = ?
       WHERE id = ?`,
      [
        record.taskId,
        record.title,
        record.startAt,
        record.endAt,
        record.status,
        record.isLocked ? 1 : 0,
        record.version,
        record.updatedAt,
        record.id,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'schedule_block',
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

export async function softDeleteScheduleBlock(
  id: string,
  db: SQLiteDatabase = getDatabase(),
): Promise<ScheduleBlockRecord> {
  let deleted!: ScheduleBlockRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getScheduleBlockById(id, db, false);
    if (!existing) {
      throw new Error(`ScheduleBlock not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: ScheduleBlockRecord = {
      ...existing,
      version: existing.version + 1,
      updatedAt: now,
      deletedAt: now,
    };

    await db.runAsync(
      `UPDATE schedule_blocks SET version = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
      [record.version, record.updatedAt, record.deletedAt, record.id],
    );

    await enqueueSyncOperation(db, {
      entityType: 'schedule_block',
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

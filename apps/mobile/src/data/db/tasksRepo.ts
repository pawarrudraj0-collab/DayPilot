import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from './database';
import { enqueueSyncOperation } from './outbox';
import type {
  CreateTaskInput,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  UpdateTaskInput,
} from './types';
import { generateUuid, nowUtcIso } from './utils';

interface TaskRow {
  id: string;
  title: string;
  notes: string | null;
  estimated_minutes: number;
  priority: TaskPriority;
  status: TaskStatus;
  due_at: string | null;
  completed_at: string | null;
  recurrence_rule_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapTaskRow(row: TaskRow): TaskRecord {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    estimatedMinutes: row.estimated_minutes,
    priority: row.priority,
    status: row.status,
    dueAt: row.due_at,
    completedAt: row.completed_at,
    recurrenceRuleId: row.recurrence_rule_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export async function getTaskById(
  id: string,
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<TaskRecord | null> {
  const query = includeDeleted
    ? 'SELECT * FROM tasks WHERE id = ?'
    : 'SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL';
  const row = await db.getFirstAsync<TaskRow>(query, [id]);
  return row ? mapTaskRow(row) : null;
}

export async function listTasks(
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<TaskRecord[]> {
  const query = includeDeleted
    ? 'SELECT * FROM tasks ORDER BY created_at ASC'
    : 'SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY created_at ASC';
  const rows = await db.getAllAsync<TaskRow>(query);
  return rows.map(mapTaskRow);
}

export async function createTask(
  input: CreateTaskInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<TaskRecord> {
  let created!: TaskRecord;

  await db.withTransactionAsync(async () => {
    const now = nowUtcIso();
    const record: TaskRecord = {
      id: input.id ?? generateUuid(),
      title: input.title,
      notes: input.notes ?? null,
      estimatedMinutes: input.estimatedMinutes,
      priority: input.priority ?? 'medium',
      status: input.status ?? 'pending',
      dueAt: input.dueAt ?? null,
      completedAt: null,
      recurrenceRuleId: input.recurrenceRuleId ?? null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    await db.runAsync(
      `INSERT INTO tasks (
        id, title, notes, estimated_minutes, priority, status,
        due_at, completed_at, recurrence_rule_id, version,
        created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        record.id,
        record.title,
        record.notes,
        record.estimatedMinutes,
        record.priority,
        record.status,
        record.dueAt,
        record.completedAt,
        record.recurrenceRuleId,
        record.version,
        record.createdAt,
        record.updatedAt,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'task',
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

export async function updateTask(
  id: string,
  input: UpdateTaskInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<TaskRecord> {
  let updated!: TaskRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getTaskById(id, db, false);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: TaskRecord = {
      ...existing,
      title: input.title ?? existing.title,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      estimatedMinutes: input.estimatedMinutes ?? existing.estimatedMinutes,
      priority: input.priority ?? existing.priority,
      status: input.status ?? existing.status,
      dueAt: input.dueAt !== undefined ? input.dueAt : existing.dueAt,
      completedAt: input.completedAt !== undefined ? input.completedAt : existing.completedAt,
      recurrenceRuleId:
        input.recurrenceRuleId !== undefined ? input.recurrenceRuleId : existing.recurrenceRuleId,
      version: existing.version + 1,
      updatedAt: now,
    };

    await db.runAsync(
      `UPDATE tasks
       SET title = ?, notes = ?, estimated_minutes = ?, priority = ?, status = ?,
           due_at = ?, completed_at = ?, recurrence_rule_id = ?, version = ?, updated_at = ?
       WHERE id = ?`,
      [
        record.title,
        record.notes,
        record.estimatedMinutes,
        record.priority,
        record.status,
        record.dueAt,
        record.completedAt,
        record.recurrenceRuleId,
        record.version,
        record.updatedAt,
        record.id,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'task',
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

export async function completeTask(
  id: string,
  db: SQLiteDatabase = getDatabase(),
): Promise<TaskRecord> {
  const completedAt = nowUtcIso();
  return updateTask(
    id,
    {
      status: 'completed',
      completedAt,
    },
    db,
  );
}

export async function softDeleteTask(
  id: string,
  db: SQLiteDatabase = getDatabase(),
): Promise<TaskRecord> {
  let deleted!: TaskRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getTaskById(id, db, false);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: TaskRecord = {
      ...existing,
      version: existing.version + 1,
      updatedAt: now,
      deletedAt: now,
    };

    await db.runAsync(
      `UPDATE tasks SET version = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
      [record.version, record.updatedAt, record.deletedAt, record.id],
    );

    await enqueueSyncOperation(db, {
      entityType: 'task',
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

import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from './database';
import { enqueueSyncOperation } from './outbox';
import type {
  CreateRecurrenceRuleInput,
  RecurrenceRuleRecord,
  UpdateRecurrenceRuleInput,
} from './types';
import { generateUuid, nowUtcIso } from './utils';

interface RecurrenceRuleRow {
  id: string;
  rrule: string;
  timezone: string;
  dtstart: string;
  until: string | null;
  count: number | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapRecurrenceRow(row: RecurrenceRuleRow): RecurrenceRuleRecord {
  return {
    id: row.id,
    rrule: row.rrule,
    timezone: row.timezone,
    dtstart: row.dtstart,
    until: row.until,
    count: row.count,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export async function getRecurrenceRuleById(
  id: string,
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<RecurrenceRuleRecord | null> {
  const query = includeDeleted
    ? 'SELECT * FROM recurrence_rules WHERE id = ?'
    : 'SELECT * FROM recurrence_rules WHERE id = ? AND deleted_at IS NULL';
  const row = await db.getFirstAsync<RecurrenceRuleRow>(query, [id]);
  return row ? mapRecurrenceRow(row) : null;
}

export async function listRecurrenceRules(
  db: SQLiteDatabase = getDatabase(),
  includeDeleted: boolean = false,
): Promise<RecurrenceRuleRecord[]> {
  const query = includeDeleted
    ? 'SELECT * FROM recurrence_rules ORDER BY created_at ASC'
    : 'SELECT * FROM recurrence_rules WHERE deleted_at IS NULL ORDER BY created_at ASC';
  const rows = await db.getAllAsync<RecurrenceRuleRow>(query);
  return rows.map(mapRecurrenceRow);
}

export async function createRecurrenceRule(
  input: CreateRecurrenceRuleInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<RecurrenceRuleRecord> {
  let created!: RecurrenceRuleRecord;

  await db.withTransactionAsync(async () => {
    const now = nowUtcIso();
    const record: RecurrenceRuleRecord = {
      id: input.id ?? generateUuid(),
      rrule: input.rrule,
      timezone: input.timezone ?? 'UTC',
      dtstart: input.dtstart,
      until: input.until ?? null,
      count: input.count ?? null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    await db.runAsync(
      `INSERT INTO recurrence_rules (
        id, rrule, timezone, dtstart, until, count, version,
        created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        record.id,
        record.rrule,
        record.timezone,
        record.dtstart,
        record.until,
        record.count,
        record.version,
        record.createdAt,
        record.updatedAt,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'recurrence_rule',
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

export async function updateRecurrenceRule(
  id: string,
  input: UpdateRecurrenceRuleInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<RecurrenceRuleRecord> {
  let updated!: RecurrenceRuleRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getRecurrenceRuleById(id, db, false);
    if (!existing) {
      throw new Error(`RecurrenceRule not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: RecurrenceRuleRecord = {
      ...existing,
      rrule: input.rrule ?? existing.rrule,
      timezone: input.timezone ?? existing.timezone,
      dtstart: input.dtstart ?? existing.dtstart,
      until: input.until !== undefined ? input.until : existing.until,
      count: input.count !== undefined ? input.count : existing.count,
      version: existing.version + 1,
      updatedAt: now,
    };

    await db.runAsync(
      `UPDATE recurrence_rules
       SET rrule = ?, timezone = ?, dtstart = ?, until = ?, count = ?, version = ?, updated_at = ?
       WHERE id = ?`,
      [
        record.rrule,
        record.timezone,
        record.dtstart,
        record.until,
        record.count,
        record.version,
        record.updatedAt,
        record.id,
      ],
    );

    await enqueueSyncOperation(db, {
      entityType: 'recurrence_rule',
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

export async function softDeleteRecurrenceRule(
  id: string,
  db: SQLiteDatabase = getDatabase(),
): Promise<RecurrenceRuleRecord> {
  let deleted!: RecurrenceRuleRecord;

  await db.withTransactionAsync(async () => {
    const existing = await getRecurrenceRuleById(id, db, false);
    if (!existing) {
      throw new Error(`RecurrenceRule not found: ${id}`);
    }

    const now = nowUtcIso();
    const record: RecurrenceRuleRecord = {
      ...existing,
      version: existing.version + 1,
      updatedAt: now,
      deletedAt: now,
    };

    await db.runAsync(
      `UPDATE recurrence_rules SET version = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
      [record.version, record.updatedAt, record.deletedAt, record.id],
    );

    await enqueueSyncOperation(db, {
      entityType: 'recurrence_rule',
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

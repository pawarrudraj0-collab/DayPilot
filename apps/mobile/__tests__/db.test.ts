import type { SQLiteDatabase } from 'expo-sqlite';

import {
  applyMigrations,
  closeDatabase,
  completeTask,
  createNotificationSchedule,
  createRecurrenceRule,
  createScheduleBlock,
  createTask,
  enqueueSyncOperation,
  getTaskById,
  getUserPreferences,
  initializeDatabase,
  listAllSyncOperations,
  listTasks,
  resetDatabase,
  softDeleteTask,
  updateTask,
  upsertUserPreferences,
} from '@/data/db';

function mockCreateNodeSqliteAdapter(): SQLiteDatabase {
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  const native = new DatabaseSync(':memory:');

  const adapter = {
    databasePath: ':memory:',
    options: {},
    nativeDatabase: {},
    execAsync: async (source: string) => {
      native.exec(source);
    },
    runAsync: async (source: string, params: unknown[] = []) => {
      const stmt = native.prepare(source);
      const result = stmt.run(...(params as (string | number | bigint | null | Uint8Array)[]));
      return {
        changes: Number(result.changes),
        lastInsertRowId: Number(result.lastInsertRowid),
      };
    },
    getFirstAsync: async <T>(source: string, params: unknown[] = []): Promise<T | null> => {
      const stmt = native.prepare(source);
      const row = stmt.get(...(params as (string | number | bigint | null | Uint8Array)[]));
      return (row as T | undefined) ?? null;
    },
    getAllAsync: async <T>(source: string, params: unknown[] = []): Promise<T[]> => {
      const stmt = native.prepare(source);
      return stmt.all(...(params as (string | number | bigint | null | Uint8Array)[])) as T[];
    },
    withTransactionAsync: async (task: () => Promise<void>) => {
      native.exec('BEGIN');
      try {
        await task();
        native.exec('COMMIT');
      } catch (error) {
        native.exec('ROLLBACK');
        throw error;
      }
    },
    closeAsync: async () => {
      native.close();
    },
  };

  return adapter as unknown as SQLiteDatabase;
}

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => mockCreateNodeSqliteAdapter(),
  openDatabaseAsync: async () => mockCreateNodeSqliteAdapter(),
}));

describe('Phase 2 SQLite schema & repositories', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    await closeDatabase();
    db = await initializeDatabase('daypilot-test.db');
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('applies migration 1 idempotently and creates all tables', async () => {
    const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    expect(versionRow?.user_version).toBe(1);

    const tables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`,
    );
    expect(tables.map((t) => t.name)).toEqual([
      'notification_schedules',
      'recurrence_rules',
      'schedule_blocks',
      'sync_queue',
      'tasks',
      'user_preferences',
    ]);

    const secondPassVersion = await applyMigrations(db);
    expect(secondPassVersion).toBe(1);

    await resetDatabase(db);
    const afterReset = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    expect(afterReset?.user_version).toBe(1);
  });

  it('upserts user preferences and enforces default_buffer_minutes >= 0', async () => {
    const created = await upsertUserPreferences(
      {
        workStartMinute: 480,
        workEndMinute: 1020,
        defaultBufferMinutes: 15,
        timezone: 'America/New_York',
      },
      db,
    );

    expect(created.version).toBe(1);
    expect(created.defaultBufferMinutes).toBe(15);

    const updated = await upsertUserPreferences({ defaultBufferMinutes: 5 }, db);
    expect(updated.version).toBe(2);
    expect(updated.defaultBufferMinutes).toBe(5);
    expect(updated.workStartMinute).toBe(480);

    const fetched = await getUserPreferences('default', db);
    expect(fetched?.version).toBe(2);

    const ops = await listAllSyncOperations(db);
    expect(ops).toHaveLength(2);
    expect(ops[0].operation).toBe('create');
    expect(ops[1].operation).toBe('update');
    expect(ops[1].baseUpdatedAt).toBe(created.updatedAt);

    await expect(upsertUserPreferences({ defaultBufferMinutes: -1 }, db)).rejects.toThrow();
  });

  it('creates, updates, completes, and soft-deletes tasks with atomic sync_queue entries', async () => {
    const rule = await createRecurrenceRule(
      {
        rrule: 'FREQ=DAILY;INTERVAL=1',
        dtstart: '2026-12-01T09:00:00.000Z',
      },
      db,
    );

    const task = await createTask(
      {
        title: 'Write Phase 2 tests',
        estimatedMinutes: 45,
        priority: 'high',
        recurrenceRuleId: rule.id,
      },
      db,
    );
    expect(task.version).toBe(1);
    expect(task.status).toBe('pending');

    const updated = await updateTask(task.id, { title: 'Write SQLite tests', estimatedMinutes: 60 }, db);
    expect(updated.version).toBe(2);
    expect(updated.estimatedMinutes).toBe(60);

    const completed = await completeTask(task.id, db);
    expect(completed.version).toBe(3);
    expect(completed.status).toBe('completed');
    expect(completed.completedAt).not.toBeNull();

    const deleted = await softDeleteTask(task.id, db);
    expect(deleted.version).toBe(4);
    expect(deleted.deletedAt).not.toBeNull();

    expect(await getTaskById(task.id, db)).toBeNull();
    expect(await listTasks(db)).toHaveLength(0);
    expect(await getTaskById(task.id, db, true)).not.toBeNull();

    const ops = await listAllSyncOperations(db);
    expect(ops.map((o) => `${o.entityType}:${o.operation}:${o.clientVersion}`)).toEqual([
      'recurrence_rule:create:1',
      'task:create:1',
      'task:update:2',
      'task:update:3',
      'task:delete:4',
    ]);

    await expect(
      createTask({ title: 'Invalid', estimatedMinutes: 0 }, db),
    ).rejects.toThrow();
  });

  it('creates schedule blocks & notifications and enforces end_at > start_at', async () => {
    const task = await createTask({ title: 'Deep work', estimatedMinutes: 90 }, db);

    const block = await createScheduleBlock(
      {
        taskId: task.id,
        title: 'Deep work block',
        startAt: '2026-12-01T09:00:00.000Z',
        endAt: '2026-12-01T10:30:00.000Z',
        isLocked: true,
      },
      db,
    );
    expect(block.version).toBe(1);
    expect(block.isLocked).toBe(true);

    const notif = await createNotificationSchedule(
      {
        scheduleBlockId: block.id,
        triggerAt: '2026-12-01T08:55:00.000Z',
      },
      db,
    );
    expect(notif.status).toBe('pending');

    await expect(
      createScheduleBlock(
        {
          title: 'Invalid block',
          startAt: '2026-12-01T10:00:00.000Z',
          endAt: '2026-12-01T09:00:00.000Z',
        },
        db,
      ),
    ).rejects.toThrow();

    await expect(
      createNotificationSchedule(
        {
          scheduleBlockId: 'non-existent-block',
          triggerAt: '2026-12-01T08:55:00.000Z',
        },
        db,
      ),
    ).rejects.toThrow();
  });

  it('rolls back both domain write and sync_queue when an error is thrown mid-transaction', async () => {
    await expect(
      db.withTransactionAsync(async () => {
        const now = '2026-12-01T12:00:00.000Z';
        await db.runAsync(
          `INSERT INTO tasks (
            id, title, notes, estimated_minutes, priority, status,
            due_at, completed_at, recurrence_rule_id, version,
            created_at, updated_at, deleted_at
          ) VALUES (?, ?, NULL, ?, 'medium', 'pending', NULL, NULL, NULL, 1, ?, ?, NULL)`,
          ['task-rollback-1', 'Should rollback', 30, now, now],
        );

        await enqueueSyncOperation(db, {
          entityType: 'task',
          entityId: 'task-rollback-1',
          operation: 'create',
          payload: { id: 'task-rollback-1' },
          clientVersion: 1,
          baseUpdatedAt: null,
          timestamp: now,
        });

        throw new Error('Simulated mid-transaction failure');
      }),
    ).rejects.toThrow('Simulated mid-transaction failure');

    expect(await getTaskById('task-rollback-1', db, true)).toBeNull();
    expect(await listAllSyncOperations(db)).toHaveLength(0);
  });

  it('retries Web SQLite initialization while web worker is still loading and surfaces real errors', async () => {
    const { Platform } = require('react-native') as { Platform: { OS: string } };
    const originalOs = Platform.OS;
    Platform.OS = 'web';

    try {
      await closeDatabase();
      const expoSqlite = require('expo-sqlite') as {
        openDatabaseAsync: jest.Mock | (() => Promise<SQLiteDatabase>);
      };
      const originalOpenAsync = expoSqlite.openDatabaseAsync;
      let attempts = 0;

      expoSqlite.openDatabaseAsync = async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error(
            'The SQLite web worker has not finished loading. Retry after the worker has finished loading.',
          );
        }
        return mockCreateNodeSqliteAdapter();
      };

      const webDb = await initializeDatabase('daypilot-web-retry.db', {
        maxWorkerRetries: 4,
        retryDelayMs: 5,
      });
      expect(attempts).toBe(3);
      const versionRow = await webDb.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
      expect(versionRow?.user_version).toBe(1);

      await closeDatabase();
      expoSqlite.openDatabaseAsync = async () => {
        throw new Error('Fatal disk failure');
      };
      await expect(
        initializeDatabase('daypilot-web-fail.db', { maxWorkerRetries: 3, retryDelayMs: 5 }),
      ).rejects.toThrow('Fatal disk failure');

      expoSqlite.openDatabaseAsync = originalOpenAsync;
    } finally {
      Platform.OS = originalOs;
    }
  });
});

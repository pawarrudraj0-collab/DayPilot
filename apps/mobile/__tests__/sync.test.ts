import type { SQLiteDatabase } from 'expo-sqlite';

import {
  closeDatabase,
  createTask,
  getTaskById,
  initializeDatabase,
  listAllSyncOperations,
  listDueSyncOperations,
  listPendingSyncOperations,
} from '@/data/db';
import { runSyncCycle, type SyncApiClient } from '@/data/sync';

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
}));

describe('Phase 6 offline-first sync engine', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    await closeDatabase();
    db = await initializeDatabase('daypilot-sync-test.db');
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('pushes pending outbox ops, marks them acked, and avoids duplicate push', async () => {
    await createTask({ id: 'task-sync-1', title: 'Sync me', estimatedMinutes: 30 }, db);

    const pushMock = jest.fn(async (_token, ops) => ({
      acked_op_ids: ops.map((o: { op_id: string }) => o.op_id),
      conflicts: [],
      server_time: '2026-12-01T12:00:00.000Z',
    }));
    const pullMock = jest.fn(async () => ({
      changes: [],
      server_cursor: '2026-12-01T12:00:00.000Z',
    }));

    const apiClient: SyncApiClient = {
      pushSyncOperations: pushMock,
      pullSyncChanges: pullMock,
    };

    const res1 = await runSyncCycle({
      db,
      token: 'jwt-token',
      apiClient,
      nowIso: '2026-12-01T12:00:00.000Z',
    });

    expect(res1.pushedAckedCount).toBe(1);
    expect(await listPendingSyncOperations(db)).toHaveLength(0);

    // Second run has 0 pending ops so pushSyncOperations is not called again
    const res2 = await runSyncCycle({
      db,
      token: 'jwt-token',
      apiClient,
      nowIso: '2026-12-01T12:01:00.000Z',
    });
    expect(res2.pushedAckedCount).toBe(0);
    expect(pushMock).toHaveBeenCalledTimes(1);
  });

  it('schedules retry backoff when push fails', async () => {
    await createTask({ id: 'task-retry-1', title: 'Retry task', estimatedMinutes: 20 }, db);

    const apiClient: SyncApiClient = {
      pushSyncOperations: jest.fn(async () => {
        throw new Error('Network timeout');
      }),
      pullSyncChanges: jest.fn(async () => ({
        changes: [],
        server_cursor: '2026-12-01T12:00:00.000Z',
      })),
    };

    await expect(
      runSyncCycle({
        db,
        token: 'jwt-token',
        apiClient,
        nowIso: '2026-12-01T12:00:00.000Z',
      }),
    ).rejects.toThrow('Network timeout');

    const allOps = await listAllSyncOperations(db);
    expect(allOps[0].retryCount).toBe(1);
    expect(allOps[0].lastError).toBe('Network timeout');
    expect(allOps[0].nextRetryAt).toBe('2026-12-01T12:00:05.000Z');

    // Not due yet at +2s, due at +6s
    expect(await listDueSyncOperations(db, '2026-12-01T12:00:02.000Z')).toHaveLength(0);
    expect(await listDueSyncOperations(db, '2026-12-01T12:00:06.000Z')).toHaveLength(1);
  });

  it('applies incremental pull and preserves pending local edits on conflict without blind overwrite', async () => {
    // Local pending task edit
    const localTask = await createTask(
      { id: 'task-local-pending', title: 'Local Pending Edit', estimatedMinutes: 25 },
      db,
    );

    const apiClient: SyncApiClient = {
      pushSyncOperations: jest.fn(async (_token, ops) => ({
        acked_op_ids: [],
        conflicts: [
          {
            op_id: ops[0].op_id,
            entity_type: 'task' as const,
            entity_id: localTask.id,
            reason: 'version_conflict' as const,
            server_version: 3,
            server_updated_at: '2026-12-01T12:05:00.000Z',
            server_record: { id: localTask.id, title: 'Server Overwrite Attempt' },
          },
        ],
        server_time: '2026-12-01T12:05:00.000Z',
      })),
      pullSyncChanges: jest.fn(async () => ({
        changes: [
          {
            entity_type: 'task' as const,
            entity_id: localTask.id,
            version: 3,
            updated_at: '2026-12-01T12:05:00.000Z',
            deleted_at: null,
            payload: {
              id: localTask.id,
              title: 'Server Overwrite Attempt',
              estimatedMinutes: 99,
            },
          },
          {
            entity_type: 'task' as const,
            entity_id: 'task-remote-new',
            version: 1,
            updated_at: '2026-12-01T12:04:00.000Z',
            deleted_at: null,
            payload: {
              id: 'task-remote-new',
              title: 'Remote Pulled Task',
              estimatedMinutes: 40,
            },
          },
        ],
        server_cursor: '2026-12-01T12:05:00.000Z',
      })),
    };

    const result = await runSyncCycle({
      db,
      token: 'jwt-token',
      apiClient,
      nowIso: '2026-12-01T12:06:00.000Z',
    });

    expect(result.pulledAppliedCount).toBe(1);
    expect(result.skippedPendingCount).toBe(1);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].entityId).toBe(localTask.id);

    // Local pending task must NOT be overwritten
    const preservedLocal = await getTaskById(localTask.id, db);
    expect(preservedLocal?.title).toBe('Local Pending Edit');
    expect(preservedLocal?.estimatedMinutes).toBe(25);

    // Remote non-conflicting task IS applied without creating an outbox entry
    const pulledRemote = await getTaskById('task-remote-new', db);
    expect(pulledRemote?.title).toBe('Remote Pulled Task');
    const pending = await listPendingSyncOperations(db);
    expect(pending.map((p) => p.entityId)).toEqual([localTask.id]);
  });
});

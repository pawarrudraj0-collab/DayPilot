import { render } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import React from 'react';
import { Platform } from 'react-native';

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

const mockOpenDatabaseAsync = jest.fn(async (_name: string) => mockCreateNodeSqliteAdapter());

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => mockCreateNodeSqliteAdapter(),
  openDatabaseAsync: (name: string) => mockOpenDatabaseAsync(name),
}));

import {
  closeDatabase,
  createTask,
  initializeDatabase,
  isOpfsLockError,
  isUsingInMemoryFallback,
  listTasks,
} from '@/data/db';
import { clearWebAuthHash } from '@/data/sync';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { useRoutineStore } from '@/state/routineStore';

const OPFS_LOCK_MESSAGE =
  "Failed to execute 'createSyncAccessHandle' on 'FileSystemFileHandle': Access Handles cannot be created if there is another open Access Handle or Writable stream associated with the same file.";

describe('Web OPFS lock resilience & auth hash cleanup', () => {
  const originalPlatformOs = Platform.OS;

  beforeEach(async () => {
    jest.clearAllMocks();
    await closeDatabase();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'web',
    });
  });

  afterEach(async () => {
    await closeDatabase();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOs,
    });
  });

  it('retries transient OPFS createSyncAccessHandle contention and succeeds', async () => {
    let calls = 0;
    mockOpenDatabaseAsync.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error(OPFS_LOCK_MESSAGE);
      }
      return mockCreateNodeSqliteAdapter();
    });

    const db = await initializeDatabase('daypilot-retry.db', {
      maxWorkerRetries: 2,
      retryDelayMs: 1,
    });

    expect(calls).toBe(2);
    expect(isUsingInMemoryFallback()).toBe(false);
    expect(isOpfsLockError(new Error(OPFS_LOCK_MESSAGE))).toBe(true);

    const task = await createTask({ title: 'Recovered task', estimatedMinutes: 30 }, db);
    const tasks = await listTasks(db);
    expect(tasks.some((t) => t.id === task.id)).toBe(true);
  });

  it('falls back to :memory: SQLite when OPFS remains locked across retries on web', async () => {
    mockOpenDatabaseAsync.mockImplementation(async (name: string) => {
      if (name === ':memory:') {
        return mockCreateNodeSqliteAdapter();
      }
      throw new Error(OPFS_LOCK_MESSAGE);
    });

    const db = await initializeDatabase('daypilot-locked.db', {
      maxWorkerRetries: 1,
      retryDelayMs: 1,
    });

    expect(isUsingInMemoryFallback()).toBe(true);
    expect(mockOpenDatabaseAsync).toHaveBeenCalledWith(':memory:');

    const task = await createTask({ title: 'In-memory fallback task', estimatedMinutes: 25 }, db);
    const tasks = await listTasks(db);
    expect(tasks.some((t) => t.id === task.id)).toBe(true);
  });

  it('clears Supabase auth fragment from window.location.hash while preserving pathname', () => {
    const replaceState = jest.fn();
    const originalWindow = (globalThis as { window?: unknown }).window;

    (globalThis as { window: unknown }).window = {
      location: {
        pathname: '/routines',
        search: '?tab=today',
        hash: '#access_token=abc123&refresh_token=xyz&token_type=bearer',
      },
      history: { replaceState },
    };

    try {
      expect(clearWebAuthHash()).toBe(true);
      expect(replaceState).toHaveBeenCalledWith(null, '', '/routines?tab=today');

      // Non-auth hashes should not be touched
      replaceState.mockClear();
      (
        globalThis as { window: { location: { hash: string } } }
      ).window.location.hash = '#section-overview';
      expect(clearWebAuthHash()).toBe(false);
      expect(replaceState).not.toHaveBeenCalled();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });

  it('recovers silently to pure-memory fallback on OPFS lock during startup and shows zero AuthScreen errors', async () => {
    // Even if both daypilot.db and :memory: wa-sqlite reject with OPFS lock, pure-memory fallback succeeds
    mockOpenDatabaseAsync.mockImplementation(async () => {
      throw new Error(OPFS_LOCK_MESSAGE);
    });

    await useRoutineStore.getState().loadRoutine();
    expect(useRoutineStore.getState().error).toBeNull();
    expect(isUsingInMemoryFallback()).toBe(true);

    const { queryByTestId } = await render(
      React.createElement(AuthScreen, {
        error: useRoutineStore.getState().error,
        onSignIn: async () => {},
        onSignUp: async () => {},
        onContinueOffline: () => {},
      }),
    );

    expect(queryByTestId('auth-error-banner')).toBeNull();
  });
});

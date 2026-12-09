import { openDatabaseAsync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { createPureMemorySqliteAdapter } from './memorySqliteFallback';
import { MIGRATIONS } from './migrations';

const DEFAULT_DB_NAME = 'daypilot.db';
const WEB_WORKER_NOT_READY_FRAGMENT = 'SQLite web worker has not finished loading';
const OPFS_LOCK_ERROR_FRAGMENTS = [
  'createSyncAccessHandle',
  'Access Handles cannot be created',
];

let dbInstance: SQLiteDatabase | null = null;
let initializedDb: SQLiteDatabase | null = null;
let pendingInitPromise: Promise<SQLiteDatabase> | null = null;
let usingInMemoryFallback = false;

function isWebWorkerNotReadyError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes(WEB_WORKER_NOT_READY_FRAGMENT);
}

export function isOpfsLockError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return OPFS_LOCK_ERROR_FRAGMENTS.some((fragment) => message.includes(fragment));
}

export function isTransientWebDbError(error: unknown): boolean {
  return isWebWorkerNotReadyError(error) || isOpfsLockError(error);
}

export function isUsingInMemoryFallback(): boolean {
  return usingInMemoryFallback;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function getDatabase(dbName: string = DEFAULT_DB_NAME): SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = openDatabaseSync(dbName);
  }
  return dbInstance;
}

export function setDatabaseInstance(db: SQLiteDatabase | null): void {
  dbInstance = db;
  initializedDb = null;
  pendingInitPromise = null;
  usingInMemoryFallback = false;
}

export async function applyMigrations(db: SQLiteDatabase): Promise<number> {
  await db.execAsync('PRAGMA foreign_keys = ON;');
  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  let currentVersion = versionRow?.user_version ?? 0;

  const pendingMigrations = MIGRATIONS.filter((m) => m.version > currentVersion).sort(
    (a, b) => a.version - b.version,
  );

  for (const migration of pendingMigrations) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(migration.sql);
      await db.execAsync(`PRAGMA user_version = ${migration.version};`);
    });
    currentVersion = migration.version;
  }

  return currentVersion;
}

async function openDatabaseWithWebSupport(dbName: string): Promise<SQLiteDatabase> {
  if (dbInstance) {
    return dbInstance;
  }

  if (Platform.OS === 'web' && typeof openDatabaseAsync === 'function') {
    dbInstance = await openDatabaseAsync(dbName);
    return dbInstance;
  }

  dbInstance = openDatabaseSync(dbName);
  return dbInstance;
}

async function openInMemoryFallbackDatabase(): Promise<SQLiteDatabase> {
  if (Platform.OS === 'web' && typeof openDatabaseAsync === 'function') {
    try {
      const mem = await openDatabaseAsync(':memory:');
      await applyMigrations(mem);
      return mem;
    } catch {
      const pure = createPureMemorySqliteAdapter();
      await applyMigrations(pure);
      return pure;
    }
  }
  const syncMem = openDatabaseSync(':memory:');
  await applyMigrations(syncMem);
  return syncMem;
}

export async function initializeDatabase(
  dbName: string = DEFAULT_DB_NAME,
  options: { maxWorkerRetries?: number; retryDelayMs?: number; forceMemoryFallback?: boolean } = {},
): Promise<SQLiteDatabase> {
  if (options.forceMemoryFallback) {
    dbInstance = null;
    initializedDb = null;
    pendingInitPromise = null;
    const memDb = await openInMemoryFallbackDatabase();
    dbInstance = memDb;
    initializedDb = memDb;
    usingInMemoryFallback = true;
    return memDb;
  }

  if (dbInstance && initializedDb === dbInstance) {
    return dbInstance;
  }

  if (pendingInitPromise) {
    return pendingInitPromise;
  }

  const maxRetries = options.maxWorkerRetries ?? 6;
  const baseDelayMs = options.retryDelayMs ?? 120;

  pendingInitPromise = (async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const db = await openDatabaseWithWebSupport(dbName);
        if (initializedDb !== db) {
          await applyMigrations(db);
          initializedDb = db;
        }
        usingInMemoryFallback = false;
        return db;
      } catch (err) {
        lastError = err;
        dbInstance = null;
        initializedDb = null;

        if (
          Platform.OS === 'web' &&
          ((isOpfsLockError(err) && attempt >= Math.min(2, maxRetries)) ||
            (isTransientWebDbError(err) && attempt === maxRetries))
        ) {
          const memDb = await openInMemoryFallbackDatabase();
          dbInstance = memDb;
          initializedDb = memDb;
          usingInMemoryFallback = true;
          return memDb;
        }

        if (!isTransientWebDbError(err) || attempt === maxRetries) {
          throw err;
        }
        await sleep(baseDelayMs * (attempt + 1));
      }
    }
    throw lastError;
  })();

  try {
    return await pendingInitPromise;
  } finally {
    pendingInitPromise = null;
  }
}

export async function closeDatabase(): Promise<void> {
  pendingInitPromise = null;
  usingInMemoryFallback = false;
  if (dbInstance) {
    await dbInstance.closeAsync();
    dbInstance = null;
    initializedDb = null;
  }
}

export async function resetDatabase(db: SQLiteDatabase = getDatabase()): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = OFF;');
  await db.execAsync(`
    DROP TABLE IF EXISTS sync_queue;
    DROP TABLE IF EXISTS notification_schedules;
    DROP TABLE IF EXISTS schedule_blocks;
    DROP TABLE IF EXISTS tasks;
    DROP TABLE IF EXISTS recurrence_rules;
    DROP TABLE IF EXISTS user_preferences;
    PRAGMA user_version = 0;
  `);
  await db.execAsync('PRAGMA foreign_keys = ON;');
  initializedDb = null;
  await applyMigrations(db);
  initializedDb = db;
}

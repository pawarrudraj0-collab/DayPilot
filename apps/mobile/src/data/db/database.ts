import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import { MIGRATIONS } from './migrations';

const DEFAULT_DB_NAME = 'daypilot.db';

let dbInstance: SQLiteDatabase | null = null;
let initializedDb: SQLiteDatabase | null = null;

export function getDatabase(dbName: string = DEFAULT_DB_NAME): SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = openDatabaseSync(dbName);
  }
  return dbInstance;
}

export function setDatabaseInstance(db: SQLiteDatabase | null): void {
  dbInstance = db;
  initializedDb = null;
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

export async function initializeDatabase(dbName: string = DEFAULT_DB_NAME): Promise<SQLiteDatabase> {
  const db = getDatabase(dbName);
  if (initializedDb !== db) {
    await applyMigrations(db);
    initializedDb = db;
  }
  return db;
}

export async function closeDatabase(): Promise<void> {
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

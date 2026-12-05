import type { SQLiteDatabase } from 'expo-sqlite';

import {
  closeDatabase,
  completeTask,
  createScheduleBlock,
  createTask,
  getScheduleBlockById,
  getTaskById,
  initializeDatabase,
  listActiveNotificationSchedules,
  listNotificationSchedulesByBlock,
  softDeleteScheduleBlock,
  updateScheduleBlock,
} from '@/data/db';
import {
  ensureAndroidNotificationChannels,
  handleNotificationActionResponse,
  initializeNotificationPlatform,
  isWithinQuietHours,
  NOTIFICATION_ACTION_COMPLETE,
  NOTIFICATION_ACTION_SNOOZE_15M,
  reconcileNotifications,
} from '@/platform/notifications';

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

const mockScheduleNotificationAsync = jest.fn(async () => 'platform-notif-1');
const mockCancelScheduledNotificationAsync = jest.fn(async () => {});
const mockSetNotificationChannelAsync = jest.fn(async () => {});
const mockSetNotificationCategoryAsync = jest.fn(async () => {});
const mockSetNotificationHandler = jest.fn();

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => mockCreateNodeSqliteAdapter(),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: null,
  },
}));

jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: {
    DATE: 'date',
  },
  AndroidImportance: {
    HIGH: 4,
  },
  setNotificationHandler: (...args: unknown[]) => mockSetNotificationHandler(...args),
  setNotificationChannelAsync: (...args: unknown[]) =>
    (mockSetNotificationChannelAsync as (...a: unknown[]) => Promise<void>)(...args),
  setNotificationCategoryAsync: (...args: unknown[]) =>
    (mockSetNotificationCategoryAsync as (...a: unknown[]) => Promise<void>)(...args),
  scheduleNotificationAsync: (...args: unknown[]) =>
    (mockScheduleNotificationAsync as (...a: unknown[]) => Promise<string>)(...args),
  cancelScheduledNotificationAsync: (...args: unknown[]) =>
    (mockCancelScheduledNotificationAsync as (...a: unknown[]) => Promise<void>)(...args),
}));

describe('Phase 5 Android local notifications', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    jest.clearAllMocks();
    let seq = 0;
    mockScheduleNotificationAsync.mockImplementation(async () => `platform-notif-${++seq}`);
    await closeDatabase();
    db = await initializeDatabase('daypilot-notifications-test.db');
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('excludes blocks falling inside overnight quiet hours', () => {
    // 22:00 -> 07:00 in America/New_York (UTC-5 in December)
    // 23:30 EST = 04:30Z next day (inside quiet hours)
    expect(isWithinQuietHours('2026-12-02T04:30:00.000Z', '22:00', '07:00', 'America/New_York')).toBe(
      true,
    );
    // 06:15 EST = 11:15Z (inside quiet hours)
    expect(isWithinQuietHours('2026-12-02T11:15:00.000Z', '22:00', '07:00', 'America/New_York')).toBe(
      true,
    );
    // 09:00 EST = 14:00Z (outside quiet hours)
    expect(isWithinQuietHours('2026-12-02T14:00:00.000Z', '22:00', '07:00', 'America/New_York')).toBe(
      false,
    );
  });

  it('reconciles 48h upcoming blocks: adds, updates, skips quiet hours, and cancels on completion/deletion', async () => {
    const nowIso = '2026-12-01T10:00:00.000Z';

    const t1 = await createTask({ title: 'Block A', estimatedMinutes: 30 }, db);
    const t2 = await createTask({ title: 'Block Quiet', estimatedMinutes: 30 }, db);
    const t3 = await createTask({ title: 'Block Beyond 48h', estimatedMinutes: 30 }, db);

    const b1 = await createScheduleBlock(
      {
        taskId: t1.id,
        title: 'Block A',
        startAt: '2026-12-01T14:00:00.000Z',
        endAt: '2026-12-01T14:30:00.000Z',
      },
      db,
    );
    // Inside quiet hours (23:00 UTC)
    await createScheduleBlock(
      {
        taskId: t2.id,
        title: 'Block Quiet',
        startAt: '2026-12-01T23:00:00.000Z',
        endAt: '2026-12-01T23:30:00.000Z',
      },
      db,
    );
    // Beyond 48h (72h ahead)
    await createScheduleBlock(
      {
        taskId: t3.id,
        title: 'Block Beyond 48h',
        startAt: '2026-12-04T14:00:00.000Z',
        endAt: '2026-12-04T14:30:00.000Z',
      },
      db,
    );

    const first = await reconcileNotifications({
      db,
      nowIso,
      quietStart: '22:00',
      quietEnd: '07:00',
      timezone: 'UTC',
    });

    expect(first).toEqual({
      scheduledCount: 1,
      cancelledCount: 0,
      skippedQuietHoursCount: 1,
      unchangedCount: 0,
    });
    expect(mockScheduleNotificationAsync).toHaveBeenCalledTimes(1);

    // Re-running with no changes leaves notification unchanged
    const second = await reconcileNotifications({
      db,
      nowIso,
      quietStart: '22:00',
      quietEnd: '07:00',
      timezone: 'UTC',
    });
    expect(second.unchangedCount).toBe(1);
    expect(second.scheduledCount).toBe(0);

    // Updating block time cancels old and schedules new
    await updateScheduleBlock(
      b1.id,
      {
        startAt: '2026-12-01T15:00:00.000Z',
        endAt: '2026-12-01T15:30:00.000Z',
      },
      db,
    );

    const third = await reconcileNotifications({
      db,
      nowIso,
      quietStart: '22:00',
      quietEnd: '07:00',
      timezone: 'UTC',
    });
    expect(third.cancelledCount).toBe(1);
    expect(third.scheduledCount).toBe(1);
    expect(mockCancelScheduledNotificationAsync).toHaveBeenCalledWith('platform-notif-1');

    // Completing task & deleting block cancels remaining notification
    await completeTask(t1.id, db);
    await softDeleteScheduleBlock(b1.id, db);

    const fourth = await reconcileNotifications({
      db,
      nowIso,
      quietStart: '22:00',
      quietEnd: '07:00',
      timezone: 'UTC',
    });
    expect(fourth.cancelledCount).toBe(1);
    expect(await listActiveNotificationSchedules(db)).toHaveLength(0);
  });

  it('handles COMPLETE and SNOOZE_15M notification action responses', async () => {
    const task = await createTask({ title: 'Action Task', estimatedMinutes: 30 }, db);
    const block = await createScheduleBlock(
      {
        taskId: task.id,
        title: 'Action Task',
        startAt: '2026-12-01T14:00:00.000Z',
        endAt: '2026-12-01T14:30:00.000Z',
      },
      db,
    );

    await handleNotificationActionResponse({
      actionIdentifier: NOTIFICATION_ACTION_SNOOZE_15M,
      data: {
        scheduleBlockId: block.id,
        taskId: task.id,
        title: block.title,
      },
      db,
      nowIso: '2026-12-01T14:00:00.000Z',
    });

    const snoozed = await listNotificationSchedulesByBlock(block.id, db);
    expect(snoozed).toHaveLength(1);
    expect(snoozed[0].triggerAt).toBe('2026-12-01T14:15:00.000Z');
    expect(snoozed[0].status).toBe('scheduled');

    await handleNotificationActionResponse({
      actionIdentifier: NOTIFICATION_ACTION_COMPLETE,
      data: {
        scheduleBlockId: block.id,
        taskId: task.id,
        title: block.title,
      },
      db,
    });

    const completedTask = await getTaskById(task.id, db);
    const completedBlock = await getScheduleBlockById(block.id, db);
    expect(completedTask?.status).toBe('completed');
    expect(completedBlock?.status).toBe('completed');
    expect(await listActiveNotificationSchedules(db)).toHaveLength(0);
  });

  it('gracefully degrades when Android channel setup rejects or runs inside Expo Go', async () => {
    const { Platform } = require('react-native') as { Platform: { OS: string } };
    const originalOs = Platform.OS;
    Platform.OS = 'android';

    try {
      mockSetNotificationChannelAsync.mockRejectedValueOnce(
        new Error('java.lang.NullPointerException'),
      );
      await expect(initializeNotificationPlatform()).resolves.toBeUndefined();

      const Constants = require('expo-constants').default as { appOwnership: string | null };
      Constants.appOwnership = 'expo';
      mockSetNotificationChannelAsync.mockClear();

      await expect(ensureAndroidNotificationChannels()).resolves.toBeUndefined();
      expect(mockSetNotificationChannelAsync).not.toHaveBeenCalled();
      Constants.appOwnership = null;
    } finally {
      Platform.OS = originalOs;
    }
  });
});

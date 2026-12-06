import type { SQLiteDatabase } from 'expo-sqlite';
import { Vibration } from 'react-native';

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

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
}));

const mockScheduleNotificationAsync = jest.fn(async () => 'os-notif-1');
jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: (...args: unknown[]) =>
    mockScheduleNotificationAsync(...(args as [])),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  setNotificationChannelAsync: jest.fn(async () => {}),
  setNotificationCategoryAsync: jest.fn(async () => {}),
  setNotificationHandler: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { MAX: 5, HIGH: 4 },
  AndroidNotificationPriority: { MAX: 'max' },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

import * as Speech from 'expo-speech';
import {
  closeDatabase,
  createScheduleBlock,
  createTask,
  getUserPreferences,
  initializeDatabase,
} from '@/data/db';
import {
  findDuePreReminderBlock,
  getVibrationPattern,
  reconcileNotifications,
  selectUpcoming48hCandidates,
  stopLoudAlertEffects,
  triggerLoudAlertEffects,
} from '@/platform/notifications';
import { useRoutineStore } from '@/state/routineStore';

describe('Reminder modes, vibration intensity, and 5-minute pre-reminders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRoutineStore.setState({
      activeReminderBlock: null,
      activeReminderIsPre5m: false,
      dismissedReminderIds: [],
      dismissedPreReminderIds: [],
      reminderMode: 'loud_voice',
      vibrationIntensity: 'medium',
      preReminder5m: true,
    });
  });

  afterEach(async () => {
    stopLoudAlertEffects();
    await closeDatabase();
  });

  it('produces distinct vibration patterns and suppresses speech in vibration_only mode', () => {
    const low = getVibrationPattern('low');
    const medium = getVibrationPattern('medium');
    const high = getVibrationPattern('high');

    expect(low).not.toEqual(medium);
    expect(medium).not.toEqual(high);
    expect(high.length).toBeGreaterThan(low.length);

    const vibrateSpy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});

    triggerLoudAlertEffects('Revision', {
      reminderMode: 'vibration_only',
      vibrationIntensity: 'high',
      maxRepeats: 1,
    });

    expect(vibrateSpy).toHaveBeenCalledWith(high);
    expect(Speech.speak).not.toHaveBeenCalled();

    triggerLoudAlertEffects('Revision', {
      reminderMode: 'loud_voice',
      vibrationIntensity: 'low',
      maxRepeats: 1,
    });
    expect(vibrateSpy).toHaveBeenCalledWith(low);
    expect(Speech.speak).toHaveBeenCalled();
  });

  it('persists reminder_mode, vibration_intensity, and pre_reminder_5m in SQLite', async () => {
    const db = await initializeDatabase('daypilot-reminder-prefs.db');
    await useRoutineStore.getState().setReminderMode('vibration_only');
    await useRoutineStore.getState().setVibrationIntensity('high');
    await useRoutineStore.getState().setPreReminder5m(false);

    const persisted = await getUserPreferences('default', db);
    expect(persisted?.reminderMode).toBe('vibration_only');
    expect(persisted?.vibrationIntensity).toBe('high');
    expect(persisted?.preReminder5m).toBe(false);

    // Reload into store and confirm hydration
    useRoutineStore.setState({
      reminderMode: 'loud_voice',
      vibrationIntensity: 'low',
      preReminder5m: true,
    });
    await useRoutineStore.getState().loadRoutine();
    expect(useRoutineStore.getState().reminderMode).toBe('vibration_only');
    expect(useRoutineStore.getState().vibrationIntensity).toBe('high');
    expect(useRoutineStore.getState().preReminder5m).toBe(false);
  });

  it('schedules and triggers 5-minute advance heads-up without blocking start-time reminder', async () => {
    const db = await initializeDatabase('daypilot-pre5m.db');
    const task = await createTask({ title: 'Physics Revision', estimatedMinutes: 60 }, db);

    const nowMs = Date.parse('2026-12-06T10:00:00.000Z');
    const startIso = new Date(nowMs + 20 * 60_000).toISOString();
    const endIso = new Date(nowMs + 80 * 60_000).toISOString();

    const block = await createScheduleBlock(
      { taskId: task.id, title: 'Physics Revision', startAt: startIso, endAt: endIso },
      db,
    );

    const { candidates } = selectUpcoming48hCandidates([block], {
      nowIso: new Date(nowMs).toISOString(),
      timezone: 'UTC',
      preReminder5m: true,
    });
    expect(candidates).toHaveLength(2);
    expect(candidates[0]?.isPreReminder).toBe(true);
    expect(Date.parse(candidates[0]!.triggerAt)).toBe(Date.parse(startIso) - 5 * 60_000);
    expect(candidates[1]?.isPreReminder).toBe(false);

    const summary = await reconcileNotifications({
      db,
      nowIso: new Date(nowMs).toISOString(),
      notificationsEnabled: true,
      timezone: 'UTC',
      preReminder5m: true,
      reminderMode: 'loud_voice',
    });
    expect(summary.scheduledCount).toBe(2);
    expect(mockScheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Starting in 5 min: Physics Revision',
        }),
      }),
    );

    // Due detection 4 minutes before start triggers pre-reminder, and dismissing it still allows start-time reminder
    const preCheckMs = Date.parse(startIso) - 4 * 60_000;
    expect(findDuePreReminderBlock([block], new Set(), preCheckMs)?.id).toBe(block.id);

    useRoutineStore.setState({ blocks: [block], preReminder5m: true });
    useRoutineStore.getState().checkDueReminders(preCheckMs);
    expect(useRoutineStore.getState().activeReminderBlock?.id).toBe(block.id);
    expect(useRoutineStore.getState().activeReminderIsPre5m).toBe(true);

    useRoutineStore.getState().dismissActiveReminder();
    expect(useRoutineStore.getState().dismissedPreReminderIds).toContain(block.id);
    expect(useRoutineStore.getState().dismissedReminderIds).not.toContain(block.id);

    // At actual start time, the main reminder still fires
    useRoutineStore.getState().checkDueReminders(Date.parse(startIso) + 5_000);
    expect(useRoutineStore.getState().activeReminderBlock?.id).toBe(block.id);
    expect(useRoutineStore.getState().activeReminderIsPre5m).toBe(false);
  });
});

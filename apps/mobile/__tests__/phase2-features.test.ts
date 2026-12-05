import { fireEvent, render, waitFor } from '@testing-library/react-native';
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

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => mockCreateNodeSqliteAdapter(),
  openDatabaseAsync: async () => mockCreateNodeSqliteAdapter(),
}));

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: null as string | null,
    executionEnvironment: null as string | null,
    expoConfig: { extra: { eas: { projectId: 'proj-123' } } },
  },
}));

const mockGetPermissionsAsync = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockGetExpoPushTokenAsync = jest.fn();

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: (...args: unknown[]) => mockGetPermissionsAsync(...args),
  requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissionsAsync(...args),
  getExpoPushTokenAsync: (...args: unknown[]) => mockGetExpoPushTokenAsync(...args),
  setNotificationChannelAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(),
  AndroidImportance: { MAX: 5, HIGH: 4 },
}));

import Constants from 'expo-constants';
import {
  closeDatabase,
  initializeDatabase,
  listScheduleBlocks,
  type ScheduleBlockRecord,
} from '@/data/db';
import type { SyncApiClient } from '@/data/sync/types';
import { parseQuickCaptureSmart } from '@/features/assistant/nlTaskParser';
import {
  computeConsecutiveDayStreak,
  computeDailyProgress,
  DailyMomentumCard,
} from '@/features/timeline/DailyMomentumCard';
import { registerExpoPushTokenIfSupported } from '@/platform/notifications';
import { useRoutineStore } from '@/state/routineStore';

function makeBlock(
  id: string,
  localDate: string,
  hour: number,
  status: ScheduleBlockRecord['status'],
): ScheduleBlockRecord {
  const start = new Date(`${localDate}T${String(hour).padStart(2, '0')}:00:00`);
  const end = new Date(start.getTime() + 60 * 60_000);
  return {
    id,
    taskId: `task-${id}`,
    title: `Block ${id}`,
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    status,
    isLocked: false,
    version: 1,
    createdAt: start.toISOString(),
    updatedAt: start.toISOString(),
    deletedAt: null,
  };
}

describe('Phase 2 features', () => {
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    (Constants as { appOwnership: string | null }).appOwnership = null;
    (Constants as { executionEnvironment: string | null }).executionEnvironment = null;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
  });

  afterEach(async () => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOs,
    });
    await closeDatabase();
  });

  it('computes daily progress, consecutive streak, and renders DailyMomentumCard rollover', async () => {
    const blocks: ScheduleBlockRecord[] = [
      makeBlock('1', '2026-12-03', 9, 'completed'),
      makeBlock('2', '2026-12-04', 9, 'completed'),
      makeBlock('3', '2026-12-05', 9, 'completed'),
      makeBlock('4', '2026-12-05', 11, 'planned'),
    ];

    expect(computeDailyProgress(blocks, '2026-12-05')).toEqual({
      completedCount: 1,
      totalCount: 2,
    });
    expect(computeConsecutiveDayStreak(blocks, '2026-12-05')).toBe(3);

    const onRollover = jest.fn(async () => {});
    const { getByTestId } = await render(
      React.createElement(DailyMomentumCard, {
        blocks,
        todayKey: '2026-12-05',
        onRolloverUnfinished: onRollover,
      }),
    );

    expect(getByTestId('daily-progress-text').props.children.join('')).toContain(
      '1 / 2 blocks (50%)',
    );
    expect(getByTestId('daily-streak-text').props.children.join('')).toContain('3 day streak');

    fireEvent.press(getByTestId('btn-rollover-unfinished'));
    await waitFor(() => {
      expect(onRollover).toHaveBeenCalledTimes(1);
    });
  });

  it('rolloverUnfinishedToTomorrow moves incomplete blocks for today to tomorrow in SQLite', async () => {
    const db = await initializeDatabase('daypilot-phase2-rollover.db');
    await useRoutineStore.getState().loadRoutine();

    await useRoutineStore.getState().saveTask({
      title: 'Finish lab report',
      estimatedMinutes: 60,
      priorityLevel: 2,
      fixedStartTime: '14:00',
    });

    const todayDate = new Date();
    const todayKey = [
      todayDate.getFullYear(),
      String(todayDate.getMonth() + 1).padStart(2, '0'),
      String(todayDate.getDate()).padStart(2, '0'),
    ].join('-');

    const beforeBlocks = await listScheduleBlocks(db);
    expect(beforeBlocks.length).toBeGreaterThan(0);

    const movedCount = await useRoutineStore.getState().rolloverUnfinishedToTomorrow(todayKey);
    expect(movedCount).toBe(beforeBlocks.length);

    const afterBlocks = await listScheduleBlocks(db);
    const expectedTomorrow = new Date(todayDate);
    expectedTomorrow.setDate(expectedTomorrow.getDate() + 1);
    const tomorrowKey = [
      expectedTomorrow.getFullYear(),
      String(expectedTomorrow.getMonth() + 1).padStart(2, '0'),
      String(expectedTomorrow.getDate()).padStart(2, '0'),
    ].join('-');

    for (const block of afterBlocks) {
      const d = new Date(block.startAt);
      const blockDayKey = [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
      ].join('-');
      expect(blockDayKey).toBe(tomorrowKey);
    }
  });

  it('skips push token registration on web and Expo Go, and registers on native standalone/dev build', async () => {
    const registerDevicePushToken = jest.fn(async () => ({
      id: 'tok-1',
      expoPushToken: 'ExponentPushToken[abc]',
      platform: 'android' as const,
      updatedAt: '2026-12-05T10:00:00Z',
    }));
    const fakeApiClient = {
      registerDevicePushToken,
    } as unknown as SyncApiClient;

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    await expect(
      registerExpoPushTokenIfSupported({ authToken: 'jwt-1', apiClient: fakeApiClient }),
    ).resolves.toEqual({ registered: false, reason: 'web_unsupported' });

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    (Constants as { appOwnership: string | null }).appOwnership = 'expo';
    await expect(
      registerExpoPushTokenIfSupported({ authToken: 'jwt-1', apiClient: fakeApiClient }),
    ).resolves.toEqual({ registered: false, reason: 'expo_go_skipped' });

    (Constants as { appOwnership: string | null }).appOwnership = null;
    mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[abc]' });

    await expect(
      registerExpoPushTokenIfSupported({ authToken: 'jwt-1', apiClient: fakeApiClient }),
    ).resolves.toEqual({ registered: true, token: 'ExponentPushToken[abc]' });

    expect(registerDevicePushToken).toHaveBeenCalledWith('jwt-1', {
      expo_push_token: 'ExponentPushToken[abc]',
      platform: 'android',
    });
  });

  it('routes single-line offline, multi-task AI when authenticated, and multi-task offline fallback', async () => {
    const single = await parseQuickCaptureSmart({
      text: 'Study 9 to 10 am',
      timezone: 'UTC',
      token: 'jwt-1',
    });
    expect(single.usedAi).toBe(false);
    expect(single.items).toHaveLength(1);
    expect(single.items[0]?.title).toBe('Study');

    const parseTaskWithAi = jest.fn(async (_token: string, payload: { text: string }) => ({
      status: 'ok' as const,
      proposal: {
        title: payload.text.trim(),
        estimated_minutes: 45,
        priority_level: 2 as const,
        is_fixed: true,
        fixed_start_time: '15:00',
        deadline_at: null,
      },
      reason: null,
    }));
    const fakeApiClient = {
      parseTaskWithAi,
    } as unknown as SyncApiClient;

    const multiAi = await parseQuickCaptureSmart({
      text: 'Gym 7am and Study 2pm',
      timezone: 'UTC',
      referenceDate: '2026-12-05',
      token: 'jwt-1',
      apiClient: fakeApiClient,
    });
    expect(multiAi.usedAi).toBe(true);
    expect(parseTaskWithAi).toHaveBeenCalledTimes(2);
    expect(multiAi.items).toHaveLength(2);

    const multiOffline = await parseQuickCaptureSmart({
      text: 'Gym 7 to 8 am and Study 2 to 3 pm',
      timezone: 'UTC',
      token: null,
    });
    expect(multiOffline.usedAi).toBe(false);
    expect(multiOffline.items).toHaveLength(2);
    expect(multiOffline.items[0]?.title).toBe('Gym');
    expect(multiOffline.items[1]?.title).toBe('Study');
  });
});

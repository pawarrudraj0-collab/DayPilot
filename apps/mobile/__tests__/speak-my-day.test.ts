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

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: null as string | null,
  },
}));

const mockSetNotificationChannelAsync = jest.fn(async () => {});
const mockScheduleNotificationAsync = jest.fn(async () => 'os-notif-1');

jest.mock('expo-notifications', () => ({
  setNotificationChannelAsync: (...args: unknown[]) =>
    mockSetNotificationChannelAsync(...(args as [])),
  setNotificationCategoryAsync: jest.fn(async () => {}),
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: (...args: unknown[]) =>
    mockScheduleNotificationAsync(...(args as [])),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { MAX: 5, HIGH: 4 },
  AndroidNotificationPriority: { MAX: 'max' },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
}));

import Constants from 'expo-constants';
import { closeDatabase, createScheduleBlock, createTask, initializeDatabase } from '@/data/db';
import { SpeakMyDayModal } from '@/features/assistant/SpeakMyDayModal';
import {
  ensureAndroidNotificationChannels,
  getNotificationRuntimeMode,
  LOUD_ALARM_CHANNEL_ID,
  reconcileNotifications,
} from '@/platform/notifications';
import type { SaveTaskInput } from '@/state/routineStore';

describe('Speak My Day & OS Loud Alarm Notifications', () => {
  const originalPlatformOs = Platform.OS;

  beforeEach(async () => {
    jest.clearAllMocks();
    (Constants as { appOwnership: string | null }).appOwnership = null;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    await closeDatabase();
  });

  afterEach(async () => {
    await closeDatabase();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
  });

  it('generates Option A/B routine preview with hydration and requires explicit approval', async () => {
    const onApprovePlan = jest.fn(async (_items: SaveTaskInput[]) => {});
    const onClose = jest.fn();

    const { getByTestId, queryByTestId } = await render(
      React.createElement(SpeakMyDayModal, {
        visible: true,
        timezone: 'UTC',
        referenceDate: '2026-12-06',
        onClose,
        onApprovePlan,
      }),
    );

    expect(queryByTestId('btn-approve-routine-plan')).toBeNull();

    fireEvent.press(getByTestId('btn-fill-example-routine'));
    await waitFor(() => {
      expect(getByTestId('btn-generate-routine-plan').props.accessibilityState?.disabled).toBe(
        false,
      );
    });
    fireEvent.press(getByTestId('btn-generate-routine-plan'));

    await waitFor(
      () => {
        expect(getByTestId('btn-approve-routine-plan')).toBeTruthy();
      },
      { timeout: 5000 },
    );
    expect(onApprovePlan).not.toHaveBeenCalled();

    fireEvent.press(getByTestId('btn-variant-option_b'));
    fireEvent.press(getByTestId('btn-approve-routine-plan'));

    await waitFor(() => {
      expect(onApprovePlan).toHaveBeenCalledTimes(1);
    });

    const approvedItems = onApprovePlan.mock.calls[0]?.[0] as Array<{
      title: string;
      category?: string;
      loudReminder?: boolean;
    }>;
    expect(approvedItems.length).toBeGreaterThan(4);
    expect(approvedItems.some((item) => item.category === 'hydration')).toBe(true);
    expect(approvedItems.every((item) => item.loudReminder === true)).toBe(true);
  });

  it('guards Expo Go channels and configures daypilot-loud-alarm on native Android builds', async () => {
    (Constants as { appOwnership: string | null }).appOwnership = 'expo';
    expect(getNotificationRuntimeMode().isExpoGo).toBe(true);
    await ensureAndroidNotificationChannels();
    expect(mockSetNotificationChannelAsync).not.toHaveBeenCalled();

    (Constants as { appOwnership: string | null }).appOwnership = null;
    expect(getNotificationRuntimeMode().isExpoGo).toBe(false);
    await ensureAndroidNotificationChannels();
    expect(mockSetNotificationChannelAsync).toHaveBeenCalledWith(
      LOUD_ALARM_CHANNEL_ID,
      expect.objectContaining({
        importance: 5,
        sound: 'default',
        bypassDnd: true,
      }),
    );

    const db = await initializeDatabase('daypilot-loud-channel.db');
    const task = await createTask({ title: 'Revision', estimatedMinutes: 60 }, db);
    const futureStart = new Date(Date.now() + 60 * 60_000).toISOString();
    const futureEnd = new Date(Date.now() + 120 * 60_000).toISOString();
    await createScheduleBlock(
      { taskId: task.id, title: 'Revision', startAt: futureStart, endAt: futureEnd },
      db,
    );

    const summary = await reconcileNotifications({
      db,
      notificationsEnabled: true,
      timezone: 'UTC',
    });
    expect(summary.scheduledCount).toBe(1);
    expect(mockScheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          priority: 'max',
          sound: 'default',
        }),
        trigger: expect.objectContaining({
          channelId: LOUD_ALARM_CHANNEL_ID,
        }),
      }),
    );
  });
});

import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import React from 'react';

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

jest.mock('react-native/Libraries/Modal/Modal', () => {
  const ReactLib = require('react');
  const MockModal = ({
    visible,
    children,
  }: {
    visible?: boolean;
    children?: React.ReactNode;
  }) => (visible ? ReactLib.createElement(ReactLib.Fragment, null, children) : null);
  return { __esModule: true, default: MockModal };
});

import * as Speech from 'expo-speech';
import { Vibration } from 'react-native';

import { closeDatabase, getUserPreferences, initializeDatabase } from '@/data/db';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { IntroSplash } from '@/features/auth/IntroSplash';
import { parseQuickCaptureLine } from '@/features/shared/quickCaptureParser';
import {
  amPmTo24Hour,
  computeDurationMinutes,
  formatIsoToLocalAmPm,
  hour24ToAmPm,
  localAmPmToHhMm24,
} from '@/features/shared/timeFormat';
import { TaskFormModal } from '@/features/tasks/TaskFormModal';
import { NowNextCard } from '@/features/timeline/NowNextCard';
import {
  findDueLoudReminderBlock,
  stopLoudAlertEffects,
  triggerLoudAlertEffects,
} from '@/platform/notifications';
import { useRoutineStore } from '@/state/routineStore';

describe('Phase 11 UX, AM/PM clock, auth, and loud reminder flows', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRoutineStore.setState({
      authMode: 'pending',
      authEmail: null,
      activeReminderBlock: null,
      dismissedReminderIds: [],
      blocks: [],
    });
  });

  it('converts AM/PM times accurately without UTC confusion', () => {
    expect(amPmTo24Hour({ hour12: 12, minute: 0, meridiem: 'AM' })).toEqual({
      hour24: 0,
      minute: 0,
    });
    expect(amPmTo24Hour({ hour12: 12, minute: 0, meridiem: 'PM' })).toEqual({
      hour24: 12,
      minute: 0,
    });
    expect(localAmPmToHhMm24({ hour12: 9, minute: 0, meridiem: 'AM' })).toBe('09:00');
    expect(localAmPmToHhMm24({ hour12: 11, minute: 8, meridiem: 'AM' })).toBe('11:08');
    expect(localAmPmToHhMm24({ hour12: 5, minute: 30, meridiem: 'PM' })).toBe('17:30');
    expect(hour24ToAmPm(17, 30)).toEqual({ hour12: 5, minute: 30, meridiem: 'PM' });

    expect(
      computeDurationMinutes(
        { hour12: 9, minute: 0, meridiem: 'AM' },
        { hour12: 10, minute: 30, meridiem: 'AM' },
      ),
    ).toBe(90);

    const localNineAm = new Date(2026, 11, 5, 9, 0, 0, 0).toISOString();
    expect(formatIsoToLocalAmPm(localNineAm)).toBe('9:00 AM');
  });

  it('supports IntroSplash completion and Continue Offline / Local auth flow', async () => {
    const onFinish = jest.fn();
    await render(React.createElement(IntroSplash, { durationMs: 20, onFinish }));
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));

    const { getByTestId } = await render(
      React.createElement(AuthScreen, {
        onSignIn: async () => {},
        onSignUp: async () => {},
        onContinueOffline: () => useRoutineStore.getState().continueOffline(),
      }),
    );

    await fireEvent.press(getByTestId('btn-continue-offline'));
    expect(useRoutineStore.getState().authMode).toBe('offline');
  });

  it('creates a task with simple AM/PM clock entry and Loud Reminder toggle', async () => {
    const onSave = jest.fn(async () => {});
    const onClose = jest.fn();

    const { getByTestId } = await render(
      React.createElement(TaskFormModal, {
        visible: true,
        onClose,
        onSave,
      }),
    );

    await fireEvent.changeText(getByTestId('task-input-title'), 'Study');
    await fireEvent.changeText(getByTestId('start-hour'), '9');
    await fireEvent.changeText(getByTestId('start-minute'), '00');
    await fireEvent.press(getByTestId('start-am'));
    await fireEvent.changeText(getByTestId('end-hour'), '10');
    await fireEvent.changeText(getByTestId('end-minute'), '00');
    await fireEvent.press(getByTestId('end-am'));

    await fireEvent.press(getByTestId('btn-save-task'));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Study',
        estimatedMinutes: 60,
        fixedStartTime: '09:00',
        loudReminder: true,
      }),
    );
  });

  it('triggers loud reminder modal, vibration, and speech at scheduled time and on demand', () => {
    const vibrateSpy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    const cancelSpy = jest.spyOn(Vibration, 'cancel').mockImplementation(() => {});

    const start = new Date('2026-12-05T11:08:00.000Z');
    const end = new Date('2026-12-05T12:08:00.000Z');
    const blocks = [
      {
        id: 'b-study',
        taskId: 't-study',
        title: 'Study',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        status: 'planned' as const,
        isLocked: true,
        version: 1,
        createdAt: start.toISOString(),
        updatedAt: start.toISOString(),
        deletedAt: null,
      },
    ];

    const due = findDueLoudReminderBlock(blocks, new Set(), start.getTime() + 60_000);
    expect(due?.id).toBe('b-study');

    useRoutineStore.setState({ blocks });
    useRoutineStore.getState().checkDueReminders(start.getTime() + 60_000);

    expect(useRoutineStore.getState().activeReminderBlock?.title).toBe('Study');
    expect(vibrateSpy).toHaveBeenCalled();
    expect(Speech.speak).toHaveBeenCalledWith(
      'Study time. Study time.',
      expect.objectContaining({ rate: 0.95 }),
    );

    useRoutineStore.getState().dismissActiveReminder();
    expect(useRoutineStore.getState().activeReminderBlock).toBeNull();
    expect(cancelSpy).toHaveBeenCalled();

    // Does not re-fire once dismissed
    useRoutineStore.getState().checkDueReminders(start.getTime() + 120_000);
    expect(useRoutineStore.getState().activeReminderBlock).toBeNull();

    // On-demand Test Loud Reminder works anytime
    useRoutineStore.getState().triggerTestLoudReminder();
    expect(useRoutineStore.getState().activeReminderBlock?.id).toBe('test-loud-reminder');
    stopLoudAlertEffects();
  });

  it('repeats loud reminder on interval and stops cleanly on dismiss/snooze', () => {
    jest.useFakeTimers();
    jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    jest.spyOn(Vibration, 'cancel').mockImplementation(() => {});

    triggerLoudAlertEffects('Study', {
      alarmStyle: 'loud_voice',
      repeatIntervalMs: 6000,
      maxRepeats: 3,
    });
    expect(Speech.speak).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(6000);
    expect(Speech.speak).toHaveBeenCalledTimes(2);

    stopLoudAlertEffects();
    jest.advanceTimersByTime(18000);
    expect(Speech.speak).toHaveBeenCalledTimes(2);
    expect(Speech.stop).toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('persists alarm_style in SQLite user_preferences', async () => {
    await closeDatabase();
    const db = await initializeDatabase('daypilot-alarm-style.db');
    await useRoutineStore.getState().setAlarmStyle('voice_only');
    expect(useRoutineStore.getState().alarmStyle).toBe('voice_only');

    const persisted = await getUserPreferences('default', db);
    expect(persisted?.alarmStyle).toBe('voice_only');
    await closeDatabase();
  });

  it('parses offline natural quick-capture lines and renders Now / Next Up card', async () => {
    expect(parseQuickCaptureLine('Study 9 to 10 am')).toEqual({
      title: 'Study',
      estimatedMinutes: 60,
      priorityLevel: 2,
      isFixed: true,
      fixedStartTime: '09:00',
      loudReminder: true,
    });

    expect(parseQuickCaptureLine('Gym at 6:30 pm')).toEqual({
      title: 'Gym',
      estimatedMinutes: 60,
      priorityLevel: 2,
      isFixed: true,
      fixedStartTime: '18:30',
      loudReminder: true,
    });

    expect(parseQuickCaptureLine('Read chapter 3')).toEqual({
      title: 'Read chapter 3',
      estimatedMinutes: 30,
      priorityLevel: 2,
      isFixed: false,
      loudReminder: true,
    });

    const nowMs = Date.parse('2026-12-05T10:00:00.000Z');
    const upcomingBlock = {
      id: 'b-next',
      taskId: 't-next',
      title: 'Algorithm Review',
      startAt: new Date(nowMs + 12 * 60_000).toISOString(),
      endAt: new Date(nowMs + 72 * 60_000).toISOString(),
      status: 'planned' as const,
      isLocked: true,
      version: 1,
      createdAt: new Date(nowMs).toISOString(),
      updatedAt: new Date(nowMs).toISOString(),
      deletedAt: null,
    };

    const { getByTestId, getByText } = await render(
      React.createElement(NowNextCard, {
        blocks: [upcomingBlock],
        nowMs,
        onComplete: jest.fn(),
      }),
    );
    expect(getByText('NEXT UP')).toBeTruthy();
    expect(getByTestId('now-next-countdown').props.children).toBe('Starts in 12 min');
  });
});

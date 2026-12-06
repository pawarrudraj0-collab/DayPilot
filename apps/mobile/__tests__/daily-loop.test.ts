import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import React from 'react';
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

import * as Speech from 'expo-speech';
import { closeDatabase, initializeDatabase, listScheduleBlocks } from '@/data/db';
import {
  BedtimeCheckInModal,
  getTomorrowDateIso,
  isWithinBedtimeWindow,
  toLocalDateString,
} from '@/features/timeline/BedtimeCheckInModal';
import { stopLoudAlertEffects, triggerLoudAlertEffects } from '@/platform/notifications';
import { useRoutineStore } from '@/state/routineStore';

describe('End-to-end daily loop', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRoutineStore.setState({
      bedtimeCheckInVisible: false,
      bedtimePromptedDateIso: null,
      speakTomorrowVisible: false,
      speakTomorrowContext: '',
    });
  });

  afterEach(async () => {
    stopLoudAlertEffects();
    jest.useRealTimers();
    await closeDatabase();
  });

  it('loops loud alarm continuously past 5 cycles until explicit stop', () => {
    jest.useFakeTimers();
    jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    jest.spyOn(Vibration, 'cancel').mockImplementation(() => {});

    triggerLoudAlertEffects('Revision', {
      alarmStyle: 'loud_voice',
      repeatIntervalMs: 5_000,
    });

    expect(Speech.speak).toHaveBeenCalledTimes(1);

    // Advance 7 intervals (8 total cycles, well past the old 5-cycle cutoff)
    jest.advanceTimersByTime(35_000);
    expect(Speech.speak).toHaveBeenCalledTimes(8);

    stopLoudAlertEffects();
    jest.advanceTimersByTime(20_000);
    expect(Speech.speak).toHaveBeenCalledTimes(8);
    expect(Speech.stop).toHaveBeenCalled();
  });

  it('clones today routine to tomorrow cleanly without duplicates', async () => {
    const db = await initializeDatabase('daypilot-clone-tomorrow.db');
    await useRoutineStore.getState().loadRoutine();

    const todayKey = toLocalDateString(new Date());
    const tomorrowKey = getTomorrowDateIso(todayKey);

    await useRoutineStore.getState().saveTask({
      title: 'College',
      estimatedMinutes: 120,
      priorityLevel: 1,
      isFixed: true,
      fixedStartTime: '09:00',
      targetDateIso: todayKey,
    });

    const firstCloneCount = await useRoutineStore.getState().cloneRoutineToTomorrow(todayKey);
    expect(firstCloneCount).toBe(1);

    // Running again should not duplicate already-cloned blocks
    const secondCloneCount = await useRoutineStore.getState().cloneRoutineToTomorrow(todayKey);
    expect(secondCloneCount).toBe(0);

    const allBlocks = await listScheduleBlocks(db);
    const tomorrowBlocks = allBlocks.filter(
      (b) => toLocalDateString(new Date(b.startAt)) === tomorrowKey,
    );
    expect(tomorrowBlocks).toHaveLength(1);
    expect(tomorrowBlocks[0]?.title).toBe('College');
    expect(tomorrowBlocks[0]?.status).toBe('planned');
  });

  it('detects sleep_time window once per day and branches BedtimeCheckInModal', async () => {
    const sleepMinute = 22 * 60 + 30;
    const atBedtime = new Date(2026, 11, 6, 22, 35, 0);
    const tooEarly = new Date(2026, 11, 6, 20, 0, 0);

    expect(isWithinBedtimeWindow(tooEarly, sleepMinute)).toBe(false);
    expect(isWithinBedtimeWindow(atBedtime, sleepMinute)).toBe(true);

    useRoutineStore.setState({
      preferences: {
        id: 'default',
        workStartMinute: 360,
        workEndMinute: sleepMinute,
        defaultBufferMinutes: 10,
        timezone: 'UTC',
        notificationsEnabled: true,
        themeMode: 'light',
        alarmStyle: 'loud_voice',
        reminderMode: 'loud_voice',
        vibrationIntensity: 'medium',
        preReminder5m: true,
        version: 1,
        createdAt: atBedtime.toISOString(),
        updatedAt: atBedtime.toISOString(),
      },
    });

    useRoutineStore.getState().checkBedtimePrompt(atBedtime.getTime());
    expect(useRoutineStore.getState().bedtimeCheckInVisible).toBe(true);
    expect(useRoutineStore.getState().bedtimePromptedDateIso).toBe('2026-12-06');

    const onSameRoutineTomorrow = jest.fn(async () => {});
    const onSomeChangesVoice = jest.fn();
    const onDismiss = jest.fn();

    const { getByTestId } = await render(
      React.createElement(BedtimeCheckInModal, {
        visible: true,
        todayIso: '2026-12-06',
        tomorrowIso: '2026-12-07',
        todayBlockCount: 4,
        onSameRoutineTomorrow,
        onSomeChangesVoice,
        onDismiss,
      }),
    );

    fireEvent.press(getByTestId('btn-same-routine-tomorrow'));
    await waitFor(() => {
      expect(onSameRoutineTomorrow).toHaveBeenCalledTimes(1);
    });

    fireEvent.press(getByTestId('btn-some-changes-tomorrow'));
    expect(onSomeChangesVoice).toHaveBeenCalledTimes(1);
  });

  it('handles midnight bedtime wrap-around and invalid date fallback safely', () => {
    // Sleep time 23:30 with 90m grace -> 00:15 next day is still within bedtime window
    const lateSleepMin = 23 * 60 + 30;
    const afterMidnight = new Date(2026, 11, 7, 0, 15, 0);
    expect(isWithinBedtimeWindow(afterMidnight, lateSleepMin, 90)).toBe(true);

    // Invalid date input falls back to valid YYYY-MM-DD instead of NaN-NaN-NaN
    const fallbackTomorrow = getTomorrowDateIso('invalid-date');
    expect(fallbackTomorrow).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

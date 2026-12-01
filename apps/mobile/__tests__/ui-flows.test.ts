import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import React from 'react';

import { closeDatabase, initializeDatabase, listScheduleBlocks } from '@/data/db';
import { OnboardingWizard } from '@/features/onboarding/OnboardingWizard';
import { ReschedulePreviewModal } from '@/features/timeline/ReschedulePreviewModal';
import { TodayTimeline } from '@/features/timeline/TodayTimeline';
import { useRoutineStore } from '@/state/routineStore';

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

describe('Phase 4 UI flows', () => {
  beforeEach(async () => {
    await closeDatabase();
    await initializeDatabase('daypilot-ui-test.db');
    useRoutineStore.setState({
      isLoading: false,
      error: null,
      hasCompletedOnboarding: false,
      targetDateIso: '2026-12-01',
      preferences: null,
      quietStart: '22:00',
      quietEnd: '07:00',
      tasks: [],
      recurrenceRules: [],
      blocks: [],
      conflicts: [],
      pendingProposal: null,
    });
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('saves onboarding preferences and builds initial schedule', async () => {
    const { getByTestId } = await render(
      React.createElement(OnboardingWizard, {
        onSubmitOnboarding: (input) => useRoutineStore.getState().saveOnboarding(input),
      }),
    );

    await fireEvent.changeText(getByTestId('input-wakeTime'), '08:00');
    await fireEvent.changeText(getByTestId('input-sleepTime'), '18:00');
    await fireEvent.changeText(getByTestId('input-buffer'), '10');
    await fireEvent.changeText(getByTestId('input-timezone'), 'UTC');
    await fireEvent.changeText(getByTestId('input-initialTaskTitle'), 'Morning Review');

    await fireEvent.press(getByTestId('btn-save-onboarding'));

    await waitFor(() => {
      const state = useRoutineStore.getState();
      expect(state.hasCompletedOnboarding).toBe(true);
      expect(state.preferences?.workStartMinute).toBe(480);
      expect(state.blocks).toHaveLength(1);
      expect(state.blocks[0].title).toBe('Morning Review');
    });
  });

  it('creates a task and displays it on TodayTimeline', async () => {
    await useRoutineStore.getState().saveOnboarding({
      wakeTime: '09:00',
      sleepTime: '17:00',
      quietStart: '22:00',
      quietEnd: '07:00',
      defaultBufferMinutes: 10,
      timezone: 'UTC',
    });
    await useRoutineStore.getState().saveTask({
      title: 'Design API',
      estimatedMinutes: 60,
      priorityLevel: 1,
      isFixed: false,
    });

    const state = useRoutineStore.getState();
    const { getByText } = await render(
      React.createElement(TodayTimeline, {
        blocks: state.blocks,
        conflicts: state.conflicts,
        onComplete: jest.fn(),
        onSlip15m: jest.fn(),
        onEdit: jest.fn(),
        onDelete: jest.fn(),
      }),
    );

    expect(getByText('Design API')).toBeTruthy();
    expect(getByText('FLEXIBLE')).toBeTruthy();
  });

  it('enforces preview-first rescheduling: cancelling leaves blocks unchanged, confirming updates them', async () => {
    await useRoutineStore.getState().saveOnboarding({
      wakeTime: '09:00',
      sleepTime: '17:00',
      quietStart: '22:00',
      quietEnd: '07:00',
      defaultBufferMinutes: 10,
      timezone: 'UTC',
    });
    await useRoutineStore.getState().saveTask({
      title: 'Task Alpha',
      estimatedMinutes: 60,
      priorityLevel: 1,
      isFixed: false,
    });
    await useRoutineStore.getState().saveTask({
      title: 'Task Beta',
      estimatedMinutes: 60,
      priorityLevel: 2,
      isFixed: false,
    });
    // Confirm initial proposal if saveTask raised one when adding Task Beta
    if (useRoutineStore.getState().pendingProposal) {
      await useRoutineStore.getState().confirmPendingProposal();
    }

    const initialBlocks = useRoutineStore
      .getState()
      .blocks.slice()
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
    expect(initialBlocks).toHaveLength(2);
    const alphaBlock = initialBlocks[0];
    const betaOriginalStart = initialBlocks[1].startAt;

    // Trigger +15m Late on Task Alpha
    useRoutineStore.getState().requestSlipBlock(alphaBlock.id, 15);

    const proposal = useRoutineStore.getState().pendingProposal;
    expect(proposal).not.toBeNull();
    expect(proposal?.movedDiffs.length).toBeGreaterThan(0);

    // Render modal and Cancel
    const { getByTestId, rerender } = await render(
      React.createElement(ReschedulePreviewModal, {
        proposal: useRoutineStore.getState().pendingProposal,
        onConfirm: () => {
          void useRoutineStore.getState().confirmPendingProposal();
        },
        onCancel: () => useRoutineStore.getState().cancelPendingProposal(),
      }),
    );

    await fireEvent.press(getByTestId('btn-cancel-reschedule'));
    expect(useRoutineStore.getState().pendingProposal).toBeNull();

    const blocksAfterCancel = await listScheduleBlocks();
    const betaAfterCancel = blocksAfterCancel.find((b) => b.title === 'Task Beta');
    expect(betaAfterCancel?.startAt).toBe(betaOriginalStart);

    // Trigger +15m Late again and Confirm
    useRoutineStore.getState().requestSlipBlock(alphaBlock.id, 15);

    await rerender(
      React.createElement(ReschedulePreviewModal, {
        proposal: useRoutineStore.getState().pendingProposal,
        onConfirm: () => {
          void useRoutineStore.getState().confirmPendingProposal();
        },
        onCancel: () => useRoutineStore.getState().cancelPendingProposal(),
      }),
    );

    await fireEvent.press(getByTestId('btn-confirm-reschedule'));

    await waitFor(async () => {
      expect(useRoutineStore.getState().pendingProposal).toBeNull();
      const blocksAfterConfirm = await listScheduleBlocks();
      const betaAfterConfirm = blocksAfterConfirm.find((b) => b.title === 'Task Beta');
      expect(betaAfterConfirm?.startAt).not.toBe(betaOriginalStart);
    });
  });
});

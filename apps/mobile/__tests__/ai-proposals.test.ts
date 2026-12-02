import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import React from 'react';

import { closeDatabase, initializeDatabase, listTasks } from '@/data/db';
import type { SyncApiClient } from '@/data/sync';
import { validateAiParseTaskResponse } from '@/features/assistant/nlTaskParser';
import { QuickCaptureSheet } from '@/features/assistant/QuickCaptureSheet';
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

describe('Phase 8 AI structured proposals & deterministic gate', () => {
  beforeEach(async () => {
    await closeDatabase();
    await initializeDatabase('daypilot-ai-test.db');
    await useRoutineStore.getState().saveOnboarding({
      wakeTime: '09:00',
      sleepTime: '17:00',
      quietStart: '22:00',
      quietEnd: '07:00',
      defaultBufferMinutes: 10,
      timezone: 'UTC',
    });
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('validates AI proposal responses with Zod and rejects malformed payloads', () => {
    const valid = validateAiParseTaskResponse({
      status: 'ok',
      proposal: {
        title: 'Review Algorithms',
        estimated_minutes: 45,
        priority_level: 1,
        is_fixed: false,
        category: 'Study',
      },
    });
    expect(valid.ok).toBe(true);
    expect(valid.proposalInput?.title).toBe('Review Algorithms');
    expect(valid.proposalInput?.estimatedMinutes).toBe(45);

    const invalidSchema = validateAiParseTaskResponse({
      status: 'ok',
      proposal: { title: '', estimated_minutes: 2 },
    });
    expect(invalidSchema.ok).toBe(false);
    expect(invalidSchema.proposalInput).toBeNull();
  });

  it('requires preview confirmation before saving AI proposals to SQLite', async () => {
    const apiClient: SyncApiClient = {
      pushSyncOperations: jest.fn(),
      pullSyncChanges: jest.fn(),
      parseTaskWithAi: jest.fn(async () => ({
        status: 'ok',
        proposal: {
          title: 'Study Calculus',
          estimated_minutes: 60,
          priority_level: 1,
          is_fixed: false,
        },
      })),
    };

    const state = useRoutineStore.getState();
    const { getByTestId } = await render(
      React.createElement(QuickCaptureSheet, {
        visible: true,
        targetDateIso: '2026-12-01',
        preferences: state.preferences,
        quietStart: state.quietStart,
        quietEnd: state.quietEnd,
        existingTasks: state.tasks,
        existingBlocks: state.blocks,
        token: 'valid-token',
        apiClient,
        onClose: jest.fn(),
        onFallbackManual: jest.fn(),
        onConfirmProposal: (input) => useRoutineStore.getState().saveTask(input),
      }),
    );

    await fireEvent.changeText(getByTestId('ai-input-text'), 'Study Calculus 1h high priority');
    await fireEvent.press(getByTestId('btn-ai-parse'));

    await waitFor(() => {
      expect(getByTestId('ai-proposal-preview')).toBeTruthy();
    });

    // Must NOT write to SQLite before user confirms
    expect(await listTasks()).toHaveLength(0);

    await fireEvent.press(getByTestId('btn-ai-confirm'));

    await waitFor(async () => {
      const savedTasks = await listTasks();
      expect(savedTasks).toHaveLength(1);
      expect(savedTasks[0].title).toBe('Study Calculus');
    });
  });

  it('shows fallback and manual form option when offline or AI endpoint errors', async () => {
    const onFallbackManual = jest.fn();
    const failingClient: SyncApiClient = {
      pushSyncOperations: jest.fn(),
      pullSyncChanges: jest.fn(),
      parseTaskWithAi: jest.fn(async () => {
        throw new Error('503 Service Unavailable');
      }),
    };

    const state = useRoutineStore.getState();
    const { getByTestId } = await render(
      React.createElement(QuickCaptureSheet, {
        visible: true,
        targetDateIso: '2026-12-01',
        preferences: state.preferences,
        quietStart: state.quietStart,
        quietEnd: state.quietEnd,
        existingTasks: state.tasks,
        existingBlocks: state.blocks,
        token: 'valid-token',
        apiClient: failingClient,
        onClose: jest.fn(),
        onFallbackManual,
        onConfirmProposal: jest.fn(),
      }),
    );

    await fireEvent.changeText(getByTestId('ai-input-text'), 'Gym workout 45m');
    await fireEvent.press(getByTestId('btn-ai-parse'));

    await waitFor(() => {
      expect(getByTestId('ai-fallback-box')).toBeTruthy();
    });

    await fireEvent.press(getByTestId('btn-ai-fallback-manual'));
    expect(onFallbackManual).toHaveBeenCalledTimes(1);
  });
});

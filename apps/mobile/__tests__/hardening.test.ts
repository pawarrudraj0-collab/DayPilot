import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn(async () => ({ isConnected: true })),
  },
}));

import {
  planDaySchedule,
  resolveLocalDateTimeToUtcMs,
  type SchedulerPreferences,
} from '@/domain/scheduler';
import { checkApiHealth, resolveApiBaseUrl } from '@/data/sync';
import { PreferencesForm } from '@/features/settings/PreferencesForm';
import { getThemePalette } from '@/features/shared/theme';
import {
  captureError,
  configureErrorReporter,
  isErrorReportingEnabled,
} from '@/platform/observability/errorReporter';
import { useRoutineStore } from '@/state/routineStore';

describe('Phase 7 hardening tests', () => {
  it('resolves DST spring-forward and fall-back boundaries accurately in America/New_York', () => {
    // 2026-03-07 is EST (UTC-5); 2026-03-08 is DST spring-forward to EDT (UTC-4)
    const beforeDst = new Date(
      resolveLocalDateTimeToUtcMs('2026-03-07', '09:00', 'America/New_York'),
    ).toISOString();
    const afterSpringForward = new Date(
      resolveLocalDateTimeToUtcMs('2026-03-08', '09:00', 'America/New_York'),
    ).toISOString();

    expect(beforeDst).toBe('2026-03-07T14:00:00.000Z');
    expect(afterSpringForward).toBe('2026-03-08T13:00:00.000Z');

    // 2026-11-01 is DST fall-back to EST (UTC-5) at 02:00 local, so 09:00 is UTC-5
    const afterFallBack = new Date(
      resolveLocalDateTimeToUtcMs('2026-11-01', '09:00', 'America/New_York'),
    ).toISOString();
    expect(afterFallBack).toBe('2026-11-01T14:00:00.000Z');
  });

  it('reports unscheduled conflicts deterministically under tight windows', () => {
    const prefs: SchedulerPreferences = {
      timezone: 'UTC',
      workStartTime: '09:00',
      workEndTime: '11:00',
      defaultBufferMinutes: 10,
    };

    const result = planDaySchedule({
      targetDateIso: '2026-12-01',
      preferences: prefs,
      existingBlocks: [
        {
          id: 'fixed-1',
          taskId: null,
          title: 'Fixed Class',
          startAt: '2026-12-01T09:00:00.000Z',
          endAt: '2026-12-01T09:45:00.000Z',
          status: 'planned',
          isLocked: true,
          source: 'fixed',
        },
      ],
      tasks: [
        {
          id: 't-2',
          title: 'Impossible Before Deadline',
          estimatedMinutes: 30,
          priority: 'medium',
          deadlineAt: '2026-12-01T09:30:00.000Z',
          createdAt: '2026-12-01T08:01:00.000Z',
        },
      ],
    });

    expect(result.proposedBlocks).toHaveLength(1);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].reason).toBe('NO_FIT_BEFORE_DEADLINE');
  });

  it('allows inspecting and acknowledging sync conflicts in store and PreferencesForm', async () => {
    useRoutineStore.setState({
      syncConflicts: [
        {
          opId: 'op-1',
          entityType: 'task',
          entityId: 'task-conflict-1',
          reason: 'version_conflict',
          serverVersion: 4,
          serverUpdatedAt: '2026-12-01T12:00:00.000Z',
          serverRecord: { id: 'task-conflict-1' },
          detectedAt: '2026-12-01T12:01:00.000Z',
        },
      ],
    });

    const { getByTestId, rerender } = await render(
      React.createElement(PreferencesForm, {
        initialValues: {
          wakeTime: '08:00',
          sleepTime: '22:00',
          quietStart: '22:00',
          quietEnd: '07:00',
          defaultBufferMinutes: 10,
          timezone: 'UTC',
        },
        syncConflicts: useRoutineStore.getState().syncConflicts,
        onAcknowledgeConflict: (entityType, entityId) =>
          useRoutineStore.getState().acknowledgeSyncConflict(entityType, entityId),
        onClearConflicts: () => useRoutineStore.getState().clearSyncConflicts(),
        onSave: async () => {},
      }),
    );

    expect(getByTestId('sync-conflict-count').props.children).toEqual(['Conflicts: ', 1]);

    await fireEvent.press(getByTestId('btn-ack-conflict-task-conflict-1'));
    expect(useRoutineStore.getState().syncConflicts).toHaveLength(0);

    await rerender(
      React.createElement(PreferencesForm, {
        initialValues: {
          wakeTime: '08:00',
          sleepTime: '22:00',
          quietStart: '22:00',
          quietEnd: '07:00',
          defaultBufferMinutes: 10,
          timezone: 'UTC',
        },
        syncConflicts: useRoutineStore.getState().syncConflicts,
        onAcknowledgeConflict: (entityType, entityId) =>
          useRoutineStore.getState().acknowledgeSyncConflict(entityType, entityId),
        onClearConflicts: () => useRoutineStore.getState().clearSyncConflicts(),
        onSave: async () => {},
      }),
    );

    expect(getByTestId('sync-conflict-count').props.children).toEqual(['Conflicts: ', 0]);
  });

  it('handles errorReporter safely when DSN is unconfigured', () => {
    configureErrorReporter({ dsn: null, environment: 'test' });
    expect(isErrorReportingEnabled()).toBe(false);
    expect(() => captureError(new Error('Non-fatal test error'), { screen: 'today' })).not.toThrow();
  });

  it('sets offline status when syncNow is called without an auth session and supports clearError', async () => {
    await useRoutineStore.getState().syncNow();
    expect(useRoutineStore.getState().syncStatus).toBe('offline');
    expect(useRoutineStore.getState().error).not.toBeNull();

    useRoutineStore.getState().clearError();
    expect(useRoutineStore.getState().error).toBeNull();
  });

  it('normalizes API base URLs and handles health check errors gracefully', async () => {
    expect(resolveApiBaseUrl(' http://192.168.1.42:8000/// ')).toBe('http://192.168.1.42:8000');
    expect(() => resolveApiBaseUrl('ftp://invalid-host')).toThrow('Invalid API URL');

    const originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, status: 200 }) as Response);
    const okRes = await checkApiHealth('http://localhost:8000');
    expect(okRes).toEqual({ ok: true, statusText: 'Connected' });

    global.fetch = jest.fn(async () => {
      throw new Error('Network request failed');
    });
    const errRes = await checkApiHealth('http://localhost:8000');
    expect(errRes.ok).toBe(false);
    expect(errRes.statusText).toContain('Network request failed');
    global.fetch = originalFetch;
  });

  it('toggles between White (light) and Black (dark) themes cleanly', async () => {
    expect(getThemePalette('light').bg).toBe('#ffffff');
    expect(getThemePalette('dark').bg).toBe('#000000');

    useRoutineStore.setState({ themeMode: 'light' });
    await useRoutineStore.getState().toggleThemeMode();
    expect(useRoutineStore.getState().themeMode).toBe('dark');

    await useRoutineStore.getState().toggleThemeMode();
    expect(useRoutineStore.getState().themeMode).toBe('light');
  });
});

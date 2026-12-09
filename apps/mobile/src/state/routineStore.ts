import NetInfo from '@react-native-community/netinfo';
import { Platform } from 'react-native';
import { create } from 'zustand';

import {
  completeTask,
  createRecurrenceRule,
  createScheduleBlock,
  createTask,
  getUserPreferences,
  initializeDatabase,
  isTransientWebDbError,
  listRecurrenceRules,
  listScheduleBlocks,
  listTasks,
  softDeleteScheduleBlock,
  softDeleteTask,
  updateScheduleBlock,
  updateTask,
  upsertUserPreferences,
  type RecurrenceRuleRecord,
  type ScheduleBlockRecord,
  type TaskPriority,
  type TaskRecord,
  type AlarmStyle,
  type ReminderMode,
  type UserPreferences,
  type VibrationIntensity,
} from '@/data/db';
import {
  buildRescheduleProposal,
  getLocalDateIso,
  planDaySchedule,
  resolveLocalDateTimeToUtcMs,
  type ConflictItem,
  type RecurrenceFrequency,
  type RecurrenceRuleInput,
  type RescheduleProposal,
  type RescheduleTrigger,
  type ScheduleBlockInput,
  type SchedulerPreferences,
  type TaskInput,
} from '@/domain/scheduler';
import {
  findDueLoudReminderBlock,
  findDuePreReminderBlock,
  reconcileNotifications,
  stopLoudAlertEffects,
  triggerLoudAlertEffects,
} from '@/platform/notifications';
import { captureError } from '@/platform/observability/errorReporter';
import type { ThemeMode } from '@/features/shared/theme';
import {
  buildTodayBaselineSummary,
  getTomorrowDateIso,
  isWithinBedtimeWindow,
  toLocalDateString,
} from '@/features/timeline/BedtimeCheckInModal';
import {
  getAccessToken,
  runSyncCycle,
  signInWithEmailPassword,
  signOutSupabase,
  signUpWithEmailPassword,
  type SyncConflictRecord,
  type SyncStatus,
} from '@/data/sync';

export interface SaveOnboardingInput {
  wakeTime: string;
  sleepTime: string;
  quietStart?: string;
  quietEnd?: string;
  defaultBufferMinutes: number;
  timezone: string;
  initialTasks?: {
    title: string;
    estimatedMinutes: number;
    isFixed?: boolean;
    fixedStartTime?: string;
    priority?: 1 | 2 | 3 | 4;
  }[];
}

export interface SaveTaskInput {
  id?: string;
  title: string;
  notes?: string;
  estimatedMinutes: number;
  priorityLevel: 1 | 2 | 3 | 4;
  category?: string;
  deadlineAt?: string | null;
  isFixed?: boolean;
  fixedStartTime?: string;
  targetDateIso?: string;
  loudReminder?: boolean;
  recurrence?: {
    enabled: boolean;
    frequency: RecurrenceFrequency;
    daysOfWeek?: number[];
  };
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function priorityLevelToDomain(level: 1 | 2 | 3 | 4): TaskPriority {
  if (level <= 2) return 'high';
  if (level === 3) return 'medium';
  return 'low';
}

export function domainPriorityToLevel(priority: TaskPriority): 1 | 2 | 3 | 4 {
  if (priority === 'high') return 1;
  if (priority === 'medium') return 3;
  return 4;
}

function toSchedulerPreferences(
  prefs: UserPreferences | null,
  quietStart: string,
  quietEnd: string,
): SchedulerPreferences {
  return {
    timezone: prefs?.timezone ?? 'UTC',
    workStartTime: prefs ? minutesToHhmm(prefs.workStartMinute) : '09:00',
    workEndTime: prefs ? minutesToHhmm(prefs.workEndMinute) : '17:00',
    quietHoursStart: quietStart || null,
    quietHoursEnd: quietEnd || null,
    defaultBufferMinutes: prefs?.defaultBufferMinutes ?? 10,
  };
}

function toTaskInputs(tasks: TaskRecord[], blocks: ScheduleBlockRecord[]): TaskInput[] {
  const lockedByTaskId = new Map<string, ScheduleBlockRecord>();
  for (const b of blocks) {
    if (b.taskId && b.isLocked) {
      lockedByTaskId.set(b.taskId, b);
    }
  }

  return tasks
    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
    .map((t) => {
      const fixedBlock = lockedByTaskId.get(t.id);
      return {
        id: t.id,
        title: t.title,
        estimatedMinutes: t.estimatedMinutes,
        priority: t.priority,
        deadlineAt: t.dueAt,
        isFixed: Boolean(fixedBlock),
        fixedStartAt: fixedBlock?.startAt ?? null,
        fixedEndAt: fixedBlock?.endAt ?? null,
        createdAt: t.createdAt,
      };
    });
}

function toScheduleBlockInputs(blocks: ScheduleBlockRecord[]): ScheduleBlockInput[] {
  return blocks.map((b) => ({
    id: b.id,
    taskId: b.taskId,
    title: b.title,
    startAt: b.startAt,
    endAt: b.endAt,
    status: b.status,
    isLocked: b.isLocked,
    source: b.isLocked ? 'fixed' : 'flexible',
  }));
}

function toRecurrenceInputs(
  rules: RecurrenceRuleRecord[],
  tasks: TaskRecord[],
): RecurrenceRuleInput[] {
  const taskByRuleId = new Map<string, TaskRecord>();
  for (const t of tasks) {
    if (t.recurrenceRuleId) {
      taskByRuleId.set(t.recurrenceRuleId, t);
    }
  }

  return rules.map((r) => {
    const linkedTask = taskByRuleId.get(r.id);
    const freq: RecurrenceFrequency = r.rrule.includes('WEEKLY') ? 'weekly' : 'daily';
    return {
      id: r.id,
      taskId: linkedTask?.id ?? r.id,
      title: linkedTask?.title ?? 'Recurring Task',
      estimatedMinutes: linkedTask?.estimatedMinutes ?? 30,
      priority: linkedTask?.priority ?? 'medium',
      frequency: freq,
      validFrom: r.dtstart,
      validUntil: r.until,
      createdAt: r.createdAt,
    };
  });
}

export interface RoutineState {
  isLoading: boolean;
  error: string | null;
  hasCompletedOnboarding: boolean;
  targetDateIso: string;
  preferences: UserPreferences | null;
  quietStart: string;
  quietEnd: string;
  tasks: TaskRecord[];
  recurrenceRules: RecurrenceRuleRecord[];
  blocks: ScheduleBlockRecord[];
  conflicts: ConflictItem[];
  pendingProposal: RescheduleProposal | null;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncCursor: string | null;
  syncConflicts: SyncConflictRecord[];
  themeMode: ThemeMode;
  alarmStyle: AlarmStyle;
  reminderMode: ReminderMode;
  vibrationIntensity: VibrationIntensity;
  preReminder5m: boolean;
  authMode: 'pending' | 'authenticated' | 'offline';
  authEmail: string | null;
  authInfoMessage: string | null;
  activeReminderBlock: ScheduleBlockRecord | null;
  activeReminderIsPre5m: boolean;
  dismissedReminderIds: string[];
  dismissedPreReminderIds: string[];

  loadRoutine: (targetDateIso?: string) => Promise<void>;
  saveOnboarding: (input: SaveOnboardingInput) => Promise<void>;
  updatePreferences: (input: {
    wakeTime: string;
    sleepTime: string;
    quietStart: string;
    quietEnd: string;
    defaultBufferMinutes: number;
    timezone: string;
  }) => Promise<void>;
  saveTask: (input: SaveTaskInput) => Promise<void>;
  completeTaskAndBlock: (taskId: string, blockId?: string) => Promise<void>;
  deleteTaskAndBlocks: (taskId: string) => Promise<void>;
  deleteBlock: (blockId: string) => Promise<void>;
  recomputeSchedule: () => Promise<void>;
  requestSlipBlock: (blockId: string, slipMinutes?: number) => void;
  requestReplan: (trigger?: RescheduleTrigger) => void;
  confirmPendingProposal: () => Promise<void>;
  cancelPendingProposal: () => void;
  reconcileAllNotifications: () => Promise<void>;
  syncNow: (overrideToken?: string) => Promise<void>;
  acknowledgeSyncConflict: (entityType: string, entityId: string) => void;
  clearSyncConflicts: () => void;
  toggleThemeMode: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setAlarmStyle: (style: AlarmStyle) => Promise<void>;
  setReminderMode: (mode: ReminderMode) => Promise<void>;
  setVibrationIntensity: (intensity: VibrationIntensity) => Promise<void>;
  setPreReminder5m: (enabled: boolean) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  continueOffline: () => void;
  signOut: () => Promise<void>;
  checkDueReminders: (nowMs?: number) => void;
  triggerTestLoudReminder: () => void;
  dismissActiveReminder: () => void;
  rolloverUnfinishedToTomorrow: (todayKey?: string) => Promise<number>;
  bedtimeCheckInVisible: boolean;
  bedtimePromptedDateIso: string | null;
  speakTomorrowVisible: boolean;
  speakTomorrowContext: string;
  checkBedtimePrompt: (nowMs?: number) => void;
  openBedtimeCheckIn: () => void;
  dismissBedtimeCheckIn: () => void;
  openSpeakTomorrowWithChanges: (todayKey?: string) => void;
  closeSpeakTomorrow: () => void;
  cloneRoutineToTomorrow: (todayKey?: string) => Promise<number>;
  clearError: () => void;
}

export const useRoutineStore = create<RoutineState>((set, get) => ({
  isLoading: false,
  error: null,
  hasCompletedOnboarding: false,
  targetDateIso: getLocalDateIso(Date.now(), 'UTC'),
  preferences: null,
  quietStart: '22:00',
  quietEnd: '07:00',
  tasks: [],
  recurrenceRules: [],
  blocks: [],
  conflicts: [],
  pendingProposal: null,
  syncStatus: 'idle',
  lastSyncedAt: null,
  syncCursor: null,
  syncConflicts: [],
  themeMode: 'light',
  alarmStyle: 'loud_voice',
  reminderMode: 'loud_voice',
  vibrationIntensity: 'medium',
  preReminder5m: true,
  authMode: 'pending',
  authEmail: null,
  authInfoMessage: null,
  activeReminderBlock: null,
  activeReminderIsPre5m: false,
  dismissedReminderIds: [],
  dismissedPreReminderIds: [],
  bedtimeCheckInVisible: false,
  bedtimePromptedDateIso: null,
  speakTomorrowVisible: false,
  speakTomorrowContext: '',

  clearError: () => set({ error: null }),

  loadRoutine: async (targetDateIso?: string) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const [preferences, tasks, recurrenceRules, blocks] = await Promise.all([
        getUserPreferences('default', db),
        listTasks(db),
        listRecurrenceRules(db),
        listScheduleBlocks(db),
      ]);

      const resolvedDate =
        targetDateIso ?? getLocalDateIso(Date.now(), preferences?.timezone ?? 'UTC');

      set({
        isLoading: false,
        hasCompletedOnboarding: preferences !== null,
        targetDateIso: resolvedDate,
        preferences,
        themeMode: preferences?.themeMode ?? get().themeMode,
        alarmStyle: preferences?.alarmStyle ?? get().alarmStyle,
        reminderMode: preferences?.reminderMode ?? get().reminderMode,
        vibrationIntensity: preferences?.vibrationIntensity ?? get().vibrationIntensity,
        preReminder5m: preferences?.preReminder5m ?? get().preReminder5m,
        tasks,
        recurrenceRules,
        blocks,
      });
    } catch (err) {
      if (Platform.OS === 'web' && isTransientWebDbError(err)) {
        try {
          const fallbackDb = await initializeDatabase(undefined, { forceMemoryFallback: true });
          const [preferences, tasks, recurrenceRules, blocks] = await Promise.all([
            getUserPreferences('default', fallbackDb),
            listTasks(fallbackDb),
            listRecurrenceRules(fallbackDb),
            listScheduleBlocks(fallbackDb),
          ]);
          const resolvedDate =
            targetDateIso ?? getLocalDateIso(Date.now(), preferences?.timezone ?? 'UTC');

          set({
            isLoading: false,
            error: null,
            hasCompletedOnboarding: preferences !== null,
            targetDateIso: resolvedDate,
            preferences,
            themeMode: preferences?.themeMode ?? get().themeMode,
            alarmStyle: preferences?.alarmStyle ?? get().alarmStyle,
            tasks,
            recurrenceRules,
            blocks,
          });
          return;
        } catch {
          // Fall through to standard error state if fallback also fails.
        }
      }
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to load routine data',
      });
    }
  },

  saveOnboarding: async (input: SaveOnboardingInput) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences(
        {
          workStartMinute: hhmmToMinutes(input.wakeTime),
          workEndMinute: hhmmToMinutes(input.sleepTime),
          defaultBufferMinutes: input.defaultBufferMinutes,
          timezone: input.timezone,
        },
        db,
      );

      const dateIso = getLocalDateIso(Date.now(), prefs.timezone);

      if (input.initialTasks && input.initialTasks.length > 0) {
        for (const item of input.initialTasks) {
          const task = await createTask(
            {
              title: item.title,
              estimatedMinutes: item.estimatedMinutes,
              priority: priorityLevelToDomain(item.priority ?? 2),
            },
            db,
          );

          if (item.isFixed && item.fixedStartTime) {
            const startMs = resolveLocalDateTimeToUtcMs(
              dateIso,
              item.fixedStartTime,
              prefs.timezone,
            );
            const endMs = startMs + item.estimatedMinutes * 60_000;
            await createScheduleBlock(
              {
                taskId: task.id,
                title: task.title,
                startAt: new Date(startMs).toISOString(),
                endAt: new Date(endMs).toISOString(),
                isLocked: true,
              },
              db,
            );
          }
        }
      }

      set({
        hasCompletedOnboarding: true,
        preferences: prefs,
        quietStart: input.quietStart ?? '22:00',
        quietEnd: input.quietEnd ?? '07:00',
        targetDateIso: dateIso,
      });

      await get().recomputeSchedule();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to save onboarding settings',
      });
    }
  },

  updatePreferences: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences(
        {
          workStartMinute: hhmmToMinutes(input.wakeTime),
          workEndMinute: hhmmToMinutes(input.sleepTime),
          defaultBufferMinutes: input.defaultBufferMinutes,
          timezone: input.timezone,
        },
        db,
      );

      set({
        preferences: prefs,
        quietStart: input.quietStart,
        quietEnd: input.quietEnd,
      });

      await get().recomputeSchedule();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to update preferences',
      });
    }
  },

  saveTask: async (input: SaveTaskInput) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const { preferences, targetDateIso } = get();
      const effectiveDateIso = input.targetDateIso ?? targetDateIso;
      const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const timezone = preferences?.timezone ?? deviceTz;

      let recurrenceRuleId: string | null = null;
      if (input.recurrence?.enabled) {
        const rrule =
          input.recurrence.frequency === 'weekly' ? 'FREQ=WEEKLY;INTERVAL=1' : 'FREQ=DAILY;INTERVAL=1';
        const rule = await createRecurrenceRule(
          {
            rrule,
            timezone,
            dtstart: effectiveDateIso,
          },
          db,
        );
        recurrenceRuleId = rule.id;
      }

      const priority = priorityLevelToDomain(input.priorityLevel);
      const noteParts = [
        input.category ? `category:${input.category}` : null,
        input.notes ? input.notes : null,
      ].filter(Boolean);
      const notes = noteParts.length > 0 ? noteParts.join(' | ') : null;

      let savedTask: TaskRecord;
      if (input.id) {
        savedTask = await updateTask(
          input.id,
          {
            title: input.title,
            estimatedMinutes: input.estimatedMinutes,
            priority,
            notes,
            dueAt: input.deadlineAt ?? null,
            recurrenceRuleId,
          },
          db,
        );
      } else {
        savedTask = await createTask(
          {
            title: input.title,
            estimatedMinutes: input.estimatedMinutes,
            priority,
            notes,
            dueAt: input.deadlineAt ?? null,
            recurrenceRuleId,
          },
          db,
        );
      }

      if (input.isFixed && input.fixedStartTime) {
        const startMs = resolveLocalDateTimeToUtcMs(
          effectiveDateIso,
          input.fixedStartTime,
          timezone,
        );
        const endMs = startMs + input.estimatedMinutes * 60_000;
        const existingBlocks = await listScheduleBlocks(db);
        const existingFixed = existingBlocks.find((b) => b.taskId === savedTask.id);
        if (existingFixed) {
          await updateScheduleBlock(
            existingFixed.id,
            {
              title: savedTask.title,
              startAt: new Date(startMs).toISOString(),
              endAt: new Date(endMs).toISOString(),
              isLocked: true,
            },
            db,
          );
        } else {
          await createScheduleBlock(
            {
              taskId: savedTask.id,
              title: savedTask.title,
              startAt: new Date(startMs).toISOString(),
              endAt: new Date(endMs).toISOString(),
              isLocked: true,
            },
            db,
          );
        }
      }

      const [tasks, blocks, recurrenceRules] = await Promise.all([
        listTasks(db),
        listScheduleBlocks(db),
        listRecurrenceRules(db),
      ]);

      set({ tasks, blocks, recurrenceRules });

      // If blocks already exist, use preview-first rescheduling when conflicts or shifts occur
      if (blocks.length > 0 && !input.id) {
        const proposal = buildRescheduleProposal({
          trigger: 'task_added',
          targetDateIso,
          preferences: toSchedulerPreferences(preferences, get().quietStart, get().quietEnd),
          tasks: toTaskInputs(tasks, blocks),
          existingBlocks: toScheduleBlockInputs(blocks),
          recurrenceRules: toRecurrenceInputs(recurrenceRules, tasks),
        });

        if (proposal.movedDiffs.length > 0 || proposal.conflicts.length > 0) {
          set({ isLoading: false, pendingProposal: proposal });
          return;
        }
      }

      await get().recomputeSchedule();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to save task',
      });
    }
  },

  completeTaskAndBlock: async (taskId: string, blockId?: string) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      await completeTask(taskId, db);
      if (blockId) {
        await updateScheduleBlock(blockId, { status: 'completed' }, db);
      }
      const [tasks, blocks] = await Promise.all([listTasks(db), listScheduleBlocks(db)]);
      set({ isLoading: false, tasks, blocks });
      await get().reconcileAllNotifications();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to complete task',
      });
    }
  },

  deleteTaskAndBlocks: async (taskId: string) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const blocks = await listScheduleBlocks(db);
      for (const b of blocks) {
        if (b.taskId === taskId) {
          await softDeleteScheduleBlock(b.id, db);
        }
      }
      await softDeleteTask(taskId, db);
      const [nextTasks, nextBlocks] = await Promise.all([listTasks(db), listScheduleBlocks(db)]);
      set({ isLoading: false, tasks: nextTasks, blocks: nextBlocks });
      await get().reconcileAllNotifications();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to delete task',
      });
    }
  },

  deleteBlock: async (blockId: string) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      await softDeleteScheduleBlock(blockId, db);
      const blocks = await listScheduleBlocks(db);
      set({ isLoading: false, blocks });
      await get().reconcileAllNotifications();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to delete block',
      });
    }
  },

  recomputeSchedule: async () => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const [preferences, tasks, recurrenceRules, existingBlocks] = await Promise.all([
        getUserPreferences('default', db),
        listTasks(db),
        listRecurrenceRules(db),
        listScheduleBlocks(db),
      ]);

      const { targetDateIso, quietStart, quietEnd } = get();
      const schedPrefs = toSchedulerPreferences(preferences, quietStart, quietEnd);
      const result = planDaySchedule({
        targetDateIso,
        preferences: schedPrefs,
        tasks: toTaskInputs(tasks, existingBlocks),
        existingBlocks: toScheduleBlockInputs(existingBlocks),
        recurrenceRules: toRecurrenceInputs(recurrenceRules, tasks),
      });

      const existingById = new Map(existingBlocks.map((b) => [b.id, b]));
      const existingByTaskId = new Map(
        existingBlocks.filter((b) => b.taskId !== null).map((b) => [b.taskId as string, b]),
      );

      for (const proposed of result.proposedBlocks) {
        const match =
          existingById.get(proposed.id) ??
          (proposed.taskId ? existingByTaskId.get(proposed.taskId) : undefined);

        if (match) {
          if (match.startAt !== proposed.startAt || match.endAt !== proposed.endAt) {
            await updateScheduleBlock(
              match.id,
              {
                startAt: proposed.startAt,
                endAt: proposed.endAt,
                title: proposed.title,
                isLocked: proposed.isLocked,
              },
              db,
            );
          }
        } else {
          await createScheduleBlock(
            {
              id: proposed.id,
              taskId: proposed.taskId,
              title: proposed.title,
              startAt: proposed.startAt,
              endAt: proposed.endAt,
              isLocked: proposed.isLocked,
            },
            db,
          );
        }
      }

      const updatedBlocks = await listScheduleBlocks(db);
      set({
        isLoading: false,
        preferences,
        themeMode: preferences?.themeMode ?? get().themeMode,
        alarmStyle: preferences?.alarmStyle ?? get().alarmStyle,
        reminderMode: preferences?.reminderMode ?? get().reminderMode,
        vibrationIntensity: preferences?.vibrationIntensity ?? get().vibrationIntensity,
        preReminder5m: preferences?.preReminder5m ?? get().preReminder5m,
        tasks,
        recurrenceRules,
        blocks: updatedBlocks,
        conflicts: result.conflicts,
      });
      await get().reconcileAllNotifications();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to recompute schedule',
      });
    }
  },

  requestSlipBlock: (blockId: string, slipMinutes: number = 15) => {
    const { preferences, quietStart, quietEnd, targetDateIso, tasks, blocks, recurrenceRules } =
      get();
    const targetBlock = blocks.find((b) => b.id === blockId);
    if (!targetBlock) {
      return;
    }

    const slippedEndAt = new Date(Date.parse(targetBlock.endAt) + slipMinutes * 60_000).toISOString();
    const modifiedBlocks: ScheduleBlockInput[] = blocks.map((b) =>
      b.id === blockId
        ? {
            id: b.id,
            taskId: b.taskId,
            title: b.title,
            startAt: b.startAt,
            endAt: slippedEndAt,
            status: b.status,
            isLocked: true,
            source: 'fixed',
          }
        : {
            id: b.id,
            taskId: b.taskId,
            title: b.title,
            startAt: b.startAt,
            endAt: b.endAt,
            status: b.status,
            isLocked: b.isLocked,
            source: b.isLocked ? 'fixed' : 'flexible',
          },
    );

    const proposal = buildRescheduleProposal({
      trigger: 'overrun',
      targetDateIso,
      preferences: toSchedulerPreferences(preferences, quietStart, quietEnd),
      tasks: toTaskInputs(tasks, blocks).filter((t) => t.id !== targetBlock.taskId),
      existingBlocks: modifiedBlocks,
      recurrenceRules: toRecurrenceInputs(recurrenceRules, tasks),
    });

    set({ pendingProposal: proposal });
  },

  requestReplan: (trigger: RescheduleTrigger = 'manual_replan') => {
    const { preferences, quietStart, quietEnd, targetDateIso, tasks, blocks, recurrenceRules } =
      get();

    const proposal = buildRescheduleProposal({
      trigger,
      targetDateIso,
      preferences: toSchedulerPreferences(preferences, quietStart, quietEnd),
      tasks: toTaskInputs(tasks, blocks),
      existingBlocks: toScheduleBlockInputs(blocks),
      recurrenceRules: toRecurrenceInputs(recurrenceRules, tasks),
    });

    set({ pendingProposal: proposal });
  },

  confirmPendingProposal: async () => {
    const { pendingProposal } = get();
    if (!pendingProposal) {
      return;
    }

    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const existingBlocks = await listScheduleBlocks(db);
      const existingById = new Map(existingBlocks.map((b) => [b.id, b]));
      const existingByTaskId = new Map(
        existingBlocks.filter((b) => b.taskId !== null).map((b) => [b.taskId as string, b]),
      );

      for (const proposed of pendingProposal.proposedBlocks) {
        const match =
          existingById.get(proposed.id) ??
          (proposed.taskId ? existingByTaskId.get(proposed.taskId) : undefined);

        if (match) {
          if (match.startAt !== proposed.startAt || match.endAt !== proposed.endAt) {
            await updateScheduleBlock(
              match.id,
              {
                startAt: proposed.startAt,
                endAt: proposed.endAt,
                title: proposed.title,
              },
              db,
            );
          }
        } else {
          await createScheduleBlock(
            {
              id: proposed.id,
              taskId: proposed.taskId,
              title: proposed.title,
              startAt: proposed.startAt,
              endAt: proposed.endAt,
              isLocked: proposed.isLocked,
            },
            db,
          );
        }
      }

      const updatedBlocks = await listScheduleBlocks(db);
      set({
        isLoading: false,
        blocks: updatedBlocks,
        conflicts: pendingProposal.conflicts,
        pendingProposal: null,
      });
      await get().reconcileAllNotifications();
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to apply reschedule proposal',
      });
    }
  },

  cancelPendingProposal: () => {
    set({ pendingProposal: null });
  },

  reconcileAllNotifications: async () => {
    try {
      const { preferences, quietStart, quietEnd, preReminder5m, reminderMode } = get();
      await reconcileNotifications({
        notificationsEnabled: preferences?.notificationsEnabled ?? true,
        quietStart,
        quietEnd,
        timezone: preferences?.timezone ?? 'UTC',
        preReminder5m,
        reminderMode,
      });
    } catch {
      // Notification reconciliation is best-effort and must not block local state updates
    }
  },

  syncNow: async (overrideToken?: string) => {
    if (get().syncStatus === 'syncing') {
      return;
    }
    set({ syncStatus: 'syncing', error: null });
    try {
      if (typeof NetInfo.fetch === 'function') {
        try {
          const netState = await NetInfo.fetch();
          if (netState.isConnected === false) {
            set({
              syncStatus: 'offline',
              error: 'Device is offline. Local edits are queued safely in SQLite.',
            });
            return;
          }
        } catch {
          // NetInfo may be unavailable in test/web environments; proceed to token/API check
        }
      }

      const token = overrideToken ?? (await getAccessToken());
      if (!token) {
        set({
          syncStatus: 'offline',
          error: 'Sign in required before syncing to cloud.',
        });
        return;
      }

      const db = await initializeDatabase();
      const result = await runSyncCycle({
        db,
        token,
        since: get().syncCursor,
      });

      const [preferences, tasks, recurrenceRules, blocks] = await Promise.all([
        getUserPreferences('default', db),
        listTasks(db),
        listRecurrenceRules(db),
        listScheduleBlocks(db),
      ]);

      set({
        syncStatus: 'synced',
        lastSyncedAt: new Date().toISOString(),
        syncCursor: result.serverCursor ?? get().syncCursor,
        syncConflicts: result.conflicts,
        preferences,
        themeMode: preferences?.themeMode ?? get().themeMode,
        alarmStyle: preferences?.alarmStyle ?? get().alarmStyle,
        reminderMode: preferences?.reminderMode ?? get().reminderMode,
        vibrationIntensity: preferences?.vibrationIntensity ?? get().vibrationIntensity,
        preReminder5m: preferences?.preReminder5m ?? get().preReminder5m,
        tasks,
        recurrenceRules,
        blocks,
      });
    } catch (err) {
      captureError(err, { scope: 'syncNow' });
      set({
        syncStatus: 'error',
        error: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  },

  acknowledgeSyncConflict: (entityType: string, entityId: string) => {
    set((state) => ({
      syncConflicts: state.syncConflicts.filter(
        (c) => !(c.entityType === entityType && c.entityId === entityId),
      ),
    }));
  },

  clearSyncConflicts: () => {
    set({ syncConflicts: [] });
  },

  setThemeMode: async (mode: ThemeMode) => {
    set({ themeMode: mode });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences({ themeMode: mode }, db);
      set({ preferences: prefs, themeMode: prefs.themeMode });
    } catch (err) {
      captureError(err, { scope: 'setThemeMode' });
    }
  },

  toggleThemeMode: async () => {
    const next: ThemeMode = get().themeMode === 'dark' ? 'light' : 'dark';
    await get().setThemeMode(next);
  },

  setAlarmStyle: async (style: AlarmStyle) => {
    set({ alarmStyle: style });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences({ alarmStyle: style }, db);
      set({ preferences: prefs, alarmStyle: prefs.alarmStyle });
    } catch (err) {
      captureError(err, { scope: 'setAlarmStyle' });
    }
  },

  setReminderMode: async (mode: ReminderMode) => {
    set({ reminderMode: mode });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences({ reminderMode: mode }, db);
      set({ preferences: prefs, reminderMode: prefs.reminderMode });
      await get().reconcileAllNotifications();
    } catch (err) {
      captureError(err, { scope: 'setReminderMode' });
    }
  },

  setVibrationIntensity: async (intensity: VibrationIntensity) => {
    set({ vibrationIntensity: intensity });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences({ vibrationIntensity: intensity }, db);
      set({ preferences: prefs, vibrationIntensity: prefs.vibrationIntensity });
    } catch (err) {
      captureError(err, { scope: 'setVibrationIntensity' });
    }
  },

  setPreReminder5m: async (enabled: boolean) => {
    set({ preReminder5m: enabled });
    try {
      const db = await initializeDatabase();
      const prefs = await upsertUserPreferences({ preReminder5m: enabled }, db);
      set({ preferences: prefs, preReminder5m: prefs.preReminder5m });
      await get().reconcileAllNotifications();
    } catch (err) {
      captureError(err, { scope: 'setPreReminder5m' });
    }
  },

  signIn: async (email: string, password: string) => {
    set({ isLoading: true, error: null, authInfoMessage: null });
    const res = await signInWithEmailPassword(email, password);
    if (res.error || !res.accessToken) {
      set({
        isLoading: false,
        error: res.error ?? 'Sign in failed. You can also continue offline.',
      });
      return;
    }
    set({
      isLoading: false,
      authMode: 'authenticated',
      authEmail: email,
      error: null,
    });
  },

  signUp: async (email: string, password: string) => {
    set({ isLoading: true, error: null, authInfoMessage: null });
    const res = await signUpWithEmailPassword(email, password);
    if (res.error) {
      set({ isLoading: false, error: res.error });
      return;
    }
    if (res.needsConfirmation) {
      set({
        isLoading: false,
        authInfoMessage: 'Check your email to confirm your account, or continue offline.',
      });
      return;
    }
    set({
      isLoading: false,
      authMode: 'authenticated',
      authEmail: email,
      error: null,
    });
  },

  continueOffline: () => {
    set({ authMode: 'offline', error: null, authInfoMessage: null });
  },

  signOut: async () => {
    await signOutSupabase();
    set({ authMode: 'pending', authEmail: null, authInfoMessage: null });
  },

  checkDueReminders: (nowMs: number = Date.now()) => {
    const {
      blocks,
      dismissedReminderIds,
      dismissedPreReminderIds,
      activeReminderBlock,
      alarmStyle,
      reminderMode,
      vibrationIntensity,
      preReminder5m,
    } = get();
    if (activeReminderBlock) {
      return;
    }
    const due = findDueLoudReminderBlock(blocks, new Set(dismissedReminderIds), nowMs);
    if (due) {
      triggerLoudAlertEffects(due.title, {
        alarmStyle,
        reminderMode,
        vibrationIntensity,
        isPreReminder: false,
      });
      set({ activeReminderBlock: due, activeReminderIsPre5m: false });
      return;
    }

    if (preReminder5m) {
      const preDue = findDuePreReminderBlock(blocks, new Set(dismissedPreReminderIds), nowMs);
      if (preDue) {
        triggerLoudAlertEffects(preDue.title, {
          alarmStyle,
          reminderMode,
          vibrationIntensity,
          isPreReminder: true,
          maxRepeats: 2,
        });
        set({ activeReminderBlock: preDue, activeReminderIsPre5m: true });
      }
    }
  },

  triggerTestLoudReminder: () => {
    const now = new Date();
    const end = new Date(now.getTime() + 15 * 60_000);
    const sampleBlock: ScheduleBlockRecord = {
      id: 'test-loud-reminder',
      taskId: null,
      title: 'Study Time (Test Alert)',
      startAt: now.toISOString(),
      endAt: end.toISOString(),
      status: 'planned',
      isLocked: false,
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      deletedAt: null,
    };
    triggerLoudAlertEffects('Study', {
      alarmStyle: get().alarmStyle,
      reminderMode: get().reminderMode,
      vibrationIntensity: get().vibrationIntensity,
    });
    set({ activeReminderBlock: sampleBlock, activeReminderIsPre5m: false });
  },

  dismissActiveReminder: () => {
    stopLoudAlertEffects();
    const {
      activeReminderBlock,
      activeReminderIsPre5m,
      dismissedReminderIds,
      dismissedPreReminderIds,
    } = get();
    if (!activeReminderBlock) {
      return;
    }
    if (activeReminderIsPre5m) {
      set({
        activeReminderBlock: null,
        activeReminderIsPre5m: false,
        dismissedPreReminderIds:
          activeReminderBlock.id === 'test-loud-reminder'
            ? dismissedPreReminderIds
            : [...dismissedPreReminderIds, activeReminderBlock.id],
      });
      return;
    }
    set({
      activeReminderBlock: null,
      activeReminderIsPre5m: false,
      dismissedReminderIds:
        activeReminderBlock.id === 'test-loud-reminder'
          ? dismissedReminderIds
          : [...dismissedReminderIds, activeReminderBlock.id],
    });
  },

  rolloverUnfinishedToTomorrow: async (todayKey?: string) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const blocks = await listScheduleBlocks(db);
      const now = new Date();
      const resolvedToday =
        todayKey ??
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate(),
        ).padStart(2, '0')}`;

      const [ty, tm, td] = resolvedToday.split('-').map(Number);
      const tomorrowBase = new Date(ty, tm - 1, td + 1);
      let rolledCount = 0;

      for (const block of blocks) {
        if (block.deletedAt !== null || block.status !== 'planned') continue;
        const start = new Date(block.startAt);
        const end = new Date(block.endAt);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;

        const blockKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(
          2,
          '0',
        )}-${String(start.getDate()).padStart(2, '0')}`;
        if (blockKey > resolvedToday) continue;

        const durationMs = Math.max(5 * 60_000, end.getTime() - start.getTime());
        const nextStart = new Date(
          tomorrowBase.getFullYear(),
          tomorrowBase.getMonth(),
          tomorrowBase.getDate(),
          start.getHours(),
          start.getMinutes(),
          0,
          0,
        );
        const nextEnd = new Date(nextStart.getTime() + durationMs);

        await updateScheduleBlock(
          block.id,
          {
            startAt: nextStart.toISOString(),
            endAt: nextEnd.toISOString(),
          },
          db,
        );
        rolledCount += 1;
      }

      const updatedBlocks = await listScheduleBlocks(db);
      set({ isLoading: false, blocks: updatedBlocks });
      await get().reconcileAllNotifications();
      return rolledCount;
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to roll over unfinished blocks',
      });
      return 0;
    }
  },

  checkBedtimePrompt: (nowMs: number = Date.now()) => {
    const { preferences, bedtimeCheckInVisible, bedtimePromptedDateIso } = get();
    const now = new Date(nowMs);
    const todayKey = toLocalDateString(now);
    let persistedDate: string | null = null;
    if (typeof localStorage !== 'undefined') {
      try {
        persistedDate = localStorage.getItem('daypilot_bedtime_prompted_date');
      } catch {
        persistedDate = null;
      }
    }

    if (
      bedtimeCheckInVisible ||
      bedtimePromptedDateIso === todayKey ||
      persistedDate === todayKey
    ) {
      return;
    }

    const sleepMinute = preferences?.workEndMinute ?? 22 * 60 + 30;
    if (!isWithinBedtimeWindow(now, sleepMinute)) {
      return;
    }

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('daypilot_bedtime_prompted_date', todayKey);
      } catch {
        // Ignore storage errors
      }
    }
    set({ bedtimeCheckInVisible: true, bedtimePromptedDateIso: todayKey });
  },

  openBedtimeCheckIn: () => set({ bedtimeCheckInVisible: true }),

  dismissBedtimeCheckIn: () => {
    const todayKey = toLocalDateString(new Date());
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('daypilot_bedtime_prompted_date', todayKey);
      } catch {
        // Ignore storage errors
      }
    }
    set({ bedtimeCheckInVisible: false, bedtimePromptedDateIso: todayKey });
  },

  openSpeakTomorrowWithChanges: (todayKey?: string) => {
    const resolvedToday = todayKey ?? toLocalDateString(new Date());
    const summary = buildTodayBaselineSummary(get().blocks, resolvedToday);
    set({
      bedtimeCheckInVisible: false,
      speakTomorrowVisible: true,
      speakTomorrowContext: summary,
    });
  },

  closeSpeakTomorrow: () => set({ speakTomorrowVisible: false }),

  cloneRoutineToTomorrow: async (todayKey?: string) => {
    set({ isLoading: true, error: null });
    try {
      const db = await initializeDatabase();
      const blocks = await listScheduleBlocks(db);
      const resolvedToday = todayKey ?? toLocalDateString(new Date());
      const tomorrowKey = getTomorrowDateIso(resolvedToday);
      const [ty, tm, td] = tomorrowKey.split('-').map(Number);

      const existingTomorrowKeys = new Set<string>();
      for (const b of blocks) {
        if (b.deletedAt !== null) continue;
        const s = new Date(b.startAt);
        if (Number.isNaN(s.getTime())) continue;
        if (toLocalDateString(s) === tomorrowKey) {
          const hhmm = `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`;
          existingTomorrowKeys.add(`${b.title.trim().toLowerCase()}@${hhmm}`);
        }
      }

      let clonedCount = 0;
      for (const block of blocks) {
        if (block.deletedAt !== null) continue;
        const start = new Date(block.startAt);
        const end = new Date(block.endAt);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
        if (toLocalDateString(start) !== resolvedToday) continue;

        const hhmm = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
        const dedupeKey = `${block.title.trim().toLowerCase()}@${hhmm}`;
        if (existingTomorrowKeys.has(dedupeKey)) continue;

        const durationMs = Math.max(5 * 60_000, end.getTime() - start.getTime());
        const nextStart = new Date(ty, tm - 1, td, start.getHours(), start.getMinutes(), 0, 0);
        const nextEnd = new Date(nextStart.getTime() + durationMs);

        await createScheduleBlock(
          {
            taskId: block.taskId,
            title: block.title,
            startAt: nextStart.toISOString(),
            endAt: nextEnd.toISOString(),
            status: 'planned',
            isLocked: block.isLocked,
          },
          db,
        );
        existingTomorrowKeys.add(dedupeKey);
        clonedCount += 1;
      }

      const updatedBlocks = await listScheduleBlocks(db);
      set({
        isLoading: false,
        blocks: updatedBlocks,
        bedtimeCheckInVisible: false,
      });
      await get().reconcileAllNotifications();
      return clonedCount;
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to clone routine to tomorrow',
      });
      return 0;
    }
  },
}));

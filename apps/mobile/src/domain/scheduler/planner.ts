import { classifyUnplacedTaskConflict, detectFixedOverlaps } from './conflicts';
import { expandRecurrenceRules } from './recurrence';
import {
  computeFreeSlots,
  resolveLocalDateTimeToUtcMs,
  resolveLocalRangeToUtcInterval,
  resolveOvernightIntervalsForDate,
} from './timeWindow';
import type {
  ConflictItem,
  ProposedScheduleBlock,
  RecurrenceRuleInput,
  ScheduleBlockInput,
  SchedulerPreferences,
  TaskInput,
  TaskPriority,
  UtcInterval,
} from './types';

export interface PlanDayScheduleInput {
  targetDateIso: string;
  preferences: SchedulerPreferences;
  tasks: TaskInput[];
  existingBlocks?: ScheduleBlockInput[];
  recurrenceRules?: RecurrenceRuleInput[];
}

export interface PlanDayScheduleResult {
  proposedBlocks: ProposedScheduleBlock[];
  conflicts: ConflictItem[];
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function resolvePreferredWindow(
  task: TaskInput,
  targetDateIso: string,
  timezone: string,
): UtcInterval | null {
  if (!task.preferredWindow) {
    return null;
  }

  const { start, end } = task.preferredWindow;
  const startMs = /^\d{2}:\d{2}$/.test(start)
    ? resolveLocalDateTimeToUtcMs(targetDateIso, start, timezone)
    : Date.parse(start);
  const endMs = /^\d{2}:\d{2}$/.test(end)
    ? resolveLocalDateTimeToUtcMs(targetDateIso, end, timezone)
    : Date.parse(end);

  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return null;
  }

  return { startMs, endMs };
}

export function sortTasksDeterministically(
  tasks: TaskInput[],
  targetDateIso: string,
  timezone: string,
): TaskInput[] {
  return tasks.slice().sort((a, b) => {
    const aDeadline = a.deadlineAt ? Date.parse(a.deadlineAt) : Number.POSITIVE_INFINITY;
    const bDeadline = b.deadlineAt ? Date.parse(b.deadlineAt) : Number.POSITIVE_INFINITY;
    if (aDeadline !== bDeadline) {
      return aDeadline - bDeadline;
    }

    const aPriority = PRIORITY_RANK[a.priority];
    const bPriority = PRIORITY_RANK[b.priority];
    if (aPriority !== bPriority) {
      return aPriority - bPriority;
    }

    const aPref = resolvePreferredWindow(a, targetDateIso, timezone);
    const bPref = resolvePreferredWindow(b, targetDateIso, timezone);
    const aPrefStart = aPref ? aPref.startMs : Number.POSITIVE_INFINITY;
    const bPrefStart = bPref ? bPref.startMs : Number.POSITIVE_INFINITY;
    if (aPrefStart !== bPrefStart) {
      return aPrefStart - bPrefStart;
    }

    const createdCmp = a.createdAt.localeCompare(b.createdAt);
    if (createdCmp !== 0) {
      return createdCmp;
    }

    return a.id.localeCompare(b.id);
  });
}

function findFirstFittingSlot(
  freeSlots: UtcInterval[],
  durationMs: number,
  bounds?: { minStartMs?: number; maxEndMs?: number },
): UtcInterval | null {
  for (const slot of freeSlots) {
    const startMs = Math.max(slot.startMs, bounds?.minStartMs ?? slot.startMs);
    const maxEndMs = Math.min(slot.endMs, bounds?.maxEndMs ?? slot.endMs);
    if (maxEndMs - startMs >= durationMs) {
      return {
        startMs,
        endMs: startMs + durationMs,
      };
    }
  }
  return null;
}

export function planDaySchedule(input: PlanDayScheduleInput): PlanDayScheduleResult {
  const { targetDateIso, preferences, tasks, existingBlocks = [], recurrenceRules = [] } = input;
  const bufferMs = Math.max(0, preferences.defaultBufferMinutes) * 60_000;

  const workWindow = resolveLocalRangeToUtcInterval(
    targetDateIso,
    preferences.workStartTime,
    preferences.workEndTime,
    preferences.timezone,
  );

  const quietIntervals: UtcInterval[] =
    preferences.quietHoursStart && preferences.quietHoursEnd
      ? resolveOvernightIntervalsForDate(
          targetDateIso,
          preferences.quietHoursStart,
          preferences.quietHoursEnd,
          preferences.timezone,
        )
      : [];

  const fixedBlocks: ProposedScheduleBlock[] = existingBlocks
    .filter(
      (b) =>
        b.status !== 'skipped' &&
        (b.isLocked || b.source === 'fixed' || b.status === 'completed' || b.status === 'in_progress'),
    )
    .map((b) => ({
      id: b.id,
      taskId: b.taskId,
      title: b.title,
      startAt: b.startAt,
      endAt: b.endAt,
      isLocked: b.isLocked || b.status === 'completed' || b.status === 'in_progress',
      source: b.source ?? 'fixed',
    }));

  const fixedTasks = tasks.filter((t) => t.isFixed && t.fixedStartAt && t.fixedEndAt);
  for (const task of fixedTasks) {
    fixedBlocks.push({
      id: `fixed-${task.id}`,
      taskId: task.id,
      title: task.title,
      startAt: task.fixedStartAt as string,
      endAt: task.fixedEndAt as string,
      isLocked: true,
      source: 'fixed',
    });
  }

  const conflicts: ConflictItem[] = detectFixedOverlaps(fixedBlocks);
  const placedBlocks: ProposedScheduleBlock[] = [...fixedBlocks];

  const occupiedWithBuffers: UtcInterval[] = [...quietIntervals];
  for (const block of fixedBlocks) {
    occupiedWithBuffers.push({
      startMs: Date.parse(block.startAt) - bufferMs,
      endMs: Date.parse(block.endAt) + bufferMs,
    });
  }

  const recurrenceTasks = expandRecurrenceRules(
    recurrenceRules,
    [targetDateIso],
    preferences.timezone,
  );
  const recurrenceTaskIds = new Set(recurrenceTasks.map((t) => t.id));
  const flexibleTasks = tasks.filter((t) => !(t.isFixed && t.fixedStartAt && t.fixedEndAt));
  const sortedTasks = sortTasksDeterministically(
    [...flexibleTasks, ...recurrenceTasks],
    targetDateIso,
    preferences.timezone,
  );

  for (const task of sortedTasks) {
    const durationMs = task.estimatedMinutes * 60_000;
    const freeSlots = computeFreeSlots(workWindow, occupiedWithBuffers);
    const deadlineMs = task.deadlineAt ? Date.parse(task.deadlineAt) : undefined;
    const prefWindow = resolvePreferredWindow(task, targetDateIso, preferences.timezone);

    let chosenSlot: UtcInterval | null = null;

    if (prefWindow) {
      const maxEnd =
        deadlineMs !== undefined && !Number.isNaN(deadlineMs)
          ? Math.min(prefWindow.endMs, deadlineMs)
          : prefWindow.endMs;
      chosenSlot = findFirstFittingSlot(freeSlots, durationMs, {
        minStartMs: prefWindow.startMs,
        maxEndMs: maxEnd,
      });
    }

    if (!chosenSlot) {
      chosenSlot = findFirstFittingSlot(freeSlots, durationMs, {
        maxEndMs: deadlineMs !== undefined && !Number.isNaN(deadlineMs) ? deadlineMs : undefined,
      });
    }

    if (!chosenSlot) {
      conflicts.push(classifyUnplacedTaskConflict(task, workWindow, freeSlots));
      continue;
    }

    const source = recurrenceTaskIds.has(task.id) ? 'recurrence' : 'flexible';
    const existingBlockForTask = existingBlocks.find(
      (b) => b.taskId === task.id && !b.isLocked && b.source !== 'fixed',
    );

    placedBlocks.push({
      id: existingBlockForTask ? existingBlockForTask.id : `block-${task.id}`,
      taskId: task.id,
      title: task.title,
      startAt: new Date(chosenSlot.startMs).toISOString(),
      endAt: new Date(chosenSlot.endMs).toISOString(),
      isLocked: false,
      source,
    });

    occupiedWithBuffers.push({
      startMs: chosenSlot.startMs - bufferMs,
      endMs: chosenSlot.endMs + bufferMs,
    });
  }

  placedBlocks.sort(
    (a, b) =>
      a.startAt.localeCompare(b.startAt) ||
      a.endAt.localeCompare(b.endAt) ||
      a.id.localeCompare(b.id),
  );

  return {
    proposedBlocks: placedBlocks,
    conflicts,
  };
}

import type { ConflictItem, ProposedScheduleBlock, TaskInput, UtcInterval } from './types';

export function intervalsOverlap(a: UtcInterval, b: UtcInterval): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

export function detectFixedOverlaps(blocks: ProposedScheduleBlock[]): ConflictItem[] {
  const fixedBlocks = blocks
    .filter((b) => b.isLocked || b.source === 'fixed')
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.endAt.localeCompare(b.endAt) || a.id.localeCompare(b.id));

  const conflicts: ConflictItem[] = [];

  for (let i = 0; i < fixedBlocks.length; i += 1) {
    const a = fixedBlocks[i];
    const aInterval: UtcInterval = {
      startMs: Date.parse(a.startAt),
      endMs: Date.parse(a.endAt),
    };

    for (let j = i + 1; j < fixedBlocks.length; j += 1) {
      const b = fixedBlocks[j];
      const bInterval: UtcInterval = {
        startMs: Date.parse(b.startAt),
        endMs: Date.parse(b.endAt),
      };

      if (bInterval.startMs >= aInterval.endMs) {
        break;
      }

      if (intervalsOverlap(aInterval, bInterval)) {
        conflicts.push({
          taskId: b.taskId,
          blockId: b.id,
          title: b.title,
          reason: 'FIXED_OVERLAP',
          message: `Fixed block "${b.title}" overlaps with "${a.title}".`,
          conflictingBlockIds: [a.id, b.id],
        });
      }
    }
  }

  return conflicts;
}

export function classifyUnplacedTaskConflict(
  task: TaskInput,
  workWindow: UtcInterval,
  unconstrainedFreeSlots: UtcInterval[],
): ConflictItem {
  const durationMs = task.estimatedMinutes * 60_000;
  const deadlineMs = task.deadlineAt ? Date.parse(task.deadlineAt) : null;

  if (deadlineMs !== null && !Number.isNaN(deadlineMs)) {
    const hasSlotAfterDeadline = unconstrainedFreeSlots.some(
      (slot) => slot.endMs - slot.startMs >= durationMs && slot.startMs + durationMs > deadlineMs,
    );
    if (deadlineMs < workWindow.endMs && (hasSlotAfterDeadline || deadlineMs <= workWindow.startMs)) {
      return {
        taskId: task.id,
        title: task.title,
        reason: 'NO_FIT_BEFORE_DEADLINE',
        message: `Task "${task.title}" (${task.estimatedMinutes}m) could not fit before its deadline.`,
      };
    }
  }

  return {
    taskId: task.id,
    title: task.title,
    reason: 'INSUFFICIENT_FREE_TIME',
    message: `Insufficient free time to schedule "${task.title}" (${task.estimatedMinutes}m).`,
  };
}

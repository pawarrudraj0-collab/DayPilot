import { planDaySchedule } from './planner';
import type {
  MovedBlockDiff,
  RecurrenceRuleInput,
  RescheduleProposal,
  RescheduleTrigger,
  ScheduleBlockInput,
  SchedulerPreferences,
  TaskInput,
} from './types';

export interface BuildRescheduleProposalInput {
  trigger: RescheduleTrigger;
  targetDateIso: string;
  preferences: SchedulerPreferences;
  tasks: TaskInput[];
  existingBlocks: ScheduleBlockInput[];
  recurrenceRules?: RecurrenceRuleInput[];
  generatedAt?: string;
}

const TRIGGER_REASON_LABEL: Record<RescheduleTrigger, string> = {
  task_added: 'Rebalanced after new task was added',
  task_updated: 'Rebalanced after task constraints changed',
  block_moved: 'Rebalanced around moved schedule block',
  overrun: 'Shifted to recover from schedule overrun',
  manual_replan: 'Recomputed deterministic day plan',
};

export function buildRescheduleProposal(
  input: BuildRescheduleProposalInput,
): RescheduleProposal {
  const {
    trigger,
    targetDateIso,
    preferences,
    tasks,
    existingBlocks,
    recurrenceRules = [],
    generatedAt = new Date().toISOString(),
  } = input;

  const { proposedBlocks, conflicts } = planDaySchedule({
    targetDateIso,
    preferences,
    tasks,
    existingBlocks,
    recurrenceRules,
  });

  const proposedById = new Map(proposedBlocks.map((b) => [b.id, b]));
  const proposedByTaskId = new Map(
    proposedBlocks.filter((b) => b.taskId !== null).map((b) => [b.taskId as string, b]),
  );

  const movedDiffs: MovedBlockDiff[] = [];

  for (const existing of existingBlocks) {
    const after =
      proposedById.get(existing.id) ??
      (existing.taskId ? proposedByTaskId.get(existing.taskId) : undefined);

    if (!after) {
      continue;
    }

    if (existing.startAt !== after.startAt || existing.endAt !== after.endAt) {
      movedDiffs.push({
        blockId: after.id,
        taskId: after.taskId,
        title: after.title,
        beforeStartAt: existing.startAt,
        beforeEndAt: existing.endAt,
        afterStartAt: after.startAt,
        afterEndAt: after.endAt,
        reason: TRIGGER_REASON_LABEL[trigger],
      });
    }
  }

  movedDiffs.sort(
    (a, b) =>
      a.afterStartAt.localeCompare(b.afterStartAt) ||
      a.blockId.localeCompare(b.blockId),
  );

  return {
    trigger,
    generatedAt,
    proposedBlocks,
    movedDiffs,
    conflicts,
  };
}

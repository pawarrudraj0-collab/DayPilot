import {
  buildRescheduleProposal,
  expandRecurrenceRules,
  planDaySchedule,
  type RecurrenceRuleInput,
  type ScheduleBlockInput,
  type SchedulerPreferences,
  type TaskInput,
} from '@/domain/scheduler';

const BASE_PREFS: SchedulerPreferences = {
  timezone: 'UTC',
  workStartTime: '09:00',
  workEndTime: '17:00',
  defaultBufferMinutes: 10,
};

describe('Phase 3 deterministic scheduler & conflict engine', () => {
  it('orders tasks deterministically and produces identical output on repeated runs', () => {
    const tasks: TaskInput[] = [
      {
        id: 't-low',
        title: 'Low Priority',
        estimatedMinutes: 30,
        priority: 'low',
        createdAt: '2026-12-01T08:00:00.000Z',
      },
      {
        id: 't-deadline',
        title: 'Urgent Deadline',
        estimatedMinutes: 60,
        priority: 'medium',
        deadlineAt: '2026-12-01T11:00:00.000Z',
        createdAt: '2026-12-01T08:05:00.000Z',
      },
      {
        id: 't-high',
        title: 'High Priority',
        estimatedMinutes: 45,
        priority: 'high',
        createdAt: '2026-12-01T08:01:00.000Z',
      },
    ];

    const run1 = planDaySchedule({
      targetDateIso: '2026-12-01',
      preferences: BASE_PREFS,
      tasks,
    });

    const run2 = planDaySchedule({
      targetDateIso: '2026-12-01',
      preferences: BASE_PREFS,
      tasks: [tasks[2], tasks[0], tasks[1]],
    });

    expect(run1).toEqual(run2);
    expect(run1.conflicts).toHaveLength(0);
    expect(run1.proposedBlocks.map((b) => b.taskId)).toEqual([
      't-deadline',
      't-high',
      't-low',
    ]);

    // Check 10-minute buffer gaps between placed blocks
    expect(run1.proposedBlocks[0].startAt).toBe('2026-12-01T09:00:00.000Z');
    expect(run1.proposedBlocks[0].endAt).toBe('2026-12-01T10:00:00.000Z');
    expect(run1.proposedBlocks[1].startAt).toBe('2026-12-01T10:10:00.000Z');
    expect(run1.proposedBlocks[1].endAt).toBe('2026-12-01T10:55:00.000Z');
    expect(run1.proposedBlocks[2].startAt).toBe('2026-12-01T11:05:00.000Z');
    expect(run1.proposedBlocks[2].endAt).toBe('2026-12-01T11:35:00.000Z');
  });

  it('respects overnight quiet hours in an IANA timezone', () => {
    // 2026-12-01 in America/New_York is UTC-5.
    // Work: 08:00-12:00 EST (13:00Z-17:00Z).
    // Overnight quiet hours: 22:00-09:30 EST -> blocks 08:00-09:30 EST (13:00Z-14:30Z).
    const prefs: SchedulerPreferences = {
      timezone: 'America/New_York',
      workStartTime: '08:00',
      workEndTime: '12:00',
      quietHoursStart: '22:00',
      quietHoursEnd: '09:30',
      defaultBufferMinutes: 0,
    };

    const result = planDaySchedule({
      targetDateIso: '2026-12-01',
      preferences: prefs,
      tasks: [
        {
          id: 't-morning',
          title: 'Morning Task',
          estimatedMinutes: 60,
          priority: 'high',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    });

    expect(result.conflicts).toHaveLength(0);
    expect(result.proposedBlocks[0].startAt).toBe('2026-12-01T14:30:00.000Z');
    expect(result.proposedBlocks[0].endAt).toBe('2026-12-01T15:30:00.000Z');
  });

  it('expands daily and weekly recurrence rules within validFrom and validUntil', () => {
    const rules: RecurrenceRuleInput[] = [
      {
        id: 'r-daily',
        taskId: 'standup',
        title: 'Daily Standup',
        estimatedMinutes: 15,
        priority: 'high',
        frequency: 'daily',
        interval: 1,
        preferredStartTime: '09:30',
        validFrom: '2026-12-01',
        validUntil: '2026-12-02',
        createdAt: '2026-11-30T10:00:00.000Z',
      },
      {
        id: 'r-weekly',
        taskId: 'retro',
        title: 'Weekly Review',
        estimatedMinutes: 30,
        priority: 'medium',
        frequency: 'weekly',
        interval: 1,
        daysOfWeek: [3], // Wednesday (2026-12-02)
        validFrom: '2026-12-01',
        validUntil: '2026-12-10',
        createdAt: '2026-11-30T10:00:00.000Z',
      },
    ];

    const expanded = expandRecurrenceRules(
      rules,
      ['2026-12-01', '2026-12-02', '2026-12-03'],
      'UTC',
    );

    expect(expanded.map((t) => t.id)).toEqual([
      'standup::2026-12-01',
      'standup::2026-12-02',
      'retro::2026-12-02',
    ]);
  });

  it('reports FIXED_OVERLAP, NO_FIT_BEFORE_DEADLINE, and INSUFFICIENT_FREE_TIME conflicts', () => {
    const existingBlocks: ScheduleBlockInput[] = [
      {
        id: 'fixed-1',
        taskId: null,
        title: 'Fixed Meeting A',
        startAt: '2026-12-01T09:00:00.000Z',
        endAt: '2026-12-01T11:00:00.000Z',
        status: 'planned',
        isLocked: true,
        source: 'fixed',
      },
      {
        id: 'fixed-2',
        taskId: null,
        title: 'Fixed Meeting B',
        startAt: '2026-12-01T10:30:00.000Z',
        endAt: '2026-12-01T12:00:00.000Z',
        status: 'planned',
        isLocked: true,
        source: 'fixed',
      },
    ];

    const tasks: TaskInput[] = [
      {
        id: 't-missed-deadline',
        title: 'Missed Deadline Task',
        estimatedMinutes: 60,
        priority: 'high',
        deadlineAt: '2026-12-01T11:30:00.000Z',
        createdAt: '2026-12-01T07:00:00.000Z',
      },
      {
        id: 't-too-long',
        title: 'Giant Unsplittable Task',
        estimatedMinutes: 360,
        priority: 'low',
        createdAt: '2026-12-01T07:05:00.000Z',
      },
    ];

    const result = planDaySchedule({
      targetDateIso: '2026-12-01',
      preferences: BASE_PREFS,
      tasks,
      existingBlocks,
    });

    expect(result.conflicts.map((c) => c.reason)).toEqual([
      'FIXED_OVERLAP',
      'NO_FIT_BEFORE_DEADLINE',
      'INSUFFICIENT_FREE_TIME',
    ]);
  });

  it('generates preview-first reschedule diffs without mutating inputs', () => {
    const existingBlocks: ScheduleBlockInput[] = [
      {
        id: 'b-flex-1',
        taskId: 't-flex-1',
        title: 'Write Docs',
        startAt: '2026-12-01T09:00:00.000Z',
        endAt: '2026-12-01T10:00:00.000Z',
        status: 'planned',
        isLocked: false,
        source: 'flexible',
      },
      {
        id: 'b-fixed-new',
        taskId: null,
        title: 'Inserted Urgent Sync',
        startAt: '2026-12-01T09:00:00.000Z',
        endAt: '2026-12-01T09:45:00.000Z',
        status: 'planned',
        isLocked: true,
        source: 'fixed',
      },
    ];

    const tasks: TaskInput[] = [
      {
        id: 't-flex-1',
        title: 'Write Docs',
        estimatedMinutes: 60,
        priority: 'medium',
        createdAt: '2026-12-01T08:00:00.000Z',
      },
    ];

    const existingSnapshot = JSON.stringify(existingBlocks);
    const proposal = buildRescheduleProposal({
      trigger: 'block_moved',
      targetDateIso: '2026-12-01',
      preferences: BASE_PREFS,
      tasks,
      existingBlocks,
      generatedAt: '2026-12-01T08:50:00.000Z',
    });

    expect(JSON.stringify(existingBlocks)).toBe(existingSnapshot);
    expect(proposal.conflicts).toHaveLength(0);
    expect(proposal.movedDiffs).toEqual([
      {
        blockId: 'b-flex-1',
        taskId: 't-flex-1',
        title: 'Write Docs',
        beforeStartAt: '2026-12-01T09:00:00.000Z',
        beforeEndAt: '2026-12-01T10:00:00.000Z',
        afterStartAt: '2026-12-01T09:55:00.000Z',
        afterEndAt: '2026-12-01T10:55:00.000Z',
        reason: 'Rebalanced around moved schedule block',
      },
    ]);
  });

  it('does not schedule flexible tasks over completed or in-progress blocks', () => {
    const result = planDaySchedule({
      targetDateIso: '2026-12-01',
      preferences: BASE_PREFS,
      existingBlocks: [
        {
          id: 'done-block-1',
          taskId: 't-done',
          title: 'Completed Block',
          startAt: '2026-12-01T09:00:00.000Z',
          endAt: '2026-12-01T10:00:00.000Z',
          status: 'completed',
          isLocked: false,
          source: 'flexible',
        },
      ],
      tasks: [
        {
          id: 't-next',
          title: 'Next Task',
          estimatedMinutes: 30,
          priority: 'high',
          createdAt: '2026-12-01T08:00:00.000Z',
        },
      ],
    });

    const nextBlock = result.proposedBlocks.find((b) => b.taskId === 't-next');
    expect(nextBlock?.startAt).toBe('2026-12-01T10:10:00.000Z');
  });
});

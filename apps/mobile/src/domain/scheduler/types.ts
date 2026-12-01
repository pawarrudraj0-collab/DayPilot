export type BlockStatus = 'planned' | 'in_progress' | 'completed' | 'skipped';

export type TaskPriority = 'low' | 'medium' | 'high';

export interface TimeRange {
  /** Minutes from midnight [0, 1440). */
  startMinute: number;
  /** Minutes from midnight (0, 1440], strictly greater than startMinute. */
  endMinute: number;
}

export interface TimeBlock {
  id: string;
  taskId: string | null;
  title: string;
  dateIso: string;
  range: TimeRange;
  status: BlockStatus;
}

export interface UtcInterval {
  startMs: number;
  endMs: number;
}

export interface SchedulerPreferences {
  timezone: string;
  /** Local wall-clock HH:MM, e.g. "09:00". */
  workStartTime: string;
  /** Local wall-clock HH:MM, e.g. "17:00". */
  workEndTime: string;
  /** Optional local wall-clock HH:MM, e.g. "22:00". Supports overnight ranges. */
  quietHoursStart?: string | null;
  /** Optional local wall-clock HH:MM, e.g. "07:00". Supports overnight ranges. */
  quietHoursEnd?: string | null;
  defaultBufferMinutes: number;
}

export type RecurrenceFrequency = 'daily' | 'weekly';

export interface RecurrenceRuleInput {
  id: string;
  taskId: string;
  title: string;
  estimatedMinutes: number;
  priority: TaskPriority;
  frequency: RecurrenceFrequency;
  /** Repeat every N days/weeks. Defaults to 1. */
  interval?: number;
  /** 0 (Sunday) through 6 (Saturday) in the target timezone, used for weekly rules. */
  daysOfWeek?: number[];
  /** Optional local wall-clock HH:MM preferred start time. */
  preferredStartTime?: string | null;
  /** Inclusive start date/timestamp (YYYY-MM-DD or ISO UTC). */
  validFrom: string;
  /** Inclusive end date/timestamp (YYYY-MM-DD or ISO UTC), or null/undefined if unbounded. */
  validUntil?: string | null;
  createdAt: string;
}

export interface PreferredWindow {
  /** Local wall-clock HH:MM or ISO UTC timestamp. */
  start: string;
  /** Local wall-clock HH:MM or ISO UTC timestamp. */
  end: string;
}

export interface TaskInput {
  id: string;
  title: string;
  estimatedMinutes: number;
  priority: TaskPriority;
  deadlineAt?: string | null;
  preferredWindow?: PreferredWindow | null;
  isFixed?: boolean;
  fixedStartAt?: string | null;
  fixedEndAt?: string | null;
  createdAt: string;
}

export type BlockSource = 'fixed' | 'flexible' | 'recurrence';

export interface ScheduleBlockInput {
  id: string;
  taskId: string | null;
  title: string;
  startAt: string;
  endAt: string;
  status: BlockStatus;
  isLocked: boolean;
  source?: BlockSource;
}

export interface ProposedScheduleBlock {
  id: string;
  taskId: string | null;
  title: string;
  startAt: string;
  endAt: string;
  isLocked: boolean;
  source: BlockSource;
}

export type ConflictReason =
  | 'FIXED_OVERLAP'
  | 'NO_FIT_BEFORE_DEADLINE'
  | 'INSUFFICIENT_FREE_TIME';

export interface ConflictItem {
  taskId: string | null;
  blockId?: string | null;
  title: string;
  reason: ConflictReason;
  message: string;
  conflictingBlockIds?: string[];
}

export type RescheduleTrigger =
  | 'task_added'
  | 'task_updated'
  | 'block_moved'
  | 'overrun'
  | 'manual_replan';

export interface MovedBlockDiff {
  blockId: string;
  taskId: string | null;
  title: string;
  beforeStartAt: string;
  beforeEndAt: string;
  afterStartAt: string;
  afterEndAt: string;
  reason: string;
}

export interface RescheduleProposal {
  trigger: RescheduleTrigger;
  generatedAt: string;
  proposedBlocks: ProposedScheduleBlock[];
  movedDiffs: MovedBlockDiff[];
  conflicts: ConflictItem[];
}

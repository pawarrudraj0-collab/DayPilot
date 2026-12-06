export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'scheduled' | 'completed' | 'cancelled';
export type ScheduleBlockStatus = 'planned' | 'in_progress' | 'completed' | 'skipped';
export type NotificationScheduleStatus = 'pending' | 'scheduled' | 'fired' | 'cancelled';
export type SyncEntityType =
  | 'user_preferences'
  | 'task'
  | 'recurrence_rule'
  | 'schedule_block'
  | 'notification_schedule';
export type SyncOperation = 'create' | 'update' | 'delete';
export type SyncQueueStatus = 'pending' | 'in_flight' | 'acked' | 'failed';

export type AlarmStyle = 'loud_voice' | 'voice_only' | 'gentle_chime';
export type ReminderMode = 'loud_voice' | 'vibration_only';
export type VibrationIntensity = 'low' | 'medium' | 'high';

export interface UserPreferences {
  id: string;
  workStartMinute: number;
  workEndMinute: number;
  defaultBufferMinutes: number;
  timezone: string;
  notificationsEnabled: boolean;
  themeMode: 'light' | 'dark';
  alarmStyle: AlarmStyle;
  reminderMode: ReminderMode;
  vibrationIntensity: VibrationIntensity;
  preReminder5m: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertUserPreferencesInput {
  id?: string;
  workStartMinute?: number;
  workEndMinute?: number;
  defaultBufferMinutes?: number;
  timezone?: string;
  notificationsEnabled?: boolean;
  themeMode?: 'light' | 'dark';
  alarmStyle?: AlarmStyle;
  reminderMode?: ReminderMode;
  vibrationIntensity?: VibrationIntensity;
  preReminder5m?: boolean;
}

export interface RecurrenceRuleRecord {
  id: string;
  rrule: string;
  timezone: string;
  dtstart: string;
  until: string | null;
  count: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateRecurrenceRuleInput {
  id?: string;
  rrule: string;
  timezone?: string;
  dtstart: string;
  until?: string | null;
  count?: number | null;
}

export interface UpdateRecurrenceRuleInput {
  rrule?: string;
  timezone?: string;
  dtstart?: string;
  until?: string | null;
  count?: number | null;
}

export interface TaskRecord {
  id: string;
  title: string;
  notes: string | null;
  estimatedMinutes: number;
  priority: TaskPriority;
  status: TaskStatus;
  dueAt: string | null;
  completedAt: string | null;
  recurrenceRuleId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateTaskInput {
  id?: string;
  title: string;
  notes?: string | null;
  estimatedMinutes: number;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueAt?: string | null;
  recurrenceRuleId?: string | null;
}

export interface UpdateTaskInput {
  title?: string;
  notes?: string | null;
  estimatedMinutes?: number;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueAt?: string | null;
  completedAt?: string | null;
  recurrenceRuleId?: string | null;
}

export interface ScheduleBlockRecord {
  id: string;
  taskId: string | null;
  title: string;
  startAt: string;
  endAt: string;
  status: ScheduleBlockStatus;
  isLocked: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateScheduleBlockInput {
  id?: string;
  taskId?: string | null;
  title: string;
  startAt: string;
  endAt: string;
  status?: ScheduleBlockStatus;
  isLocked?: boolean;
}

export interface UpdateScheduleBlockInput {
  taskId?: string | null;
  title?: string;
  startAt?: string;
  endAt?: string;
  status?: ScheduleBlockStatus;
  isLocked?: boolean;
}

export interface NotificationScheduleRecord {
  id: string;
  scheduleBlockId: string;
  platformNotificationId: string | null;
  triggerAt: string;
  status: NotificationScheduleStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateNotificationScheduleInput {
  id?: string;
  scheduleBlockId: string;
  platformNotificationId?: string | null;
  triggerAt: string;
  status?: NotificationScheduleStatus;
}

export interface UpdateNotificationScheduleInput {
  platformNotificationId?: string | null;
  triggerAt?: string;
  status?: NotificationScheduleStatus;
}

export interface SyncQueueRecord {
  opId: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  payloadJson: string;
  clientVersion: number;
  baseUpdatedAt: string | null;
  status: SyncQueueStatus;
  retryCount: number;
  lastError: string | null;
  nextRetryAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

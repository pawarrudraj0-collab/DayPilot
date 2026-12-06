export const NOTIFICATION_CHANNEL_ID = 'daypilot-reminders';
export const LOUD_ALARM_CHANNEL_ID = 'daypilot-loud-alarm';
export const NOTIFICATION_CATEGORY_ID = 'daypilot-block-actions';

export const NOTIFICATION_ACTION_COMPLETE = 'COMPLETE';
export const NOTIFICATION_ACTION_SNOOZE_15M = 'SNOOZE_15M';

export type NotificationActionId =
  | typeof NOTIFICATION_ACTION_COMPLETE
  | typeof NOTIFICATION_ACTION_SNOOZE_15M;

export interface NotificationCandidate {
  scheduleBlockId: string;
  taskId: string | null;
  title: string;
  triggerAt: string;
  channelId: string;
  isPreReminder?: boolean;
}

export interface ReconciliationSummary {
  scheduledCount: number;
  cancelledCount: number;
  skippedQuietHoursCount: number;
  unchangedCount: number;
}

export interface NotificationPermissionState {
  status: 'granted' | 'denied' | 'undetermined';
  canAskAgain: boolean;
}

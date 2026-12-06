import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  completeTask,
  createNotificationSchedule,
  getDatabase,
  listNotificationSchedulesByBlock,
  updateNotificationSchedule,
  updateScheduleBlock,
} from '@/data/db';

import {
  NOTIFICATION_ACTION_COMPLETE,
  NOTIFICATION_ACTION_SNOOZE_15M,
  NOTIFICATION_CATEGORY_ID,
  NOTIFICATION_CHANNEL_ID,
} from './types';

export interface NotificationActionPayload {
  actionIdentifier: string;
  data: {
    scheduleBlockId?: string;
    taskId?: string | null;
    title?: string;
  };
  db?: SQLiteDatabase;
  nowIso?: string;
}

export async function handleNotificationActionResponse(
  payload: NotificationActionPayload,
): Promise<void> {
  const db = payload.db ?? getDatabase();
  const { actionIdentifier, data } = payload;

  if (actionIdentifier === NOTIFICATION_ACTION_COMPLETE) {
    if (data.taskId) {
      await completeTask(data.taskId, db);
    }
    if (data.scheduleBlockId) {
      await updateScheduleBlock(data.scheduleBlockId, { status: 'completed' }, db);
      const existing = await listNotificationSchedulesByBlock(data.scheduleBlockId, db);
      for (const item of existing) {
        if (item.status === 'pending' || item.status === 'scheduled') {
          if (item.platformNotificationId) {
            await Notifications.cancelScheduledNotificationAsync(item.platformNotificationId);
          }
          await updateNotificationSchedule(item.id, { status: 'fired' }, db);
        }
      }
    }
    return;
  }

  if (actionIdentifier === NOTIFICATION_ACTION_SNOOZE_15M && data.scheduleBlockId) {
    const nowMs = payload.nowIso ? Date.parse(payload.nowIso) : Date.now();
    const snoozeDate = new Date(nowMs + 15 * 60_000);
    const snoozeIso = snoozeDate.toISOString();

    const platformNotificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Snoozed: ${data.title ?? 'Scheduled block'}`,
        body: '15-minute reminder snooze ended.',
        categoryIdentifier: NOTIFICATION_CATEGORY_ID,
        data: {
          scheduleBlockId: data.scheduleBlockId,
          taskId: data.taskId ?? null,
          title: data.title ?? 'Scheduled block',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: snoozeDate,
        channelId: NOTIFICATION_CHANNEL_ID,
      },
    });

    await createNotificationSchedule(
      {
        scheduleBlockId: data.scheduleBlockId,
        platformNotificationId,
        triggerAt: snoozeIso,
        status: 'scheduled',
      },
      db,
    );
  }
}

export interface OpenedNotificationBlock {
  scheduleBlockId?: string;
  taskId?: string | null;
  title: string;
}

export function registerNotificationResponseListener(
  onActionHandled?: () => Promise<void> | void,
  onOpenBlockReminder?: (block: OpenedNotificationBlock) => void,
): () => void {
  try {
    if (typeof Notifications.addNotificationResponseReceivedListener !== 'function') {
      return () => {};
    }

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const rawData = response.notification.request.content.data as
        | { scheduleBlockId?: string; taskId?: string | null; title?: string }
        | undefined;

      const defaultId =
        Notifications.DEFAULT_ACTION_IDENTIFIER ?? 'expo.modules.notifications.actions.DEFAULT';
      if (
        onOpenBlockReminder &&
        (response.actionIdentifier === defaultId || !response.actionIdentifier) &&
        rawData?.title
      ) {
        onOpenBlockReminder({
          scheduleBlockId: rawData.scheduleBlockId,
          taskId: rawData.taskId ?? null,
          title: rawData.title,
        });
      }

      void handleNotificationActionResponse({
        actionIdentifier: response.actionIdentifier,
        data: rawData ?? {},
      }).then(() => onActionHandled?.());
    });

    return () => {
      subscription.remove();
    };
  } catch {
    return () => {};
  }
}

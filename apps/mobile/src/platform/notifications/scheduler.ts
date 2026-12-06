import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  createNotificationSchedule,
  getDatabase,
  listActiveNotificationSchedules,
  listScheduleBlocks,
  updateNotificationSchedule,
  type ReminderMode,
  type ScheduleBlockRecord,
} from '@/data/db';

import {
  LOUD_ALARM_CHANNEL_ID,
  NOTIFICATION_CATEGORY_ID,
  NOTIFICATION_CHANNEL_ID,
  type NotificationCandidate,
  type ReconciliationSummary,
} from './types';

const HOURS_48_MS = 48 * 60 * 60 * 1000;

function parseHhMmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function getLocalMinutesOfDay(utcIso: string, timezone: string): number {
  const ms = Date.parse(utcIso);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid UTC timestamp: "${utcIso}"`);
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  });

  const parts = formatter.formatToParts(new Date(ms));
  let hour = 0;
  let minute = 0;
  for (const part of parts) {
    if (part.type === 'hour') hour = Number(part.value);
    if (part.type === 'minute') minute = Number(part.value);
  }
  return hour * 60 + minute;
}

export function isWithinQuietHours(
  utcIso: string,
  quietStart: string | null | undefined,
  quietEnd: string | null | undefined,
  timezone: string,
): boolean {
  if (!quietStart || !quietEnd) {
    return false;
  }

  const startMin = parseHhMmToMinutes(quietStart);
  const endMin = parseHhMmToMinutes(quietEnd);
  if (startMin === endMin) {
    return false;
  }

  const localMin = getLocalMinutesOfDay(utcIso, timezone);

  if (startMin < endMin) {
    return localMin >= startMin && localMin < endMin;
  }

  // Overnight window (e.g. 22:00 -> 07:00)
  return localMin >= startMin || localMin < endMin;
}

export interface SelectCandidatesOptions {
  nowIso?: string;
  quietStart?: string | null;
  quietEnd?: string | null;
  timezone?: string;
  preReminder5m?: boolean;
}

const PRE_REMINDER_LEAD_MS = 5 * 60_000;

export function selectUpcoming48hCandidates(
  blocks: ScheduleBlockRecord[],
  options: SelectCandidatesOptions = {},
): { candidates: NotificationCandidate[]; skippedQuietHoursCount: number } {
  const nowMs = options.nowIso ? Date.parse(options.nowIso) : Date.now();
  const horizonMs = nowMs + HOURS_48_MS;
  const timezone = options.timezone ?? 'UTC';
  const includePreReminder = options.preReminder5m ?? false;

  const candidates: NotificationCandidate[] = [];
  let skippedQuietHoursCount = 0;

  const sortedBlocks = blocks
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  for (const block of sortedBlocks) {
    if (block.deletedAt !== null || block.status !== 'planned') {
      continue;
    }

    const triggerMs = Date.parse(block.startAt);
    if (Number.isNaN(triggerMs) || triggerMs <= nowMs || triggerMs > horizonMs) {
      continue;
    }

    if (isWithinQuietHours(block.startAt, options.quietStart, options.quietEnd, timezone)) {
      skippedQuietHoursCount += 1;
      continue;
    }

    if (includePreReminder) {
      const preMs = triggerMs - PRE_REMINDER_LEAD_MS;
      if (preMs > nowMs && preMs <= horizonMs) {
        const preIso = new Date(preMs).toISOString();
        if (!isWithinQuietHours(preIso, options.quietStart, options.quietEnd, timezone)) {
          candidates.push({
            scheduleBlockId: block.id,
            taskId: block.taskId,
            title: block.title,
            triggerAt: preIso,
            channelId: NOTIFICATION_CHANNEL_ID,
            isPreReminder: true,
          });
        }
      }
    }

    candidates.push({
      scheduleBlockId: block.id,
      taskId: block.taskId,
      title: block.title,
      triggerAt: block.startAt,
      channelId: NOTIFICATION_CHANNEL_ID,
      isPreReminder: false,
    });
  }

  return { candidates, skippedQuietHoursCount };
}

export interface ReconcileNotificationsOptions {
  db?: SQLiteDatabase;
  nowIso?: string;
  notificationsEnabled?: boolean;
  quietStart?: string | null;
  quietEnd?: string | null;
  timezone?: string;
  preReminder5m?: boolean;
  reminderMode?: ReminderMode;
}

export async function reconcileNotifications(
  options: ReconcileNotificationsOptions = {},
): Promise<ReconciliationSummary> {
  const db = options.db ?? getDatabase();
  const notificationsEnabled = options.notificationsEnabled ?? true;

  const [blocks, activeSchedules] = await Promise.all([
    listScheduleBlocks(db),
    listActiveNotificationSchedules(db),
  ]);

  let cancelledCount = 0;
  let scheduledCount = 0;
  let unchangedCount = 0;

  if (!notificationsEnabled) {
    for (const existing of activeSchedules) {
      if (existing.platformNotificationId) {
        await Notifications.cancelScheduledNotificationAsync(existing.platformNotificationId);
      }
      await updateNotificationSchedule(existing.id, { status: 'cancelled' }, db);
      cancelledCount += 1;
    }

    return {
      scheduledCount: 0,
      cancelledCount,
      skippedQuietHoursCount: 0,
      unchangedCount: 0,
    };
  }

  const { candidates, skippedQuietHoursCount } = selectUpcoming48hCandidates(blocks, {
    nowIso: options.nowIso,
    quietStart: options.quietStart,
    quietEnd: options.quietEnd,
    timezone: options.timezone,
    preReminder5m: options.preReminder5m,
  });

  const candidateByKey = new Map(
    candidates.map((c) => [`${c.scheduleBlockId}@${c.triggerAt}`, c]),
  );
  const matchedKeys = new Set<string>();

  for (const existing of activeSchedules) {
    const key = `${existing.scheduleBlockId}@${existing.triggerAt}`;
    const matchingCandidate = candidateByKey.get(key);
    if (matchingCandidate && !matchedKeys.has(key)) {
      matchedKeys.add(key);
      unchangedCount += 1;
      continue;
    }

    if (existing.platformNotificationId) {
      try {
        await Notifications.cancelScheduledNotificationAsync(existing.platformNotificationId);
      } catch {
        // Ignore platform cancel errors on unsupported runtimes
      }
    }
    await updateNotificationSchedule(existing.id, { status: 'cancelled' }, db);
    cancelledCount += 1;
  }

  for (const candidate of candidates) {
    const key = `${candidate.scheduleBlockId}@${candidate.triggerAt}`;
    if (matchedKeys.has(key)) {
      continue;
    }

    let platformNotificationId: string | null = null;
    try {
      if (typeof Notifications.scheduleNotificationAsync === 'function') {
        const isVibrationOnly = options.reminderMode === 'vibration_only';
        platformNotificationId = await Notifications.scheduleNotificationAsync({
          content: {
            title: candidate.isPreReminder
              ? `Starting in 5 min: ${candidate.title}`
              : `Upcoming: ${candidate.title}`,
            body: candidate.isPreReminder
              ? 'Get ready — scheduled block starts in 5 minutes.'
              : 'Scheduled block is starting now.',
            sound: isVibrationOnly ? undefined : 'default',
            priority: Notifications.AndroidNotificationPriority?.MAX ?? 'max',
            vibrate: [0, 500, 250, 500],
            categoryIdentifier: NOTIFICATION_CATEGORY_ID,
            data: {
              scheduleBlockId: candidate.scheduleBlockId,
              taskId: candidate.taskId,
              title: candidate.title,
              isPreReminder: Boolean(candidate.isPreReminder),
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(candidate.triggerAt),
            channelId: LOUD_ALARM_CHANNEL_ID || candidate.channelId,
          },
        });
      }
    } catch {
      platformNotificationId = null;
    }

    await createNotificationSchedule(
      {
        scheduleBlockId: candidate.scheduleBlockId,
        platformNotificationId,
        triggerAt: candidate.triggerAt,
        status: 'scheduled',
      },
      db,
    );

    scheduledCount += 1;
  }

  return {
    scheduledCount,
    cancelledCount,
    skippedQuietHoursCount,
    unchangedCount,
  };
}

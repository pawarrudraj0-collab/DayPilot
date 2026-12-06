import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from './database';
import { enqueueSyncOperation } from './outbox';
import type {
  AlarmStyle,
  ReminderMode,
  UpsertUserPreferencesInput,
  UserPreferences,
  VibrationIntensity,
} from './types';
import { nowUtcIso } from './utils';

const DEFAULT_PREFERENCES_ID = 'default';

interface UserPreferencesRow {
  id: string;
  work_start_minute: number;
  work_end_minute: number;
  default_buffer_minutes: number;
  timezone: string;
  notifications_enabled: number;
  theme_mode: 'light' | 'dark';
  alarm_style: AlarmStyle;
  reminder_mode?: ReminderMode;
  vibration_intensity?: VibrationIntensity;
  pre_reminder_5m?: number;
  version: number;
  created_at: string;
  updated_at: string;
}

function mapAlarmStyle(raw: string | undefined): AlarmStyle {
  if (raw === 'voice_only' || raw === 'gentle_chime') {
    return raw;
  }
  return 'loud_voice';
}

function mapReminderMode(raw: string | undefined): ReminderMode {
  return raw === 'vibration_only' ? 'vibration_only' : 'loud_voice';
}

function mapVibrationIntensity(raw: string | undefined): VibrationIntensity {
  if (raw === 'low' || raw === 'high') {
    return raw;
  }
  return 'medium';
}

function mapPreferencesRow(row: UserPreferencesRow): UserPreferences {
  return {
    id: row.id,
    workStartMinute: row.work_start_minute,
    workEndMinute: row.work_end_minute,
    defaultBufferMinutes: row.default_buffer_minutes,
    timezone: row.timezone,
    notificationsEnabled: row.notifications_enabled === 1,
    themeMode: row.theme_mode === 'dark' ? 'dark' : 'light',
    alarmStyle: mapAlarmStyle(row.alarm_style),
    reminderMode: mapReminderMode(row.reminder_mode),
    vibrationIntensity: mapVibrationIntensity(row.vibration_intensity),
    preReminder5m: row.pre_reminder_5m === undefined ? true : row.pre_reminder_5m === 1,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getUserPreferences(
  id: string = DEFAULT_PREFERENCES_ID,
  db: SQLiteDatabase = getDatabase(),
): Promise<UserPreferences | null> {
  const row = await db.getFirstAsync<UserPreferencesRow>(
    'SELECT * FROM user_preferences WHERE id = ?',
    [id],
  );
  return row ? mapPreferencesRow(row) : null;
}

export async function upsertUserPreferences(
  input: UpsertUserPreferencesInput,
  db: SQLiteDatabase = getDatabase(),
): Promise<UserPreferences> {
  const id = input.id ?? DEFAULT_PREFERENCES_ID;
  let saved!: UserPreferences;

  await db.withTransactionAsync(async () => {
    const existing = await getUserPreferences(id, db);
    const now = nowUtcIso();

    if (!existing) {
      const record: UserPreferences = {
        id,
        workStartMinute: input.workStartMinute ?? 540,
        workEndMinute: input.workEndMinute ?? 1020,
        defaultBufferMinutes: input.defaultBufferMinutes ?? 10,
        timezone: input.timezone ?? 'UTC',
        notificationsEnabled: input.notificationsEnabled ?? true,
        themeMode: input.themeMode ?? 'light',
        alarmStyle: input.alarmStyle ?? 'loud_voice',
        reminderMode: input.reminderMode ?? 'loud_voice',
        vibrationIntensity: input.vibrationIntensity ?? 'medium',
        preReminder5m: input.preReminder5m ?? true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      await db.runAsync(
        `INSERT INTO user_preferences (
          id, work_start_minute, work_end_minute, default_buffer_minutes,
          timezone, notifications_enabled, theme_mode, alarm_style,
          reminder_mode, vibration_intensity, pre_reminder_5m,
          version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.workStartMinute,
          record.workEndMinute,
          record.defaultBufferMinutes,
          record.timezone,
          record.notificationsEnabled ? 1 : 0,
          record.themeMode,
          record.alarmStyle,
          record.reminderMode,
          record.vibrationIntensity,
          record.preReminder5m ? 1 : 0,
          record.version,
          record.createdAt,
          record.updatedAt,
        ],
      );

      await enqueueSyncOperation(db, {
        entityType: 'user_preferences',
        entityId: record.id,
        operation: 'create',
        payload: record,
        clientVersion: record.version,
        baseUpdatedAt: null,
        timestamp: now,
      });

      saved = record;
    } else {
      const record: UserPreferences = {
        id: existing.id,
        workStartMinute: input.workStartMinute ?? existing.workStartMinute,
        workEndMinute: input.workEndMinute ?? existing.workEndMinute,
        defaultBufferMinutes: input.defaultBufferMinutes ?? existing.defaultBufferMinutes,
        timezone: input.timezone ?? existing.timezone,
        notificationsEnabled: input.notificationsEnabled ?? existing.notificationsEnabled,
        themeMode: input.themeMode ?? existing.themeMode,
        alarmStyle: input.alarmStyle ?? existing.alarmStyle,
        reminderMode: input.reminderMode ?? existing.reminderMode,
        vibrationIntensity: input.vibrationIntensity ?? existing.vibrationIntensity,
        preReminder5m: input.preReminder5m ?? existing.preReminder5m,
        version: existing.version + 1,
        createdAt: existing.createdAt,
        updatedAt: now,
      };

      await db.runAsync(
        `UPDATE user_preferences
         SET work_start_minute = ?, work_end_minute = ?, default_buffer_minutes = ?,
             timezone = ?, notifications_enabled = ?, theme_mode = ?, alarm_style = ?,
             reminder_mode = ?, vibration_intensity = ?, pre_reminder_5m = ?,
             version = ?, updated_at = ?
         WHERE id = ?`,
        [
          record.workStartMinute,
          record.workEndMinute,
          record.defaultBufferMinutes,
          record.timezone,
          record.notificationsEnabled ? 1 : 0,
          record.themeMode,
          record.alarmStyle,
          record.reminderMode,
          record.vibrationIntensity,
          record.preReminder5m ? 1 : 0,
          record.version,
          record.updatedAt,
          record.id,
        ],
      );

      await enqueueSyncOperation(db, {
        entityType: 'user_preferences',
        entityId: record.id,
        operation: 'update',
        payload: record,
        clientVersion: record.version,
        baseUpdatedAt: existing.updatedAt,
        timestamp: now,
      });

      saved = record;
    }
  });

  return saved;
}

import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';

import type { AlarmStyle, ReminderMode, VibrationIntensity } from '@/data/db';
import { createZodResolver } from '@/features/shared/zodValidation';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';
import type { SyncConflictRecord, SyncStatus } from '@/data/sync';
import {
  getAndroidBatteryOptimizationGuidance,
  getNotificationRuntimeMode,
  type NotificationPermissionState,
} from '@/platform/notifications';

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const preferencesSchema = z.object({
  wakeTime: z.string().regex(HHMM_REGEX, 'Use HH:MM format'),
  sleepTime: z.string().regex(HHMM_REGEX, 'Use HH:MM format'),
  quietStart: z.string().regex(HHMM_REGEX, 'Use HH:MM format'),
  quietEnd: z.string().regex(HHMM_REGEX, 'Use HH:MM format'),
  defaultBufferMinutes: z.coerce.number().int().min(0).max(120),
  timezone: z.string().min(1, 'Timezone is required'),
});

type PreferencesFormValues = z.infer<typeof preferencesSchema>;

export interface PreferencesFormProps {
  initialValues: PreferencesFormValues;
  isSaving?: boolean;
  error?: string | null;
  notificationPermission?: NotificationPermissionState | null;
  onRequestNotificationPermission?: () => Promise<void>;
  syncStatus?: SyncStatus;
  lastSyncedAt?: string | null;
  syncConflicts?: SyncConflictRecord[];
  apiTargetUrl?: string;
  apiConnectionStatus?: string | null;
  themeMode?: ThemeMode;
  alarmStyle?: AlarmStyle;
  reminderMode?: ReminderMode;
  vibrationIntensity?: VibrationIntensity;
  preReminder5m?: boolean;
  authMode?: 'pending' | 'authenticated' | 'offline';
  authEmail?: string | null;
  onToggleTheme?: () => void;
  onChangeAlarmStyle?: (style: AlarmStyle) => void;
  onChangeReminderMode?: (mode: ReminderMode) => void;
  onChangeVibrationIntensity?: (intensity: VibrationIntensity) => void;
  onTogglePreReminder5m?: (enabled: boolean) => void;
  onTestLoudReminder?: () => void;
  onSignOut?: () => void;
  onCheckApiHealth?: () => Promise<void>;
  onSyncNow?: () => Promise<void>;
  onAcknowledgeConflict?: (entityType: string, entityId: string) => void;
  onClearConflicts?: () => void;
  onSave: (values: PreferencesFormValues) => Promise<void>;
}

export function PreferencesForm({
  initialValues,
  isSaving = false,
  error = null,
  notificationPermission = null,
  onRequestNotificationPermission,
  syncStatus = 'idle',
  lastSyncedAt = null,
  syncConflicts = [],
  apiTargetUrl,
  apiConnectionStatus = null,
  themeMode = 'light',
  alarmStyle = 'loud_voice',
  reminderMode = 'loud_voice',
  vibrationIntensity = 'medium',
  preReminder5m = true,
  authMode = 'offline',
  authEmail = null,
  onToggleTheme,
  onChangeAlarmStyle,
  onChangeReminderMode,
  onChangeVibrationIntensity,
  onTogglePreReminder5m,
  onTestLoudReminder,
  onSignOut,
  onCheckApiHealth,
  onSyncNow,
  onAcknowledgeConflict,
  onClearConflicts,
  onSave,
}: PreferencesFormProps) {
  const palette = getThemePalette(themeMode);
  const batteryGuidance = getAndroidBatteryOptimizationGuidance();
  const notificationRuntimeMode = getNotificationRuntimeMode();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PreferencesFormValues>({
    resolver: createZodResolver(preferencesSchema),
    defaultValues: initialValues,
  });

  useEffect(() => {
    reset(initialValues);
  }, [initialValues, reset]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

      <View style={styles.row}>
        <View style={styles.half}>
          <Text style={styles.label}>Wake Time</Text>
          <Controller
            control={control}
            name="wakeTime"
            render={({ field: { onChange, value } }) => (
              <TextInput style={styles.input} value={value} onChangeText={onChange} />
            )}
          />
          {errors.wakeTime ? <Text style={styles.fieldError}>{errors.wakeTime.message}</Text> : null}
        </View>
        <View style={styles.half}>
          <Text style={styles.label}>Sleep Time</Text>
          <Controller
            control={control}
            name="sleepTime"
            render={({ field: { onChange, value } }) => (
              <TextInput style={styles.input} value={value} onChangeText={onChange} />
            )}
          />
          {errors.sleepTime ? (
            <Text style={styles.fieldError}>{errors.sleepTime.message}</Text>
          ) : null}
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.half}>
          <Text style={styles.label}>Quiet Start</Text>
          <Controller
            control={control}
            name="quietStart"
            render={({ field: { onChange, value } }) => (
              <TextInput style={styles.input} value={value} onChangeText={onChange} />
            )}
          />
        </View>
        <View style={styles.half}>
          <Text style={styles.label}>Quiet End</Text>
          <Controller
            control={control}
            name="quietEnd"
            render={({ field: { onChange, value } }) => (
              <TextInput style={styles.input} value={value} onChangeText={onChange} />
            )}
          />
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.half}>
          <Text style={styles.label}>Default Buffer (min)</Text>
          <Controller
            control={control}
            name="defaultBufferMinutes"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={String(value)}
                onChangeText={onChange}
                keyboardType="numeric"
              />
            )}
          />
        </View>
        <View style={styles.half}>
          <Text style={styles.label}>Timezone</Text>
          <Controller
            control={control}
            name="timezone"
            render={({ field: { onChange, value } }) => (
              <TextInput style={styles.input} value={value} onChangeText={onChange} />
            )}
          />
        </View>
      </View>

      <Pressable
        testID="btn-save-preferences"
        style={[styles.saveButton, isSaving && styles.disabled]}
        onPress={() => void handleSubmit(onSave)()}
        disabled={isSaving}
      >
        <Text style={styles.saveText}>{isSaving ? 'Saving...' : 'Save Preferences'}</Text>
      </Pressable>

      <View
        style={[
          styles.notificationCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.sectionHeading, { color: palette.text }]}>Appearance</Text>
        <Text style={[styles.permissionStatus, { color: palette.textMuted }]}>
          Theme: {themeMode === 'dark' ? 'Dark (Black)' : 'Light (White)'}
        </Text>
        {onToggleTheme ? (
          <Pressable
            testID="btn-settings-toggle-theme"
            style={[styles.permissionButton, { backgroundColor: palette.accent }]}
            onPress={onToggleTheme}
          >
            <Text style={styles.permissionButtonText}>
              Switch to {themeMode === 'dark' ? 'Light (White)' : 'Dark (Black)'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View
        style={[
          styles.notificationCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.sectionHeading, { color: palette.text }]}>
          Android Notifications &amp; Reliability
        </Text>
        <Text
          testID="notification-runtime-mode"
          style={[styles.guidanceText, { color: palette.text, fontWeight: '600' }]}
        >
          Runtime Mode: {notificationRuntimeMode.modeLabel}
        </Text>
        <Text style={[styles.guidanceText, { color: palette.textMuted }]}>
          {notificationRuntimeMode.description}
        </Text>
        <Text style={[styles.permissionStatus, { color: palette.textMuted }]}>
          Permission Status: {notificationPermission?.status ?? 'undetermined'}
        </Text>
        {notificationPermission?.status !== 'granted' && onRequestNotificationPermission ? (
          <Pressable
            testID="btn-request-notification-permission"
            style={styles.permissionButton}
            onPress={() => void onRequestNotificationPermission()}
          >
            <Text style={styles.permissionButtonText}>Enable Notifications</Text>
          </Pressable>
        ) : null}
        {onTestLoudReminder ? (
          <Pressable
            testID="btn-test-loud-reminder"
            style={[styles.permissionButton, { backgroundColor: palette.accent }]}
            onPress={onTestLoudReminder}
          >
            <Text style={styles.permissionButtonText}>Test Loud Reminder &amp; Voice</Text>
          </Pressable>
        ) : null}
        {onChangeAlarmStyle ? (
          <View style={styles.alarmStyleRow}>
            {(
              [
                { id: 'loud_voice', label: 'Loud + Voice' },
                { id: 'voice_only', label: 'Voice Only' },
                { id: 'gentle_chime', label: 'Gentle Chime' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                testID={`btn-alarm-style-${opt.id}`}
                style={[
                  styles.alarmChip,
                  { borderColor: palette.border, backgroundColor: palette.surface },
                  alarmStyle === opt.id && {
                    backgroundColor: palette.accent,
                    borderColor: palette.accent,
                  },
                ]}
                onPress={() => onChangeAlarmStyle(opt.id)}
              >
                <Text
                  style={[
                    styles.alarmChipText,
                    { color: alarmStyle === opt.id ? palette.accentText : palette.text },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Text
          testID="settings-active-reminder-mode"
          style={[styles.guidanceText, { color: palette.text, fontWeight: '600' }]}
        >
          Active Alert Mode:{' '}
          {reminderMode === 'vibration_only'
            ? `Vibration Only (${vibrationIntensity.toUpperCase()})`
            : 'Loud Reminder (Voice + Alarm)'}
        </Text>

        {onChangeReminderMode ? (
          <View style={styles.alarmStyleRow}>
            {(
              [
                { id: 'loud_voice', label: 'Loud Reminder' },
                { id: 'vibration_only', label: 'Vibration Only' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                testID={`btn-reminder-mode-${opt.id}`}
                style={[
                  styles.alarmChip,
                  { borderColor: palette.border, backgroundColor: palette.surface },
                  reminderMode === opt.id && {
                    backgroundColor: palette.accent,
                    borderColor: palette.accent,
                  },
                ]}
                onPress={() => onChangeReminderMode(opt.id)}
              >
                <Text
                  style={[
                    styles.alarmChipText,
                    { color: reminderMode === opt.id ? palette.accentText : palette.text },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {onChangeVibrationIntensity ? (
          <View style={styles.alarmStyleRow}>
            {(
              [
                { id: 'low', label: 'Vib: Low' },
                { id: 'medium', label: 'Vib: Medium' },
                { id: 'high', label: 'Vib: High' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                testID={`btn-vibration-${opt.id}`}
                style={[
                  styles.alarmChip,
                  { borderColor: palette.border, backgroundColor: palette.surface },
                  vibrationIntensity === opt.id && {
                    backgroundColor: palette.accent,
                    borderColor: palette.accent,
                  },
                ]}
                onPress={() => onChangeVibrationIntensity(opt.id)}
              >
                <Text
                  style={[
                    styles.alarmChipText,
                    { color: vibrationIntensity === opt.id ? palette.accentText : palette.text },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {onTogglePreReminder5m ? (
          <Pressable
            testID="btn-toggle-pre-reminder-5m"
            style={[
              styles.alarmChip,
              {
                borderColor: preReminder5m ? palette.accent : palette.border,
                backgroundColor: preReminder5m ? palette.accent : palette.surface,
              },
            ]}
            onPress={() => onTogglePreReminder5m(!preReminder5m)}
          >
            <Text
              style={[
                styles.alarmChipText,
                { color: preReminder5m ? palette.accentText : palette.text },
              ]}
            >
              5-Min Advance Heads-Up: {preReminder5m ? 'On' : 'Off'}
            </Text>
          </Pressable>
        ) : null}
        {batteryGuidance.map((tip, index) => (
          <Text key={index} style={[styles.guidanceText, { color: palette.textMuted }]}>
            • {tip}
          </Text>
        ))}
      </View>

      <View
        style={[
          styles.notificationCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.sectionHeading, { color: palette.text }]}>Cloud Sync &amp; API</Text>
        {apiTargetUrl ? (
          <Text style={[styles.guidanceText, { color: palette.textMuted }]}>
            API Target: {apiTargetUrl}
          </Text>
        ) : null}
        {apiConnectionStatus ? (
          <Text style={[styles.guidanceText, { color: palette.textMuted }]}>
            API Health: {apiConnectionStatus}
          </Text>
        ) : null}
        {onCheckApiHealth ? (
          <Pressable
            testID="btn-check-api-health"
            style={styles.permissionButton}
            onPress={() => void onCheckApiHealth()}
          >
            <Text style={styles.permissionButtonText}>Test API Connection</Text>
          </Pressable>
        ) : null}
        <Text style={[styles.permissionStatus, { color: palette.textMuted }]}>
          Status: {syncStatus} {lastSyncedAt ? `• Last synced: ${lastSyncedAt}` : ''}
        </Text>
        <Text testID="sync-conflict-count" style={[styles.guidanceText, { color: palette.textMuted }]}>
          Conflicts: {syncConflicts.length}
        </Text>
        {syncConflicts.map((conflict, idx) => (
          <View key={`${conflict.entityType}-${conflict.entityId}-${idx}`} style={styles.conflictItemRow}>
            <Text style={styles.guidanceText}>
              {conflict.entityType} ({conflict.entityId}) — {conflict.reason} (server v
              {conflict.serverVersion})
            </Text>
            {onAcknowledgeConflict ? (
              <Pressable
                testID={`btn-ack-conflict-${conflict.entityId}`}
                onPress={() => onAcknowledgeConflict(conflict.entityType, conflict.entityId)}
              >
                <Text style={styles.ackLink}>Acknowledge</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
        {syncConflicts.length > 0 && onClearConflicts ? (
          <Pressable testID="btn-clear-conflicts" onPress={onClearConflicts}>
            <Text style={styles.ackLink}>Clear All Conflicts</Text>
          </Pressable>
        ) : null}
        {onSyncNow ? (
          <Pressable
            testID="btn-sync-now"
            style={[styles.permissionButton, syncStatus === 'syncing' && styles.disabled]}
            onPress={() => void onSyncNow()}
            disabled={syncStatus === 'syncing'}
          >
            <Text style={styles.permissionButtonText}>
              {syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View
        style={[
          styles.notificationCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.sectionHeading, { color: palette.text }]}>Account</Text>
        <Text style={[styles.guidanceText, { color: palette.textMuted }]}>
          {authMode === 'authenticated'
            ? `Signed in as ${authEmail ?? 'user'}`
            : 'Using Offline / Local Mode'}
        </Text>
        {onSignOut ? (
          <Pressable
            testID="btn-sign-out"
            style={styles.permissionButton}
            onPress={onSignOut}
          >
            <Text style={styles.permissionButtonText}>
              {authMode === 'authenticated' ? 'Sign Out' : 'Sign In / Create Account'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    gap: 14,
  },
  errorBanner: {
    backgroundColor: '#fee2e2',
    color: '#991b1b',
    padding: 12,
    borderRadius: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  half: {
    flex: 1,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0f172a',
  },
  fieldError: {
    color: '#dc2626',
    fontSize: 12,
    marginTop: 4,
  },
  saveButton: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  disabled: {
    opacity: 0.6,
  },
  saveText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  notificationCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 14,
    gap: 8,
    marginTop: 8,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  permissionStatus: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  permissionButton: {
    backgroundColor: '#0f172a',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  permissionButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  guidanceText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
  },
  conflictItemRow: {
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 8,
    gap: 4,
  },
  ackLink: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563eb',
  },
  alarmStyleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  alarmChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  alarmChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
});

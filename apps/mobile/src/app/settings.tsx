import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PreferencesForm } from '@/features/settings/PreferencesForm';
import { getThemePalette } from '@/features/shared/theme';
import { checkApiHealth, resolveApiBaseUrl } from '@/data/sync';
import {
  getNotificationPermissionStatus,
  requestNotificationPermissions,
  type NotificationPermissionState,
} from '@/platform/notifications';
import { minutesToHhmm, useRoutineStore } from '@/state/routineStore';

export default function SettingsScreen() {
  const router = useRouter();
  const {
    isLoading,
    error,
    preferences,
    quietStart,
    quietEnd,
    syncStatus,
    lastSyncedAt,
    syncConflicts,
    themeMode,
    alarmStyle,
    reminderMode,
    vibrationIntensity,
    preReminder5m,
    authMode,
    authEmail,
    loadRoutine,
    updatePreferences,
    syncNow,
    acknowledgeSyncConflict,
    clearSyncConflicts,
    toggleThemeMode,
    setAlarmStyle,
    setReminderMode,
    setVibrationIntensity,
    setPreReminder5m,
    triggerTestLoudReminder,
    signOut,
  } = useRoutineStore();
  const palette = getThemePalette(themeMode);

  const [permission, setPermission] = useState<NotificationPermissionState | null>(null);
  const [apiConnectionStatus, setApiConnectionStatus] = useState<string | null>(null);
  const apiTargetUrl = resolveApiBaseUrl();

  useEffect(() => {
    void loadRoutine();
    void getNotificationPermissionStatus().then(setPermission);
  }, [loadRoutine]);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.surface }]}>
      <View style={styles.header}>
        <Text style={[styles.heading, { color: palette.text }]}>Settings</Text>
        <Pressable style={styles.onboardingLink} onPress={() => router.push('/onboarding')}>
          <Text style={styles.onboardingLinkText}>Run Onboarding</Text>
        </Pressable>
      </View>

      {isLoading && !preferences ? (
        <ActivityIndicator size="large" color="#2563eb" style={styles.loader} />
      ) : (
        <PreferencesForm
          initialValues={{
            wakeTime: preferences ? minutesToHhmm(preferences.workStartMinute) : '08:00',
            sleepTime: preferences ? minutesToHhmm(preferences.workEndMinute) : '22:00',
            quietStart,
            quietEnd,
            defaultBufferMinutes: preferences?.defaultBufferMinutes ?? 10,
            timezone: preferences?.timezone ?? 'UTC',
          }}
          isSaving={isLoading}
          error={error}
          notificationPermission={permission}
          onRequestNotificationPermission={async () => {
            const next = await requestNotificationPermissions();
            setPermission(next);
          }}
          syncStatus={syncStatus}
          lastSyncedAt={lastSyncedAt}
          syncConflicts={syncConflicts}
          apiTargetUrl={apiTargetUrl}
          apiConnectionStatus={apiConnectionStatus}
          themeMode={themeMode}
          alarmStyle={alarmStyle}
          reminderMode={reminderMode}
          vibrationIntensity={vibrationIntensity}
          preReminder5m={preReminder5m}
          authMode={authMode}
          authEmail={authEmail}
          onToggleTheme={() => void toggleThemeMode()}
          onChangeAlarmStyle={(style) => void setAlarmStyle(style)}
          onChangeReminderMode={(mode) => void setReminderMode(mode)}
          onChangeVibrationIntensity={(intensity) => void setVibrationIntensity(intensity)}
          onTogglePreReminder5m={(enabled) => void setPreReminder5m(enabled)}
          onTestLoudReminder={triggerTestLoudReminder}
          onSignOut={() => void signOut()}
          onCheckApiHealth={async () => {
            const res = await checkApiHealth(apiTargetUrl);
            setApiConnectionStatus(res.statusText);
          }}
          onSyncNow={() => syncNow()}
          onAcknowledgeConflict={acknowledgeSyncConflict}
          onClearConflicts={clearSyncConflicts}
          onSave={updatePreferences}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  heading: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
  },
  onboardingLink: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  onboardingLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
  },
  loader: {
    marginTop: 40,
  },
});

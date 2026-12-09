import { Tabs } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import {
  getAccessToken,
  getAuthenticatedUserId,
  processWebAuthRedirectIfPresent,
  subscribeRealtimeSync,
} from '@/data/sync';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { IntroSplash } from '@/features/auth/IntroSplash';
import { SpeakMyDayModal } from '@/features/assistant/SpeakMyDayModal';
import { TabIcon } from '@/features/shared/TabIcon';
import { getThemePalette } from '@/features/shared/theme';
import {
  BedtimeCheckInModal,
  getTomorrowDateIso,
  toLocalDateString,
} from '@/features/timeline/BedtimeCheckInModal';
import { LoudReminderModal } from '@/features/timeline/LoudReminderModal';
import {
  initializeNotificationPlatform,
  registerExpoPushTokenIfSupported,
  registerNotificationResponseListener,
  triggerLoudAlertEffects,
} from '@/platform/notifications';
import { useRoutineStore } from '@/state/routineStore';

export default function RootLayout() {
  const {
    loadRoutine,
    themeMode,
    toggleThemeMode,
    authMode,
    authInfoMessage,
    isLoading,
    error,
    signIn,
    signUp,
    continueOffline,
    activeReminderBlock,
    activeReminderIsPre5m,
    reminderMode,
    vibrationIntensity,
    checkDueReminders,
    dismissActiveReminder,
    completeTaskAndBlock,
    requestSlipBlock,
    syncNow,
    preferences,
    blocks,
    saveTask,
    bedtimeCheckInVisible,
    speakTomorrowVisible,
    speakTomorrowContext,
    checkBedtimePrompt,
    dismissBedtimeCheckIn,
    openSpeakTomorrowWithChanges,
    closeSpeakTomorrow,
    cloneRoutineToTomorrow,
  } = useRoutineStore();

  const [introDone, setIntroDone] = useState(false);
  const palette = getThemePalette(themeMode);

  useEffect(() => {
    void loadRoutine();
    void processWebAuthRedirectIfPresent().then(({ authenticated, email }) => {
      if (authenticated) {
        useRoutineStore.setState({
          authMode: 'authenticated',
          authEmail: email,
          authInfoMessage: null,
          error: null,
        });
      }
    });
    void initializeNotificationPlatform();
    const unsubscribe = registerNotificationResponseListener(
      () => loadRoutine(),
      (opened) => {
        const state = useRoutineStore.getState();
        const existing = opened.scheduleBlockId
          ? state.blocks.find((b) => b.id === opened.scheduleBlockId)
          : undefined;
        const nowIso = new Date().toISOString();
        const block = existing ?? {
          id: opened.scheduleBlockId ?? `notif-${Date.now()}`,
          taskId: opened.taskId ?? null,
          title: opened.title,
          startAt: nowIso,
          endAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          status: 'planned' as const,
          isLocked: false,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        };
        useRoutineStore.setState({ activeReminderBlock: block, activeReminderIsPre5m: false });
        triggerLoudAlertEffects(block.title, {
          alarmStyle: state.alarmStyle,
          reminderMode: state.reminderMode,
          vibrationIntensity: state.vibrationIntensity,
        });
      },
    );
    return unsubscribe;
  }, [loadRoutine]);

  useEffect(() => {
    if (!introDone || authMode === 'pending') {
      return;
    }

    checkDueReminders();
    checkBedtimePrompt();
    const interval = setInterval(() => {
      checkDueReminders();
      checkBedtimePrompt();
    }, 15_000);
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkDueReminders();
        checkBedtimePrompt();
        if (authMode === 'authenticated') {
          void syncNow();
        }
      }
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [introDone, authMode, checkDueReminders, checkBedtimePrompt, syncNow]);

  useEffect(() => {
    if (authMode !== 'authenticated') {
      return;
    }

    let unsubscribeRealtime = () => {};
    void (async () => {
      const [token, userId] = await Promise.all([getAccessToken(), getAuthenticatedUserId()]);
      await registerExpoPushTokenIfSupported({ authToken: token });
      if (userId) {
        unsubscribeRealtime = subscribeRealtimeSync(userId, () => {
          void syncNow();
        });
      }
      await syncNow(token ?? undefined);
    })();

    return () => {
      unsubscribeRealtime();
    };
  }, [authMode, syncNow]);

  if (!introDone) {
    return <IntroSplash themeMode={themeMode} onFinish={() => setIntroDone(true)} />;
  }

  if (authMode === 'pending') {
    return (
      <AuthScreen
        themeMode={themeMode}
        isLoading={isLoading}
        error={error}
        infoMessage={authInfoMessage}
        onSignIn={signIn}
        onSignUp={signUp}
        onContinueOffline={continueOffline}
        onToggleTheme={() => void toggleThemeMode()}
      />
    );
  }

  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: palette.bg,
            borderTopColor: palette.border,
          },
          tabBarActiveTintColor: palette.accent,
          tabBarInactiveTintColor: palette.textMuted,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Today',
            tabBarIcon: ({ color, size }) => <TabIcon name="today" color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="planner"
          options={{
            title: 'Planner',
            tabBarIcon: ({ color, size }) => <TabIcon name="planner" color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: 'Settings',
            tabBarIcon: ({ color, size }) => <TabIcon name="settings" color={color} size={size} />,
          }}
        />
        <Tabs.Screen name="onboarding" options={{ href: null, title: 'Onboarding' }} />
      </Tabs>

      <LoudReminderModal
        block={activeReminderBlock}
        themeMode={themeMode}
        reminderMode={reminderMode}
        vibrationIntensity={vibrationIntensity}
        isPreReminder={activeReminderIsPre5m}
        onComplete={(block) => {
          dismissActiveReminder();
          if (block.taskId) {
            void completeTaskAndBlock(block.taskId, block.id);
          }
        }}
        onSnooze5m={(block) => {
          dismissActiveReminder();
          if (block.id !== 'test-loud-reminder') {
            requestSlipBlock(block.id, 5);
          }
        }}
        onDismiss={dismissActiveReminder}
      />

      <BedtimeCheckInModal
        visible={bedtimeCheckInVisible}
        todayIso={toLocalDateString(new Date())}
        tomorrowIso={getTomorrowDateIso(toLocalDateString(new Date()))}
        todayBlockCount={
          blocks.filter(
            (b) =>
              b.deletedAt === null &&
              toLocalDateString(new Date(b.startAt)) === toLocalDateString(new Date()),
          ).length
        }
        themeMode={themeMode}
        onSameRoutineTomorrow={async () => {
          await cloneRoutineToTomorrow();
        }}
        onSomeChangesVoice={() => openSpeakTomorrowWithChanges()}
        onDismiss={dismissBedtimeCheckIn}
      />

      <SpeakMyDayModal
        visible={speakTomorrowVisible}
        timezone={preferences?.timezone ?? 'UTC'}
        referenceDate={getTomorrowDateIso(toLocalDateString(new Date()))}
        targetDate={getTomorrowDateIso(toLocalDateString(new Date()))}
        planningLabel={`Plan Tomorrow (${getTomorrowDateIso(toLocalDateString(new Date()))})`}
        initialTranscript={speakTomorrowContext}
        themeMode={themeMode}
        onClose={closeSpeakTomorrow}
        onApprovePlan={async (items) => {
          for (const item of items) {
            await saveTask(item);
          }
        }}
      />
    </>
  );
}

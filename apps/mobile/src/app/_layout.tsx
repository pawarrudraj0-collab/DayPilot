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
import { getThemePalette } from '@/features/shared/theme';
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
    checkDueReminders,
    dismissActiveReminder,
    completeTaskAndBlock,
    requestSlipBlock,
    syncNow,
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
        useRoutineStore.setState({ activeReminderBlock: block });
        triggerLoudAlertEffects(block.title, { alarmStyle: state.alarmStyle });
      },
    );
    return unsubscribe;
  }, [loadRoutine]);

  useEffect(() => {
    if (!introDone || authMode === 'pending') {
      return;
    }

    checkDueReminders();
    const interval = setInterval(() => checkDueReminders(), 15_000);
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkDueReminders();
        if (authMode === 'authenticated') {
          void syncNow();
        }
      }
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [introDone, authMode, checkDueReminders, syncNow]);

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
        <Tabs.Screen name="index" options={{ title: 'Today' }} />
        <Tabs.Screen name="planner" options={{ title: 'Planner' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        <Tabs.Screen name="onboarding" options={{ href: null, title: 'Onboarding' }} />
      </Tabs>

      <LoudReminderModal
        block={activeReminderBlock}
        themeMode={themeMode}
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
    </>
  );
}

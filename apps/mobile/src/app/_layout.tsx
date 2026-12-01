import { Tabs } from 'expo-router';
import { useEffect } from 'react';

import {
  initializeNotificationPlatform,
  registerNotificationResponseListener,
} from '@/platform/notifications';
import { useRoutineStore } from '@/state/routineStore';

export default function RootLayout() {
  const loadRoutine = useRoutineStore((state) => state.loadRoutine);

  useEffect(() => {
    void initializeNotificationPlatform();
    const unsubscribe = registerNotificationResponseListener(() => loadRoutine());
    return unsubscribe;
  }, [loadRoutine]);

  return (
    <Tabs screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="planner" options={{ title: 'Planner' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      <Tabs.Screen name="onboarding" options={{ href: null, title: 'Onboarding' }} />
    </Tabs>
  );
}

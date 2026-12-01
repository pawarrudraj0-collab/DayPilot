import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  NOTIFICATION_ACTION_COMPLETE,
  NOTIFICATION_ACTION_SNOOZE_15M,
  NOTIFICATION_CATEGORY_ID,
  NOTIFICATION_CHANNEL_ID,
} from './types';

export function configureNotificationHandler(): void {
  if (typeof Notifications.setNotificationHandler === 'function') {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }
}

export async function ensureAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  if (typeof Notifications.setNotificationChannelAsync === 'function') {
    await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL_ID, {
      name: 'DayPilot Schedule Reminders',
      importance: Notifications.AndroidImportance?.HIGH ?? 4,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
    });
  }
}

export async function registerNotificationCategories(): Promise<void> {
  if (typeof Notifications.setNotificationCategoryAsync !== 'function') {
    return;
  }

  await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORY_ID, [
    {
      identifier: NOTIFICATION_ACTION_COMPLETE,
      buttonTitle: 'Mark Complete',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTION_SNOOZE_15M,
      buttonTitle: 'Snooze 15m',
      options: { opensAppToForeground: false },
    },
  ]);
}

export async function initializeNotificationPlatform(): Promise<void> {
  configureNotificationHandler();
  await ensureAndroidNotificationChannels();
  await registerNotificationCategories();
}

import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  NOTIFICATION_ACTION_COMPLETE,
  NOTIFICATION_ACTION_SNOOZE_15M,
  NOTIFICATION_CATEGORY_ID,
  NOTIFICATION_CHANNEL_ID,
} from './types';

export function isExpoGo(): boolean {
  return Constants.appOwnership === 'expo';
}

export function configureNotificationHandler(): void {
  try {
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
  } catch {
    // Ignore handler setup failures in unsupported environments (e.g. web or Expo Go)
  }
}

export async function ensureAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android' || isExpoGo()) {
    return;
  }

  try {
    if (typeof Notifications.setNotificationChannelAsync === 'function') {
      await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL_ID, {
        name: 'DayPilot Schedule Reminders',
        importance: Notifications.AndroidImportance?.HIGH ?? 4,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2563EB',
      });
    }
  } catch {
    // Gracefully degrade if Android NotificationChannelManager rejects (e.g. Expo Go SDK 53+)
  }
}

export async function registerNotificationCategories(): Promise<void> {
  if (Platform.OS === 'web' || isExpoGo()) {
    return;
  }

  try {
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
  } catch {
    // Gracefully degrade if notification categories are unsupported
  }
}

export async function initializeNotificationPlatform(): Promise<void> {
  configureNotificationHandler();
  await ensureAndroidNotificationChannels();
  await registerNotificationCategories();
}

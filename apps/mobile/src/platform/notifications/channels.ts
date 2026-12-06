import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  LOUD_ALARM_CHANNEL_ID,
  NOTIFICATION_ACTION_COMPLETE,
  NOTIFICATION_ACTION_SNOOZE_15M,
  NOTIFICATION_CATEGORY_ID,
  NOTIFICATION_CHANNEL_ID,
} from './types';

export function isExpoGo(): boolean {
  return Constants.appOwnership === 'expo';
}

export function getNotificationRuntimeMode(): {
  isExpoGo: boolean;
  modeLabel: string;
  description: string;
} {
  if (Platform.OS === 'web') {
    return {
      isExpoGo: false,
      modeLabel: 'Web Browser (in-app voice + web audio alarm)',
      description:
        'Keeps loud voice and web audio alerts active while the DayPilot tab is open.',
    };
  }
  if (isExpoGo()) {
    return {
      isExpoGo: true,
      modeLabel: 'Expo Go (in-app voice + basic notifications)',
      description:
        'Expo Go SDK 53+ limits background push/alarm channels. Use a Native/Dev Build for full locked-screen alarm channels.',
    };
  }
  return {
    isExpoGo: false,
    modeLabel: 'Native/Dev Build (full background loud alarm channel)',
    description:
      'OS-level MAX priority alarm channel (daypilot-loud-alarm) active for locked-screen triggers.',
  };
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
      await Notifications.setNotificationChannelAsync(LOUD_ALARM_CHANNEL_ID, {
        name: 'DayPilot Loud Alarms',
        importance: Notifications.AndroidImportance?.MAX ?? 5,
        sound: 'default',
        vibrationPattern: [0, 500, 250, 500, 250, 500],
        enableVibrate: true,
        enableLights: true,
        bypassDnd: true,
        lightColor: '#DC2626',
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

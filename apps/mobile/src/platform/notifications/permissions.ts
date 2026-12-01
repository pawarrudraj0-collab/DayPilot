import * as Notifications from 'expo-notifications';

import type { NotificationPermissionState } from './types';

function mapPermissionStatus(
  status: string | undefined,
): NotificationPermissionState['status'] {
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionState> {
  if (typeof Notifications.getPermissionsAsync !== 'function') {
    return { status: 'undetermined', canAskAgain: true };
  }

  const response = await Notifications.getPermissionsAsync();
  return {
    status: mapPermissionStatus(response.status),
    canAskAgain: response.canAskAgain ?? true,
  };
}

export async function requestNotificationPermissions(): Promise<NotificationPermissionState> {
  if (typeof Notifications.requestPermissionsAsync !== 'function') {
    return { status: 'undetermined', canAskAgain: true };
  }

  const response = await Notifications.requestPermissionsAsync();
  return {
    status: mapPermissionStatus(response.status),
    canAskAgain: response.canAskAgain ?? true,
  };
}

export function getAndroidBatteryOptimizationGuidance(): string[] {
  return [
    'Disable battery optimization (Unrestricted) for DayPilot in Android App Info so Doze mode does not delay block reminders.',
    'On OEM devices (Samsung, Xiaomi, OnePlus), allow background activity / auto-start for reliable exact-time alarms.',
    'After a device reboot, open DayPilot once to automatically re-reconcile the next 48 hours of scheduled reminders.',
  ];
}

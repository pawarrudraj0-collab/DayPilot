import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { createSyncApiClient, type SyncApiClient } from '@/data/sync';

import { isExpoGo } from './channels';
import { getNotificationPermissionStatus } from './permissions';

export interface RegisterPushTokenResult {
  registered: boolean;
  reason?: string;
  token?: string;
}

export async function registerExpoPushTokenIfSupported(params: {
  authToken: string | null;
  apiClient?: SyncApiClient;
}): Promise<RegisterPushTokenResult> {
  if (Platform.OS === 'web') {
    return { registered: false, reason: 'web_unsupported' };
  }
  if (isExpoGo()) {
    return { registered: false, reason: 'expo_go_skipped' };
  }
  if (!params.authToken) {
    return { registered: false, reason: 'unauthenticated' };
  }

  try {
    const perm = await getNotificationPermissionStatus();
    if (perm.status !== 'granted') {
      return { registered: false, reason: 'permission_not_granted' };
    }

    if (typeof Notifications.getExpoPushTokenAsync !== 'function') {
      return { registered: false, reason: 'api_unavailable' };
    }

    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
        ?.projectId ?? undefined;

    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    const expoPushToken = tokenResponse.data;
    if (!expoPushToken) {
      return { registered: false, reason: 'empty_token' };
    }

    const client = params.apiClient ?? createSyncApiClient();
    if (client.registerDevicePushToken) {
      await client.registerDevicePushToken(params.authToken, {
        expo_push_token: expoPushToken,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });
    }

    return { registered: true, token: expoPushToken };
  } catch {
    return { registered: false, reason: 'registration_error' };
  }
}

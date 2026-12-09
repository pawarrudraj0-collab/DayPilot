import type {
  SyncApiClient,
  SyncPullResponseDto,
  SyncPushOperationDto,
  SyncPushResponseDto,
} from './types';

export function resolveApiBaseUrl(rawUrl?: string | null): string {
  const candidate = (rawUrl ?? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000').trim();
  if (!candidate) {
    return 'http://localhost:8000';
  }
  const normalized = candidate.replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(normalized)) {
    throw new Error(`Invalid API URL "${normalized}": must start with http:// or https://`);
  }
  return normalized;
}

export async function checkApiHealth(
  baseUrl: string = resolveApiBaseUrl(),
  timeoutMs: number = 4000,
): Promise<{ ok: boolean; statusText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/v1/health/ready`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      return { ok: false, statusText: `HTTP ${response.status}` };
    }
    return { ok: true, statusText: 'Connected' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    return { ok: false, statusText: message };
  } finally {
    clearTimeout(timer);
  }
}

const DEFAULT_API_TIMEOUT_MS = 12_000;
const AI_API_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function createSyncApiClient(baseUrl: string = resolveApiBaseUrl()): SyncApiClient {
  return {
    async pushSyncOperations(
      token: string,
      operations: SyncPushOperationDto[],
    ): Promise<SyncPushResponseDto> {
      const response = await fetchWithTimeout(`${baseUrl}/v1/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ operations }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            'Sync unauthorized (HTTP 401) — session expired or backend SUPABASE_JWT_SECRET mismatch. Sign out and sign back in.',
          );
        }
        throw new Error(`Sync push failed with HTTP ${response.status}`);
      }

      return (await response.json()) as SyncPushResponseDto;
    },

    async pullSyncChanges(token: string, since?: string | null): Promise<SyncPullResponseDto> {
      const query = since ? `?since=${encodeURIComponent(since)}` : '';
      const response = await fetchWithTimeout(`${baseUrl}/v1/sync/pull${query}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            'Sync unauthorized (HTTP 401) — session expired or backend SUPABASE_JWT_SECRET mismatch. Sign out and sign back in.',
          );
        }
        throw new Error(`Sync pull failed with HTTP ${response.status}`);
      }

      return (await response.json()) as SyncPullResponseDto;
    },

    async parseTaskWithAi(
      token: string,
      request: { text: string; timezone: string; reference_date?: string },
    ): Promise<unknown> {
      const response = await fetchWithTimeout(
        `${baseUrl}/v1/ai/parse-task`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(request),
        },
        AI_API_TIMEOUT_MS,
      );

      if (!response.ok) {
        throw new Error(`AI parse-task failed with HTTP ${response.status}`);
      }

      return response.json();
    },

    async proposeRescheduleWithAi(
      token: string,
      request: { instruction: string; timezone: string; task_titles: string[] },
    ): Promise<unknown> {
      const response = await fetchWithTimeout(
        `${baseUrl}/v1/ai/propose-reschedule`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(request),
        },
        AI_API_TIMEOUT_MS,
      );

      if (!response.ok) {
        throw new Error(`AI propose-reschedule failed with HTTP ${response.status}`);
      }

      return response.json();
    },

    async architectRoutineWithAi(
      token: string,
      request: {
        transcript: string;
        timezone: string;
        reference_date?: string;
        wake_time?: string;
        sleep_time?: string;
        existing_anchors?: string[];
      },
    ): Promise<unknown> {
      const response = await fetchWithTimeout(
        `${baseUrl}/v1/ai/routine-architect`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(request),
        },
        AI_API_TIMEOUT_MS,
      );

      if (!response.ok) {
        throw new Error(`AI routine-architect failed with HTTP ${response.status}`);
      }

      return response.json();
    },

    async registerDevicePushToken(
      token: string,
      request: { expo_push_token: string; platform: 'android' | 'ios' | 'web'; device_name?: string },
    ): Promise<{ status: string; token_id: string; platform: string }> {
      const response = await fetchWithTimeout(`${baseUrl}/v1/devices/push-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        throw new Error(`Push token registration failed with HTTP ${response.status}`);
      }

      return (await response.json()) as { status: string; token_id: string; platform: string };
    },
  };
}

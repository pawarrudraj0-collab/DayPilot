import type { SyncApiClient, SyncPullResponseDto, SyncPushOperationDto, SyncPushResponseDto } from './types';

function getApiBaseUrl(): string {
  return (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
}

export function createSyncApiClient(baseUrl: string = getApiBaseUrl()): SyncApiClient {
  return {
    async pushSyncOperations(
      token: string,
      operations: SyncPushOperationDto[],
    ): Promise<SyncPushResponseDto> {
      const response = await fetch(`${baseUrl}/v1/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ operations }),
      });

      if (!response.ok) {
        throw new Error(`Sync push failed with HTTP ${response.status}`);
      }

      return (await response.json()) as SyncPushResponseDto;
    },

    async pullSyncChanges(token: string, since?: string | null): Promise<SyncPullResponseDto> {
      const query = since ? `?since=${encodeURIComponent(since)}` : '';
      const response = await fetch(`${baseUrl}/v1/sync/pull${query}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Sync pull failed with HTTP ${response.status}`);
      }

      return (await response.json()) as SyncPullResponseDto;
    },

    async parseTaskWithAi(
      token: string,
      request: { text: string; timezone: string; reference_date?: string },
    ): Promise<unknown> {
      const response = await fetch(`${baseUrl}/v1/ai/parse-task`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        throw new Error(`AI parse-task failed with HTTP ${response.status}`);
      }

      return response.json();
    },

    async proposeRescheduleWithAi(
      token: string,
      request: { instruction: string; timezone: string; task_titles: string[] },
    ): Promise<unknown> {
      const response = await fetch(`${baseUrl}/v1/ai/propose-reschedule`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        throw new Error(`AI propose-reschedule failed with HTTP ${response.status}`);
      }

      return response.json();
    },
  };
}

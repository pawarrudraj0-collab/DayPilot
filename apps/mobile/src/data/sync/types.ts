import type { SyncEntityType, SyncOperation } from '@/data/db';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncPushOperationDto {
  op_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  client_version: number;
  base_updated_at: string | null;
}

export interface SyncConflictDto {
  op_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  reason: 'version_conflict';
  server_version: number;
  server_updated_at: string;
  server_record: Record<string, unknown>;
}

export interface SyncPushResponseDto {
  acked_op_ids: string[];
  conflicts: SyncConflictDto[];
  server_time: string;
}

export interface SyncChangeRecordDto {
  entity_type: SyncEntityType;
  entity_id: string;
  version: number;
  updated_at: string;
  deleted_at: string | null;
  payload: Record<string, unknown>;
}

export interface SyncPullResponseDto {
  changes: SyncChangeRecordDto[];
  server_cursor: string;
}

export interface SyncConflictRecord {
  opId: string | null;
  entityType: SyncEntityType;
  entityId: string;
  reason: 'version_conflict' | 'pending_local_edit';
  serverVersion: number;
  serverUpdatedAt: string;
  serverRecord: Record<string, unknown>;
  detectedAt: string;
}

export interface SyncApiClient {
  pushSyncOperations: (
    token: string,
    operations: SyncPushOperationDto[],
  ) => Promise<SyncPushResponseDto>;
  pullSyncChanges: (token: string, since?: string | null) => Promise<SyncPullResponseDto>;
  parseTaskWithAi?: (
    token: string,
    request: { text: string; timezone: string; reference_date?: string },
  ) => Promise<unknown>;
  proposeRescheduleWithAi?: (
    token: string,
    request: { instruction: string; timezone: string; task_titles: string[] },
  ) => Promise<unknown>;
  architectRoutineWithAi?: (
    token: string,
    request: {
      transcript: string;
      timezone: string;
      reference_date?: string;
      wake_time?: string;
      sleep_time?: string;
      existing_anchors?: string[];
    },
  ) => Promise<unknown>;
  registerDevicePushToken?: (
    token: string,
    request: { expo_push_token: string; platform: 'android' | 'ios' | 'web'; device_name?: string },
  ) => Promise<{ status: string; token_id: string; platform: string }>;
}

export interface SyncRunResult {
  pushedAckedCount: number;
  pulledAppliedCount: number;
  skippedPendingCount: number;
  conflicts: SyncConflictRecord[];
  serverCursor: string | null;
}

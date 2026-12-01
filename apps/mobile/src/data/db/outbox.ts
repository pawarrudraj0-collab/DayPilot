import type { SQLiteDatabase } from 'expo-sqlite';

import type {
  SyncEntityType,
  SyncOperation,
  SyncQueueRecord,
  SyncQueueStatus,
} from './types';
import { generateUuid, nowUtcIso } from './utils';

export interface EnqueueSyncOperationParams {
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  payload: unknown;
  clientVersion: number;
  baseUpdatedAt: string | null;
  opId?: string;
  timestamp?: string;
}

interface SyncQueueRow {
  op_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: SyncOperation;
  payload_json: string;
  client_version: number;
  base_updated_at: string | null;
  status: SyncQueueStatus;
  retry_count: number;
  last_error: string | null;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapSyncQueueRow(row: SyncQueueRow): SyncQueueRecord {
  return {
    opId: row.op_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    operation: row.operation,
    payloadJson: row.payload_json,
    clientVersion: row.client_version,
    baseUpdatedAt: row.base_updated_at,
    status: row.status,
    retryCount: row.retry_count,
    lastError: row.last_error,
    nextRetryAt: row.next_retry_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function enqueueSyncOperation(
  db: SQLiteDatabase,
  params: EnqueueSyncOperationParams,
): Promise<SyncQueueRecord> {
  const opId = params.opId ?? generateUuid();
  const timestamp = params.timestamp ?? nowUtcIso();
  const payloadJson = JSON.stringify(params.payload);

  await db.runAsync(
    `INSERT INTO sync_queue (
      op_id, entity_type, entity_id, operation, payload_json,
      client_version, base_updated_at, status, retry_count, last_error, next_retry_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, NULL, NULL, ?, ?)`,
    [
      opId,
      params.entityType,
      params.entityId,
      params.operation,
      payloadJson,
      params.clientVersion,
      params.baseUpdatedAt,
      timestamp,
      timestamp,
    ],
  );

  return {
    opId,
    entityType: params.entityType,
    entityId: params.entityId,
    operation: params.operation,
    payloadJson,
    clientVersion: params.clientVersion,
    baseUpdatedAt: params.baseUpdatedAt,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    nextRetryAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function listPendingSyncOperations(db: SQLiteDatabase): Promise<SyncQueueRecord[]> {
  const rows = await db.getAllAsync<SyncQueueRow>(
    `SELECT * FROM sync_queue WHERE status = 'pending' ORDER BY created_at ASC`,
  );
  return rows.map(mapSyncQueueRow);
}

export async function listDueSyncOperations(
  db: SQLiteDatabase,
  nowIso: string = nowUtcIso(),
): Promise<SyncQueueRecord[]> {
  const rows = await db.getAllAsync<SyncQueueRow>(
    `SELECT * FROM sync_queue
     WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?)
     ORDER BY created_at ASC`,
    [nowIso],
  );
  return rows.map(mapSyncQueueRow);
}

export async function listAllSyncOperations(db: SQLiteDatabase): Promise<SyncQueueRecord[]> {
  const rows = await db.getAllAsync<SyncQueueRow>(
    `SELECT * FROM sync_queue ORDER BY created_at ASC`,
  );
  return rows.map(mapSyncQueueRow);
}

export async function markSyncOperationsAcked(
  db: SQLiteDatabase,
  opIds: string[],
  nowIso: string = nowUtcIso(),
): Promise<void> {
  if (opIds.length === 0) {
    return;
  }

  await db.withTransactionAsync(async () => {
    for (const opId of opIds) {
      await db.runAsync(
        `UPDATE sync_queue
         SET status = 'acked', last_error = NULL, next_retry_at = NULL, updated_at = ?
         WHERE op_id = ?`,
        [nowIso, opId],
      );
    }
  });
}

export function computeRetryBackoffMs(retryCount: number, baseDelayMs: number = 5_000): number {
  const exponent = Math.min(6, Math.max(0, retryCount - 1));
  return baseDelayMs * 2 ** exponent;
}

export async function scheduleSyncOperationRetry(
  db: SQLiteDatabase,
  opId: string,
  errorMessage: string,
  options: { nowIso?: string; maxRetries?: number; baseDelayMs?: number } = {},
): Promise<SyncQueueRecord | null> {
  const existing = await db.getFirstAsync<SyncQueueRow>(
    `SELECT * FROM sync_queue WHERE op_id = ?`,
    [opId],
  );
  if (!existing) {
    return null;
  }

  const nowIso = options.nowIso ?? nowUtcIso();
  const maxRetries = options.maxRetries ?? 5;
  const nextRetryCount = existing.retry_count + 1;
  const exhausted = nextRetryCount >= maxRetries;
  const nextStatus: SyncQueueStatus = exhausted ? 'failed' : 'pending';
  const nextRetryAt = exhausted
    ? null
    : new Date(
        Date.parse(nowIso) + computeRetryBackoffMs(nextRetryCount, options.baseDelayMs),
      ).toISOString();

  await db.runAsync(
    `UPDATE sync_queue
     SET status = ?, retry_count = ?, last_error = ?, next_retry_at = ?, updated_at = ?
     WHERE op_id = ?`,
    [nextStatus, nextRetryCount, errorMessage, nextRetryAt, nowIso, opId],
  );

  return {
    ...mapSyncQueueRow(existing),
    status: nextStatus,
    retryCount: nextRetryCount,
    lastError: errorMessage,
    nextRetryAt,
    updatedAt: nowIso,
  };
}

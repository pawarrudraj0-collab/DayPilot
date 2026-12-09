import type { SQLiteDatabase } from 'expo-sqlite';

type Row = Record<string, unknown>;

/**
 * Pure-JS in-memory SQLiteDatabase fallback used on Web when OPFS
 * (createSyncAccessHandle) is locked across multiple browser tabs and
 * wa-sqlite :memory: is also unavailable.
 */
export function createPureMemorySqliteAdapter(): SQLiteDatabase {
  let userVersion = 0;
  const tables = new Map<string, Row[]>([
    ['user_preferences', []],
    ['recurrence_rules', []],
    ['tasks', []],
    ['schedule_blocks', []],
    ['notification_schedules', []],
    ['sync_queue', []],
  ]);

  const getTable = (name: string): Row[] => {
    const existing = tables.get(name);
    if (existing) return existing;
    const created: Row[] = [];
    tables.set(name, created);
    return created;
  };

  const parseColumns = (colList: string): string[] =>
    colList
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

  const adapter = {
    databasePath: ':memory-fallback:',
    options: {},
    nativeDatabase: {},
    execAsync: async (source: string) => {
      const pragmaMatch = /PRAGMA\s+user_version\s*=\s*(\d+)/i.exec(source);
      if (pragmaMatch) {
        userVersion = Number(pragmaMatch[1]);
      }
      if (/DROP\s+TABLE\s+IF\s+EXISTS/i.test(source)) {
        for (const key of tables.keys()) {
          tables.set(key, []);
        }
      }
    },
    runAsync: async (source: string, params: unknown[] = []) => {
      const sql = source.replace(/\s+/g, ' ').trim();

      const insertMatch = /^INSERT INTO (\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i.exec(sql);
      if (insertMatch) {
        const table = getTable(insertMatch[1]);
        const cols = parseColumns(insertMatch[2]);
        const valueTokens = parseColumns(insertMatch[3]);
        const row: Row = {};
        let paramIdx = 0;
        cols.forEach((col, i) => {
          const tok = valueTokens[i];
          if (tok === '?') {
            row[col] = params[paramIdx++] ?? null;
          } else if (tok?.startsWith("'") && tok.endsWith("'")) {
            row[col] = tok.slice(1, -1);
          } else if (tok === 'NULL') {
            row[col] = null;
          } else if (tok !== undefined && !Number.isNaN(Number(tok))) {
            row[col] = Number(tok);
          } else {
            row[col] = null;
          }
        });
        table.push(row);
        return { changes: 1, lastInsertRowId: table.length };
      }

      const updateMatch = /^UPDATE (\w+)\s+SET\s+(.+?)\s+WHERE\s+(\w+)\s*=\s*\?/i.exec(sql);
      if (updateMatch) {
        const table = getTable(updateMatch[1]);
        const assignments = updateMatch[2].split(',').map((s) => s.trim());
        const whereCol = updateMatch[3];
        const whereVal = params[params.length - 1];
        let paramIdx = 0;
        const updates: Array<{ col: string; val: unknown }> = [];
        for (const assign of assignments) {
          const [colRaw, rhsRaw] = assign.split('=').map((s) => s.trim());
          if (!colRaw) continue;
          if (rhsRaw === '?') {
            updates.push({ col: colRaw, val: params[paramIdx++] });
          } else if (rhsRaw?.startsWith("'") && rhsRaw.endsWith("'")) {
            updates.push({ col: colRaw, val: rhsRaw.slice(1, -1) });
          } else if (rhsRaw === 'NULL') {
            updates.push({ col: colRaw, val: null });
          }
        }
        let changes = 0;
        for (const row of table) {
          if (row[whereCol] === whereVal) {
            for (const u of updates) {
              row[u.col] = u.val;
            }
            changes += 1;
          }
        }
        return { changes, lastInsertRowId: 0 };
      }

      const deleteMatch = /^DELETE FROM (\w+)(?:\s+WHERE\s+(\w+)\s*=\s*\?)?/i.exec(sql);
      if (deleteMatch) {
        const tableName = deleteMatch[1];
        const table = getTable(tableName);
        if (!deleteMatch[2]) {
          const count = table.length;
          tables.set(tableName, []);
          return { changes: count, lastInsertRowId: 0 };
        }
        const whereCol = deleteMatch[2];
        const whereVal = params[0];
        const remaining = table.filter((r) => r[whereCol] !== whereVal);
        const changes = table.length - remaining.length;
        tables.set(tableName, remaining);
        return { changes, lastInsertRowId: 0 };
      }

      return { changes: 0, lastInsertRowId: 0 };
    },
    getFirstAsync: async <T>(source: string, params: unknown[] = []): Promise<T | null> => {
      if (/PRAGMA\s+user_version/i.test(source)) {
        return { user_version: userVersion } as unknown as T;
      }
      const all = await adapter.getAllAsync<T>(source, params);
      return all[0] ?? null;
    },
    getAllAsync: async <T>(source: string, params: unknown[] = []): Promise<T[]> => {
      const sql = source.replace(/\s+/g, ' ').trim();
      if (/FROM sqlite_master/i.test(sql)) {
        return Array.from(tables.keys())
          .sort()
          .map((name) => ({ name })) as unknown as T[];
      }

      const fromMatch = /FROM (\w+)/i.exec(sql);
      if (!fromMatch) return [];
      const table = getTable(fromMatch[1]);
      let rows = table.map((r) => ({ ...r }));

      if (/deleted_at IS NULL/i.test(sql)) {
        rows = rows.filter((r) => r.deleted_at === null || r.deleted_at === undefined);
      }

      const whereEqMatch = /WHERE\s+(?:deleted_at IS NULL\s+AND\s+)?(\w+)\s*=\s*\?/i.exec(sql);
      if (whereEqMatch && params.length > 0) {
        const col = whereEqMatch[1];
        const val = params[0];
        rows = rows.filter((r) => r[col] === val);
      }

      if (/ORDER BY start_at ASC/i.test(sql)) {
        rows.sort((a, b) => String(a.start_at ?? '').localeCompare(String(b.start_at ?? '')));
      } else if (/ORDER BY trigger_at ASC/i.test(sql)) {
        rows.sort((a, b) => String(a.trigger_at ?? '').localeCompare(String(b.trigger_at ?? '')));
      } else if (/ORDER BY created_at ASC/i.test(sql)) {
        rows.sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
      }

      return rows as unknown as T[];
    },
    withTransactionAsync: async (task: () => Promise<void>) => {
      await task();
    },
    closeAsync: async () => {
      for (const key of tables.keys()) {
        tables.set(key, []);
      }
    },
  };

  return adapter as unknown as SQLiteDatabase;
}

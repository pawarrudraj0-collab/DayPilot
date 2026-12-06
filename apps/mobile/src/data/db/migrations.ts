export interface Migration {
  version: number;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS user_preferences (
        id TEXT PRIMARY KEY NOT NULL,
        work_start_minute INTEGER NOT NULL DEFAULT 540 CHECK (work_start_minute >= 0 AND work_start_minute < 1440),
        work_end_minute INTEGER NOT NULL DEFAULT 1020 CHECK (work_end_minute > 0 AND work_end_minute <= 1440),
        default_buffer_minutes INTEGER NOT NULL DEFAULT 10 CHECK (default_buffer_minutes >= 0),
        timezone TEXT NOT NULL DEFAULT 'UTC',
        notifications_enabled INTEGER NOT NULL DEFAULT 1 CHECK (notifications_enabled IN (0, 1)),
        theme_mode TEXT NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light', 'dark')),
        alarm_style TEXT NOT NULL DEFAULT 'loud_voice' CHECK (alarm_style IN ('loud_voice', 'voice_only', 'gentle_chime')),
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS recurrence_rules (
        id TEXT PRIMARY KEY NOT NULL,
        rrule TEXT NOT NULL,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        dtstart TEXT NOT NULL,
        until TEXT,
        count INTEGER CHECK (count IS NULL OR count > 0),
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        estimated_minutes INTEGER NOT NULL CHECK (estimated_minutes > 0),
        priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scheduled', 'completed', 'cancelled')),
        due_at TEXT,
        completed_at TEXT,
        recurrence_rule_id TEXT REFERENCES recurrence_rules(id) ON DELETE SET NULL,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE IF NOT EXISTS schedule_blocks (
        id TEXT PRIMARY KEY NOT NULL,
        task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'skipped')),
        is_locked INTEGER NOT NULL DEFAULT 0 CHECK (is_locked IN (0, 1)),
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        CHECK (end_at > start_at)
      );

      CREATE TABLE IF NOT EXISTS notification_schedules (
        id TEXT PRIMARY KEY NOT NULL,
        schedule_block_id TEXT NOT NULL REFERENCES schedule_blocks(id) ON DELETE CASCADE,
        platform_notification_id TEXT,
        trigger_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scheduled', 'fired', 'cancelled')),
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE IF NOT EXISTS sync_queue (
        op_id TEXT PRIMARY KEY NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
        payload_json TEXT NOT NULL,
        client_version INTEGER NOT NULL,
        base_updated_at TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_flight', 'acked', 'failed')),
        retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
        last_error TEXT,
        next_retry_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_status_deleted ON tasks(status, deleted_at);
      CREATE INDEX IF NOT EXISTS idx_tasks_due_at ON tasks(due_at);
      CREATE INDEX IF NOT EXISTS idx_schedule_blocks_range ON schedule_blocks(start_at, end_at);
      CREATE INDEX IF NOT EXISTS idx_schedule_blocks_task_id ON schedule_blocks(task_id);
      CREATE INDEX IF NOT EXISTS idx_notification_schedules_block_id ON notification_schedules(schedule_block_id);
      CREATE INDEX IF NOT EXISTS idx_notification_schedules_trigger_at ON notification_schedules(trigger_at);
      CREATE INDEX IF NOT EXISTS idx_sync_queue_status_created ON sync_queue(status, created_at);
    `,
  },
  {
    version: 2,
    sql: `
      ALTER TABLE user_preferences ADD COLUMN reminder_mode TEXT NOT NULL DEFAULT 'loud_voice' CHECK (reminder_mode IN ('loud_voice', 'vibration_only'));
      ALTER TABLE user_preferences ADD COLUMN vibration_intensity TEXT NOT NULL DEFAULT 'medium' CHECK (vibration_intensity IN ('low', 'medium', 'high'));
      ALTER TABLE user_preferences ADD COLUMN pre_reminder_5m INTEGER NOT NULL DEFAULT 1 CHECK (pre_reminder_5m IN (0, 1));
    `,
  },
];

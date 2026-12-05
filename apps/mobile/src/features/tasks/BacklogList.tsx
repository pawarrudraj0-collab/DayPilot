import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ScheduleBlockRecord, TaskRecord } from '@/data/db';
import type { ConflictItem } from '@/domain/scheduler';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';

export interface BacklogListProps {
  tasks: TaskRecord[];
  blocks: ScheduleBlockRecord[];
  conflicts: ConflictItem[];
  themeMode?: ThemeMode;
  onEditTask: (task: TaskRecord) => void;
  onDeleteTask: (taskId: string) => void;
}

export function BacklogList({
  tasks,
  blocks,
  conflicts,
  themeMode = 'light',
  onEditTask,
  onDeleteTask,
}: BacklogListProps) {
  const palette = getThemePalette(themeMode);
  const scheduledTaskIds = new Set(blocks.map((b) => b.taskId).filter(Boolean));

  return (
    <View style={styles.container}>
      {conflicts.length > 0 ? (
        <View style={styles.conflictCard}>
          <Text style={styles.conflictHeading}>Scheduling Conflicts ({conflicts.length})</Text>
          {conflicts.map((conflict, index) => (
            <Text key={`${conflict.taskId ?? 'block'}-${index}`} style={styles.conflictItem}>
              • [{conflict.reason}] {conflict.message}
            </Text>
          ))}
        </View>
      ) : null}

      {tasks.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.emptyTitle, { color: palette.text }]}>No tasks in your backlog</Text>
          <Text style={[styles.emptySubtitle, { color: palette.textMuted }]}>
            Tap &quot;+ Add Task&quot; to plan your day.
          </Text>
        </View>
      ) : (
        tasks.map((task) => {
          const isScheduled = scheduledTaskIds.has(task.id);
          return (
            <View
              key={task.id}
              style={[
                styles.card,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}
            >
              <View style={styles.cardHeader}>
                <Text style={[styles.cardTitle, { color: palette.text }]}>{task.title}</Text>
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: isScheduled ? palette.flexibleBadgeBg : palette.pillBg },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: palette.text }]}>
                    {task.status === 'completed'
                      ? 'Completed'
                      : isScheduled
                        ? 'Scheduled'
                        : 'Unscheduled'}
                  </Text>
                </View>
              </View>

              <Text style={[styles.meta, { color: palette.textMuted }]}>
                {task.estimatedMinutes}m • Priority: {task.priority.toUpperCase()}
                {task.dueAt ? ` • Due ${task.dueAt}` : ''}
              </Text>

              <View style={styles.actions}>
                <Pressable style={styles.actionBtn} onPress={() => onEditTask(task)}>
                  <Text style={styles.actionText}>Edit</Text>
                </Pressable>
                <Pressable
                  style={[styles.actionBtn, styles.deleteBtn]}
                  onPress={() => onDeleteTask(task.id)}
                >
                  <Text style={styles.deleteText}>Delete</Text>
                </Pressable>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  conflictCard: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    padding: 12,
  },
  conflictHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: '#991b1b',
    marginBottom: 4,
  },
  conflictItem: {
    fontSize: 13,
    color: '#7f1d1d',
    marginTop: 2,
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748b',
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#0f172a',
    flex: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  scheduledBadge: {
    backgroundColor: '#dbeafe',
  },
  backlogBadge: {
    backgroundColor: '#f1f5f9',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1e293b',
  },
  meta: {
    fontSize: 13,
    color: '#475569',
    marginTop: 6,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  actionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
  },
  deleteBtn: {
    backgroundColor: '#fee2e2',
  },
  deleteText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#991b1b',
  },
});

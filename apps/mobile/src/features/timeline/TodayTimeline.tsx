import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ScheduleBlockRecord } from '@/data/db';
import type { ConflictItem } from '@/domain/scheduler';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';
import { formatIsoToLocalAmPm } from '@/features/shared/timeFormat';

export interface TodayTimelineProps {
  blocks: ScheduleBlockRecord[];
  conflicts: ConflictItem[];
  themeMode?: ThemeMode;
  onComplete: (block: ScheduleBlockRecord) => void;
  onSlip15m: (blockId: string) => void;
  onEdit: (block: ScheduleBlockRecord) => void;
  onDelete: (blockId: string) => void;
}

function formatIsoTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  return d.toISOString().slice(11, 16);
}

export function TodayTimeline({
  blocks,
  conflicts,
  themeMode = 'light',
  onComplete,
  onSlip15m,
  onEdit,
  onDelete,
}: TodayTimelineProps) {
  const palette = getThemePalette(themeMode);
  const sortedBlocks = blocks
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  return (
    <View style={styles.container}>
      {conflicts.length > 0 ? (
        <View testID="timeline-conflicts-banner" style={styles.conflictBanner}>
          <Text style={styles.conflictTitle}>
            {conflicts.length} Scheduling Conflict{conflicts.length > 1 ? 's' : ''}
          </Text>
          {conflicts.map((c, idx) => (
            <Text key={`${c.taskId ?? 'c'}-${idx}`} style={styles.conflictMessage}>
              • {c.message}
            </Text>
          ))}
        </View>
      ) : null}

      {sortedBlocks.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.emptyTitle, { color: palette.text }]}>
            Your Today timeline is empty
          </Text>
          <Text style={[styles.emptySubtitle, { color: palette.textMuted }]}>
            Add a task or tap Replan to generate today&apos;s schedule.
          </Text>
        </View>
      ) : (
        sortedBlocks.map((block) => {
          const isCompleted = block.status === 'completed';
          return (
            <View
              key={block.id}
              testID={`timeline-block-${block.id}`}
              style={[
                styles.blockCard,
                {
                  backgroundColor: palette.card,
                  borderColor: palette.border,
                  borderLeftColor: block.isLocked ? palette.fixedAccent : palette.accent,
                },
                isCompleted && styles.completedCard,
              ]}
            >
              <View style={styles.topRow}>
                <Text style={[styles.timeText, { color: palette.textMuted }]}>
                  {formatIsoToLocalAmPm(block.startAt)} – {formatIsoToLocalAmPm(block.endAt)}
                </Text>
                <View
                  style={[
                    styles.typeBadge,
                    {
                      backgroundColor: block.isLocked
                        ? palette.fixedBadgeBg
                        : palette.flexibleBadgeBg,
                    },
                  ]}
                >
                  <Text style={[styles.typeBadgeText, { color: palette.text }]}>
                    {block.isLocked ? 'FIXED' : 'FLEXIBLE'}
                  </Text>
                </View>
              </View>

              <Text
                style={[
                  styles.blockTitle,
                  { color: palette.text },
                  isCompleted && styles.completedText,
                ]}
              >
                {block.title}
              </Text>

              <View style={styles.actionsRow}>
                {!isCompleted ? (
                  <>
                    <Pressable
                      testID={`btn-complete-${block.id}`}
                      style={styles.actionPill}
                      onPress={() => onComplete(block)}
                    >
                      <Text style={styles.actionText}>Complete</Text>
                    </Pressable>

                    <Pressable
                      testID={`btn-slip-${block.id}`}
                      style={styles.slipPill}
                      onPress={() => onSlip15m(block.id)}
                    >
                      <Text style={styles.slipText}>+15m Late</Text>
                    </Pressable>
                  </>
                ) : (
                  <Text style={styles.doneLabel}>Done</Text>
                )}

                <Pressable
                  testID={`btn-edit-${block.id}`}
                  style={styles.actionPill}
                  onPress={() => onEdit(block)}
                >
                  <Text style={styles.actionText}>Edit</Text>
                </Pressable>

                <Pressable
                  testID={`btn-delete-${block.id}`}
                  style={styles.deletePill}
                  onPress={() => onDelete(block.id)}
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
  conflictBanner: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    padding: 12,
  },
  conflictTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#991b1b',
    marginBottom: 4,
  },
  conflictMessage: {
    fontSize: 13,
    color: '#7f1d1d',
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
    textAlign: 'center',
  },
  blockCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 5,
  },
  fixedCard: {
    borderColor: '#cbd5e1',
    borderLeftColor: '#7c3aed',
  },
  flexibleCard: {
    borderColor: '#cbd5e1',
    borderLeftColor: '#2563eb',
  },
  completedCard: {
    opacity: 0.65,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  fixedBadge: {
    backgroundColor: '#ede9fe',
  },
  flexibleBadge: {
    backgroundColor: '#dbeafe',
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1e293b',
  },
  blockTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 6,
  },
  completedText: {
    textDecorationLine: 'line-through',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    alignItems: 'center',
  },
  actionPill: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1e293b',
  },
  slipPill: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  slipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400e',
  },
  deletePill: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  deleteText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#991b1b',
  },
  doneLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803d',
    marginRight: 4,
  },
});

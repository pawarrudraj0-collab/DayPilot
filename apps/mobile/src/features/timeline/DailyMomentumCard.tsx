import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ScheduleBlockRecord } from '@/data/db';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';

export function toLocalDateKey(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysLocalKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(y, m - 1, d + delta);
  return toLocalDateKey(next.getTime());
}

export function computeDailyProgress(
  blocks: ScheduleBlockRecord[],
  targetDateKey: string,
): { completedCount: number; totalCount: number } {
  const todays = blocks.filter(
    (b) => b.deletedAt === null && toLocalDateKey(b.startAt) === targetDateKey,
  );
  const completedCount = todays.filter((b) => b.status === 'completed').length;
  return { completedCount, totalCount: todays.length };
}

export function computeConsecutiveDayStreak(
  blocks: ScheduleBlockRecord[],
  todayKey: string,
): number {
  const completedDays = new Set(
    blocks
      .filter((b) => b.deletedAt === null && b.status === 'completed')
      .map((b) => toLocalDateKey(b.startAt))
      .filter(Boolean),
  );

  if (completedDays.size === 0) {
    return 0;
  }

  let cursor = completedDays.has(todayKey) ? todayKey : addDaysLocalKey(todayKey, -1);
  if (!completedDays.has(cursor)) {
    return 0;
  }

  let streak = 0;
  while (completedDays.has(cursor)) {
    streak += 1;
    cursor = addDaysLocalKey(cursor, -1);
  }

  return streak;
}

export function findUnfinishedBlocksForRollover(
  blocks: ScheduleBlockRecord[],
  todayKey: string,
): ScheduleBlockRecord[] {
  return blocks.filter((b) => {
    if (b.deletedAt !== null || b.status !== 'planned') {
      return false;
    }
    const blockDay = toLocalDateKey(b.startAt);
    return blockDay !== '' && blockDay <= todayKey;
  });
}

export interface DailyMomentumCardProps {
  blocks: ScheduleBlockRecord[];
  todayKey?: string;
  themeMode?: ThemeMode;
  onRolloverUnfinished: () => Promise<void>;
}

export function DailyMomentumCard({
  blocks,
  todayKey = toLocalDateKey(Date.now()),
  themeMode = 'light',
  onRolloverUnfinished,
}: DailyMomentumCardProps) {
  const palette = getThemePalette(themeMode);
  const { completedCount, totalCount } = computeDailyProgress(blocks, todayKey);
  const streak = computeConsecutiveDayStreak(blocks, todayKey);
  const unfinished = findUnfinishedBlocksForRollover(blocks, todayKey);
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <View
      testID="daily-momentum-card"
      style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}
    >
      <View style={styles.row}>
        <View>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>DAILY MOMENTUM</Text>
          <Text testID="daily-progress-text" style={[styles.metric, { color: palette.text }]}>
            {completedCount} / {totalCount} blocks ({pct}%)
          </Text>
        </View>
        <View style={[styles.streakPill, { backgroundColor: palette.pillBg }]}>
          <Text testID="daily-streak-text" style={[styles.streakText, { color: palette.text }]}>
            {streak} day streak
          </Text>
        </View>
      </View>

      <View style={[styles.progressTrack, { backgroundColor: palette.pillBg }]}>
        <View
          style={[
            styles.progressFill,
            { backgroundColor: palette.accent, width: `${pct}%` },
          ]}
        />
      </View>

      {unfinished.length > 0 ? (
        <Pressable
          testID="btn-rollover-unfinished"
          style={[styles.rolloverBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
          onPress={() => void onRolloverUnfinished()}
        >
          <Text style={[styles.rolloverText, { color: palette.accent }]}>
            Roll Over Unfinished ({unfinished.length}) to Tomorrow
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  metric: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 2,
  },
  streakPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  rolloverBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  rolloverText: {
    fontSize: 13,
    fontWeight: '600',
  },
});

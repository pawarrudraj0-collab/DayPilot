import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ScheduleBlockRecord } from '@/data/db';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';
import { formatIsoToLocalAmPm } from '@/features/shared/timeFormat';

export type NowNextState =
  | { kind: 'now'; block: ScheduleBlockRecord; remainingMinutes: number }
  | { kind: 'next'; block: ScheduleBlockRecord; startsInMinutes: number }
  | { kind: 'empty' };

export function computeNowOrNext(
  blocks: ScheduleBlockRecord[],
  nowMs: number = Date.now(),
): NowNextState {
  const activeBlocks = blocks
    .filter(
      (b) =>
        b.deletedAt === null &&
        (b.status === 'planned' || b.status === 'in_progress'),
    )
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  for (const block of activeBlocks) {
    const startMs = Date.parse(block.startAt);
    const endMs = Date.parse(block.endAt);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && nowMs >= startMs && nowMs < endMs) {
      return {
        kind: 'now',
        block,
        remainingMinutes: Math.max(1, Math.ceil((endMs - nowMs) / 60_000)),
      };
    }
  }

  for (const block of activeBlocks) {
    if (block.status !== 'planned') continue;
    const startMs = Date.parse(block.startAt);
    if (!Number.isNaN(startMs) && startMs > nowMs) {
      return {
        kind: 'next',
        block,
        startsInMinutes: Math.max(1, Math.ceil((startMs - nowMs) / 60_000)),
      };
    }
  }

  return { kind: 'empty' };
}

function formatCountdown(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export interface NowNextCardProps {
  blocks: ScheduleBlockRecord[];
  nowMs?: number;
  themeMode?: ThemeMode;
  onComplete: (block: ScheduleBlockRecord) => void;
}

export function NowNextCard({
  blocks,
  nowMs = Date.now(),
  themeMode = 'light',
  onComplete,
}: NowNextCardProps) {
  const palette = getThemePalette(themeMode);
  const state = computeNowOrNext(blocks, nowMs);

  if (state.kind === 'empty') {
    return (
      <View
        testID="now-next-card"
        style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}
      >
        <Text style={[styles.eyebrow, { color: palette.textMuted }]}>TODAY STATUS</Text>
        <Text style={[styles.title, { color: palette.text }]}>All caught up</Text>
        <Text style={[styles.subtitle, { color: palette.textMuted }]}>
          Type a quick task above or tap + Add to schedule your next block.
        </Text>
      </View>
    );
  }

  const isNow = state.kind === 'now';
  return (
    <View
      testID="now-next-card"
      style={[
        styles.card,
        {
          backgroundColor: palette.card,
          borderColor: isNow ? palette.accent : palette.border,
          borderWidth: isNow ? 2 : 1,
        },
      ]}
    >
      <View style={styles.topRow}>
        <View
          style={[
            styles.badge,
            { backgroundColor: isNow ? palette.accent : palette.pillBg },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: isNow ? palette.accentText : palette.pillText },
            ]}
          >
            {isNow ? 'NOW' : 'NEXT UP'}
          </Text>
        </View>

        <Text testID="now-next-countdown" style={[styles.countdown, { color: palette.accent }]}>
          {isNow
            ? `${formatCountdown(state.remainingMinutes)} left`
            : `Starts in ${formatCountdown(state.startsInMinutes)}`}
        </Text>
      </View>

      <Text style={[styles.title, { color: palette.text }]}>{state.block.title}</Text>
      <Text style={[styles.subtitle, { color: palette.textMuted }]}>
        {formatIsoToLocalAmPm(state.block.startAt)} – {formatIsoToLocalAmPm(state.block.endAt)}
      </Text>

      {isNow ? (
        <Pressable
          testID="btn-now-complete"
          style={styles.completeBtn}
          onPress={() => onComplete(state.block)}
        >
          <Text style={styles.completeText}>Complete Now</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  countdown: {
    fontSize: 13,
    fontWeight: '700',
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    marginTop: 2,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  completeBtn: {
    marginTop: 8,
    backgroundColor: '#16a34a',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  completeText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});

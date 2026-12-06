import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ScheduleBlockRecord } from '@/data/db';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';

export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTomorrowDateIso(todayIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso.trim());
  if (!match) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + 1);
    return toLocalDateString(fallback);
  }
  const next = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1);
  return toLocalDateString(next);
}

export function isWithinBedtimeWindow(
  now: Date,
  sleepMinuteOfDay: number,
  graceMinutes: number = 90,
): boolean {
  if (Number.isNaN(now.getTime())) {
    return false;
  }
  const safeSleep = Math.max(0, Math.min(1439, Math.floor(sleepMinuteOfDay)));
  const safeGrace = Math.max(1, Math.min(720, Math.floor(graceMinutes)));
  const currentMin = now.getHours() * 60 + now.getMinutes();
  const endMin = safeSleep + safeGrace;
  if (endMin < 1440) {
    return currentMin >= safeSleep && currentMin < endMin;
  }
  const wrappedEnd = endMin % 1440;
  return currentMin >= safeSleep || currentMin < wrappedEnd;
}

export function buildTodayBaselineSummary(
  blocks: ScheduleBlockRecord[],
  todayIso: string,
): string {
  const todayBlocks = blocks
    .filter((b) => {
      if (b.deletedAt !== null) return false;
      const start = new Date(b.startAt);
      if (Number.isNaN(start.getTime())) return false;
      return toLocalDateString(start) === todayIso;
    })
    .sort((a, b) => a.startAt.localeCompare(b.startAt));

  if (todayBlocks.length === 0) {
    return 'Same baseline routine as today. Changes for tomorrow: ';
  }

  const parts = todayBlocks.map((b) => {
    const s = new Date(b.startAt);
    const e = new Date(b.endAt);
    const sHhmm = `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`;
    const eHhmm = `${String(e.getHours()).padStart(2, '0')}:${String(e.getMinutes()).padStart(2, '0')}`;
    return `${b.title} (${sHhmm}-${eHhmm})`;
  });

  return `Baseline from today: ${parts.join(', ')}. Changes for tomorrow: `;
}

export interface BedtimeCheckInModalProps {
  visible: boolean;
  todayIso: string;
  tomorrowIso: string;
  todayBlockCount: number;
  themeMode?: ThemeMode;
  onSameRoutineTomorrow: () => Promise<void>;
  onSomeChangesVoice: () => void;
  onDismiss: () => void;
}

export function BedtimeCheckInModal({
  visible,
  todayIso,
  tomorrowIso,
  todayBlockCount,
  themeMode = 'light',
  onSameRoutineTomorrow,
  onSomeChangesVoice,
  onDismiss,
}: BedtimeCheckInModalProps) {
  if (!visible) {
    return null;
  }

  const palette = getThemePalette(themeMode);

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View
          testID="bedtime-checkin-modal"
          style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}
        >
          <Text style={[styles.badge, { color: palette.accent }]}>BEDTIME CHECK-IN</Text>
          <Text style={[styles.title, { color: palette.text }]}>Plan Tomorrow ({tomorrowIso})</Text>
          <Text style={[styles.subtitle, { color: palette.textMuted }]}>
            Today ({todayIso}) had {todayBlockCount} scheduled{' '}
            {todayBlockCount === 1 ? 'block' : 'blocks'}. Keep the same routine tomorrow or speak
            any changes?
          </Text>

          <View style={styles.actions}>
            <Pressable
              testID="btn-same-routine-tomorrow"
              style={[styles.primaryBtn, { backgroundColor: '#16a34a' }]}
              onPress={() => void onSameRoutineTomorrow()}
            >
              <Text style={styles.primaryText}>Same Routine Tomorrow</Text>
            </Pressable>

            <Pressable
              testID="btn-some-changes-tomorrow"
              style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
              onPress={onSomeChangesVoice}
            >
              <Text style={styles.primaryText}>Some Changes (Voice)</Text>
            </Pressable>

            <Pressable
              testID="btn-dismiss-bedtime-checkin"
              style={[styles.dismissBtn, { borderColor: palette.border }]}
              onPress={onDismiss}
            >
              <Text style={[styles.dismissText, { color: palette.textMuted }]}>Not Now</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
    gap: 10,
  },
  badge: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  dismissBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  dismissText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

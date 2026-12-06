import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ReminderMode, ScheduleBlockRecord, VibrationIntensity } from '@/data/db';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';
import { formatIsoToLocalAmPm } from '@/features/shared/timeFormat';

export interface LoudReminderModalProps {
  block: ScheduleBlockRecord | null;
  themeMode?: ThemeMode;
  reminderMode?: ReminderMode;
  vibrationIntensity?: VibrationIntensity;
  isPreReminder?: boolean;
  onComplete: (block: ScheduleBlockRecord) => void;
  onSnooze5m: (block: ScheduleBlockRecord) => void;
  onDismiss: () => void;
}

export function LoudReminderModal({
  block,
  themeMode = 'light',
  reminderMode = 'loud_voice',
  vibrationIntensity = 'medium',
  isPreReminder = false,
  onComplete,
  onSnooze5m,
  onDismiss,
}: LoudReminderModalProps) {
  if (!block) {
    return null;
  }

  const palette = getThemePalette(themeMode);
  const intensityLabel =
    vibrationIntensity.charAt(0).toUpperCase() + vibrationIntensity.slice(1);
  const modeLabel =
    reminderMode === 'vibration_only'
      ? `Vibration • ${intensityLabel}`
      : 'Loud Reminder';
  const badgeLabel = isPreReminder ? `5 MIN HEADS-UP • ${modeLabel}` : modeLabel.toUpperCase();

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View
          testID="loud-reminder-modal"
          style={[
            styles.card,
            { backgroundColor: palette.card, borderColor: palette.accent },
          ]}
        >
          <View style={[styles.badge, { backgroundColor: palette.accent }]}>
            <Text testID="loud-reminder-mode-label" style={[styles.badgeText, { color: palette.accentText }]}>
              {badgeLabel}
            </Text>
          </View>

          <Text style={[styles.title, { color: palette.text }]}>{block.title}</Text>
          <Text style={[styles.timeText, { color: palette.textMuted }]}>
            {formatIsoToLocalAmPm(block.startAt)} – {formatIsoToLocalAmPm(block.endAt)}
          </Text>

          <View style={styles.actions}>
            <Pressable
              testID="btn-loud-complete"
              style={[styles.primaryBtn, { backgroundColor: '#16a34a' }]}
              onPress={() => onComplete(block)}
            >
              <Text style={styles.primaryText}>Mark Complete</Text>
            </Pressable>

            <Pressable
              testID="btn-loud-snooze"
              style={[styles.secondaryBtn, { backgroundColor: palette.pillBg }]}
              onPress={() => onSnooze5m(block)}
            >
              <Text style={[styles.secondaryText, { color: palette.pillText }]}>Snooze 5 min</Text>
            </Pressable>

            <Pressable
              testID="btn-loud-dismiss"
              style={[styles.dismissBtn, { borderColor: palette.border }]}
              onPress={onDismiss}
            >
              <Text style={[styles.secondaryText, { color: palette.textMuted }]}>Stop Alarm</Text>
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
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    borderRadius: 20,
    borderWidth: 2,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 4,
  },
  timeText: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 8,
  },
  actions: {
    width: '100%',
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
  secondaryBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  dismissBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

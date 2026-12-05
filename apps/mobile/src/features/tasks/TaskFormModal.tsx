import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { getThemePalette, type ThemeMode } from '@/features/shared/theme';
import {
  computeDurationMinutes,
  formatAmPm,
  localAmPmToHhMm24,
  type AmPmTimeParts,
} from '@/features/shared/timeFormat';
import type { SaveTaskInput } from '@/state/routineStore';

export interface TaskFormModalProps {
  visible: boolean;
  themeMode?: ThemeMode;
  initialValue?: Partial<SaveTaskInput> | null;
  onClose: () => void;
  onSave: (input: SaveTaskInput) => Promise<void>;
}

const PRIORITY_OPTIONS: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];

function TimeClockPicker({
  label,
  prefix,
  value,
  onChange,
  themeMode,
}: {
  label: string;
  prefix: string;
  value: AmPmTimeParts;
  onChange: (next: AmPmTimeParts) => void;
  themeMode: ThemeMode;
}) {
  const palette = getThemePalette(themeMode);

  return (
    <View style={styles.clockGroup}>
      <Text style={[styles.label, { color: palette.textMuted }]}>{label}</Text>
      <View style={styles.clockRow}>
        <TextInput
          testID={`${prefix}-hour`}
          style={[
            styles.clockInput,
            { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
          ]}
          value={String(value.hour12)}
          onChangeText={(t) => {
            const parsed = Number(t.replace(/\D/g, ''));
            onChange({ ...value, hour12: Number.isNaN(parsed) || parsed === 0 ? 12 : Math.min(12, parsed) });
          }}
          keyboardType="numeric"
          maxLength={2}
        />
        <Text style={[styles.clockColon, { color: palette.text }]}>:</Text>
        <TextInput
          testID={`${prefix}-minute`}
          style={[
            styles.clockInput,
            { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
          ]}
          value={String(value.minute).padStart(2, '0')}
          onChangeText={(t) => {
            const parsed = Number(t.replace(/\D/g, ''));
            onChange({ ...value, minute: Number.isNaN(parsed) ? 0 : Math.min(59, parsed) });
          }}
          keyboardType="numeric"
          maxLength={2}
        />
        <Pressable
          testID={`${prefix}-am`}
          style={[
            styles.meridiemBtn,
            { borderColor: palette.border, backgroundColor: palette.surface },
            value.meridiem === 'AM' && { backgroundColor: palette.accent, borderColor: palette.accent },
          ]}
          onPress={() => onChange({ ...value, meridiem: 'AM' })}
        >
          <Text
            style={[
              styles.meridiemText,
              { color: value.meridiem === 'AM' ? palette.accentText : palette.text },
            ]}
          >
            AM
          </Text>
        </Pressable>
        <Pressable
          testID={`${prefix}-pm`}
          style={[
            styles.meridiemBtn,
            { borderColor: palette.border, backgroundColor: palette.surface },
            value.meridiem === 'PM' && { backgroundColor: palette.accent, borderColor: palette.accent },
          ]}
          onPress={() => onChange({ ...value, meridiem: 'PM' })}
        >
          <Text
            style={[
              styles.meridiemText,
              { color: value.meridiem === 'PM' ? palette.accentText : palette.text },
            ]}
          >
            PM
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function TaskFormModal({
  visible,
  themeMode = 'light',
  initialValue = null,
  onClose,
  onSave,
}: TaskFormModalProps) {
  const palette = getThemePalette(themeMode);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [startClock, setStartClock] = useState<AmPmTimeParts>({
    hour12: 9,
    minute: 0,
    meridiem: 'AM',
  });
  const [endClock, setEndClock] = useState<AmPmTimeParts>({
    hour12: 10,
    minute: 0,
    meridiem: 'AM',
  });
  const [loudReminder, setLoudReminder] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [priorityLevel, setPriorityLevel] = useState<1 | 2 | 3 | 4>(2);
  const [category, setCategory] = useState('');
  const [deadlineAt, setDeadlineAt] = useState('');
  const [isFixed, setIsFixed] = useState(true);
  const [recurrenceEnabled, setRecurrenceEnabled] = useState(false);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<'daily' | 'weekly'>('daily');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setTitle(initialValue?.title ?? '');
      setNotes(initialValue?.notes ?? '');
      setStartClock({ hour12: 9, minute: 0, meridiem: 'AM' });
      setEndClock({ hour12: 10, minute: 0, meridiem: 'AM' });
      setLoudReminder(initialValue?.loudReminder ?? true);
      setPriorityLevel(initialValue?.priorityLevel ?? 2);
      setCategory(initialValue?.category ?? '');
      setDeadlineAt(initialValue?.deadlineAt ?? '');
      setIsFixed(initialValue?.isFixed ?? true);
      setRecurrenceEnabled(initialValue?.recurrence?.enabled ?? false);
      setRecurrenceFrequency(initialValue?.recurrence?.frequency ?? 'daily');
      setShowAdvanced(false);
      setErrorText(null);
    }
  }, [visible, initialValue]);

  const computedMinutes = computeDurationMinutes(startClock, endClock);

  const handleSave = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorText('Please enter a title (e.g. Study, Job).');
      return;
    }

    setErrorText(null);
    setIsSaving(true);
    try {
      await onSave({
        id: initialValue?.id,
        title: trimmed,
        notes: notes.trim() || undefined,
        estimatedMinutes: initialValue?.estimatedMinutes ?? computedMinutes,
        priorityLevel,
        category: category.trim() || undefined,
        deadlineAt: deadlineAt.trim() || null,
        isFixed,
        fixedStartTime: isFixed ? localAmPmToHhMm24(startClock) : undefined,
        loudReminder,
        recurrence: recurrenceEnabled
          ? { enabled: true, frequency: recurrenceFrequency }
          : undefined,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: palette.card }]}>
          <ScrollView>
            <Text style={[styles.title, { color: palette.text }]}>
              {initialValue?.id ? 'Edit Reminder / Task' : 'New Reminder / Task'}
            </Text>

            {errorText ? (
              <Text style={[styles.errorText, { color: palette.dangerText }]}>{errorText}</Text>
            ) : null}

            <Text style={[styles.label, { color: palette.textMuted }]}>Title</Text>
            <TextInput
              testID="task-input-title"
              style={[
                styles.input,
                { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
              ]}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Study, Job, Gym"
              placeholderTextColor={palette.textMuted}
            />

            <Text style={[styles.label, { color: palette.textMuted }]}>Notes (optional)</Text>
            <TextInput
              testID="task-input-notes"
              style={[
                styles.input,
                { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
              ]}
              value={notes}
              onChangeText={setNotes}
              placeholder="Quick note or chapters to cover..."
              placeholderTextColor={palette.textMuted}
            />

            <TimeClockPicker
              label="Start Time"
              prefix="start"
              value={startClock}
              onChange={setStartClock}
              themeMode={themeMode}
            />

            <TimeClockPicker
              label="End Time"
              prefix="end"
              value={endClock}
              onChange={setEndClock}
              themeMode={themeMode}
            />

            <Text style={[styles.durationHint, { color: palette.textMuted }]}>
              Scheduled: {formatAmPm(startClock)} – {formatAmPm(endClock)} ({computedMinutes}m)
            </Text>

            <View style={styles.switchRow}>
              <Text style={[styles.label, { color: palette.text }]}>
                Loud Reminder &amp; Voice Alert
              </Text>
              <Switch
                testID="task-switch-loud"
                value={loudReminder}
                onValueChange={setLoudReminder}
              />
            </View>

            <Pressable
              testID="btn-toggle-advanced"
              style={[styles.advancedToggle, { borderColor: palette.border }]}
              onPress={() => setShowAdvanced((prev) => !prev)}
            >
              <Text style={[styles.advancedToggleText, { color: palette.accent }]}>
                {showAdvanced ? 'Hide Advanced Options ▲' : 'More Options (Priority, Repeat, Fixed) ▼'}
              </Text>
            </Pressable>

            {showAdvanced ? (
              <View style={styles.advancedBox}>
                <Text style={[styles.label, { color: palette.textMuted }]}>Priority</Text>
                <View style={styles.chipRow}>
                  {PRIORITY_OPTIONS.map((level) => (
                    <Pressable
                      key={level}
                      testID={`priority-chip-${level}`}
                      style={[
                        styles.chip,
                        { borderColor: palette.border, backgroundColor: palette.surface },
                        priorityLevel === level && {
                          backgroundColor: palette.accent,
                          borderColor: palette.accent,
                        },
                      ]}
                      onPress={() => setPriorityLevel(level)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: priorityLevel === level ? palette.accentText : palette.text },
                        ]}
                      >
                        P{level}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.label, { color: palette.textMuted }]}>Category</Text>
                <TextInput
                  testID="task-input-category"
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      color: palette.text,
                    },
                  ]}
                  value={category}
                  onChangeText={setCategory}
                  placeholder="Study / Work / Personal"
                  placeholderTextColor={palette.textMuted}
                />

                <View style={styles.switchRow}>
                  <Text style={[styles.label, { color: palette.text }]}>Pin to Exact Clock Time</Text>
                  <Switch testID="task-switch-fixed" value={isFixed} onValueChange={setIsFixed} />
                </View>

                <View style={styles.switchRow}>
                  <Text style={[styles.label, { color: palette.text }]}>Repeat Task</Text>
                  <Switch
                    testID="task-switch-recurrence"
                    value={recurrenceEnabled}
                    onValueChange={setRecurrenceEnabled}
                  />
                </View>

                {recurrenceEnabled ? (
                  <View style={styles.chipRow}>
                    {(['daily', 'weekly'] as const).map((freq) => (
                      <Pressable
                        key={freq}
                        style={[
                          styles.chip,
                          { borderColor: palette.border, backgroundColor: palette.surface },
                          recurrenceFrequency === freq && {
                            backgroundColor: palette.accent,
                            borderColor: palette.accent,
                          },
                        ]}
                        onPress={() => setRecurrenceFrequency(freq)}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color:
                                recurrenceFrequency === freq ? palette.accentText : palette.text,
                            },
                          ]}
                        >
                          {freq.toUpperCase()}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                testID="btn-cancel-task"
                style={[styles.cancelButton, { borderColor: palette.border }]}
                onPress={onClose}
              >
                <Text style={[styles.cancelButtonText, { color: palette.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="btn-save-task"
                style={[styles.saveButton, { backgroundColor: palette.accent }]}
                onPress={() => void handleSave()}
                disabled={isSaving}
              >
                <Text style={[styles.saveButtonText, { color: palette.accentText }]}>
                  {isSaving ? 'Saving...' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 20,
    maxHeight: '92%',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 12,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  clockGroup: {
    marginTop: 6,
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clockInput: {
    width: 54,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
  },
  clockColon: {
    fontSize: 18,
    fontWeight: '700',
  },
  meridiemBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  meridiemText: {
    fontSize: 13,
    fontWeight: '700',
  },
  durationHint: {
    fontSize: 12,
    marginTop: 8,
    fontWeight: '500',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  advancedToggle: {
    marginTop: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  advancedToggleText: {
    fontSize: 13,
    fontWeight: '600',
  },
  advancedBox: {
    gap: 6,
    paddingBottom: 6,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelButtonText: {
    fontWeight: '600',
  },
  saveButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  saveButtonText: {
    fontWeight: '700',
  },
});

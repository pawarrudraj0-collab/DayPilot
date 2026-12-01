import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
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
import { z } from 'zod';

import { createZodResolver } from '@/features/shared/zodValidation';
import type { SaveTaskInput } from '@/state/routineStore';

const taskFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required'),
  estimatedMinutes: z.coerce
    .number()
    .int()
    .min(5, 'At least 5 minutes')
    .max(480, 'Max 480 minutes'),
  priorityLevel: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  category: z.string().optional(),
  deadlineAt: z.string().optional(),
  isFixed: z.boolean(),
  fixedStartTime: z.string().optional(),
  recurrenceEnabled: z.boolean(),
  recurrenceFrequency: z.enum(['daily', 'weekly']),
});

type TaskFormValues = z.infer<typeof taskFormSchema>;

export interface TaskFormModalProps {
  visible: boolean;
  initialValue?: Partial<SaveTaskInput> | null;
  onClose: () => void;
  onSave: (input: SaveTaskInput) => Promise<void>;
}

const PRIORITY_OPTIONS: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];

export function TaskFormModal({
  visible,
  initialValue = null,
  onClose,
  onSave,
}: TaskFormModalProps) {
  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<TaskFormValues>({
    resolver: createZodResolver(taskFormSchema),
    defaultValues: {
      title: initialValue?.title ?? '',
      estimatedMinutes: initialValue?.estimatedMinutes ?? 30,
      priorityLevel: initialValue?.priorityLevel ?? 2,
      category: initialValue?.category ?? '',
      deadlineAt: initialValue?.deadlineAt ?? '',
      isFixed: initialValue?.isFixed ?? false,
      fixedStartTime: initialValue?.fixedStartTime ?? '09:00',
      recurrenceEnabled: initialValue?.recurrence?.enabled ?? false,
      recurrenceFrequency: initialValue?.recurrence?.frequency ?? 'daily',
    },
  });

  useEffect(() => {
    if (visible) {
      reset({
        title: initialValue?.title ?? '',
        estimatedMinutes: initialValue?.estimatedMinutes ?? 30,
        priorityLevel: initialValue?.priorityLevel ?? 2,
        category: initialValue?.category ?? '',
        deadlineAt: initialValue?.deadlineAt ?? '',
        isFixed: initialValue?.isFixed ?? false,
        fixedStartTime: initialValue?.fixedStartTime ?? '09:00',
        recurrenceEnabled: initialValue?.recurrence?.enabled ?? false,
        recurrenceFrequency: initialValue?.recurrence?.frequency ?? 'daily',
      });
    }
  }, [visible, initialValue, reset]);

  const isFixed = watch('isFixed');
  const recurrenceEnabled = watch('recurrenceEnabled');

  const onSubmit = async (values: TaskFormValues) => {
    await onSave({
      id: initialValue?.id,
      title: values.title.trim(),
      estimatedMinutes: values.estimatedMinutes,
      priorityLevel: values.priorityLevel,
      category: values.category?.trim() || undefined,
      deadlineAt: values.deadlineAt?.trim() || null,
      isFixed: values.isFixed,
      fixedStartTime: values.isFixed ? values.fixedStartTime : undefined,
      recurrence: values.recurrenceEnabled
        ? { enabled: true, frequency: values.recurrenceFrequency }
        : undefined,
    });
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView>
            <Text style={styles.title}>{initialValue?.id ? 'Edit Task' : 'New Task'}</Text>

            <Text style={styles.label}>Title</Text>
            <Controller
              control={control}
              name="title"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  testID="task-input-title"
                  style={styles.input}
                  value={value}
                  onChangeText={onChange}
                  placeholder="e.g. Finish project proposal"
                />
              )}
            />
            {errors.title ? <Text style={styles.errorText}>{errors.title.message}</Text> : null}

            <View style={styles.row}>
              <View style={styles.half}>
                <Text style={styles.label}>Estimated Minutes</Text>
                <Controller
                  control={control}
                  name="estimatedMinutes"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      testID="task-input-minutes"
                      style={styles.input}
                      value={String(value)}
                      onChangeText={onChange}
                      keyboardType="numeric"
                    />
                  )}
                />
                {errors.estimatedMinutes ? (
                  <Text style={styles.errorText}>{errors.estimatedMinutes.message}</Text>
                ) : null}
              </View>

              <View style={styles.half}>
                <Text style={styles.label}>Category</Text>
                <Controller
                  control={control}
                  name="category"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      testID="task-input-category"
                      style={styles.input}
                      value={value ?? ''}
                      onChangeText={onChange}
                      placeholder="Work / Personal"
                    />
                  )}
                />
              </View>
            </View>

            <Text style={styles.label}>Priority (1 = Highest, 4 = Lowest)</Text>
            <Controller
              control={control}
              name="priorityLevel"
              render={({ field: { onChange, value } }) => (
                <View style={styles.chipRow}>
                  {PRIORITY_OPTIONS.map((level) => (
                    <Pressable
                      key={level}
                      testID={`priority-chip-${level}`}
                      style={[styles.chip, value === level && styles.chipActive]}
                      onPress={() => onChange(level)}
                    >
                      <Text style={[styles.chipText, value === level && styles.chipTextActive]}>
                        P{level}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            />

            <Text style={styles.label}>Deadline (optional ISO UTC)</Text>
            <Controller
              control={control}
              name="deadlineAt"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  testID="task-input-deadline"
                  style={styles.input}
                  value={value ?? ''}
                  onChangeText={onChange}
                  placeholder="2026-12-01T15:00:00.000Z"
                />
              )}
            />

            <View style={styles.switchRow}>
              <Text style={styles.label}>Fixed Time Block</Text>
              <Controller
                control={control}
                name="isFixed"
                render={({ field: { onChange, value } }) => (
                  <Switch testID="task-switch-fixed" value={value} onValueChange={onChange} />
                )}
              />
            </View>

            {isFixed ? (
              <View>
                <Text style={styles.label}>Fixed Start Time (HH:MM)</Text>
                <Controller
                  control={control}
                  name="fixedStartTime"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      testID="task-input-fixedStart"
                      style={styles.input}
                      value={value ?? '09:00'}
                      onChangeText={onChange}
                      placeholder="09:00"
                    />
                  )}
                />
              </View>
            ) : null}

            <View style={styles.switchRow}>
              <Text style={styles.label}>Repeat Task</Text>
              <Controller
                control={control}
                name="recurrenceEnabled"
                render={({ field: { onChange, value } }) => (
                  <Switch testID="task-switch-recurrence" value={value} onValueChange={onChange} />
                )}
              />
            </View>

            {recurrenceEnabled ? (
              <Controller
                control={control}
                name="recurrenceFrequency"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.chipRow}>
                    {(['daily', 'weekly'] as const).map((freq) => (
                      <Pressable
                        key={freq}
                        style={[styles.chip, value === freq && styles.chipActive]}
                        onPress={() => onChange(freq)}
                      >
                        <Text style={[styles.chipText, value === freq && styles.chipTextActive]}>
                          {freq.toUpperCase()}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              />
            ) : null}

            <View style={styles.actions}>
              <Pressable testID="btn-cancel-task" style={styles.cancelButton} onPress={onClose}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="btn-save-task"
                style={styles.saveButton}
                onPress={() => void handleSubmit(onSubmit)()}
                disabled={isSubmitting}
              >
                <Text style={styles.saveButtonText}>
                  {isSubmitting ? 'Saving...' : 'Save Task'}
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
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    maxHeight: '90%',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0f172a',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  half: {
    flex: 1,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  chipActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  errorText: {
    color: '#dc2626',
    fontSize: 12,
    marginTop: 4,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#334155',
    fontWeight: '600',
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#ffffff',
    fontWeight: '600',
  },
});

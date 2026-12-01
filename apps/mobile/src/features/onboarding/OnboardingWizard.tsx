import { Controller, useForm } from 'react-hook-form';
import {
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
import type { SaveOnboardingInput } from '@/state/routineStore';

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const onboardingSchema = z.object({
  wakeTime: z.string().regex(HHMM_REGEX, 'Use HH:MM format (e.g. 08:00)'),
  sleepTime: z.string().regex(HHMM_REGEX, 'Use HH:MM format (e.g. 22:00)'),
  quietStart: z.string().regex(HHMM_REGEX, 'Use HH:MM format (e.g. 22:00)'),
  quietEnd: z.string().regex(HHMM_REGEX, 'Use HH:MM format (e.g. 07:00)'),
  defaultBufferMinutes: z.coerce
    .number()
    .int()
    .min(0, 'Buffer must be 0 or greater')
    .max(120, 'Buffer must be 120 minutes or less'),
  timezone: z.string().min(1, 'Timezone is required'),
  initialTaskTitle: z.string().optional(),
  initialTaskMinutes: z.coerce.number().int().min(5).max(480).optional(),
  initialTaskFixed: z.boolean().optional(),
  initialTaskStartTime: z.string().optional(),
});

type OnboardingFormValues = z.infer<typeof onboardingSchema>;

export interface OnboardingWizardProps {
  onSubmitOnboarding: (input: SaveOnboardingInput) => Promise<void>;
  isSaving?: boolean;
  error?: string | null;
}

export function OnboardingWizard({
  onSubmitOnboarding,
  isSaving = false,
  error = null,
}: OnboardingWizardProps) {
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<OnboardingFormValues>({
    resolver: createZodResolver(onboardingSchema),
    defaultValues: {
      wakeTime: '08:00',
      sleepTime: '22:00',
      quietStart: '22:00',
      quietEnd: '07:00',
      defaultBufferMinutes: 10,
      timezone: defaultTimezone,
      initialTaskTitle: '',
      initialTaskMinutes: 30,
      initialTaskFixed: false,
      initialTaskStartTime: '09:00',
    },
  });

  const isFixed = watch('initialTaskFixed');

  const onSubmit = async (values: OnboardingFormValues) => {
    const trimmedTitle = values.initialTaskTitle?.trim();
    const initialTasks =
      trimmedTitle && trimmedTitle.length > 0
        ? [
            {
              title: trimmedTitle,
              estimatedMinutes: values.initialTaskMinutes ?? 30,
              isFixed: Boolean(values.initialTaskFixed),
              fixedStartTime: values.initialTaskFixed ? values.initialTaskStartTime : undefined,
              priority: 2 as const,
            },
          ]
        : [];

    await onSubmitOnboarding({
      wakeTime: values.wakeTime,
      sleepTime: values.sleepTime,
      quietStart: values.quietStart,
      quietEnd: values.quietEnd,
      defaultBufferMinutes: values.defaultBufferMinutes,
      timezone: values.timezone.trim(),
      initialTasks,
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Set up your daily routine</Text>
      <Text style={styles.subheading}>
        Configure your active hours, buffer gaps, and an optional starter task.
      </Text>

      {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

      <View style={styles.row}>
        <View style={styles.fieldHalf}>
          <Text style={styles.label}>Wake Time (HH:MM)</Text>
          <Controller
            control={control}
            name="wakeTime"
            render={({ field: { onChange, value } }) => (
              <TextInput
                testID="input-wakeTime"
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="08:00"
              />
            )}
          />
          {errors.wakeTime ? <Text style={styles.fieldError}>{errors.wakeTime.message}</Text> : null}
        </View>

        <View style={styles.fieldHalf}>
          <Text style={styles.label}>Sleep Time (HH:MM)</Text>
          <Controller
            control={control}
            name="sleepTime"
            render={({ field: { onChange, value } }) => (
              <TextInput
                testID="input-sleepTime"
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="22:00"
              />
            )}
          />
          {errors.sleepTime ? (
            <Text style={styles.fieldError}>{errors.sleepTime.message}</Text>
          ) : null}
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.fieldHalf}>
          <Text style={styles.label}>Quiet Start (HH:MM)</Text>
          <Controller
            control={control}
            name="quietStart"
            render={({ field: { onChange, value } }) => (
              <TextInput
                testID="input-quietStart"
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="22:00"
              />
            )}
          />
          {errors.quietStart ? (
            <Text style={styles.fieldError}>{errors.quietStart.message}</Text>
          ) : null}
        </View>

        <View style={styles.fieldHalf}>
          <Text style={styles.label}>Quiet End (HH:MM)</Text>
          <Controller
            control={control}
            name="quietEnd"
            render={({ field: { onChange, value } }) => (
              <TextInput
                testID="input-quietEnd"
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="07:00"
              />
            )}
          />
          {errors.quietEnd ? <Text style={styles.fieldError}>{errors.quietEnd.message}</Text> : null}
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.fieldHalf}>
          <Text style={styles.label}>Default Buffer (min)</Text>
          <Controller
            control={control}
            name="defaultBufferMinutes"
            render={({ field: { onChange, value } }) => (
              <TextInput
                testID="input-buffer"
                style={styles.input}
                value={String(value)}
                onChangeText={(text) => onChange(text)}
                keyboardType="numeric"
                placeholder="10"
              />
            )}
          />
          {errors.defaultBufferMinutes ? (
            <Text style={styles.fieldError}>{errors.defaultBufferMinutes.message}</Text>
          ) : null}
        </View>

        <View style={styles.fieldHalf}>
          <Text style={styles.label}>Timezone (IANA)</Text>
          <Controller
            control={control}
            name="timezone"
            render={({ field: { onChange, value } }) => (
              <TextInput
                testID="input-timezone"
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="UTC"
              />
            )}
          />
          {errors.timezone ? <Text style={styles.fieldError}>{errors.timezone.message}</Text> : null}
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Optional Starter Routine Item</Text>
        <Controller
          control={control}
          name="initialTaskTitle"
          render={({ field: { onChange, value } }) => (
            <TextInput
              testID="input-initialTaskTitle"
              style={styles.input}
              value={value ?? ''}
              onChangeText={onChange}
              placeholder="e.g. Morning Deep Work"
            />
          )}
        />

        <View style={styles.switchRow}>
          <Text style={styles.label}>Fixed time block?</Text>
          <Controller
            control={control}
            name="initialTaskFixed"
            render={({ field: { onChange, value } }) => (
              <Switch value={Boolean(value)} onValueChange={onChange} />
            )}
          />
        </View>

        {isFixed ? (
          <View style={styles.field}>
            <Text style={styles.label}>Fixed Start Time (HH:MM)</Text>
            <Controller
              control={control}
              name="initialTaskStartTime"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  style={styles.input}
                  value={value ?? '09:00'}
                  onChangeText={onChange}
                  placeholder="09:00"
                />
              )}
            />
          </View>
        ) : null}
      </View>

      <Pressable
        testID="btn-save-onboarding"
        style={[styles.primaryButton, isSaving && styles.disabledButton]}
        onPress={() => void handleSubmit(onSubmit)()}
        disabled={isSaving}
      >
        <Text style={styles.primaryButtonText}>
          {isSaving ? 'Saving...' : 'Save & Build Today'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    backgroundColor: '#f8fafc',
    flexGrow: 1,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 6,
  },
  subheading: {
    fontSize: 14,
    color: '#475569',
    marginBottom: 20,
  },
  errorBanner: {
    backgroundColor: '#fee2e2',
    color: '#991b1b',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  fieldHalf: {
    flex: 1,
  },
  field: {
    marginTop: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0f172a',
  },
  fieldError: {
    color: '#dc2626',
    fontSize: 12,
    marginTop: 4,
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 14,
    marginTop: 6,
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 10,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  primaryButton: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  disabledButton: {
    opacity: 0.6,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
});

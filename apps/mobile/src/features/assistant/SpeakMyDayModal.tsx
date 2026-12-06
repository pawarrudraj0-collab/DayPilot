import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { SyncApiClient } from '@/data/sync';
import { getThemePalette, type ThemeMode } from '@/features/shared/theme';
import type { SaveTaskInput } from '@/state/routineStore';

import {
  generateRoutineArchitectPlan,
  variantToSaveTaskInputs,
  type RoutineArchitectPlan,
} from './routineArchitectClient';

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface SpeakMyDayModalProps {
  visible: boolean;
  timezone: string;
  referenceDate: string;
  targetDate?: string;
  planningLabel?: string;
  initialTranscript?: string;
  wakeTime?: string;
  sleepTime?: string;
  existingAnchors?: string[];
  themeMode?: ThemeMode;
  apiClient?: SyncApiClient;
  onClose: () => void;
  onApprovePlan: (items: SaveTaskInput[]) => Promise<void>;
}

const EXAMPLE_ROUTINE =
  'Wake up at 5:45 AM, college 9 AM to 4 PM with lunch included, home at 5 PM, freshen up, chores, revision, home workout, dinner, and drink 3L water.';

export function SpeakMyDayModal({
  visible,
  timezone,
  referenceDate,
  targetDate,
  planningLabel,
  initialTranscript,
  wakeTime,
  sleepTime,
  existingAnchors,
  themeMode = 'light',
  apiClient,
  onClose,
  onApprovePlan,
}: SpeakMyDayModalProps) {
  const palette = getThemePalette(themeMode);
  const [transcript, setTranscript] = useState(initialTranscript ?? '');
  const [isListening, setIsListening] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [plan, setPlan] = useState<RoutineArchitectPlan | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<'option_a' | 'option_b'>('option_a');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => {
    if (visible && initialTranscript && !transcript.trim()) {
      setTranscript(initialTranscript);
    }
    if (!visible && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
    }
  }, [visible, initialTranscript, transcript]);

  const handleToggleVoice = () => {
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
      return;
    }

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRecognition;
        webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
      };
      const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
      if (SpeechCtor) {
        const recognition = new SpeechCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognition.onresult = (event) => {
          const chunks: string[] = [];
          for (let i = 0; i < event.results.length; i += 1) {
            const item = event.results[i]?.[0]?.transcript;
            if (item) chunks.push(item.trim());
          }
          setTranscript(chunks.join(' '));
        };
        recognition.onerror = () => {
          setIsListening(false);
          setStatusMessage('Microphone unavailable — you can edit or type your routine below.');
        };
        recognition.onend = () => {
          setIsListening(false);
        };
        recognitionRef.current = recognition;
        setStatusMessage('Listening... speak your day naturally.');
        setIsListening(true);
        recognition.start();
        return;
      }
    }

    setStatusMessage(
      'Use your keyboard microphone to dictate, or type/edit your routine transcript below.',
    );
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setStatusMessage(null);
    try {
      const result = await generateRoutineArchitectPlan({
        transcript,
        timezone,
        referenceDate: targetDate ?? referenceDate,
        wakeTime,
        sleepTime,
        existingAnchors,
        apiClient,
      });
      setPlan(result.plan);
      setSelectedVariant('option_a');
      setStatusMessage(
        result.usedAi
          ? 'AI Routine Architect built 2 options for your day.'
          : result.reason ?? 'Generated routine plan.',
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApprove = async () => {
    if (!plan) return;
    setIsApproving(true);
    try {
      const items = variantToSaveTaskInputs(plan, selectedVariant, targetDate);
      await onApprovePlan(items);
      setPlan(null);
      setTranscript('');
      onClose();
    } finally {
      setIsApproving(false);
    }
  };

  const activeVariant = plan?.variants.find((v) => v.id === selectedVariant) ?? plan?.variants[0];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <Text style={[styles.title, { color: palette.text }]}>
              {planningLabel ?? 'Speak My Day'}
            </Text>
            <Text style={[styles.subtitle, { color: palette.textMuted }]}>
              Describe your wake-up, classes or work, evening tasks, and water goal. Review Option A
              or B before anything is scheduled.
            </Text>

            <View style={styles.voiceRow}>
              <Pressable
                testID="btn-voice-record"
                style={[
                  styles.voiceButton,
                  {
                    backgroundColor: isListening ? '#DC2626' : palette.accent,
                  },
                ]}
                onPress={handleToggleVoice}
              >
                <Text style={styles.voiceButtonText}>
                  {isListening ? 'Stop Listening' : 'Start Mic'}
                </Text>
              </Pressable>
              <Pressable
                testID="btn-fill-example-routine"
                style={[styles.exampleButton, { backgroundColor: palette.pillBg }]}
                onPress={() => setTranscript(EXAMPLE_ROUTINE)}
              >
                <Text style={[styles.exampleButtonText, { color: palette.pillText }]}>
                  Fill Example
                </Text>
              </Pressable>
            </View>

            <TextInput
              testID="input-speak-my-day-transcript"
              value={transcript}
              onChangeText={setTranscript}
              placeholder="e.g. Wake up at 5:45 AM, college 9 AM to 4 PM with lunch, home at 5 PM, chores, revision, workout, dinner, drink 3L water"
              placeholderTextColor={palette.textMuted}
              multiline
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.surface,
                },
              ]}
            />

            {statusMessage ? (
              <Text testID="speak-my-day-status" style={[styles.statusText, { color: palette.textMuted }]}>
                {statusMessage}
              </Text>
            ) : null}

            <Pressable
              testID="btn-generate-routine-plan"
              style={[
                styles.generateButton,
                { backgroundColor: palette.accent, opacity: isGenerating || !transcript.trim() ? 0.6 : 1 },
              ]}
              disabled={isGenerating || !transcript.trim()}
              onPress={() => void handleGenerate()}
            >
              {isGenerating ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.generateButtonText}>Build My Routine Preview</Text>
              )}
            </Pressable>

            {plan ? (
              <View style={[styles.previewBox, { borderColor: palette.border, backgroundColor: palette.surface }]}>
                <Text style={[styles.previewHeading, { color: palette.text }]}>
                  Recommended Routine Preview
                </Text>
                <Text style={[styles.previewMeta, { color: palette.textMuted }]}>
                  Wake {plan.wake_time} • Sleep {plan.sleep_time} • {plan.water_goal_liters}L water (
                  {plan.hydration_reminders.length} checkpoints)
                </Text>

                <View style={styles.variantRow}>
                  {plan.variants.map((variant) => {
                    const active = variant.id === selectedVariant;
                    return (
                      <Pressable
                        key={variant.id}
                        testID={`btn-variant-${variant.id}`}
                        style={[
                          styles.variantChip,
                          {
                            borderColor: active ? palette.accent : palette.border,
                            backgroundColor: active ? palette.accent : palette.card,
                          },
                        ]}
                        onPress={() => setSelectedVariant(variant.id)}
                      >
                        <Text
                          style={[
                            styles.variantChipText,
                            { color: active ? '#FFFFFF' : palette.text },
                          ]}
                        >
                          {variant.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {activeVariant ? (
                  <View style={styles.timelinePreview}>
                    <Text style={[styles.variantSummary, { color: palette.textMuted }]}>
                      {activeVariant.summary}
                    </Text>
                    {activeVariant.items.map((item, idx) => (
                      <View key={`${item.title}-${idx}`} style={styles.previewRow}>
                        <Text style={[styles.previewTime, { color: palette.accent }]}>
                          {item.fixed_start_time ?? 'Flex'}
                        </Text>
                        <Text style={[styles.previewTitle, { color: palette.text }]}>
                          {item.title} ({item.estimated_minutes}m)
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {plan.hydration_reminders.length > 0 ? (
                  <View style={styles.hydrationSection}>
                    <Text style={[styles.hydrationHeading, { color: palette.text }]}>
                      Water Checkpoints
                    </Text>
                    <Text style={[styles.hydrationTimes, { color: palette.textMuted }]}>
                      {plan.hydration_reminders
                        .map((h) => `${h.time} (${h.amount_ml}ml)`)
                        .join(' • ')}
                    </Text>
                  </View>
                ) : null}

                <Pressable
                  testID="btn-approve-routine-plan"
                  style={[styles.approveButton, { opacity: isApproving ? 0.6 : 1 }]}
                  disabled={isApproving}
                  onPress={() => void handleApprove()}
                >
                  <Text style={styles.approveButtonText}>
                    {isApproving ? 'Scheduling...' : 'Approve & Schedule My Day'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable testID="btn-close-speak-my-day" style={styles.cancelButton} onPress={onClose}>
              <Text style={[styles.cancelText, { color: palette.textMuted }]}>Close</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '92%',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 24,
  },
  scrollContent: {
    gap: 12,
    paddingBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  voiceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  voiceButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  voiceButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  exampleButton: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'center',
  },
  exampleButtonText: {
    fontWeight: '600',
    fontSize: 13,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 92,
    padding: 12,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  generateButton: {
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  generateButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  previewHeading: {
    fontSize: 16,
    fontWeight: '800',
  },
  previewMeta: {
    fontSize: 12,
    fontWeight: '600',
  },
  variantRow: {
    gap: 8,
  },
  variantChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  variantChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  timelinePreview: {
    gap: 6,
  },
  variantSummary: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  previewRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  previewTime: {
    width: 48,
    fontSize: 12,
    fontWeight: '700',
  },
  previewTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  hydrationSection: {
    gap: 4,
    paddingTop: 4,
  },
  hydrationHeading: {
    fontSize: 13,
    fontWeight: '700',
  },
  hydrationTimes: {
    fontSize: 12,
    lineHeight: 17,
  },
  approveButton: {
    backgroundColor: '#16A34A',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  approveButtonText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 15,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    fontWeight: '600',
    fontSize: 14,
  },
});

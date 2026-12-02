import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ScheduleBlockRecord, TaskRecord, UserPreferences } from '@/data/db';
import type { SyncApiClient } from '@/data/sync';
import {
  buildRescheduleProposal,
  type RescheduleProposal,
  type ScheduleBlockInput,
  type SchedulerPreferences,
  type TaskInput,
} from '@/domain/scheduler';
import { parseNaturalLanguageTask } from '@/features/assistant/nlTaskParser';
import {
  minutesToHhmm,
  priorityLevelToDomain,
  type SaveTaskInput,
} from '@/state/routineStore';

export interface QuickCaptureSheetProps {
  visible: boolean;
  targetDateIso: string;
  preferences: UserPreferences | null;
  quietStart: string;
  quietEnd: string;
  existingTasks: TaskRecord[];
  existingBlocks: ScheduleBlockRecord[];
  token?: string | null;
  apiClient?: SyncApiClient;
  onClose: () => void;
  onFallbackManual: () => void;
  onConfirmProposal: (input: SaveTaskInput) => Promise<void>;
}

function buildDeterministicPreview(
  proposalInput: SaveTaskInput,
  targetDateIso: string,
  preferences: UserPreferences | null,
  quietStart: string,
  quietEnd: string,
  existingTasks: TaskRecord[],
  existingBlocks: ScheduleBlockRecord[],
): RescheduleProposal {
  const schedPrefs: SchedulerPreferences = {
    timezone: preferences?.timezone ?? 'UTC',
    workStartTime: preferences ? minutesToHhmm(preferences.workStartMinute) : '09:00',
    workEndTime: preferences ? minutesToHhmm(preferences.workEndMinute) : '17:00',
    quietHoursStart: quietStart || null,
    quietHoursEnd: quietEnd || null,
    defaultBufferMinutes: preferences?.defaultBufferMinutes ?? 10,
  };

  const taskInputs: TaskInput[] = existingTasks
    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
    .map((t) => ({
      id: t.id,
      title: t.title,
      estimatedMinutes: t.estimatedMinutes,
      priority: t.priority,
      deadlineAt: t.dueAt,
      createdAt: t.createdAt,
    }));

  taskInputs.push({
    id: 'ai-preview-task',
    title: proposalInput.title,
    estimatedMinutes: proposalInput.estimatedMinutes,
    priority: priorityLevelToDomain(proposalInput.priorityLevel),
    deadlineAt: proposalInput.deadlineAt ?? null,
    createdAt: new Date().toISOString(),
  });

  const blockInputs: ScheduleBlockInput[] = existingBlocks.map((b) => ({
    id: b.id,
    taskId: b.taskId,
    title: b.title,
    startAt: b.startAt,
    endAt: b.endAt,
    status: b.status,
    isLocked: b.isLocked,
    source: b.isLocked ? 'fixed' : 'flexible',
  }));

  return buildRescheduleProposal({
    trigger: 'task_added',
    targetDateIso,
    preferences: schedPrefs,
    tasks: taskInputs,
    existingBlocks: blockInputs,
  });
}

export function QuickCaptureSheet({
  visible,
  targetDateIso,
  preferences,
  quietStart,
  quietEnd,
  existingTasks,
  existingBlocks,
  token,
  apiClient,
  onClose,
  onFallbackManual,
  onConfirmProposal,
}: QuickCaptureSheetProps) {
  const [text, setText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [proposalInput, setProposalInput] = useState<SaveTaskInput | null>(null);
  const [schedulePreview, setSchedulePreview] = useState<RescheduleProposal | null>(null);

  const resetState = () => {
    setText('');
    setFallbackReason(null);
    setProposalInput(null);
    setSchedulePreview(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleParse = async () => {
    setIsParsing(true);
    setFallbackReason(null);
    setProposalInput(null);
    setSchedulePreview(null);

    const result = await parseNaturalLanguageTask({
      text,
      timezone: preferences?.timezone ?? 'UTC',
      referenceDate: targetDateIso,
      token,
      apiClient,
    });

    setIsParsing(false);

    if (!result.ok || !result.proposalInput) {
      setFallbackReason(result.fallbackReason ?? 'AI capture unavailable.');
      return;
    }

    const preview = buildDeterministicPreview(
      result.proposalInput,
      targetDateIso,
      preferences,
      quietStart,
      quietEnd,
      existingTasks,
      existingBlocks,
    );

    setProposalInput(result.proposalInput);
    setSchedulePreview(preview);
  };

  const handleConfirm = async () => {
    if (!proposalInput) return;
    setIsConfirming(true);
    try {
      await onConfirmProposal(proposalInput);
      resetState();
      onClose();
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView>
            <Text style={styles.heading}>AI Quick Capture</Text>
            <Text style={styles.subheading}>
              Describe a task in plain language. You will preview the deterministic schedule before
              anything is saved.
            </Text>

            <TextInput
              testID="ai-input-text"
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="e.g. Study Linear Algebra for 45m high priority"
              multiline
              maxLength={500}
            />

            <Pressable
              testID="btn-ai-parse"
              style={[styles.primaryButton, isParsing && styles.disabled]}
              onPress={() => void handleParse()}
              disabled={isParsing}
            >
              <Text style={styles.primaryText}>
                {isParsing ? 'Parsing...' : 'Parse Proposal'}
              </Text>
            </Pressable>

            {fallbackReason ? (
              <View testID="ai-fallback-box" style={styles.fallbackBox}>
                <Text style={styles.fallbackText}>{fallbackReason}</Text>
                <Pressable
                  testID="btn-ai-fallback-manual"
                  style={styles.secondaryButton}
                  onPress={() => {
                    resetState();
                    onClose();
                    onFallbackManual();
                  }}
                >
                  <Text style={styles.secondaryText}>Open Manual Task Form</Text>
                </Pressable>
              </View>
            ) : null}

            {proposalInput && schedulePreview ? (
              <View testID="ai-proposal-preview" style={styles.previewCard}>
                <Text style={styles.previewTitle}>{proposalInput.title}</Text>
                <Text style={styles.previewMeta}>
                  {proposalInput.estimatedMinutes}m • Priority P{proposalInput.priorityLevel} •{' '}
                  {proposalInput.isFixed ? 'Fixed' : 'Flexible'}
                </Text>

                {schedulePreview.proposedBlocks
                  .filter((b) => b.taskId === 'ai-preview-task')
                  .map((b) => (
                    <Text key={b.id} style={styles.slotText}>
                      Proposed Slot: {b.startAt.slice(11, 16)} – {b.endAt.slice(11, 16)} UTC
                    </Text>
                  ))}

                {schedulePreview.movedDiffs.length > 0 ? (
                  <Text style={styles.diffNote}>
                    Moves {schedulePreview.movedDiffs.length} existing block(s)
                  </Text>
                ) : null}

                {schedulePreview.conflicts.length > 0 ? (
                  <Text style={styles.conflictNote}>
                    Conflicts: {schedulePreview.conflicts.map((c) => c.reason).join(', ')}
                  </Text>
                ) : null}

                <View style={styles.actionsRow}>
                  <Pressable
                    testID="btn-ai-discard"
                    style={styles.secondaryButton}
                    onPress={handleClose}
                  >
                    <Text style={styles.secondaryText}>Discard</Text>
                  </Pressable>
                  <Pressable
                    testID="btn-ai-confirm"
                    style={[styles.confirmButton, isConfirming && styles.disabled]}
                    onPress={() => void handleConfirm()}
                    disabled={isConfirming}
                  >
                    <Text style={styles.primaryText}>
                      {isConfirming ? 'Saving...' : 'Confirm & Save'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {!proposalInput ? (
              <Pressable testID="btn-ai-close" style={styles.closeLink} onPress={handleClose}>
                <Text style={styles.closeLinkText}>Close</Text>
              </Pressable>
            ) : null}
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
    maxHeight: '88%',
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
  },
  subheading: {
    fontSize: 13,
    color: '#475569',
    marginTop: 4,
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    padding: 12,
    minHeight: 72,
    fontSize: 15,
    color: '#0f172a',
    marginBottom: 12,
  },
  primaryButton: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmButton: {
    flex: 1,
    backgroundColor: '#16a34a',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  disabled: {
    opacity: 0.6,
  },
  fallbackBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
    gap: 8,
  },
  fallbackText: {
    fontSize: 13,
    color: '#991b1b',
  },
  previewCard: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    padding: 14,
    marginTop: 14,
    gap: 6,
  },
  previewTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  previewMeta: {
    fontSize: 13,
    color: '#475569',
  },
  slotText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2563eb',
  },
  diffNote: {
    fontSize: 12,
    color: '#92400e',
  },
  conflictNote: {
    fontSize: 12,
    color: '#dc2626',
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  secondaryButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#ffffff',
  },
  secondaryText: {
    color: '#334155',
    fontWeight: '600',
    fontSize: 14,
  },
  closeLink: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  closeLinkText: {
    color: '#64748b',
    fontWeight: '600',
  },
});

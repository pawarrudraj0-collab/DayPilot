import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ScheduleBlockRecord } from '@/data/db';
import { QuickCaptureSheet } from '@/features/assistant/QuickCaptureSheet';
import { TaskFormModal } from '@/features/tasks/TaskFormModal';
import { ReschedulePreviewModal } from '@/features/timeline/ReschedulePreviewModal';
import { TodayTimeline } from '@/features/timeline/TodayTimeline';
import {
  domainPriorityToLevel,
  useRoutineStore,
  type SaveTaskInput,
} from '@/state/routineStore';

export default function TodayScreen() {
  const router = useRouter();
  const {
    isLoading,
    error,
    hasCompletedOnboarding,
    targetDateIso,
    preferences,
    quietStart,
    quietEnd,
    tasks,
    blocks,
    conflicts,
    pendingProposal,
    loadRoutine,
    saveTask,
    completeTaskAndBlock,
    deleteBlock,
    requestSlipBlock,
    requestReplan,
    confirmPendingProposal,
    cancelPendingProposal,
    clearError,
  } = useRoutineStore();

  const [taskModalVisible, setTaskModalVisible] = useState(false);
  const [quickCaptureVisible, setQuickCaptureVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<Partial<SaveTaskInput> | null>(null);

  useEffect(() => {
    void loadRoutine();
  }, [loadRoutine]);

  const handleEditBlock = (block: ScheduleBlockRecord) => {
    const linkedTask = block.taskId ? tasks.find((t) => t.id === block.taskId) : undefined;
    if (linkedTask) {
      setEditingTask({
        id: linkedTask.id,
        title: linkedTask.title,
        estimatedMinutes: linkedTask.estimatedMinutes,
        priorityLevel: domainPriorityToLevel(linkedTask.priority),
        deadlineAt: linkedTask.dueAt,
        isFixed: block.isLocked,
      });
      setTaskModalVisible(true);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View>
            <Text style={styles.heading}>Today</Text>
            <Text style={styles.dateSubtitle}>{targetDateIso}</Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              testID="btn-ai-capture"
              style={styles.secondaryButton}
              onPress={() => setQuickCaptureVisible(true)}
            >
              <Text style={styles.secondaryButtonText}>AI</Text>
            </Pressable>
            <Pressable
              testID="btn-replan"
              style={styles.secondaryButton}
              onPress={() => requestReplan('manual_replan')}
            >
              <Text style={styles.secondaryButtonText}>Replan</Text>
            </Pressable>
            <Pressable
              testID="btn-add-task"
              style={styles.primaryButton}
              onPress={() => {
                setEditingTask(null);
                setTaskModalVisible(true);
              }}
            >
              <Text style={styles.primaryButtonText}>+ Add</Text>
            </Pressable>
          </View>
        </View>

        {!isLoading && !hasCompletedOnboarding ? (
          <View style={styles.onboardingCard}>
            <Text style={styles.onboardingTitle}>Welcome to DayPilot</Text>
            <Text style={styles.onboardingSubtitle}>
              Set your wake/sleep hours and buffer preferences to build your first day.
            </Text>
            <Pressable
              testID="btn-go-onboarding"
              style={styles.primaryButton}
              onPress={() => router.push('/onboarding')}
            >
              <Text style={styles.primaryButtonText}>Start Onboarding</Text>
            </Pressable>
          </View>
        ) : null}

        {error ? (
          <Pressable testID="btn-dismiss-error" style={styles.errorBanner} onPress={clearError}>
            <Text style={styles.errorBannerText}>{error} (Tap to dismiss)</Text>
          </Pressable>
        ) : null}

        {isLoading && blocks.length === 0 ? (
          <ActivityIndicator size="large" color="#2563eb" style={styles.loader} />
        ) : (
          <TodayTimeline
            blocks={blocks}
            conflicts={conflicts}
            onComplete={(block) => {
              if (block.taskId) {
                void completeTaskAndBlock(block.taskId, block.id);
              }
            }}
            onSlip15m={(blockId) => requestSlipBlock(blockId, 15)}
            onEdit={handleEditBlock}
            onDelete={(blockId) => void deleteBlock(blockId)}
          />
        )}
      </ScrollView>

      <TaskFormModal
        visible={taskModalVisible}
        initialValue={editingTask}
        onClose={() => setTaskModalVisible(false)}
        onSave={saveTask}
      />

      <QuickCaptureSheet
        visible={quickCaptureVisible}
        targetDateIso={targetDateIso}
        preferences={preferences}
        quietStart={quietStart}
        quietEnd={quietEnd}
        existingTasks={tasks}
        existingBlocks={blocks}
        onClose={() => setQuickCaptureVisible(false)}
        onFallbackManual={() => {
          setEditingTask(null);
          setTaskModalVisible(true);
        }}
        onConfirmProposal={saveTask}
      />

      <ReschedulePreviewModal
        proposal={pendingProposal}
        onConfirm={() => void confirmPendingProposal()}
        onCancel={cancelPendingProposal}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  container: {
    padding: 20,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0f172a',
  },
  dateSubtitle: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryButton: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  secondaryButton: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
  },
  secondaryButtonText: {
    color: '#1e293b',
    fontWeight: '600',
    fontSize: 14,
  },
  onboardingCard: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 12,
    padding: 16,
    gap: 10,
  },
  onboardingTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1e3a8a',
  },
  onboardingSubtitle: {
    fontSize: 13,
    color: '#1e40af',
  },
  errorBanner: {
    backgroundColor: '#fee2e2',
    padding: 12,
    borderRadius: 8,
  },
  errorBannerText: {
    color: '#991b1b',
    fontSize: 13,
  },
  loader: {
    marginTop: 40,
  },
});

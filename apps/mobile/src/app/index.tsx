import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ScheduleBlockRecord } from '@/data/db';
import { parseQuickCaptureSmart } from '@/features/assistant/nlTaskParser';
import { QuickCaptureSheet } from '@/features/assistant/QuickCaptureSheet';
import { SpeakMyDayModal } from '@/features/assistant/SpeakMyDayModal';
import { getThemePalette } from '@/features/shared/theme';
import { TaskFormModal } from '@/features/tasks/TaskFormModal';
import { DailyMomentumCard } from '@/features/timeline/DailyMomentumCard';
import { NowNextCard } from '@/features/timeline/NowNextCard';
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
    themeMode,
    authMode,
    syncStatus,
    loadRoutine,
    saveTask,
    completeTaskAndBlock,
    deleteBlock,
    requestSlipBlock,
    requestReplan,
    confirmPendingProposal,
    cancelPendingProposal,
    toggleThemeMode,
    rolloverUnfinishedToTomorrow,
    openBedtimeCheckIn,
    syncNow,
    clearError,
  } = useRoutineStore();
  const palette = getThemePalette(themeMode);

  const [taskModalVisible, setTaskModalVisible] = useState(false);
  const [quickCaptureVisible, setQuickCaptureVisible] = useState(false);
  const [speakModalVisible, setSpeakModalVisible] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingTask, setEditingTask] = useState<Partial<SaveTaskInput> | null>(null);

  useEffect(() => {
    void loadRoutine();
  }, [loadRoutine]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const handleQuickAdd = async () => {
    const trimmed = quickText.trim();
    if (!trimmed) {
      return;
    }
    setQuickText('');
    const { items } = await parseQuickCaptureSmart({
      text: trimmed,
      timezone: preferences?.timezone ?? 'UTC',
      referenceDate: targetDateIso,
    });
    for (const item of items) {
      await saveTask(item);
    }
  };

  const syncLabel =
    authMode === 'offline'
      ? 'Offline Local'
      : syncStatus === 'syncing'
        ? 'Syncing...'
        : syncStatus === 'synced'
          ? 'Synced'
          : syncStatus === 'error'
            ? 'Sync Error'
            : syncStatus === 'offline'
              ? 'Offline'
              : 'Ready';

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
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.surface }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View>
            <View style={styles.titleRow}>
              <Text style={[styles.heading, { color: palette.text }]}>Today</Text>
              <Pressable
                testID="sync-status-pill"
                style={[styles.syncPill, { backgroundColor: palette.pillBg, borderColor: palette.border }]}
                onPress={() => void syncNow()}
              >
                <Text style={[styles.syncPillText, { color: palette.textMuted }]}>
                  {syncLabel}
                </Text>
              </Pressable>
            </View>
            <Text style={[styles.dateSubtitle, { color: palette.textMuted }]}>
              {targetDateIso}
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              testID="btn-toggle-theme"
              style={[styles.secondaryButton, { backgroundColor: palette.pillBg }]}
              onPress={() => void toggleThemeMode()}
            >
              <Text style={[styles.secondaryButtonText, { color: palette.pillText }]}>
                {themeMode === 'dark' ? 'Light' : 'Dark'}
              </Text>
            </Pressable>
            <Pressable
              testID="btn-ai-capture"
              style={[styles.secondaryButton, { backgroundColor: palette.pillBg }]}
              onPress={() => setQuickCaptureVisible(true)}
            >
              <Text style={[styles.secondaryButtonText, { color: palette.pillText }]}>AI</Text>
            </Pressable>
            <Pressable
              testID="btn-replan"
              style={[styles.secondaryButton, { backgroundColor: palette.pillBg }]}
              onPress={() => requestReplan('manual_replan')}
            >
              <Text style={[styles.secondaryButtonText, { color: palette.pillText }]}>
                Replan
              </Text>
            </Pressable>
            <Pressable
              testID="btn-add-task"
              style={[styles.primaryButton, { backgroundColor: palette.accent }]}
              onPress={() => {
                setEditingTask(null);
                setTaskModalVisible(true);
              }}
            >
              <Text style={[styles.primaryButtonText, { color: palette.accentText }]}>+ Add</Text>
            </Pressable>
          </View>
        </View>

        <Pressable
          testID="btn-speak-my-day"
          style={[styles.speakHeroCard, { backgroundColor: palette.accent }]}
          onPress={() => setSpeakModalVisible(true)}
        >
          <View style={styles.speakHeroTextWrap}>
            <Text style={styles.speakHeroTitle}>Speak My Day</Text>
            <Text style={styles.speakHeroSubtitle}>
              Voice-first AI Routine Architect • Plan blocks, tasks & water goals in one go
            </Text>
          </View>
          <Text style={styles.speakHeroAction}>Start</Text>
        </Pressable>

        <View
          style={[
            styles.quickCaptureBar,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <TextInput
            testID="quick-capture-input"
            style={[styles.quickCaptureInput, { color: palette.text }]}
            value={quickText}
            onChangeText={setQuickText}
            placeholder='Type "Study 9 to 10 am" and press Add...'
            placeholderTextColor={palette.textMuted}
            onSubmitEditing={() => void handleQuickAdd()}
            returnKeyType="done"
          />
          <Pressable
            testID="btn-quick-capture-add"
            style={[styles.quickCaptureBtn, { backgroundColor: palette.accent }]}
            onPress={() => void handleQuickAdd()}
          >
            <Text style={[styles.primaryButtonText, { color: palette.accentText }]}>Add</Text>
          </Pressable>
        </View>

        <NowNextCard
          blocks={blocks}
          nowMs={nowMs}
          themeMode={themeMode}
          onComplete={(block) => {
            if (block.taskId) {
              void completeTaskAndBlock(block.taskId, block.id);
            }
          }}
        />

        <DailyMomentumCard
          blocks={blocks}
          themeMode={themeMode}
          onRolloverUnfinished={async () => {
            await rolloverUnfinishedToTomorrow();
          }}
        />

        <Pressable
          testID="btn-plan-tomorrow"
          style={[
            styles.planTomorrowButton,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
          onPress={openBedtimeCheckIn}
        >
          <Text style={[styles.planTomorrowTitle, { color: palette.text }]}>
            End Day / Plan Tomorrow
          </Text>
          <Text style={[styles.planTomorrowSub, { color: palette.accent }]}>Bedtime Check-In</Text>
        </Pressable>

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
            themeMode={themeMode}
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
        themeMode={themeMode}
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

      <SpeakMyDayModal
        visible={speakModalVisible}
        timezone={preferences?.timezone ?? 'UTC'}
        referenceDate={targetDateIso}
        existingAnchors={blocks.filter((b) => b.isLocked).map((b) => b.title)}
        themeMode={themeMode}
        onClose={() => setSpeakModalVisible(false)}
        onApprovePlan={async (items) => {
          for (const item of items) {
            await saveTask(item);
          }
        }}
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
  speakHeroCard: {
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  speakHeroTextWrap: {
    flex: 1,
    gap: 4,
  },
  speakHeroTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  speakHeroSubtitle: {
    color: '#e2e8f0',
    fontSize: 12,
    lineHeight: 16,
  },
  speakHeroAction: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    overflow: 'hidden',
  },
  planTomorrowButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planTomorrowTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  planTomorrowSub: {
    fontSize: 13,
    fontWeight: '700',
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
  quickCaptureBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
  },
  quickCaptureInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 6,
  },
  quickCaptureBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  syncPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
});

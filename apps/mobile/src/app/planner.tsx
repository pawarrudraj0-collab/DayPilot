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

import type { TaskRecord } from '@/data/db';
import { getThemePalette } from '@/features/shared/theme';
import { BacklogList } from '@/features/tasks/BacklogList';
import { TaskFormModal } from '@/features/tasks/TaskFormModal';
import { ReschedulePreviewModal } from '@/features/timeline/ReschedulePreviewModal';
import {
  domainPriorityToLevel,
  useRoutineStore,
  type SaveTaskInput,
} from '@/state/routineStore';

export default function PlannerScreen() {
  const {
    isLoading,
    error,
    tasks,
    blocks,
    conflicts,
    pendingProposal,
    themeMode,
    loadRoutine,
    saveTask,
    deleteTaskAndBlocks,
    confirmPendingProposal,
    cancelPendingProposal,
  } = useRoutineStore();
  const palette = getThemePalette(themeMode);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<Partial<SaveTaskInput> | null>(null);

  useEffect(() => {
    void loadRoutine();
  }, [loadRoutine]);

  const handleEditTask = (task: TaskRecord) => {
    setEditingTask({
      id: task.id,
      title: task.title,
      estimatedMinutes: task.estimatedMinutes,
      priorityLevel: domainPriorityToLevel(task.priority),
      deadlineAt: task.dueAt,
    });
    setModalVisible(true);
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.surface }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={[styles.heading, { color: palette.text }]}>Planner &amp; Backlog</Text>
          <Pressable
            testID="btn-open-add-task"
            style={styles.addButton}
            onPress={() => {
              setEditingTask(null);
              setModalVisible(true);
            }}
          >
            <Text style={styles.addButtonText}>+ Add Task</Text>
          </Pressable>
        </View>

        {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

        {isLoading && tasks.length === 0 ? (
          <ActivityIndicator size="large" color="#2563eb" style={styles.loader} />
        ) : (
          <BacklogList
            tasks={tasks}
            blocks={blocks}
            conflicts={conflicts}
            themeMode={themeMode}
            onEditTask={handleEditTask}
            onDeleteTask={(taskId) => void deleteTaskAndBlocks(taskId)}
          />
        )}
      </ScrollView>

      <TaskFormModal
        visible={modalVisible}
        themeMode={themeMode}
        initialValue={editingTask}
        onClose={() => setModalVisible(false)}
        onSave={saveTask}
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
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
  },
  addButton: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  addButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  errorBanner: {
    backgroundColor: '#fee2e2',
    color: '#991b1b',
    padding: 12,
    borderRadius: 8,
  },
  loader: {
    marginTop: 40,
  },
});

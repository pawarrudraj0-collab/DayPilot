import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { RescheduleProposal } from '@/domain/scheduler';

export interface ReschedulePreviewModalProps {
  proposal: RescheduleProposal | null;
  onConfirm: () => void;
  onCancel: () => void;
}

function formatTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().slice(11, 16);
}

export function ReschedulePreviewModal({
  proposal,
  onConfirm,
  onCancel,
}: ReschedulePreviewModalProps) {
  if (!proposal) {
    return null;
  }

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Preview Schedule Changes</Text>
          <Text style={styles.subtitle}>
            Review before/after times and conflicts before saving.
          </Text>

          <ScrollView style={styles.body}>
            {proposal.movedDiffs.length === 0 ? (
              <Text style={styles.noMovesText}>No existing blocks need to move.</Text>
            ) : (
              proposal.movedDiffs.map((diff) => (
                <View key={diff.blockId} style={styles.diffRow}>
                  <Text style={styles.diffTitle}>{diff.title}</Text>
                  <Text style={styles.diffTimes}>
                    {formatTimeShort(diff.beforeStartAt)}–{formatTimeShort(diff.beforeEndAt)}
                    {'  →  '}
                    {formatTimeShort(diff.afterStartAt)}–{formatTimeShort(diff.afterEndAt)}
                  </Text>
                  <Text style={styles.diffReason}>{diff.reason}</Text>
                </View>
              ))
            )}

            {proposal.conflicts.length > 0 ? (
              <View style={styles.conflictBox}>
                <Text style={styles.conflictTitle}>
                  Unresolved Conflicts ({proposal.conflicts.length})
                </Text>
                {proposal.conflicts.map((conflict, idx) => (
                  <Text key={`${conflict.taskId ?? 'c'}-${idx}`} style={styles.conflictText}>
                    • [{conflict.reason}] {conflict.message}
                  </Text>
                ))}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              testID="btn-cancel-reschedule"
              style={styles.cancelButton}
              onPress={onCancel}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              testID="btn-confirm-reschedule"
              style={styles.confirmButton}
              onPress={onConfirm}
            >
              <Text style={styles.confirmText}>Apply Changes</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    maxHeight: '80%',
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 13,
    color: '#475569',
    marginTop: 4,
    marginBottom: 14,
  },
  body: {
    maxHeight: 320,
  },
  noMovesText: {
    fontSize: 14,
    color: '#475569',
    marginBottom: 12,
  },
  diffRow: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  diffTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
  },
  diffTimes: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563eb',
    marginTop: 4,
  },
  diffReason: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  conflictBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    padding: 12,
    marginTop: 6,
  },
  conflictTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991b1b',
    marginBottom: 4,
  },
  conflictText: {
    fontSize: 12,
    color: '#7f1d1d',
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelText: {
    color: '#334155',
    fontWeight: '600',
  },
  confirmButton: {
    flex: 1,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmText: {
    color: '#ffffff',
    fontWeight: '600',
  },
});

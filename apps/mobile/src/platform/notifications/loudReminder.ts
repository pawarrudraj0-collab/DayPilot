import * as Speech from 'expo-speech';
import { Platform, Vibration } from 'react-native';

import type { ScheduleBlockRecord } from '@/data/db';

const REMINDER_GRACE_WINDOW_MS = 30 * 60_000;

export function findDueLoudReminderBlock(
  blocks: ScheduleBlockRecord[],
  dismissedIds: ReadonlySet<string>,
  nowMs: number = Date.now(),
): ScheduleBlockRecord | null {
  const sorted = blocks
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  for (const block of sorted) {
    if (block.deletedAt !== null || block.status !== 'planned') {
      continue;
    }
    if (dismissedIds.has(block.id)) {
      continue;
    }

    const startMs = Date.parse(block.startAt);
    const endMs = Date.parse(block.endAt);
    if (Number.isNaN(startMs)) {
      continue;
    }

    const withinActiveBlock = !Number.isNaN(endMs) && nowMs >= startMs && nowMs <= endMs;
    const withinGraceWindow = nowMs >= startMs && nowMs - startMs <= REMINDER_GRACE_WINDOW_MS;

    if (withinActiveBlock || withinGraceWindow) {
      return block;
    }
  }

  return null;
}

function playWebBeep(): void {
  try {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }
    const AudioCtx =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore Web Audio restrictions if autoplay blocked
  }
}

export function triggerLoudAlertEffects(title: string): void {
  const spokenText = `${title} time. ${title} time.`;

  try {
    if (typeof Vibration?.vibrate === 'function') {
      Vibration.vibrate([0, 450, 200, 450, 200, 450]);
    }
  } catch {
    // Ignore vibration errors on unsupported platforms
  }

  playWebBeep();

  try {
    if (typeof Speech?.speak === 'function') {
      Speech.speak(spokenText, {
        rate: 0.95,
        pitch: 1.0,
      });
      return;
    }
  } catch {
    // Fall through to Web SpeechSynthesis
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(spokenText);
      window.speechSynthesis.speak(utterance);
    }
  } catch {
    // Ignore speech synthesis errors
  }
}

export function stopLoudAlertEffects(): void {
  try {
    if (typeof Vibration?.cancel === 'function') {
      Vibration.cancel();
    }
  } catch {
    // Ignore
  }

  try {
    if (typeof Speech?.stop === 'function') {
      void Speech.stop();
    }
  } catch {
    // Ignore
  }
}

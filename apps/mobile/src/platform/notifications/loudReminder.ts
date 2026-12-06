import * as Speech from 'expo-speech';
import { Platform, Vibration } from 'react-native';

import type {
  AlarmStyle,
  ReminderMode,
  ScheduleBlockRecord,
  VibrationIntensity,
} from '@/data/db';

const REMINDER_GRACE_WINDOW_MS = 30 * 60_000;
const PRE_REMINDER_LEAD_MS = 5 * 60_000;
const DEFAULT_REPEAT_INTERVAL_MS = 6_000;

export function getVibrationPattern(intensity: VibrationIntensity): number[] {
  if (intensity === 'low') {
    return [0, 180, 350, 180];
  }
  if (intensity === 'high') {
    return [0, 650, 150, 650, 150, 650, 150, 650];
  }
  return [0, 380, 220, 380, 220, 380];
}

let activeRepeatTimer: ReturnType<typeof setInterval> | null = null;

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

export function findDuePreReminderBlock(
  blocks: ScheduleBlockRecord[],
  dismissedPreIds: ReadonlySet<string>,
  nowMs: number = Date.now(),
): ScheduleBlockRecord | null {
  const sorted = blocks
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  for (const block of sorted) {
    if (block.deletedAt !== null || block.status !== 'planned') {
      continue;
    }
    if (dismissedPreIds.has(block.id)) {
      continue;
    }

    const startMs = Date.parse(block.startAt);
    if (Number.isNaN(startMs)) {
      continue;
    }

    const preStartMs = startMs - PRE_REMINDER_LEAD_MS;
    if (nowMs >= preStartMs && nowMs < startMs) {
      return block;
    }
  }

  return null;
}

function playWebBeep(gainPeak: number): void {
  try {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || gainPeak <= 0) {
      return;
    }
    const AudioCtx =
      (
        window as unknown as {
          AudioContext?: typeof AudioContext;
          webkitAudioContext?: typeof AudioContext;
        }
      ).AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(Math.min(0.95, gainPeak), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.75);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.75);
  } catch {
    // Ignore Web Audio restrictions if autoplay blocked
  }
}

function speakReminderTitle(title: string, isPreReminder: boolean = false): void {
  const spokenText = isPreReminder
    ? `Starting in 5 minutes: ${title}.`
    : `${title} time. ${title} time.`;

  try {
    if (typeof Speech?.speak === 'function') {
      Speech.speak(spokenText, {
        rate: 0.95,
        pitch: 1.0,
        volume: 1.0,
      });
      return;
    }
  } catch {
    // Fall through to Web SpeechSynthesis
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.volume = 1.0;
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
    }
  } catch {
    // Ignore speech synthesis errors
  }
}

function fireSingleAlertCycle(
  title: string,
  alarmStyle: AlarmStyle,
  reminderMode: ReminderMode,
  vibrationIntensity: VibrationIntensity,
  isPreReminder: boolean,
): void {
  const pattern =
    reminderMode === 'loud_voice' && alarmStyle === 'gentle_chime'
      ? [0, 250]
      : getVibrationPattern(vibrationIntensity);

  try {
    if (typeof Vibration?.vibrate === 'function') {
      Vibration.vibrate(pattern);
    }
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration errors on unsupported platforms
  }

  if (reminderMode === 'vibration_only') {
    return;
  }

  if (alarmStyle === 'loud_voice') {
    playWebBeep(isPreReminder ? 0.55 : 0.95);
    speakReminderTitle(title, isPreReminder);
  } else if (alarmStyle === 'voice_only') {
    speakReminderTitle(title, isPreReminder);
  } else if (alarmStyle === 'gentle_chime') {
    playWebBeep(0.35);
  }
}

export interface TriggerLoudAlertOptions {
  alarmStyle?: AlarmStyle;
  reminderMode?: ReminderMode;
  vibrationIntensity?: VibrationIntensity;
  isPreReminder?: boolean;
  repeatIntervalMs?: number;
  maxRepeats?: number;
}

export function triggerLoudAlertEffects(
  title: string,
  options: TriggerLoudAlertOptions = {},
): void {
  stopLoudAlertEffects();

  const alarmStyle = options.alarmStyle ?? 'loud_voice';
  const reminderMode = options.reminderMode ?? 'loud_voice';
  const vibrationIntensity = options.vibrationIntensity ?? 'medium';
  const isPreReminder = options.isPreReminder ?? false;
  const repeatIntervalMs = options.repeatIntervalMs ?? DEFAULT_REPEAT_INTERVAL_MS;
  const maxRepeats =
    options.maxRepeats !== undefined && options.maxRepeats > 0
      ? options.maxRepeats
      : Number.POSITIVE_INFINITY;

  let cycleCount = 1;
  fireSingleAlertCycle(title, alarmStyle, reminderMode, vibrationIntensity, isPreReminder);

  if (maxRepeats <= 1) {
    return;
  }

  activeRepeatTimer = setInterval(() => {
    if (Number.isFinite(maxRepeats) && cycleCount >= maxRepeats) {
      if (activeRepeatTimer) {
        clearInterval(activeRepeatTimer);
        activeRepeatTimer = null;
      }
      return;
    }
    cycleCount += 1;
    fireSingleAlertCycle(title, alarmStyle, reminderMode, vibrationIntensity, isPreReminder);
  }, repeatIntervalMs);
}

export function stopLoudAlertEffects(): void {
  if (activeRepeatTimer) {
    clearInterval(activeRepeatTimer);
    activeRepeatTimer = null;
  }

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

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore
  }
}

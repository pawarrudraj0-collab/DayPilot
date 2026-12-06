import { z } from 'zod';

import { createSyncApiClient, getAccessToken, type SyncApiClient } from '@/data/sync';
import type { SaveTaskInput } from '@/state/routineStore';

export const architectTaskItemSchema = z.object({
  title: z.string().min(1).max(160),
  estimated_minutes: z.number().int().min(5).max(720),
  priority_level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(2),
  category: z.string().max(64).nullable().optional(),
  is_fixed: z.boolean().default(false),
  fixed_start_time: z.string().nullable().optional(),
  fixed_end_time: z.string().nullable().optional(),
  loud_reminder: z.boolean().default(true),
});

export const hydrationCheckpointSchema = z.object({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  amount_ml: z.number().int().min(100).max(1500),
  label: z.string().min(1).max(120),
});

export const routineVariantSchema = z.object({
  id: z.enum(['option_a', 'option_b']),
  name: z.string().min(1).max(120),
  summary: z.string().min(1).max(240),
  items: z.array(architectTaskItemSchema),
});

export const routineArchitectPlanSchema = z.object({
  wake_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  sleep_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  water_goal_liters: z.number().min(0).max(10),
  fixed_blocks: z.array(architectTaskItemSchema),
  flexible_tasks: z.array(architectTaskItemSchema),
  hydration_reminders: z.array(hydrationCheckpointSchema),
  variants: z.array(routineVariantSchema),
});

export const routineArchitectResponseSchema = z.object({
  status: z.enum(['ok', 'fallback']),
  plan: routineArchitectPlanSchema,
  reason: z.string().nullable().optional(),
});

export type ArchitectTaskItem = z.infer<typeof architectTaskItemSchema>;
export type HydrationCheckpoint = z.infer<typeof hydrationCheckpointSchema>;
export type RoutineVariant = z.infer<typeof routineVariantSchema>;
export type RoutineArchitectPlan = z.infer<typeof routineArchitectPlanSchema>;

export interface GenerateRoutineArchitectResult {
  usedAi: boolean;
  plan: RoutineArchitectPlan;
  reason: string | null;
}

function minutesToHhmm(minutes: number): string {
  const clamped = Math.max(0, Math.min(1439, minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseClockToMinutes(raw?: string | null): number | null {
  if (!raw) return null;
  const match = raw.match(/^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  const meridiem = (match[3] ?? '').toLowerCase();
  if (minute < 0 || minute > 59) return null;
  if (meridiem === 'am') {
    if (hour === 12) hour = 0;
  } else if (meridiem === 'pm') {
    if (hour < 12) hour += 12;
  } else if (hour > 23) {
    return null;
  }
  if (hour < 0 || hour > 23) return null;
  return hour * 60 + minute;
}

export function buildOfflineRoutineArchitectPlan(params: {
  transcript: string;
  wakeTime?: string;
  sleepTime?: string;
}): RoutineArchitectPlan {
  const lower = params.transcript.toLowerCase();

  const wakeMatch = lower.match(/wake(?:\s*up)?(?:\s*at)?\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/);
  const wakeMin =
    (wakeMatch ? parseClockToMinutes(wakeMatch[1]) : null) ??
    parseClockToMinutes(params.wakeTime) ??
    6 * 60;

  const sleepMatch = lower.match(/(?:sleep|bed)(?:\s*at)?\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/);
  const sleepMin =
    (sleepMatch ? parseClockToMinutes(sleepMatch[1]) : null) ??
    parseClockToMinutes(params.sleepTime) ??
    22 * 60 + 30;

  const waterMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:l|liter|liters|litre|litres)\b/);
  const waterLiters = waterMatch
    ? Math.max(0.5, Math.min(8, Number(waterMatch[1])))
    : lower.includes('water') || lower.includes('hydrat')
      ? 3
      : 2;

  const fixedBlocks: ArchitectTaskItem[] = [
    {
      title: 'Wake Up & Morning Routine',
      estimated_minutes: 20,
      priority_level: 1,
      category: 'routine',
      is_fixed: true,
      fixed_start_time: minutesToHhmm(wakeMin),
      fixed_end_time: minutesToHhmm(wakeMin + 20),
      loud_reminder: true,
    },
  ];

  const busyWindows: Array<[number, number]> = [];
  let eveningStartMin = wakeMin + 60;

  const rangeMatch = lower.match(
    /(college|work|office|school|classes?)\s*(?:from\s*)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|-|–)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/,
  );
  if (rangeMatch) {
    const titleBase = rangeMatch[1].trim();
    const title = titleBase.charAt(0).toUpperCase() + titleBase.slice(1);
    const sMin = parseClockToMinutes(rangeMatch[2]);
    const eMin = parseClockToMinutes(rangeMatch[3]);
    if (sMin !== null && eMin !== null && eMin > sMin) {
      fixedBlocks.push({
        title: lower.includes('lunch') ? `${title} (Lunch included)` : title,
        estimated_minutes: eMin - sMin,
        priority_level: 1,
        category: 'anchor',
        is_fixed: true,
        fixed_start_time: minutesToHhmm(sMin),
        fixed_end_time: minutesToHhmm(eMin),
        loud_reminder: true,
      });
      busyWindows.push([sMin, eMin]);
      eveningStartMin = Math.max(eveningStartMin, eMin + 30);
    }
  }

  const homeMatch = lower.match(/(?:home|back)\s*(?:at|by)?\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/);
  if (homeMatch) {
    const homeMin = parseClockToMinutes(homeMatch[1]);
    if (homeMin !== null) {
      eveningStartMin = Math.max(eveningStartMin, homeMin);
    }
  }

  const flexibleTasks: ArchitectTaskItem[] = [];
  if (lower.includes('freshen') || eveningStartMin >= 16 * 60) {
    flexibleTasks.push({
      title: 'Freshen Up & Recharge',
      estimated_minutes: 25,
      priority_level: 2,
      category: 'wellness',
      is_fixed: false,
      loud_reminder: true,
    });
  }
  if (lower.includes('chore') || lower.includes('clean') || lower.includes('errand')) {
    flexibleTasks.push({
      title: 'Chores & Tidy Up',
      estimated_minutes: 30,
      priority_level: 3,
      category: 'chores',
      is_fixed: false,
      loud_reminder: true,
    });
  }

  const hasStudy = ['revis', 'study', 'homework', 'read'].some((k) => lower.includes(k));
  const hasWorkout = ['workout', 'exercise', 'gym', 'run'].some((k) => lower.includes(k));

  if (hasStudy || !hasWorkout) {
    flexibleTasks.push({
      title: 'Revision & Deep Study',
      estimated_minutes: 60,
      priority_level: 1,
      category: 'study',
      is_fixed: false,
      loud_reminder: true,
    });
  }
  if (hasWorkout || !hasStudy) {
    flexibleTasks.push({
      title: 'Home Workout',
      estimated_minutes: 45,
      priority_level: 2,
      category: 'fitness',
      is_fixed: false,
      loud_reminder: true,
    });
  }
  if (lower.includes('dinner') || lower.includes('meal') || eveningStartMin >= 16 * 60) {
    flexibleTasks.push({
      title: 'Dinner & Wind Down',
      estimated_minutes: 40,
      priority_level: 2,
      category: 'meal',
      is_fixed: false,
      loud_reminder: true,
    });
  }

  const totalMl = Math.max(250, Math.round(waterLiters * 1000));
  const count = Math.max(3, Math.min(8, Math.round(totalMl / 500)));
  const perCup = Math.max(150, Math.round(totalMl / count / 50) * 50);
  const hydStart = Math.min(wakeMin + 15, 22 * 60);
  const hydEnd = Math.max(hydStart + 60, Math.min(sleepMin - 45, 23 * 60));
  const hydSpan = Math.max(60, hydEnd - hydStart);

  const hydrationReminders: HydrationCheckpoint[] = [];
  const used = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    let t = hydStart + Math.round((hydSpan * i) / Math.max(1, count - 1));
    for (const [bStart, bEnd] of busyWindows) {
      if (t >= bStart && t < bEnd) {
        t = bEnd + 5 <= hydEnd ? bEnd + 5 : Math.max(hydStart, bStart - 10);
      }
    }
    while (used.has(t) && t < hydEnd) {
      t += 15;
    }
    used.add(t);
    const amount = i < count - 1 ? perCup : Math.max(150, totalMl - perCup * (count - 1));
    hydrationReminders.push({
      time: minutesToHhmm(t),
      amount_ml: amount,
      label: `Drink ${amount}ml water — stay on track for ${waterLiters}L`,
    });
  }

  const buildVariant = (studyFirst: boolean): ArchitectTaskItem[] => {
    const pool = [...flexibleTasks];
    if (!studyFirst) {
      const sIdx = pool.findIndex((i) => i.category === 'study');
      const fIdx = pool.findIndex((i) => i.category === 'fitness');
      if (sIdx !== -1 && fIdx !== -1 && sIdx < fIdx) {
        [pool[sIdx], pool[fIdx]] = [pool[fIdx], pool[sIdx]];
      }
    }
    const items: ArchitectTaskItem[] = [...fixedBlocks];
    let cursor = eveningStartMin;
    for (const task of pool) {
      const end = Math.min(sleepMin, cursor + task.estimated_minutes);
      items.push({
        ...task,
        is_fixed: true,
        fixed_start_time: minutesToHhmm(cursor),
        fixed_end_time: minutesToHhmm(end),
      });
      cursor = end + 10;
    }
    return items;
  };

  return {
    wake_time: minutesToHhmm(wakeMin),
    sleep_time: minutesToHhmm(sleepMin),
    water_goal_liters: waterLiters,
    fixed_blocks: fixedBlocks,
    flexible_tasks: flexibleTasks,
    hydration_reminders: hydrationReminders,
    variants: [
      {
        id: 'option_a',
        name: 'Option A: Study-First Evening',
        summary: 'Tackle revision while focus is high, then train and wind down.',
        items: buildVariant(true),
      },
      {
        id: 'option_b',
        name: 'Option B: Workout-First Evening',
        summary: 'Reset energy with a workout first, then hit evening revision.',
        items: buildVariant(false),
      },
    ],
  };
}

export async function generateRoutineArchitectPlan(params: {
  transcript: string;
  timezone: string;
  referenceDate?: string;
  wakeTime?: string;
  sleepTime?: string;
  existingAnchors?: string[];
  token?: string | null;
  apiClient?: SyncApiClient;
}): Promise<GenerateRoutineArchitectResult> {
  const trimmed = params.transcript.trim();
  const offlinePlan = buildOfflineRoutineArchitectPlan({
    transcript: trimmed || 'Wake up at 6 AM and plan my day',
    wakeTime: params.wakeTime,
    sleepTime: params.sleepTime,
  });

  if (!trimmed) {
    return {
      usedAi: false,
      plan: offlinePlan,
      reason: 'Enter or speak your daily routine first.',
    };
  }

  try {
    const token = params.token !== undefined ? params.token : await getAccessToken();
    const client = params.apiClient ?? createSyncApiClient();
    if (!token || !client.architectRoutineWithAi) {
      return {
        usedAi: false,
        plan: offlinePlan,
        reason: 'Offline or signed out — generated deterministic routine plan.',
      };
    }

    const raw = await client.architectRoutineWithAi(token, {
      transcript: trimmed,
      timezone: params.timezone,
      reference_date: params.referenceDate,
      wake_time: params.wakeTime,
      sleep_time: params.sleepTime,
      existing_anchors: params.existingAnchors,
    });
    const parsed = routineArchitectResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        usedAi: false,
        plan: offlinePlan,
        reason: 'AI response invalid — using deterministic routine plan.',
      };
    }

    return {
      usedAi: parsed.data.status === 'ok',
      plan: parsed.data.plan,
      reason: parsed.data.reason ?? null,
    };
  } catch {
    return {
      usedAi: false,
      plan: offlinePlan,
      reason: 'AI Routine Architect unreachable — using deterministic routine plan.',
    };
  }
}

export function variantToSaveTaskInputs(
  plan: RoutineArchitectPlan,
  variantId: 'option_a' | 'option_b',
  targetDate?: string,
): SaveTaskInput[] {
  const variant = plan.variants.find((v) => v.id === variantId) ?? plan.variants[0];
  const items = variant ? variant.items : [...plan.fixed_blocks, ...plan.flexible_tasks];

  const taskInputs: SaveTaskInput[] = items.map((item) => ({
    title: item.title,
    estimatedMinutes: item.estimated_minutes,
    priorityLevel: item.priority_level,
    category: item.category ?? undefined,
    isFixed: item.is_fixed && Boolean(item.fixed_start_time),
    fixedStartTime: item.fixed_start_time ?? undefined,
    targetDateIso: targetDate,
    loudReminder: true,
  }));

  for (const water of plan.hydration_reminders) {
    taskInputs.push({
      title: water.label,
      estimatedMinutes: 5,
      priorityLevel: 3,
      category: 'hydration',
      isFixed: true,
      fixedStartTime: water.time,
      targetDateIso: targetDate,
      loudReminder: true,
    });
  }

  return taskInputs;
}

import {
  addDaysToDateIso,
  getLocalDateIso,
  getLocalDayOfWeek,
  parseHhMm,
  resolveLocalDateTimeToUtcMs,
} from './timeWindow';
import type { RecurrenceRuleInput, TaskInput } from './types';

function extractDateIso(dateOrTimestamp: string, timezone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOrTimestamp.trim())) {
    return dateOrTimestamp.trim();
  }
  const ms = Date.parse(dateOrTimestamp);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid date or timestamp: "${dateOrTimestamp}"`);
  }
  return getLocalDateIso(ms, timezone);
}

function diffDays(startDateIso: string, endDateIso: string): number {
  const startMs = Date.parse(`${startDateIso}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDateIso}T00:00:00.000Z`);
  return Math.round((endMs - startMs) / 86_400_000);
}

function formatHhMmFromMinutes(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function expandRecurrenceRuleForDate(
  rule: RecurrenceRuleInput,
  targetDateIso: string,
  timezone: string,
): TaskInput | null {
  const interval = Math.max(1, rule.interval ?? 1);
  const startDateIso = extractDateIso(rule.validFrom, timezone);
  const endDateIso = rule.validUntil ? extractDateIso(rule.validUntil, timezone) : null;

  if (targetDateIso < startDateIso) {
    return null;
  }
  if (endDateIso && targetDateIso > endDateIso) {
    return null;
  }

  const daysSinceStart = diffDays(startDateIso, targetDateIso);
  if (daysSinceStart < 0) {
    return null;
  }

  if (rule.frequency === 'daily') {
    if (daysSinceStart % interval !== 0) {
      return null;
    }
  } else if (rule.frequency === 'weekly') {
    const startDow = getLocalDayOfWeek(startDateIso);
    const targetDow = getLocalDayOfWeek(targetDateIso);
    const allowedDays =
      rule.daysOfWeek && rule.daysOfWeek.length > 0 ? rule.daysOfWeek : [startDow];

    if (!allowedDays.includes(targetDow)) {
      return null;
    }

    const startWeekAnchor = addDaysToDateIso(startDateIso, -startDow);
    const targetWeekAnchor = addDaysToDateIso(targetDateIso, -targetDow);
    const weeksSinceStart = Math.round(diffDays(startWeekAnchor, targetWeekAnchor) / 7);
    if (weeksSinceStart < 0 || weeksSinceStart % interval !== 0) {
      return null;
    }
  }

  let preferredWindow: TaskInput['preferredWindow'] = null;
  if (rule.preferredStartTime) {
    const { hour, minute } = parseHhMm(rule.preferredStartTime);
    const startMin = hour * 60 + minute;
    const endMin = startMin + rule.estimatedMinutes;
    const startUtc = new Date(
      resolveLocalDateTimeToUtcMs(targetDateIso, rule.preferredStartTime, timezone),
    ).toISOString();
    const endDate = endMin >= 1440 ? addDaysToDateIso(targetDateIso, 1) : targetDateIso;
    const endUtc = new Date(
      resolveLocalDateTimeToUtcMs(endDate, formatHhMmFromMinutes(endMin), timezone),
    ).toISOString();
    preferredWindow = { start: startUtc, end: endUtc };
  }

  return {
    id: `${rule.taskId}::${targetDateIso}`,
    title: rule.title,
    estimatedMinutes: rule.estimatedMinutes,
    priority: rule.priority,
    preferredWindow,
    createdAt: rule.createdAt,
  };
}

export function expandRecurrenceRules(
  rules: RecurrenceRuleInput[],
  targetDates: string[],
  timezone: string,
): TaskInput[] {
  const expanded: TaskInput[] = [];
  const sortedRules = rules.slice().sort((a, b) => a.id.localeCompare(b.id));

  for (const dateIso of targetDates) {
    for (const rule of sortedRules) {
      const instance = expandRecurrenceRuleForDate(rule, dateIso, timezone);
      if (instance) {
        expanded.push(instance);
      }
    }
  }

  return expanded;
}

import { amPmTo24Hour, type Meridiem } from './timeFormat';

export interface ParsedQuickCaptureTask {
  title: string;
  estimatedMinutes: number;
  priorityLevel: 1 | 2 | 3 | 4;
  isFixed: boolean;
  fixedStartTime?: string;
  loudReminder: boolean;
}

function toHhMm24(hour12: number, minute: number, meridiem: Meridiem): string {
  const { hour24, minute: m } = amPmTo24Hour({ hour12, minute, meridiem });
  return `${String(hour24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function toMinutes24(hour12: number, minute: number, meridiem: Meridiem): number {
  const { hour24, minute: m } = amPmTo24Hour({ hour12, minute, meridiem });
  return hour24 * 60 + m;
}

/**
 * Pure offline parser for one-line natural task capture:
 * - "Study 9 to 10 am"
 * - "Study 9:30 am to 11:00 am"
 * - "Gym at 6:30 pm"
 * - "Call Mom 4 pm"
 * - "Read chapter 3" (flexible fallback)
 */
export function parseQuickCaptureLine(rawInput: string): ParsedQuickCaptureTask | null {
  const trimmed = rawInput.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return null;
  }

  // Pattern 1: "<title> [from/at] <h1[:m1]> [am|pm] to|- <h2[:m2]> <am|pm>"
  const rangeRegex =
    /^(.*?)\s+(?:from\s+|at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i;
  const rangeMatch = rangeRegex.exec(trimmed);

  if (rangeMatch) {
    const title = rangeMatch[1].trim();
    const h1 = Number(rangeMatch[2]);
    const m1 = rangeMatch[3] ? Number(rangeMatch[3]) : 0;
    const rawMeridiem1 = rangeMatch[4]?.toUpperCase() as Meridiem | undefined;
    const h2 = Number(rangeMatch[5]);
    const m2 = rangeMatch[6] ? Number(rangeMatch[6]) : 0;
    const meridiem2 = rangeMatch[7].toUpperCase() as Meridiem;

    if (
      title.length > 0 &&
      h1 >= 1 &&
      h1 <= 12 &&
      h2 >= 1 &&
      h2 <= 12 &&
      m1 >= 0 &&
      m1 <= 59 &&
      m2 >= 0 &&
      m2 <= 59
    ) {
      let meridiem1: Meridiem = rawMeridiem1 ?? meridiem2;
      if (!rawMeridiem1 && meridiem2 === 'PM' && h1 > h2 && h1 !== 12) {
        meridiem1 = 'AM';
      }

      const startTotal = toMinutes24(h1, m1, meridiem1);
      const endTotal = toMinutes24(h2, m2, meridiem2);
      const duration = endTotal > startTotal ? endTotal - startTotal : 60;

      return {
        title,
        estimatedMinutes: Math.min(480, Math.max(5, duration)),
        priorityLevel: 2,
        isFixed: true,
        fixedStartTime: toHhMm24(h1, m1, meridiem1),
        loudReminder: true,
      };
    }
  }

  // Pattern 2: "<title> [at] <h[:m]> <am|pm>"
  const singleRegex = /^(.*?)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i;
  const singleMatch = singleRegex.exec(trimmed);

  if (singleMatch) {
    const title = singleMatch[1].trim();
    const h = Number(singleMatch[2]);
    const m = singleMatch[3] ? Number(singleMatch[3]) : 0;
    const meridiem = singleMatch[4].toUpperCase() as Meridiem;

    if (title.length > 0 && h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      return {
        title,
        estimatedMinutes: 60,
        priorityLevel: 2,
        isFixed: true,
        fixedStartTime: toHhMm24(h, m, meridiem),
        loudReminder: true,
      };
    }
  }

  // Pattern 3: Plain flexible note without time
  return {
    title: trimmed,
    estimatedMinutes: 30,
    priorityLevel: 2,
    isFixed: false,
    loudReminder: true,
  };
}

export function isMultiClauseQuickCapture(rawInput: string): boolean {
  const normalized = rawInput.trim();
  if (!normalized) return false;
  if (/[,;]\s*/.test(normalized)) return true;
  if (/\s+(?:and|then)\s+/i.test(normalized)) return true;
  return false;
}

export function splitQuickCaptureClauses(rawInput: string): ParsedQuickCaptureTask[] {
  const parts = rawInput
    .split(/(?:,|;|\band\b|\bthen\b)/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const parsed: ParsedQuickCaptureTask[] = [];
  for (const part of parts) {
    const item = parseQuickCaptureLine(part);
    if (item) {
      parsed.push(item);
    }
  }
  return parsed;
}

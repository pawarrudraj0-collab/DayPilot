import type { UtcInterval } from './types';

export function parseHhMm(hhmm: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Invalid HH:MM time format: "${hhmm}"`);
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Out-of-range HH:MM time: "${hhmm}"`);
  }

  return { hour, minute };
}

function getDatePartsInTimezone(
  utcMs: number,
  timezone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const parts = formatter.formatToParts(new Date(utcMs));
  const lookup: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = Number(part.value);
    }
  }

  return {
    year: lookup.year,
    month: lookup.month,
    day: lookup.day,
    hour: lookup.hour,
    minute: lookup.minute,
    second: lookup.second,
  };
}

export function resolveLocalDateTimeToUtcMs(
  dateIso: string,
  hhmm: string,
  timezone: string,
): number {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!dateMatch) {
    throw new Error(`Invalid YYYY-MM-DD date format: "${dateIso}"`);
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const { hour, minute } = parseHhMm(hhmm);

  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const pass1Parts = getDatePartsInTimezone(targetWallMs, timezone);
  const pass1WallMs = Date.UTC(
    pass1Parts.year,
    pass1Parts.month - 1,
    pass1Parts.day,
    pass1Parts.hour,
    pass1Parts.minute,
    pass1Parts.second,
    0,
  );
  const candidateMs = targetWallMs - (pass1WallMs - targetWallMs);

  const pass2Parts = getDatePartsInTimezone(candidateMs, timezone);
  const pass2WallMs = Date.UTC(
    pass2Parts.year,
    pass2Parts.month - 1,
    pass2Parts.day,
    pass2Parts.hour,
    pass2Parts.minute,
    pass2Parts.second,
    0,
  );

  return targetWallMs - (pass2WallMs - candidateMs);
}

export function addDaysToDateIso(dateIso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date format: "${dateIso}"`);
  }
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days);
  const d = new Date(utc);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalDateIso(utcMs: number, timezone: string): string {
  const parts = getDatePartsInTimezone(utcMs, timezone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function getLocalDayOfWeek(dateIso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date format: "${dateIso}"`);
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
}

export function resolveLocalRangeToUtcInterval(
  dateIso: string,
  startHhMm: string,
  endHhMm: string,
  timezone: string,
): UtcInterval {
  const start = parseHhMm(startHhMm);
  const end = parseHhMm(endHhMm);
  const startMinutes = start.hour * 60 + start.minute;
  const endMinutes = end.hour * 60 + end.minute;

  const endDateIso = endMinutes <= startMinutes ? addDaysToDateIso(dateIso, 1) : dateIso;

  return {
    startMs: resolveLocalDateTimeToUtcMs(dateIso, startHhMm, timezone),
    endMs: resolveLocalDateTimeToUtcMs(endDateIso, endHhMm, timezone),
  };
}

/**
 * Resolves a potentially overnight range (e.g. quiet hours 22:00 -> 07:00)
 * into all UTC intervals that could overlap with `dateIso`.
 */
export function resolveOvernightIntervalsForDate(
  dateIso: string,
  startHhMm: string,
  endHhMm: string,
  timezone: string,
): UtcInterval[] {
  const start = parseHhMm(startHhMm);
  const end = parseHhMm(endHhMm);
  const startMinutes = start.hour * 60 + start.minute;
  const endMinutes = end.hour * 60 + end.minute;

  if (endMinutes > startMinutes) {
    return [resolveLocalRangeToUtcInterval(dateIso, startHhMm, endHhMm, timezone)];
  }

  const prevDateIso = addDaysToDateIso(dateIso, -1);
  return [
    resolveLocalRangeToUtcInterval(prevDateIso, startHhMm, endHhMm, timezone),
    resolveLocalRangeToUtcInterval(dateIso, startHhMm, endHhMm, timezone),
  ];
}

export function mergeIntervals(intervals: UtcInterval[]): UtcInterval[] {
  const valid = intervals
    .filter((i) => i.endMs > i.startMs)
    .slice()
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  if (valid.length === 0) {
    return [];
  }

  const merged: UtcInterval[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i += 1) {
    const current = valid[i];
    const last = merged[merged.length - 1];
    if (current.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, current.endMs);
    } else {
      merged.push({ ...current });
    }
  }

  return merged;
}

export function computeFreeSlots(
  window: UtcInterval,
  occupied: UtcInterval[],
): UtcInterval[] {
  if (window.endMs <= window.startMs) {
    return [];
  }

  const mergedOccupied = mergeIntervals(occupied);
  const free: UtcInterval[] = [];
  let cursor = window.startMs;

  for (const block of mergedOccupied) {
    if (block.endMs <= cursor) {
      continue;
    }
    if (block.startMs >= window.endMs) {
      break;
    }
    if (block.startMs > cursor) {
      free.push({
        startMs: cursor,
        endMs: Math.min(block.startMs, window.endMs),
      });
    }
    cursor = Math.max(cursor, block.endMs);
    if (cursor >= window.endMs) {
      break;
    }
  }

  if (cursor < window.endMs) {
    free.push({ startMs: cursor, endMs: window.endMs });
  }

  return free;
}

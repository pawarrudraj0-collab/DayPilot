export type Meridiem = 'AM' | 'PM';

export interface AmPmTimeParts {
  hour12: number;
  minute: number;
  meridiem: Meridiem;
}

export function amPmTo24Hour(parts: AmPmTimeParts): { hour24: number; minute: number } {
  const clampedMinute = Math.max(0, Math.min(59, Math.floor(parts.minute)));
  const h12 = Math.max(1, Math.min(12, Math.floor(parts.hour12)));

  let hour24 = h12 % 12;
  if (parts.meridiem === 'PM') {
    hour24 += 12;
  }

  return { hour24, minute: clampedMinute };
}

export function hour24ToAmPm(hour24: number, minute: number): AmPmTimeParts {
  const normalizedH = ((Math.floor(hour24) % 24) + 24) % 24;
  const meridiem: Meridiem = normalizedH >= 12 ? 'PM' : 'AM';
  const hour12 = normalizedH % 12 === 0 ? 12 : normalizedH % 12;
  return {
    hour12,
    minute: Math.max(0, Math.min(59, Math.floor(minute))),
    meridiem,
  };
}

export function formatAmPm(parts: AmPmTimeParts): string {
  const mm = String(parts.minute).padStart(2, '0');
  return `${parts.hour12}:${mm} ${parts.meridiem}`;
}

export function formatHhMmToAmPm(hhmm24: string): string {
  const [hStr, mStr] = hhmm24.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return hhmm24;
  }
  return formatAmPm(hour24ToAmPm(h, m));
}

export function formatIsoToLocalAmPm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  return formatAmPm(hour24ToAmPm(d.getHours(), d.getMinutes()));
}

export function localAmPmToHhMm24(parts: AmPmTimeParts): string {
  const { hour24, minute } = amPmTo24Hour(parts);
  return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function localAmPmToUtcIso(dateIso: string, parts: AmPmTimeParts): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  const { hour24, minute } = amPmTo24Hour(parts);
  if (!match) {
    const now = new Date();
    return new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hour24,
      minute,
      0,
      0,
    ).toISOString();
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(year, month - 1, day, hour24, minute, 0, 0).toISOString();
}

export function computeDurationMinutes(start: AmPmTimeParts, end: AmPmTimeParts): number {
  const s = amPmTo24Hour(start);
  const e = amPmTo24Hour(end);
  const startMin = s.hour24 * 60 + s.minute;
  const endMin = e.hour24 * 60 + e.minute;
  const diff = endMin - startMin;
  return diff > 0 ? diff : 30;
}

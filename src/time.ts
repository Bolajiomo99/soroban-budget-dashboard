// Every date and time on the page goes through formatTime, so they all follow one choice: the
// reader's own zone or UTC, written readably in the reader's language or in a form that sorts.
// The zone is always part of the text, so two people comparing screens know what they see.

export type TimeZoneChoice = 'local' | 'utc';
export type TimeStyle = 'readable' | 'sortable';

export interface TimeSettings {
  zone: TimeZoneChoice;
  style: TimeStyle;
  // Left out on the page, so the browser's language and zone are used; tests set both.
  locale?: string;
  localTimeZone?: string;
}

export const DEFAULT_TIME_SETTINGS: TimeSettings = { zone: 'local', style: 'readable' };
export const TIME_SETTINGS_KEY = 'budgetgate.timeDisplay.v1';
export const NOT_RECORDED = 'not recorded';

// Times further away than this show no "how long ago".
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

// A Date from a snapshot string, a Date or epoch milliseconds; null when missing or invalid.
export function parseTime(value: unknown): Date | null {
  let date: Date;
  let fromString = false;
  if (value instanceof Date) date = value;
  else if (typeof value === 'number' && Number.isFinite(value)) date = new Date(value);
  else if (typeof value === 'string' && value.trim() !== '') { date = new Date(value); fromString = true; }
  else return null;
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  // Snapshot timestamps come from Soroban runs; reject impossible placeholder years in strings.
  if (fromString && (year < 2000 || year > 2100)) return null;
  return date;
}

function timeZoneOf(settings: TimeSettings): string | undefined {
  return settings.zone === 'utc' ? 'UTC' : settings.localTimeZone;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

// The wall-clock time in a zone, and that zone's offset from UTC in minutes at that moment.
function wallClock(date: Date, timeZone: string | undefined) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === type)?.value);
  const wall = { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const offset = Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  return { ...wall, offset };
}

// "2026-12-03 13:00:00 UTC" or "2026-12-03 14:00:00 +01:00": sorts as text, and keeps the zone.
export function sortableTime(date: Date, settings: TimeSettings): string {
  const w = wallClock(date, timeZoneOf(settings));
  const day = `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)} ${pad(w.hour)}:${pad(w.minute)}:${pad(w.second)}`;
  if (settings.zone === 'utc') return `${day} UTC`;
  const sign = w.offset < 0 ? '−' : '+';
  const abs = Math.abs(w.offset);
  return `${day} ${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

// In the reader's language, with the zone's short name, e.g. "Dec 3, 2026, 1:00:00 PM UTC".
export function readableTime(date: Date, settings: TimeSettings): string {
  return new Intl.DateTimeFormat(settings.locale, {
    timeZone: timeZoneOf(settings),
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

// "5 minutes ago", "in 2 hours", "yesterday": only within a week of now, otherwise null.
export function relativeTime(date: Date, now: number, locale?: string): string | null {
  const diff = date.getTime() - now;
  const abs = Math.abs(diff);
  if (abs > RECENT_MS) return null;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < 45_000) return format.format(0, 'second');
  if (abs < 45 * minute) return format.format(Math.round(diff / minute), 'minute');
  if (abs < 22 * hour) return format.format(Math.round(diff / hour), 'hour');
  return format.format(Math.round(diff / day), 'day');
}

export interface FormattedTime {
  // What the page shows, with the zone; "not recorded" for a missing or invalid time.
  text: string;
  // The exact instant for <time dateTime>, or null.
  iso: string | null;
  // How long ago (or until), for recent times.
  relative: string | null;
}

export function formatTime(value: unknown, settings: TimeSettings, now: number = Date.now()): FormattedTime {
  const date = parseTime(value);
  if (!date) return { text: NOT_RECORDED, iso: null, relative: null };
  return {
    text: settings.style === 'sortable' ? sortableTime(date, settings) : readableTime(date, settings),
    iso: date.toISOString(),
    relative: relativeTime(date, now, settings.locale),
  };
}

// Whether a time is close enough to now that its "how long ago" can change while the page is open.
export function isRecent(value: unknown, now: number = Date.now()): boolean {
  const date = parseTime(value);
  return date !== null && Math.abs(date.getTime() - now) <= RECENT_MS + 24 * 60 * 60 * 1000;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

// The reader's choice, kept in this browser; the default is the reader's own zone, readable.
export function loadTimeSettings(storage: StorageLike | null = browserStorage()): TimeSettings {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(TIME_SETTINGS_KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      const { zone, style } = saved as Record<string, unknown>;
      return {
        zone: zone === 'utc' ? 'utc' : 'local',
        style: style === 'sortable' ? 'sortable' : 'readable',
      };
    }
  } catch {
    // Unreadable storage or a damaged value: use the default.
  }
  return { ...DEFAULT_TIME_SETTINGS };
}

export function saveTimeSettings(settings: TimeSettings, storage: StorageLike | null = browserStorage()): void {
  try {
    storage?.setItem(TIME_SETTINGS_KEY, JSON.stringify({ zone: settings.zone, style: settings.style }));
  } catch {
    // Storage full or blocked: the choice lasts until the page is closed.
  }
}

// The name of the reader's zone, such as "Europe/Berlin", for the switch.
export function localZoneName(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'this computer';
}

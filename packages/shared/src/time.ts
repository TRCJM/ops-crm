/**
 * Business time rules. The spec says "PST"; we use America/Los_Angeles so the
 * rules follow Pacific wall-clock time across daylight saving changes.
 */
export const BUSINESS_TZ = "America/Los_Angeles";

export interface WallTime {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function toWallTime(date: Date): WallTime {
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: WEEKDAY[parts.weekday],
  };
}

/** Offset (ms) of the business zone from UTC at the given instant. */
function offsetAt(ms: number): number {
  const d = new Date(ms);
  const w = toWallTime(d);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, d.getUTCSeconds());
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Converts a Pacific wall-clock time to a UTC Date (DST-aware). */
export function wallTimeToDate(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let ms = guess - offsetAt(guess);
  ms = guess - offsetAt(ms);
  return new Date(ms);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD in Pacific time. */
export function toDateKey(date: Date): string {
  const w = toWallTime(date);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

export function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

/** Adds calendar days to a YYYY-MM-DD key. */
export function addDays(key: string, days: number): string {
  const { year, month, day } = parseDateKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Monday (YYYY-MM-DD) of the Pacific week containing `date`. */
export function weekStartKey(date: Date): string {
  const w = toWallTime(date);
  const sinceMonday = (w.weekday + 6) % 7;
  return addDays(`${w.year}-${pad(w.month)}-${pad(w.day)}`, -sinceMonday);
}

export function weekStartOfKey(key: string): string {
  const { year, month, day } = parseDateKey(key);
  const wd = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addDays(key, -((wd + 6) % 7));
}

/** Instant at which the week starting `mondayKey` locks: the prior Thursday 11:00 PM Pacific. */
export function lockInstantForWeek(mondayKey: string): Date {
  const { year, month, day } = parseDateKey(addDays(mondayKey, -4));
  return wallTimeToDate(year, month, day, 23, 0);
}

/**
 * The latest week (Monday key) whose availability is locked at `now`.
 * The current week is always locked; the upcoming week locks Thursday 11 PM Pacific.
 */
export function lockedThroughWeekStart(now: Date): string {
  const current = weekStartKey(now);
  const next = addDays(current, 7);
  return now.getTime() >= lockInstantForWeek(next).getTime() ? next : current;
}

export function isWeekLocked(mondayKey: string, now: Date): boolean {
  return mondayKey <= lockedThroughWeekStart(now);
}

export const SIGNATURE_CUTOFF_HOUR = 18;
export const FOLLOW_UP_HOUR = 8;

/**
 * When to send the sign-off email for a job completed without a signature:
 * before 6:00 PM Pacific → immediately; at/after 6:00 PM → 8:00 AM the next morning.
 */
export function signatureFollowUpAt(completedAt: Date): { sendAt: Date; immediate: boolean } {
  const w = toWallTime(completedAt);
  if (w.hour < SIGNATURE_CUTOFF_HOUR) return { sendAt: completedAt, immediate: true };
  const next = parseDateKey(addDays(toDateKey(completedAt), 1));
  return { sendAt: wallTimeToDate(next.year, next.month, next.day, FOLLOW_UP_HOUR, 0), immediate: false };
}

export const REVIEW_GATE_DELAY_MS = 60 * 60 * 1000;

/** "HH:MM" → minutes since midnight. */
export function hhmmToMinutes(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function minutesToHhmm(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** Minutes since Pacific midnight for an instant. */
export function minutesOfDay(date: Date): number {
  const w = toWallTime(date);
  return w.hour * 60 + w.minute;
}

/** Day-of-week label ("Mon".."Sun") of a YYYY-MM-DD key. */
export function dayLabel(key: string): "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun" {
  const { year, month, day } = parseDateKey(key);
  const wd = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const)[wd];
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString("en-US", { timeZone: BUSINESS_TZ, hour: "numeric", minute: "2-digit" });
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", { timeZone: BUSINESS_TZ, weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

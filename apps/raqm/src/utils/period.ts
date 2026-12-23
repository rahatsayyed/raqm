export type PeriodType = 'daily' | 'weekly' | 'monthly' | 'custom';

export interface PeriodBounds {
  from: number;
  to: number;
}

/** Local calendar day containing `ref`: 00:00:00.000 → 23:59:59.999. */
export function getDayBounds(ref: Date): PeriodBounds {
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const d = ref.getDate();
  return {
    from: new Date(y, m, d, 0, 0, 0, 0).getTime(),
    to: new Date(y, m, d, 23, 59, 59, 999).getTime(),
  };
}

/** Monday 00:00:00.000 → Sunday 23:59:59.999 of the week containing `ref`. */
export function getWeekBounds(ref: Date): PeriodBounds {
  const day = ref.getDay(); // 0 = Sunday .. 6 = Saturday
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + diffToMonday, 0, 0, 0, 0);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 23, 59, 59, 999);
  return { from: monday.getTime(), to: sunday.getTime() };
}

/** Sentinel month_start_day: each cycle starts on the previous month's last Mon-Fri. */
export const LAST_WORKING_DAY = 0;

function lastWorkingDay(year: number, month: number): Date {
  const d = new Date(year, month + 1, 0);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return d;
}

function getLastWorkingDayBounds(ref: Date): PeriodBounds {
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const startM = ref.getTime() >= lastWorkingDay(y, m).getTime() ? m : m - 1;
  const from = lastWorkingDay(y, startM).getTime();
  const to = lastWorkingDay(y, startM + 1).getTime() - 1;
  return { from, to };
}

/** Month period containing `ref`; `startDay` is LAST_WORKING_DAY or clamped to [1, 28]. */
export function getMonthBounds(ref: Date, startDay: number): PeriodBounds {
  if (startDay === LAST_WORKING_DAY) return getLastWorkingDayBounds(ref);
  const clampedStart = Math.min(Math.max(Math.trunc(startDay), 1), 28);
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const d = ref.getDate();

  let startY = y;
  let startM = m;
  if (d < clampedStart) {
    startM -= 1;
    if (startM < 0) {
      startM = 11;
      startY -= 1;
    }
  }

  let endY = startY;
  let endM = startM + 1;
  if (endM > 11) {
    endM = 0;
    endY += 1;
  }

  const from = new Date(startY, startM, clampedStart, 0, 0, 0, 0).getTime();
  // Date(y, m, 0) rolls back to the last day of month (m-1) — gives startDay-1 of endM correctly,
  // including the calendar-month case where clampedStart-1 === 0.
  const to = new Date(endY, endM, clampedStart - 1, 23, 59, 59, 999).getTime();
  return { from, to };
}

/** The month period `offset` periods away from the one containing `ref`. */
export function shiftMonthBounds(ref: Date, startDay: number, offset: number): PeriodBounds {
  let bounds = getMonthBounds(ref, startDay);
  for (let i = 0; i < Math.abs(offset); i++) {
    bounds = getMonthBounds(new Date(offset < 0 ? bounds.from - 1 : bounds.to + 1), startDay);
  }
  return bounds;
}

/** Date whose month names the period; last-working-day periods are named after the month they mostly cover. */
export function periodLabelDate(from: number, startDay: number): Date {
  const d = new Date(from);
  return startDay === LAST_WORKING_DAY ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : d;
}

/**
 * N-day period containing `ref`, counted in fixed `days`-long blocks starting at
 * `anchorDate`'s local midnight. `days` is clamped to >= 1.
 */
export function getCustomBounds(ref: Date, days: number, anchorDate: Date): PeriodBounds {
  const clampedDays = Math.max(1, Math.trunc(days));
  const anchor = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate(), 0, 0, 0, 0);
  const refMidnight = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0);
  const msPerDay = 24 * 60 * 60 * 1000;
  const dayOffset = Math.round((refMidnight.getTime() - anchor.getTime()) / msPerDay);
  const periodIndex = Math.floor(dayOffset / clampedDays);
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + periodIndex * clampedDays, 0, 0, 0, 0);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + clampedDays - 1, 23, 59, 59, 999);
  return { from: start.getTime(), to: end.getTime() };
}

export type CycleMode = 'calendar' | 'fixed';

/** The single app-wide budget cycle: a calendar month with a start day, or a fixed N-day block. */
export interface CycleConfig {
  mode: CycleMode;
  monthStartDay: number;
  days: number;
  anchor: number;
}

export function getCycleBounds(ref: Date, cfg: CycleConfig): PeriodBounds {
  return cfg.mode === 'fixed'
    ? getCustomBounds(ref, cfg.days, new Date(cfg.anchor))
    : getMonthBounds(ref, cfg.monthStartDay);
}

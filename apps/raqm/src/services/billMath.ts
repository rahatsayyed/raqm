// Pure and Node-runnable.
export type BillFrequency = 'once' | 'weekly' | 'monthly' | 'yearly';

export const BILL_FREQUENCIES: BillFrequency[] = ['once', 'weekly', 'monthly', 'yearly'];

/** Next due date after `due`; anchorDay keeps a 31st bill on month-end instead of drifting. */
export function nextDueDate(due: number, frequency: BillFrequency, anchorDay: number): number | null {
  if (frequency === 'once') return null;
  const d = new Date(due);
  if (frequency === 'weekly') {
    d.setDate(d.getDate() + 7);
    return d.getTime();
  }
  const year = d.getFullYear();
  const month = d.getMonth() + (frequency === 'monthly' ? 1 : 12);
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(anchorDay, lastDay), d.getHours(), d.getMinutes()).getTime();
}

/** First occurrence on or after `from`; a one-off bill keeps its date. */
export function resumeDueDate(due: number, frequency: BillFrequency, anchorDay: number, from: number): number {
  let next = due;
  while (next < from) {
    const after = nextDueDate(next, frequency, anchorDay);
    if (after == null) return due;
    next = after;
  }
  return next;
}

/** Upcoming occurrences starting at `due`, honouring the remaining-payments limit. */
export function billOccurrences(
  due: number, frequency: BillFrequency, anchorDay: number, remaining: number | null, count: number,
): number[] {
  const out: number[] = [];
  let next: number | null = due;
  const max = Math.min(count, remaining ?? count);
  while (next != null && out.length < max) {
    out.push(next);
    next = nextDueDate(next, frequency, anchorDay);
  }
  return out;
}

/** A change under 1 unit or 1% is rounding or tax noise, not a price change. */
export function isPriceChange(previous: number, current: number): boolean {
  const diff = Math.abs(current - previous);
  return previous > 0 && diff >= 1 && diff / previous > 0.01;
}

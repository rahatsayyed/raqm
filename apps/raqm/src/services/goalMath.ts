// Pure and Node-runnable.
const MONTH_MS = (365.25 / 12) * 24 * 60 * 60 * 1000;
const cents = (n: number) => Math.round(n * 100) / 100;

export interface GoalProgress {
  saved: number;
  remaining: number;
  /** 0..1, for the bar */
  ratio: number;
  /** What to put aside each month to make the target date; null without one. */
  perMonth: number | null;
}

export function goalProgress(
  target: number,
  contributions: { amount: number }[],
  targetDate: number | null,
  now: number = Date.now(),
): GoalProgress {
  const saved = cents(contributions.reduce((sum, c) => sum + c.amount, 0));
  const remaining = Math.max(0, cents(target - saved));
  const ratio = target > 0 ? Math.min(1, Math.max(0, saved / target)) : 0;
  const months = targetDate != null ? Math.max(1, Math.ceil((targetDate - now) / MONTH_MS)) : null;
  return { saved, remaining, ratio, perMonth: months != null && remaining > 0 ? cents(remaining / months) : null };
}

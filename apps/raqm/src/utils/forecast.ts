export interface SpendForecast {
  projected: number;
  /** Mean of the previous 3 periods; null until all 3 have data. */
  usual: number | null;
  /** Daily spend for the remaining days that lands on `usual`. */
  dailyToUsual: number | null;
}

// Early-period pace is noise (one rent payment on day 2)
const MIN_DAYS = 7;
export const USUAL_PERIODS = 3;

export function spendForecast(
  spent: number,
  daysElapsed: number,
  totalDays: number,
  previous: (number | null)[],
): SpendForecast | null {
  if (daysElapsed < MIN_DAYS || spent <= 0) return null;
  const projected = (spent / daysElapsed) * totalDays;
  const history = previous.slice(0, USUAL_PERIODS).filter((v): v is number => v !== null);
  const usual = history.length === USUAL_PERIODS ? history.reduce((a, b) => a + b, 0) / USUAL_PERIODS : null;
  const daysLeft = totalDays - daysElapsed;
  const dailyToUsual =
    usual !== null && projected > usual && spent < usual && daysLeft > 0 ? (usual - spent) / daysLeft : null;
  return { projected, usual, dailyToUsual };
}

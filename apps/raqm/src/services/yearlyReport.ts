// Pure and Node-runnable.
import type { TxRecord } from '../db/database';
import { moneyRows, rowsIn, total } from './insightsMath';

export interface YearPeriod {
  label: string;
  year: number;
  startMonth: number;
}

export interface NamedTotal {
  key: number | string | null;
  total: number;
}

function topTotals(rows: TxRecord[], keyOf: (tx: TxRecord) => number | string | null, limit: number): NamedTotal[] {
  const totals = new Map<number | string | null, number>();
  for (const tx of rows) totals.set(keyOf(tx), (totals.get(keyOf(tx)) ?? 0) + tx.amount);
  return [...totals]
    .map(([key, value]) => ({ key, total: Math.round(value * 100) / 100 }))
    .filter((t) => t.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

/** Twelve calendar months from startMonth, with the app's netted spend and income. */
export function buildYearlySummary(txs: TxRecord[], home: string, period: YearPeriod) {
  const money = moneyRows(txs, home);
  const months = Array.from({ length: 12 }, (_, i) => {
    const bounds = {
      from: new Date(period.year, period.startMonth + i, 1).getTime(),
      to: new Date(period.year, period.startMonth + i + 1, 1).getTime() - 1,
    };
    return { from: bounds.from, income: total(rowsIn(money.income, bounds)), spend: total(rowsIn(money.spend, bounds)) };
  });
  const whole = { from: months[0].from, to: new Date(period.year, period.startMonth + 12, 1).getTime() - 1 };
  const spend = rowsIn(money.spend, whole);
  const income = total(rowsIn(money.income, whole));
  const expense = Math.max(0, total(spend));
  return {
    ...whole,
    months,
    income,
    expense,
    savingsRate: income > 0 ? ((income - expense) / income) * 100 : 0,
    topCategories: topTotals(spend, (t) => t.categoryId, 10),
    topMerchants: topTotals(spend, (t) => t.merchantDisplay ?? t.bankName, 10),
  };
}

/** This calendar year, last year and the April to March year containing now. */
export function yearPeriods(now: Date): YearPeriod[] {
  const year = now.getFullYear();
  const fy = now.getMonth() >= 3 ? year : year - 1;
  return [
    { label: String(year), year, startMonth: 0 },
    { label: String(year - 1), year: year - 1, startMonth: 0 },
    { label: `FY ${fy}-${String(fy + 1).slice(2)}`, year: fy, startMonth: 3 },
  ];
}

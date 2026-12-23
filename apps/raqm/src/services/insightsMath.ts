// Pure and Node-runnable.
import type { TxRecord } from '../db/database';
import { currencySymbol } from '../utils/format';
import type { PeriodBounds } from '../utils/period';
import { countsTowardTotals, toSpendRows } from './txIntelligenceCore';

const cents = (n: number) => Math.round(n * 100) / 100;
const within = (ts: number, b: PeriodBounds) => ts >= b.from && ts <= b.to;

const isIncome = (tx: TxRecord) =>
  (tx.type === 'INCOME' || tx.type === 'CREDIT') &&
  tx.deletedAt == null && countsTowardTotals(tx) &&
  tx.linkType !== 'refund' && tx.linkType !== 'split_payment';

/** Income and netted spend rows in the home currency only. */
export function moneyRows(txs: TxRecord[], home: string): { income: TxRecord[]; spend: TxRecord[] } {
  const symbol = currencySymbol(home);
  const inHome = (tx: TxRecord) => currencySymbol(tx.currency) === symbol;
  return { income: txs.filter((t) => isIncome(t) && inHome(t)), spend: toSpendRows(txs).filter(inHome) };
}

export const rowsIn = (rows: TxRecord[], bounds: PeriodBounds) => rows.filter((t) => within(t.timestamp, bounds));
export const total = (rows: TxRecord[]) => cents(rows.reduce((sum, t) => sum + t.amount, 0));

export function cycleTotals(income: TxRecord[], spend: TxRecord[], cycles: PeriodBounds[]) {
  return cycles.map((bounds) => {
    const earned = total(rowsIn(income, bounds));
    const spent = total(rowsIn(spend, bounds));
    return { bounds, income: earned, spend: spent, savings: cents(earned - spent) };
  });
}

export interface Group {
  key: string;
  label: string;
  total: number;
  rows: TxRecord[];
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const UNTAGGED = 'Untagged';

export function byWeekday(spend: TxRecord[]): Group[] {
  const groups = WEEKDAYS.map((label) => ({ key: label, label, total: 0, rows: [] as TxRecord[] }));
  for (const tx of spend) groups[(new Date(tx.timestamp).getDay() + 6) % 7].rows.push(tx);
  return groups.map((g) => ({ ...g, total: total(g.rows) }));
}

/** A transaction with several tags counts under each, so these do not add up to the total. */
export function byTag(spend: TxRecord[]): Group[] {
  const map = new Map<string, TxRecord[]>();
  for (const tx of spend) {
    for (const tag of tx.tags.length ? tx.tags : [UNTAGGED]) {
      const rows = map.get(tag);
      if (rows) rows.push(tx);
      else map.set(tag, [tx]);
    }
  }
  return [...map]
    .map(([label, rows]) => ({ key: label, label, rows, total: total(rows) }))
    .sort((a, b) => b.total - a.total);
}

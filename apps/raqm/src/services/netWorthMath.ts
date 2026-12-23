// Pure and Node-runnable.
import { currencySymbol } from '../utils/format';

export interface Holding {
  amount: number;
  currency: string;
}

export interface BalanceRow {
  bankName: string;
  accountLast4: string | null;
  isFromCard: boolean;
  balance: number | null;
  currency: string;
  accountCurrency?: string | null;
  timestamp: number;
}

export interface SnapshotHolder {
  currency: string;
  snapshots: { date: number; invested: number; value: number }[];
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Adds only what is in the home currency; the rest is totalled per currency, never converted. */
export function sumByCurrency(holdings: Holding[], home: string): { total: number; others: Holding[] } {
  const homeSymbol = currencySymbol(home);
  let total = 0;
  const others = new Map<string, Holding>();
  for (const h of holdings) {
    const symbol = currencySymbol(h.currency);
    if (symbol === homeSymbol) total += h.amount;
    else others.set(symbol, { currency: h.currency, amount: cents((others.get(symbol)?.amount ?? 0) + h.amount) });
  }
  return { total: cents(total), others: [...others.values()] };
}

/** Latest reported balance per non-card account as of `at`. */
export function accountBalances(txs: BalanceRow[], at: number): Holding[] {
  const latest = new Map<string, BalanceRow>();
  for (const tx of txs) {
    if (tx.isFromCard || tx.balance == null || tx.timestamp > at) continue;
    const key = `${tx.bankName}|${tx.accountLast4 ?? ''}`;
    const seen = latest.get(key);
    if (!seen || tx.timestamp > seen.timestamp) latest.set(key, tx);
  }
  return [...latest.values()].map((t) => ({ amount: t.balance as number, currency: t.accountCurrency ?? t.currency }));
}

export function latestSnapshot<T extends { date: number }>(snapshots: T[], at: number): T | null {
  let best: T | null = null;
  for (const s of snapshots) if (s.date <= at && (!best || s.date > best.date)) best = s;
  return best;
}

export function investmentValues(investments: SnapshotHolder[], at: number): Holding[] {
  return investments.flatMap((i) => {
    const s = latestSnapshot(i.snapshots, at);
    return s ? [{ amount: s.value, currency: i.currency }] : [];
  });
}

/** One point per month end for the last `months` months, the last being now; empty leading months are dropped. */
export function netWorthSeries(
  txs: BalanceRow[],
  investments: SnapshotHolder[],
  home: string,
  now: number,
  months = 12,
): { at: number; total: number }[] {
  const ref = new Date(now);
  const points: { at: number; total: number }[] = [];
  for (let back = months - 1; back >= 0; back--) {
    const at = back === 0 ? now : new Date(ref.getFullYear(), ref.getMonth() - back + 1, 0, 23, 59, 59, 999).getTime();
    const holdings = [...accountBalances(txs, at), ...investmentValues(investments, at)];
    if (holdings.length === 0 && points.length === 0) continue;
    points.push({ at, total: sumByCurrency(holdings, home).total });
  }
  return points;
}

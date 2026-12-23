// Pure and Node-runnable.
import type { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { isCreditType, isUsableReference } from '../txIntelligenceCore';
import { payeesMatch, sameCurrency } from '../paymentMatch';

export interface ImportRow {
  amount: number;
  type: TransactionType;
  merchant: string | null;
  timestamp: number;
  notes: string | null;
  categoryName: string | null;
  bankName: string;
  accountLast4: string | null;
  currency: string | null;
  reference: string | null;
}

export interface ExistingRow {
  id: number;
  amount: number;
  type: TransactionType;
  merchant: string | null;
  timestamp: number;
  reference: string | null;
  accountLast4: string | null;
  currency: string | null;
  bankName?: string;
  balance?: number | null;
}

type Comparable = Omit<ExistingRow, 'id'>;

const TIMED_WINDOW_MS = 10 * 60 * 1000;

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
const sameMoney = (a: Comparable, b: Comparable) =>
  Math.round(a.amount * 100) === Math.round(b.amount * 100) &&
  isCreditType(a.type) === isCreditType(b.type) &&
  sameCurrency(a.currency, b.currency);
const usable = (r: string | null) => (r && isUsableReference(r) ? r : null);
const clashing = (a: Comparable, b: Comparable) => {
  const x = usable(a.reference);
  const y = usable(b.reference);
  return x != null && y != null && x !== y;
};
const otherAccount = (a: Comparable, b: Comparable) =>
  !!a.accountLast4 && !!b.accountLast4 && a.accountLast4.slice(-3) !== b.accountLast4.slice(-3);

// The CSV fallback name 'Imported' says nothing about the bank
const bankKey = (name: string | undefined) => {
  const key = (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/bank$/, '');
  return key === 'imported' ? '' : key;
};
/** Without both account numbers, two known banks must agree or the payees must. */
const otherBank = (a: Comparable, b: Comparable) => {
  if (a.accountLast4 && b.accountLast4) return false;
  const x = bankKey(a.bankName);
  const y = bankKey(b.bankName);
  return !!x && !!y && x !== y && !payeesMatch(a.merchant, b.merchant);
};

/** True per row when a stored transaction accounts for it; each stored one covers one row only. */
export function planImport(rows: ImportRow[], existing: ExistingRow[]): boolean[] {
  const duplicate = rows.map(() => false);
  const claimed = new Set<number>();
  const byAmount = new Map<number, ExistingRow[]>();
  for (const e of existing) {
    const key = Math.round(e.amount * 100);
    const bucket = byAmount.get(key);
    if (bucket) bucket.push(e);
    else byAmount.set(key, [e]);
  }
  const bucketFor = (r: ImportRow) => byAmount.get(Math.round(r.amount * 100)) ?? [];

  rows.forEach((row, i) => {
    const ref = usable(row.reference);
    if (!ref) return;
    const hit = bucketFor(row).find((e) => !claimed.has(e.id) && e.reference === ref && sameMoney(row, e));
    if (!hit) return;
    claimed.add(hit.id);
    duplicate[i] = true;
  });

  const pairs: { row: number; id: number; distance: number }[] = [];
  rows.forEach((row, i) => {
    if (duplicate[i]) return;
    for (const e of bucketFor(row)) {
      const distance = Math.abs(e.timestamp - row.timestamp);
      if (claimed.has(e.id) || !sameMoney(row, e) || clashing(row, e) || otherAccount(row, e) || otherBank(row, e)) continue;
      if (distance > TIMED_WINDOW_MS && !sameDay(e.timestamp, row.timestamp)) continue;
      pairs.push({ row: i, id: e.id, distance });
    }
  });
  pairs.sort((a, b) => a.distance - b.distance);
  for (const p of pairs) {
    if (duplicate[p.row] || claimed.has(p.id)) continue;
    duplicate[p.row] = true;
    claimed.add(p.id);
  }
  return duplicate;
}

/** Stricter than planImport: a wrong match here would swallow a real new payment. */
export function smsMatchesImport(sms: Comparable, stored: Comparable): boolean {
  if (!sameMoney(sms, stored) || clashing(sms, stored) || otherAccount(sms, stored)) return false;
  const day = new Date(stored.timestamp);
  const dateOnly = day.getHours() === 0 && day.getMinutes() === 0;
  if (dateOnly ? !sameDay(sms.timestamp, stored.timestamp) : Math.abs(sms.timestamp - stored.timestamp) > TIMED_WINDOW_MS) return false;
  const ref = usable(sms.reference);
  if (ref && ref === usable(stored.reference)) return true;
  // A date alone cannot tell two same-amount payments apart, so it needs balance or payee
  if (dateOnly && stored.balance != null && sms.balance === stored.balance) return true;
  if (!dateOnly && sms.accountLast4 && stored.accountLast4) return true;
  return payeesMatch(sms.merchant, stored.merchant);
}

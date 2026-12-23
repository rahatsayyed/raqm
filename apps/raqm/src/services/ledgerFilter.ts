import type { TransactionType } from '@rahatsayyed/bank-sms-parser';
import type { TxRecord } from '../db/database';

export const UNCATEGORIZED_FILTER = 0;

export interface LedgerFilters {
  type: TransactionType | null;
  categoryId: number | null;
  accountKey: string | null;
}

export const NO_FILTERS: LedgerFilters = { type: null, categoryId: null, accountKey: null };

export function hasFilters(f: LedgerFilters): boolean {
  return f.type != null || f.categoryId != null || f.accountKey != null;
}

export function filterLedger(
  txs: TxRecord[],
  query: string,
  filters: LedgerFilters,
  categoryName: (id: number) => string | undefined,
  accountName: (tx: TxRecord) => string,
): TxRecord[] {
  const q = query.trim().toLowerCase();
  const amount = q.replace(/^(₹|rs\.?|inr)\s*/, '').replace(/,/g, '');
  const isAmount = /^\d+(\.\d*)?$/.test(amount);
  const has = (text: string | null | undefined) => (text ?? '').toLowerCase().includes(q);
  return txs.filter((tx) => {
    if (filters.type != null && tx.type !== filters.type) return false;
    if (filters.categoryId != null && (tx.categoryId ?? UNCATEGORIZED_FILTER) !== filters.categoryId) return false;
    if (filters.accountKey != null && `${tx.bankName}|${tx.accountLast4 ?? ''}` !== filters.accountKey) return false;
    if (!q) return true;
    return (
      (isAmount && tx.amount.toFixed(2).startsWith(amount)) ||
      has(tx.merchant) ||
      has(tx.merchantDisplay) ||
      has(tx.bankName) ||
      has(accountName(tx)) ||
      has(tx.notes) ||
      tx.tags.some(has) ||
      (tx.categoryId != null && has(categoryName(tx.categoryId)))
    );
  });
}

// Pure and Node-runnable.
import type { TxRecord } from '../db/database';
import type { PeriodBounds } from '../utils/period';
import { countsTowardTotals, isRefundCredit, nettedPartner } from './txIntelligenceCore';

/** Expense in the given categories, refunds netted against their expense's category, never below zero. */
export function sumSpend(
  txs: TxRecord[],
  categoryIds: Set<number>,
  bounds: PeriodBounds,
  byId: Map<number, TxRecord>,
  isExcluded: (merchant: string | null) => boolean,
): number {
  let total = 0;
  for (const tx of txs) {
    if (tx.timestamp < bounds.from || tx.timestamp > bounds.to) continue;
    if (!countsTowardTotals(tx) || isExcluded(tx.merchant)) continue;
    if (isRefundCredit(tx)) {
      const partner = nettedPartner(tx, byId);
      const category = partner?.categoryId ?? tx.categoryId;
      if (partner && category != null && categoryIds.has(category)) total -= tx.amount;
      continue;
    }
    if (tx.type === 'EXPENSE' && tx.categoryId != null && categoryIds.has(tx.categoryId)) total += tx.amount;
  }
  return Math.max(0, Math.round(total * 100) / 100);
}

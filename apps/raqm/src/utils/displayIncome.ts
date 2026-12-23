import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import type { TxRecord } from '../db/database';
import { countsTowardTotals } from '../services/txIntelligenceCore';
import type { PeriodBounds } from './period';

export interface DisplayIncome {
  income: number;
  isLastMonth: boolean;
}

/** Display rule only: until salary lands this cycle, count the previous cycle's salary. */
export function resolveDisplayIncome(
  txs: TxRecord[],
  current: PeriodBounds,
  previous: PeriodBounds,
  salaryCategoryId: number | null,
): DisplayIncome {
  let income = 0;
  let previousSalary = 0;
  let hasSalary = false;
  for (const tx of txs) {
    if (tx.deletedAt || !countsTowardTotals(tx)) continue;
    if (tx.type !== TransactionType.INCOME && tx.type !== TransactionType.CREDIT) continue;
    if (tx.linkType === 'refund' || tx.linkType === 'split_payment') continue;
    const isSalary = salaryCategoryId != null && tx.categoryId === salaryCategoryId;
    if (tx.timestamp >= current.from && tx.timestamp <= current.to) {
      income += tx.amount;
      if (isSalary) hasSalary = true;
    } else if (isSalary && tx.timestamp >= previous.from && tx.timestamp <= previous.to) {
      previousSalary += tx.amount;
    }
  }
  if (hasSalary || previousSalary === 0) return { income, isLastMonth: false };
  return { income: income + previousSalary, isLastMonth: true };
}

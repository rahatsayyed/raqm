// Pure and Node-runnable.
import type { TxRecord } from '../db/database';

const ATM_PAYEE = /\batm\b|cash\s*(withdrawal|wdl)/i;
const WITHDRAWAL = /withdrawn|withdrawal|\bwdl\b/i;
const CASH_SOURCE = /\batm\b|\bcash\b/i;

const isCredit = (t: TxRecord) => t.type === 'INCOME' || t.type === 'CREDIT';

export function isAtmWithdrawal(tx: TxRecord): boolean {
  if (tx.type !== 'EXPENSE' || tx.bankName === 'Cash') return false;
  if (ATM_PAYEE.test(tx.merchant ?? '')) return true;
  const sms = tx.rawSms ?? '';
  return WITHDRAWAL.test(sms) && CASH_SOURCE.test(sms);
}

/** Cash in hand, counted from the first transfer into the wallet; null until there is one. */
export function cashBalance(txs: TxRecord[], currency: string): number | null {
  const cash = txs.filter((t) => t.bankName === 'Cash' && t.deletedAt == null && t.currency === currency);
  let start = Infinity;
  for (const t of cash) {
    if (t.linkType === 'self_transfer' && isCredit(t)) start = Math.min(start, t.timestamp);
  }
  if (start === Infinity) return null;
  let total = 0;
  for (const t of cash) {
    if (t.timestamp < start || t.type === 'BALANCE_UPDATE') continue;
    total += isCredit(t) ? t.amount : -t.amount;
  }
  return Math.round(total * 100) / 100;
}

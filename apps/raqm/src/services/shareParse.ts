// Pure and Node-runnable.
import { findAmount, guessDirection } from './notificationText';
import { parseReceipt } from './receiptParse';

export interface SharedDraft {
  amount: number | null;
  merchant: string | null;
  timestamp: number | null;
  income: boolean;
}

// A balance or card limit quoted beside the payment must not be read as the payment.
const STANDING = /\b(?:(?:avl|avbl|available|total|closing|updated|ledger)\.?\s*)?(?:bal(?:ance)?|limit|lmt)\b[^\d\n]{0,20}\d[\d,]*(?:\.\d+)?/gi;
const PAYEE = /\b(?:paid to|sent to|trf to|to|at|from)\s+(?!(?:your|you|a\/c|acct?\b|account|card|bank|the)\b)([a-z0-9][a-z0-9&.'@ -]{1,40}?)(?=\s+(?:on|via|ref|using|upi|for|from|dated|is|has)\b|\s*[.,;\n(]|\s*$)/i;

export function parseSharedText(text: string, now: Date = new Date()): SharedDraft {
  const cleaned = text.replace(STANDING, ' ');
  const receipt = parseReceipt(cleaned.split('\n'), now);
  const payee = PAYEE.exec(cleaned)?.[1].trim();
  return {
    amount: findAmount(cleaned)?.amount ?? receipt.amount,
    merchant: payee && /[a-z]{2}/i.test(payee) ? payee : null,
    timestamp: receipt.timestamp,
    income: guessDirection(cleaned) === 'income' && !/\bdebited\b/i.test(cleaned),
  };
}

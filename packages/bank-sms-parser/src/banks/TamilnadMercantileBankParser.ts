// Ported from PennyWise (AGPL-3.0): https://github.com/sarim2000/pennywiseai-tracker
import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { TransactionType } from '../core/types';

/**
 * Tamilnad Mercantile Bank; the body also says the payee's account "is credited".
 */
export class TamilnadMercantileBankParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'Tamilnad Mercantile Bank';
  }

  canHandle(sender: string): boolean {
    return sender.toUpperCase().replace(/[\s_-]/g, '').includes('TMBANK');
  }

  extractTransactionType(message: string): TransactionType | null {
    const lower = message.toLowerCase();
    if (/your\s+a\/c\s+no\.?\s*\S+\s+is\s+debited/.test(lower)) return TransactionType.EXPENSE;
    if (/your\s+a\/c\s+no\.?\s*\S+\s+is\s+credited/.test(lower)) return TransactionType.INCOME;
    return super.extractTransactionType(message);
  }

  extractAmount(message: string): number | null {
    const match = message.match(/is\s+(?:debited|credited)\s+with\s+Rs\.?\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : super.extractAmount(message);
  }

  extractMerchant(message: string, sender: string): string | null {
    const match = message.match(/linked\s+to\s+([^\s@]+)@\S+/i);
    if (match) {
      const merchant = this.cleanMerchantName(match[1].replace(/^[* ]+|[* ]+$/g, ''));
      if (this.isValidMerchantName(merchant)) return merchant;
    }
    return super.extractMerchant(message, sender);
  }

  extractAccountLast4(message: string): string | null {
    return message.match(/Your\s+A\/c\s+No\.?\s*[X*]*(\d{4})\b/i)?.[1] ?? super.extractAccountLast4(message);
  }

  // "UPI Ref No.628…" has no space after "No.", which the shared pattern misreads
  extractReference(message: string): string | null {
    return message.match(/UPI\s+Ref\s+No\.?\s*(\d+)/i)?.[1] ?? super.extractReference(message);
  }

  extractBalance(message: string): number | null {
    const match = message.match(/AVBL\s+bal\s+is\s+Rs\.?\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : super.extractBalance(message);
  }
}

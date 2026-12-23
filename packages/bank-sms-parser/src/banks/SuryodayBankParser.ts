// Ported from PennyWise (AGPL-3.0): https://github.com/sarim2000/pennywiseai-tracker
import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { TransactionType } from '../core/types';

/**
 * Suryoday Small Finance Bank credit card; "Avlb" is the remaining limit, not a balance.
 */
export class SuryodayBankParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'Suryoday Small Finance Bank';
  }

  canHandle(sender: string): boolean {
    const upper = sender.toUpperCase();
    return upper.includes('SSFBNK') || upper.includes('SURYODAY');
  }

  private isCardSpend(message: string): boolean {
    return /\bspent\s+on\s+.*?\bCC\s+\d{4}\b/i.test(message);
  }

  extractTransactionType(message: string): TransactionType | null {
    return this.isCardSpend(message) ? TransactionType.CREDIT : super.extractTransactionType(message);
  }

  extractAmount(message: string): number | null {
    const match = message.match(/^\s*(?:Rs\.?|INR)\s*([0-9,]+(?:\.\d{1,2})?)\s+spent\b/i);
    return match ? this.parseAmount(match[1]) : super.extractAmount(message);
  }

  extractMerchant(message: string, sender: string): string | null {
    return this.isCardSpend(message) ? null : super.extractMerchant(message, sender);
  }

  extractAccountLast4(message: string): string | null {
    return message.match(/\bCC\s+(\d{4})\b/)?.[1] ?? super.extractAccountLast4(message);
  }

  extractAvailableLimit(message: string): number | null {
    const match = message.match(/\bAvlb\.?\s+(?:Rs\.?|INR)\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : super.extractAvailableLimit(message);
  }

  extractBalance(message: string): number | null {
    return this.isCardSpend(message) ? null : super.extractBalance(message);
  }

  detectIsCard(message: string): boolean {
    return this.isCardSpend(message) || super.detectIsCard(message);
  }

  extractReference(message: string): string | null {
    return this.isCardSpend(message) ? null : super.extractReference(message);
  }
}

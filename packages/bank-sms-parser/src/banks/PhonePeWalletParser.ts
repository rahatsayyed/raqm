// Ported from PennyWise (AGPL-3.0): https://github.com/sarim2000/pennywiseai-tracker
import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { TransactionType } from '../core/types';

/**
 * PhonePe wallet only: PhonePe UPI payments are already recorded by the bank's own SMS.
 */
export class PhonePeWalletParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'PhonePe Wallet';
  }

  canHandle(sender: string): boolean {
    // "com.phonepe.app" notifications belong to the UPI app parser
    if (sender.includes('.')) return false;
    const upper = sender.toUpperCase();
    return upper.includes('PHONPE') || upper.includes('PHONEPE');
  }

  isTransactionMessage(message: string): boolean {
    if (!message.toLowerCase().includes('phonepe wallet')) return false;
    return super.isTransactionMessage(message);
  }

  // Only the words before "PhonePe wallet", so a merchant name can't flip the direction
  extractTransactionType(message: string): TransactionType | null {
    const action = message.toLowerCase().split('phonepe wallet')[0];
    if (action.includes('paid') || action.includes('debited')) return TransactionType.EXPENSE;
    if (['refund', 'credited', 'added', 'loaded'].some((w) => action.includes(w))) return TransactionType.INCOME;
    return null;
  }

  extractMerchant(message: string, sender: string): string | null {
    const match = message.match(/via\s+PhonePe\s+wallet\s+(?:for|to|at)\s+(.+?)\.(?:\s|$)/i);
    if (match) {
      const merchant = this.cleanMerchantName(match[1].trim());
      if (this.isValidMerchantName(merchant)) return merchant;
    }
    return super.extractMerchant(message, sender);
  }

  extractAccountLast4(_message: string): string | null {
    return null;
  }

  extractBalance(message: string): number | null {
    const match = message.match(/Remaining\s+balance:?\s*(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : super.extractBalance(message);
  }
}

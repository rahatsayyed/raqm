// Ported from PennyWise (AGPL-3.0): https://github.com/sarim2000/pennywiseai-tracker
import { BaseIndianBankParser } from '../core/BaseIndianBankParser';

const UPI_INFO = /UPI\/(?:DR|CR)\/(\d+)\/([^/]+)\//i;

/**
 * SVC (Shamrao Vitthal) Co-operative Bank.
 */
export class SVCBankParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'SVC Co-operative Bank';
  }

  // Segment match, so unrelated headers containing "SVC" don't match
  canHandle(sender: string): boolean {
    return sender.toUpperCase().split(/[\s_-]+/).some((p) => p === 'SVC' || p.startsWith('SVCB'));
  }

  extractAmount(message: string): number | null {
    const match = message.match(/(?:DEBITED|CREDITED)\s+for\s+Rs\.?\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : super.extractAmount(message);
  }

  extractBalance(message: string): number | null {
    const match = message.match(/Clr\s+Bal\s+Rs\.?\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : super.extractBalance(message);
  }

  extractMerchant(message: string, sender: string): string | null {
    const match = message.match(UPI_INFO);
    if (match) {
      const merchant = this.cleanMerchantName(match[2].trim());
      if (this.isValidMerchantName(merchant)) return merchant;
    }
    return super.extractMerchant(message, sender);
  }

  extractReference(message: string): string | null {
    return message.match(UPI_INFO)?.[1] ?? super.extractReference(message);
  }
}

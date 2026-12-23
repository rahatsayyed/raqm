// Ported from PennyWise (AGPL-3.0): https://github.com/sarim2000/pennywiseai-tracker
import { BaseIndianBankParser } from '../core/BaseIndianBankParser';

/**
 * West Bengal State Co-operative Bank (senders WBSCBL / WBCBL).
 */
export class WBSCBLBankParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'West Bengal State Co-operative Bank';
  }

  canHandle(sender: string): boolean {
    const upper = sender.toUpperCase();
    return upper.includes('WBSCBL') || upper.includes('WBCBL');
  }

  // The UPI debit names only a masked destination account
  extractMerchant(message: string, sender: string): string | null {
    return super.extractMerchant(message, sender) ??
      (/UPI/i.test(message) && /debited/i.test(message) ? 'UPI Payment' : null);
  }
}

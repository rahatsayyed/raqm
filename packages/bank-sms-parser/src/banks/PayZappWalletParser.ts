// Ported from PennyWise (AGPL-3.0): https://github.com/sarim2000/pennywiseai-tracker
import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { CompiledPatterns } from '../core/CompiledPatterns';
import { TransactionType } from '../core/types';
import { HDFCBankParser } from './HDFCBankParser';

/**
 * HDFC PayZapp Wallet: a prepaid balance separate from any HDFC bank account.
 */
export class PayZappWalletParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'PayZapp Wallet';
  }

  // HDFC senders too: HDFCBankParser hands wallet bodies over
  canHandle(sender: string): boolean {
    // Dotted senders are app package names, not SMS headers
    if (sender.includes('.')) return false;
    return sender.toUpperCase().includes('PAYZAP') || new HDFCBankParser().canHandle(sender);
  }

  // The base keyword list lacks "Deducted", so the wallet shape is the gate
  isTransactionMessage(message: string): boolean {
    return CompiledPatterns.HDFC.PAYZAPP_WALLET_BODY.test(message) && !this.isNonTransactionMessage(message);
  }

  extractTransactionType(message: string): TransactionType | null {
    const lower = message.toLowerCase();
    if (lower.includes('deducted')) return TransactionType.EXPENSE;
    if (lower.includes('credited')) return TransactionType.INCOME;
    return null;
  }

  // The SMS names no counterparty
  extractMerchant(_message: string, _sender: string): string | null {
    return null;
  }

  extractAccountLast4(_message: string): string | null {
    return null;
  }

  extractBalance(message: string): number | null {
    const match = message.match(/Bal:?\s*(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.\d{1,2})?)/i);
    return match ? this.parseAmount(match[1]) : null;
  }
}

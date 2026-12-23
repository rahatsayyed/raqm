import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { ParsedTransaction, TransactionType } from '../core/types';

// The compact account-statement-style debit form: "Acct XXXX9099 Dr. INR 800.00".
// Carries no standard transaction keyword, so both amount extraction and the
// isTransactionMessage/extractTransactionType gates need to recognize it explicitly.
const COMPACT_DEBIT_PATTERN = /\bDr\.?\s*(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)(?!\d)(?!\.\d)/i;
// "A/c XX1234 Cr INR 1,000.00 on … from NAME; IMPS: …"
const COMPACT_CREDIT_PATTERN = /\bCr\.?\s*(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)(?!\d)(?!\.\d)/i;

/**
 * Parser for Canara Bank SMS messages
 */
export class CanaraBankParser extends BaseIndianBankParser {
  getBankName(): string {
    return 'Canara Bank';
  }

  canHandle(sender: string): boolean {
    const normalizedSender = sender.toUpperCase();
    return normalizedSender.includes('CANBNK') || normalizedSender.includes('CANARA');
  }

  extractAmount(message: string): number | null {
    const compactMatch = message.match(COMPACT_DEBIT_PATTERN);
    if (compactMatch) {
      const amount = parseFloat(compactMatch[1].replace(/,/g, ''));
      if (!isNaN(amount)) return amount;
    }

    const compactCredit = message.match(COMPACT_CREDIT_PATTERN);
    if (compactCredit) return this.parseAmount(compactCredit[1]);

    // Pattern: Rs.23.00 paid thru
    const upiAmountPattern = /Rs\.?\s*([\d,]+(?:\.\d{2})?)\s+paid/i;
    const upiMatch = message.match(upiAmountPattern);
    if (upiMatch) {
      const amount = parseFloat(upiMatch[1].replace(/,/g, ''));
      if (!isNaN(amount)) return amount;
    }

    // Pattern: INR 50.00 has been DEBITED
    const debitPattern = /INR\s+([\d,]+(?:\.\d{2})?)\s+has\s+been\s+DEBITED/i;
    const debitMatch = message.match(debitPattern);
    if (debitMatch) {
      const amount = parseFloat(debitMatch[1].replace(/,/g, ''));
      if (!isNaN(amount)) return amount;
    }

    // Fall back to base class patterns
    return super.extractAmount(message);
  }

  extractMerchant(message: string, sender: string): string | null {
    // Pattern 1: RTGS/NEFT incoming - "by Sender AXIS MUTUAL FUND REDEMPTION PO, IFSC..."
    // Extract the sender name before IFSC/comma
    const rtgsSenderPattern = /by\s+Sender\s+([^,]+?)(?:,\s*IFSC|,\s*Sender\s+A\/c|\s*$)/i;
    const rtgsMatch = message.match(rtgsSenderPattern);
    if (rtgsMatch) {
      const merchant = this.cleanMerchantName(rtgsMatch[1].trim());
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    // "to NAME; UPI:" / "from NAME; IMPS:": the name may contain dots
    const counterparty = message.match(/\b(?:to|from)\s+([^;]+?)\s*;\s*(?:UPI|IMPS|NEFT|RTGS)/i);
    if (counterparty) {
      const raw = counterparty[1].trim();
      const merchant = this.cleanMerchantName(raw.includes('@') ? raw.split('@')[0] : raw);
      if (merchant.length > 0 && (this.isValidMerchantName(merchant) || raw.includes('@'))) {
        return merchant;
      }
    }

    // Pattern 2: UPI - paid thru A/C XX1234 on 08-8-25 16:41:00 to BMTC BUS KA57F6
    const upiMerchantPattern = /\sto\s+([^,;]+?)(?:[,;]\s*UPI|\.|-Canara)/i;
    const upiMatch = message.match(upiMerchantPattern);
    if (upiMatch) {
      const merchant = this.cleanMerchantName(upiMatch[1].trim());
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    // Check if it's a generic debit
    if (message.toLowerCase().includes('debited')) {
      return 'Canara Bank Debit';
    }

    // Fall back to base class patterns
    return super.extractMerchant(message, sender);
  }

  extractAccountLast4(message: string): string | null {
    const base = super.extractAccountLast4(message);
    if (base !== null && base !== undefined) return base;

    // Pattern: account XXX123 or A/C XX1234
    const accountPattern = /(?:account|A\/C)\s+([X*\d]+)/i;
    const accountMatch = message.match(accountPattern);
    if (accountMatch) {
      return this.extractLast4Digits(accountMatch[1]);
    }

    return null;
  }

  extractBalance(message: string): number | null {
    // Pattern: Total Avail.bal INR 1,092.62
    const balancePattern = /(?:Total\s+)?Avail\.?bal\s+INR\s+([\d,]+(?:\.\d{2})?)/i;
    const balanceMatch = message.match(balancePattern);
    if (balanceMatch) {
      const balance = parseFloat(balanceMatch[1].replace(/,/g, ''));
      if (!isNaN(balance)) return balance;
    }

    return super.extractBalance(message);
  }

  extractReference(message: string): string | null {
    // Pattern: UPI Ref 123456789012
    const upiRefPattern = /UPI\s+Ref\s+(\d+)/i;
    const upiRefMatch = message.match(upiRefPattern);
    if (upiRefMatch) {
      return upiRefMatch[1];
    }

    const railRef = message.match(/\b(?:IMPS|NEFT|RTGS)\s*:\s*(\w+)/i);
    if (railRef) return railRef[1];

    return super.extractReference(message);
  }

  isTransactionMessage(message: string): boolean {
    const lowerMessage = message.toLowerCase();

    // Skip failed transactions
    if (lowerMessage.includes('failed due to')) {
      return false;
    }

    // A card bill payment is a transfer from the user's own account, not income
    if (lowerMessage.includes('received for canarabank creditcard')) {
      return false;
    }

    // Defer to the base class first: it also rejects OTP/promo/reminder messages
    if (super.isTransactionMessage(message)) {
      return true;
    }

    // The compact "Dr."/"Cr" forms carry no standard keyword
    return !this.isNonTransactionMessage(message) &&
      (COMPACT_DEBIT_PATTERN.test(message) || COMPACT_CREDIT_PATTERN.test(message));
  }

  extractTransactionType(message: string): TransactionType | null {
    const lowerMessage = message.toLowerCase();

    // Mutual fund REDEMPTION credited = INCOME (money coming in from selling investment)
    // This overrides the base class which would mark "mutual fund" as INVESTMENT
    if (lowerMessage.includes('redemption') && lowerMessage.includes('credited')) {
      return TransactionType.INCOME;
    }

    if (COMPACT_DEBIT_PATTERN.test(message)) {
      return TransactionType.EXPENSE;
    }

    if (COMPACT_CREDIT_PATTERN.test(message)) {
      return TransactionType.INCOME;
    }

    // Fall back to base class
    return super.extractTransactionType(message);
  }
}

export default new CanaraBankParser();

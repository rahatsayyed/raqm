import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { ParsedTransaction, TransactionType } from '../core/types';

// "Spent USD 100 Axis Bank Card…" / "Spent Card no. XX0000 USD 10…": 1 = ISO code, 2 = amount
const FOREIGN_SPEND = /\bSpent\s+(?:Card\s+no\.\s*\S+\s+)?([A-Z]{3})\s+((?:[0-9,]+(?:\.\d{1,2})?|\.\d{1,2}))\b/;

/**
 * Parser for Axis Bank SMS messages
 */
export class AxisBankParser extends BaseIndianBankParser {

  getBankName(): string {
    return 'Axis Bank';
  }

  canHandle(sender: string): boolean {
    const normalizedSender = sender.toUpperCase();
    return (
      normalizedSender.includes('AXIS BANK') ||
      normalizedSender.includes('AXISBANK') ||
      normalizedSender.includes('AXISBK') ||
      normalizedSender.includes('AXISB') ||
      // DLT patterns for transactions (-S suffix)
      /^[A-Z]{2}-AXISBK-S$/.test(normalizedSender) ||
      /^[A-Z]{2}-AXISBANK-S$/.test(normalizedSender) ||
      /^[A-Z]{2}-AXIS-S$/.test(normalizedSender) ||
      // Legacy patterns
      /^[A-Z]{2}-AXISBK$/.test(normalizedSender) ||
      /^[A-Z]{2}-AXIS$/.test(normalizedSender) ||
      // Direct sender IDs
      normalizedSender === 'AXISBK' ||
      normalizedSender === 'AXISBANK' ||
      normalizedSender === 'AXIS'
    );
  }

  private foreignSpend(message: string): RegExpMatchArray | null {
    const match = message.match(FOREIGN_SPEND);
    return match && match[1] !== 'INR' ? match : null;
  }

  protected transactionCurrency(message: string): string {
    return this.foreignSpend(message)?.[1] ?? this.getCurrency();
  }

  // The card's balance and limit stay in INR
  protected accountCurrency(message: string): string | null {
    return this.foreignSpend(message) ? this.getCurrency() : null;
  }

  extractAmount(message: string): number | null {
    const foreign = this.foreignSpend(message);
    if (foreign) return this.parseAmount(foreign[2]);

    const inrDebitPattern = /INR\s+([0-9,]+(?:\.\d{2})?)\s+debited/i;
    const inrDebitMatch = message.match(inrDebitPattern);
    if (inrDebitMatch) {
      const amount = parseFloat(inrDebitMatch[1].replace(/,/g, ''));
      if (!isNaN(amount)) return amount;
    }

    const inrCreditPattern = /INR\s+([0-9,]+(?:\.\d{2})?)\s+credited/i;
    const inrCreditMatch = message.match(inrCreditPattern);
    if (inrCreditMatch) {
      const amount = parseFloat(inrCreditMatch[1].replace(/,/g, ''));
      if (!isNaN(amount)) return amount;
    }

    const paymentPattern = /Payment\s+of\s+INR\s+([0-9,]+(?:\.\d{2})?)/i;
    const paymentMatch = message.match(paymentPattern);
    if (paymentMatch) {
      const amount = parseFloat(paymentMatch[1].replace(/,/g, ''));
      if (!isNaN(amount)) return amount;
    }

    return super.extractAmount(message);
  }

  extractMerchant(message: string, sender: string): string | null {
    // ATM withdrawal detection
    // Pattern: "debited from A/c no. XX589034 on AXIS BANK L" or similar
    const lowerMessage = message.toLowerCase();
    if (
      lowerMessage.includes('debited from a/c no.') &&
      lowerMessage.includes(' on axis bank')
    ) {
      return 'ATM';
    }

    // Also check for explicit ATM mentions
    if (
      (lowerMessage.includes('atm') || lowerMessage.includes('cash withdrawal')) &&
      lowerMessage.includes('debited')
    ) {
      return 'ATM';
    }

    // Debit card transaction pattern (Issue #120)
    // Pattern: "debited from A/c no. XXxxxxy on BURGRILL 04-12-2025 13:13:27 IST"
    // Extract merchant name between "on" and the date pattern
    const debitCardPattern = /debited from A\/c no\. [^\s]+ on ([^0-9]+?)(?:\d{2}-\d{2}-\d{4})/i;
    const debitCardMatch = message.match(debitCardPattern);
    if (debitCardMatch) {
      const merchant = this.cleanMerchantName(debitCardMatch[1].trim());
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    // "… 17:31:29 IST at MERCHANT. Avl limit"
    const spentAtMatch = message.match(/\bIST\s+at\s+([^\n]+?)\.?\s*(?:\n|Avl\s+L(?:imit|mt)|$)/i);
    if (spentAtMatch) {
      const merchant = this.cleanMerchantName(spentAtMatch[1].trim());
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    // Credit card "Spent" transactions with merchant on separate line
    // Format 1: "Spent INR 131\nAxis Bank Card no. XX0818\n05-10-25 09:43:27 IST\nSwiggy Limi\nAvl Limit:"
    // Format 2: "Spent\nCard no. XX7441\nINR 562\n01-09-25 12:04:18\nAVENUE SUPE\nAvl Lmt"
    const spentPatternWithIST = /Spent[\s\S]*?IST\s*\n\s*([^\n]+?)(?:\s*\n|\s*Avl Limit:|\s*Avl Lmt|\s*Not you?)/i;
    const spentISTMatch = message.match(spentPatternWithIST);
    if (spentISTMatch) {
      let merchant = spentISTMatch[1].trim();

      // Clean up truncated merchant names by removing common truncation patterns
      merchant = merchant.replace(/\s+Limi$/, '');  // "Swiggy Limi" -> "Swiggy"
      merchant = merchant.replace(/\s+Pay$/, '');   // "Amazon Pay" -> "Amazon"
      merchant = merchant.replace(/\s+SUPE$/, '');  // "AVENUE SUPE" -> "AVENUE"

      merchant = this.cleanMerchantName(merchant);
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    // Alternative pattern without IST (for formats that use different time formats)
    const spentPatternWithTime = /Spent[\s\S]*?\d{2}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s*\n\s*([^\n]+?)(?:\s*\n|\s*Avl Limit:|\s*Avl Lmt|\s*Not you?)/i;
    const spentTimeMatch = message.match(spentPatternWithTime);
    if (spentTimeMatch) {
      let merchant = spentTimeMatch[1].trim();

      // Clean up truncated merchant names
      merchant = merchant.replace(/\s+Limi$/, '');
      merchant = merchant.replace(/\s+Pay$/, '');
      merchant = merchant.replace(/\s+SUPE$/, '');

      merchant = this.cleanMerchantName(merchant);
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    const upiMerchantPattern = /UPI\/[^/]+\/[^/]+\/([^\n]+?)(?:\s*Not you|\s*$)/i;
    const upiMerchantMatch = message.match(upiMerchantPattern);
    if (upiMerchantMatch) {
      const merchant = this.cleanMerchantName(upiMerchantMatch[1].trim());
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    const upiPersonPattern = /UPI\/P2A\/[^/]+\/([^\n]+?)(?:\s*Not you|\s*$)/i;
    const upiPersonMatch = message.match(upiPersonPattern);
    if (upiPersonMatch) {
      const merchant = this.cleanMerchantName(upiPersonMatch[1].trim());
      if (this.isValidMerchantName(merchant)) {
        return merchant;
      }
    }

    const infoPattern = /Info\s*[-–]\s*([^.\n]+?)(?:\.\s*Chk|\s*$)/i;
    const infoMatch = message.match(infoPattern);
    if (infoMatch) {
      const info = infoMatch[1].trim();
      if (info.toLowerCase().includes('salary')) {
        return 'Salary';
      }
      return this.cleanMerchantName(info);
    }

    // Fall back to base class patterns
    const generic = super.extractMerchant(message, sender);
    if (generic !== null) return generic;

    // IMPS narration names no payee, so label it by direction
    if (/\bIMPS[/-][A-Z0-9]{3}[/-]/i.test(message)) {
      return this.extractTransactionType(message) === TransactionType.INCOME ? 'IMPS Credit' : 'IMPS Debit';
    }
    return null;
  }

  extractAccountLast4(message: string): string | null {
    const superResult = super.extractAccountLast4(message);
    if (superResult !== null && superResult !== undefined) return superResult;

    // Pattern 1: "A/c no. XXNNNN" or "A/c no. XXxxxxy"
    const acNoPattern = /A\/c\s+no\.\s+([X*xX\d]+)/i;
    const acNoMatch = message.match(acNoPattern);
    if (acNoMatch) {
      return this.extractLast4Digits(acNoMatch[1]);
    }

    // Pattern 2: "Card no. XXNNNN"
    const cardNoPattern = /Card\s+no\.\s+([X*\d]+)/i;
    const cardNoMatch = message.match(cardNoPattern);
    if (cardNoMatch) {
      return this.extractLast4Digits(cardNoMatch[1]);
    }

    // Pattern 3: "Credit Card XXNNNN"
    const creditCardPattern = /Credit\s+Card\s+([X*\d]+)/i;
    const creditCardMatch = message.match(creditCardPattern);
    if (creditCardMatch) {
      return this.extractLast4Digits(creditCardMatch[1]);
    }

    return null;
  }

  extractReference(message: string): string | null {
    const upiRefPattern = /UPI\/[^/]+\/([0-9]+)/i;
    const upiRefMatch = message.match(upiRefPattern);
    if (upiRefMatch) {
      return upiRefMatch[1];
    }

    const impsRefMatch = message.match(/IMPS\/[A-Z0-9]{3}\/(\d{6,})/i);
    if (impsRefMatch) return impsRefMatch[1];

    return super.extractReference(message);
  }

  isTransactionMessage(message: string): boolean {
    const lowerMessage = message.toLowerCase();

    // Skip Axis-specific payment confirmation messages (payment TO card, not spending)
    if (
      lowerMessage.includes('payment') &&
      lowerMessage.includes('has been received') &&
      lowerMessage.includes('towards your axis bank')
    ) {
      return false;
    }

    // Base class handles common payment reminders and other non-transaction messages
    return super.isTransactionMessage(message);
  }

  extractTransactionType(message: string): TransactionType | null {
    const lowerMessage = message.toLowerCase();

    // Credit card transactions: if message contains "Avl Limit" or "Avl Lmt", it's a credit card
    if (lowerMessage.includes('avl limit') || lowerMessage.includes('avl lmt')) {
      return TransactionType.CREDIT;
    }

    // Explicit credit card mention
    if (
      (lowerMessage.includes('credit card') || lowerMessage.includes(' cc ')) &&
      (lowerMessage.includes('debited') || lowerMessage.includes('spent'))
    ) {
      return TransactionType.CREDIT;
    }

    // Fall back to base class for standard checks
    return super.extractTransactionType(message);
  }

  extractAvailableLimit(message: string): number | null {
    // Axis Bank specific patterns using "INR" instead of "Rs"
    const axisCreditLimitPatterns = [
      // "Avl Limit: INR 217162.72"
      /Avl\s+Limit:?\s*INR\s+([0-9,]+(?:\.\d{1,2})?)/i,
      // "Avl Lmt INR 4632.87"
      /Avl\s+Lmt\s+INR\s+([0-9,]+(?:\.\d{1,2})?)/i,
      // "Available limit INR 111,111.89"
      /Available\s+limit:?\s*INR\s+([0-9,]+(?:\.\d{1,2})?)/i,
    ];

    for (const pattern of axisCreditLimitPatterns) {
      const match = message.match(pattern);
      if (match) {
        const limitStr = match[1].replace(/,/g, '');
        const limit = parseFloat(limitStr);
        if (!isNaN(limit)) return limit;
      }
    }

    // Fall back to base class patterns (for Rs-based formats)
    return super.extractAvailableLimit(message);
  }
}

export default new AxisBankParser();

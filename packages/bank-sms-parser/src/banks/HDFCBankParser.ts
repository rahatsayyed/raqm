import { BaseIndianBankParser } from '../core/BaseIndianBankParser';
import { ParsedTransaction, TransactionType, MandateInfo } from '../core/types';
import { CompiledPatterns } from '../core/CompiledPatterns';

const BLOCK_CC_INSTRUCTION = /\bblock\s?p?cc\b/i;
const PIXEL_PLAY_UPI_PATTERN = /\bwas made using your\b.*\bcredit card\b.*\bvia upi\b/is;

/**
 * HDFC Bank specific parser.
 * Handles HDFC's unique message formats including:
 * - Standard debit/credit messages
 * - UPI transactions with VPA details
 * - Salary credits with company names
 * - E-Mandate notifications
 * - Card transactions
 */
export class HDFCBankParser extends BaseIndianBankParser {

  getBankName(): string {
    return 'HDFC Bank';
  }

  canHandle(sender: string): boolean {
    const upperSender = sender.toUpperCase();

    const hdfcSenders = new Set([
      'HDFCBK',
      'HDFCBANK',
      'HDFC',
      'HDFCB',
    ]);

    if (hdfcSenders.has(upperSender)) return true;

    return CompiledPatterns.HDFC.DLT_PATTERNS.some((p: RegExp) => p.test(upperSender));
  }

  extractMerchant(message: string, sender: string): string | null {
    // Reversals right-pad the merchant with spaces before a trailing code
    if (/reversed/i.test(message) || /reversal/i.test(message)) {
      const reversalMatch = message.match(/\bBy\s+(.+?)(?:\s{2,}|\s+On\s)/i);
      if (reversalMatch) {
        const merchant = this.cleanMerchantName(reversalMatch[1].trim());
        if (merchant.length > 0) return merchant;
      }
    }

    // Card spends; the credit-card form pads the name with dots and marks truncation with "_"
    if (
      (/From HDFC Bank Card/i.test(message) ||
        (/^Spent/i.test(message) && /On HDFC Bank Card/i.test(message))) &&
      / At /i.test(message) &&
      / On /i.test(message)
    ) {
      const atIndex = message.search(/ At /i);
      if (atIndex !== -1) {
        const rest = message.slice(atIndex + 4);
        const beforeDate = rest.search(/\s+On\s+\d/i);
        const onIndex = beforeDate !== -1 ? beforeDate : rest.search(/ On /i);
        if (onIndex !== -1) {
          const merchant = rest
            .slice(0, onIndex)
            .trim()
            .replace(/^[._]+|[._]+$/g, '')
            .trim();
          if (merchant.length > 0) {
            return this.cleanMerchantName(merchant);
          }
        }
      }
    }

    // Check for "Txn Rs.X On HDFC Bank Card At [MERCHANT] by UPI" format
    if (
      /Txn/i.test(message) &&
      /At /i.test(message) &&
      /Card/i.test(message)
    ) {
      const txnAtPattern = /At\s+(.+?)\s*(?:by\s+UPI|on\s+\d|$)/is;
      const txnAtMatch = message.match(txnAtPattern);
      if (txnAtMatch) {
        const merchant = txnAtMatch[1].trim();
        if (merchant.length > 0) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Check for ATM withdrawals - extract location
    if (/withdrawn/i.test(message)) {
      const atLocationPattern = /At\s+\+?([^O]+?)\s+On/i;
      const atLocationMatch = message.match(atLocationPattern);
      if (atLocationMatch) {
        const location = atLocationMatch[1].trim();
        return location.length > 0
          ? `ATM at ${this.cleanMerchantName(location)}`
          : 'ATM';
      }
      return 'ATM';
    }

    // Check for generic ATM mentions (without "withdrawn")
    if (/ATM/i.test(message)) {
      return 'ATM';
    }

    // For credit card transactions (with BLOCK CC/PCC instruction), extract merchant after "At"
    if (
      /card/i.test(message) &&
      / at /i.test(message) &&
      BLOCK_CC_INSTRUCTION.test(message)
    ) {
      const atPattern = /at\s+([^@\s]+(?:@[^\s]+)?(?:\s+[^\s]+)?)(?:\s+by\s+|\s+via\s+UPI\b|\s+on\s+|$)/i;
      const atMatch = message.match(atPattern);
      if (atMatch) {
        const merchant = atMatch[1].trim();
        const cleanedMerchant = merchant.includes('@')
          ? (() => {
              const vpaName = merchant.substring(0, merchant.indexOf('@')).trim();
              return /qr$/i.test(vpaName) ? vpaName.slice(0, -2) : vpaName;
            })()
          : merchant;
        const finalMerchant = this.cleanMerchantName(cleanedMerchant);
        // An all-digit VPA prefix is kept even though it isn't a "valid" name
        if (finalMerchant.length > 0 && (merchant.includes('@') || this.isValidMerchantName(finalMerchant))) {
          return finalMerchant;
        }
      }
    }

    if (/NetBanking/i.test(message)) {
      const netBankingMatch = message.match(/to\s+(.+?)\s+via\s+HDFC\s+Bank\s+NetBanking/i);
      if (netBankingMatch) {
        const merchant = this.cleanMerchantName(netBankingMatch[1].trim());
        if (merchant.length > 0) return merchant;
      }
    }

    // Pattern 0: NEFT/RTGS credit - "for NEFT Cr-IFSCCODE-COMPANY NAME-BENEFICIARY-REF"
    if (/NEFT/i.test(message) || /RTGS/i.test(message)) {
      const neftPattern = /(?:NEFT|RTGS)\s+Cr-[A-Z]{4}0[A-Z0-9]{6}-([^-]+)/i;
      const neftMatch = message.match(neftPattern);
      if (neftMatch) {
        const merchant = neftMatch[1].trim();
        if (merchant.length > 0 && !/^\d+$/.test(merchant)) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Pattern 1: Salary credit - "for XXXXX-ABC-XYZ MONTH SALARY-COMPANY NAME"
    if (/SALARY/i.test(message) && /deposited/i.test(message)) {
      const salaryMatch = CompiledPatterns.HDFC.SALARY_PATTERN.exec(message);
      if (salaryMatch) {
        return this.cleanMerchantName(salaryMatch[1].trim());
      }

      const simpleSalaryMatch = CompiledPatterns.HDFC.SIMPLE_SALARY_PATTERN.exec(message);
      if (simpleSalaryMatch) {
        const merchant = simpleSalaryMatch[1].trim();
        if (merchant.length > 0 && !/^\d+$/.test(merchant)) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Pattern 2: "Info: UPI/merchant/category" format
    if (/Info:/i.test(message)) {
      const infoMatch = CompiledPatterns.HDFC.INFO_PATTERN.exec(message);
      if (infoMatch) {
        const merchant = infoMatch[1].trim();
        if (merchant.length > 0 && !/^UPI$/i.test(merchant)) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Pattern 3: "VPA merchant@bank (Merchant Name)" format
    if (/VPA/i.test(message)) {
      // Special case for UPI credit: "from VPA username@provider (UPI reference)"
      if (/from VPA/i.test(message) && /credited/i.test(message)) {
        const fromVpaPattern = /from\s+VPA\s*([^@\s]+)@[^\s]+\s*\(UPI\s+\d+\)/i;
        const fromVpaMatch = message.match(fromVpaPattern);
        if (fromVpaMatch) {
          const vpaUsername = fromVpaMatch[1].trim();
          if (vpaUsername.length > 0) {
            return this.cleanMerchantName(vpaUsername);
          }
        }
      }

      // First try to get name in parentheses
      const vpaWithNameMatch = CompiledPatterns.HDFC.VPA_WITH_NAME.exec(message);
      if (vpaWithNameMatch) {
        return this.cleanMerchantName(vpaWithNameMatch[1].trim());
      }

      // Then try just the VPA username part
      const vpaMatch = CompiledPatterns.HDFC.VPA_PATTERN.exec(message);
      if (vpaMatch) {
        const vpaName = vpaMatch[1].trim();
        if (vpaName.length > 3 && !/^\d+$/.test(vpaName)) {
          return this.cleanMerchantName(vpaName);
        }
      }
    }

    // Pattern 4: "spent on Card XX1234 at merchant on date"
    if (/spent on Card/i.test(message)) {
      const spentMatch = CompiledPatterns.HDFC.SPENT_PATTERN.exec(message);
      if (spentMatch) {
        return this.cleanMerchantName(spentMatch[1].trim());
      }
    }

    // Pattern 5: "debited for merchant on date"
    if (/debited for/i.test(message)) {
      const debitForMatch = CompiledPatterns.HDFC.DEBIT_FOR_PATTERN.exec(message);
      if (debitForMatch) {
        return this.cleanMerchantName(debitForMatch[1].trim());
      }
    }

    // Pattern 6: "To merchant name" (for UPI mandate)
    if (/UPI Mandate/i.test(message)) {
      const mandateMatch = CompiledPatterns.HDFC.MANDATE_PATTERN.exec(message);
      if (mandateMatch) {
        return this.cleanMerchantName(mandateMatch[1].trim());
      }
    }

    // Pattern 7: "towards [Merchant Name]" (for payment alerts)
    if (/towards/i.test(message)) {
      const towardsPattern = /towards\s+([^\n]+?)(?:\s+UMRN|\s+ID:|\s+Alert:|$)/i;
      const towardsMatch = message.match(towardsPattern);
      if (towardsMatch) {
        const merchant = towardsMatch[1].trim();
        if (merchant.length > 0) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Pattern 8: "For: [Description]" (for payment alerts)
    if (/For:/i.test(message)) {
      const forColonPattern = /For:\s+([^\n]+?)(?:\s+From|\s+Via|$)/i;
      const forColonMatch = message.match(forColonPattern);
      if (forColonMatch) {
        const merchant = forColonMatch[1].trim();
        if (merchant.length > 0) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Pattern 9: "for [Merchant Name]" (for future debit notifications)
    if (/for /i.test(message) && /will be debited/i.test(message)) {
      const forPattern = /for\s+([^\n]+?)(?:\s+mandate|\s+will\s+be|\s+ID:|\s+Act:|$)/i;
      const forMatch = message.match(forPattern);
      if (forMatch) {
        const merchant = forMatch[1].trim();
        if (merchant.length > 0) {
          return this.cleanMerchantName(merchant);
        }
      }
    }

    // Names no merchant; the generic "To <name>" rule would read "receive your"
    if (/^Refund initiated/i.test(message)) return null;

    // Fall back to generic extraction
    return super.extractMerchant(message, sender);
  }

  extractTransactionType(message: string): TransactionType | null {
    const lowerMessage = message.toLowerCase();

    if (this.isInvestmentTransaction(lowerMessage)) {
      return TransactionType.INVESTMENT;
    }

    // Reversals pay down the card balance, so classify before the debit keywords
    if (lowerMessage.includes('reversed') || lowerMessage.includes('reversal')) {
      return TransactionType.INCOME;
    }

    if (BLOCK_CC_INSTRUCTION.test(lowerMessage)) {
      return TransactionType.CREDIT;
    }

    // Before the expense keywords: an interest narration says "paid"
    if (lowerMessage.includes('deposited in')) {
      return TransactionType.INCOME;
    }

    if (lowerMessage.includes('spent on card') && !lowerMessage.includes('block dc')) {
      return TransactionType.CREDIT;
    }

    if (lowerMessage.includes('payment') && lowerMessage.includes('credit card')) {
      return TransactionType.EXPENSE;
    }

    if (lowerMessage.includes('towards') && lowerMessage.includes('credit card')) {
      return TransactionType.EXPENSE;
    }

    if (lowerMessage.includes('payment successful')) {
      return TransactionType.EXPENSE;
    }

    if (lowerMessage.includes('sent') && lowerMessage.includes('from hdfc')) {
      return TransactionType.EXPENSE;
    }

    if (lowerMessage.includes('spent') && lowerMessage.includes('from hdfc bank card')) {
      return TransactionType.EXPENSE;
    }

    if (lowerMessage.includes('debited')) return TransactionType.EXPENSE;
    if (lowerMessage.includes('deducted')) return TransactionType.EXPENSE;
    if (lowerMessage.includes('withdrawn') && !lowerMessage.includes('block cc')) return TransactionType.EXPENSE;
    if (lowerMessage.includes('spent') && !lowerMessage.includes('card')) return TransactionType.EXPENSE;
    if (lowerMessage.includes('charged')) return TransactionType.EXPENSE;
    if (lowerMessage.includes('paid')) return TransactionType.EXPENSE;
    if (lowerMessage.includes('purchase')) return TransactionType.EXPENSE;

    if (lowerMessage.includes('credited')) return TransactionType.INCOME;
    if (lowerMessage.includes('deposited')) return TransactionType.INCOME;
    if (lowerMessage.includes('received')) return TransactionType.INCOME;
    if (lowerMessage.includes('refund')) return TransactionType.INCOME;
    if (lowerMessage.includes('cashback') && !lowerMessage.includes('earn cashback')) return TransactionType.INCOME;

    return null;
  }

  extractReference(message: string): string | null {
    const hdfcPatterns = [
      CompiledPatterns.HDFC.REF_SIMPLE,
      CompiledPatterns.HDFC.UPI_REF_NO,
      CompiledPatterns.HDFC.REF_NO,
      CompiledPatterns.HDFC.REF_END,
    ];

    for (const pattern of hdfcPatterns) {
      const match = pattern.exec(message);
      if (match) {
        return match[1].trim();
      }
    }

    return super.extractReference(message);
  }

  extractAccountLast4(message: string): string | null {
    const base = super.extractAccountLast4(message);
    if (base !== null && base !== undefined) return base;

    // Pattern for "Card x####" format in withdrawals
    const cardPattern = /Card\s+x(\d{4})/i;
    const cardMatch = message.match(cardPattern);
    if (cardMatch) {
      return cardMatch[1];
    }

    // Pattern for "HDFC Bank Credit Card ####" / "HDFC Bank Debit Card ####"
    const plainCardPattern = /HDFC\s+Bank\s+(?:Credit|Debit)\s+Card\s+(\d{4})\b/i;
    const plainCardMatch = message.match(plainCardPattern);
    if (plainCardMatch) {
      return plainCardMatch[1];
    }

    // "BLOCK DC ####" / "BLOCKPCC ####": PIXEL cards name the card only here
    const blockDCPattern = /BLOCK\s*(?:DC|P?CC)\s+(\d{4})\b/i;
    const blockDCMatch = message.match(blockDCPattern);
    if (blockDCMatch) {
      return blockDCMatch[1];
    }

    // Pattern for "HDFC Bank XXNNNN" format
    const hdfcBankPattern = /HDFC\s+Bank\s+([X*]+\d{3,6})/i;
    const hdfcBankMatch = message.match(hdfcBankPattern);
    if (hdfcBankMatch) {
      return this.extractLast4Digits(hdfcBankMatch[1]);
    }

    const hdfcPatterns = [
      CompiledPatterns.HDFC.ACCOUNT_DEPOSITED,
      CompiledPatterns.HDFC.ACCOUNT_FROM,
      CompiledPatterns.HDFC.ACCOUNT_SIMPLE,
      CompiledPatterns.HDFC.ACCOUNT_GENERIC,
    ];

    for (const pattern of hdfcPatterns) {
      const match = pattern.exec(message);
      if (match) {
        return this.extractLast4Digits(match[1]);
      }
    }

    return null;
  }

  extractBalance(message: string): number | null {
    // HDFC specific pattern for "Avl bal:INR NNNN.NN"
    const avlBalINRPattern = /Avl\s+bal:?\s*INR\s*([0-9,]+(?:\.\d{2})?)/i;
    const avlBalINRMatch = message.match(avlBalINRPattern);
    if (avlBalINRMatch) {
      const balanceStr = avlBalINRMatch[1].replace(/,/g, '');
      const value = parseFloat(balanceStr);
      return isNaN(value) ? null : value;
    }

    // Pattern for "Available Balance: INR NNNN.NN"
    const availableBalINRPattern = /Available\s+Balance:?\s*INR\s*([0-9,]+(?:\.\d{2})?)/i;
    const availableBalINRMatch = message.match(availableBalINRPattern);
    if (availableBalINRMatch) {
      const balanceStr = availableBalINRMatch[1].replace(/,/g, '');
      const value = parseFloat(balanceStr);
      return isNaN(value) ? null : value;
    }

    // Pattern for "Bal Rs.NNNN.NN" or "Bal Rs NNNN.NN"
    const balRsPattern = /Bal\s+Rs\.?\s*([0-9,]+(?:\.\d{2})?)/i;
    const balRsMatch = message.match(balRsPattern);
    if (balRsMatch) {
      const balanceStr = balRsMatch[1].replace(/,/g, '');
      const value = parseFloat(balanceStr);
      return isNaN(value) ? null : value;
    }

    return super.extractBalance(message);
  }

  cleanMerchantName(merchant: string): string {
    return super.cleanMerchantName(merchant);
  }

  // PIXEL cards can say only "used on … PIXEL Card"; the BLOCK instruction marks a card
  detectIsCard(message: string): boolean {
    return /\bblock\s?(?:p?cc|dc)\b/i.test(message) || super.detectIsCard(message);
  }

  isTransactionMessage(message: string): boolean {
    // Wallet movements belong to PayZappWalletParser
    if (CompiledPatterns.HDFC.PAYZAPP_WALLET_BODY.test(message)) return false;

    if (this.isEMandateNotification(message)) {
      return false;
    }

    if (this.isFutureDebitNotification(message)) {
      return false;
    }

    const lowerMessage = message.toLowerCase();

    if (
      lowerMessage.includes('nach mandate') &&
      lowerMessage.includes('received') &&
      lowerMessage.includes('for processing')
    ) {
      return false;
    }

    if (
      lowerMessage.includes('bill alert') ||
      (lowerMessage.includes('bill') && lowerMessage.includes('is due on'))
    ) {
      return false;
    }

    if (lowerMessage.includes('payment alert')) {
      if (!lowerMessage.includes('will be')) {
        return true;
      }
    }

    if (
      lowerMessage.includes('has requested') ||
      lowerMessage.includes('payment request') ||
      lowerMessage.includes('to pay, download') ||
      lowerMessage.includes('collect request') ||
      lowerMessage.includes('ignore if already paid')
    ) {
      return false;
    }

    if (lowerMessage.includes('received towards your credit card')) {
      return false;
    }

    if (
      lowerMessage.includes('payment') &&
      lowerMessage.includes('credited to your card')
    ) {
      return false;
    }

    if (this.isNonTransactionMessage(message)) {
      return false;
    }

    const hdfcTransactionKeywords = [
      'debited', 'credited', 'withdrawn', 'deposited',
      'spent', 'received', 'transferred', 'paid',
      'sent',
      'deducted',
      'txn',
      'used on',
      'refund',
      'reversed',
      'reversal',
      'payment successful',
    ];

    return hdfcTransactionKeywords.some(kw => lowerMessage.includes(kw)) ||
      PIXEL_PLAY_UPI_PATTERN.test(lowerMessage);
  }

  // ==========================================
  // E-Mandate / Subscription Logic
  // ==========================================

  /**
   * Parses E-Mandate subscription information from HDFC messages.
   */
  parseEMandateSubscription(message: string): EMandateInfo | null {
    if (!this.isEMandateNotification(message)) {
      return null;
    }

    const amountPatterns = [
      /Rs\.?\s*([0-9,]+(?:\.\d{2})?)/i,
      /INR\s*([0-9,]+(?:\.\d{2})?)/i,
    ];

    let amount: number | null = null;
    for (const pattern of amountPatterns) {
      const match = message.match(pattern);
      if (match) {
        const amountStr = match[1].replace(/,/g, '');
        const value = parseFloat(amountStr);
        if (!isNaN(value)) {
          amount = value;
          break;
        }
      }
    }

    if (amount === null) return null;

    let merchant = 'Unknown Subscription';
    const merchantPatterns = [
      /towards\s+([^.\n]+?)(?:\s+from|\s+A\/c|\s+UMRN|\s+ID:|\s+Alert:|\s*\.|$)/i,
      /for\s+([^.\n]+?)(?:\s+mandate|\s+will\s+be|\s+ID:|\s+Act:|\s*\.|$)/i,
      /Info:\s*([^.\n]+?)(?:\s*$)/i,
      /To\s+([^.\n]+?)(?:\s+UPI|,|$)/i,
    ];

    for (const pattern of merchantPatterns) {
      const match = message.match(pattern);
      if (match) {
        const m = this.cleanMerchantName(match[1].trim());
        if (this.isValidMerchantName(m) && m.length > 2) {
          merchant = m;
          break;
        }
      }
    }

    const datePatterns = [
      /on\s+(\d{2}-\w{3}-\d{2,4})/i,
      /date[:\s]+(\d{2}\/\d{2}\/\d{2,4})/i,
      /(\d{2}-\d{2}-\d{4})/i,
      /(\d{2}\/\d{2}\/\d{2,4})/i,
    ];

    let nextDeductionDate: string | null = null;
    for (const pattern of datePatterns) {
      const match = message.match(pattern);
      if (match) {
        nextDeductionDate = match[1];
        break;
      }
    }

    const umnPatterns = [
      /UMN[:\s]+([^.\s]+)/i,
      /UMRN[:\s]+([^.\s]+)/i,
    ];

    let umn: string | null = null;
    for (const pattern of umnPatterns) {
      const match = message.match(pattern);
      if (match) {
        umn = match[1];
        break;
      }
    }

    return {
      amount,
      nextDeductionDate,
      merchant,
      umn,
      dateFormat: 'dd/MM/yy',
    };
  }

  /**
   * Parses future debit notification from HDFC messages.
   * These are alerts for upcoming subscription charges.
   */
  parseFutureDebit(message: string): EMandateInfo | null {
    if (!this.isFutureDebitNotification(message)) {
      return null;
    }

    const amountPatterns = [
      /Rs\.?\s*([0-9,]+(?:\.\d{2})?)/i,
      /INR\s*([0-9,]+(?:\.\d{2})?)/i,
    ];

    let amount: number | null = null;
    for (const pattern of amountPatterns) {
      const match = message.match(pattern);
      if (match) {
        const amountStr = match[1].replace(/,/g, '');
        const value = parseFloat(amountStr);
        if (!isNaN(value)) {
          amount = value;
          break;
        }
      }
    }

    if (amount === null) return null;

    let merchant = 'Unknown Subscription';
    const merchantPatterns = [
      /for\s+([^.\n]+?)(?:\s+mandate|\s+will\s+be|\s+ID:|\s+Act:|\s*\.|$)/i,
      /towards\s+([^.\n]+?)(?:\s+from|\s+A\/c|\s+UMRN|\s+ID:|\s*\.|$)/i,
    ];

    for (const pattern of merchantPatterns) {
      const match = message.match(pattern);
      if (match) {
        const m = this.cleanMerchantName(match[1].trim());
        if (this.isValidMerchantName(m) && m.length > 2) {
          merchant = m;
          break;
        }
      }
    }

    const datePatterns = [
      /on\s+(\d{2}-\w{3}-\d{2,4})/i,
      /on\s+(\d{2}\/\d{2}\/\d{2,4})/i,
      /(\d{2}-\d{2}-\d{4})/i,
    ];

    let nextDeductionDate: string | null = null;
    for (const pattern of datePatterns) {
      const match = message.match(pattern);
      if (match) {
        nextDeductionDate = match[1];
        break;
      }
    }

    return {
      amount,
      nextDeductionDate,
      merchant,
      umn: null,
      dateFormat: 'dd/MM/yy',
    };
  }
}

/**
 * E-Mandate information for HDFC Bank
 */
export interface EMandateInfo extends MandateInfo {
  amount: number;
  nextDeductionDate: string | null;
  merchant: string;
  umn: string | null;
  dateFormat: string;
}

export default new HDFCBankParser();

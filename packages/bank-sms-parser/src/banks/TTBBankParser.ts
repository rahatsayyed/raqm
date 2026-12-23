import { BaseThailandBankParser } from '../core/BaseThailandBankParser';
import { ParsedTransaction } from '../core/types';

/**
 * TTB (TMBThanachart Bank) parser for Thai banking SMS messages.
 */
export class TTBBankParser extends BaseThailandBankParser {
  getBankName(): string {
    return 'TTB';
  }

  canHandle(sender: string): boolean {
    const upperSender = sender.toUpperCase();
    return (
      upperSender === 'TTB' ||
      upperSender.includes('TMBTHANACHART') ||
      // Exact: "TMBANK" is India's Tamilnad Mercantile Bank
      upperSender === 'TMB'
    );
  }
}

export default new TTBBankParser();

import { BankParserFactory, createParsedTransaction, TransactionType, type ParsedTransaction } from '@rahatsayyed/bank-sms-parser';
import {
  addNotificationRule, dismissFailedSms, getNotificationRules, insertParsedTx, reopenFailedSms,
  type FailedSms, type NotificationRule,
} from '../db/database';
import { useTxStore } from '../store/txStore';
import { accountLast4In, findAmount, learnPattern, matchPattern, smsRuleKey, type Direction } from './notificationText';
import { runAlertChecks } from './alerts';
import type { ConfirmResult, SuggestionChoice } from './notificationProcessing';

export function smsBankName(sender: string): string {
  return BankParserFactory.getParser(sender)?.getBankName() ?? sender;
}

function smsTransaction(
  sms: { sender: string; body: string; timestamp: number },
  fields: { amount: number; currency: string; merchant: string | null },
  direction: Direction,
): ParsedTransaction {
  return createParsedTransaction({
    ...fields,
    type: direction === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
    bankName: smsBankName(sms.sender),
    accountLast4: accountLast4In(sms.body),
    reference: null,
    balance: null,
    smsBody: sms.body,
    sender: sms.sender,
    timestamp: sms.timestamp,
  });
}

/** A format the user taught from Needs attention; pass a cache when matching many messages. */
export async function matchTaughtSms(
  body: string,
  sender: string,
  timestamp: number,
  cache: Map<string, NotificationRule[]> = new Map(),
): Promise<ParsedTransaction | null> {
  const key = smsRuleKey(sender);
  let rules = cache.get(key);
  if (!rules) {
    rules = await getNotificationRules(key);
    cache.set(key, rules);
  }
  for (const rule of rules) {
    const match = matchPattern(rule.pattern, body);
    if (!match) continue;
    return smsTransaction(
      { sender, body, timestamp },
      { amount: match.amount, currency: match.currency, merchant: match.merchant ?? rule.merchant },
      rule.direction,
    );
  }
  return null;
}

export async function confirmFailedSms(sms: FailedSms, choice: SuggestionChoice): Promise<ConfirmResult> {
  if (!(await dismissFailedSms(sms.id))) return 'gone';
  const merchant = choice.merchant.trim() || null;
  const found = findAmount(sms.body);
  try {
    const result = await insertParsedTx(
      smsTransaction(sms, { amount: choice.amount, currency: found?.currency ?? 'INR', merchant }, choice.direction),
      'sms',
    );
    await useTxStore.getState().refresh();
    if (result === null) return 'duplicate';
    runAlertChecks(useTxStore.getState().txs);
  } catch (e) {
    await reopenFailedSms(sms.id);
    throw e;
  }

  if (!choice.remember) return 'booked';
  // The pattern reads the first amount, so a corrected one would be learned wrong
  const pattern = found?.amount === choice.amount ? learnPattern(sms.body, merchant) : null;
  if (!pattern) return 'booked-not-learned';
  await addNotificationRule(smsRuleKey(sms.sender), { pattern, direction: choice.direction, merchant });
  return 'booked';
}

import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import {
  getMaskRuleForAmount,
  getTransferRuleMatch,
  matchesPattern,
  type AmountRule,
  type CategoryRule,
  type MerchantPrivacyRule,
  type TxRecord,
  type WordMatchRule,
} from '../db/database';
import { formatAmount } from '../utils/format';

export interface RuleSet {
  category: CategoryRule[];
  wordMatch: WordMatchRule[];
  amount: AmountRule[];
  privacy: MerchantPrivacyRule[];
}

export interface AppliedRule {
  section: 'category' | 'word_match' | 'amount' | 'privacy';
  title: string;
  detail: string;
}

type RuleTarget = Pick<TxRecord, 'merchant' | 'categoryId' | 'subcategoryId' | 'type' | 'amount' | 'currency' | 'linkSettled'>;

/** Rules aren't recorded on rows, so this reports current rules whose outcome the row still shows. */
export function findAppliedRules(tx: RuleTarget, rules: RuleSet): AppliedRule[] {
  const applied: AppliedRule[] = [];
  const merchant = tx.merchant?.toLowerCase();
  const exact = merchant ? rules.category.find((r) => r.merchantPattern.toLowerCase() === merchant) : undefined;
  // An exact merchant rule always shadows Word Match, even when the user later overrode it.
  const word = exact ? undefined : rules.wordMatch.find((r) => matchesPattern(r.pattern, tx.merchant));
  const rule = exact ?? word;
  if (rule && rule.categoryId === tx.categoryId && (rule.subcategoryId == null || rule.subcategoryId === tx.subcategoryId)) {
    const category = rule.subcategoryName ? `${rule.categoryName} › ${rule.subcategoryName}` : rule.categoryName;
    applied.push(
      exact
        ? { section: 'category', title: 'Merchant rule', detail: `“${exact.merchantPattern}” → ${category}` }
        : { section: 'word_match', title: 'Word match rule', detail: `Contains “${word!.pattern}” → ${category}` },
    );
  }

  const asTransfer = tx.type === TransactionType.TRANSFER || (tx.linkSettled && (tx.type === TransactionType.INCOME || tx.type === TransactionType.CREDIT));
  if (asTransfer && getTransferRuleMatch(tx.amount, rules.amount)) {
    const hit = rules.amount.find((r) => r.kind === 'transfer' && getTransferRuleMatch(tx.amount, [r]))!;
    applied.push({
      section: 'amount',
      title: 'Amount rule',
      detail: `${hit.direction === 'below' ? 'Below' : 'Above'} ${formatAmount(hit.threshold, tx.currency)} counts as a transfer`,
    });
  }

  const mask = getMaskRuleForAmount(tx.amount, rules.amount);
  if (mask) {
    applied.push({
      section: 'amount',
      title: 'Mask rule',
      detail: `Amounts ${mask.direction} ${formatAmount(mask.threshold, tx.currency)} are hidden`,
    });
  }

  const excluded = rules.privacy.find((r) => r.excludeFromBudget && matchesPattern(r.merchantPattern, tx.merchant));
  if (excluded) {
    applied.push({ section: 'privacy', title: 'Privacy rule', detail: `“${excluded.merchantPattern}” is excluded from budgets` });
  }

  return applied;
}

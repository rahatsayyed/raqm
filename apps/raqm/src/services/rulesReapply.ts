import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import {
  loadTxRecords,
  updateTx,
  softDeleteTx,
  getCategoryRuleForMerchant,
  matchesPattern,
  amountMatchesThreshold,
  getCategoryIdByName,
  ruleTargetFor,
  transferOutcome,
  type TxRecord,
} from '../db/database';
import { evaluateRules, matchesRule, type SmartRule } from './smartRules';
import { runExclusive } from './rescan';
import { useTxStore } from '../store/txStore';

// Serialized the same way rescan.ts serializes scans, so a rule reapply can't race a
// scan or another reapply and interleave writes.
let reapplyInFlight: Promise<unknown> | null = null;

function serialize<T>(op: () => Promise<T>): Promise<T> {
  const run = (reapplyInFlight ?? Promise.resolve(null)).catch(() => null).then(op);
  reapplyInFlight = run;
  run.finally(() => {
    if (reapplyInFlight === run) reapplyInFlight = null;
  }).catch(() => {});
  return run;
}

/**
 * Re-categorizes existing transactions whose merchant matches a Word Match pattern and
 * currently has no exact `category_rules` override (that always wins — see spec).
 */
export function reapplyWordMatchRule(
  pattern: string,
  categoryId: number,
  subcategoryId: number | null,
): Promise<number> {
  return serialize(async () => {
    const txs = await loadTxRecords();
    let count = 0;
    for (const tx of txs) {
      if (tx.deletedAt || !tx.merchant || !matchesPattern(pattern, tx.merchant)) continue;
      const exactRule = await getCategoryRuleForMerchant(tx.merchant);
      if (exactRule) continue; // exact rule always wins, never overwritten by Word Match
      await updateTx(tx.id, { categoryId, subcategoryId });
      count++;
    }
    await useTxStore.getState().refresh();
    return count;
  });
}

export function reapplyAmountMaskRule(): Promise<void> {
  return serialize(async () => {
    await useTxStore.getState().refresh();
  });
}

const alreadyTransfer = (tx: TxRecord) =>
  tx.type === TransactionType.TRANSFER || (tx.linkSettled && transferOutcome(tx.type, true).exclude);

const transferPatch = (tx: TxRecord) => {
  const out = transferOutcome(tx.type, true);
  return out.exclude ? { linkSettled: true } : { type: out.type };
};

/**
 * Read-only count of how many non-deleted, non-already-TRANSFER transactions currently
 * match the Amount → Transfer rule's filter — used to show the user how many rows will
 * be permanently rewritten before they confirm the (irreversible) past-transactions
 * reapply. Must stay in lockstep with reapplyAmountTransferRule's filter.
 */
export async function countAmountTransferMatches(threshold: number): Promise<number> {
  const txs = await loadTxRecords();
  let count = 0;
  for (const tx of txs) {
    if (tx.deletedAt || alreadyTransfer(tx)) continue;
    if (!amountMatchesThreshold(tx.amount, threshold, 'above')) continue;
    count++;
  }
  return count;
}

export function reapplyAmountTransferRule(threshold: number): Promise<number> {
  return serialize(async () => {
    const txs = await loadTxRecords();
    let count = 0;
    for (const tx of txs) {
      if (tx.deletedAt || alreadyTransfer(tx)) continue;
      if (!amountMatchesThreshold(tx.amount, threshold, 'above')) continue;
      const categoryId = tx.categoryId ?? (await getCategoryIdByName('Transfer'));
      await updateTx(tx.id, { ...transferPatch(tx), categoryId });
      count++;
    }
    await useTxStore.getState().refresh();
    return count;
  });
}

export function reapplyHideMerchantRule(pattern: string): Promise<number> {
  return serialize(async () => {
    const txs = await loadTxRecords();
    let count = 0;
    for (const tx of txs) {
      if (tx.deletedAt || !matchesPattern(pattern, tx.merchant)) continue;
      await softDeleteTx(tx.id);
      count++;
    }
    await useTxStore.getState().refresh();
    return count;
  });
}

export function reapplyExcludeFromBudgetRule(): Promise<void> {
  return serialize(async () => {
    await useTxStore.getState().refresh();
  });
}

export async function countSmartRuleMatches(rule: SmartRule): Promise<number> {
  return (await loadTxRecords()).filter((tx) => !tx.deletedAt && matchesRule(rule, ruleTargetFor(tx))).length;
}

/** Applies one rule to the ledger; linked transactions keep their type and totals state. */
export function reapplySmartRule(rule: SmartRule): Promise<number> {
  return serialize(() => runExclusive(async () => {
    let count = 0;
    for (const tx of await loadTxRecords()) {
      if (tx.deletedAt || !matchesRule(rule, ruleTargetFor(tx))) continue;
      const out = evaluateRules([rule], ruleTargetFor(tx));
      const free = tx.linkType == null;
      await updateTx(tx.id, {
        ...(out.categoryId != null ? { categoryId: out.categoryId, subcategoryId: null } : {}),
        ...(out.tags.length > 0 ? { tags: [...new Set([...tx.tags, ...out.tags])] } : {}),
        ...(out.note != null && !tx.notes ? { notes: out.note } : {}),
        ...(out.transfer && free ? transferPatch(tx) : {}),
        ...(out.exclude && free ? { linkSettled: true } : {}),
      });
      count++;
    }
    await useTxStore.getState().refresh();
    return count;
  }));
}

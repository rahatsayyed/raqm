import {
  getMerchantPrivacyRules,
  getReminders,
  getSetting,
  isMerchantExcludedFromBudget,
  loadTxRecords,
  setSetting,
  type TxRecord,
} from '../db/database';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { postBudgetAlert } from '../notifications/notifications';
import { formatAmount } from '../utils/format';
import { detectRecurringDues } from './dues';
import { isPriceChange } from './billMath';
import { logEvent } from './logger';

const DAY_MS = 24 * 60 * 60 * 1000;
const NUDGE_WINDOW_MS = 3 * DAY_MS;
const NUDGED_KEY = 'sub_nudged';
const MAX_NUDGED = 200;
const PRICE_SEEN_KEY = 'price_change_seen';
const RECENT_CHARGE_MS = 7 * DAY_MS;

export const SUB_NUDGES_SETTING = 'notif_sub_nudges';

export async function areSubscriptionNudgesEnabled(): Promise<boolean> {
  return (await getSetting(SUB_NUDGES_SETTING)) !== '0';
}

async function readNudged(): Promise<Record<string, number>> {
  try {
    const raw = await getSetting(NUDGED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Once per app open: nudges about subscriptions renewing within 3 days, once per renewal cycle. */
export async function checkSubscriptionNudges(): Promise<void> {
  try {
    if (!(await areSubscriptionNudgesEnabled())) return;

    const [txs, rules, nudged] = await Promise.all([loadTxRecords(), getMerchantPrivacyRules(), readNudged()]);
    const now = Date.now();
    const dues = detectRecurringDues(txs, NUDGE_WINDOW_MS).filter((d) => d.dueTs >= now - DAY_MS);
    let changed = false;

    for (const due of dues) {
      const rawKey = due.rawMerchant ?? due.name;
      if (isMerchantExcludedFromBudget(rawKey, rules)) continue;
      const dueDay = Math.floor(due.dueTs / DAY_MS);
      if (nudged[rawKey] === dueDay) continue;

      const when = new Date(due.dueTs).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      await postBudgetAlert(
        `${due.name} renews around ${when}`,
        `${formatAmount(due.amount, due.currency ?? undefined)} subscription. Still using it? Cancel from More → Bills & Reminders.`,
      );
      nudged[rawKey] = dueDay;
      changed = true;
      logEvent('subscriptionNudges.sent', rawKey);
    }

    if (changed) {
      const entries = Object.entries(nudged).slice(-MAX_NUDGED);
      await setSetting(NUDGED_KEY, JSON.stringify(Object.fromEntries(entries)));
    }
  } catch (e) {
    logEvent('subscriptionNudges.failed', e instanceof Error ? e.message : String(e));
  }
}

async function readSeen(): Promise<number[]> {
  try {
    const parsed: unknown = JSON.parse((await getSetting(PRICE_SEEN_KEY)) ?? '[]');
    return Array.isArray(parsed) ? (parsed as number[]) : [];
  } catch {
    return [];
  }
}

/** Once per charge: a recurring payee or saved bill whose latest debit differs from the one before. */
export async function checkPriceChanges(): Promise<void> {
  try {
    if (!(await areSubscriptionNudgesEnabled())) return;
    const [txs, reminders, seen] = await Promise.all([loadTxRecords(), getReminders(), readSeen()]);
    const billPayees = new Set(
      reminders.filter((r) => r.endedAt == null && r.merchant).map((r) => r.merchant!.trim().toLowerCase()),
    );
    const latestTwo = new Map<string, TxRecord[]>();
    // txs arrive newest first
    for (const tx of txs) {
      if (tx.type !== TransactionType.EXPENSE || !tx.merchant) continue;
      const key = tx.merchant.trim().toLowerCase();
      if (!tx.recurring && !billPayees.has(key)) continue;
      const pair = latestTwo.get(key) ?? [];
      if (pair.length < 2) latestTwo.set(key, [...pair, tx]);
    }
    const added: number[] = [];
    for (const [latest, previous] of latestTwo.values()) {
      if (!previous || Date.now() - latest.timestamp > RECENT_CHARGE_MS || seen.includes(latest.id)) continue;
      if (latest.currency !== previous.currency || !isPriceChange(previous.amount, latest.amount)) continue;
      await postBudgetAlert(
        `${latest.merchantDisplay ?? latest.merchant} price changed`,
        `${formatAmount(previous.amount, previous.currency)} before, ${formatAmount(latest.amount, latest.currency)} now.`,
      );
      added.push(latest.id);
    }
    if (added.length > 0) await setSetting(PRICE_SEEN_KEY, JSON.stringify([...seen, ...added].slice(-MAX_NUDGED)));
  } catch (e) {
    logEvent('priceChange.failed', e instanceof Error ? e.message : String(e));
  }
}

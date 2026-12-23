import {
  getBudgets, getCategories, getNamedBudgets, type NamedBudget, getSetting, setSetting, getMerchantPrivacyRules,
  isMerchantExcludedFromBudget, type Budget, type TxRecord, type MerchantPrivacyRule,
} from '../db/database';
import { sumSpend } from './budgetMath';
import { toMoneyView } from './money';
import { getCycleBounds, type PeriodBounds } from '../utils/period';
import { getCycleConfig, currentCycleBounds } from './cycle';
import { postBudgetAlert } from '../notifications/notifications';
import { formatAmount } from '../utils/format';
import { logEvent } from './logger';
import { parseAlertSteps, stepsToFire } from './alertLogic';

export interface BudgetStatus {
  budget: Budget;
  spent: number;
  limit: number;
  pct: number;
}

// Previous cycle's bounds for rollover — re-derives getCycleBounds one millisecond before
// the current cycle started, so it works the same way for calendar-month and fixed N-day.
function previousCycleBounds(bounds: PeriodBounds, cfg: Awaited<ReturnType<typeof getCycleConfig>>): PeriodBounds {
  return getCycleBounds(new Date(bounds.from - 1), cfg);
}

// `txs`, when passed, is used as-is instead of re-scanning the transactions table — the hot
// insert path (txStore's addParsedWithLocation/add/update) already has a just-refreshed array
// in memory, and re-querying it here was a second full-table scan on every single insert,
// competing with the notification-posting path's own DB read on expo-sqlite's one serialized
// connection and delaying when the notification actually posts (see TxNotifier.kt) by however
// long that scan took. Standalone callers (screens) that
// have no fresh array on hand keep loading it themselves by simply not passing one.
export async function getBudgetStatuses(now: Date = new Date(), txs?: TxRecord[]): Promise<BudgetStatus[]> {
  const [budgets, { rows: resolvedTxs }, privacyRules, cycleConfig] = await Promise.all([
    getBudgets(),
    toMoneyView(txs),
    getMerchantPrivacyRules(),
    getCycleConfig(),
  ]);
  const byId = new Map(resolvedTxs.map((t) => [t.id, t]));
  const bounds = getCycleBounds(now, cycleConfig);
  const statuses: BudgetStatus[] = [];

  for (const budget of budgets) {
    const ids = new Set([budget.categoryId]);
    const spent = sumSpend(resolvedTxs, ids, bounds, byId, excluded(privacyRules));

    let limit = budget.amount;
    if (budget.rollover) {
      const lastBounds = previousCycleBounds(bounds, cycleConfig);
      const lastSpent = sumSpend(resolvedTxs, ids, lastBounds, byId, excluded(privacyRules));
      const carry = Math.max(0, budget.amount - lastSpent);
      limit = budget.amount + carry;
    }

    const pct = limit > 0 ? (spent / limit) * 100 : 0;
    statuses.push({ budget, spent, limit, pct });
  }

  return statuses;
}

const excluded = (rules: MerchantPrivacyRule[]) => (merchant: string | null) =>
  isMerchantExcludedFromBudget(merchant, rules);

export interface NamedBudgetStatus {
  budget: NamedBudget;
  spent: number;
  pct: number;
}

export async function getNamedBudgetStatuses(now: Date = new Date(), txs?: TxRecord[]): Promise<NamedBudgetStatus[]> {
  const [budgets, { rows: resolvedTxs }, privacyRules, cycleConfig] = await Promise.all([
    getNamedBudgets(),
    toMoneyView(txs),
    getMerchantPrivacyRules(),
    getCycleConfig(),
  ]);
  if (budgets.length === 0) return [];
  const byId = new Map(resolvedTxs.map((t) => [t.id, t]));
  const bounds = getCycleBounds(now, cycleConfig);
  return budgets.map((budget) => {
    const spent = sumSpend(resolvedTxs, new Set(budget.categoryIds), bounds, byId, excluded(privacyRules));
    return { budget, spent, pct: budget.amount > 0 ? (spent / budget.amount) * 100 : 0 };
  });
}

export interface BudgetCycle extends PeriodBounds {
  spent: number;
}

/** Spend in earlier cycles that have any transactions, newest first. */
export async function getBudgetHistory(categoryIds: number[], count: number = 6): Promise<BudgetCycle[]> {
  const [{ rows: txs }, privacyRules, cycleConfig] = await Promise.all([toMoneyView(), getMerchantPrivacyRules(), getCycleConfig()]);
  const byId = new Map(txs.map((t) => [t.id, t]));
  const ids = new Set(categoryIds);
  const oldest = txs.reduce((min, t) => Math.min(min, t.timestamp), Infinity);
  const history: BudgetCycle[] = [];
  let bounds = getCycleBounds(new Date(), cycleConfig);
  while (history.length < count) {
    bounds = previousCycleBounds(bounds, cycleConfig);
    if (bounds.to < oldest) break;
    history.push({ ...bounds, spent: sumSpend(txs, ids, bounds, byId, excluded(privacyRules)) });
  }
  return history;
}

async function alreadySent(dedupKey: string): Promise<boolean> {
  return (await getSetting(dedupKey)) === '1';
}

export async function checkBudgetAlerts(txs?: TxRecord[]): Promise<void> {
  logEvent('budget_alert.start');
  try {
    const alertsEnabled = await getSetting('budget_alerts');
    if (alertsEnabled === '0') {
      logEvent('budget_alert.done');
      return;
    }

    const now = new Date();
    const [statuses, bounds, categories] = await Promise.all([
      getBudgetStatuses(now, txs),
      currentCycleBounds(now),
      getCategories(),
    ]);
    const names = new Map(categories.map((c) => [c.id, c.name]));

    for (const status of statuses) {
      const baseKey = `budget_alert_sent_${status.budget.id}_${bounds.from}`;
      const steps = parseAlertSteps(status.budget.alertSteps);
      const sent = new Set<number>();
      for (const step of steps) {
        if (await alreadySent(`${baseKey}_${step}`)) sent.add(step);
      }
      const { fire, markSent } = stepsToFire(status.pct, steps, (s) => sent.has(s));
      if (fire == null) continue;

      const name = names.get(status.budget.categoryId) ?? 'a category';
      const body = `${formatAmount(status.spent)} of ${formatAmount(status.limit)} spent on ${name} this period.`;
      await postBudgetAlert(
        fire >= 100 ? `${name} budget limit reached` : `${name} budget ${fire}% used`,
        body,
      );
      for (const step of markSent) await setSetting(`${baseKey}_${step}`, '1');
    }

    for (const status of await getNamedBudgetStatuses(now, txs)) {
      const baseKey = `named_budget_alert_sent_${status.budget.id}_${bounds.from}`;
      const steps = parseAlertSteps(null);
      const sent = new Set<number>();
      for (const step of steps) {
        if (await alreadySent(`${baseKey}_${step}`)) sent.add(step);
      }
      const { fire, markSent } = stepsToFire(status.pct, steps, (s) => sent.has(s));
      if (fire == null) continue;
      const { name, amount } = status.budget;
      await postBudgetAlert(
        fire >= 100 ? `${name} budget limit reached` : `${name} budget ${fire}% used`,
        `${formatAmount(status.spent)} of ${formatAmount(amount)} spent this period.`,
      );
      for (const step of markSent) await setSetting(`${baseKey}_${step}`, '1');
    }
    logEvent('budget_alert.done');
  } catch (e) {
    logEvent('budget_alert.failed', e instanceof Error ? e.message : String(e));
    throw e;
  }
}

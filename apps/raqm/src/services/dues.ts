import type { TxRecord, Reminder, Split, SplitParticipant, Account } from '../db/database';
import { billOccurrences } from './billMath';

const DAY_MS = 24 * 60 * 60 * 1000;

// A subscription with no charge in ~3 months has most likely been cancelled — no amount of
// "expected due date" math should resurrect it as upcoming. Overdue items are still surfaced,
// but only within a short grace window past their expected date, not indefinitely.
const STALE_SINCE_LAST_CHARGE_MS = 90 * DAY_MS;
const OVERDUE_GRACE_MS = 10 * DAY_MS;

export interface DueItem {
  key: string;
  name: string;
  amount: number;
  dueTs: number;
  currency?: string | null;
  rawMerchant?: string;
  source: 'detected' | 'manual' | 'split' | 'card';
  reminderId?: number;
  splitId?: number;
}

/** Recurring merchants' next expected charge, stale ones excluded, within [now - grace, now + futureWindowMs]. */
export function detectRecurringDues(txs: TxRecord[], futureWindowMs: number): DueItem[] {
  const byMerchant = new Map<string, TxRecord[]>();
  for (const tx of txs) {
    if (!tx.recurring || !tx.merchant || tx.deletedAt || tx.linkType === 'loan' || tx.linkType === 'self_transfer') continue;
    const key = tx.merchant.trim().toLowerCase();
    if (!byMerchant.has(key)) byMerchant.set(key, []);
    byMerchant.get(key)!.push(tx);
  }

  const now = Date.now();
  const items: DueItem[] = [];
  for (const [key, group] of byMerchant) {
    const sorted = [...group].sort((a, b) => a.timestamp - b.timestamp);
    const latest = sorted[sorted.length - 1];
    if (now - latest.timestamp > STALE_SINCE_LAST_CHARGE_MS) continue;

    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i].timestamp - sorted[i - 1].timestamp);
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 30 * DAY_MS;
    const dueTs = latest.timestamp + medianGap;

    if (dueTs > now - OVERDUE_GRACE_MS && dueTs < now + futureWindowMs) {
      items.push({ key: `detected|${key}`, name: latest.merchantDisplay ?? latest.merchant!, amount: latest.amount, dueTs, currency: latest.currency, rawMerchant: latest.merchant!, source: 'detected' });
    }
  }
  return items;
}

/**
 * One DueItem per open split that still has unpaid/attention participants,
 * summing only the outstanding (non-self, non-settled) shares. dueTs uses
 * the split's createdAt — splits have no separate due date concept.
 */
export function splitDues(splits: Split[], participantsBySplit: Map<number, SplitParticipant[]>): DueItem[] {
  const items: DueItem[] = [];
  for (const split of splits) {
    if (split.status !== 'open') continue;
    const participants = participantsBySplit.get(split.id) ?? [];
    const outstanding = participants.filter((p) => !p.isSelf && p.status !== 'settled');
    if (outstanding.length === 0) continue;
    const amount = outstanding.reduce((s, p) => s + (p.shareAmount - p.paidAmount), 0);
    items.push({
      key: `split|${split.id}`,
      name: split.title,
      amount,
      dueTs: split.createdAt,
      source: 'split',
      splitId: split.id,
    });
  }
  return items;
}

/** Day of month from the free-text card due date ("5th of month", "15/01", "2026-01-05"). */
export function parseDueDay(text: string | null): number | null {
  const match = text?.match(/\d{4}-\d{1,2}-(\d{1,2})/) ?? text?.match(/(?<!\d)(\d{1,2})(?!\d)/);
  const day = match ? Number(match[1]) : 0;
  return day >= 1 && day <= 31 ? day : null;
}

/** Next `count` monthly due dates from today on, clamped to short months. */
export function upcomingDueDates(day: number, now: number, count: number): number[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dates: number[] = [];
  for (let i = 0; dates.length < count; i++) {
    const lastDay = new Date(today.getFullYear(), today.getMonth() + i + 1, 0).getDate();
    // Noon keeps day-rounded labels reading "Today" for the whole due date.
    const due = new Date(today.getFullYear(), today.getMonth() + i, Math.min(day, lastDay), 12);
    if (due.getTime() >= today.getTime()) dates.push(due.getTime());
  }
  return dates;
}

/** Visible credit cards with a readable due date; amount is 0 because the bill total isn't known. */
export function cardDues(accounts: Account[], now: number = Date.now(), cycles: number = 1): DueItem[] {
  const items: DueItem[] = [];
  for (const account of accounts) {
    const day = parseDueDay(account.dueDate);
    if (!account.isCard || account.hiddenAt != null || day == null) continue;
    const label = account.nickname || account.bankName;
    const name = `${label}${account.last4 ? ` xx${account.last4}` : ''} card bill`;
    for (const dueTs of upcomingDueDates(day, now, cycles)) {
      const d = new Date(dueTs);
      const key = `raqm-card-due-${account.id}-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      items.push({ key, name, amount: 0, dueTs, source: 'card' });
    }
  }
  return items;
}

/** Active bills' next occurrences with notification keys; auto-added bills need no reminder. */
export function billDues(reminders: Reminder[], cycles: number = 1): DueItem[] {
  const items: DueItem[] = [];
  for (const r of reminders) {
    if (r.paused || r.endedAt != null || r.autoAdd) continue;
    for (const dueTs of billOccurrences(r.dueDate, r.frequency, r.anchorDay, r.remaining, cycles)) {
      const d = new Date(dueTs);
      const key = `raqm-bill-due-${r.id}-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      items.push({ key, name: r.name, amount: r.amount, dueTs, currency: r.currency, source: 'manual', reminderId: r.id });
    }
  }
  return items;
}

/** Merges detected, manual, split and card dues, soonest first; a saved bill replaces its detected twin. */
export function mergeDues(detected: DueItem[], reminders: Reminder[], otherItems: DueItem[] = []): DueItem[] {
  const claimed = new Set(
    reminders.flatMap((r) => [r.name, r.merchant ?? '']).map((s) => s.trim().toLowerCase()).filter(Boolean),
  );
  const manual: DueItem[] = reminders.filter((r) => !r.paused && r.endedAt == null).map((r) => ({
    key: `manual|${r.id}`,
    name: r.name,
    amount: r.amount,
    dueTs: r.dueDate,
    currency: r.currency,
    source: 'manual',
    reminderId: r.id,
  }));
  const unclaimed = detected.filter((d) => !claimed.has((d.rawMerchant ?? d.name).trim().toLowerCase()));
  return [...unclaimed, ...manual, ...otherItems].sort((a, b) => a.dueTs - b.dueTs);
}

import { getAccounts, getReminders, getSetting, setSetting } from '../db/database';
import {
  cancelCardDueNotifications,
  canPostNotifications,
  scheduleCardDueNotification,
} from '../notifications/notifications';
import { billDues, cardDues } from './dues';
import { logEvent } from './logger';
import { refreshWidgets } from '../native/widgets';

export const CARD_DUE_SETTING = 'notif_card_due';
const NOTIFIED_KEY = 'card_due_notified';
const LEAD_DAYS = 3;
const BILL_LEAD_DAYS = 1;
const REMIND_HOUR = 10;
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

async function readNotified(): Promise<Record<string, number>> {
  try {
    return JSON.parse((await getSetting(NOTIFIED_KEY)) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

async function sync(): Promise<void> {
  if (!(await canPostNotifications())) return;
  const enabled = (await getSetting(CARD_DUE_SETTING)) !== '0';
  const now = Date.now();
  // Two cycles ahead so the reminder still fires if the app stays closed for a month.
  const cards = enabled ? cardDues(await getAccounts(), now, 2) : [];
  const dues = [...cards, ...billDues(await getReminders(), 2)];
  await cancelCardDueNotifications(new Set(dues.map((d) => d.key)));

  const notified = await readNotified();
  // Future entries are rebuilt below; past ones have already fired and must not repeat.
  const next = Object.fromEntries(Object.entries(notified).filter(([, at]) => at <= now && at > now - KEEP_MS));

  for (const due of dues) {
    const remindAt = new Date(due.dueTs);
    const isCard = due.source === 'card';
    remindAt.setDate(remindAt.getDate() - (isCard ? LEAD_DAYS : BILL_LEAD_DAYS));
    remindAt.setHours(REMIND_HOUR, 0, 0, 0);
    const future = remindAt.getTime() > now;
    if (!future && next[due.key] != null) continue;
    const when = new Date(due.dueTs).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    await scheduleCardDueNotification(
      due.key,
      `${due.name} due on ${when}`,
      isCard
        ? 'Pay your credit card bill to avoid late fees. Ignore if already paid.'
        : 'Open Bills & Reminders to mark it as paid.',
      future ? remindAt : null,
    );
    next[due.key] = future ? remindAt.getTime() : now;
  }
  await setSetting(NOTIFIED_KEY, JSON.stringify(next));
}

let chain: Promise<void> = Promise.resolve();

/** Syncs card and bill due notifications; safe to repeat, serialized and never throws. */
export function syncCardDueReminders(): Promise<void> {
  // Every bill change passes through here
  refreshWidgets();
  chain = chain.then(sync).catch((e) => {
    logEvent('cardDueReminders.failed', e instanceof Error ? e.message : String(e));
  });
  return chain;
}

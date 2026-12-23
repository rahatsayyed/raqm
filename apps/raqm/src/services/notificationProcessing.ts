import { createParsedTransaction, TransactionType, type ParsedTransaction } from '@rahatsayyed/bank-sms-parser';
import { useTxStore } from '../store/txStore';
import { accountLabel } from '../utils/accountLabel';
import {
  addNotificationRule,
  addNotificationSuggestion,
  getMonitoredNotificationPackages,
  getNotificationRules,
  getNotificationSourceEnabled,
  insertParsedTx,
  recordUnsupportedNotification,
  reopenNotificationSuggestion,
  resolveNotificationSuggestion,
  whenRestoreDone,
  type NotificationSuggestion,
} from '../db/database';
import { SmsReader, type PendingNotification } from '../native/SmsReader';
import { postSuggestionNotification } from '../notifications/notifications';
import { postParsedTxNotification } from './smsProcessing';
import { appNameFor, parseAppNotification } from './notificationApps';
import {
  findAmount,
  guessDirection,
  isJunkNotification,
  isTransactionLike,
  learnPattern,
  matchPattern,
  type Direction,
} from './notificationText';
import { runAlertChecks } from './alerts';
import { logEvent } from './logger';

export type IncomingNotification = Omit<PendingNotification, 'id'>;

let queue: Promise<void> = Promise.resolve();

async function drain(): Promise<void> {
  await whenRestoreDone();
  for (const item of await SmsReader.getPendingNotifications()) {
    try {
      await processIncomingNotification(item);
      await SmsReader.ackPendingNotification(item.id);
    } catch (e) {
      logEvent('notifsrc.retry_later', e instanceof Error ? e.message : String(e));
      await SmsReader.failPendingNotification(item.id);
    }
  }
}

/** Processes everything captured natively; an item is removed only once handled. */
export function drainNotificationQueue(): Promise<void> {
  queue = queue.catch(() => {}).then(drain);
  return queue;
}

async function appDisplayName(packageName: string): Promise<string> {
  const known = appNameFor(packageName);
  if (known) return known;
  const installed = await SmsReader.getInstalledApps().catch(() => []);
  return installed.find((a) => a.packageName === packageName)?.appName ?? packageName;
}

function transactionFrom(
  fields: Pick<ParsedTransaction, 'amount' | 'merchant' | 'smsBody' | 'sender' | 'timestamp' | 'bankName' | 'currency'>,
  direction: Direction,
): ParsedTransaction {
  return createParsedTransaction({
    ...fields,
    type: direction === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
    reference: null,
    accountLast4: null,
    balance: null,
  });
}

async function matchTaughtFormat(data: IncomingNotification, candidates: string[]): Promise<ParsedTransaction | null> {
  for (const rule of await getNotificationRules(data.packageName)) {
    for (const candidate of candidates) {
      const match = matchPattern(rule.pattern, candidate);
      if (!match) continue;
      return transactionFrom(
        {
          amount: match.amount,
          currency: match.currency,
          merchant: match.merchant ?? rule.merchant,
          smsBody: candidate,
          sender: data.packageName,
          timestamp: data.timestamp,
          bankName: await appDisplayName(data.packageName),
        },
        rule.direction,
      );
    }
  }
  return null;
}

async function book(tx: ParsedTransaction): Promise<void> {
  logEvent('notifsrc.parsed', `success app=${tx.bankName} type=${tx.type}`);
  const id = await useTxStore.getState().addParsedWithLocation(tx, 'notification');
  if (id === null) return; // duplicate (incl. cross-source), or a hidden account
  logEvent('tx.inserted', `txId=${id} source=notification`);
  const labels = useTxStore.getState().accountLabels;
  await postParsedTxNotification(id, tx, accountLabel(tx.bankName, tx.accountLast4 ?? null, labels));
}

/** An unreadable amount becomes a suggestion, never a transaction. */
async function suggest(data: IncomingNotification, candidates: string[]): Promise<void> {
  const context = `${data.title}\n${data.body}`;
  const appName = await appDisplayName(data.packageName);

  if (isTransactionLike(context)) {
    await recordUnsupportedNotification({
      packageName: data.packageName,
      appName,
      title: data.title,
      text: data.body,
      timestamp: data.timestamp,
    });
  }

  const body = candidates.find((c) => findAmount(c) != null);
  if (!body || isJunkNotification(context)) return;
  const found = findAmount(body)!;
  const added = await addNotificationSuggestion({
    packageName: data.packageName,
    appName,
    body,
    amount: found.amount,
    currency: found.currency,
    direction: guessDirection(context),
    timestamp: data.timestamp,
  });
  if (added) await postSuggestionNotification(appName).catch(() => {});
}

export async function processIncomingNotification(data: IncomingNotification): Promise<void> {
  // Mid-restore the settings below read as empty and the item would be acked unhandled
  await whenRestoreDone();
  // Native filters by the monitored set too, but the two stores can drift
  if (!(await getNotificationSourceEnabled())) return;
  if (!(await getMonitoredNotificationPackages()).includes(data.packageName)) return;

  // Parsers anchor on one line and apps differ on where it goes, so try each, fullest first
  const candidates = [...new Set([data.body, data.text, data.title].map((s) => s.trim()).filter(Boolean))];

  let tx: ParsedTransaction | null = null;
  for (const candidate of candidates) {
    tx = parseAppNotification(data.packageName, candidate, data.timestamp);
    if (tx) break;
  }
  tx ??= await matchTaughtFormat(data, candidates);

  if (tx) await book(tx);
  else await suggest(data, candidates);
}

export interface SuggestionChoice {
  amount: number;
  merchant: string;
  direction: Direction;
  remember: boolean;
}

export type ConfirmResult = 'booked' | 'booked-not-learned' | 'duplicate' | 'gone';

export async function confirmSuggestion(s: NotificationSuggestion, choice: SuggestionChoice): Promise<ConfirmResult> {
  if (!(await resolveNotificationSuggestion(s.id))) return 'gone';
  const merchant = choice.merchant.trim() || null;
  try {
    const result = await insertParsedTx(
      transactionFrom(
        {
          amount: choice.amount,
          currency: s.currency,
          merchant,
          smsBody: s.body,
          sender: s.packageName,
          timestamp: s.timestamp,
          bankName: s.appName,
        },
        choice.direction,
      ),
      'notification',
    );
    await useTxStore.getState().refresh();
    if (result === null) return 'duplicate';
    runAlertChecks(useTxStore.getState().txs);
  } catch (e) {
    await reopenNotificationSuggestion(s.id);
    throw e;
  }

  if (!choice.remember) return 'booked';
  const pattern = learnPattern(s.body, merchant);
  if (!pattern) return 'booked-not-learned';
  await addNotificationRule(s.packageName, { pattern, direction: choice.direction, merchant });
  return 'booked';
}

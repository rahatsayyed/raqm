import { BankParserFactory, TransactionType, type ParsedTransaction } from '@rahatsayyed/bank-sms-parser';
import { useTxStore } from '../store/txStore';
import { postTxNotification, cancelTxNotification, postParseFailureNotification } from '../notifications/notifications';
import { captureParseFailure } from './parseFailures';
import { matchTaughtSms } from './smsRules';
import { accountLabel } from '../utils/accountLabel';
import { getCategories, linkTxs, getTxById } from '../db/database';
import { findSelfTransferPartner } from './txIntelligence';
import { sameCurrency } from './paymentMatch';
import { formatAmount } from '../utils/format';
import { SmsReader } from '../native/SmsReader';
import { Colors } from '../theme';
import { logEvent } from './logger';

const SELF_TRANSFER_COLOR = Colors.mossStructure;

function notificationColorFor(debit: boolean): string {
  return debit ? Colors.errorMuted : Colors.primary;
}

export interface ProcessedSms {
  id: number;
  merchant: string | null;
  bankLabel: string;
  amount: number;
  isDebit: boolean;
}

function isDebit(type: TransactionType): boolean {
  return type === TransactionType.EXPENSE || type === TransactionType.TRANSFER || type === TransactionType.INVESTMENT;
}

// Tracks the notification posted for each not-yet-linked live transaction, so that when its
// self-transfer partner leg arrives moments later we can cancel the first leg's standalone
// notification and replace both with a single combined one. In-memory only — if the process
// gets killed between legs this simply degrades to two individual notifications (the pair
// still gets linked correctly by the next rescan/app-start run of runDetectionJobs).
const pendingLegNotifications = new Map<number, { notificationId: string; timestamp: number }>();
const PENDING_LEG_TTL_MS = 24 * 60 * 60 * 1000; // matches pairSelfTransfers' own pairing window

function prunePendingLegNotifications(): void {
  const cutoff = Date.now() - PENDING_LEG_TTL_MS;
  for (const [id, entry] of pendingLegNotifications) {
    if (entry.timestamp < cutoff) pendingLegNotifications.delete(id);
  }
}

/**
 * Posts Raqm's own "₹500 at Swiggy" notification for a freshly stored transaction and
 * attaches the native Category / Add note / Not An Expense actions. Shared by the SMS
 * path and the app-notification path so both produce an identical-looking notification.
 *
 * Always "Bank • Category" — never the raw sign/amount line — so the body matches what
 * NotificationBodySync.kt rebuilds after the user picks a category or adds a note from the
 * notification itself (see that file's refreshTxNotificationBody). Category is never left
 * blank: a transaction with no category_id yet reads as "Uncategorized", matching the native
 * side's fallback. A note is deliberately NOT shown here — it only appears once the user adds
 * one from the notification, at which point refreshTxNotificationBody appends it.
 */
export async function postParsedTxNotification(
  id: number,
  tx: ParsedTransaction,
  bankLabel: string,
): Promise<string> {
  const debit = isDebit(tx.type);
  const amountStr = sameCurrency(tx.currency, 'INR')
    ? `₹${tx.amount.toLocaleString('en-IN')}`
    : formatAmount(tx.amount, tx.currency);
  const action = debit ? 'debited' : 'credited';
  const notifTitle = tx.merchant
    ? debit
      ? `${amountStr} at ${tx.merchant}`
      : `${amountStr} ${tx.merchant} ${action}`
    : `${amountStr} ${action}`;

  // Primary-key lookup (getTxById) instead of scanning the whole in-memory txs array — this
  // runs on every live-SMS notification, and that array can hold thousands of rows on a real
  // device (see CLAUDE.md's list-performance invariant).
  const insertedTx = await getTxById(id);
  let categoryName = 'Uncategorized';
  if (insertedTx?.categoryId != null) {
    const categories = await getCategories();
    categoryName = categories.find((c) => c.id === insertedTx.categoryId)?.name ?? 'Uncategorized';
  }
  const notifBody = `${bankLabel} • ${categoryName}`;
  try {
    const notificationId = await postTxNotification(
      id,
      notifTitle,
      notifBody,
      debit ? 'Not An Expense' : 'Not An Income',
      notificationColorFor(debit),
    );
    logEvent('notif.posted', `txId=${id}`);
    return notificationId;
  } catch {
    logEvent('notif.posted', `failed txId=${id}`);
    return '';
  }
}

async function markAlerted(body: string): Promise<void> {
  await SmsReader.markSmsAlerted(body).catch(() => {});
}

/**
 * Single entry point for turning an incoming bank SMS into a stored transaction + system
 * notification. Invoked exclusively from the "SmsBackgroundTask" headless JS task
 * (registered in index.ts) that HeadlessSmsTaskService starts natively on every SMS_RECEIVED
 * broadcast — the only reliable path once Android has killed the app's process. When the
 * app's JS instance is already running, React Native reuses it rather than booting a
 * second one, so this is also the sole processing path when the app is alive; there is no
 * separate "live" listener anymore (see SmsBroadcastReceiver.kt for why that was retired).
 */
export async function processIncomingSms(data: { body: string; sender: string; timestamp: number }): Promise<ProcessedSms | null> {
  const tx =
    BankParserFactory.parse(data.body, data.sender, data.timestamp) ??
    (await matchTaughtSms(data.body, data.sender, data.timestamp).catch(() => null));
  logEvent('sms.parsed', tx ? `success bank=${tx.bankName} type=${tx.type}` : 'failed');
  if (!tx) {
    try {
      if (await captureParseFailure(data.sender, data.body, data.timestamp)) {
        await postParseFailureNotification(data.sender);
        logEvent('notif.posted', 'parse-failure');
      }
    } catch (e) {
      logEvent('parse.failure.capture', `failed ${e instanceof Error ? e.message : String(e)}`);
    }
    return null;
  }

  let merged = false;
  const id = await useTxStore.getState().addParsedWithLocation(tx, 'sms', () => { merged = true; });
  // Merged means the app notification's row already got Raqm's alert
  if (merged) await markAlerted(data.body);
  if (id === null) return null; // duplicate, reference-duplicate, or a hidden account — see insertParsedTx
  logEvent('tx.inserted', `txId=${id}`);

  const debit = isDebit(tx.type);
  const labels = useTxStore.getState().accountLabels;
  const bankLabel = accountLabel(tx.bankName, tx.accountLast4 ?? null, labels);

  // Check whether this new leg immediately completes a self-transfer pair with an already-seen,
  // still-unlinked transaction (the common case: debit-from-bank-A and credit-to-bank-B SMS for
  // the same UPI transfer usually arrive seconds apart). If so, link them now rather than waiting
  // for the next rescan, and collapse both notifications into one.
  const txs = useTxStore.getState().txs;
  // getTxById (primary-key lookup) instead of scanning txs for the just-inserted row — txs
  // itself is still passed to findSelfTransferPartner below, which needs the full list to
  // search, but locating this one known row by id doesn't need a scan.
  const newTx = await getTxById(id);
  const pair = newTx ? findSelfTransferPartner(txs, newTx) : null;

  if (pair) {
    const [debitId, creditId] = pair;
    await linkTxs(debitId, creditId, 'self_transfer');
    await useTxStore.getState().refresh();

    const partnerId = debitId === id ? creditId : debitId;
    const pendingPartner = pendingLegNotifications.get(partnerId);
    if (pendingPartner) {
      await cancelTxNotification(pendingPartner.notificationId).catch(() => {});
      pendingLegNotifications.delete(partnerId);
    }
    pendingLegNotifications.delete(id);

    const [debitTx, creditTx] = await Promise.all([getTxById(debitId), getTxById(creditId)]);
    if (debitTx && creditTx) {
      const fromLabel = accountLabel(debitTx.bankName, debitTx.accountLast4, labels);
      const toLabel = accountLabel(creditTx.bankName, creditTx.accountLast4, labels);
      const amount = `₹${debitTx.amount.toLocaleString('en-IN')}`;
      try {
        await postTxNotification(
          debitId,
          'Self-transfer',
          `${amount} transferred from ${fromLabel} to ${toLabel}`,
          'Not An Expense',
          SELF_TRANSFER_COLOR,
        ).then((posted) => (posted ? markAlerted(data.body) : undefined));
        logEvent('notif.posted', `txId=${debitId}`);
      } catch {
        logEvent('notif.posted', `failed txId=${debitId}`);
      }
    }

    return { id, merchant: tx.merchant ?? null, bankLabel, amount: tx.amount, isDebit: debit };
  }

  const notificationId = await postParsedTxNotification(id, tx, bankLabel);
  if (notificationId) await markAlerted(data.body);
  prunePendingLegNotifications();
  pendingLegNotifications.set(id, { notificationId, timestamp: Date.now() });

  return { id, merchant: tx.merchant ?? null, bankLabel, amount: tx.amount, isDebit: debit };
}

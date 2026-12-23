import { SmsReader } from '../native/SmsReader';
import { BankParserFactory } from '@rahatsayyed/bank-sms-parser';
import type { ParsedTransaction } from '@rahatsayyed/bank-sms-parser';
import { dropScannedMessages, SCAN_MATCH_WINDOW_MS } from './scanIdentity';
import { insertParsedTxs, getScannedRows, dismissFailedSmsByBody, type NotificationRule } from '../db/database';
import { matchTaughtSms } from './smsRules';
import { useTxStore } from '../store/txStore';
import { runDetectionJobs, matchSplitPayments } from './txIntelligence';
import { runAlertChecks } from './alerts';
import { logEvent } from './logger';
import { captureParseFailure } from './parseFailures';

export interface RescanResult {
  found: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const BUTTON_WINDOW_MS = 30 * DAY_MS; // More → Re-scan

// Serialize scan operations so two scans can't interleave their read→insert windows.
let scanInFlight: Promise<unknown> | null = null;

function serialize<T>(op: () => Promise<T>): Promise<T> {
  const run = (scanInFlight ?? Promise.resolve(null)).catch(() => null).then(op);
  scanInFlight = run;
  // .finally() returns a new derived promise that also rejects when `run` does; it's used
  // here only for bookkeeping and isn't awaited, so an unhandled rejection would otherwise
  // fire on every failed scan even though the real rejection is already handled by whoever
  // awaits the returned `run` below.
  run.finally(() => {
    if (scanInFlight === run) scanInFlight = null;
  }).catch(() => {});
  return run;
}

/** Runs op with no scan or post-import detection interleaved. */
export const runExclusive = serialize;

// Inserts only SMS with no row, live or soft-deleted, matching its text or bankName|amount|timestamp
async function scanMissing(from: number, to: number = Date.now()): Promise<RescanResult> {
  logEvent('rescan.start');
  try {
    const [inbox, rows] = await Promise.all([
      SmsReader.readInbox(from, to),
      getScannedRows(from - SCAN_MATCH_WINDOW_MS, to + SCAN_MATCH_WINDOW_MS),
    ]);
    const seen = new Set(rows.map((r) => `${r.bankName}|${r.amount}|${r.timestamp}`));
    // A reclassified bank, changed amount or user edit still matches on the SMS text
    const messages = dropScannedMessages(inbox, rows);

    const parsed: ParsedTransaction[] = [];
    const rules = new Map<string, NotificationRule[]>();
    const taughtBodies: string[] = [];
    for (const msg of messages) {
      if (!BankParserFactory.isKnownBankSender(msg.sender)) continue; // S5
      let tx = BankParserFactory.parse(msg.body, msg.sender, msg.timestamp);
      if (!tx) {
        tx = await matchTaughtSms(msg.body, msg.sender, msg.timestamp, rules);
        if (!tx) {
          await captureParseFailure(msg.sender, msg.body, msg.timestamp).catch(() => false);
          continue;
        }
        taughtBodies.push(msg.body);
      }
      const identity = `${tx.bankName}|${tx.amount}|${tx.timestamp}`;
      if (seen.has(identity)) continue; // already present (or user-deleted) — skip
      seen.add(identity); // also dedupes repeats within this batch
      parsed.push(tx);
    }

    if (parsed.length > 0) {
      await insertParsedTxs(parsed);
      await dismissFailedSmsByBody(taughtBodies);
      await runDetectionJobs();
      await matchSplitPayments();
    }
    // Refresh even when nothing new was found so a pull still syncs any external DB changes.
    await useTxStore.getState().refresh();
    if (parsed.length > 0) runAlertChecks(useTxStore.getState().txs);

    logEvent('rescan.done');
    return { found: parsed.length };
  } catch (e) {
    logEvent('rescan.failed', e instanceof Error ? e.message : String(e));
    throw e; // preserve existing behavior — callers still see the rejection
  }
}

/**
 * More → Re-scan SMS: fill in any missing transactions from the last 30 days (S4).
 * Non-destructive — this used to clear and rebuild all scanned rows; it no longer does.
 */
export function rescanTransactions(
  onProgress?: (count: number) => void,
): Promise<RescanResult> {
  return serialize(async () => {
    const result = await scanMissing(Date.now() - BUTTON_WINDOW_MS);
    onProgress?.(result.found);
    return result;
  });
}

/** Detection after a bulk import; fire-and-forget, serialized with scans, never throws. */
export function runPostImportDetection(): Promise<void> {
  return serialize(async () => {
    try {
      await runDetectionJobs();
      await matchSplitPayments();
    } catch (e) {
      logEvent('import.detection.failed', e instanceof Error ? e.message : String(e));
    }
    await useTxStore.getState().refresh();
  }).catch(() => {});
}

/** More → Re-scan SMS with a user-picked [from, to] range. */
export function rescanTransactionsRange(
  from: number,
  to: number,
  onProgress?: (count: number) => void,
): Promise<RescanResult> {
  return serialize(async () => {
    const result = await scanMissing(from, to);
    onProgress?.(result.found);
    return result;
  });
}

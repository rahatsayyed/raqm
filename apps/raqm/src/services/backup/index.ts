import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  dumpTables, getDbSchema, getMonitoredNotificationPackages, getNotificationSourceEnabled,
  getSetting, replaceAllTables,
} from '../../db/database';
import { scheduleSummaries } from '../../notifications/notifications';
import { SmsReader } from '../../native/SmsReader';
import { useAppStore } from '../../store/appStore';
import { useTxStore } from '../../store/txStore';
import { invalidateAmountRulesCache } from '../../store/amountRulesStore';
import { reloadHiddenBalances } from '../../store/hiddenBalanceStore';
import { cleanupOldExports } from '../../utils/cacheCleanup';
import { runExclusive } from '../rescan';
import { syncCardDueReminders } from '../cardDueReminders';
import { logEvent } from '../logger';
import {
  assertFitsSchema, buildPayload, decodeBackup, encodeBackup, isEncrypted,
  type BackupKey, type BackupPayload, type BackupReceipt,
} from './codec';

const EXPORT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const receiptsDir = () => new Directory(Paths.document, 'receipts');

function receiptFiles(): File[] {
  const dir = receiptsDir();
  if (!dir.exists) return [];
  return dir.list().filter((entry): entry is File => entry instanceof File);
}

export function createBackupBytes(secret: string | BackupKey | null): Promise<Uint8Array> {
  return runExclusive(async () => {
    const receipts: BackupReceipt[] = receiptFiles().map((f) => ({ name: f.name, data: f.base64Sync() }));
    const { userName, userPhone, userEmail } = useAppStore.getState();
    const payload = buildPayload({
      schemaVersion: (await getDbSchema()).version,
      createdAt: Date.now(),
      tables: await dumpTables(),
      profile: { userName, userPhone, userEmail },
      receipts,
    });
    return encodeBackup(payload, secret, Crypto.getRandomBytes);
  });
}

export async function exportBackup(passphrase: string | null): Promise<void> {
  const bytes = await createBackupBytes(passphrase);
  cleanupOldExports('raqm-backup-', EXPORT_MAX_AGE_MS);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const file = new File(Paths.cache, `raqm-backup-${stamp}.raqm`);
  file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save Raqm backup' });
  logEvent('backup.exported');
}

export interface PickedBackup {
  bytes: Uint8Array;
  name: string;
  encrypted: boolean;
}

export async function pickBackup(): Promise<PickedBackup | null> {
  const pick = await File.pickFileAsync({ mimeTypes: '*/*' });
  if (pick.canceled || !pick.result) return null;
  const bytes = await pick.result.bytes();
  return { bytes, name: pick.result.name, encrypted: isEncrypted(bytes) };
}

/** Full validation without writing anything. */
export async function readBackup(picked: PickedBackup, passphrase: string | null): Promise<BackupPayload> {
  const payload = await decodeBackup(picked.bytes, passphrase);
  assertFitsSchema(payload, await getDbSchema());
  return payload;
}

/** Writes only new names before the DB commit, so a failed restore leaves current files as they were. */
async function restoreData(payload: BackupPayload): Promise<string[]> {
  const dir = receiptsDir();
  const existing = new Set(receiptFiles().map((f) => f.name));
  const added: File[] = [];
  try {
    if (payload.receipts.length > 0) dir.create({ intermediates: true, idempotent: true });
    for (const receipt of payload.receipts) {
      if (existing.has(receipt.name)) continue;
      const file = new File(dir, receipt.name);
      added.push(file);
      file.write(receipt.data, { encoding: 'base64' });
    }
    await replaceAllTables(payload.tables);
  } catch (e) {
    for (const file of added) {
      try {
        if (file.exists) file.delete();
      } catch {
        // an orphan file is harmless
      }
    }
    throw e;
  }

  const warnings: string[] = [];
  try {
    for (const receipt of payload.receipts) {
      if (existing.has(receipt.name)) new File(dir, receipt.name).write(receipt.data, { encoding: 'base64' });
    }
    const kept = new Set(payload.receipts.map((r) => r.name));
    for (const file of receiptFiles()) if (!kept.has(file.name)) file.delete();
  } catch (e) {
    logEvent('backup.receipts.failed', e instanceof Error ? e.message : String(e));
    warnings.push('some receipt images');
  }
  return warnings;
}

/** Re-reads everything that mirrors the database outside it; each step is best-effort. */
async function refreshAfterRestore(payload: BackupPayload): Promise<string[]> {
  const steps: [string, () => unknown][] = [
    ['profile', () => {
      const { setUserName, setUserPhone, setUserEmail } = useAppStore.getState();
      setUserName(payload.profile.userName);
      setUserPhone(payload.profile.userPhone);
      setUserEmail(payload.profile.userEmail);
    }],
    ['transaction list', () => useTxStore.getState().refresh()],
    ['amount rules', invalidateAmountRulesCache],
    ['hidden balances', reloadHiddenBalances],
    ['widgets', async () => SmsReader.setMonthStartDay(Number((await getSetting('month_start_day')) ?? 1))],
    ['notification apps', async () => SmsReader.setMonitoredNotificationPackages(
      (await getNotificationSourceEnabled()) ? await getMonitoredNotificationPackages() : [],
    )],
    ['summary reminders', scheduleSummaries],
    ['card and bill reminders', syncCardDueReminders],
  ];
  const failed: string[] = [];
  for (const [label, step] of steps) {
    try {
      await step();
    } catch (e) {
      logEvent('backup.refresh.failed', `${label}: ${e instanceof Error ? e.message : String(e)}`);
      failed.push(label);
    }
  }
  return failed;
}

/** Resolves once data is replaced, returning anything that could not be brought up to date. */
export function restoreBackup(payload: BackupPayload): Promise<string[]> {
  return runExclusive(async () => {
    assertFitsSchema(payload, await getDbSchema());
    const warnings = await restoreData(payload);
    logEvent('backup.restored');
    return [...warnings, ...(await refreshAfterRestore(payload))];
  });
}

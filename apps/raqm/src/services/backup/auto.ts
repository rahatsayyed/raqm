import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Directory, File } from 'expo-file-system';
import { getSecure, setSecure } from '../../../modules/sms-reader/src/SmsReaderModule';
import { showToast } from '../../utils/toast';
import { logEvent } from '../logger';
import { createBackupBytes } from './index';
import { deriveBackupKey, type BackupKey } from './codec';
import { autoBackupName, isDue, staleBackups } from './rotation';

const STORE_KEY = 'auto_backup';

export interface AutoBackup {
  folderUri: string;
  everyDays: number;
  /** null = the user explicitly chose unencrypted files */
  secret: BackupKey | null;
  lastSuccessAt: number | null;
  lastError: string | null;
}

export function folderLabel(uri: string): string {
  return decodeURIComponent(uri).replace(/\/+$/, '').split(/[/:]/).pop() || 'Chosen folder';
}

/** Rejects when a saved setup cannot be decrypted, so it is never mistaken for "off" or unencrypted. */
export async function getAutoBackup(): Promise<AutoBackup | null> {
  if (Platform.OS !== 'android') return null;
  const raw = await getSecure(STORE_KEY);
  return raw ? (JSON.parse(raw) as AutoBackup) : null;
}

const store = (config: AutoBackup | null) => setSecure(STORE_KEY, config && JSON.stringify(config));

export async function pickBackupFolder(): Promise<string | null> {
  try {
    return (await Directory.pickDirectoryAsync()).uri;
  } catch {
    return null;
  }
}

export async function enableAutoBackup(folderUri: string, everyDays: number, passphrase: string | null): Promise<void> {
  const secret = passphrase ? await deriveBackupKey(passphrase, Crypto.getRandomBytes) : null;
  await store({ folderUri, everyDays, secret, lastSuccessAt: null, lastError: null });
  await runAutoBackup();
}

export const disableAutoBackup = () => store(null);

let running: Promise<void> | null = null;

/** Writes the new file first and prunes only after it is on disk. */
export function runAutoBackup(): Promise<void> {
  running ??= (async () => {
    const config = await getAutoBackup();
    if (!config) return;
    try {
      const bytes = await createBackupBytes(config.secret);
      const folder = new Directory(config.folderUri);
      const file = folder.createFile(autoBackupName(Date.now()), 'application/octet-stream');
      file.write(bytes);
      if (file.size !== bytes.length) throw new Error('The backup file was not fully written.');
      for (const uri of staleBackups(folder.list().filter((e) => e instanceof File).map((e) => e.uri))) {
        new File(uri).delete();
      }
      await store({ ...config, lastSuccessAt: Date.now(), lastError: null });
      logEvent('backup.auto.done');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logEvent('backup.auto.failed', message);
      await store({ ...config, lastError: message });
      throw e;
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

export async function runAutoBackupIfDue(): Promise<void> {
  try {
    const config = await getAutoBackup();
    if (config && isDue(config.lastSuccessAt, config.everyDays, Date.now())) await runAutoBackup();
  } catch (e) {
    logEvent('backup.auto.failed', e instanceof Error ? e.message : String(e));
    showToast('Automatic backup failed. Open Backup & Restore.');
  }
}

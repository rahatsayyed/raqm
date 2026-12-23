// Pure and Node-runnable: no Expo or React Native imports.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export const BACKUP_FORMAT_VERSION = 1;
export const MIN_PASSPHRASE_LENGTH = 6;
const APP_ID = 'raqm';
const ENCRYPTED_MAGIC = 'RAQMENC1\n';
const CIPHER = 'xchacha20-poly1305';
const KDF = { name: 'scrypt', N: 2 ** 15, r: 8, p: 1 } as const;
const MAX_KDF_N = 2 ** 17;

export type BackupCell = string | number | null | { $blob: string };
export type BackupRow = Record<string, BackupCell>;
export type BackupTables = Record<string, BackupRow[]>;
export interface BackupReceipt { name: string; data: string }
export interface BackupProfile { userName: string; userPhone: string; userEmail: string }

export interface BackupPayload {
  app: typeof APP_ID;
  formatVersion: number;
  schemaVersion: number;
  createdAt: number;
  tables: BackupTables;
  profile: BackupProfile;
  receipts: BackupReceipt[];
}

export interface DbSchema {
  version: number;
  columns: Record<string, string[]>;
}

export class BackupError extends Error {}

export function buildPayload(input: Omit<BackupPayload, 'app' | 'formatVersion'>): BackupPayload {
  return { app: APP_ID, formatVersion: BACKUP_FORMAT_VERSION, ...input };
}

export function isEncrypted(bytes: Uint8Array): boolean {
  if (bytes.length < ENCRYPTED_MAGIC.length) return false;
  return utf8ToBytes(ENCRYPTED_MAGIC).every((b, i) => bytes[i] === b);
}

function deriveKey(passphrase: string, salt: Uint8Array, n: number): Promise<Uint8Array> {
  // NFKC so the same passphrase typed on another keyboard derives the same key.
  return scryptAsync(utf8ToBytes(passphrase.normalize('NFKC')), salt, { N: n, r: KDF.r, p: KDF.p, dkLen: 32 });
}

/** A scrypt result kept so scheduled backups need not store the passphrase. */
export interface BackupKey { key: string; salt: string }

export async function deriveBackupKey(passphrase: string, random: (length: number) => Uint8Array): Promise<BackupKey> {
  const salt = random(16);
  return { key: bytesToHex(await deriveKey(passphrase, salt, KDF.N)), salt: bytesToHex(salt) };
}

export async function encodeBackup(
  payload: BackupPayload,
  secret: string | BackupKey | null,
  random: (length: number) => Uint8Array,
): Promise<Uint8Array> {
  const plain = utf8ToBytes(JSON.stringify(payload));
  if (!secret) return plain;

  const salt = typeof secret === 'string' ? random(16) : hexToBytes(secret.salt);
  const nonce = random(24);
  const header = utf8ToBytes(
    `${ENCRYPTED_MAGIC}${JSON.stringify({ kdf: { ...KDF, salt: bytesToHex(salt) }, cipher: CIPHER, nonce: bytesToHex(nonce) })}\n`,
  );
  const key = typeof secret === 'string' ? await deriveKey(secret, salt, KDF.N) : hexToBytes(secret.key);
  // The whole header is authenticated, so tampering with KDF settings fails decryption.
  const sealed = xchacha20poly1305(key, nonce, header).encrypt(plain);
  const out = new Uint8Array(header.length + sealed.length);
  out.set(header, 0);
  out.set(sealed, header.length);
  return out;
}

async function decrypt(bytes: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const headerEnd = bytes.indexOf(10, ENCRYPTED_MAGIC.length);
  if (headerEnd === -1) throw new BackupError('This backup file is damaged.');
  let salt: Uint8Array;
  let nonce: Uint8Array;
  let n: number;
  try {
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(ENCRYPTED_MAGIC.length, headerEnd)));
    n = meta.kdf.N;
    const supported =
      meta.cipher === CIPHER && meta.kdf.name === KDF.name && meta.kdf.r === KDF.r && meta.kdf.p === KDF.p &&
      Number.isInteger(n) && n >= 2 && n <= MAX_KDF_N && (n & (n - 1)) === 0;
    if (!supported) throw new Error('unsupported');
    salt = hexToBytes(meta.kdf.salt);
    nonce = hexToBytes(meta.nonce);
  } catch {
    throw new BackupError('This backup uses an unknown encryption format. Update Raqm and try again.');
  }
  const key = await deriveKey(passphrase, salt, n);
  try {
    return xchacha20poly1305(key, nonce, bytes.subarray(0, headerEnd + 1)).decrypt(bytes.subarray(headerEnd + 1));
  } catch {
    throw new BackupError('Wrong passphrase, or the file is damaged.');
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCell(value: unknown): boolean {
  if (value === null || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  return isObject(value) && typeof value.$blob === 'string';
}

export function isSafeFileName(name: string): boolean {
  return name.length > 0 && name !== '.' && name !== '..' && !/[/\\\0]/.test(name);
}

function parsePayload(text: string): BackupPayload {
  const damaged = new BackupError('This backup file is damaged.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('This is not a Raqm backup file.');
  }
  if (!isObject(data) || data.app !== APP_ID) throw new BackupError('This is not a Raqm backup file.');
  if (typeof data.formatVersion !== 'number') throw damaged;
  if (data.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new BackupError('This backup was made by a newer version of Raqm. Update the app first.');
  }
  const { schemaVersion, createdAt, tables, profile, receipts } = data;
  if (!Number.isInteger(schemaVersion) || typeof createdAt !== 'number') throw damaged;
  if (!isObject(tables) || !isObject(profile) || !Array.isArray(receipts)) throw damaged;
  if (![profile.userName, profile.userPhone, profile.userEmail].every((v) => typeof v === 'string')) throw damaged;
  for (const rows of Object.values(tables)) {
    if (!Array.isArray(rows)) throw damaged;
    for (const row of rows) {
      if (!isObject(row) || Object.keys(row).length === 0 || !Object.values(row).every(isCell)) throw damaged;
    }
  }
  const names = new Set<string>();
  for (const receipt of receipts) {
    if (!isObject(receipt) || typeof receipt.name !== 'string' || typeof receipt.data !== 'string') throw damaged;
    if (!isSafeFileName(receipt.name) || names.has(receipt.name)) throw damaged;
    if (receipt.data.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(receipt.data)) throw damaged;
    names.add(receipt.name);
  }
  return data as unknown as BackupPayload;
}

export async function decodeBackup(bytes: Uint8Array, passphrase: string | null): Promise<BackupPayload> {
  if (!isEncrypted(bytes)) return parsePayload(new TextDecoder().decode(bytes));
  if (!passphrase) throw new BackupError('This backup is encrypted. Enter its passphrase.');
  return parsePayload(new TextDecoder().decode(await decrypt(bytes, passphrase)));
}

export function assertFitsSchema(payload: BackupPayload, schema: DbSchema): void {
  if (payload.schemaVersion > schema.version) {
    throw new BackupError('This backup was made by a newer version of Raqm. Update the app first.');
  }
  if (!payload.tables.transactions || !payload.tables.app_settings) {
    throw new BackupError('This backup file is incomplete.');
  }
  for (const [table, rows] of Object.entries(payload.tables)) {
    const known = Object.prototype.hasOwnProperty.call(schema.columns, table) ? schema.columns[table] : null;
    if (!known) throw new BackupError(`This backup has data Raqm does not recognise (${table}).`);
    const columns = new Set(known);
    for (const row of rows) {
      const unknown = Object.keys(row).find((column) => !columns.has(column));
      if (unknown) throw new BackupError(`This backup has data Raqm does not recognise (${table}.${unknown}).`);
    }
  }
}

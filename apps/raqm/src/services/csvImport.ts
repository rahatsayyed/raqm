import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import type { ImportRow } from './imports/statementCore';

export type CsvField =
  | 'date' | 'amount' | 'debit' | 'credit' | 'merchant' | 'type' | 'category' | 'notes' | 'bank' | 'currency' | 'reference';

export type CsvMapping = Partial<Record<CsvField, number>>;

export interface CsvOptions {
  mapping: CsvMapping;
  monthFirst: boolean;
  positiveIsExpense: boolean;
  accountName: string;
  accountLast4: string | null;
}

export interface CsvTable {
  headers: string[];
  body: string[][];
}

// Column names seen across bank and finance-app exports, matched ignoring case and punctuation
const HEADER_ALIASES: Record<CsvField, string[]> = {
  date: ['date', 'transactiondate', 'txndate', 'trandate', 'valuedate', 'postingdate'],
  amount: ['amount', 'value', 'txnamount', 'amountinr', 'transactionamount'],
  debit: ['debit', 'withdrawal', 'withdrawalamt', 'debitamount', 'withdrawalamountinr', 'withdrawals'],
  credit: ['credit', 'deposit', 'depositamt', 'creditamount', 'depositamountinr', 'deposits'],
  merchant: ['merchant', 'description', 'payee', 'narration', 'particulars', 'details', 'transactionremarks', 'transactiondetails'],
  type: ['type', 'transactiontype', 'txntype', 'drcr'],
  category: ['category'],
  notes: ['notes', 'remarks', 'memo'],
  bank: ['bank', 'account', 'source', 'accountname'],
  currency: ['currency'],
  reference: ['reference', 'refno', 'referenceno', 'utr', 'upirefno', 'transactionid', 'chqrefno', 'refnochequeno'],
};

const FIELDS = Object.keys(HEADER_ALIASES) as CsvField[];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function guessMapping(headers: string[]): CsvMapping {
  const normalized = headers.map(normalizeHeader);
  const mapping: CsvMapping = {};
  for (const field of FIELDS) {
    const alias = HEADER_ALIASES[field].find((a) => normalized.includes(a));
    if (alias) mapping[field] = normalized.indexOf(alias);
  }
  return mapping;
}

/** RFC4180-ish CSV parser: handles quoted fields with embedded commas, newlines, and escaped quotes. */
export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

/** Bank exports often put account details above the header, so the first row with date and money columns wins. */
export function readCsvTable(text: string): CsvTable {
  const table = parseCsvText(text.replace(/^\uFEFF/, ''));
  const found = table.slice(0, 40).findIndex((row) => {
    const m = guessMapping(row);
    return m.date != null && (m.amount != null || m.debit != null || m.credit != null);
  });
  const start = Math.max(0, found);
  return { headers: table[start] ?? [], body: table.slice(start + 1) };
}

/** Thousands separators, symbols, Dr/Cr suffixes and "(1,234.50)" negatives. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = /(^|[^a-z])dr\.?$/i.test(s) || /^\(.*\)$/.test(s);
  s = s.replace(/(rs|inr|cr|dr)(?![a-z])\.?/gi, '').replace(/[^0-9.\-]/g, '');
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  if (!s) return null;
  const n = Number(s);
  if (Number.isNaN(n)) return null;
  return negative ? -n : n;
}

/** ISO, day-first (or month-first) numeric and "01 Aug 2026" dates, with an optional time. */
export function parseDate(raw: string, monthFirst = false): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const iso = Date.parse(s);
    return Number.isNaN(iso) ? null : iso;
  }
  const m = s.match(
    /^(\d{4}|\d{1,2})[\s./-]+(\d{1,2}|[A-Za-z]{3,9})[\s./,-]+(\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?)?$/i,
  );
  if (!m) return null;
  const [, first, second, third, hh, mm, meridiem] = m;
  const named = /^[A-Za-z]/.test(second);
  const isoOrder = first.length === 4;
  const swapped = monthFirst && !named && !isoOrder;
  const day = Number(isoOrder ? third : swapped ? second : first);
  const month = named ? MONTHS.indexOf(second.slice(0, 3).toLowerCase()) + 1 : Number(swapped ? first : second);
  let year = Number(isoOrder ? first : third);
  if (year < 100) year += 2000;
  let hour = Number(hh ?? 0);
  if (meridiem) hour = (hour % 12) + (meridiem[0].toLowerCase() === 'p' ? 12 : 0);
  const date = new Date(year, month - 1, day, hour, Number(mm ?? 0));
  return date.getMonth() === month - 1 && date.getDate() === day ? date.getTime() : null;
}

/** Rows without a readable date and non-zero amount are counted, not thrown. */
export function mapCsvRows(body: string[][], options: CsvOptions): { rows: ImportRow[]; skipped: number } {
  const { mapping, monthFirst, positiveIsExpense, accountName, accountLast4 } = options;
  const rows: ImportRow[] = [];
  let skipped = 0;

  for (const line of body) {
    const cell = (field: CsvField) => {
      const i = mapping[field];
      return i == null ? '' : (line[i] ?? '').trim();
    };
    const timestamp = parseDate(cell('date'), monthFirst);
    const debit = parseAmount(cell('debit'));
    const credit = parseAmount(cell('credit'));
    const signed = parseAmount(cell('amount'));
    let amount = 0;
    let type = TransactionType.EXPENSE;
    if (debit) amount = Math.abs(debit);
    else if (credit) {
      amount = Math.abs(credit);
      type = TransactionType.INCOME;
    } else if (signed) {
      amount = Math.abs(signed);
      if (signed < 0 === positiveIsExpense) type = TransactionType.INCOME;
    }
    if (timestamp == null || !(amount > 0)) {
      skipped++;
      continue;
    }

    const stated = cell('type').toLowerCase();
    if (/credit|income|deposit|^cr/.test(stated)) type = TransactionType.INCOME;
    else if (/debit|expense|withdrawal|purchase|transfer|investment|^dr/.test(stated)) type = TransactionType.EXPENSE;

    rows.push({
      amount,
      type,
      merchant: cell('merchant') || null,
      timestamp,
      notes: cell('notes') || null,
      categoryName: cell('category') || null,
      bankName: cell('bank') || accountName.trim() || 'Imported',
      accountLast4,
      currency: cell('currency') || null,
      reference: cell('reference') || null,
    });
  }

  return { rows, skipped };
}

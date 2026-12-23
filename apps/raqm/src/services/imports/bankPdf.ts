// Pure and Node-runnable. Layouts are modelled on synthetic samples, not real statements.
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { parseAmount, parseDate } from '../csvImport';
import type { ImportRow } from './statementCore';
import type { PdfLine } from './pdfText';

export type BankPdfFormat = 'icici' | 'phonepe';

export interface BankPdfResult {
  format: BankPdfFormat;
  rows: ImportRow[];
  skipped: number;
}

const base = { notes: null, categoryName: null, currency: null };

export function detectPdfFormat(lines: PdfLine[]): BankPdfFormat | null {
  const text = lines.map((l) => l.text).join('\n');
  if (/\b(DEBIT|CREDIT)\b/.test(text) && /Transaction ID|UTR No/i.test(text)) return 'phonepe';
  if (/ICICI/i.test(text) && /balance/i.test(text)) return 'icici';
  return null;
}

const ICICI_ROW = /^(?:\d{1,5}\s+)?(\d{2}[./-](?:\d{2}|[A-Za-z]{3})[./-]\d{2,4})\s+(.*)$/;
const MONEY = /^-?[\d,]+\.\d{2}(?:\s*(?:Cr|Dr)\.?)?$/i;

export function parseIciciLines(lines: PdfLine[]): { rows: ImportRow[]; skipped: number } {
  const all = lines.map((l) => l.text).join('\n');
  const last4 = all.match(/(?:account|a\/c|savings)[^\n]*?[Xx*\d]{4,}(\d{4})\b/i)?.[1] ?? null;
  let withdrawalX: number | null = null;
  let depositX: number | null = null;
  let balance: number | null = null;
  const rows: ImportRow[] = [];
  let open: ImportRow | null = null;
  let skipped = 0;

  for (const line of lines) {
    for (const cell of line.cells) {
      if (/withdrawal/i.test(cell.str)) withdrawalX = cell.x;
      if (/deposit/i.test(cell.str) && !/fixed|recurring/i.test(cell.str)) depositX = cell.x;
    }
    const opening = line.text.match(/(?:\bB\/F\b|opening balance)\D*([\d,]+\.\d{2})/i);
    if (opening) {
      balance = parseAmount(opening[1]);
      open = null;
      continue;
    }
    const match = line.text.match(ICICI_ROW);
    if (!match) {
      // Long remarks wrap onto lines that carry neither a date nor money
      if (open && !/\d\.\d{2}\b|page \d|statement|total|balance|legend/i.test(line.text)) {
        open.merchant = `${open.merchant ?? ''} ${line.text}`.trim();
      } else open = null;
      continue;
    }
    open = null;
    const money = line.cells.filter((c) => MONEY.test(c.str.trim()) && parseAmount(c.str) !== 0);
    const timestamp = parseDate(match[1]);
    if (timestamp == null || money.length < 2) {
      skipped++;
      continue;
    }
    const after = parseAmount(money[money.length - 1].str) as number;
    const cell = money[money.length - 2];
    const amount = Math.abs(parseAmount(cell.str) as number);
    let credit: boolean | null = null;
    const delta: number | null = balance == null ? null : Math.round((after - balance) * 100) / 100;
    if (delta != null && Math.abs(Math.abs(delta) - amount) < 0.005) credit = delta > 0;
    else if (withdrawalX != null && depositX != null) {
      credit = Math.abs(cell.x - depositX) < Math.abs(cell.x - withdrawalX);
    }
    balance = after;
    if (credit == null) {
      skipped++;
      continue;
    }
    const description = match[2].replace(/(\s+-?[\d,]+\.\d{2}(\s*(Cr|Dr)\.?)?)+\s*$/i, '').trim();
    open = {
      ...base,
      amount,
      type: credit ? TransactionType.INCOME : TransactionType.EXPENSE,
      merchant: description || null,
      timestamp,
      bankName: 'ICICI Bank',
      accountLast4: last4,
      reference: description.match(/(?:^|\D)(\d{12})(?:\D|$)/)?.[1] ?? null,
    };
    rows.push(open);
  }
  return { rows, skipped };
}

const PHONEPE_DATE = /^([A-Za-z]{3} \d{1,2}, \d{4})\s+(.*)$/;
const PHONEPE_AMOUNT = /\b(DEBIT|CREDIT)\b\s*(?:₹|INR|Rs\.?|[^\d\s])?\s*([\d,]+(?:\.\d+)?)/;

export function parsePhonePeLines(lines: PdfLine[]): { rows: ImportRow[]; skipped: number } {
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].text.match(PHONEPE_DATE);
    if (!match) continue;
    let end = i + 1;
    while (end < lines.length && end < i + 6 && !PHONEPE_DATE.test(lines[end].text)) end++;
    const block = lines.slice(i + 1, end).map((l) => l.text).join('\n');
    const money = match[2].match(PHONEPE_AMOUNT);
    if (!money) {
      skipped++;
      continue;
    }
    const time = block.match(/\b\d{1,2}:\d{2}\s*[ap]m\b/i)?.[0];
    const timestamp = parsePhonePeDate(match[1], time);
    if (timestamp == null) {
      skipped++;
      continue;
    }
    const name = match[2].replace(PHONEPE_AMOUNT, '').replace(/^\s*(paid to|received from|payment to|refund from)\s+/i, '').trim();
    rows.push({
      ...base,
      amount: Number(money[2].replace(/,/g, '')),
      type: money[1] === 'CREDIT' ? TransactionType.INCOME : TransactionType.EXPENSE,
      merchant: name || null,
      timestamp,
      bankName: 'PhonePe',
      accountLast4: block.match(/(?:paid by|credited to)\s+[Xx*\d]*?(\d{4})\b/i)?.[1] ?? null,
      reference: block.match(/UTR(?:\s*No\.?)?\s*:?\s*(\d{12,})/i)?.[1] ?? null,
    });
  }
  return { rows, skipped };
}

function parsePhonePeDate(date: string, time: string | undefined): number | null {
  const [month, day, year] = date.replace(',', '').split(' ');
  return parseDate(`${day} ${month} ${year}${time ? ` ${time}` : ''}`);
}

export function parseBankPdf(lines: PdfLine[]): BankPdfResult | null {
  const format = detectPdfFormat(lines);
  if (!format) return null;
  return { format, ...(format === 'icici' ? parseIciciLines(lines) : parsePhonePeLines(lines)) };
}

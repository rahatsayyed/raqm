/** Pure text rules for app notifications: what looks like money, and user-taught formats. */

export type Direction = 'expense' | 'income';

export interface NotificationAmount {
  amount: number;
  currency: string;
  /** The number exactly as it appears in the text. */
  raw: string;
}

const CODE = String.raw`(?:₹|£|\$|€|(?<![a-z])(?:rs\.?|inr|usd|gbp|eur|aed|pkr|sar|try|tl))`;
const NUMBER = String.raw`\d(?:[\d.,]*\d)?`;
const AMOUNT_BEFORE = new RegExp(`(${CODE})\\s?(${NUMBER})`, 'i');
const AMOUNT_AFTER = new RegExp(`(${NUMBER})\\s?((?:inr|usd|gbp|eur|aed|pkr|sar|try|tl)(?![a-z])|₹|€)`, 'i');

const CURRENCY_CODES: Record<string, string> = {
  '₹': 'INR', 'rs': 'INR', 'rs.': 'INR', '£': 'GBP', '$': 'USD', '€': 'EUR', tl: 'TRY',
};

export function parseNumber(raw: string): number {
  // "1.175,28" is European; "1,175.28" and "1,00,000" are not
  const european = /,\d{2}$/.test(raw) || /^\d{1,3}(\.\d{3}){2,}$/.test(raw);
  return Number(european ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''));
}

export function findAmount(text: string): NotificationAmount | null {
  const before = AMOUNT_BEFORE.exec(text);
  const after = AMOUNT_AFTER.exec(text);
  const useAfter = after != null && (before == null || after.index < before.index);
  const code = useAfter ? after![2] : before?.[1];
  const raw = useAfter ? after![1] : before?.[2];
  if (!code || !raw) return null;
  const amount = parseNumber(raw);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const lower = code.toLowerCase();
  return { amount, raw, currency: CURRENCY_CODES[lower] ?? lower.toUpperCase() };
}

const SECRET = /(?<![a-z])otps?(?![a-z])|one[-\s]?time (password|passcode|pin)|verification code|secure code|doğrulama|şifre/i;
const PROMO = /\b(offers?|discount|coupon|voucher|sale|deals?|flat|win|apply now|pre-?approved|eligible|starting (at|from)|free)\b|\bup ?to\b|%\s*(off|cashback)|\b(get|earn)\b.{0,40}\b(cashback|off|reward)/i;
const NOT_MOVED = /\b(declined|failed|failure|unsuccessful|rejected|requested|requests|payment request|collect request|reminder|will be|is due|due (on|by|date)|overdue|pay now)\b/i;
const MOVEMENT = /\b(paid|sent|debited|credited|spent|received|withdrawn|deposited|transferred|purchase|refund(ed)?|charged|payment|withdrawal|deposit|landed|earned|added|transaction)\b|harcama|transferi|giriş/i;
const INCOMING = /\b(received|credited|refund(ed)?|deposit(ed)?|landed|earned|money in|added to your)\b|giriş/i;

export function isJunkNotification(text: string): boolean {
  if (SECRET.test(text) || PROMO.test(text) || NOT_MOVED.test(text)) return true;
  // "Refunded for your cancelled order" did move money
  if (/\bcancell?ed\b/i.test(text) && !/\brefund/i.test(text)) return true;
  return /\bbalance\b/i.test(text) && !MOVEMENT.test(text);
}

/** Worth keeping as an unsupported-format sample. */
export function isTransactionLike(text: string): boolean {
  return !isJunkNotification(text) && findAmount(text) != null && MOVEMENT.test(text);
}

export function guessDirection(text: string): Direction {
  return INCOMING.test(text) ? 'income' : 'expense';
}

const flatten = (s: string) => s.replace(/\s+/g, ' ').trim();
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MIN_FIXED_LETTERS = 8;

/** Turns a confirmed message into an anchored pattern; null when too little fixed text remains. */
export function learnPattern(text: string, merchant: string | null): string | null {
  const line = flatten(text);
  const found = findAmount(line);
  if (!found) return null;

  const amountAt = line.indexOf(found.raw);
  const spans = [{ start: amountAt, end: amountAt + found.raw.length, source: `(?<amount>${NUMBER})` }];
  const name = flatten(merchant ?? '');
  const nameAt = name ? line.toLowerCase().indexOf(name.toLowerCase()) : -1;
  if (nameAt >= 0 && (nameAt + name.length <= amountAt || nameAt >= amountAt + found.raw.length)) {
    spans.push({ start: nameAt, end: nameAt + name.length, source: '(?<merchant>.+?)' });
  }
  spans.sort((a, b) => a.start - b.start);

  let pattern = '';
  let fixed = '';
  let cursor = 0;
  const addFixed = (part: string) => {
    fixed += part;
    pattern += part.split(/\d(?:[\d.,:\/-]*\d)?/).map(escapeRegex).join(String.raw`\d(?:[\d.,:\/-]*\d)?`);
  };
  for (const span of spans) {
    addFixed(line.slice(cursor, span.start));
    pattern += span.source;
    cursor = span.end;
  }
  addFixed(line.slice(cursor));

  if ((fixed.match(/\p{L}/gu)?.length ?? 0) < MIN_FIXED_LETTERS) return null;
  return `^${pattern}$`;
}

export function matchPattern(pattern: string, text: string): { amount: number; currency: string; merchant: string | null } | null {
  const line = flatten(text);
  let match: RegExpExecArray | null;
  try {
    match = new RegExp(pattern, 'i').exec(line);
  } catch {
    return null;
  }
  const raw = match?.groups?.amount;
  const found = findAmount(line);
  if (!raw || !found) return null;
  const amount = parseNumber(raw);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, currency: found.currency, merchant: match?.groups?.merchant?.trim() || null };
}

/** "VM-HDFCBK-S" and "AD-HDFCBK" are one sender; the prefix only names the telecom route. */
export function smsRuleKey(sender: string): string {
  return `sms:${sender.toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/-[A-Z]$/, '')}`;
}

export function accountLast4In(text: string): string | null {
  return /(?:a\/c|acct|account|card)(?:\s*(?:no\.?|number|ending(?:\s+with)?))?[\s:.]*[x*]*(\d{4})(?!\d)/i.exec(text)?.[1] ?? null;
}

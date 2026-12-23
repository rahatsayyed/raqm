// Pure and Node-runnable.
import type { TxRecord } from '../db/database';
import { currencySymbol, formatAmount } from '../utils/format';
import { homeCurrency } from '../utils/homeCurrency';

export const FX_RATES_SETTING = 'fx_rates';
/** Mirrored for the Kotlin widgets, which cannot convert themselves. */
export const FX_WIDGET_SETTING = 'fx_widget_amounts';

/** Home currency units for one unit of the keyed foreign currency. */
export type Rates = Record<string, number>;

export const fxKey = (currency: string | null | undefined): string => currencySymbol(currency);

export function parseRates(raw: string | null): Rates {
  try {
    const data: unknown = JSON.parse(raw ?? '{}');
    return Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        (e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0,
      ),
    );
  } catch {
    return {};
  }
}

const RUPEES = '(?:INR|Rs\\.?|₹)\\s*';
const EQUIVALENT = new RegExp(`\\bequiv(?:alent|\\.)?(?:\\s+(?:to|of|amount))?\\s*(?:is|:)?\\s*${RUPEES}([\\d,]+(?:\\.\\d+)?)`, 'i');
const RATE = new RegExp(`\\b(?:exchange|conversion|forex|fx)\\s+rate\\s*(?:of|is|:|@)?\\s*(?:${RUPEES})?(\\d+(?:\\.\\d+)?)`, 'i');

/** Rupee value stated in the message itself; only explicit wording, never a bare rupee figure. */
export function smsHomeAmount(sms: string | null, amount: number, home: string): number | null {
  if (!sms || currencySymbol(home) !== '₹') return null;
  const stated = sms.match(EQUIVALENT);
  if (stated) return Number(stated[1].replace(/,/g, '')) || null;
  const rate = sms.match(RATE);
  return rate && Number(rate[1]) > 0 ? amount * Number(rate[1]) : null;
}

type FxTx = Pick<TxRecord, 'amount' | 'currency' | 'rawSms'>;

export const isForeign = (tx: Pick<TxRecord, 'currency'>, home: string): boolean => fxKey(tx.currency) !== fxKey(home);

/** Null means no rate is known, so the amount must not enter any home total. */
export function homeValue(tx: FxTx, home: string, rates: Rates): number | null {
  if (!isForeign(tx, home)) return tx.amount;
  const rate = rates[fxKey(tx.currency)];
  const value = smsHomeAmount(tx.rawSms, tx.amount, home) ?? (rate ? tx.amount * rate : null);
  return value == null ? null : Math.round(value * 100) / 100;
}

export interface MoneyView {
  home: string;
  /** Every amount in the home currency; unconverted rows are left out. */
  rows: TxRecord[];
  unconverted: TxRecord[];
}

/** Safe to apply twice; untouched rows keep their identity. */
export function convertToHome(txs: TxRecord[], rates: Rates): MoneyView {
  const home = homeCurrency(txs);
  const rows: TxRecord[] = [];
  const unconverted: TxRecord[] = [];
  let changed = false;
  for (const tx of txs) {
    if (!isForeign(tx, home)) rows.push(tx);
    else {
      changed = true;
      const value = homeValue(tx, home, rates);
      if (value == null) unconverted.push(tx);
      else rows.push({ ...tx, amount: value, currency: home });
    }
  }
  return { home, rows: changed ? rows : txs, unconverted };
}

/** "spent $120 · €30, received $5" for rows without a rate; empty when there are none. */
export function unconvertedSummary(rows: TxRecord[]): string {
  const sums = { spent: new Map<string, number>(), received: new Map<string, number>() };
  for (const tx of rows) {
    if (tx.deletedAt != null || tx.linkSettled || tx.linkType === 'self_transfer' || tx.linkType === 'loan') continue;
    if (tx.type === 'BALANCE_UPDATE') continue;
    const side = tx.type === 'INCOME' || tx.type === 'CREDIT' ? sums.received : sums.spent;
    side.set(fxKey(tx.currency), (side.get(fxKey(tx.currency)) ?? 0) + tx.amount);
  }
  return Object.entries(sums)
    .filter(([, byCurrency]) => byCurrency.size > 0)
    .map(([label, byCurrency]) => `${label} ${[...byCurrency].map(([c, n]) => formatAmount(n, c)).join(' · ')}`)
    .join(', ');
}

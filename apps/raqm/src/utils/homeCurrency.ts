import { currencySymbol } from './format';

type CurrencyRow = { currency?: string; accountCurrency?: string | null };

const cache = new WeakMap<CurrencyRow[], string>();

/** The currency most rows are in, so one foreign row at the top cannot relabel every total. */
export function homeCurrency(txs: CurrencyRow[]): string {
  let home = cache.get(txs);
  if (home != null) return home;
  const counts = new Map<string, { code: string; count: number }>();
  for (const tx of txs) {
    const code = tx.accountCurrency ?? tx.currency ?? '₹';
    const symbol = currencySymbol(code);
    const entry = counts.get(symbol);
    if (entry) entry.count++;
    else counts.set(symbol, { code, count: 1 });
  }
  let best = { code: '₹', count: 0 };
  for (const entry of counts.values()) if (entry.count > best.count) best = entry;
  home = best.code;
  cache.set(txs, home);
  return home;
}

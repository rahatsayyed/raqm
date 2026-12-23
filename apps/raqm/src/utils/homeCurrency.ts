// The newest row may be a foreign spend, whose account currency is the one totals use
export function homeCurrency(txs: { currency?: string; accountCurrency?: string | null }[]): string {
  return txs[0]?.accountCurrency ?? txs[0]?.currency ?? '₹';
}

// Pure and Node-runnable.
export type LoanKind = 'lent' | 'borrowed' | 'received_back' | 'paid_back';

export interface LoanEntry {
  id: number;
  person: string;
  kind: LoanKind;
  amount: number;
  currency: string;
  date: number;
  txId: number | null;
  note: string | null;
}

export interface PersonBalance {
  key: string;
  person: string;
  currency: string;
  /** Positive: they owe you. Negative: you owe them. */
  balance: number;
  entries: LoanEntry[];
}

export const isMoneyOut = (kind: LoanKind): boolean => kind === 'lent' || kind === 'paid_back';

/** One balance per person and currency, open balances first; input is newest first. */
export function summarizeLoans(entries: LoanEntry[]): PersonBalance[] {
  const map = new Map<string, PersonBalance>();
  for (const e of entries) {
    const key = `${e.person.trim().toLowerCase()}|${e.currency}`;
    const row = map.get(key) ?? { key, person: e.person, currency: e.currency, balance: 0, entries: [] };
    row.balance = Math.round((row.balance + (isMoneyOut(e.kind) ? e.amount : -e.amount)) * 100) / 100;
    row.entries.push(e);
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => Number(b.balance !== 0) - Number(a.balance !== 0));
}

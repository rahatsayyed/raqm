export function accountKey(bankName: string, last4: string | null | undefined): string {
  return `${bankName}|${last4 ?? ''}`;
}

/** Stable: accounts missing from the saved order keep their incoming order, after the saved ones. */
export function sortByAccountOrder<T>(items: T[], keyOf: (item: T) => string, order: string[]): T[] {
  const rank = new Map(order.map((key, i) => [key, i]));
  return [...items].sort((a, b) => (rank.get(keyOf(a)) ?? order.length) - (rank.get(keyOf(b)) ?? order.length));
}

/** Renames or (with `to` null) removes a tag, merging case-insensitive duplicates. */
export function rewriteTags(tags: string[], from: string, to: string | null): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const next = tag.toLowerCase() === from.toLowerCase() ? to : tag;
    if (next != null && !out.some((t) => t.toLowerCase() === next.toLowerCase())) out.push(next);
  }
  return out;
}

/** Saved order first, then the rest by use. */
export function orderTags<T extends { name: string; count: number }>(tags: T[], order: string[]): T[] {
  const rank = new Map(order.map((name, i) => [name.toLowerCase(), i]));
  const at = (t: T) => rank.get(t.name.toLowerCase()) ?? order.length;
  return [...tags].sort((a, b) => at(a) - at(b) || b.count - a.count || a.name.localeCompare(b.name));
}

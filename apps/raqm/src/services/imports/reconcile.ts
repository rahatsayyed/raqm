import type { AxioRow } from './axioCsv';

export interface ReconciliationCandidate {
  id: number;
  amount: number;
  type: 'expense' | 'income';
  timestamp: number;
  categoryId: number | null;
  notes: string | null;
  tags: string[];
  last4: string | null;
  linkSettled: boolean;
}

export interface PlannedUpdate {
  txId: number;
  categoryId: number | null;
  subcategoryId: number | null;
  categoryRaw: string | null;
  notes: string | null;
  tags: string[];
  conflict: boolean;
  existingCategoryId: number | null;
  existingNotes: string | null;
  existingTags: string[];
  excluded: boolean;
  existingLinkSettled: boolean;
}

export interface PlannedInsert {
  amount: number;
  type: 'expense' | 'income';
  timestamp: number;
  merchant: string | null;
  bankName: string;
  categoryId: number | null;
  subcategoryId: number | null;
  categoryRaw: string | null;
  notes: string | null;
  tags: string[];
  last4: string | null;
  excluded: boolean;
}

export interface ReconciliationPlan {
  updates: PlannedUpdate[];
  inserts: PlannedInsert[];
  skippedRows: number;
  unmappedCategoryNames: string[];
}

function isSameCalendarDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

// Without an account number only the time can tell two same-amount payments apart
const UNKNOWN_ACCOUNT_WINDOW_MS = 5 * 60 * 1000;

function findBestMatch(row: AxioRow, candidates: ReconciliationCandidate[]): ReconciliationCandidate | null {
  let best: ReconciliationCandidate | null = null;
  let bestDelta = Infinity;
  for (const c of candidates) {
    if (row.last4 !== null && c.last4 !== row.last4) continue;
    if (c.amount !== row.amount) continue;
    if (c.type !== row.type) continue;
    if (!isSameCalendarDay(c.timestamp, row.timestamp)) continue;
    const delta = Math.abs(c.timestamp - row.timestamp);
    if (row.last4 === null && delta > UNKNOWN_ACCOUNT_WINDOW_MS) continue;
    if (delta < bestDelta) {
      best = c;
      bestDelta = delta;
    }
  }
  return best;
}

type CategoryRef = { id: number; name: string };

export function resolveCategoryId(categoryRaw: string | null, categories: CategoryRef[]): number | null {
  if (!categoryRaw) return null;
  // Axio prefixes its custom categories with an emoji
  const wanted = categoryRaw.replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
  const match = categories.find((c) => c.name.toLowerCase() === wanted);
  return match ? match.id : null;
}

/**
 * Whether an incoming (category/notes/tags) set conflicts with what a matched transaction
 * already has. Pure so it can be reused both when the plan is first built and again after
 * the user applies an unmapped-category override (which can change `newCategoryId` without
 * changing what the transaction already had).
 */
export function computeConflict(
  existingCategoryId: number | null,
  existingNotes: string | null,
  existingTags: string[],
  newCategoryId: number | null,
  newNotes: string | null,
  newTags: string[],
): boolean {
  return (
    (existingCategoryId !== null && newCategoryId !== null && existingCategoryId !== newCategoryId) ||
    (existingNotes !== null && existingNotes !== '' && existingNotes !== newNotes) ||
    (existingTags.length > 0 && JSON.stringify([...existingTags].sort()) !== JSON.stringify([...newTags].sort()))
  );
}

export function buildReconciliationPlan(
  rows: AxioRow[],
  candidates: ReconciliationCandidate[],
  categories: CategoryRef[],
): ReconciliationPlan {
  // Once a candidate is claimed by one row, it can't also match a different row —
  // otherwise two rows with identical amount/day/type could both "match" the same
  // existing transaction.
  const claimed = new Set<number>();
  const updates: PlannedUpdate[] = [];
  const inserts: PlannedInsert[] = [];
  const unmappedCategoryNames = new Set<string>();

  // Rows with an account number claim their match first
  const ordered = [...rows].sort((a, b) => Number(a.last4 === null) - Number(b.last4 === null));

  for (const row of ordered) {
    const categoryId = resolveCategoryId(row.categoryRaw, categories);
    if (row.categoryRaw && categoryId === null && row.categoryRaw !== 'UNKNOWN') unmappedCategoryNames.add(row.categoryRaw);

    const available = candidates.filter((c) => !claimed.has(c.id));
    const match = findBestMatch(row, available);

    if (match) {
      claimed.add(match.id);
      const conflict = computeConflict(match.categoryId, match.notes, match.tags, categoryId, row.note, row.tags);
      updates.push({
        txId: match.id,
        categoryId,
        subcategoryId: null,
        categoryRaw: row.categoryRaw,
        notes: row.note,
        tags: row.tags,
        conflict,
        existingCategoryId: match.categoryId,
        existingNotes: match.notes,
        existingTags: match.tags,
        excluded: row.excluded,
        existingLinkSettled: match.linkSettled,
      });
    } else {
      inserts.push({
        amount: row.amount,
        type: row.type,
        timestamp: row.timestamp,
        merchant: row.place,
        bankName: row.bankAbbrev,
        categoryId,
        subcategoryId: null,
        categoryRaw: row.categoryRaw,
        notes: row.note,
        tags: row.tags,
        last4: row.last4,
        excluded: row.excluded,
      });
    }
  }

  return {
    updates,
    inserts,
    skippedRows: 0,
    unmappedCategoryNames: [...unmappedCategoryNames],
  };
}

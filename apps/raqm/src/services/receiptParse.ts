export interface OcrLine {
  text: string;
  x: number;
  y: number;
  h: number;
}

export interface ParsedReceipt {
  amount: number | null;
  timestamp: number | null;
  merchant: string | null;
}

/** Joins OCR fragments on the same visual row, so "TOTAL" and its far-right price read together. */
export function toRows(lines: OcrLine[]): string[] {
  const rows: { mid: number; h: number; parts: OcrLine[] }[] = [];
  for (const line of [...lines].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    const mid = line.y + line.h / 2;
    const row = rows[rows.length - 1];
    if (row && Math.abs(mid - row.mid) < Math.min(row.h, line.h) * 0.6) row.parts.push(line);
    else rows.push({ mid, h: line.h, parts: [line] });
  }
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.text).join(' '));
}

const NUMBER = String.raw`(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?`;
const CURRENCY = String.raw`(?:₹|\brs\.?|\binr)\s*`;

// Strongest first: a later "Total" must not beat an earlier "Grand Total".
const TOTAL_LABELS = [
  /grand\s*total/i,
  /(net|amount|total)\s*(amount\s*)?payable|net\s*(amount|total)|bill\s*(amount|total)|you\s*pa(y|id)|amount\s*paid|to\s*pay/i,
  /total\s*(amount|amt|value)|invoice\s*(total|value)/i,
  /\btotal\b/i,
];
const NOT_TOTAL = /sub\s*-?\s*total|total\s*(qty|quantity|items?|pcs|savings?|saved|discount|tax|gst|cgst|sgst)|(savings?|discount|tax|gst)\s*total|you\s*saved/i;
const NOT_AMOUNT = /gstin|fssai|phone|\bph\b|mobile|\bmob\b|invoice\s*no|bill\s*no|order\s*(no|id)|\btxn\b|transaction\s*id|\butr\b|ref(erence)?\s*(no|id)|cash\s*(tendered|received)|tendered|change|balance/i;

function amountsIn(row: string, pattern: string): number[] {
  return [...row.matchAll(new RegExp(pattern, 'gi'))]
    .filter((m) => row[(m.index ?? 0) + m[0].length] !== '%')
    .map((m) => Number(m[1].replace(/,/g, '') + (m[2] ?? '')))
    .filter((n) => n > 0 && n < 10_000_000);
}

function findAmount(rows: string[]): number | null {
  for (const label of TOTAL_LABELS) {
    // Bottom-up: the payable figure sits below any section totals.
    for (let i = rows.length - 1; i >= 0; i--) {
      if (!label.test(rows[i]) || NOT_TOTAL.test(rows[i])) continue;
      let found = amountsIn(rows[i], NUMBER);
      if (!found.length && rows[i + 1] && !NOT_AMOUNT.test(rows[i + 1])) found = amountsIn(rows[i + 1], NUMBER);
      if (found.length) return found[found.length - 1];
    }
  }
  // No label: trust only numbers that look like money.
  const money = rows
    .filter((r) => !NOT_AMOUNT.test(r))
    .flatMap((r) => [
      ...amountsIn(r, CURRENCY + NUMBER),
      ...amountsIn(r, String.raw`(?<![\d.\-/])(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{2})(?![\d.\-/])`),
    ]);
  return money.length ? Math.max(...money) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*`;

const DATE_PATTERNS: [RegExp, (m: RegExpMatchArray) => [number, number, number]][] = [
  [/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/, (m) => [+m[1], +m[2], +m[3]]],
  // Indian receipts are day-first.
  [/(?<![\d.])(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})(?![\d.])/, (m) => [+m[3], +m[2], +m[1]]],
  [new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/]*${MONTH}[\s\-/,']*(20\d{2}|\d{2})\b`, 'i'), (m) => [+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]]],
  [new RegExp(String.raw`\b${MONTH}[\s\-.]*(\d{1,2})(?:st|nd|rd|th)?[\s,']+(20\d{2})\b`, 'i'), (m) => [+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]]],
];

function findDate(rows: string[], now: Date): number | null {
  const labelled = rows.filter((r) => /date|dt\b/i.test(r));
  for (const row of [...labelled, ...rows]) {
    for (const [pattern, pick] of DATE_PATTERNS) {
      const match = row.match(pattern);
      if (!match) continue;
      const [rawYear, month, day] = pick(match);
      const year = rawYear < 100 ? 2000 + rawYear : rawYear;
      const date = new Date(year, month - 1, day, 12);
      if (date.getMonth() !== month - 1 || date.getDate() !== day) continue;
      if (date.toDateString() === now.toDateString()) return now.getTime();
      if (date > now || year < now.getFullYear() - 5) continue;
      return date.getTime();
    }
  }
  return null;
}

const NOT_MERCHANT = /invoice|receipt|bill\b|welcome|thank|gstin|fssai|phone|\bph\b|mobile|\bmob\b|date|time|cash\s*memo|original|duplicate|copy|www\.|http|@|\b(road|rd|street|nagar|floor|shop\s*no|near|opp|dist|pin)\b|\d{6}|payment|successful|completed|total|amount|₹|\brs\.?\s*\d|\binr\b/i;

function titleCase(text: string): string {
  if (text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/(^|[\s(&-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

function findMerchant(rows: string[]): string | null {
  // UPI screenshots name the payee explicitly.
  for (let i = 0; i < rows.length; i++) {
    const paid = rows[i].match(/^\s*(?:paid to|to:)\s*(.*)$/i);
    if (!paid) continue;
    const name = (paid[1] || rows[i + 1] || '').trim();
    if (/[a-z]{3}/i.test(name)) return titleCase(name);
  }
  const header = rows.slice(0, 6).find((r) => /[a-z]{3}/i.test(r) && !NOT_MERCHANT.test(r));
  if (!header) return null;
  const clean = header.replace(/^[^a-z0-9]+|[^a-z0-9.)]+$/gi, '').trim();
  return clean ? titleCase(clean).slice(0, 60) : null;
}

export function parseReceipt(rows: string[], now: Date = new Date()): ParsedReceipt {
  return { amount: findAmount(rows), timestamp: findDate(rows, now), merchant: findMerchant(rows) };
}

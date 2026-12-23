export interface ScannedRow {
  bankName: string;
  amount: number;
  timestamp: number;
  rawSms: string | null;
}

export interface InboxSms {
  body: string;
  timestamp: number;
}

// Live SMS rows carry the SMS-centre time while the inbox reports receive time
export const SCAN_MATCH_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
// Older live capture stored one part of a long SMS
const MIN_FRAGMENT = 60;

/** Messages with no stored row for their text; each row accounts for one message, nearest first. */
export function dropScannedMessages<T extends InboxSms>(messages: T[], rows: ScannedRow[]): T[] {
  const sorted = rows.filter((r) => r.rawSms).sort((a, b) => a.timestamp - b.timestamp);
  const pairs: { message: number; row: number; partial: number; distance: number }[] = [];
  messages.forEach((m, i) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid].timestamp < m.timestamp - SCAN_MATCH_WINDOW_MS) lo = mid + 1;
      else hi = mid;
    }
    for (let j = lo; j < sorted.length && sorted[j].timestamp <= m.timestamp + SCAN_MATCH_WINDOW_MS; j++) {
      const raw = sorted[j].rawSms as string;
      const exact = raw === m.body;
      if (!exact && !(raw.length >= MIN_FRAGMENT && m.body.includes(raw))) continue;
      pairs.push({ message: i, row: j, partial: exact ? 0 : 1, distance: Math.abs(sorted[j].timestamp - m.timestamp) });
    }
  });
  pairs.sort((a, b) => a.partial - b.partial || a.distance - b.distance);
  const takenRows = new Set<number>();
  const takenMessages = new Set<number>();
  for (const p of pairs) {
    if (takenRows.has(p.row) || takenMessages.has(p.message)) continue;
    takenRows.add(p.row);
    takenMessages.add(p.message);
  }
  return messages.filter((_, i) => !takenMessages.has(i));
}

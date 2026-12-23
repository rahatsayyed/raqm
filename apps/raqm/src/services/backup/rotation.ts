// Pure and Node-runnable.
const AUTO_NAME = /raqm-auto-(\d{14})[^/]*\.raqm$/;
export const KEEP_BACKUPS = 3;

export const autoBackupName = (now: number) => `raqm-auto-${new Date(now).toISOString().slice(0, 19).replace(/[-:T]/g, '')}.raqm`;

/** Uris of our own scheduled backups beyond the newest few; anything else in the folder is left alone. */
export function staleBackups(uris: string[], keep = KEEP_BACKUPS): string[] {
  return uris
    .map((uri) => ({ uri, stamp: AUTO_NAME.exec(decodeURIComponent(uri))?.[1] }))
    .filter((f): f is { uri: string; stamp: string } => f.stamp != null)
    .sort((a, b) => b.stamp.localeCompare(a.stamp))
    .slice(keep)
    .map((f) => f.uri);
}

export const isDue = (lastRunAt: number | null, everyDays: number, now: number) =>
  lastRunAt == null || lastRunAt > now || now - lastRunAt >= everyDays * 24 * 60 * 60 * 1000;

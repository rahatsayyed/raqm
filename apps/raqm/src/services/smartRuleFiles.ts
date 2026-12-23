import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getCategories, getSmartRules, saveSmartRule } from '../db/database';
import { cleanupOldExports } from '../utils/cacheCleanup';
import { exportRules, parseRulesFile } from './smartRules';

export async function shareRules(): Promise<void> {
  const [rules, categories] = await Promise.all([getSmartRules(), getCategories()]);
  cleanupOldExports('raqm-rules-', 24 * 60 * 60 * 1000);
  const file = new File(Paths.cache, `raqm-rules-${Date.now()}.json`);
  file.write(exportRules(rules, categories));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save Raqm rules' });
}

/** Adds the file's rules, leaving out ones already saved; null when the picker is cancelled. */
export async function importRules(): Promise<{ added: number; skipped: number } | null> {
  const pick = await File.pickFileAsync({ mimeTypes: '*/*' });
  if (pick.canceled || !pick.result) return null;
  const [existing, categories] = await Promise.all([getSmartRules(), getCategories()]);
  const parsed = parseRulesFile(await pick.result.text(), categories);
  const signature = (r: { name: string; match: string; conditions: unknown; actions: unknown }) =>
    JSON.stringify([r.name, r.match, r.conditions, r.actions]);
  const seen = new Set(existing.map(signature));
  let added = 0;
  for (const rule of parsed.rules) {
    if (seen.has(signature(rule))) continue;
    seen.add(signature(rule));
    await saveSmartRule(null, rule);
    added++;
  }
  return { added, skipped: parsed.skipped };
}

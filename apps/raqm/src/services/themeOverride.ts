import { Appearance } from 'react-native';
import { getSetting, setSetting } from '../db/database';

export async function loadThemeOverride(): Promise<void> {
  const saved = await getSetting('theme_override');
  if (saved === 'light' || saved === 'dark') Appearance.setColorScheme(saved);
}

export async function saveThemeOverride(scheme: 'light' | 'dark'): Promise<void> {
  Appearance.setColorScheme(scheme);
  await setSetting('theme_override', scheme);
}

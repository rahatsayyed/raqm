import {
  BankParserFactory,
  BUILT_IN_NOTIFICATION_APPS,
  type ParsedTransaction,
} from '@rahatsayyed/bank-sms-parser';

interface BankApp {
  appName: string;
  /** Parser bank names tried on this app's notifications; empty means suggestions only. */
  parsers: string[];
}

// Package ids from PennyWise's notification config
const BANK_APPS: Record<string, BankApp> = {
  'finansbank.enpara': { appName: 'Enpara', parsers: ['Enpara'] },
  'com.enparabank.retail': { appName: 'Enpara', parsers: ['Enpara'] },
  'com.chase.intl': { appName: 'Chase UK', parsers: ['Chase UK'] },
  'com.avuscapital.trading212': { appName: 'Trading 212', parsers: ['Trading 212'] },
  'com.huntington.m': { appName: 'Huntington Bank', parsers: ['Huntington Bank'] },
  'com.avanza.ambitwizfbl': { appName: 'Faysal Bank', parsers: ['Faysal Bank'] },
  'indwin.c3.shareapp': { appName: 'Slice App', parsers: ['Slice'] },
  // No Dubai First parser exists yet
  'com.bankfab.pbg.ae.dubaifirst': { appName: 'Dubai First', parsers: [] },
};

const BUILT_IN = new Map(BUILT_IN_NOTIFICATION_APPS.map((a) => [a.packageName, a.appName]));

export const SUPPORTED_PACKAGES = new Set([...BUILT_IN.keys(), ...Object.keys(BANK_APPS)]);
export const PARSED_PACKAGES = new Set(
  [...SUPPORTED_PACKAGES].filter((p) => BUILT_IN.has(p) || BANK_APPS[p].parsers.length > 0),
);

export function appNameFor(packageName: string): string | null {
  return BUILT_IN.get(packageName) ?? BANK_APPS[packageName]?.appName ?? null;
}

/** Only known packages are parsed: SMS parsers match senders by substring, which package names can hit. */
export function parseAppNotification(packageName: string, text: string, timestamp: number): ParsedTransaction | null {
  if (BUILT_IN.has(packageName)) {
    const tx = BankParserFactory.parse(text, packageName, timestamp);
    if (tx) return tx;
  }
  for (const name of BANK_APPS[packageName]?.parsers ?? []) {
    const tx = BankParserFactory.getParserByName(name)?.parse(text, name, timestamp);
    if (tx) return { ...tx, sender: packageName };
  }
  return null;
}

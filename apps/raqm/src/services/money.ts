import { getSetting, loadTxRecords, setSetting, type TxRecord } from '../db/database';
import { convertToHome, FX_RATES_SETTING, FX_WIDGET_SETTING, isForeign, parseRates, type MoneyView, type Rates } from './fx';

export async function getFxRates(): Promise<Rates> {
  return parseRates(await getSetting(FX_RATES_SETTING));
}

export async function setFxRates(rates: Rates): Promise<void> {
  await setSetting(FX_RATES_SETTING, JSON.stringify(rates));
}

export async function toMoneyView(txs?: TxRecord[]): Promise<MoneyView> {
  return convertToHome(txs ?? (await loadTxRecords()), await getFxRates());
}

let lastMirrored: string | null = null;

export async function mirrorForWidgets(txs: TxRecord[], view: MoneyView): Promise<void> {
  const converted = new Map(view.rows.map((t) => [t.id, t.amount]));
  const values: Record<number, number | null> = {};
  for (const tx of txs) if (isForeign(tx, view.home)) values[tx.id] = converted.get(tx.id) ?? null;
  const next = JSON.stringify({ home: view.home, values });
  if (next === lastMirrored) return;
  await setSetting(FX_WIDGET_SETTING, next);
  lastMirrored = next;
}

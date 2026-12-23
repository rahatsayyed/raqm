import { getReminders, getReminder, payBill, deleteReminder } from '../db/database';
import { useTxStore } from '../store/txStore';
import { runExclusive } from './rescan';
import { runAlertChecks } from './alerts';
import { syncCardDueReminders } from './cardDueReminders';
import { logEvent } from './logger';

const MAX_CATCH_UP = 24;

/** Adds cash entries for auto-add bills that have fallen due since the app was last open. */
export function runAutoAddBills(): Promise<number> {
  return runExclusive(async () => {
    let added = 0;
    const now = Date.now();
    for (const bill of await getReminders()) {
      let current = bill;
      for (let i = 0; i < MAX_CATCH_UP; i++) {
        if (!current.autoAdd || current.paused || current.endedAt != null || current.dueDate > now) break;
        const paid = await payBill(current.id, current.dueDate, { amount: current.amount, createCash: true });
        if (paid) added++;
        const next = await getReminder(current.id);
        if (!next || (!paid && next.dueDate === current.dueDate)) break;
        current = next;
      }
    }
    if (added > 0) {
      await useTxStore.getState().refresh();
      runAlertChecks(useTxStore.getState().txs);
      logEvent('bills.autoAdded', String(added));
    }
    return added;
  });
}

/** Serialized because it opens its own transaction. */
export const removeBill = (id: number): Promise<void> => runExclusive(() => deleteReminder(id));

/** Marks the current occurrence paid, serialized with scans so no two transactions overlap. */
export async function markBillPaid(
  id: number,
  dueDate: number,
  payment: { txId?: number | null; amount: number; createCash?: boolean },
): Promise<boolean> {
  const paid = await runExclusive(() => payBill(id, dueDate, payment));
  if (paid) {
    await useTxStore.getState().refresh();
    if (payment.createCash) runAlertChecks(useTxStore.getState().txs);
    syncCardDueReminders();
  }
  return paid;
}

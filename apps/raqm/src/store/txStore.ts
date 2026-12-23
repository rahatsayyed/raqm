import { create } from 'zustand';
import type { ParsedTransaction } from '@rahatsayyed/bank-sms-parser';
import {
  loadTxRecords,
  insertTx,
  insertParsedTx,
  updateTx,
  softDeleteTx,
  restoreTx,
  seedDefaults,
  getAccounts,
  type TxRecord,
  type NewTxInput,
  type TxPatch,
  type TxSource,
} from '../db/database';
import { getCurrentCoords } from '../services/location';
import { isDuplicateSms } from '../services/txIntelligence';
import { runAlertChecks } from '../services/alerts';
import { mirrorForWidgets, toMoneyView } from '../services/money';
import { refreshWidgets } from '../../modules/sms-reader/src/SmsReaderModule';

async function loadAccountLabels(): Promise<Map<string, string>> {
  const accounts = await getAccounts();
  const map = new Map<string, string>();
  for (const a of accounts) {
    if (a.nickname) map.set(`${a.bankName}|${a.last4 ?? ''}`, a.nickname);
  }
  return map;
}

interface TxStore {
  txs: TxRecord[];
  /** Same rows with foreign amounts converted; use these for every sum. */
  moneyTxs: TxRecord[];
  /** Foreign rows with no rate, shown apart from totals. */
  unconverted: TxRecord[];
  ready: boolean;
  /** bankName+last4 -> account alias, kept in sync with txs so every screen shows the same label. */
  accountLabels: Map<string, string>;
  load: () => Promise<void>;
  refresh: () => Promise<void>;
  add: (input: NewTxInput) => Promise<number>;
  addParsed: (tx: ParsedTransaction) => Promise<void>;
  addParsedWithLocation: (tx: ParsedTransaction, source?: TxSource, onMerged?: () => void) => Promise<number | null>;
  update: (id: number, patch: TxPatch) => Promise<void>;
  remove: (id: number) => Promise<void>;
  restore: (id: number) => Promise<void>;
}

export const useTxStore = create<TxStore>((set, get) => ({
  txs: [],
  moneyTxs: [],
  unconverted: [],
  ready: false,
  accountLabels: new Map(),

  load: async () => {
    await seedDefaults();
    const [txs, accountLabels] = await Promise.all([loadTxRecords(), loadAccountLabels()]);
    const view = await toMoneyView(txs);
    set({ txs, moneyTxs: view.rows, unconverted: view.unconverted, accountLabels, ready: true });
    await mirrorForWidgets(txs, view).catch(() => {});
  },

  refresh: async () => {
    const [txs, accountLabels] = await Promise.all([loadTxRecords(), loadAccountLabels()]);
    const view = await toMoneyView(txs);
    set({ txs, moneyTxs: view.rows, unconverted: view.unconverted, accountLabels });
    await mirrorForWidgets(txs, view).catch(() => {});
    // Every insert/update/restore path funnels through here, so this one call covers them
    // all. Fire-and-forget on purpose: widget refresh must never delay or break the caller,
    // which on the live-SMS path is racing to post a notification.
    refreshWidgets().catch(() => {});
  },

  add: async (input) => {
    const id = await insertTx(input);
    await get().refresh();
    // Pass the array refresh() just loaded — checkBudgetAlerts would otherwise re-scan the
    // whole transactions table a second time on every single insert, right when the
    // notification-posting path needs its own quick DB read (see budgets.ts for why this
    // used to delay notifications on the live SMS/notification path).
    runAlertChecks(get().txs);
    return id;
  },

  addParsed: async (tx) => {
    await insertParsedTx(tx);
    await get().refresh();
    // Pass the array refresh() just loaded — checkBudgetAlerts would otherwise re-scan the
    // whole transactions table a second time on every single insert, right when the
    // notification-posting path needs its own quick DB read (see budgets.ts for why this
    // used to delay notifications on the live SMS/notification path).
    runAlertChecks(get().txs);
  },

  addParsedWithLocation: async (tx, source = 'sms', onMerged) => {
    const state = get();
    const last = state.txs[0]
      ? {
          amount: state.txs[0].amount,
          sender: state.txs[0].bankName,
          timestamp: state.txs[0].timestamp,
          reference: state.txs[0].reference,
          type: state.txs[0].type,
          body: state.txs[0].rawSms,
        }
      : null;

    // App reposts are filtered natively; two identical app payments are both real
    if (source !== 'notification' && isDuplicateSms(last, { amount: tx.amount, sender: tx.bankName, timestamp: tx.timestamp, reference: tx.reference, type: tx.type, body: tx.smsBody })) {
      return null;
    }

    const result = await insertParsedTx(tx, source);
    if (result === null) return null; // reference-based duplicate, or a hidden account — see insertParsedTx
    const { id, merged } = result;

    await get().refresh();
    // Pass the array refresh() just loaded — checkBudgetAlerts would otherwise re-scan the
    // whole transactions table a second time on every single insert, right when the
    // notification-posting path needs its own quick DB read (see budgets.ts for why this
    // used to delay notifications on the live SMS/notification path).
    runAlertChecks(get().txs);

    if (merged) {
      // Cross-source merge: an existing row (from the other ingestion source) was updated
      // in place rather than a new one inserted. The DB did change, so we still refresh
      // above, but this is not a fresh transaction — return null (like a true duplicate) so
      // callers (processIncomingSms/processIncomingNotification) skip posting a duplicate
      // notification and skip self-transfer pairing.
      onMerged?.();
      return null;
    }

    // Location capture is best-effort and can hang for several seconds when GPS/location
    // services are unavailable (getCurrentPositionAsync's fallback timeout) — never let it
    // block returning the tx id, since the caller uses that to show the toast/notification
    // immediately. Patch the coordinate in and refresh again once it resolves, in the
    // background.
    getCurrentCoords()
      .then((coords) => (coords ? updateTx(id, { lat: coords.lat, lng: coords.lng }).then(() => get().refresh()) : undefined))
      .catch(() => {});

    return id;
  },

  update: async (id, patch) => {
    await updateTx(id, patch);
    await get().refresh();
    // Pass the array refresh() just loaded — checkBudgetAlerts would otherwise re-scan the
    // whole transactions table a second time on every single insert, right when the
    // notification-posting path needs its own quick DB read (see budgets.ts for why this
    // used to delay notifications on the live SMS/notification path).
    runAlertChecks(get().txs);
  },

  remove: async (id) => {
    const wasTransfer = get().txs.find((t) => t.id === id)?.linkType === 'self_transfer';
    await softDeleteTx(id);
    const keep = (t: TxRecord) => t.id !== id;
    set((s) => ({ txs: s.txs.filter(keep), moneyTxs: s.moneyTxs.filter(keep), unconverted: s.unconverted.filter(keep) }));
    // Deleting one side of a transfer changes the other side too
    if (wasTransfer) return get().refresh();
    // remove() prunes in place rather than calling refresh(), so it needs its own nudge —
    // otherwise a deleted transaction lingers in the Recent Transactions widget for up to
    // 30 minutes.
    refreshWidgets().catch(() => {});
  },

  restore: async (id) => {
    await restoreTx(id);
    await get().refresh();
  },
}));

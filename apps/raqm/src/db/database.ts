import { isUsableReference } from '../services/txIntelligenceCore';
import { payeeTokens, payeesMatch, sameCurrency } from '../services/paymentMatch';
import { isTransactionLike, type Direction } from '../services/notificationText';
import * as SQLite from 'expo-sqlite';
import { orderTags, rewriteTags } from '../utils/tags';
import type { ScannedRow } from '../services/scanIdentity';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import type { ParsedTransaction } from '@rahatsayyed/bank-sms-parser';
import type { ReconciliationCandidate, PlannedUpdate, PlannedInsert } from '../services/imports/reconcile';
import type { GpayPdfRow } from '../services/imports/gpayPdf';
import { planImport, smsMatchesImport, type ExistingRow, type ImportRow } from '../services/imports/statementCore';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import type { BackupCell, BackupTables, DbSchema } from '../services/backup/codec';
import { accountKey, sortByAccountOrder } from '../utils/accountOrder';
import { nextDueDate, resumeDueDate, type BillFrequency } from '../services/billMath';
import { getDayBounds } from '../utils/period';
import { isMoneyOut, type LoanEntry, type LoanKind } from '../services/loanMath';
import { evaluateRules, type RuleAction, type RuleTarget, type SmartRule } from '../services/smartRules';


// Older manual credit-to-expense links were never netted
async function markManualRefunds(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.runAsync(
    `UPDATE transactions SET link_type = 'refund'
     WHERE link_type = 'manual' AND type = 'INCOME'
       AND link_partner_id IN (SELECT e.id FROM transactions e WHERE e.type = 'EXPENSE' AND e.amount >= transactions.amount)`,
  );
  await database.runAsync(
    `UPDATE transactions SET link_type = 'refund'
     WHERE link_type = 'manual' AND type = 'EXPENSE'
       AND link_partner_id IN (SELECT id FROM transactions WHERE link_type = 'refund')`,
  );
}

// Built-ins are looked up by their original name, even after a rename
async function keyDefaultCategories(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.runAsync(`UPDATE categories SET default_key = name WHERE is_custom = 0 AND default_key IS NULL`);
}

async function runMigrations(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.runAsync(
    `CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER NOT NULL)`,
  );
  const row = await database.getFirstAsync<{ v: number | null }>(
    `SELECT MAX(version) as v FROM schema_migrations`,
  );
  const current = row?.v ?? 0;

  if (current < 1) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          amount REAL NOT NULL,
          type TEXT NOT NULL,
          merchant TEXT,
          bankName TEXT NOT NULL,
          accountLast4 TEXT,
          timestamp INTEGER NOT NULL,
          balance REAL,
          currency TEXT NOT NULL DEFAULT '₹',
          isFromCard INTEGER NOT NULL DEFAULT 0
        )
      `);
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_transactions_timestamp ON transactions(timestamp DESC)`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (1)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 2) {
    await database.runAsync(`BEGIN`);
    try {
      // New columns on transactions
      const newCols: [string, string][] = [
        ['category_id', 'INTEGER'],
        ['subcategory_id', 'INTEGER'],
        ['notes', 'TEXT'],
        ['tags', 'TEXT'],
        ['raw_sms', 'TEXT'],
        ['lat', 'REAL'],
        ['lng', 'REAL'],
        ['deleted_at', 'INTEGER'],
        ['recurring', 'INTEGER DEFAULT 0'],
        ['is_manual', 'INTEGER DEFAULT 0'],
        ['link_type', 'TEXT'],
        ['link_partner_id', 'INTEGER'],
        ['link_settled', 'INTEGER DEFAULT 0'],
        ['is_split_child', 'INTEGER DEFAULT 0'],
        ['split_parent_id', 'INTEGER'],
        ['group_id', 'INTEGER'],
      ];
      for (const [col, type] of newCols) {
        try {
          await database.runAsync(
            `ALTER TABLE transactions ADD COLUMN ${col} ${type}`,
          );
        } catch {
          // column already exists — safe to ignore
        }
      }

      // Categories
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          emoji TEXT NOT NULL DEFAULT '💰',
          is_custom INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS subcategories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category_id INTEGER NOT NULL REFERENCES categories(id),
          name TEXT NOT NULL,
          is_custom INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS category_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          merchant_pattern TEXT NOT NULL,
          category_id INTEGER NOT NULL REFERENCES categories(id),
          subcategory_id INTEGER
        )
      `);

      // Transaction groups
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS transaction_groups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);

      // Accounts
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bank_name TEXT NOT NULL,
          last4 TEXT,
          is_card INTEGER NOT NULL DEFAULT 0,
          is_manual INTEGER NOT NULL DEFAULT 0,
          nickname TEXT,
          credit_limit REAL,
          due_date TEXT,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);

      // Budgets
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS budgets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category_id INTEGER NOT NULL REFERENCES categories(id),
          amount REAL NOT NULL,
          period_type TEXT NOT NULL DEFAULT 'monthly',
          rollover INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);

      // Grocery
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS grocery_lists (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          budget_cap REAL,
          completed_at INTEGER,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS grocery_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          list_id INTEGER NOT NULL REFERENCES grocery_lists(id),
          name TEXT NOT NULL,
          price REAL,
          checked_at INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);

      // App settings
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);

      await database.runAsync(`INSERT INTO schema_migrations VALUES (2)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 3) {
    await database.runAsync(`BEGIN`);
    try {
      try {
        await database.runAsync(`ALTER TABLE grocery_lists ADD COLUMN linked_tx_id INTEGER`);
      } catch {
        // column already exists — safe to ignore
      }
      await database.runAsync(`INSERT INTO schema_migrations VALUES (3)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 4) {
    await database.runAsync(`BEGIN`);
    try {
      try {
        // Remembers the pre-toggle type when a transaction is marked "doesn't
        // count toward totals" (type flipped to BALANCE_UPDATE), so re-enabling
        // restores the original type instead of guessing EXPENSE for everything.
        await database.runAsync(`ALTER TABLE transactions ADD COLUMN original_type TEXT`);
      } catch {
        // column already exists — safe to ignore
      }
      await database.runAsync(`INSERT INTO schema_migrations VALUES (4)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 5) {
    await database.runAsync(`BEGIN`);
    try {
      try {
        // The parser already extracts a bank reference/UTR number
        // (ParsedTransaction.reference) — this column persists it so the
        // Transaction Detail screen can show it instead of fabricating one.
        await database.runAsync(`ALTER TABLE transactions ADD COLUMN reference TEXT`);
      } catch {
        // column already exists — safe to ignore
      }
      await database.runAsync(`INSERT INTO schema_migrations VALUES (5)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 6) {
    await database.runAsync(`BEGIN`);
    try {
      // Manually-added dues (rent, EMIs, anything not detected from SMS as a
      // recurring merchant) — surfaced alongside detected recurring charges on
      // the Dues & Reminders section.
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS reminders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          amount REAL NOT NULL,
          due_date INTEGER NOT NULL,
          currency TEXT,
          created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
        )
      `);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (6)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 7) {
    await database.runAsync(`BEGIN`);
    try {
      // Persisted running balance per account, kept in sync as transactions with a
      // parsed balance arrive — see updateAccountBalanceFromTx.
      await database.runAsync(`ALTER TABLE accounts ADD COLUMN balance REAL`);
      await database.runAsync(`ALTER TABLE accounts ADD COLUMN balance_updated_at INTEGER`);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (7)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 8) {
    await database.runAsync(`BEGIN`);
    try {
      // Category picker was showing the exact same expense-flavored list (Groceries,
      // Transport, ...) for income/credit transactions too. 'direction' tags each
      // category so the picker can filter to what's relevant; 'both' categories (Gifts,
      // Investments, Other) show up regardless of the transaction's direction.
      await database.runAsync(`ALTER TABLE categories ADD COLUMN direction TEXT NOT NULL DEFAULT 'expense'`);

      // Only backfill for an install that was already seeded under the old flat category
      // list — a brand-new install (categories table still empty at this point) gets the
      // full new set from DEFAULT_CATEGORIES via seedDefaults() instead. Inserting here
      // unconditionally would make seedDefaults() see a non-zero count and skip its own
      // seeding, leaving a fresh install with only these rows and none of the rest.
      const catCountRow = await database.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM categories`,
      );
      if ((catCountRow?.count ?? 0) > 0) {
        await database.runAsync(`UPDATE categories SET direction = 'income' WHERE name = 'Salary'`);
        await database.runAsync(`UPDATE categories SET direction = 'both' WHERE name IN ('Gifts', 'Investments', 'Other')`);
        await database.runAsync(`UPDATE categories SET name = 'Food & Drinks' WHERE name = 'Food & Dining'`);
        await database.runAsync(`UPDATE categories SET name = 'Bills' WHERE name = 'Bills & Utilities'`);

        for (const [name, emoji, direction] of NEW_V8_CATEGORIES) {
          const existing = await database.getFirstAsync<{ id: number }>(
            `SELECT id FROM categories WHERE name = ?`,
            name,
          );
          if (!existing) {
            await database.runAsync(
              `INSERT INTO categories (name, emoji, is_custom, direction) VALUES (?, ?, 0, ?)`,
              name,
              emoji,
              direction,
            );
          }
        }
      }

      await database.runAsync(`INSERT INTO schema_migrations VALUES (8)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 9) {
    await database.runAsync(`BEGIN`);
    try {
      // Nullable timestamp (not a boolean), matching the deleted_at idiom already used on
      // transactions — lets a hidden account remember when it was hidden.
      await database.runAsync(`ALTER TABLE accounts ADD COLUMN hidden_at INTEGER`);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (9)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 10) {
    await database.runAsync(`BEGIN`);
    try {
      // "Not an expense" used to be represented by flipping type to BALANCE_UPDATE (stashing
      // the real type in original_type) — a second, separate mechanism from link_settled,
      // which countsTowardTotals() actually checks and which the "Not An Expense" notification
      // action already used. The two never agreed, so TransactionDetailScreen's toggle and the
      // notification action silently diverged. Standardizing on link_settled as the one
      // "excluded from totals" flag: migrate any row previously toggled off via the old
      // mechanism (recognizable by having original_type set — genuine balance-correction stub
      // rows from the balance-mismatch flow never set it) back to its real type, marked settled.
      await database.runAsync(
        `UPDATE transactions SET type = original_type, link_settled = 1, original_type = NULL
         WHERE type = 'balance_update' AND original_type IS NOT NULL`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (10)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 11) {
    await database.runAsync(`BEGIN`);
    try {
      // Speeds up the merchant majority-vote categorization lookup (categorizeParsedTx),
      // which groups this merchant's transactions by category_id — cheap even without the
      // index at real-world per-merchant row counts, but keeps it cheap during full rescans.
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_transactions_merchant ON transactions(merchant)`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (11)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 12) {
    await database.runAsync(`BEGIN`);
    try {
      // Second ingestion source: bank/UPI app notifications (opt-in). DEFAULT 'sms' means
      // every pre-existing row is correctly labelled with no backfill pass, and every
      // insert path that doesn't know about sources keeps producing 'sms' rows.
      await database.runAsync(
        `ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'sms'`,
      );
      // The cross-source duplicate check (findCrossSourceDuplicate) filters by
      // source + amount inside a ±2 min timestamp window on every single insert —
      // keep that a range scan, not a full-table scan, at 5k+ rows.
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_transactions_source_amount ON transactions(source, amount)`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (12)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 13) {
    await database.runAsync(`BEGIN`);
    try {
      // Split with Friends: circles (saved friend lists), splits, and participants.
      // No deleted_at here — this codebase's soft-delete convention is specific to
      // `transactions`; every other entity table (grocery_lists, grocery_items,
      // budgets, reminders) hard-deletes, and these follow that closer precedent.
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS split_circles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`,
      );
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS split_circle_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          circle_id INTEGER NOT NULL REFERENCES split_circles(id),
          name TEXT NOT NULL,
          phone_number TEXT,
          created_at INTEGER NOT NULL
        )`,
      );
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_split_circle_members_circle_id
         ON split_circle_members(circle_id)`,
      );
      // status: 'open' | 'settled'. source_tx_id is set when a split is created via
      // the "Split with Friends" action on an existing transaction (added in a later
      // plan); creator_upi_id is a snapshot of the user's Settings UPI ID at creation
      // time, so a later change to that setting doesn't rewrite links already shared.
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS splits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          total_amount REAL NOT NULL,
          source_tx_id INTEGER REFERENCES transactions(id),
          creator_upi_id TEXT,
          status TEXT NOT NULL DEFAULT 'open',
          created_at INTEGER NOT NULL
        )`,
      );
      // status: 'unpaid' | 'attention' | 'settled'. 'attention' means the payment-match
      // detection job (a later plan) found a plausible matching incoming transaction
      // that needs the user's confirmation — it is never set to 'settled' automatically.
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS split_participants (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          split_id INTEGER NOT NULL REFERENCES splits(id),
          name TEXT NOT NULL,
          phone_number TEXT,
          share_amount REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'unpaid',
          matched_tx_id INTEGER REFERENCES transactions(id),
          created_at INTEGER NOT NULL
        )`,
      );
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_split_participants_split_id
         ON split_participants(split_id)`,
      );
      // The payment-match job (a later plan) scans unpaid participants by status —
      // keep that an index lookup, not a full-table scan, matching CLAUDE.md's
      // amount-bucketed / ~O(n) requirement for detection jobs.
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_split_participants_status
         ON split_participants(status)`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (13)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 14) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `ALTER TABLE split_participants ADD COLUMN last_reminded_at INTEGER`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (14)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 15) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`ALTER TABLE splits ADD COLUMN description TEXT`);
      await database.runAsync(
        `ALTER TABLE splits ADD COLUMN auto_remind_enabled INTEGER NOT NULL DEFAULT 0`,
      );
      await database.runAsync(`ALTER TABLE splits ADD COLUMN remind_interval_days INTEGER`);
      await database.runAsync(
        `ALTER TABLE split_participants ADD COLUMN is_self INTEGER NOT NULL DEFAULT 0`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (15)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 16) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS word_match_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          pattern TEXT NOT NULL,
          category_id INTEGER NOT NULL REFERENCES categories(id),
          subcategory_id INTEGER,
          priority INTEGER NOT NULL
        )
      `);
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS amount_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL CHECK (kind IN ('mask', 'transfer')),
          threshold REAL NOT NULL,
          direction TEXT CHECK (direction IN ('above', 'below')),
          scope TEXT CHECK (scope IN ('everywhere', 'list_widgets'))
        )
      `);
      await database.runAsync(`
        CREATE TABLE IF NOT EXISTS merchant_privacy_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          merchant_pattern TEXT NOT NULL,
          hide INTEGER NOT NULL DEFAULT 0,
          exclude_from_budget INTEGER NOT NULL DEFAULT 0
        )
      `);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (16)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 17) {
    await database.runAsync(`BEGIN`);
    try {
      try {
        await database.runAsync(`ALTER TABLE budgets ADD COLUMN custom_days INTEGER`);
      } catch {
        // column already exists — safe to ignore
      }
      await database.runAsync(`INSERT INTO schema_migrations VALUES (17)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  // Per-budget periodType/customDays are replaced by one app-wide cycle (see cycle_mode/
  // cycle_days/cycle_anchor in app_settings, read via src/services/cycle.ts). The columns
  // stay in place (unread from here on) rather than a risky SQLite column-drop rebuild.
  // Best-effort one-time carry-forward: an existing 'custom' budget wins over a 'weekly'
  // one (more specific), so a user who had already set a real cadence doesn't silently
  // fall back to calendar-month.
  if (current < 18) {
    await database.runAsync(`BEGIN`);
    try {
      const existingCycleMode = await database.getFirstAsync<{ value: string }>(
        `SELECT value FROM app_settings WHERE key = 'cycle_mode'`,
      );
      if (!existingCycleMode) {
        const customBudget = await database.getFirstAsync<{ custom_days: number | null; created_at: number }>(
          `SELECT custom_days, created_at FROM budgets WHERE period_type = 'custom' AND custom_days IS NOT NULL ORDER BY created_at ASC LIMIT 1`,
        );
        const weeklyBudget = await database.getFirstAsync<{ created_at: number }>(
          `SELECT created_at FROM budgets WHERE period_type = 'weekly' ORDER BY created_at ASC LIMIT 1`,
        );
        const carryForward = customBudget
          ? { days: customBudget.custom_days as number, anchor: customBudget.created_at }
          : weeklyBudget
            ? { days: 7, anchor: weeklyBudget.created_at }
            : null;
        if (carryForward) {
          await database.runAsync(`INSERT INTO app_settings (key, value) VALUES ('cycle_mode', 'fixed')`);
          await database.runAsync(`INSERT INTO app_settings (key, value) VALUES ('cycle_days', ?)`, String(carryForward.days));
          await database.runAsync(`INSERT INTO app_settings (key, value) VALUES ('cycle_anchor', ?)`, String(carryForward.anchor));
        }
      }
      await database.runAsync(`INSERT INTO schema_migrations VALUES (18)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  // App-wide category list confirmed as: Bills, EMI, Entertainment, Food and Drink, Travel,
  // Groceries, Health, Investment, Other, Shopping, Transportation, Transfer. Nine of those
  // twelve names already exist verbatim as defaults; the other three are pure renames of an
  // existing default (same category, same id, same emoji) — same idiom as the v8 migration's
  // 'Food & Dining' -> 'Food & Drinks' rename. In-place rename preserves categoryId, so every
  // transaction/budget FK, and any user's own data, is untouched. Purely additive/renaming:
  // no row is deleted, no user-created (is_custom=1) category is touched.
  if (current < 19) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`UPDATE categories SET name = 'Food and Drink' WHERE name = 'Food & Drinks' AND is_custom = 0`);
      await database.runAsync(`UPDATE categories SET name = 'Transportation' WHERE name = 'Transport' AND is_custom = 0`);
      await database.runAsync(`UPDATE categories SET name = 'Investment' WHERE name = 'Investments' AND is_custom = 0`);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (19)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  // Partial split settlement: a participant can now pay back their share across more than
  // one credit (e.g. 500 of a 900 share today, 400 later) instead of one all-or-nothing match.
  if (current < 20) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`ALTER TABLE split_participants ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0`);
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS split_payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          participant_id INTEGER NOT NULL REFERENCES split_participants(id),
          tx_id INTEGER NOT NULL REFERENCES transactions(id),
          amount REAL NOT NULL,
          created_at INTEGER NOT NULL
        )`,
      );
      await database.runAsync(
        `CREATE INDEX IF NOT EXISTS idx_split_payments_participant_id ON split_payments(participant_id)`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (20)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 21) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS merchant_aliases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          raw_key TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL
        )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (21)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 22) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS failed_sms (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           sender TEXT NOT NULL,
           body TEXT NOT NULL,
           timestamp INTEGER NOT NULL,
           created_at INTEGER NOT NULL,
           dismissed_at INTEGER,
           UNIQUE (sender, timestamp, body)
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (22)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 23) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`ALTER TABLE accounts ADD COLUMN low_balance_threshold REAL`);
      await database.runAsync(`ALTER TABLE accounts ADD COLUMN low_balance_alerted INTEGER NOT NULL DEFAULT 0`);
      await database.runAsync(`ALTER TABLE budgets ADD COLUMN alert_steps TEXT`);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (23)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 24) {
    await database.runAsync(`BEGIN`);
    try {
      // file_name is a bare name under Paths.document/receipts/
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS tx_receipts (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           tx_id INTEGER NOT NULL,
           file_name TEXT NOT NULL,
           created_at INTEGER NOT NULL,
           UNIQUE (tx_id, file_name)
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (24)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 25) {
    await database.runAsync(`BEGIN`);
    try {
      // Comma-separated app packages that have already reported this payment
      await database.runAsync(`ALTER TABLE transactions ADD COLUMN notif_apps TEXT`);
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS notification_suggestions (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           package_name TEXT NOT NULL,
           app_name TEXT NOT NULL,
           body TEXT NOT NULL,
           amount REAL NOT NULL,
           currency TEXT NOT NULL,
           direction TEXT NOT NULL,
           timestamp INTEGER NOT NULL,
           resolved_at INTEGER,
           UNIQUE (package_name, timestamp, body)
         )`,
      );
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS notification_rules (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           package_name TEXT NOT NULL,
           pattern TEXT NOT NULL,
           direction TEXT NOT NULL,
           merchant TEXT,
           created_at INTEGER NOT NULL,
           UNIQUE (package_name, pattern)
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (25)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 26) {
    await database.runAsync(`BEGIN`);
    try {
      // Currency of `balance` when a foreign spend's `currency` differs from the account's
      await database.runAsync(`ALTER TABLE transactions ADD COLUMN account_currency TEXT`);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (26)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 27) {
    await database.runAsync(`BEGIN`);
    try {
      await markManualRefunds(database);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (27)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 28) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(`ALTER TABLE categories ADD COLUMN default_key TEXT`);
      await database.runAsync(`ALTER TABLE categories ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
      await database.runAsync(`ALTER TABLE categories ADD COLUMN sort_order INTEGER`);
      await keyDefaultCategories(database);
      await database.runAsync(`INSERT INTO schema_migrations VALUES (28)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 29) {
    await database.runAsync(`BEGIN`);
    try {
      for (const column of [
        `frequency TEXT NOT NULL DEFAULT 'once'`,
        `anchor_day INTEGER`,
        `remaining INTEGER`,
        `paused INTEGER NOT NULL DEFAULT 0`,
        `ended_at INTEGER`,
        `auto_add INTEGER NOT NULL DEFAULT 0`,
        `category_id INTEGER`,
        `merchant TEXT`,
      ]) {
        await database.runAsync(`ALTER TABLE reminders ADD COLUMN ${column}`);
      }
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS bill_payments (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           reminder_id INTEGER NOT NULL,
           due_date INTEGER NOT NULL,
           tx_id INTEGER,
           amount REAL NOT NULL,
           paid_at INTEGER NOT NULL,
           UNIQUE (reminder_id, due_date)
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (29)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 30) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS loan_entries (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           person TEXT NOT NULL,
           kind TEXT NOT NULL,
           amount REAL NOT NULL,
           currency TEXT NOT NULL,
           date INTEGER NOT NULL,
           tx_id INTEGER UNIQUE,
           note TEXT,
           created_at INTEGER NOT NULL
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (30)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 31) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS smart_rules (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL,
           match_mode TEXT NOT NULL,
           conditions TEXT NOT NULL,
           actions TEXT NOT NULL,
           enabled INTEGER NOT NULL DEFAULT 1,
           created_at INTEGER NOT NULL
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (31)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 32) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS named_budgets (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL,
           amount REAL NOT NULL,
           category_ids TEXT NOT NULL,
           created_at INTEGER NOT NULL
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (32)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 33) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS savings_goals (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL,
           target REAL NOT NULL,
           currency TEXT NOT NULL,
           target_date INTEGER,
           created_at INTEGER NOT NULL,
           deleted_at INTEGER
         )`,
      );
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS goal_contributions (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           goal_id INTEGER NOT NULL,
           amount REAL NOT NULL,
           date INTEGER NOT NULL
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (33)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }

  if (current < 34) {
    await database.runAsync(`BEGIN`);
    try {
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS investments (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL,
           currency TEXT NOT NULL,
           created_at INTEGER NOT NULL,
           deleted_at INTEGER
         )`,
      );
      await database.runAsync(
        `CREATE TABLE IF NOT EXISTS investment_snapshots (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           investment_id INTEGER NOT NULL,
           date INTEGER NOT NULL,
           invested REAL NOT NULL,
           value REAL NOT NULL
         )`,
      );
      await database.runAsync(`INSERT INTO schema_migrations VALUES (34)`);
      await database.runAsync(`COMMIT`);
    } catch (e) {
      await database.runAsync(`ROLLBACK`);
      throw e;
    }
  }
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  // Cache the promise, not the handle: concurrent callers during startup must all
  // await the same open+migrate sequence. Caching the handle after migrations let a
  // second caller open a duplicate connection (finalized handle → prepareAsync NPE)
  // or query a half-migrated database.
  if (!dbPromise) {
    dbPromise = (async () => {
      const database = await SQLite.openDatabaseAsync('raqm.db');
      await runMigrations(database);
      return database;
    })().catch((e) => {
      dbPromise = null; // allow retry after a failed open/migration
      throw e;
    });
  }
  return dbPromise;
}

// ── Type helpers ─────────────────────────────────────────────────────────────

function rowToTx(row: Record<string, unknown>): ParsedTransaction {
  return {
    amount: row.amount as number,
    type: row.type as ParsedTransaction['type'],
    merchant: (row.merchant as string | null) ?? undefined,
    bankName: row.bankName as string,
    accountLast4: (row.accountLast4 as string | null) ?? undefined,
    timestamp: row.timestamp as number,
    balance: (row.balance as number | null) ?? undefined,
    currency: row.currency as string,
    isFromCard: (row.isFromCard as number) === 1,
  } as ParsedTransaction;
}

// ── Plan 2: TxRecord types ────────────────────────────────────────────────────

/** Which ingestion pipeline produced a transaction row. Added in migration v12.
 * 'pdf_import' added for the Google Pay statement PDF importer — see applyGpayPdfImport. */
export type TxSource = 'sms' | 'notification' | 'pdf_import' | 'import';

export interface TxRecord {
  id: number;
  amount: number;
  type: TransactionType;
  merchant: string | null;
  merchantDisplay: string | null;
  bankName: string;
  accountLast4: string | null;
  timestamp: number;
  balance: number | null;
  currency: string;
  accountCurrency: string | null;
  isFromCard: boolean;
  categoryId: number | null;
  subcategoryId: number | null;
  notes: string | null;
  tags: string[];
  rawSms: string | null;
  reference: string | null;
  lat: number | null;
  lng: number | null;
  deletedAt: number | null;
  recurring: boolean;
  isManual: boolean;
  linkType: 'manual' | 'self_transfer' | 'refund' | 'split_payment' | 'loan' | null;
  linkPartnerId: number | null;
  linkSettled: boolean;
  isSplitChild: boolean;
  splitParentId: number | null;
  groupId: number | null;
  /** Type to restore when re-enabling "counts toward totals" (see TxPatch.type). */
  originalType: TransactionType | null;
  /** Ingestion source. Legacy rows and every SMS/CSV/manual path are 'sms'. */
  source: TxSource;
}

export interface NewTxInput {
  amount: number;
  type: TransactionType;
  merchant?: string | null;
  bankName: string;
  accountLast4?: string | null;
  timestamp: number;
  balance?: number | null;
  currency?: string;
  accountCurrency?: string | null;
  isFromCard?: boolean;
  categoryId?: number | null;
  subcategoryId?: number | null;
  notes?: string | null;
  tags?: string[];
  rawSms?: string | null;
  reference?: string | null;
  lat?: number | null;
  lng?: number | null;
  isManual?: boolean;
  linkSettled?: boolean;
  source?: TxSource;
  notifApps?: string | null;
}

export interface TxPatch {
  amount?: number;
  type?: TransactionType;
  merchant?: string | null;
  timestamp?: number;
  categoryId?: number | null;
  subcategoryId?: number | null;
  notes?: string | null;
  tags?: string[];
  recurring?: boolean;
  linkType?: TxRecord['linkType'];
  linkPartnerId?: number | null;
  linkSettled?: boolean;
  groupId?: number | null;
  isSplitChild?: boolean;
  splitParentId?: number | null;
  deletedAt?: number | null;
  lat?: number | null;
  lng?: number | null;
  originalType?: TransactionType | null;
  rawSms?: string | null;
  reference?: string | null;
  bankName?: string;
  accountLast4?: string | null;
  source?: TxSource;
}

export interface Category {
  id: number;
  name: string;
  emoji: string;
  isCustom: boolean;
  direction: 'expense' | 'income' | 'both';
  /** Stable built-in name; survives a rename. */
  key: string;
  hidden: boolean;
}

export interface Subcategory {
  id: number;
  categoryId: number;
  name: string;
  isCustom: boolean;
}

function parseTags(raw: unknown): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw as string);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rowToTxRecord(row: Record<string, unknown>): TxRecord {
  return {
    id: row.id as number,
    amount: row.amount as number,
    type: row.type as TransactionType,
    merchant: (row.merchant as string | null) ?? null,
    merchantDisplay: (row.merchant as string | null) ?? null,
    bankName: row.bankName as string,
    accountLast4: (row.accountLast4 as string | null) ?? null,
    timestamp: row.timestamp as number,
    balance: (row.balance as number | null) ?? null,
    currency: row.currency as string,
    accountCurrency: (row.account_currency as string | null) ?? null,
    isFromCard: (row.isFromCard as number) === 1,
    categoryId: (row.category_id as number | null) ?? null,
    subcategoryId: (row.subcategory_id as number | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    tags: parseTags(row.tags),
    rawSms: (row.raw_sms as string | null) ?? null,
    reference: (row.reference as string | null) ?? null,
    lat: (row.lat as number | null) ?? null,
    lng: (row.lng as number | null) ?? null,
    deletedAt: (row.deleted_at as number | null) ?? null,
    recurring: (row.recurring as number) === 1,
    isManual: (row.is_manual as number) === 1,
    linkType: (row.link_type as TxRecord['linkType']) ?? null,
    linkPartnerId: (row.link_partner_id as number | null) ?? null,
    linkSettled: (row.link_settled as number) === 1,
    isSplitChild: (row.is_split_child as number) === 1,
    splitParentId: (row.split_parent_id as number | null) ?? null,
    groupId: (row.group_id as number | null) ?? null,
    originalType: (row.original_type as TransactionType | null) ?? null,
    source: (row.source as TxSource | null) ?? 'sms',
  };
}

// ── Transaction queries ───────────────────────────────────────────────────────

export async function loadTransactions(): Promise<ParsedTransaction[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY timestamp DESC`,
  );
  return rows.map(rowToTx);
}

export async function insertTransaction(tx: ParsedTransaction): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    `INSERT INTO transactions
       (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency, isFromCard, raw_sms, reference)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    tx.amount,
    tx.type,
    tx.merchant ?? null,
    tx.bankName,
    tx.accountLast4 ?? null,
    tx.timestamp,
    tx.balance ?? null,
    tx.currency ?? '₹',
    tx.isFromCard ? 1 : 0,
    tx.smsBody ?? null,
    tx.reference ?? null,
  );
}

export async function insertTransactions(txs: ParsedTransaction[]): Promise<void> {
  if (txs.length === 0) return;
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    for (const tx of txs) {
      await database.runAsync(
        `INSERT INTO transactions
           (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency, isFromCard, raw_sms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        tx.amount,
        tx.type,
        tx.merchant ?? null,
        tx.bankName,
        tx.accountLast4 ?? null,
        tx.timestamp,
        tx.balance ?? null,
        tx.currency ?? '₹',
        tx.isFromCard ? 1 : 0,
        tx.smsBody ?? null,
      );
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function clearTransactions(): Promise<void> {
  const database = await getDb();
  await database.runAsync('DELETE FROM transactions');
  await database.runAsync('DELETE FROM tx_receipts');
}

export async function clearScannedTransactions(): Promise<void> {
  const database = await getDb();
  await database.runAsync('DELETE FROM transactions WHERE is_manual = 0');
  await database.runAsync('DELETE FROM tx_receipts WHERE tx_id NOT IN (SELECT id FROM transactions)');
}

/**
 * Newest scanned-transaction timestamp INCLUDING soft-deleted rows — the incremental
 * scan uses this as its lower bound, so a pulled refresh never resurrects an SMS the
 * user deleted (deleted rows still mark their timestamp as "already seen").
 */
export async function getNewestScannedTimestamp(): Promise<number | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ m: number | null }>(
    'SELECT MAX(timestamp) as m FROM transactions WHERE is_manual = 0',
  );
  return row?.m ?? null;
}

/** Every scanned row in a window, INCLUDING soft-deleted ones, so scans never re-add a deletion. */
export async function getScannedRows(from: number, to: number): Promise<ScannedRow[]> {
  const database = await getDb();
  return database.getAllAsync<ScannedRow>(
    'SELECT bankName, amount, timestamp, raw_sms AS rawSms FROM transactions WHERE is_manual = 0 AND timestamp >= ? AND timestamp <= ?',
    from,
    to,
  );
}

/**
 * Lean read of every live (non-deleted) transaction for Axio-import matching — only the
 * columns `buildReconciliationPlan` needs, not the full `TxRecord` shape (thousands of rows
 * would otherwise mean thousands of unused joined/parsed fields).
 */
export async function getReconciliationCandidates(): Promise<ReconciliationCandidate[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    amount: number;
    type: string;
    timestamp: number;
    category_id: number | null;
    notes: string | null;
    tags: string | null;
    accountLast4: string | null;
    link_settled: number;
  }>(
    `SELECT id, amount, type, timestamp, category_id, notes, tags, accountLast4, link_settled
     FROM transactions
     WHERE deleted_at IS NULL AND type IN ('EXPENSE', 'INCOME')`,
  );
  return rows.map((r) => ({
    id: r.id,
    amount: r.amount,
    type: r.type === 'EXPENSE' ? 'expense' : 'income',
    timestamp: r.timestamp,
    categoryId: r.category_id,
    notes: r.notes,
    tags: parseTags(r.tags),
    last4: r.accountLast4,
    linkSettled: r.link_settled === 1,
  }));
}

/** Soft-deleted transactions, newest deletion first — the "Deleted transactions" screen. */
export async function loadDeletedTxRecords(): Promise<TxRecord[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM transactions WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC',
  );
  const aliases = await getMerchantAliasMap();
  return rows.map((r) => withMerchantAlias(rowToTxRecord(r), aliases));
}

/** Soft-deletes every live transaction of an account (recoverable via the Deleted screen). */
export async function softDeleteAccountTxs(bankName: string, last4: string | null): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `UPDATE transactions SET deleted_at = ?
     WHERE deleted_at IS NULL AND bankName = ? AND COALESCE(accountLast4, '') = ?`,
    Date.now(),
    bankName,
    last4 ?? '',
  );
  return result.changes;
}

/**
 * Restores every soft-deleted transaction of an account — their categories, notes, tags,
 * and links come back intact, which is why account re-add restores instead of re-inserting.
 */
export async function restoreAccountTxs(bankName: string, last4: string | null): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `UPDATE transactions SET deleted_at = NULL
     WHERE deleted_at IS NOT NULL AND bankName = ? AND COALESCE(accountLast4, '') = ?`,
    bankName,
    last4 ?? '',
  );
  return result.changes;
}

export async function getTransactionCount(): Promise<number> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM transactions WHERE deleted_at IS NULL',
  );
  return row?.count ?? 0;
}

// ── Backup & restore ─────────────────────────────────────────────────────────

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

export async function getDbSchema(): Promise<DbSchema> {
  const database = await getDb();
  const version = await database.getFirstAsync<{ v: number }>(`SELECT MAX(version) as v FROM schema_migrations`);
  const tables = await database.getAllAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table'
     AND name NOT LIKE 'sqlite_%' AND name NOT IN ('schema_migrations', 'android_metadata')`,
  );
  const columns: Record<string, string[]> = {};
  for (const { name } of tables) {
    const info = await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${quoteIdent(name)})`);
    columns[name] = info.map((c) => c.name);
  }
  return { version: version?.v ?? 0, columns };
}

export async function dumpTables(): Promise<BackupTables> {
  const database = await getDb();
  const { columns } = await getDbSchema();
  const tables: BackupTables = {};
  for (const table of Object.keys(columns)) {
    const rows = await database.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${quoteIdent(table)}`);
    tables[table] = rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? { $blob: bytesToHex(v) } : (v as BackupCell)]),
      ),
    );
  }
  return tables;
}

// Live intake waits on this so it cannot join the open restore transaction.
let restoreGate: Promise<void> = Promise.resolve();
export const whenRestoreDone = (): Promise<void> => restoreGate;

/** Replaces every user table in one transaction; callers must run assertFitsSchema first. */
export async function replaceAllTables(tables: BackupTables): Promise<void> {
  const database = await getDb();
  const { columns } = await getDbSchema();
  let openGate = () => {};
  restoreGate = new Promise((resolve) => { openGate = resolve; });
  try {
    await database.runAsync('BEGIN');
    await database.runAsync('PRAGMA defer_foreign_keys = ON');
    for (const table of Object.keys(columns)) {
      await database.runAsync(`DELETE FROM ${quoteIdent(table)}`);
    }
    for (const [table, rows] of Object.entries(tables)) {
      const statements = new Map<string, SQLite.SQLiteStatement>();
      try {
        for (const row of rows) {
          const keys = Object.keys(row);
          const signature = JSON.stringify(keys);
          let statement = statements.get(signature);
          if (!statement) {
            statement = await database.prepareAsync(
              `INSERT INTO ${quoteIdent(table)} (${keys.map(quoteIdent).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            );
            statements.set(signature, statement);
          }
          await statement.executeAsync(
            keys.map((k) => {
              const v = row[k];
              return v !== null && typeof v === 'object' ? hexToBytes(v.$blob) : v;
            }),
          );
        }
      } finally {
        for (const statement of statements.values()) await statement.finalizeAsync();
      }
    }
    // Restored rows may predate migration 27
    await markManualRefunds(database);
    await keyDefaultCategories(database);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  } finally {
    openGate();
  }
  clearCategoryCaches();
}

// ── Settings helpers ──────────────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_settings WHERE key = ?`,
    key,
  );
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

const DISMISSED_MISMATCHES_KEY = 'dismissed_balance_mismatches';
const DISMISSED_MISMATCHES_MAX = 200;

/**
 * Balance-mismatch cards dismissed from Dashboard's Needs Attention stack — keyed per
 * specific mismatch (bank+last4+txId), not per account, so a *new* mismatch on the same
 * account still surfaces even after an older one was dismissed.
 */
export async function getDismissedMismatchKeys(): Promise<Set<string>> {
  const raw = await getSetting(DISMISSED_MISMATCHES_KEY);
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export async function dismissMismatchKey(key: string): Promise<void> {
  const existing = await getDismissedMismatchKeys();
  existing.add(key);
  const trimmed = Array.from(existing).slice(-DISMISSED_MISMATCHES_MAX);
  await setSetting(DISMISSED_MISMATCHES_KEY, JSON.stringify(trimmed));
}

const NOTIFICATION_SOURCE_ENABLED_KEY = 'notification_source_enabled';
const MONITORED_PACKAGES_KEY = 'notification_monitored_packages';

/** Master opt-in for reading bank/UPI app notifications as a transaction source. Default off. */
export async function getNotificationSourceEnabled(): Promise<boolean> {
  return (await getSetting(NOTIFICATION_SOURCE_ENABLED_KEY)) === '1';
}

export async function setNotificationSourceEnabled(enabled: boolean): Promise<void> {
  await setSetting(NOTIFICATION_SOURCE_ENABLED_KEY, enabled ? '1' : '0');
}

/**
 * App package names the user has opted into monitoring. Stored as a JSON array in the
 * string-valued app_settings table (same convention as dismissed_balance_mismatches) and
 * serialized/deserialized here at the call site.
 */
export async function getMonitoredNotificationPackages(): Promise<string[]> {
  const raw = await getSetting(MONITORED_PACKAGES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

export async function setMonitoredNotificationPackages(packages: string[]): Promise<void> {
  await setSetting(MONITORED_PACKAGES_KEY, JSON.stringify(Array.from(new Set(packages))));
}

const UNSUPPORTED_NOTIFICATIONS_KEY = 'unsupported_notifications';
const UNSUPPORTED_NOTIFICATIONS_MAX = 100;

export interface UnsupportedNotification {
  packageName: string;
  appName: string;
  title: string;
  text: string;
  timestamp: number;
}

/**
 * Notifications from a monitored app that no parser understood. Kept so the user can
 * surface and report the format (Report Undetected SMS & Apps) — notifications are
 * transient, so unlike SMS there is nothing to re-read later if we don't keep it.
 * Capped, newest-last, and de-duplicated on app+text so a repeated format doesn't
 * flood out the other apps' samples.
 */
export async function getUnsupportedNotifications(): Promise<UnsupportedNotification[]> {
  const raw = await getSetting(UNSUPPORTED_NOTIFICATIONS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as UnsupportedNotification[]) : [];
  } catch {
    return [];
  }
}

export async function recordUnsupportedNotification(entry: UnsupportedNotification): Promise<void> {
  const existing = await getUnsupportedNotifications();
  const isSame = (e: UnsupportedNotification) =>
    e.packageName === entry.packageName && e.title === entry.title && e.text === entry.text;
  // Also evicts OTP/promo samples stored by earlier versions
  const kept = existing.filter((e) => !isSame(e) && isTransactionLike(`${e.title}\n${e.text}`));
  const next = [...kept, entry].slice(-UNSUPPORTED_NOTIFICATIONS_MAX);
  await setSetting(UNSUPPORTED_NOTIFICATIONS_KEY, JSON.stringify(next));
}

export interface NotificationSuggestion {
  id: number;
  packageName: string;
  appName: string;
  body: string;
  amount: number;
  currency: string;
  direction: Direction;
  timestamp: number;
}

const SUGGESTIONS_MAX = 100;

/** Returns true only when the suggestion is new. */
export async function addNotificationSuggestion(s: Omit<NotificationSuggestion, 'id'>): Promise<boolean> {
  const database = await getDb();
  const res = await database.runAsync(
    `INSERT OR IGNORE INTO notification_suggestions
       (package_name, app_name, body, amount, currency, direction, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [s.packageName, s.appName, s.body, s.amount, s.currency, s.direction, s.timestamp],
  );
  await database.runAsync(
    `DELETE FROM notification_suggestions
     WHERE id NOT IN (SELECT id FROM notification_suggestions ORDER BY id DESC LIMIT ?)`,
    [SUGGESTIONS_MAX],
  );
  return res.changes > 0;
}

export async function getNotificationSuggestions(): Promise<NotificationSuggestion[]> {
  const database = await getDb();
  return database.getAllAsync<NotificationSuggestion>(
    `SELECT id, package_name AS packageName, app_name AS appName, body, amount, currency, direction, timestamp
     FROM notification_suggestions WHERE resolved_at IS NULL ORDER BY timestamp DESC`,
  );
}

/** False when another tap already resolved it. */
export async function resolveNotificationSuggestion(id: number): Promise<boolean> {
  const database = await getDb();
  const res = await database.runAsync(
    `UPDATE notification_suggestions SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL`,
    [Date.now(), id],
  );
  return res.changes > 0;
}

export async function reopenNotificationSuggestion(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE notification_suggestions SET resolved_at = NULL WHERE id = ?`, [id]);
}

export interface NotificationRule {
  pattern: string;
  direction: Direction;
  merchant: string | null;
}

export async function addNotificationRule(packageName: string, rule: NotificationRule): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    `INSERT OR REPLACE INTO notification_rules (package_name, pattern, direction, merchant, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [packageName, rule.pattern, rule.direction, rule.merchant, Date.now()],
  );
}

export async function getNotificationRules(packageName: string): Promise<NotificationRule[]> {
  const database = await getDb();
  return database.getAllAsync<NotificationRule>(
    `SELECT pattern, direction, merchant FROM notification_rules WHERE package_name = ? ORDER BY id DESC`,
    [packageName],
  );
}

export async function getTaughtNotificationPackages(): Promise<string[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ p: string }>(`SELECT DISTINCT package_name AS p FROM notification_rules WHERE package_name NOT LIKE 'sms:%'`);
  return rows.map((r) => r.p);
}

/** Rule keys (`sms:SENDER`) of the SMS formats the user taught. */
export async function getTaughtSmsKeys(): Promise<string[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ p: string }>(
    `SELECT DISTINCT package_name AS p FROM notification_rules WHERE package_name LIKE 'sms:%'`,
  );
  return rows.map((r) => r.p);
}

export async function deleteNotificationRules(packageName: string): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM notification_rules WHERE package_name = ?`, [packageName]);
}

/** Lets the confirm form warn that this payment may already be booked under another name. */
export async function hasTxNear(amount: number, timestamp: number): Promise<boolean> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ id: number }>(
    `SELECT id FROM transactions WHERE amount = ? AND deleted_at IS NULL AND ABS(timestamp - ?) <= ? LIMIT 1`,
    [amount, timestamp, 10 * 60 * 1000],
  );
  return row != null;
}

export interface FailedSms {
  id: number;
  sender: string;
  body: string;
  timestamp: number;
}

/** Returns true only when the message is new — a dismissed or already-recorded row returns false. */
export async function recordFailedSms(sender: string, body: string, timestamp: number): Promise<boolean> {
  const database = await getDb();
  const res = await database.runAsync(
    `INSERT OR IGNORE INTO failed_sms (sender, body, timestamp, created_at) VALUES (?, ?, ?, ?)`,
    [sender, body, timestamp, Date.now()],
  );
  return res.changes > 0;
}

export async function getFailedSms(): Promise<FailedSms[]> {
  const database = await getDb();
  return database.getAllAsync<FailedSms>(
    `SELECT id, sender, body, timestamp FROM failed_sms WHERE dismissed_at IS NULL ORDER BY timestamp DESC`,
  );
}

/** False when another tap already dismissed it. */
export async function dismissFailedSms(id: number): Promise<boolean> {
  const database = await getDb();
  const res = await database.runAsync(
    `UPDATE failed_sms SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL`,
    [Date.now(), id],
  );
  return res.changes > 0;
}

export async function reopenFailedSms(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE failed_sms SET dismissed_at = NULL WHERE id = ?`, [id]);
}

export async function dismissFailedSmsByBody(bodies: string[]): Promise<void> {
  const database = await getDb();
  for (const body of bodies) {
    await database.runAsync(`UPDATE failed_sms SET dismissed_at = ? WHERE body = ? AND dismissed_at IS NULL`, [Date.now(), body]);
  }
}

export async function dismissAllFailedSms(): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE failed_sms SET dismissed_at = ? WHERE dismissed_at IS NULL`, [Date.now()]);
}

// ── Plan 2: TxRecord CRUD ─────────────────────────────────────────────────────

// Hidden accounts are excluded here — the single source txStore loads from — rather than
// filtered per-screen, so hiding an account removes its transactions from every list/total
// consistently (Dashboard, Analytics, Transactions, budgets, exports...) with one change.
// Unlike soft-delete, nothing is mutated on the transactions themselves: unhiding restores
// full visibility immediately, and the `accounts` table (tiny) makes this correlated
// subquery cheap even against thousands of transaction rows.
export async function loadTxRecords(): Promise<TxRecord[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM transactions t WHERE deleted_at IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM accounts a
       WHERE a.hidden_at IS NOT NULL AND a.bank_name = t.bankName AND IFNULL(a.last4, '') = IFNULL(t.accountLast4, '')
     )
     ORDER BY timestamp DESC`,
  );
  const aliases = await getMerchantAliasMap();
  return rows.map((r) => withMerchantAlias(rowToTxRecord(r), aliases));
}

export async function getTxById(id: number): Promise<TxRecord | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    `SELECT * FROM transactions WHERE id = ?`,
    id,
  );
  if (!row) return null;
  return withMerchantAlias(rowToTxRecord(row), await getMerchantAliasMap());
}

function withMerchantAlias(tx: TxRecord, aliases: Map<string, string>): TxRecord {
  if (!tx.merchant) return tx;
  const alias = aliases.get(normalizeMerchantKey(tx.merchant));
  return alias ? { ...tx, merchantDisplay: alias } : tx;
}

export async function getMerchantAliasMap(): Promise<Map<string, string>> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ raw_key: string; display_name: string }>(
    `SELECT raw_key, display_name FROM merchant_aliases`,
  );
  return new Map(rows.map((r) => [r.raw_key, r.display_name]));
}

// Empty name removes the alias; the raw merchant on transactions is never rewritten.
export async function setMerchantAlias(rawMerchant: string, displayName: string): Promise<void> {
  const database = await getDb();
  const key = normalizeMerchantKey(rawMerchant);
  const name = displayName.trim();
  if (!key) return;
  if (!name || normalizeMerchantKey(name) === key) {
    await database.runAsync(`DELETE FROM merchant_aliases WHERE raw_key = ?`, key);
    return;
  }
  await database.runAsync(
    `INSERT INTO merchant_aliases (raw_key, display_name) VALUES (?, ?)
     ON CONFLICT(raw_key) DO UPDATE SET display_name = excluded.display_name`,
    key,
    name,
  );
}

export async function insertTx(input: NewTxInput): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO transactions
       (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency, isFromCard,
        category_id, subcategory_id, notes, tags, raw_sms, reference, lat, lng, is_manual, link_settled, source, notif_apps,
        account_currency)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.amount,
    input.type,
    input.merchant ?? null,
    input.bankName,
    input.accountLast4 ?? null,
    input.timestamp,
    input.balance ?? null,
    input.currency ?? '₹',
    input.isFromCard ? 1 : 0,
    input.categoryId ?? null,
    input.subcategoryId ?? null,
    input.notes ?? null,
    input.tags ? JSON.stringify(input.tags) : null,
    input.rawSms ?? null,
    input.reference ?? null,
    input.lat ?? null,
    input.lng ?? null,
    input.isManual ? 1 : 0,
    input.linkSettled ? 1 : 0,
    input.source ?? 'sms',
    input.notifApps ?? null,
    input.accountCurrency ?? null,
  );
  if (input.balance != null) {
    await updateAccountBalanceFromTx({
      bankName: input.bankName,
      last4: input.accountLast4 ?? null,
      balance: input.balance,
      timestamp: input.timestamp,
      isFromCard: input.isFromCard ?? false,
    });
  }
  return result.lastInsertRowId;
}

let cachedSalaryCategoryId: number | null | undefined;

async function getSalaryCategoryId(): Promise<number | null> {
  if (cachedSalaryCategoryId !== undefined) return cachedSalaryCategoryId;
  const database = await getDb();
  const salaryCat = await database.getFirstAsync<{ id: number }>(
    `SELECT id FROM categories WHERE default_key = 'Salary' OR name = 'Salary' ORDER BY default_key IS 'Salary' DESC LIMIT 1`,
  );
  cachedSalaryCategoryId = salaryCat ? salaryCat.id : null;
  return cachedSalaryCategoryId;
}

// Merchant names for well-known online/e-commerce and food-delivery platforms. There's no
// structured "online vs in-person" signal anywhere in a bank SMS or the parser's output —
// this is the same keyword-heuristic approach already used for grocery detection
// (GROCERY_KEYWORDS in DashboardScreen.tsx), just centralized here so it applies to every
// insert path (live SMS and bulk rescan) instead of only one screen.
const ONLINE_MERCHANT_KEYWORDS =
  /amazon|flipkart|myntra|ajio|nykaa|meesho|swiggy|zomato|dominos|domino's|pizza\s*hut|uber\s*eats|zepto|blinkit|bigbasket|instamart/i;

function getAutoTags(merchant: string | null | undefined): string[] {
  return merchant && ONLINE_MERCHANT_KEYWORDS.test(merchant) ? ['online'] : [];
}

// Majority-vote-with-recency-tiebreak fallback for categorizeParsedTx: when a merchant
// has no explicit category_rules row, look at how this merchant's past (non-deleted,
// categorized) transactions were actually categorized and reuse whichever category was
// used most often, tie-broken by most recently used (the SQL ORDER BY already implements
// the tiebreak). Everyday categorization (TransactionDetailScreen's category picker) only
// ever updates the single transaction's category_id/subcategory_id and never writes a
// category_rules row, so this is what lets the *next* transaction from that merchant pick
// up a sensible category instead of falling through to keyword rules/Uncategorized.
async function getMajorityCategoryForMerchant(
  merchant: string,
  caseInsensitive = false,
): Promise<{ categoryId: number; subcategoryId: number | null } | null> {
  const database = await getDb();
  const merchantClause = caseInsensitive ? 'LOWER(merchant) = LOWER(?)' : 'merchant = ?';
  const winner = await database.getFirstAsync<{ category_id: number }>(
    `SELECT category_id, COUNT(*) as cnt, MAX(timestamp) as last_ts
     FROM transactions
     WHERE ${merchantClause} AND category_id IS NOT NULL AND deleted_at IS NULL
     GROUP BY category_id
     ORDER BY cnt DESC, last_ts DESC
     LIMIT 1`,
    merchant,
  );
  if (!winner) return null;

  const subRow = await database.getFirstAsync<{ subcategory_id: number | null }>(
    `SELECT subcategory_id FROM transactions
     WHERE ${merchantClause} AND category_id = ? AND deleted_at IS NULL AND subcategory_id IS NOT NULL
     ORDER BY timestamp DESC
     LIMIT 1`,
    merchant,
    winner.category_id,
  );

  return { categoryId: winner.category_id, subcategoryId: subRow?.subcategory_id ?? null };
}

// Shared categorization decision used by both insertParsedTx and insertParsedTxs.
// ruleCache/majorityCache let batch callers avoid repeat DB lookups for the same merchant
// across one insertParsedTxs batch.
async function categorizeParsedTx(
  tx: ParsedTransaction,
  ruleCache?: Map<string, { categoryId: number; subcategoryId: number | null } | null>,
  majorityCache?: Map<string, { categoryId: number; subcategoryId: number | null } | null>,
  wordMatchCache?: Map<string, { categoryId: number; subcategoryId: number | null } | null>,
): Promise<{ categoryId: number | null; subcategoryId: number | null }> {
  let categoryId: number | null = null;
  let subcategoryId: number | null = null;

  // C7: apply an existing category rule for this merchant, if any. This represents a
  // deliberate user override (written via EditTransactionScreen's "always categorize
  // as" flow) and always wins over the majority-vote fallback below.
  if (tx.merchant) {
    const merchantKey = tx.merchant.toLowerCase();
    let rule: { categoryId: number; subcategoryId: number | null } | null | undefined;
    if (ruleCache && ruleCache.has(merchantKey)) {
      rule = ruleCache.get(merchantKey);
    } else {
      rule = await getCategoryRuleForMerchant(tx.merchant);
      ruleCache?.set(merchantKey, rule ?? null);
    }
    if (rule) {
      categoryId = rule.categoryId;
      subcategoryId = rule.subcategoryId;
    }
  }

  // Word Match rules: substring rules the user has defined (Rules screen). Per spec,
  // this runs between the exact merchant rule above and the majority-vote fallback
  // below — a Word Match rule beats majority-vote history but loses to an exact rule.
  if (categoryId === null && tx.merchant) {
    const merchantKey = tx.merchant.toLowerCase();
    let wordMatch: { categoryId: number; subcategoryId: number | null } | null | undefined;
    if (wordMatchCache && wordMatchCache.has(merchantKey)) {
      wordMatch = wordMatchCache.get(merchantKey);
    } else {
      wordMatch = await getWordMatchCategoryForMerchant(tx.merchant);
      wordMatchCache?.set(merchantKey, wordMatch ?? null);
    }
    if (wordMatch) {
      categoryId = wordMatch.categoryId;
      subcategoryId = wordMatch.subcategoryId;
    }
  }

  // Fallback: majority category used historically for this merchant (recency tiebreak).
  if (categoryId === null && tx.merchant) {
    const merchantKey = tx.merchant.toLowerCase();
    let majority: { categoryId: number; subcategoryId: number | null } | null | undefined;
    if (majorityCache && majorityCache.has(merchantKey)) {
      majority = majorityCache.get(merchantKey);
    } else {
      majority = await getMajorityCategoryForMerchant(tx.merchant);
      majorityCache?.set(merchantKey, majority ?? null);
    }
    if (majority) {
      categoryId = majority.categoryId;
      subcategoryId = majority.subcategoryId;
    }
  }

  // C2: salary auto-detection — only if no rule already matched.
  if (categoryId === null) {
    const isCredit = tx.type === TransactionType.INCOME || tx.type === TransactionType.CREDIT;
    const salaryRegex = /salary|sal credited/i;
    const matchesSalary = salaryRegex.test(tx.smsBody) || (!!tx.merchant && salaryRegex.test(tx.merchant));
    if (isCredit && matchesSalary) {
      categoryId = await getSalaryCategoryId();
    }
  }

  // Starter keyword rules — user-taught rules (above) always win; this is the
  // fallback so a fresh scan isn't 100% Uncategorized.
  if (categoryId === null && tx.merchant) {
    const cat = matchDefaultKeywordCategory(tx.merchant);
    if (cat) {
      categoryId = await getCategoryIdByName(cat);
    }
  }

  return { categoryId, subcategoryId };
}

// Merchant-keyword → default category name. Ordered: first match wins.
const DEFAULT_KEYWORD_RULES: Array<[RegExp, string]> = [
  [/bigbasket|blinkit|zepto|instamart|dmart|grofers|grocer|supermarket|kirana/i, 'Groceries'],
  [/swiggy|zomato|dominos|mcdonald|kfc|pizza|burger|biryani|restaurant|cafe|eatfit|faasos/i, 'Food and Drink'],
  [/\buber\b|\bola\b|rapido|irctc|redbus|metro card|petrol|fuel|hpcl|iocl|bpcl|fastag/i, 'Transportation'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|snapdeal|tatacliq/i, 'Shopping'],
  [/netflix|spotify|hotstar|primevideo|prime video|bookmyshow|sonyliv|zee5|gaana|youtube/i, 'Entertainment'],
  [/jio|airtel|\bvi\b|vodafone|bsnl|electricity|broadband|\bdth\b|tata power|bescom|recharge/i, 'Bills'],
  [/pharmacy|apollo|medplus|1mg|pharmeasy|netmeds|hospital|clinic|diagnostic/i, 'Health'],
  [/makemytrip|goibibo|\boyo\b|air india|indigo|spicejet|vistara|cleartrip|airbnb/i, 'Travel'],
  [/udemy|coursera|byjus|unacademy|school|college|tuition/i, 'Education'],
];

function matchDefaultKeywordCategory(merchant: string): string | null {
  for (const [pattern, category] of DEFAULT_KEYWORD_RULES) {
    if (pattern.test(merchant)) return category;
  }
  return null;
}

const VOICE_WORD_RULES: Array<[RegExp, string]> = [
  [/\b(chai|tea|coffee|lunch|dinner|snack|snacks|samosa)\b/i, 'Food and Drink'],
  [/\b(auto|cab|bus|metro|parking)\b/i, 'Transportation'],
  [/\b(vegetables|milk|fruits)\b/i, 'Groceries'],
  [/\b(medicine|doctor)\b/i, 'Health'],
  [/\b(movie)\b/i, 'Entertainment'],
];

export function matchVoiceWordCategory(text: string): string | null {
  for (const [pattern, category] of VOICE_WORD_RULES) {
    if (pattern.test(text)) return category;
  }
  return null;
}

export async function suggestCategory(
  merchant: string,
  categoryText: string,
): Promise<{ categoryId: number; subcategoryId: number | null } | null> {
  const m = merchant.trim();
  const t = categoryText.trim();
  const rule = m ? await getCategoryRuleForMerchant(m) : null;
  if (rule) return rule;
  const word = (m ? await getWordMatchCategoryForMerchant(m) : null) ?? (t ? await getWordMatchCategoryForMerchant(t) : null);
  if (word) return word;
  const majority = m ? await getMajorityCategoryForMerchant(m, true) : null;
  if (majority) return majority;
  for (const text of [m, t]) {
    const name = text ? matchDefaultKeywordCategory(text) : null;
    const id = name ? await getCategoryIdByName(name) : null;
    if (id != null) return { categoryId: id, subcategoryId: null };
  }
  for (const text of [m, t]) {
    const name = text ? matchVoiceWordCategory(text) : null;
    const id = name ? await getCategoryIdByName(name) : null;
    if (id != null) return { categoryId: id, subcategoryId: null };
  }
  return null;
}

const categoryIdByNameCache = new Map<string, number | null>();

export async function getCategoryIdByName(name: string): Promise<number | null> {
  if (categoryIdByNameCache.has(name)) return categoryIdByNameCache.get(name)!;
  const database = await getDb();
  const row = await database.getFirstAsync<{ id: number }>(
    `SELECT id FROM categories WHERE default_key = ? OR name = ? ORDER BY default_key IS ? DESC LIMIT 1`,
    [name, name, name],
  );
  const id = row?.id ?? null;
  categoryIdByNameCache.set(name, id);
  return id;
}

const REFERENCE_DUP_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * Cross-sender duplicate guard: the same real transfer sometimes triggers two SMS from
 * different identities (e.g. the receiving bank's own alert plus a second alert under a
 * different bank/PSP name) — same reference number (RRN/UTR), same amount, same day.
 * `isDuplicateSms`'s same-sender-within-60s check can't catch this since the sender
 * differs; reference numbers are unique per real transaction, so matching on them is safe
 * across a wider (48h) window without risking false positives.
 *
 * Must also match `type` — a self-transfer between two of the user's own accounts is a
 * DEBIT leg and a CREDIT leg that legitimately share the same UPI/RRN reference (money
 * leaving one account and arriving in another). Matching on reference+amount alone would
 * wrongly drop the second leg as a "duplicate" of the first, when it's a distinct real
 * transaction `pairSelfTransfers` is meant to link, not delete.
 */
/** Shared by isReferenceDuplicate and applyGpayPdfImport — the latter needs the matched
 * row's id/merchant (to upgrade the name), not just a yes/no. */
async function findTxByReference(
  reference: string,
  amount: number,
  type: TransactionType,
  timestamp: number,
  accountLast4: string | null = null,
  storedType: TransactionType = type,
): Promise<{ id: number; merchant: string | null } | null> {
  if (!isUsableReference(reference)) return null;
  const database = await getDb();
  const row = await database.getFirstAsync<{ id: number; merchant: string | null }>(
    `SELECT id, merchant FROM transactions
     WHERE reference = ? AND amount = ? AND type IN (?, ?) AND deleted_at IS NULL AND ABS(timestamp - ?) <= ?
       AND (? IS NULL OR accountLast4 IS NULL OR accountLast4 = ?)
     LIMIT 1`,
    reference,
    amount,
    type,
    storedType,
    timestamp,
    REFERENCE_DUP_WINDOW_MS,
    accountLast4,
    accountLast4,
  );
  return row ?? null;
}

async function isReferenceDuplicate(
  reference: string,
  amount: number,
  type: TransactionType,
  timestamp: number,
  accountLast4: string | null,
  storedType: TransactionType,
): Promise<boolean> {
  return (await findTxByReference(reference, amount, type, timestamp, accountLast4, storedType)) != null;
}

// A credit keeps its type: TRANSFER would count it as spend, so it is excluded instead
export function transferOutcome(type: TransactionType, transfer: boolean): { type: TransactionType; exclude: boolean } {
  if (!transfer) return { type, exclude: false };
  return isCreditType(type) ? { type, exclude: true } : { type: TransactionType.TRANSFER, exclude: false };
}

/** Keys (`bankName|last4`, last4 normalized to '') of accounts hidden via the manage-accounts screen. */
export async function getHiddenAccountKeys(): Promise<Set<string>> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ bank_name: string; last4: string | null }>(
    `SELECT bank_name, last4 FROM accounts WHERE hidden_at IS NOT NULL`,
  );
  return new Set(rows.map((r) => `${r.bank_name}|${r.last4 ?? ''}`));
}

/** Half of PennywiseAI's ±2 min window on each side — see the design doc. */
const CROSS_SOURCE_WINDOW_MS = 2 * 60 * 1000;

/** Lowercase, punctuation-free merchant key. "SWIGGY LIMITED*IN" -> "swiggy limited in". */
export function normalizeMerchantKey(name: string | null | undefined): string {
  return (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const splitApps = (raw: unknown): string[] => String(raw ?? '').split(',').filter(Boolean);

// Same payment from the other channel; bank names differ, and unsure means no match
export async function findCrossSourceDuplicate(
  tx: {
    amount: number;
    type: TransactionType;
    merchant: string | null;
    timestamp: number;
    currency?: string | null;
    accountLast4?: string | null;
    notifApp?: string | null;
  },
  source: TxSource,
  options?: { includeDeleted?: boolean },
): Promise<(TxRecord & { notifApps: string[] }) | null> {
  if (payeeTokens(tx.merchant).length === 0) return null;

  // An SMS only pairs with a still-unpaired notification row; merging flips it to 'sms'
  const otherSource: TxSource = source === 'sms' ? 'notification' : 'sms';
  const database = await getDb();
  // includeDeleted is used only by the bulk-scan path, so a deleted payment is not re-added
  const deletedClause = options?.includeDeleted ? '' : 'AND deleted_at IS NULL';
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM transactions
     WHERE source = ? AND amount = ? AND is_manual = 0 ${deletedClause} AND ABS(timestamp - ?) <= ?`,
    otherSource,
    tx.amount,
    tx.timestamp,
    CROSS_SOURCE_WINDOW_MS,
  );

  const incoming = tx.type === TransactionType.INCOME;
  const matches = rows
    .map((r) => ({ ...rowToTxRecord(r), notifApps: splitApps(r.notif_apps) }))
    .filter(
      (r) =>
        (r.type === TransactionType.INCOME) === incoming &&
        sameCurrency(r.currency, tx.currency) &&
        (!r.accountLast4 || !tx.accountLast4 || r.accountLast4 === tx.accountLast4) &&
        // The same app reporting again is a second payment, not a second report
        !(tx.notifApp && r.notifApps.includes(tx.notifApp)) &&
        payeesMatch(r.merchant, tx.merchant),
    )
    .sort((a, b) => Math.abs(a.timestamp - tx.timestamp) - Math.abs(b.timestamp - tx.timestamp));
  return matches[0] ?? null;
}

/** Gives an imported statement row its SMS, so the same payment is not stored twice. */
async function claimImportedRow(tx: ParsedTransaction, type: TransactionType): Promise<number | null> {
  const database = await getDb();
  const rows = await database.getAllAsync<ExistingRow>(
    `SELECT id, amount, type, merchant, timestamp, reference, accountLast4, currency, balance FROM transactions
     WHERE source IN ('import', 'pdf_import') AND amount = ? AND ABS(timestamp - ?) <= ?`,
    tx.amount,
    tx.timestamp,
    24 * 60 * 60 * 1000,
  );
  const sms = {
    amount: tx.amount,
    type,
    merchant: tx.merchant ?? null,
    timestamp: tx.timestamp,
    reference: tx.reference ?? null,
    accountLast4: tx.accountLast4 ?? null,
    currency: tx.currency ?? '₹',
    balance: tx.balance ?? null,
  };
  const match = rows
    .filter((row) => smsMatchesImport(sms, row))
    .sort((a, b) => Math.abs(a.timestamp - tx.timestamp) - Math.abs(b.timestamp - tx.timestamp))[0];
  if (!match) return null;
  await database.runAsync(
    `UPDATE transactions
       SET raw_sms = ?, reference = COALESCE(?, reference), merchant = COALESCE(merchant, ?), bankName = ?,
           accountLast4 = COALESCE(?, accountLast4), balance = ?, timestamp = ?, isFromCard = ?,
           account_currency = COALESCE(?, account_currency), is_manual = 0, source = 'sms'
     WHERE id = ?`,
    tx.smsBody ?? null,
    tx.reference ?? null,
    tx.merchant ?? null,
    tx.bankName,
    tx.accountLast4 ?? null,
    tx.balance ?? null,
    tx.timestamp,
    tx.isFromCard ? 1 : 0,
    tx.accountCurrency ?? null,
    match.id,
  );
  return match.id;
}

/**
 * `null` means a true no-op: reference-based duplicate or a hidden account — nothing in the
 * DB changed. `{ id, merged: true }` means an existing row (from the other source) was
 * updated in place rather than a new one inserted — callers must still refresh the store
 * (the DB did change) but must NOT treat it as a freshly-inserted transaction (no duplicate
 * notification, no self-transfer pairing). `{ id, merged: false }` is a normal new insert.
 */
export async function insertParsedTx(
  tx: ParsedTransaction,
  source: TxSource = 'sms',
): Promise<{ id: number; merged: boolean } | null> {
  await restoreGate;
  // A hidden account is the user saying "stop tracking this one" — new SMS from it
  // shouldn't get parsed into the ledger at all (distinct from delete, which soft-deletes
  // what's already there; hide just stops future intake).
  const hiddenKeys = await getHiddenAccountKeys();
  if (hiddenKeys.has(`${tx.bankName}|${tx.accountLast4 ?? ''}`)) {
    return null;
  }

  // Hide Merchant rule: drops matching SMS entirely, same mechanism as the hidden-account
  // check above — a deliberate "stop tracking this merchant" the user set from Rules.
  const privacyRules = await getMerchantPrivacyRules();
  if (isMerchantHidden(tx.merchant ?? null, privacyRules)) {
    return null;
  }

  // Amount → Transfer rule: large transactions the user has flagged should be excluded
  // from totals the same way a detected self-transfer is, without attempting to pair
  // them with an opposite transaction (see spec's Non-goals).
  const transferRules = await getAmountRules('transfer');
  const forcedTransfer = getTransferRuleMatch(tx.amount, transferRules);
  const effectiveTx = { ...tx, type: transferOutcome(tx.type, forcedTransfer).type };

  let { categoryId, subcategoryId } = await categorizeParsedTx(effectiveTx);
  if (forcedTransfer && categoryId === null) {
    categoryId = await getCategoryIdByName('Transfer');
  }
  const ruled = evaluateRules(await getSmartRules(), ruleTargetFor(tx));
  if (ruled.categoryId != null) {
    categoryId = ruled.categoryId;
    subcategoryId = null;
  }
  const outcome = transferOutcome(tx.type, forcedTransfer || ruled.transfer);
  const finalType = outcome.type;
  const excluded = ruled.exclude || outcome.exclude;
  const autoTags = [...new Set([...getAutoTags(tx.merchant), ...ruled.tags])];
  const notifApp = source === 'notification' ? tx.sender : null;

  if (source === 'sms') {
    const imported = await claimImportedRow(tx, finalType);
    if (imported != null) {
      if (tx.balance != null) {
        await updateAccountBalanceFromTx({
          bankName: tx.bankName,
          last4: tx.accountLast4 ?? null,
          balance: tx.balance,
          timestamp: tx.timestamp,
          isFromCard: tx.isFromCard ?? false,
        });
      }
      return { id: imported, merged: true };
    }
  }

  // After the claim, so an imported row with the same reference still gets its SMS
  if (tx.reference && (await isReferenceDuplicate(tx.reference, tx.amount, tx.type, tx.timestamp, tx.accountLast4 ?? null, finalType))) {
    return null;
  }

  // A retried notification must not book twice
  if (notifApp) {
    const database = await getDb();
    const replay = await database.getFirstAsync<{ id: number }>(
      `SELECT id FROM transactions WHERE source = 'notification' AND amount = ? AND timestamp = ? AND raw_sms = ? LIMIT 1`,
      [tx.amount, tx.timestamp, tx.smsBody],
    );
    if (replay) return null;
  }

  // Symmetric cross-source dedup: whichever source arrives second finds the first and
  // does NOT insert a second row. SMS content wins when both exist (SMS parsing is the
  // mature path), so an SMS landing on top of an existing notification row overwrites
  // that row's content in place; a notification landing on top of an SMS row is simply
  // dropped. The stored timestamp is whichever arrived first.
  const crossDup = await findCrossSourceDuplicate(
    {
      amount: tx.amount,
      type: effectiveTx.type,
      merchant: tx.merchant ?? null,
      timestamp: tx.timestamp,
      currency: tx.currency,
      accountLast4: tx.accountLast4,
      notifApp,
    },
    source,
  );
  if (crossDup) {
    if (source === 'sms') {
      await updateTx(crossDup.id, {
        amount: tx.amount,
        type: finalType,
        merchant: tx.merchant ?? crossDup.merchant,
        timestamp: Math.min(crossDup.timestamp, tx.timestamp),
        rawSms: tx.smsBody,
        reference: tx.reference ?? crossDup.reference,
        source: 'sms',
        // The merged row's identity must become the SMS's — the notification app's
        // bankName ('Google Pay') would otherwise stick around forever, breaking account
        // labels, hidden-account filtering (keyed on bankName|accountLast4), and balance sync.
        bankName: tx.bankName,
        accountLast4: tx.accountLast4 ?? null,
        ...(categoryId != null ? { categoryId, subcategoryId } : {}),
        ...(excluded ? { linkSettled: true } : {}),
      });
      return { id: crossDup.id, merged: true };
    }
    // Notification arriving second is dropped, but remembered so this app cannot match again
    const database = await getDb();
    await database.runAsync(`UPDATE transactions SET notif_apps = ? WHERE id = ?`, [
      [...crossDup.notifApps, notifApp].join(','),
      crossDup.id,
    ]);
    return null;
  }

  const newId = await insertTx({
    amount: tx.amount,
    type: finalType,
    merchant: tx.merchant ?? null,
    bankName: tx.bankName,
    accountLast4: tx.accountLast4 ?? null,
    timestamp: tx.timestamp,
    balance: tx.balance ?? null,
    currency: tx.currency ?? '₹',
    accountCurrency: tx.accountCurrency ?? null,
    isFromCard: tx.isFromCard ?? false,
    categoryId,
    subcategoryId,
    rawSms: tx.smsBody,
    reference: tx.reference ?? null,
    tags: autoTags.length > 0 ? autoTags : undefined,
    notes: ruled.note,
    linkSettled: excluded,
    isManual: false,
    source,
    notifApps: notifApp,
  });
  return { id: newId, merged: false };
}

export async function insertParsedTxs(
  txs: ParsedTransaction[],
  // Real progress signal (0..1) across both sequential passes below — lets callers
  // (e.g. onboarding's ScanningProgressScreen) drive a progress bar off actual DB
  // work instead of a guessed elapsed-time animation. Optional, so existing callers
  // (rescan.ts) are unaffected.
  onProgress?: (fraction: number) => void,
): Promise<void> {
  if (txs.length === 0) return;

  // Both sequential passes below (categorize, then insert) do comparable per-row DB
  // work, so we weight them evenly: categorize = first half of progress, insert =
  // second half. ponytail: a flat 50/50 split, not a measured weighting — good enough
  // to keep perceived progress honest; revisit if one pass empirically dominates.
  const totalSteps = txs.length * 2;
  const reportProgress = (step: number) => onProgress?.(Math.min(1, step / totalSteps));

  // Resolve categorization outside the transaction — SEQUENTIALLY. Promise.all here
  // fired thousands of concurrent statements (every call misses the ruleCache before
  // any lookup resolves), which both defeated the cache and could crash expo-sqlite
  // on large scans. Sequential, the cache limits DB reads to one per unique merchant.
  const ruleCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();
  const majorityCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();
  const wordMatchCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();

  // Same Amount → Transfer rule as insertParsedTx: force type=TRANSFER on matching rows
  // before categorization, so categorization (and its Transfer-category fallback) sees
  // the forced type — mirrors insertParsedTx's effectiveTx approach exactly.
  const transferRules = await getAmountRules('transfer');
  const forcedTransfers: boolean[] = [];
  const decisions: Array<{ categoryId: number | null; subcategoryId: number | null }> = [];
  for (let ci = 0; ci < txs.length; ci++) {
    const tx = txs[ci];
    const forcedTransfer = getTransferRuleMatch(tx.amount, transferRules);
    forcedTransfers.push(forcedTransfer);
    const effectiveTx = { ...tx, type: transferOutcome(tx.type, forcedTransfer).type };
    const decision = await categorizeParsedTx(effectiveTx, ruleCache, majorityCache, wordMatchCache);
    if (forcedTransfer && decision.categoryId === null) {
      decision.categoryId = await getCategoryIdByName('Transfer');
    }
    decisions.push(decision);
    reportProgress(ci + 1);
  }

  // Hide Merchant rule: same as insertParsedTx — drops matching rows entirely, checked
  // once up-front (like hiddenKeys below) rather than per-row.
  const privacyRules = await getMerchantPrivacyRules();

  const hiddenKeys = await getHiddenAccountKeys();
  const smartRules = await getSmartRules();

  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    for (let i = 0; i < txs.length; i++) {
      const tx = txs[i];
      // Reported unconditionally per iteration (top of loop, not after the insert) so
      // skipped rows (dup/hidden/merged — every `continue` below) still advance progress.
      reportProgress(txs.length + i + 1);
      // Same "hide stops intake" rule as insertParsedTx — checked once against an
      // in-memory Set rather than per-row, to keep this loop's per-iteration DB calls flat.
      if (hiddenKeys.has(`${tx.bankName}|${tx.accountLast4 ?? ''}`)) {
        continue;
      }
      // Hide Merchant rule: same drop-entirely behavior as insertParsedTx.
      if (isMerchantHidden(tx.merchant ?? null, privacyRules)) {
        continue;
      }
      // Same cross-source guard as insertParsedTx — a rescan re-reading the SMS for a
      // transaction already captured from an app notification must update that row,
      // not add a second one. This runs inside the open BEGIN; both statements are
      // plain runAsync on the same connection, so no nested transaction is created.
      // includeDeleted: true — a rescan must also see a soft-deleted cross-source row, so it
      // can recognize "the user already deleted this real-world transaction" and skip
      // re-inserting it, rather than only ever finding (and merging into) live rows.
      // An already-merged SMS keeps the earlier of the two timestamps, so match its body
      const merged = await database.getFirstAsync<{ id: number }>(
        `SELECT id FROM transactions
         WHERE source = 'sms' AND amount = ? AND notif_apps IS NOT NULL AND raw_sms = ? AND ABS(timestamp - ?) <= ? LIMIT 1`,
        [tx.amount, tx.smsBody, tx.timestamp, CROSS_SOURCE_WINDOW_MS],
      );
      if (merged) continue;
      const ruled = evaluateRules(smartRules, ruleTargetFor(tx));
      const outcome = transferOutcome(tx.type, forcedTransfers[i] || ruled.transfer);
      const excluded = ruled.exclude || outcome.exclude;
      if ((await claimImportedRow(tx, outcome.type)) != null) continue;
      // Same transfer reported by two senders; after the claim so an imported row gets its SMS
      if (tx.reference && (await isReferenceDuplicate(tx.reference, tx.amount, tx.type, tx.timestamp, tx.accountLast4 ?? null, outcome.type))) {
        continue;
      }
      const crossDup = await findCrossSourceDuplicate(
        {
          amount: tx.amount,
          type: outcome.type,
          merchant: tx.merchant ?? null,
          timestamp: tx.timestamp,
          currency: tx.currency,
          accountLast4: tx.accountLast4,
        },
        'sms',
        { includeDeleted: true },
      );
      if (crossDup) {
        if (crossDup.deletedAt != null) {
          // The user already deleted the notification-sourced transaction this SMS
          // represents. Deletions must survive every scan — do not resurrect it by
          // inserting a fresh SMS-sourced row for the same real-world transaction.
          continue;
        }
        await database.runAsync(
          `UPDATE transactions
             SET amount = ?, type = ?, merchant = ?, timestamp = ?, raw_sms = ?, reference = ?, bankName = ?, accountLast4 = ?, source = 'sms',
                 link_settled = CASE WHEN ? THEN 1 ELSE link_settled END
           WHERE id = ?`,
          tx.amount,
          outcome.type,
          tx.merchant ?? crossDup.merchant,
          Math.min(crossDup.timestamp, tx.timestamp),
          tx.smsBody ?? null,
          tx.reference ?? crossDup.reference,
          tx.bankName,
          tx.accountLast4 ?? null,
          excluded ? 1 : 0,
          crossDup.id,
        );
        continue;
      }
      const categoryId = ruled.categoryId ?? decisions[i].categoryId;
      const subcategoryId = ruled.categoryId != null ? null : decisions[i].subcategoryId;
      const autoTags = [...new Set([...getAutoTags(tx.merchant), ...ruled.tags])];
      await database.runAsync(
        `INSERT INTO transactions
           (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency, isFromCard,
            category_id, subcategory_id, tags, raw_sms, reference, account_currency, is_manual, notes, link_settled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        tx.amount,
        outcome.type,
        tx.merchant ?? null,
        tx.bankName,
        tx.accountLast4 ?? null,
        tx.timestamp,
        tx.balance ?? null,
        tx.currency ?? '₹',
        tx.isFromCard ? 1 : 0,
        categoryId,
        subcategoryId,
        autoTags.length > 0 ? JSON.stringify(autoTags) : null,
        tx.smsBody ?? null,
        tx.reference ?? null,
        tx.accountCurrency ?? null,
        ruled.note,
        excluded ? 1 : 0,
      );
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }

  // Balance sync runs after commit, sequentially (same rationale as categorization
  // above) — each call is timestamp-guarded so processing order doesn't matter.
  for (const tx of txs) {
    if (tx.balance == null) continue;
    await updateAccountBalanceFromTx({
      bankName: tx.bankName,
      last4: tx.accountLast4 ?? null,
      balance: tx.balance,
      timestamp: tx.timestamp,
      isFromCard: tx.isFromCard ?? false,
    });
  }
}

export interface GpayPdfImportResult {
  inserted: number;
  merchantsUpdated: number;
  unchanged: number;
}

export async function findSameDayAmountMatch(
  amount: number,
  type: TransactionType,
  timestamp: number,
  options?: { includeDeleted?: boolean; excludeIds?: Set<number>; reference?: string | null },
): Promise<TxRecord | null> {
  const dayStart = new Date(timestamp);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const deletedClause = options?.includeDeleted ? '' : 'AND deleted_at IS NULL';
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM transactions
     WHERE amount = ? AND type = ? ${deletedClause} AND timestamp >= ? AND timestamp < ?
     ORDER BY id`,
    amount,
    type,
    dayStart.getTime(),
    dayEnd.getTime(),
  );
  const ref = options?.reference;
  const match = rows
    .map(rowToTxRecord)
    .find((r) => !options?.excludeIds?.has(r.id) && !(ref && r.reference && r.reference !== ref));
  return match ?? null;
}

/**
 * Applies parsed Google Pay statement rows (see services/imports/gpayPdf.ts). Dedup is
 * reference-first, not fuzzy: the PDF's "UPI Transaction ID" is the same NPCI RRN the bank
 * SMS parser already extracts into ParsedTransaction.reference (see UPI_REF in
 * CompiledPatterns.ts), so an exact reference+amount+type match is a reliable identity check —
 * with a one-to-one same-amount/type/day fallback (soft-deleted rows included) when the
 * reference misses.
 *
 * On a match, the existing row's merchant is overwritten with the PDF's fuller name (the PDF
 * always has the complete payee name; SMS text is often truncated) — category/notes/tags are
 * left untouched. Once a transaction's merchant comes from a PDF import, it stays that way:
 * a later SMS for the same reference just hits isReferenceDuplicate's plain skip and never
 * touches merchant, so the PDF's name wins for good, including for SMS ingested after this
 * import runs.
 */
export async function applyGpayPdfImport(rows: GpayPdfRow[]): Promise<GpayPdfImportResult> {
  if (rows.length === 0) return { inserted: 0, merchantsUpdated: 0, unchanged: 0 };

  const hiddenKeys = await getHiddenAccountKeys();

  // Sequential, not Promise.all — same rationale as insertParsedTxs: concurrent expo-sqlite
  // reads/writes crash on large batches and defeat these caches.
  const ruleCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();
  const majorityCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();

  const database = await getDb();
  let inserted = 0;
  let merchantsUpdated = 0;
  let unchanged = 0;
  const claimed = new Set<number>();

  await database.runAsync('BEGIN');
  try {
    for (const row of rows) {
      if (hiddenKeys.has(`${row.bankName}|${row.accountLast4 ?? ''}`)) continue;

      const match = await findTxByReference(row.reference, row.amount, row.type, row.timestamp);
      if (match) {
        claimed.add(match.id);
        if (match.merchant !== row.merchant) {
          await database.runAsync(`UPDATE transactions SET merchant = ? WHERE id = ?`, row.merchant, match.id);
          merchantsUpdated++;
        } else {
          unchanged++;
        }
        continue;
      }

      const sameDay = await findSameDayAmountMatch(row.amount, row.type, row.timestamp, {
        includeDeleted: true,
        excludeIds: claimed,
        reference: row.reference,
      });
      if (sameDay) {
        claimed.add(sameDay.id);
        unchanged++;
        continue;
      }

      const parsedTx: ParsedTransaction = {
        amount: row.amount,
        type: row.type,
        merchant: row.merchant,
        reference: row.reference,
        accountLast4: row.accountLast4,
        balance: null,
        smsBody: '',
        sender: 'Google Pay statement import',
        timestamp: row.timestamp,
        bankName: row.bankName,
      };
      const { categoryId, subcategoryId } = await categorizeParsedTx(parsedTx, ruleCache, majorityCache);
      const autoTags = getAutoTags(row.merchant);

      const res = await database.runAsync(
        `INSERT INTO transactions
           (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency, isFromCard,
            category_id, subcategory_id, tags, reference, is_manual, source)
         VALUES (?, ?, ?, ?, ?, ?, NULL, '₹', 0, ?, ?, ?, ?, 0, 'pdf_import')`,
        row.amount,
        row.type,
        row.merchant,
        row.bankName,
        row.accountLast4,
        row.timestamp,
        categoryId,
        subcategoryId,
        autoTags.length > 0 ? JSON.stringify(autoTags) : null,
        row.reference,
      );
      claimed.add(res.lastInsertRowId);
      inserted++;
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }

  return { inserted, merchantsUpdated, unchanged };
}

export async function updateTx(id: number, patch: TxPatch): Promise<void> {
  const database = await getDb();
  const fields: string[] = [];
  const values: unknown[] = [];

  type ColumnEntry = [keyof TxPatch, string, (v: unknown) => unknown];
  const columnMap: ColumnEntry[] = [
    ['amount', 'amount', (v) => v],
    ['type', 'type', (v) => v],
    ['merchant', 'merchant', (v) => v],
    ['timestamp', 'timestamp', (v) => v],
    ['categoryId', 'category_id', (v) => v],
    ['subcategoryId', 'subcategory_id', (v) => v],
    ['notes', 'notes', (v) => v],
    ['tags', 'tags', (v) => JSON.stringify(v)],
    ['recurring', 'recurring', (v) => (v ? 1 : 0)],
    ['linkType', 'link_type', (v) => v],
    ['linkPartnerId', 'link_partner_id', (v) => v],
    ['linkSettled', 'link_settled', (v) => (v ? 1 : 0)],
    ['groupId', 'group_id', (v) => v],
    ['isSplitChild', 'is_split_child', (v) => (v ? 1 : 0)],
    ['splitParentId', 'split_parent_id', (v) => v],
    ['deletedAt', 'deleted_at', (v) => v],
    ['lat', 'lat', (v) => v],
    ['lng', 'lng', (v) => v],
    ['originalType', 'original_type', (v) => v],
    ['rawSms', 'raw_sms', (v) => v],
    ['reference', 'reference', (v) => v],
    ['bankName', 'bankName', (v) => v],
    ['accountLast4', 'accountLast4', (v) => v],
    ['source', 'source', (v) => v],
  ];

  for (const [key, column, transform] of columnMap) {
    if (key in patch) {
      fields.push(`${column} = ?`);
      values.push(transform(patch[key]));
    }
  }

  if (fields.length === 0) return;
  values.push(id);
  await database.runAsync(
    `UPDATE transactions SET ${fields.join(', ')} WHERE id = ?`,
    ...(values as (string | number | null)[]),
  );
}

export const TRANSFER_TAG = 'transfer';

/** A leg Raqm created for a transfer, which has no meaning without the other side. */
const isTransferLeg = (tx: TxRecord) => tx.isManual && tx.tags.includes(TRANSFER_TAG);

async function transferPartner(tx: TxRecord): Promise<TxRecord | null> {
  if (tx.linkType !== 'self_transfer' || tx.linkPartnerId == null) return null;
  return getTxById(tx.linkPartnerId);
}

/** Clears a removed row's links; a created transfer leg keeps its own so a restore never counts it. */
async function clearLinksInTx(database: SQLite.SQLiteDatabase, tx: TxRecord): Promise<void> {
  const partner = tx.linkPartnerId != null ? await getTxById(tx.linkPartnerId) : null;
  for (const row of [tx, partner]) {
    if (!row || (row !== tx && row.linkPartnerId !== tx.id)) continue;
    if (tx.linkType === 'self_transfer' && isTransferLeg(row)) continue;
    await database.runAsync(
      `UPDATE transactions SET link_type = NULL, link_partner_id = NULL, link_settled = 0 WHERE id = ?`,
      row.id,
    );
  }
}

/** Soft-deletes the created leg when its other side is unlinked, split or merged. */
async function dropTransferLegInTx(database: SQLite.SQLiteDatabase, tx: TxRecord): Promise<void> {
  const partner = await transferPartner(tx);
  if (partner && isTransferLeg(partner)) {
    await database.runAsync(`UPDATE transactions SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`, [Date.now(), partner.id]);
  }
}

export async function softDeleteTx(id: number): Promise<void> {
  const database = await getDb();
  const tx = await getTxById(id);
  await database.runAsync(`UPDATE transactions SET deleted_at = ? WHERE id = ?`, Date.now(), id);
  if (!tx) return;
  const partner = await transferPartner(tx);
  if (!partner) return;
  if (isTransferLeg(partner)) {
    await dropTransferLegInTx(database, tx);
  } else if (isTransferLeg(tx)) {
    // The real transaction counts again; the deleted leg keeps its link so restore can rejoin them
    await database.runAsync(`UPDATE transactions SET link_type = NULL, link_partner_id = NULL WHERE id = ?`, partner.id);
  }
}

export async function restoreTx(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE transactions SET deleted_at = NULL WHERE id = ?`, id);
  const tx = await getTxById(id);
  const partner = tx ? await transferPartner(tx) : null;
  if (!tx || !partner) return;
  if (isTransferLeg(partner)) {
    await database.runAsync(`UPDATE transactions SET deleted_at = NULL WHERE id = ? AND link_partner_id = ?`, [partner.id, id]);
  } else if (isTransferLeg(tx) && partner.linkType == null && partner.deletedAt == null) {
    await database.runAsync(`UPDATE transactions SET link_type = 'self_transfer', link_partner_id = ? WHERE id = ?`, [id, partner.id]);
  }
}

export interface TransferAccount {
  bankName: string;
  last4: string | null;
  isCard: boolean;
}

async function linkTransferInTx(database: SQLite.SQLiteDatabase, fromId: number, toId: number): Promise<void> {
  await database.runAsync(`UPDATE transactions SET link_type = 'self_transfer', link_partner_id = ? WHERE id = ?`, [toId, fromId]);
  await database.runAsync(`UPDATE transactions SET link_type = 'self_transfer', link_partner_id = ? WHERE id = ?`, [fromId, toId]);
}

/** Both sides of a hand-entered transfer, linked so neither counts as spend or income. */
export async function createTransfer(input: {
  from: TransferAccount;
  to: TransferAccount;
  amount: number;
  currency: string;
  timestamp: number;
  note?: string | null;
}): Promise<void> {
  const { from, to } = input;
  if (!(input.amount > 0)) throw new Error('Enter a valid amount');
  if (from.bankName === to.bankName && from.last4 === to.last4) throw new Error('Pick two different accounts');
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    const leg = (account: TransferAccount, type: TransactionType, other: TransferAccount) => insertTx({
      amount: input.amount,
      type,
      merchant: `${type === TransactionType.INCOME ? 'From' : 'To'} ${other.bankName}`,
      bankName: account.bankName,
      accountLast4: account.last4,
      isFromCard: account.isCard,
      timestamp: input.timestamp,
      currency: input.currency,
      notes: input.note ?? null,
      tags: [TRANSFER_TAG],
      isManual: true,
    });
    const fromId = await leg(from, TransactionType.TRANSFER, to);
    const toId = await leg(to, TransactionType.INCOME, from);
    await linkTransferInTx(database, fromId, toId);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/** Turns a withdrawal into a transfer to the cash wallet; false when it is already linked. */
export async function moveToCash(txId: number): Promise<boolean> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    const tx = await getTxById(txId);
    if (!tx || tx.deletedAt != null || tx.linkType != null || tx.linkPartnerId != null || !isDebitType(tx.type) || tx.bankName === CASH_ACCOUNT) {
      await database.runAsync('ROLLBACK');
      return false;
    }
    const cashId = await insertTx({
      amount: tx.amount,
      type: TransactionType.INCOME,
      merchant: 'ATM withdrawal',
      bankName: CASH_ACCOUNT,
      timestamp: tx.timestamp,
      currency: tx.currency,
      tags: [TRANSFER_TAG],
      isManual: true,
    });
    await linkTransferInTx(database, tx.id, cashId);
    await database.runAsync('COMMIT');
    return true;
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

// ── Plan 2: Categories, subcategories, rules, seeding ─────────────────────────

type CategoryDirection = 'expense' | 'income' | 'both';

// Expense/income are genuinely different vocabularies (Groceries vs Salary) — a single
// flat list shown regardless of transaction direction meant the category picker offered
// nonsense choices for credits. 'both' categories (Gifts, Investments, Other) can go
// either way and show up for both directions.
const DEFAULT_CATEGORIES: [string, string, CategoryDirection][] = [
  // Expense
  ['Food and Drink', '🍔', 'expense'],
  ['Groceries', '🛒', 'expense'],
  ['Transportation', '🚕', 'expense'],
  ['Shopping', '🛍️', 'expense'],
  ['Bills', '📱', 'expense'],
  ['Rent & Housing', '🏠', 'expense'],
  ['Health', '💊', 'expense'],
  ['Entertainment', '🎬', 'expense'],
  ['Travel', '✈️', 'expense'],
  ['Education', '📚', 'expense'],
  ['Personal Care', '👤', 'expense'],
  ['EMI', '💳', 'expense'],
  ['Fuel', '⛽', 'expense'],
  ['Transfer', '🔁', 'expense'],
  // Both
  ['Investment', '📈', 'both'],
  ['Gifts', '🎁', 'both'],
  ['Other', '📦', 'both'],
  // Income / credit
  ['Salary', '💰', 'income'],
  ['A/C Transfer', '🔄', 'income'],
  ['Bank Deposit', '🏦', 'income'],
  ['Bill Payment', '🧾', 'income'],
  ['Business', '🏪', 'income'],
  ['Credit', '➕', 'income'],
  ['Interest', '🐖', 'income'],
  ['Loan', '🤝', 'income'],
  ['Recharge', '🔋', 'income'],
  ['Refund', '↩️', 'income'],
  ['Reimbursement', '📝', 'income'],
  ['Rewards', '⭐', 'income'],
];

// Categories added in migration v8 (see runMigrations) — backfilled for an install
// already seeded under the old flat list. Kept separate from DEFAULT_CATEGORIES (which
// only runs on a truly empty categories table) so the two lists' purposes don't blur.
const NEW_V8_CATEGORIES: [string, string, CategoryDirection][] = [
  ['EMI', '💳', 'expense'],
  ['Fuel', '⛽', 'expense'],
  ['Transfer', '🔁', 'expense'],
  ['A/C Transfer', '🔄', 'income'],
  ['Bank Deposit', '🏦', 'income'],
  ['Bill Payment', '🧾', 'income'],
  ['Business', '🏪', 'income'],
  ['Credit', '➕', 'income'],
  ['Interest', '🐖', 'income'],
  ['Loan', '🤝', 'income'],
  ['Recharge', '🔋', 'income'],
  ['Refund', '↩️', 'income'],
  ['Reimbursement', '📝', 'income'],
  ['Rewards', '⭐', 'income'],
];

const DEFAULT_SUBCATEGORIES: [string, string[]][] = [
  ['Food and Drink', ['Restaurants', 'Delivery', 'Coffee']],
  ['Groceries', ['Supermarket', 'Vegetables', 'Meat']],
  ['Transportation', ['Cab', 'Public Transit']],
  ['Bills', ['Electricity', 'Internet', 'Mobile']],
  ['Entertainment', ['Streaming', 'Movies', 'Games']],
];

const DEFAULT_GROCERY_LISTS = ['Weekly Groceries', 'Monthly Staples', 'Household', 'Personal Care'];

export async function seedDefaults(): Promise<void> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    const catCountRow = await database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count FROM categories`,
    );
    if ((catCountRow?.count ?? 0) === 0) {
      const idByName = new Map<string, number>();
      for (const [name, emoji, direction] of DEFAULT_CATEGORIES) {
        const result = await database.runAsync(
          `INSERT INTO categories (name, emoji, is_custom, direction, default_key) VALUES (?, ?, 0, ?, ?)`,
          name,
          emoji,
          direction,
          name,
        );
        idByName.set(name, result.lastInsertRowId);
      }
      for (const [parentName, children] of DEFAULT_SUBCATEGORIES) {
        const categoryId = idByName.get(parentName);
        if (categoryId === undefined) continue;
        for (const child of children) {
          await database.runAsync(
            `INSERT INTO subcategories (category_id, name, is_custom) VALUES (?, ?, 0)`,
            categoryId,
            child,
          );
        }
      }
    }

    const listCountRow = await database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count FROM grocery_lists`,
    );
    if ((listCountRow?.count ?? 0) === 0) {
      for (const name of DEFAULT_GROCERY_LISTS) {
        await database.runAsync(
          `INSERT INTO grocery_lists (name, budget_cap, completed_at) VALUES (?, NULL, NULL)`,
          name,
        );
      }
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/**
 * `direction` filters to categories relevant for that transaction direction — 'expense'
 * or 'income' returns matching-direction categories plus 'both' ones; omit it to get
 * every category (used by Settings/budgets, which iterate all categories regardless
 * of direction).
 */
export async function getCategories(direction?: 'expense' | 'income'): Promise<Category[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number; name: string; emoji: string; is_custom: number; direction: string; default_key: string | null; hidden: number;
  }>(
    `SELECT id, name, emoji, is_custom, direction, default_key, hidden FROM categories
     ${direction ? "WHERE direction = ? OR direction = 'both'" : ''} ORDER BY IFNULL(sort_order, 1000000), id`,
    direction ? [direction] : [],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    key: r.default_key ?? r.name,
    hidden: r.hidden === 1,
    emoji: r.emoji,
    isCustom: r.is_custom === 1,
    direction: r.direction as Category['direction'],
  }));
}

function clearCategoryCaches(): void {
  cachedSalaryCategoryId = undefined;
  categoryIdByNameCache.clear();
  wordMatchRulesCache = null;
  wordMatchLowerCache = null;
  smartRulesCache = null;
}

export async function renameCategory(id: number, name: string): Promise<void> {
  const database = await getDb();
  const clash = await database.getFirstAsync<{ id: number }>(
    `SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?`,
    [name, id],
  );
  if (clash) throw new Error(`A category named "${name}" already exists`);
  await database.runAsync(`UPDATE categories SET name = ? WHERE id = ?`, [name, id]);
  clearCategoryCaches();
}

/** Hidden categories leave the pickers but keep labelling past transactions. */
export async function setCategoryHidden(id: number, hidden: boolean): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE categories SET hidden = ? WHERE id = ?`, [hidden ? 1 : 0, id]);
}

export async function reorderCategories(orderedIds: number[]): Promise<void> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await database.runAsync(`UPDATE categories SET sort_order = ? WHERE id = ?`, [i, orderedIds[i]]);
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function countCategoryTxs(id: number): Promise<number> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions WHERE category_id = ? AND deleted_at IS NULL`,
    [id],
  );
  return row?.n ?? 0;
}

/** Custom categories only; transactions and rules move to the replacement, its budget is dropped. */
export async function deleteCategory(id: number, replacementId: number | null): Promise<void> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ is_custom: number }>(`SELECT is_custom FROM categories WHERE id = ?`, [id]);
  if (row?.is_custom !== 1) throw new Error('Built-in categories can be hidden, not deleted');
  if (replacementId === id) throw new Error('Pick a different category');
  await database.runAsync('BEGIN');
  try {
    await database.runAsync(
      `UPDATE transactions SET category_id = ?, subcategory_id = NULL WHERE category_id = ?`,
      [replacementId, id],
    );
    for (const table of ['category_rules', 'word_match_rules']) {
      if (replacementId == null) {
        await database.runAsync(`DELETE FROM ${table} WHERE category_id = ?`, [id]);
      } else {
        await database.runAsync(
          `UPDATE ${table} SET category_id = ?, subcategory_id = NULL WHERE category_id = ?`,
          [replacementId, id],
        );
      }
    }
    await database.runAsync(`DELETE FROM budgets WHERE category_id = ?`, [id]);
    await database.runAsync(`UPDATE reminders SET category_id = ? WHERE category_id = ?`, [replacementId, id]);
    for (const rule of await getSmartRules()) {
      if (!rule.actions.some((a) => a.type === 'category' && a.categoryId === id)) continue;
      const actions = rule.actions.flatMap((a): RuleAction[] => {
        if (a.type !== 'category' || a.categoryId !== id) return [a];
        return replacementId == null ? [] : [{ type: 'category', categoryId: replacementId }];
      });
      await database.runAsync(`UPDATE smart_rules SET actions = ? WHERE id = ?`, [JSON.stringify(actions), rule.id]);
    }
    for (const budget of await getNamedBudgets()) {
      if (!budget.categoryIds.includes(id)) continue;
      const ids = [...new Set(budget.categoryIds.flatMap((c) => (c !== id ? [c] : replacementId == null ? [] : [replacementId])))];
      if (ids.length === 0) await database.runAsync(`DELETE FROM named_budgets WHERE id = ?`, budget.id);
      else await database.runAsync(`UPDATE named_budgets SET category_ids = ? WHERE id = ?`, [JSON.stringify(ids), budget.id]);
    }
    await database.runAsync(`DELETE FROM subcategories WHERE category_id = ?`, [id]);
    await database.runAsync(`DELETE FROM categories WHERE id = ?`, [id]);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
  clearCategoryCaches();
}

export interface TagUsage {
  name: string;
  count: number;
  hidden: boolean;
}

async function getStringList(key: string): Promise<string[]> {
  return parseTags(await getSetting(key));
}

export async function getTags(): Promise<TagUsage[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ tags: string }>(
    `SELECT tags FROM transactions WHERE tags IS NOT NULL AND tags != '[]' AND deleted_at IS NULL`,
  );
  const hidden = new Set((await getStringList('hidden_tags')).map((t) => t.toLowerCase()));
  const byKey = new Map<string, TagUsage>();
  for (const row of rows) {
    for (const name of parseTags(row.tags)) {
      if (name === SPLIT_CASH_TAG) continue;
      const key = name.toLowerCase();
      const found = byKey.get(key);
      if (found) found.count++;
      else byKey.set(key, { name, count: 1, hidden: hidden.has(key) });
    }
  }
  return orderTags(Array.from(byKey.values()), await getStringList('tag_order'));
}

export async function setTagOrder(names: string[]): Promise<void> {
  await setSetting('tag_order', JSON.stringify(names));
}

export async function setTagHidden(name: string, hidden: boolean): Promise<void> {
  const rest = (await getStringList('hidden_tags')).filter((t) => t.toLowerCase() !== name.toLowerCase());
  await setSetting('hidden_tags', JSON.stringify(hidden ? [...rest, name] : rest));
}

/** Renames, or removes when `to` is null, on every row including soft-deleted ones. */
export async function rewriteTag(from: string, to: string | null): Promise<void> {
  if (from === SPLIT_CASH_TAG || to === SPLIT_CASH_TAG) throw new Error('That tag is used by Split');
  const database = await getDb();
  const rows = await database.getAllAsync<{ id: number; tags: string }>(
    `SELECT id, tags FROM transactions WHERE tags IS NOT NULL AND tags != '[]'`,
  );
  await database.runAsync('BEGIN');
  try {
    for (const row of rows) {
      const tags = parseTags(row.tags);
      if (!tags.some((t) => t.toLowerCase() === from.toLowerCase())) continue;
      await database.runAsync(`UPDATE transactions SET tags = ? WHERE id = ?`, [
        JSON.stringify(rewriteTags(tags, from, to)),
        row.id,
      ]);
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
  for (const key of ['tag_order', 'hidden_tags']) {
    await setSetting(key, JSON.stringify(rewriteTags(await getStringList(key), from, to)));
  }
}

export async function getSubcategories(categoryId: number): Promise<Subcategory[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ id: number; category_id: number; name: string; is_custom: number }>(
    `SELECT id, category_id, name, is_custom FROM subcategories WHERE category_id = ? ORDER BY id ASC`,
    categoryId,
  );
  return rows.map((r) => ({ id: r.id, categoryId: r.category_id, name: r.name, isCustom: r.is_custom === 1 }));
}

export async function addCategory(
  name: string,
  emoji: string,
  direction: Category['direction'] = 'both',
): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO categories (name, emoji, is_custom, direction) VALUES (?, ?, 1, ?)`,
    name,
    emoji,
    direction,
  );
  return result.lastInsertRowId;
}

export async function addSubcategory(categoryId: number, name: string): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO subcategories (category_id, name, is_custom) VALUES (?, ?, 1)`,
    categoryId,
    name,
  );
  return result.lastInsertRowId;
}

export async function deleteSubcategory(subcategoryId: number): Promise<void> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    await database.runAsync(
      `UPDATE transactions SET subcategory_id = NULL WHERE subcategory_id = ?`,
      subcategoryId,
    );
    await database.runAsync(
      `UPDATE category_rules SET subcategory_id = NULL WHERE subcategory_id = ?`,
      subcategoryId,
    );
    await database.runAsync(`DELETE FROM subcategories WHERE id = ?`, subcategoryId);
    await database.runAsync('COMMIT');
  } catch (err) {
    await database.runAsync('ROLLBACK');
    throw err;
  }
}

export async function getCategoryRuleForMerchant(
  merchant: string,
): Promise<{ categoryId: number; subcategoryId: number | null } | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ category_id: number; subcategory_id: number | null }>(
    `SELECT category_id, subcategory_id FROM category_rules WHERE LOWER(merchant_pattern) = LOWER(?) LIMIT 1`,
    merchant,
  );
  if (!row) return null;
  return { categoryId: row.category_id, subcategoryId: row.subcategory_id };
}

export async function upsertCategoryRule(
  merchantPattern: string,
  categoryId: number,
  subcategoryId: number | null,
): Promise<void> {
  const database = await getDb();
  const existing = await database.getFirstAsync<{ id: number }>(
    `SELECT id FROM category_rules WHERE LOWER(merchant_pattern) = LOWER(?) LIMIT 1`,
    merchantPattern,
  );
  if (existing) {
    await database.runAsync(
      `UPDATE category_rules SET category_id = ?, subcategory_id = ? WHERE id = ?`,
      categoryId,
      subcategoryId,
      existing.id,
    );
  } else {
    await database.runAsync(
      `INSERT INTO category_rules (merchant_pattern, category_id, subcategory_id) VALUES (?, ?, ?)`,
      merchantPattern,
      categoryId,
      subcategoryId,
    );
  }
}

export interface CategoryRule {
  id: number;
  merchantPattern: string;
  categoryId: number;
  categoryName: string;
  subcategoryId: number | null;
  subcategoryName: string | null;
}

export interface WordMatchRule {
  id: number;
  pattern: string;
  categoryId: number;
  categoryName: string;
  subcategoryId: number | null;
  subcategoryName: string | null;
  priority: number;
}

/** Case-insensitive substring match — the same rule used for every "pattern" field in this feature. */
export function matchesPattern(pattern: string, merchant: string | null): boolean {
  if (!merchant) return false;
  return merchant.toLowerCase().includes(pattern.toLowerCase());
}

export async function getCategoryRules(): Promise<CategoryRule[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    merchant_pattern: string;
    category_id: number;
    category_name: string;
    subcategory_id: number | null;
    subcategory_name: string | null;
  }>(
    `SELECT cr.id, cr.merchant_pattern, cr.category_id, c.name AS category_name,
            cr.subcategory_id, s.name AS subcategory_name
     FROM category_rules cr
     JOIN categories c ON c.id = cr.category_id
     LEFT JOIN subcategories s ON s.id = cr.subcategory_id
     ORDER BY cr.id DESC`,
  );
  return rows.map((row) => ({
    id: row.id,
    merchantPattern: row.merchant_pattern,
    categoryId: row.category_id,
    categoryName: row.category_name,
    subcategoryId: row.subcategory_id,
    subcategoryName: row.subcategory_name,
  }));
}

export async function deleteCategoryRule(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM category_rules WHERE id = ?`, id);
}

// Rules only change via the Rules screen (upsert/delete/reorder below), so this cache
// mirrors categoryIdByNameCache/cachedSalaryCategoryId's pattern: read once, invalidate on
// write. Without it, getWordMatchCategoryForMerchant (called on every categorized
// transaction, including the live-SMS-notification path) re-queried word_match_rules on
// every single insert even though the rules almost never change.
let wordMatchRulesCache: WordMatchRule[] | null = null;

export async function getWordMatchRules(): Promise<WordMatchRule[]> {
  if (wordMatchRulesCache) return wordMatchRulesCache;
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    pattern: string;
    category_id: number;
    category_name: string;
    subcategory_id: number | null;
    subcategory_name: string | null;
    priority: number;
  }>(
    `SELECT wr.id, wr.pattern, wr.category_id, c.name AS category_name,
            wr.subcategory_id, s.name AS subcategory_name, wr.priority
     FROM word_match_rules wr
     JOIN categories c ON c.id = wr.category_id
     LEFT JOIN subcategories s ON s.id = wr.subcategory_id
     ORDER BY wr.priority ASC`,
  );
  wordMatchRulesCache = rows.map((row) => ({
    id: row.id,
    pattern: row.pattern,
    categoryId: row.category_id,
    categoryName: row.category_name,
    subcategoryId: row.subcategory_id,
    subcategoryName: row.subcategory_name,
    priority: row.priority,
  }));
  return wordMatchRulesCache;
}

export async function upsertWordMatchRule(
  id: number | null,
  pattern: string,
  categoryId: number,
  subcategoryId: number | null,
): Promise<void> {
  const database = await getDb();
  if (id != null) {
    await database.runAsync(
      `UPDATE word_match_rules SET pattern = ?, category_id = ?, subcategory_id = ? WHERE id = ?`,
      pattern,
      categoryId,
      subcategoryId,
      id,
    );
    wordMatchRulesCache = null;
    wordMatchLowerCache = null;
    return;
  }
  const maxRow = await database.getFirstAsync<{ maxPriority: number | null }>(
    `SELECT MAX(priority) AS maxPriority FROM word_match_rules`,
  );
  const nextPriority = (maxRow?.maxPriority ?? -1) + 1;
  await database.runAsync(
    `INSERT INTO word_match_rules (pattern, category_id, subcategory_id, priority) VALUES (?, ?, ?, ?)`,
    pattern,
    categoryId,
    subcategoryId,
    nextPriority,
  );
  wordMatchRulesCache = null;
  wordMatchLowerCache = null;
}

export async function deleteWordMatchRule(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM word_match_rules WHERE id = ?`, id);
  wordMatchRulesCache = null;
  wordMatchLowerCache = null;
}

export async function reorderWordMatchRules(orderedIds: number[]): Promise<void> {
  const database = await getDb();
  await database.runAsync(`BEGIN`);
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await database.runAsync(`UPDATE word_match_rules SET priority = ? WHERE id = ?`, i, orderedIds[i]);
    }
    await database.runAsync(`COMMIT`);
  } catch (e) {
    await database.runAsync(`ROLLBACK`);
    throw e;
  }
  wordMatchRulesCache = null;
  wordMatchLowerCache = null;
}

// Precomputed lowercase index for the word-match hot path (called on every categorized
// transaction). Without this, matching against N rules re-lowercased both the merchant
// string AND every rule's pattern on every single comparison — wasted allocations that grow
// directly with N. Built once from wordMatchRulesCache and invalidated in lockstep with it.
// ponytail: still an O(N) substring scan per merchant (N = rule count), not O(1) — fine while
// N stays in the low hundreds. If the rule set grows into the thousands (e.g. an
// auto-learning categorizer keeps adding rules), replace this with an Aho-Corasick/trie
// multi-pattern automaton, which matches in time proportional to the merchant string length
// regardless of N.
let wordMatchLowerCache: { patternLower: string; categoryId: number; subcategoryId: number | null }[] | null = null;

export async function getWordMatchCategoryForMerchant(
  merchant: string,
): Promise<{ categoryId: number; subcategoryId: number | null } | null> {
  if (!wordMatchLowerCache) {
    const rules = await getWordMatchRules();
    wordMatchLowerCache = rules.map((r) => ({
      patternLower: r.pattern.toLowerCase(),
      categoryId: r.categoryId,
      subcategoryId: r.subcategoryId,
    }));
  }
  const merchantLower = merchant.toLowerCase();
  const hit = wordMatchLowerCache.find((r) => merchantLower.includes(r.patternLower));
  return hit ? { categoryId: hit.categoryId, subcategoryId: hit.subcategoryId } : null;
}

export interface MerchantPrivacyRule {
  id: number;
  merchantPattern: string;
  hide: boolean;
  excludeFromBudget: boolean;
}

export function isMerchantHidden(merchant: string | null, rules: MerchantPrivacyRule[]): boolean {
  return rules.some((r) => r.hide && matchesPattern(r.merchantPattern, merchant));
}

export function isMerchantExcludedFromBudget(merchant: string | null, rules: MerchantPrivacyRule[]): boolean {
  return rules.some((r) => r.excludeFromBudget && matchesPattern(r.merchantPattern, merchant));
}

export async function getMerchantPrivacyRules(): Promise<MerchantPrivacyRule[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    merchant_pattern: string;
    hide: number;
    exclude_from_budget: number;
  }>(`SELECT id, merchant_pattern, hide, exclude_from_budget FROM merchant_privacy_rules ORDER BY id DESC`);
  return rows.map((r) => ({
    id: r.id,
    merchantPattern: r.merchant_pattern,
    hide: r.hide === 1,
    excludeFromBudget: r.exclude_from_budget === 1,
  }));
}

export async function upsertMerchantPrivacyRule(
  id: number | null,
  merchantPattern: string,
  hide: boolean,
  excludeFromBudget: boolean,
): Promise<void> {
  const database = await getDb();
  if (id != null) {
    await database.runAsync(
      `UPDATE merchant_privacy_rules SET merchant_pattern = ?, hide = ?, exclude_from_budget = ? WHERE id = ?`,
      merchantPattern,
      hide ? 1 : 0,
      excludeFromBudget ? 1 : 0,
      id,
    );
    return;
  }
  await database.runAsync(
    `INSERT INTO merchant_privacy_rules (merchant_pattern, hide, exclude_from_budget) VALUES (?, ?, ?)`,
    merchantPattern,
    hide ? 1 : 0,
    excludeFromBudget ? 1 : 0,
  );
}

export async function deleteMerchantPrivacyRule(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM merchant_privacy_rules WHERE id = ?`, id);
}

export type AmountRuleKind = 'mask' | 'transfer';
export type AmountRuleDirection = 'above' | 'below';
export type AmountRuleScope = 'everywhere' | 'list_widgets';

export interface AmountRule {
  id: number;
  kind: AmountRuleKind;
  threshold: number;
  direction: AmountRuleDirection | null;
  scope: AmountRuleScope | null;
}

export function amountMatchesThreshold(
  amount: number,
  threshold: number,
  direction: AmountRuleDirection,
): boolean {
  return direction === 'above' ? amount > threshold : amount < threshold;
}

export function getMaskRuleForAmount(amount: number, rules: AmountRule[]): AmountRule | null {
  return (
    rules.find(
      (r) => r.kind === 'mask' && r.direction != null && amountMatchesThreshold(amount, r.threshold, r.direction),
    ) ?? null
  );
}

export function getTransferRuleMatch(amount: number, rules: AmountRule[]): boolean {
  return rules.some(
    (r) => r.kind === 'transfer' && amountMatchesThreshold(amount, r.threshold, r.direction ?? 'above'),
  );
}

export async function getAmountRules(kind?: AmountRuleKind): Promise<AmountRule[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    kind: AmountRuleKind;
    threshold: number;
    direction: AmountRuleDirection | null;
    scope: AmountRuleScope | null;
  }>(
    kind
      ? `SELECT id, kind, threshold, direction, scope FROM amount_rules WHERE kind = ? ORDER BY id ASC`
      : `SELECT id, kind, threshold, direction, scope FROM amount_rules ORDER BY id ASC`,
    ...(kind ? [kind] : []),
  );
  return rows;
}

export async function upsertAmountRule(
  id: number | null,
  kind: AmountRuleKind,
  threshold: number,
  direction: AmountRuleDirection | null,
  scope: AmountRuleScope | null,
): Promise<void> {
  const database = await getDb();
  if (id != null) {
    await database.runAsync(
      `UPDATE amount_rules SET kind = ?, threshold = ?, direction = ?, scope = ? WHERE id = ?`,
      kind,
      threshold,
      direction,
      scope,
      id,
    );
    return;
  }
  await database.runAsync(
    `INSERT INTO amount_rules (kind, threshold, direction, scope) VALUES (?, ?, ?, ?)`,
    kind,
    threshold,
    direction,
    scope,
  );
}

export async function deleteAmountRule(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM amount_rules WHERE id = ?`, id);
}

export interface StatementImportResult {
  inserted: number;
  duplicates: number;
  hidden: number;
}

async function loadImportCandidates(): Promise<ExistingRow[]> {
  const database = await getDb();
  // Deleted rows are included so an import never brings back a deletion
  return database.getAllAsync<ExistingRow>(
    `SELECT id, amount, type, merchant, timestamp, reference, accountLast4, currency, bankName
     FROM transactions WHERE type != 'BALANCE_UPDATE'`,
  );
}

/** True per row already present; used by the preview. */
export async function previewStatementImport(rows: ImportRow[]): Promise<boolean[]> {
  return planImport(rows, await loadImportCandidates());
}

/** Inserts the missing rows with the same user rules live SMS goes through. */
export async function importStatementRows(rows: ImportRow[]): Promise<StatementImportResult> {
  if (rows.length === 0) return { inserted: 0, duplicates: 0, hidden: 0 };
  await restoreGate;
  const database = await getDb();
  const duplicate = planImport(rows, await loadImportCandidates());

  const categories = await getCategories();
  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
  const [privacyRules, hiddenKeys, transferRules, smartRules] = [
    await getMerchantPrivacyRules(),
    await getHiddenAccountKeys(),
    await getAmountRules('transfer'),
    await getSmartRules(),
  ];
  const ruleCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();
  const majorityCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();
  const wordMatchCache = new Map<string, { categoryId: number; subcategoryId: number | null } | null>();

  let duplicates = 0;
  let hidden = 0;
  const pending: (string | number | null)[][] = [];
  // Categorized sequentially before BEGIN, as in insertParsedTxs
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (duplicate[i]) {
      duplicates++;
      continue;
    }
    if (hiddenKeys.has(`${row.bankName}|${row.accountLast4 ?? ''}`) || isMerchantHidden(row.merchant, privacyRules)) {
      hidden++;
      continue;
    }
    const forced = getTransferRuleMatch(row.amount, transferRules);
    const parsed = {
      amount: row.amount,
      type: transferOutcome(row.type, forced).type,
      merchant: row.merchant,
      smsBody: row.merchant ?? '',
      bankName: row.bankName,
      accountLast4: row.accountLast4,
      timestamp: row.timestamp,
    } as ParsedTransaction;
    let { categoryId, subcategoryId } = await categorizeParsedTx(parsed, ruleCache, majorityCache, wordMatchCache);
    const fromFile = row.categoryName ? categoryByName.get(row.categoryName.toLowerCase()) : undefined;
    if (fromFile != null) [categoryId, subcategoryId] = [fromFile, null];
    if (forced && categoryId === null) categoryId = await getCategoryIdByName('Transfer');
    const ruled = evaluateRules(smartRules, ruleTargetFor({ ...parsed, type: row.type }));
    if (ruled.categoryId != null) [categoryId, subcategoryId] = [ruled.categoryId, null];
    const tags = [...new Set([...getAutoTags(row.merchant), ...ruled.tags])];
    const outcome = transferOutcome(row.type, forced || ruled.transfer);
    pending.push([
      row.amount,
      outcome.type,
      row.merchant,
      row.bankName,
      row.accountLast4,
      row.timestamp,
      row.currency?.trim().toUpperCase() || '₹',
      categoryId,
      subcategoryId,
      [row.notes, ruled.note].filter(Boolean).join('\n') || null,
      tags.length > 0 ? JSON.stringify(tags) : null,
      row.reference,
      ruled.exclude || outcome.exclude ? 1 : 0,
    ]);
  }

  await database.runAsync('BEGIN');
  try {
    for (const values of pending) {
      await database.runAsync(
        `INSERT INTO transactions
           (amount, type, merchant, bankName, accountLast4, timestamp, currency, category_id, subcategory_id,
            notes, tags, reference, link_settled, is_manual, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'import')`,
        values,
      );
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }

  return { inserted: pending.length, duplicates, hidden };
}

export interface ApplyReconciliationInput {
  updates: PlannedUpdate[];
  inserts: PlannedInsert[];
  conflictPolicy: 'overwrite' | 'skip';
}

export interface ApplyReconciliationResult {
  updated: number;
  inserted: number;
}

/**
 * Writes a reconciliation plan (see reconcile.ts's buildReconciliationPlan) to SQLite —
 * matched rows via updateTx, unmatched rows via insertTx, all in one transaction. Conflicting
 * matches (the existing tx already had a category/notes/tags that differ) are skipped
 * entirely when conflictPolicy is 'skip', or applied like any other update when 'overwrite' —
 * this is a single all-or-nothing choice for the whole import, not resolved per row.
 */
export async function applyImportReconciliation(
  input: ApplyReconciliationInput,
): Promise<ApplyReconciliationResult> {
  const database = await getDb();
  let updated = 0;
  let inserted = 0;

  await database.runAsync('BEGIN');
  try {
    // Sequential, not Promise.all — see insertParsedTxs/insertCsvRows for why a batch of
    // concurrent expo-sqlite writes crashes on large imports.
    for (const u of input.updates) {
      if (u.conflict && input.conflictPolicy === 'skip') continue;
      // categoryRaw === null means the CSV row had no category data at all for this row —
      // omit categoryId from the patch entirely (updateTx only touches a column when its key
      // is present) so we don't overwrite an existing real category with null.
      const patch: TxPatch = {};
      if (u.categoryRaw !== null) {
        patch.categoryId = u.categoryId;
      }
      if (u.notes !== null) {
        patch.notes = u.notes;
      }
      if (u.tags.length > 0) {
        patch.tags = u.tags;
      }
      if (u.excluded !== u.existingLinkSettled) {
        patch.linkSettled = u.excluded;
      }
      if (Object.keys(patch).length > 0) {
        await updateTx(u.txId, patch);
      }
      updated++;
    }
    for (const ins of input.inserts) {
      await insertTx({
        amount: ins.amount,
        type: ins.type === 'expense' ? TransactionType.EXPENSE : TransactionType.INCOME,
        merchant: ins.merchant,
        bankName: ins.bankName,
        timestamp: ins.timestamp,
        categoryId: ins.categoryId,
        notes: ins.notes,
        tags: ins.tags,
        accountLast4: ins.last4,
        isManual: true,
        linkSettled: ins.excluded,
      });
      inserted++;
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }

  return { updated, inserted };
}

// ── Multi-row transaction ops (Plan 3) ─────────────────────────────────────────

export const CASH_ACCOUNT = 'Cash';
export const BILL_TAG = 'bill';

export interface Receipt {
  id: number;
  fileName: string;
}

export async function getReceipts(txId: number): Promise<Receipt[]> {
  const database = await getDb();
  return database.getAllAsync<Receipt>(
    `SELECT id, file_name AS fileName FROM tx_receipts WHERE tx_id = ? ORDER BY created_at, id`,
    txId,
  );
}

export async function addReceipt(txId: number, fileName: string): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    `INSERT OR IGNORE INTO tx_receipts (tx_id, file_name, created_at) VALUES (?, ?, ?)`,
    txId,
    fileName,
    Date.now(),
  );
}

/** Returns true when no other row, soft-deleted txs included, still uses the file. */
export async function removeReceipt(id: number): Promise<boolean> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ file_name: string }>(`SELECT file_name FROM tx_receipts WHERE id = ?`, id);
  if (!row) return false;
  await database.runAsync(`DELETE FROM tx_receipts WHERE id = ?`, id);
  const other = await database.getFirstAsync(`SELECT 1 FROM tx_receipts WHERE file_name = ?`, row.file_name);
  return other == null;
}

// Copies, never moves, so restoring a merged or split source keeps its receipts.
async function copyReceiptsInTx(database: SQLite.SQLiteDatabase, fromIds: number[], toId: number): Promise<void> {
  const placeholders = fromIds.map(() => '?').join(',');
  await database.runAsync(
    `INSERT OR IGNORE INTO tx_receipts (tx_id, file_name, created_at)
     SELECT ?, file_name, created_at FROM tx_receipts WHERE tx_id IN (${placeholders})`,
    toId,
    ...fromIds,
  );
}

export async function splitTx(
  parentId: number,
  parts: { amount: number; merchant?: string | null; categoryId?: number | null }[],
): Promise<void> {
  const parent = await getTxById(parentId);
  if (!parent) throw new Error(`splitTx: parent ${parentId} not found`);
  if (parent.deletedAt != null) throw new Error('This transaction was already split or deleted');
  if (parent.linkType === 'loan') throw new Error('Remove this transaction from Loans first');
  if (parts.length === 0) throw new Error(`splitTx: parts array is empty`);
  const partsSum = parts.reduce((s, p) => s + p.amount, 0);
  if (Math.abs(partsSum - parent.amount) > 0.01) {
    throw new Error(`splitTx: parts sum ${partsSum} does not match parent amount ${parent.amount}`);
  }
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    await dropTransferLegInTx(database, parent);
    if (parent.linkPartnerId != null) await clearLinksInTx(database, parent);

    // Soft-delete parent
    await database.runAsync(`UPDATE transactions SET deleted_at = ? WHERE id = ?`, Date.now(), parentId);

    // Insert split children
    for (const part of parts) {
      const child = await database.runAsync(
        `INSERT INTO transactions
           (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency,
            isFromCard, category_id, raw_sms, is_manual, is_split_child, split_parent_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
        part.amount,
        parent.type,
        part.merchant ?? parent.merchant,
        parent.bankName,
        parent.accountLast4,
        parent.timestamp,
        null,
        parent.currency,
        parent.isFromCard ? 1 : 0,
        part.categoryId ?? null,
        parent.rawSms,
        parentId,
      );
      await copyReceiptsInTx(database, [parentId], child.lastInsertRowId);
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

function isDebitType(type: TransactionType): boolean {
  return (
    type === TransactionType.EXPENSE ||
    type === TransactionType.TRANSFER ||
    type === TransactionType.INVESTMENT
  );
}

function isCreditType(type: TransactionType): boolean {
  return type === TransactionType.INCOME || type === TransactionType.CREDIT;
}

export async function mergeTxs(ids: number[], merchant: string): Promise<number> {
  if (ids.length < 2) throw new Error('mergeTxs: need at least 2 ids');
  const rows = await Promise.all(ids.map(id => getTxById(id)));
  const txs = rows.filter((t): t is NonNullable<typeof t> => t !== null);
  if (txs.length !== ids.length) throw new Error('mergeTxs: some ids not found');
  // Backstop against duplicate invocations: a second call with the same ids would
  // otherwise re-merge the already-soft-deleted originals into a second merged row.
  if (txs.some(t => t.deletedAt != null)) {
    throw new Error('These transactions were already merged or deleted');
  }
  if (txs.some(t => t.linkType === 'loan')) throw new Error('Remove the loan transaction from Loans first');

  const hasDebit = txs.some((t) => isDebitType(t.type));
  const hasCredit = txs.some((t) => isCreditType(t.type));
  if (hasDebit && hasCredit) {
    throw new Error('Cannot merge debit and credit transactions together');
  }

  const sum = txs.reduce((s, t) => s + t.amount, 0);
  const earliest = txs.reduce((min, t) => Math.min(min, t.timestamp), txs[0].timestamp);
  const first = txs[0];

  const database = await getDb();
  let newId = 0;
  await database.runAsync('BEGIN');
  try {
    for (const tx of txs) {
      await dropTransferLegInTx(database, tx);
      if (tx.linkPartnerId != null) await clearLinksInTx(database, tx);
    }

    // Create merged transaction
    const result = await database.runAsync(
      `INSERT INTO transactions
         (amount, type, merchant, bankName, accountLast4, timestamp, balance, currency, isFromCard, is_manual)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      sum,
      first.type,
      merchant,
      first.bankName,
      first.accountLast4,
      earliest,
      null,
      first.currency,
      first.isFromCard ? 1 : 0,
    );
    newId = result.lastInsertRowId;
    await copyReceiptsInTx(database, ids, newId);

    // Soft-delete original transactions
    const placeholders = ids.map(() => '?').join(',');
    await database.runAsync(
      `UPDATE transactions SET deleted_at = ? WHERE id IN (${placeholders})`,
      Date.now(),
      ...ids,
    );
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
  return newId;
}

export async function groupTxs(ids: number[], name: string): Promise<number> {
  if (ids.length < 2) throw new Error('groupTxs: need at least 2 ids');
  const database = await getDb();
  let groupId = 0;
  await database.runAsync('BEGIN');
  try {
    const result = await database.runAsync(`INSERT INTO transaction_groups (name) VALUES (?)`, name);
    groupId = result.lastInsertRowId;
    const placeholders = ids.map(() => '?').join(',');
    await database.runAsync(
      `UPDATE transactions SET group_id = ? WHERE id IN (${placeholders})`,
      groupId,
      ...ids,
    );
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
  return groupId;
}

export async function ungroupTx(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE transactions SET group_id = NULL WHERE id = ?`, id);
}

export interface TransactionGroupSummary {
  id: number;
  name: string | null;
  txCount: number;
  totalAmount: number;
}

export async function getTransactionGroups(): Promise<TransactionGroupSummary[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    name: string | null;
    tx_count: number;
    total_amount: number | null;
  }>(
    `SELECT tg.id, tg.name, COUNT(t.id) AS tx_count, SUM(t.amount) AS total_amount
     FROM transaction_groups tg
     JOIN transactions t ON t.group_id = tg.id AND t.deleted_at IS NULL
     GROUP BY tg.id
     HAVING tx_count > 0
     ORDER BY tg.created_at DESC`,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    txCount: row.tx_count,
    totalAmount: row.total_amount ?? 0,
  }));
}

export async function deleteTransactionGroup(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    await database.runAsync(`UPDATE transactions SET group_id = NULL WHERE group_id = ?`, id);
    await database.runAsync(`DELETE FROM transaction_groups WHERE id = ?`, id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function linkTxs(
  aId: number,
  bId: number,
  type: 'manual' | 'self_transfer' | 'refund' | 'split_payment',
): Promise<void> {
  if (aId === bId) throw new Error(`linkTxs: cannot link transaction to itself (id=${aId})`);

  const a = await getTxById(aId);
  const b = await getTxById(bId);
  if (!a) throw new Error(`linkTxs: transaction ${aId} not found`);
  if (!b) throw new Error(`linkTxs: transaction ${bId} not found`);
  if (a.linkType === 'loan' || b.linkType === 'loan') throw new Error('A loan transaction cannot be linked');

  // A hand-linked income no bigger than the expense is a refund, so every total nets it
  const isRefund = (credit: TxRecord, debit: TxRecord) =>
    credit.type === TransactionType.INCOME && debit.type === TransactionType.EXPENSE && credit.amount <= debit.amount;
  const linkType = type === 'manual' && (isRefund(a, b) || isRefund(b, a)) ? 'refund' : type;

  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    // Clear existing partners of aId and bId before linking
    if (a.linkPartnerId != null && a.linkPartnerId !== bId) {
      await database.runAsync(
        `UPDATE transactions SET link_type = NULL, link_partner_id = NULL, link_settled = 0 WHERE id = ?`,
        a.linkPartnerId,
      );
    }
    if (b.linkPartnerId != null && b.linkPartnerId !== aId) {
      await database.runAsync(
        `UPDATE transactions SET link_type = NULL, link_partner_id = NULL, link_settled = 0 WHERE id = ?`,
        b.linkPartnerId,
      );
    }

    // Set the new mutual link
    await database.runAsync(
      `UPDATE transactions SET link_type = ?, link_partner_id = ? WHERE id = ?`,
      linkType, bId, aId,
    );
    await database.runAsync(
      `UPDATE transactions SET link_type = ?, link_partner_id = ? WHERE id = ?`,
      linkType, aId, bId,
    );
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function unlinkTxs(aId: number): Promise<void> {
  const a = await getTxById(aId);
  if (!a || a.linkType === 'loan') return;
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    await clearLinksInTx(database, a);
    await dropTransferLegInTx(database, a);
    if (a.linkType === 'self_transfer' && isTransferLeg(a)) {
      await database.runAsync(`UPDATE transactions SET deleted_at = ? WHERE id = ?`, [Date.now(), aId]);
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function setLinkSettled(aId: number, settled: boolean): Promise<void> {
  const a = await getTxById(aId);
  if (!a) return;
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    await database.runAsync(`UPDATE transactions SET link_settled = ? WHERE id = ?`, settled ? 1 : 0, aId);
    if (a.linkPartnerId != null) {
      await database.runAsync(`UPDATE transactions SET link_settled = ? WHERE id = ?`, settled ? 1 : 0, a.linkPartnerId);
    }
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

// ── Budgets ────────────────────────────────────────────────────────────────

export interface Budget {
  id: number;
  categoryId: number;
  amount: number;
  rollover: boolean;
  createdAt: number;
  alertSteps: string | null;
}

function rowToBudget(row: Record<string, unknown>): Budget {
  return {
    id: row.id as number,
    categoryId: row.category_id as number,
    amount: row.amount as number,
    rollover: (row.rollover as number) === 1,
    createdAt: row.created_at as number,
    alertSteps: (row.alert_steps as string | null) ?? null,
  };
}

export async function setBudgetAlertSteps(id: number, steps: string | null): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE budgets SET alert_steps = ? WHERE id = ?`, steps, id);
}

export async function getBudgets(): Promise<Budget[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM budgets ORDER BY created_at ASC`,
  );
  return rows.map(rowToBudget);
}

// period_type/custom_days columns are legacy (see migration 18) — left at their table
// defaults ('monthly'/NULL) since every budget now shares the one app-wide cycle.
export async function upsertBudget(categoryId: number, amount: number, rollover: boolean): Promise<void> {
  const database = await getDb();
  const existing = await database.getFirstAsync<{ id: number }>(
    `SELECT id FROM budgets WHERE category_id = ?`,
    categoryId,
  );
  if (existing) {
    await database.runAsync(
      `UPDATE budgets SET amount = ?, rollover = ? WHERE id = ?`,
      amount,
      rollover ? 1 : 0,
      existing.id,
    );
  } else {
    await database.runAsync(
      `INSERT INTO budgets (category_id, amount, rollover) VALUES (?, ?, ?)`,
      categoryId,
      amount,
      rollover ? 1 : 0,
    );
  }
}

export async function deleteBudget(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM budgets WHERE id = ?`, id);
}

// ── Grocery ───────────────────────────────────────────────────────────────────

export interface GroceryList {
  id: number;
  name: string;
  budgetCap: number | null;
  completedAt: number | null;
  createdAt: number;
  linkedTxId: number | null;
}

export interface GroceryItem {
  id: number;
  listId: number;
  name: string;
  price: number | null;
  checkedAt: number | null;
  sortOrder: number;
}

function rowToGroceryList(row: Record<string, unknown>): GroceryList {
  return {
    id: row.id as number,
    name: row.name as string,
    budgetCap: (row.budget_cap as number | null) ?? null,
    completedAt: (row.completed_at as number | null) ?? null,
    createdAt: row.created_at as number,
    linkedTxId: (row.linked_tx_id as number | null) ?? null,
  };
}

function rowToGroceryItem(row: Record<string, unknown>): GroceryItem {
  return {
    id: row.id as number,
    listId: row.list_id as number,
    name: row.name as string,
    price: (row.price as number | null) ?? null,
    checkedAt: (row.checked_at as number | null) ?? null,
    sortOrder: row.sort_order as number,
  };
}

export async function getGroceryLists(): Promise<GroceryList[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM grocery_lists
     ORDER BY (completed_at IS NOT NULL) ASC, created_at DESC`,
  );
  return rows.map(rowToGroceryList);
}

export async function addGroceryList(name: string, budgetCap: number | null): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO grocery_lists (name, budget_cap) VALUES (?, ?)`,
    name,
    budgetCap,
  );
  return result.lastInsertRowId;
}

export async function updateGroceryList(
  id: number,
  patch: { name?: string; budgetCap?: number | null; completedAt?: number | null },
): Promise<void> {
  const database = await getDb();
  const fields: string[] = [];
  const values: (string | number | null)[] = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name); }
  if (patch.budgetCap !== undefined) { fields.push('budget_cap = ?'); values.push(patch.budgetCap); }
  if (patch.completedAt !== undefined) { fields.push('completed_at = ?'); values.push(patch.completedAt); }
  if (fields.length === 0) return;
  values.push(id);
  await database.runAsync(`UPDATE grocery_lists SET ${fields.join(', ')} WHERE id = ?`, ...values);
}

export async function getGroceryItems(listId: number): Promise<GroceryItem[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM grocery_items WHERE list_id = ?
     ORDER BY (checked_at IS NOT NULL) ASC, checked_at DESC, sort_order ASC`,
    listId,
  );
  return rows.map(rowToGroceryItem);
}

export async function addGroceryItem(listId: number, name: string, price: number | null): Promise<number> {
  const database = await getDb();
  const maxRow = await database.getFirstAsync<{ m: number | null }>(
    `SELECT MAX(sort_order) as m FROM grocery_items WHERE list_id = ?`,
    listId,
  );
  const nextOrder = (maxRow?.m ?? -1) + 1;
  const result = await database.runAsync(
    `INSERT INTO grocery_items (list_id, name, price, sort_order) VALUES (?, ?, ?, ?)`,
    listId,
    name,
    price,
    nextOrder,
  );
  return result.lastInsertRowId;
}

export async function updateGroceryItem(
  id: number,
  patch: { name?: string; price?: number | null; checkedAt?: number | null },
): Promise<void> {
  const database = await getDb();
  const fields: string[] = [];
  const values: (string | number | null)[] = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name); }
  if (patch.price !== undefined) { fields.push('price = ?'); values.push(patch.price); }
  if (patch.checkedAt !== undefined) { fields.push('checked_at = ?'); values.push(patch.checkedAt); }
  if (fields.length === 0) return;
  values.push(id);
  await database.runAsync(`UPDATE grocery_items SET ${fields.join(', ')} WHERE id = ?`, ...values);
}

export async function deleteGroceryItem(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM grocery_items WHERE id = ?`, id);
}

export async function getLastPriceForItem(name: string): Promise<number | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ price: number | null }>(
    `SELECT price FROM grocery_items
     WHERE LOWER(name) = LOWER(?) AND price IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    name,
  );
  return row?.price ?? null;
}

export async function getFrequentItems(limit: number): Promise<{ name: string; count: number }[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ name: string; count: number }>(
    `SELECT MIN(name) as name, COUNT(*) as count FROM grocery_items
     GROUP BY LOWER(name)
     ORDER BY count DESC, MAX(created_at) DESC
     LIMIT ?`,
    limit,
  );
  return rows;
}

export async function linkTxToList(listId: number, txId: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE grocery_lists SET linked_tx_id = ? WHERE id = ?`, txId, listId);
}

// ── Split Circles ──────────────────────────────────────────────────────────

export type SplitCircle = {
  id: number;
  name: string;
  createdAt: number;
};

export type SplitCircleMember = {
  id: number;
  circleId: number;
  name: string;
  phoneNumber: string | null;
  createdAt: number;
};

function rowToSplitCircle(row: Record<string, unknown>): SplitCircle {
  return {
    id: row.id as number,
    name: row.name as string,
    createdAt: row.created_at as number,
  };
}

function rowToSplitCircleMember(row: Record<string, unknown>): SplitCircleMember {
  return {
    id: row.id as number,
    circleId: row.circle_id as number,
    name: row.name as string,
    phoneNumber: (row.phone_number as string | null) ?? null,
    createdAt: row.created_at as number,
  };
}

export async function getSplitCircles(): Promise<SplitCircle[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM split_circles ORDER BY created_at DESC`,
  );
  return rows.map(rowToSplitCircle);
}

export async function addSplitCircle(name: string): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO split_circles (name, created_at) VALUES (?, ?)`,
    name,
    Date.now(),
  );
  return result.lastInsertRowId;
}

export async function renameSplitCircle(id: number, name: string): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE split_circles SET name = ? WHERE id = ?`, name, id);
}

export async function deleteSplitCircle(id: number): Promise<void> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    await database.runAsync(`DELETE FROM split_circle_members WHERE circle_id = ?`, id);
    await database.runAsync(`DELETE FROM split_circles WHERE id = ?`, id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function getSplitCircleMembers(circleId: number): Promise<SplitCircleMember[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM split_circle_members WHERE circle_id = ? ORDER BY created_at ASC`,
    circleId,
  );
  return rows.map(rowToSplitCircleMember);
}

export async function addSplitCircleMember(
  circleId: number,
  name: string,
  phoneNumber: string | null,
): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO split_circle_members (circle_id, name, phone_number, created_at) VALUES (?, ?, ?, ?)`,
    circleId,
    name,
    phoneNumber,
    Date.now(),
  );
  return result.lastInsertRowId;
}

export async function addSplitCircleWithMembers(
  name: string,
  members: { name: string; phoneNumber: string | null }[],
): Promise<number> {
  const database = await getDb();
  const now = Date.now();
  try {
    await database.runAsync('BEGIN');
    const circleResult = await database.runAsync(
      `INSERT INTO split_circles (name, created_at) VALUES (?, ?)`,
      name,
      now,
    );
    const circleId = circleResult.lastInsertRowId;
    for (const m of members) {
      await database.runAsync(
        `INSERT INTO split_circle_members (circle_id, name, phone_number, created_at) VALUES (?, ?, ?, ?)`,
        circleId,
        m.name,
        m.phoneNumber,
        now,
      );
    }
    await database.runAsync('COMMIT');
    return circleId;
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function deleteSplitCircleMember(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM split_circle_members WHERE id = ?`, id);
}

// ── Splits ──────────────────────────────────────────────────────────────────

export type Split = {
  id: number;
  title: string;
  totalAmount: number;
  sourceTxId: number | null;
  creatorUpiId: string | null;
  status: 'open' | 'settled';
  description: string | null;
  autoRemindEnabled: boolean;
  remindIntervalDays: number | null;
  createdAt: number;
};

export type SplitParticipant = {
  id: number;
  splitId: number;
  name: string;
  phoneNumber: string | null;
  shareAmount: number;
  status: 'unpaid' | 'attention' | 'settled' | 'partial';
  matchedTxId: number | null;
  paidAmount: number;
  createdAt: number;
  lastRemindedAt: number | null;
  isSelf: boolean;
};

function rowToSplit(row: Record<string, unknown>): Split {
  return {
    id: row.id as number,
    title: row.title as string,
    totalAmount: row.total_amount as number,
    sourceTxId: (row.source_tx_id as number | null) ?? null,
    creatorUpiId: (row.creator_upi_id as string | null) ?? null,
    status: row.status as 'open' | 'settled',
    description: (row.description as string | null) ?? null,
    autoRemindEnabled: row.auto_remind_enabled === 1,
    remindIntervalDays: (row.remind_interval_days as number | null) ?? null,
    createdAt: row.created_at as number,
  };
}

function rowToSplitParticipant(row: Record<string, unknown>): SplitParticipant {
  return {
    id: row.id as number,
    splitId: row.split_id as number,
    name: row.name as string,
    phoneNumber: (row.phone_number as string | null) ?? null,
    shareAmount: row.share_amount as number,
    status: row.status as 'unpaid' | 'attention' | 'settled' | 'partial',
    matchedTxId: (row.matched_tx_id as number | null) ?? null,
    paidAmount: (row.paid_amount as number | null) ?? 0,
    createdAt: row.created_at as number,
    lastRemindedAt: (row.last_reminded_at as number | null) ?? null,
    isSelf: (row.is_self as number | null) ? true : false,
  };
}

export async function getSplits(): Promise<Split[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM splits ORDER BY (status = 'settled') ASC, created_at DESC`,
  );
  return rows.map(rowToSplit);
}

export async function getSplit(id: number): Promise<Split | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    `SELECT * FROM splits WHERE id = ?`,
    id,
  );
  return row ? rowToSplit(row) : null;
}

export async function addSplit(input: {
  title: string;
  totalAmount: number;
  sourceTxId: number | null;
  creatorUpiId: string | null;
}): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO splits (title, total_amount, source_tx_id, creator_upi_id, status, created_at)
     VALUES (?, ?, ?, ?, 'open', ?)`,
    input.title,
    input.totalAmount,
    input.sourceTxId,
    input.creatorUpiId,
    Date.now(),
  );
  return result.lastInsertRowId;
}

/** Inserts a split and all its participants atomically — a failure partway through must not
 * leave an orphaned split with a partial participant set (see SplitCreateScreen.handleSave). */
export async function addSplitWithParticipants(
  input: {
    title: string;
    totalAmount: number;
    sourceTxId: number | null;
    creatorUpiId: string | null;
    description: string | null;
    autoRemindEnabled: boolean;
    remindIntervalDays: number | null;
  },
  participants: { name: string; phoneNumber: string | null; shareAmount: number; isSelf: boolean }[],
): Promise<number> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    if (input.sourceTxId != null) {
      const existing = await database.getFirstAsync<{ id: number }>(
        `SELECT id FROM splits WHERE source_tx_id = ?`,
        input.sourceTxId,
      );
      if (existing) throw new Error('This transaction is already linked to another split');
    }
    const result = await database.runAsync(
      `INSERT INTO splits (title, total_amount, source_tx_id, creator_upi_id, status, description, auto_remind_enabled, remind_interval_days, created_at)
       VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
      input.title,
      input.totalAmount,
      input.sourceTxId,
      input.creatorUpiId,
      input.description,
      input.autoRemindEnabled ? 1 : 0,
      input.remindIntervalDays,
      Date.now(),
    );
    const splitId = result.lastInsertRowId;
    for (const p of participants) {
      // The creator's own share is never owed to anyone — insert it already
      // settled so it never shows as "Unpaid" and can't be nudged/reminded.
      await database.runAsync(
        `INSERT INTO split_participants (split_id, name, phone_number, share_amount, status, is_self, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        splitId,
        p.name,
        p.phoneNumber,
        p.shareAmount,
        p.isSelf ? 'settled' : 'unpaid',
        p.isSelf ? 1 : 0,
        Date.now(),
      );
    }
    await database.runAsync('COMMIT');
    return splitId;
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function deleteSplit(id: number): Promise<void> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    const txIds = await database.getAllAsync<{ tx_id: number }>(
      `SELECT DISTINCT tx_id FROM split_payments WHERE participant_id IN (SELECT id FROM split_participants WHERE split_id = ?)`,
      id,
    );
    for (const { tx_id } of txIds) await releaseTxInTx(database, tx_id);
    const matched = await database.getAllAsync<{ matched_tx_id: number }>(
      `SELECT matched_tx_id FROM split_participants WHERE split_id = ? AND matched_tx_id IS NOT NULL`,
      id,
    );
    for (const { matched_tx_id } of matched) await releaseTxInTx(database, matched_tx_id);
    await database.runAsync(
      `DELETE FROM split_payments WHERE participant_id IN (SELECT id FROM split_participants WHERE split_id = ?)`,
      id,
    );
    await database.runAsync(`DELETE FROM split_participants WHERE split_id = ?`, id);
    await database.runAsync(`DELETE FROM splits WHERE id = ?`, id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/** Nets a payment credit against the split's source expense without touching the expense row, so many payments can net one expense. */
export async function linkSplitPayment(creditId: number, sourceTxId: number): Promise<void> {
  if (creditId === sourceTxId) return;
  const database = await getDb();
  await database.runAsync(
    `UPDATE transactions SET link_type = 'split_payment', link_partner_id = ?, link_settled = 0 WHERE id = ? AND (link_partner_id IS NULL OR link_type = 'split_payment')`,
    sourceTxId,
    creditId,
  );
}

export const SPLIT_CASH_TAG = 'split-settlement';

async function releaseTxInTx(database: SQLite.SQLiteDatabase, txId: number): Promise<void> {
  const tx = await getTxById(txId);
  if (!tx) return;
  await database.runAsync(
    `UPDATE transactions SET link_type = NULL, link_partner_id = NULL, link_settled = 0 WHERE id = ? AND link_type = 'split_payment'`,
    txId,
  );
  await database.runAsync(
    `UPDATE transactions SET link_type = NULL, link_partner_id = NULL, link_settled = 0 WHERE link_partner_id = ? AND link_type = 'split_payment'`,
    txId,
  );
  if (tx.isManual && tx.bankName === 'Cash' && tx.tags.includes(SPLIT_CASH_TAG)) {
    await database.runAsync(`UPDATE transactions SET deleted_at = ? WHERE id = ?`, Date.now(), txId);
  }
}

/** Unlinks a payment credit and soft-deletes it if Raqm auto-created it as a cash settlement. */
export async function releaseSplitPaymentTx(txId: number): Promise<void> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    await releaseTxInTx(database, txId);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export interface TxSplitUsage {
  splitId: number;
  splitTitle: string;
  settled: boolean;
  role: 'source' | 'payment';
  participantId: number | null;
}

export async function getSplitUsageForTx(txId: number): Promise<TxSplitUsage[]> {
  const database = await getDb();
  const asSource = await database.getAllAsync<{ id: number; title: string; status: string }>(
    `SELECT id, title, status FROM splits WHERE source_tx_id = ?`,
    txId,
  );
  const asPayment = await database.getAllAsync<{ id: number; title: string; status: string; pid: number }>(
    `SELECT s.id, s.title, s.status, sp.participant_id AS pid
     FROM split_payments sp
     JOIN split_participants p ON p.id = sp.participant_id
     JOIN splits s ON s.id = p.split_id
     WHERE sp.tx_id = ?`,
    txId,
  );
  return [
    ...asSource.map((r) => ({ splitId: r.id, splitTitle: r.title, settled: r.status === 'settled', role: 'source' as const, participantId: null })),
    ...asPayment.map((r) => ({ splitId: r.id, splitTitle: r.title, settled: r.status === 'settled', role: 'payment' as const, participantId: r.pid })),
  ];
}

/** Call before soft-deleting a tx: reverts payments it settled and detaches it as a split's source. */
export async function detachTxFromSplits(txId: number): Promise<void> {
  const usage = await getSplitUsageForTx(txId);
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    for (const u of usage) {
      if (u.role === 'payment' && u.participantId != null) {
        await unsettleInTx(database, u.participantId);
      }
    }
    await database.runAsync(
      `UPDATE transactions SET link_type = NULL, link_partner_id = NULL, link_settled = 0 WHERE link_partner_id = ? AND link_type = 'split_payment'`,
      txId,
    );
    await database.runAsync(`UPDATE splits SET source_tx_id = NULL WHERE source_tx_id = ?`, txId);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function getSplitSourceTxIds(): Promise<number[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ source_tx_id: number }>(
    `SELECT source_tx_id FROM splits WHERE source_tx_id IS NOT NULL`,
  );
  return rows.map((r) => r.source_tx_id);
}

export async function getSplitParticipants(splitId: number): Promise<SplitParticipant[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM split_participants WHERE split_id = ? ORDER BY created_at ASC`,
    splitId,
  );
  return rows.map(rowToSplitParticipant);
}

export async function addSplitParticipant(
  splitId: number,
  input: { name: string; phoneNumber: string | null; shareAmount: number },
): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO split_participants (split_id, name, phone_number, share_amount, status, created_at)
     VALUES (?, ?, ?, ?, 'unpaid', ?)`,
    splitId,
    input.name,
    input.phoneNumber,
    input.shareAmount,
    Date.now(),
  );
  return result.lastInsertRowId;
}

export async function deleteSplitParticipant(id: number): Promise<void> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    await database.runAsync(`DELETE FROM split_payments WHERE participant_id = ?`, id);
    await database.runAsync(`DELETE FROM split_participants WHERE id = ?`, id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/** Every tx_id already recorded as a confirmed partial/full payment, across all participants —
 * the detector must never hand one of these out again, even after matchedTxId moves on. */
export async function getSplitPaymentTxIds(): Promise<number[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ tx_id: number }>(`SELECT tx_id FROM split_payments`);
  return rows.map((r) => r.tx_id);
}

async function cascadeSplitStatus(database: SQLite.SQLiteDatabase, splitId: number): Promise<void> {
  const remaining = await database.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM split_participants WHERE split_id = ? AND status != 'settled' AND is_self = 0`,
    splitId,
  );
  const newStatus = (remaining?.c ?? 1) === 0 ? 'settled' : 'open';
  await database.runAsync(`UPDATE splits SET status = ? WHERE id = ?`, newStatus, splitId);
}

export async function setSplitParticipantLastReminded(id: number, timestamp: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE split_participants SET last_reminded_at = ? WHERE id = ?`, timestamp, id);
}

export async function setSplitParticipantStatus(
  id: number,
  status: 'unpaid' | 'attention' | 'settled' | 'partial',
  matchedTxId: number | null,
): Promise<void> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    await database.runAsync(
      `UPDATE split_participants SET status = ?, matched_tx_id = ? WHERE id = ?`,
      status,
      matchedTxId,
      id,
    );
    const row = await database.getFirstAsync<{ split_id: number }>(
      `SELECT split_id FROM split_participants WHERE id = ?`,
      id,
    );
    if (row) await cascadeSplitStatus(database, row.split_id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/** Records a confirmed (user-approved) payment of `amount` via `txId` towards a participant's
 * share — may be the whole share or just part of it; a second call later tops up the rest.
 * Never over-fills: `amount` is expected to already be capped to what's left (see callers). */
export async function confirmSplitParticipantPayment(id: number, txId: number, amount: number): Promise<void> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    const participant = await database.getFirstAsync<{ share_amount: number; paid_amount: number; split_id: number }>(
      `SELECT share_amount, paid_amount, split_id FROM split_participants WHERE id = ?`,
      id,
    );
    if (!participant) throw new Error(`split participant ${id} not found`);
    await database.runAsync(
      `INSERT INTO split_payments (participant_id, tx_id, amount, created_at) VALUES (?, ?, ?, ?)`,
      id,
      txId,
      amount,
      Date.now(),
    );
    const paidAmount = participant.paid_amount + amount;
    const status = paidAmount >= participant.share_amount ? 'settled' : 'partial';
    await database.runAsync(
      `UPDATE split_participants SET status = ?, paid_amount = ?, matched_tx_id = ? WHERE id = ?`,
      status,
      paidAmount,
      txId,
      id,
    );
    await cascadeSplitStatus(database, participant.split_id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/** Reverses a settlement entirely (back to unpaid, zero paid) rather than just the latest
 * payment — undoing "which of several partial payments" would need per-payment UI this
 * feature doesn't have yet. Releases every payment tx it had (unlink, plus delete auto-created cash credits). */
async function unsettleInTx(database: SQLite.SQLiteDatabase, id: number): Promise<number | null> {
  const participant = await database.getFirstAsync<{ matched_tx_id: number | null; split_id: number }>(
    `SELECT matched_tx_id, split_id FROM split_participants WHERE id = ?`,
    id,
  );
  const paidTxIds = (
    await database.getAllAsync<{ tx_id: number }>(`SELECT tx_id FROM split_payments WHERE participant_id = ?`, id)
  ).map((r) => r.tx_id);
  if (participant?.matched_tx_id != null && !paidTxIds.includes(participant.matched_tx_id)) {
    paidTxIds.push(participant.matched_tx_id);
  }
  await database.runAsync(`DELETE FROM split_payments WHERE participant_id = ?`, id);
  await database.runAsync(
    `UPDATE split_participants SET status = 'unpaid', paid_amount = 0, matched_tx_id = NULL WHERE id = ?`,
    id,
  );
  if (participant) await cascadeSplitStatus(database, participant.split_id);
  for (const txId of paidTxIds) await releaseTxInTx(database, txId);
  return participant?.matched_tx_id ?? null;
}

export async function unsettleSplitParticipant(id: number): Promise<number | null> {
  const database = await getDb();
  try {
    await database.runAsync('BEGIN');
    const matched = await unsettleInTx(database, id);
    await database.runAsync('COMMIT');
    return matched;
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function updateSplitReminderSettings(
  id: number,
  autoRemindEnabled: boolean,
  remindIntervalDays: number | null,
): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    `UPDATE splits SET auto_remind_enabled = ?, remind_interval_days = ? WHERE id = ?`,
    autoRemindEnabled ? 1 : 0,
    remindIntervalDays,
    id,
  );
}

// ── Accounts ───────────────────────────────────────────────────────────────

export interface Account {
  id: number;
  bankName: string;
  last4: string | null;
  isCard: boolean;
  isManual: boolean;
  nickname: string | null;
  creditLimit: number | null;
  dueDate: string | null;
  balance: number | null;
  balanceUpdatedAt: number | null;
  hiddenAt: number | null;
  lowBalanceThreshold: number | null;
  lowBalanceAlerted: boolean;
}

export async function setAccountLowBalanceThreshold(id: number, threshold: number | null): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    `UPDATE accounts SET low_balance_threshold = ?, low_balance_alerted = 0 WHERE id = ?`,
    threshold,
    id,
  );
}

export async function setAccountLowBalanceAlerted(id: number, alerted: boolean): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE accounts SET low_balance_alerted = ? WHERE id = ?`, alerted ? 1 : 0, id);
}

function rowToAccount(row: Record<string, unknown>): Account {
  return {
    lowBalanceThreshold: (row.low_balance_threshold as number | null) ?? null,
    lowBalanceAlerted: (row.low_balance_alerted as number) === 1,
    id: row.id as number,
    bankName: row.bank_name as string,
    last4: (row.last4 as string | null) ?? null,
    isCard: (row.is_card as number) === 1,
    isManual: (row.is_manual as number) === 1,
    nickname: (row.nickname as string | null) ?? null,
    creditLimit: (row.credit_limit as number | null) ?? null,
    dueDate: (row.due_date as string | null) ?? null,
    balance: (row.balance as number | null) ?? null,
    balanceUpdatedAt: (row.balance_updated_at as number | null) ?? null,
    hiddenAt: (row.hidden_at as number | null) ?? null,
  };
}

/**
 * Keeps `accounts.balance` in sync with the latest transaction balance seen for that
 * account, called from every transaction-insert path that carries a parsed balance
 * (insertTx — and therefore insertParsedTx — plus insertParsedTxs for bulk scans).
 * Guarded by timestamp so an out-of-order historical scan can't clobber a newer balance
 * with an older one; upserts the account row if it doesn't exist yet (mirrors
 * syncDiscoveredAccounts' bankName+last4 identity key). Cards are skipped — a credit
 * card's "balance" isn't a liquidity figure the way a bank account's is.
 */
export async function updateAccountBalanceFromTx(input: {
  bankName: string;
  last4: string | null;
  balance: number;
  timestamp: number;
  isFromCard: boolean;
}): Promise<void> {
  if (input.isFromCard) return;
  const database = await getDb();
  const existing = await database.getFirstAsync<{ id: number; balance_updated_at: number | null }>(
    `SELECT id, balance_updated_at FROM accounts WHERE bank_name = ? AND IFNULL(last4, '') = IFNULL(?, '')`,
    input.bankName,
    input.last4,
  );
  if (existing) {
    if (existing.balance_updated_at != null && existing.balance_updated_at > input.timestamp) return;
    await database.runAsync(
      `UPDATE accounts SET balance = ?, balance_updated_at = ? WHERE id = ?`,
      input.balance,
      input.timestamp,
      existing.id,
    );
  } else {
    await database.runAsync(
      `INSERT INTO accounts (bank_name, last4, is_card, is_manual, balance, balance_updated_at)
       VALUES (?, ?, 0, 0, ?, ?)`,
      input.bankName,
      input.last4,
      input.balance,
      input.timestamp,
    );
  }
}

const ACCOUNT_ORDER_SETTING = 'account_order';

export async function getAccountOrder(): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse((await getSetting(ACCOUNT_ORDER_SETTING)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

export async function setAccountOrder(keys: string[]): Promise<void> {
  await setSetting(ACCOUNT_ORDER_SETTING, JSON.stringify(keys));
}

export async function getAccounts(): Promise<Account[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM accounts ORDER BY bank_name ASC, last4 ASC`,
  );
  return sortByAccountOrder(rows.map(rowToAccount), (a) => accountKey(a.bankName, a.last4), await getAccountOrder());
}

export async function addAccount(input: {
  bankName: string;
  last4?: string | null;
  isCard?: boolean;
  nickname?: string | null;
  creditLimit?: number | null;
  dueDate?: string | null;
  // Manual-account starting balance (e.g. iOS onboarding's ManualAccountSetupScreen).
  // `balance`/`balance_updated_at` are existing accounts columns, otherwise only
  // ever written by updateAccountBalanceFromTx as transactions arrive.
  balance?: number | null;
}): Promise<number> {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO accounts (bank_name, last4, is_card, is_manual, nickname, credit_limit, due_date, balance, balance_updated_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    input.bankName,
    input.last4 ?? null,
    input.isCard ? 1 : 0,
    input.nickname ?? null,
    input.creditLimit ?? null,
    input.dueDate ?? null,
    input.balance ?? null,
    input.balance != null ? Date.now() : null,
  );
  return result.lastInsertRowId;
}

export async function updateAccount(
  id: number,
  patch: Partial<Omit<Account, 'id' | 'isManual'>>,
): Promise<void> {
  const database = await getDb();
  const colByKey: Record<string, string> = {
    bankName: 'bank_name',
    last4: 'last4',
    isCard: 'is_card',
    nickname: 'nickname',
    creditLimit: 'credit_limit',
    dueDate: 'due_date',
  };
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, col] of Object.entries(colByKey)) {
    if (!(key in patch)) continue;
    const v = (patch as Record<string, unknown>)[key];
    sets.push(`${col} = ?`);
    values.push(key === 'isCard' ? (v ? 1 : 0) : v);
  }
  if (sets.length === 0) return;
  values.push(id);
  await database.runAsync(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`, ...values as never[]);
}

export async function setAccountHidden(id: number, hidden: boolean): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE accounts SET hidden_at = ? WHERE id = ?`, hidden ? Date.now() : null, id);
}

/**
 * Merges one account into another: every transaction under the source's (bankName, last4)
 * is rewritten to the target's identity, then the now-empty source accounts row is removed.
 * Keeps the target's balance/nickname/card fields as-is — updateAccountBalanceFromTx will
 * re-derive balance from the merged-in transactions on the next scan regardless.
 */
export async function mergeAccounts(sourceId: number, targetId: number): Promise<void> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ id: number; bank_name: string; last4: string | null }>(
    `SELECT id, bank_name, last4 FROM accounts WHERE id IN (?, ?)`,
    sourceId,
    targetId,
  );
  const source = rows.find((r) => r.id === sourceId);
  const target = rows.find((r) => r.id === targetId);
  if (!source || !target) return;
  await database.runAsync(`BEGIN`);
  try {
    await database.runAsync(
      `UPDATE transactions SET bankName = ?, accountLast4 = ? WHERE bankName = ? AND IFNULL(accountLast4, '') = IFNULL(?, '')`,
      target.bank_name,
      target.last4,
      source.bank_name,
      source.last4,
    );
    await database.runAsync(`DELETE FROM accounts WHERE id = ?`, sourceId);
    await database.runAsync(`COMMIT`);
  } catch (e) {
    await database.runAsync(`ROLLBACK`);
    throw e;
  }
}

/**
 * Upserts accounts rows from distinct (bankName, accountLast4, isFromCard) tuples seen in
 * transactions. Skips tuples that already have a matching accounts row (matched on
 * bankName + last4 — last4 null matches null). Idempotent; safe to call on every app start.
 * Credit-limit enrichment (A3) is intentionally NOT attempted here: ParsedTransaction.creditLimit
 * is not persisted on TxRecord (see contract §2), so newly-discovered card accounts get
 * `creditLimit: null` and rely on the manual edit fields in AccountDetailScreen (Task 2).
 */
export async function syncDiscoveredAccounts(): Promise<void> {
  const database = await getDb();
  const rows = await database.getAllAsync<{
    bankName: string;
    accountLast4: string | null;
    isFromCard: number;
  }>(
    `SELECT DISTINCT bankName, accountLast4, isFromCard
     FROM transactions
     WHERE deleted_at IS NULL`,
  );
  const existing = await getAccounts();
  const seen = new Set(existing.map(a => `${a.bankName}|${a.last4 ?? ''}`));
  for (const row of rows) {
    const key = `${row.bankName}|${row.accountLast4 ?? ''}`;
    if (seen.has(key)) continue;
    await addAccount({
      bankName: row.bankName,
      last4: row.accountLast4,
      isCard: row.isFromCard === 1,
    });
    seen.add(key);
  }
}

// ── Reminders ──────────────────────────────────────────────────────────────

export interface Reminder {
  id: number;
  name: string;
  amount: number;
  dueDate: number;
  currency: string | null;
  frequency: BillFrequency;
  anchorDay: number;
  /** Payments left before the bill ends; null = no limit. */
  remaining: number | null;
  paused: boolean;
  endedAt: number | null;
  autoAdd: boolean;
  categoryId: number | null;
  merchant: string | null;
}

export type ReminderInput = Pick<Reminder, 'name' | 'amount' | 'dueDate'> &
  Partial<Pick<Reminder, 'currency' | 'frequency' | 'remaining' | 'paused' | 'autoAdd' | 'categoryId' | 'merchant'>>;

function rowToReminder(row: Record<string, unknown>): Reminder {
  return {
    id: row.id as number,
    name: row.name as string,
    amount: row.amount as number,
    dueDate: row.due_date as number,
    currency: (row.currency as string | null) ?? null,
    frequency: (row.frequency as BillFrequency | null) ?? 'once',
    anchorDay: (row.anchor_day as number | null) ?? new Date(row.due_date as number).getDate(),
    remaining: (row.remaining as number | null) ?? null,
    paused: row.paused === 1,
    endedAt: (row.ended_at as number | null) ?? null,
    autoAdd: row.auto_add === 1,
    categoryId: (row.category_id as number | null) ?? null,
    merchant: (row.merchant as string | null) ?? null,
  };
}

export async function getReminders(): Promise<Reminder[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM reminders ORDER BY due_date ASC`,
  );
  return rows.map(rowToReminder);
}

export async function getReminder(id: number): Promise<Reminder | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(`SELECT * FROM reminders WHERE id = ?`, id);
  return row ? rowToReminder(row) : null;
}

/** Inserts when id is null; a new date or repeat setting restarts an ended bill. */
export async function saveReminder(id: number | null, input: ReminderInput): Promise<number> {
  const database = await getDb();
  const previous = id != null ? await getReminder(id) : null;
  const anchorDay = previous && previous.dueDate === input.dueDate ? previous.anchorDay : new Date(input.dueDate).getDate();
  const frequency = input.frequency ?? 'once';
  const rescheduled =
    !!previous &&
    (previous.dueDate !== input.dueDate || previous.frequency !== frequency || (previous.remaining || null) !== (input.remaining || null));
  // Resuming an auto-add bill must not book the paused period
  const dueDate =
    previous?.paused && !input.paused && input.autoAdd && previous.dueDate === input.dueDate
      ? resumeDueDate(input.dueDate, frequency, anchorDay, getDayBounds(new Date()).from)
      : input.dueDate;
  const values = [
    input.name,
    input.amount,
    dueDate,
    input.currency ?? null,
    frequency,
    anchorDay,
    input.remaining ?? null,
    input.paused ? 1 : 0,
    input.autoAdd ? 1 : 0,
    input.categoryId ?? null,
    input.merchant ?? null,
  ];
  if (id != null) {
    await database.runAsync(
      `UPDATE reminders SET name = ?, amount = ?, due_date = ?, currency = ?, frequency = ?, anchor_day = ?,
         remaining = ?, paused = ?, auto_add = ?, category_id = ?, merchant = ?,
         ended_at = CASE WHEN ? THEN NULL ELSE ended_at END WHERE id = ?`,
      [...values, rescheduled ? 1 : 0, id],
    );
    return id;
  }
  const result = await database.runAsync(
    `INSERT INTO reminders
       (name, amount, due_date, currency, frequency, anchor_day, remaining, paused, auto_add, category_id, merchant)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    values,
  );
  return result.lastInsertRowId;
}

export async function deleteReminder(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    await database.runAsync(`DELETE FROM bill_payments WHERE reminder_id = ?`, id);
    await database.runAsync(`DELETE FROM reminders WHERE id = ?`, id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export interface BillPayment {
  id: number;
  dueDate: number;
  txId: number | null;
  amount: number;
}

export async function getBillPayments(reminderId: number): Promise<BillPayment[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM bill_payments WHERE reminder_id = ? ORDER BY due_date DESC`,
    reminderId,
  );
  return rows.map((r) => ({
    id: r.id as number,
    dueDate: r.due_date as number,
    txId: (r.tx_id as number | null) ?? null,
    amount: r.amount as number,
  }));
}

export async function getBillLinkedTxIds(): Promise<number[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ tx_id: number }>(`SELECT tx_id FROM bill_payments WHERE tx_id IS NOT NULL`);
  return rows.map((r) => r.tx_id);
}

/** Records one occurrence and moves the bill on; false when that occurrence is no longer current. */
export async function payBill(
  reminderId: number,
  dueDate: number,
  payment: { txId?: number | null; amount: number; createCash?: boolean },
): Promise<boolean> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    const bill = await getReminder(reminderId);
    if (!bill || bill.endedAt != null || bill.dueDate !== dueDate) {
      await database.runAsync('ROLLBACK');
      return false;
    }
    const booked = await database.getFirstAsync(
      `SELECT id FROM bill_payments WHERE reminder_id = ? AND due_date = ?`,
      reminderId,
      dueDate,
    );
    if (booked) {
      const after = nextDueDate(bill.dueDate, bill.frequency, bill.anchorDay);
      await database.runAsync(
        `UPDATE reminders SET due_date = ?, ended_at = ? WHERE id = ?`,
        [after ?? bill.dueDate, after == null ? Date.now() : null, reminderId],
      );
      await database.runAsync('COMMIT');
      return false;
    }
    let txId = payment.txId ?? null;
    if (payment.createCash) {
      txId = await insertTx({
        amount: payment.amount,
        type: TransactionType.EXPENSE,
        merchant: bill.merchant ?? bill.name,
        bankName: CASH_ACCOUNT,
        timestamp: Math.min(dueDate, Date.now()),
        currency: bill.currency ?? '₹',
        categoryId: bill.categoryId,
        tags: [BILL_TAG],
        isManual: true,
      });
    }
    await database.runAsync(
      `INSERT INTO bill_payments (reminder_id, due_date, tx_id, amount, paid_at) VALUES (?, ?, ?, ?, ?)`,
      [reminderId, dueDate, txId, payment.amount, Date.now()],
    );
    const remaining = bill.remaining == null ? null : Math.max(0, bill.remaining - 1);
    const next = remaining === 0 ? null : nextDueDate(bill.dueDate, bill.frequency, bill.anchorDay);
    await database.runAsync(
      `UPDATE reminders SET due_date = ?, anchor_day = ?, remaining = ?, ended_at = ? WHERE id = ?`,
      [next ?? bill.dueDate, bill.anchorDay, remaining, next == null ? Date.now() : null, reminderId],
    );
    await database.runAsync('COMMIT');
    return true;
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

// ── Loans ──────────────────────────────────────────────────────────────────

export const LOAN_TAG = 'loan';

export async function getLoanEntries(): Promise<LoanEntry[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    // A deleted transaction takes its entry out of the totals until it is restored
    `SELECT * FROM loan_entries
     WHERE tx_id IS NULL OR tx_id NOT IN (SELECT id FROM transactions WHERE deleted_at IS NOT NULL)
     ORDER BY date DESC, id DESC`,
  );
  return rows.map((r) => ({
    id: r.id as number,
    person: r.person as string,
    kind: r.kind as LoanKind,
    amount: r.amount as number,
    currency: r.currency as string,
    date: r.date as number,
    txId: (r.tx_id as number | null) ?? null,
    note: (r.note as string | null) ?? null,
  }));
}

/** A linked or cash-recorded transaction is marked 'loan' so it is neither spend nor income. */
export async function addLoanEntry(input: {
  person: string;
  kind: LoanKind;
  amount: number;
  currency: string;
  date: number;
  note?: string | null;
  txId?: number | null;
  recordCash?: boolean;
}): Promise<void> {
  if (!input.person.trim() || !(input.amount > 0)) throw new Error('Enter a person and a valid amount');
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    let txId = input.txId ?? null;
    if (txId != null) {
      const tx = await getTxById(txId);
      if (!tx || tx.deletedAt != null) throw new Error('That transaction no longer exists');
      if (tx.linkType != null || tx.linkPartnerId != null) throw new Error('That transaction is already linked');
      if (isMoneyOut(input.kind) !== isDebitType(tx.type)) throw new Error('That transaction moved money the other way');
      const usage = await getSplitUsageForTx(txId);
      if (usage.length > 0) throw new Error('That transaction is part of a split; settle it there');
    } else if (input.recordCash) {
      txId = await insertTx({
        amount: input.amount,
        type: isMoneyOut(input.kind) ? TransactionType.EXPENSE : TransactionType.INCOME,
        merchant: input.person.trim(),
        bankName: CASH_ACCOUNT,
        timestamp: input.date,
        currency: input.currency,
        tags: [LOAN_TAG],
        isManual: true,
      });
    }
    if (txId != null) await database.runAsync(`UPDATE transactions SET link_type = 'loan' WHERE id = ?`, txId);
    await database.runAsync(
      `INSERT INTO loan_entries (person, kind, amount, currency, date, tx_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.person.trim(), input.kind, input.amount, input.currency, input.date, txId, input.note ?? null, Date.now()],
    );
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

/** Unmarks a linked transaction, or soft-deletes the cash row Raqm made for the entry. */
export async function removeLoanEntry(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    const entry = await database.getFirstAsync<{ tx_id: number | null }>(`SELECT tx_id FROM loan_entries WHERE id = ?`, id);
    const tx = entry?.tx_id != null ? await getTxById(entry.tx_id) : null;
    if (tx) {
      if (tx.isManual && tx.bankName === CASH_ACCOUNT && tx.tags.includes(LOAN_TAG)) {
        await database.runAsync(`UPDATE transactions SET deleted_at = COALESCE(deleted_at, ?), link_type = NULL WHERE id = ?`, [Date.now(), tx.id]);
      } else {
        await database.runAsync(`UPDATE transactions SET link_type = NULL WHERE id = ? AND link_type = 'loan'`, tx.id);
      }
    }
    await database.runAsync(`DELETE FROM loan_entries WHERE id = ?`, id);
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

// ── Custom rules ───────────────────────────────────────────────────────────

let smartRulesCache: SmartRule[] | null = null;

export async function getSmartRules(): Promise<SmartRule[]> {
  if (smartRulesCache) return smartRulesCache;
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(`SELECT * FROM smart_rules ORDER BY id ASC`);
  const parse = <T>(raw: unknown): T[] => {
    try {
      const value: unknown = JSON.parse(raw as string);
      return Array.isArray(value) ? (value as T[]) : [];
    } catch {
      return [];
    }
  };
  smartRulesCache = rows.map((r) => ({
    id: r.id as number,
    name: r.name as string,
    match: r.match_mode === 'any' ? 'any' : 'all',
    conditions: parse(r.conditions),
    actions: parse<RuleAction>(r.actions),
    enabled: r.enabled === 1,
  }));
  return smartRulesCache;
}

export async function saveSmartRule(id: number | null, rule: Omit<SmartRule, 'id'>): Promise<void> {
  const database = await getDb();
  const values = [rule.name, rule.match, JSON.stringify(rule.conditions), JSON.stringify(rule.actions), rule.enabled ? 1 : 0];
  if (id != null) {
    await database.runAsync(
      `UPDATE smart_rules SET name = ?, match_mode = ?, conditions = ?, actions = ?, enabled = ? WHERE id = ?`,
      [...values, id],
    );
  } else {
    await database.runAsync(
      `INSERT INTO smart_rules (name, match_mode, conditions, actions, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [...values, Date.now()],
    );
  }
  smartRulesCache = null;
}

export async function deleteSmartRule(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM smart_rules WHERE id = ?`, id);
  smartRulesCache = null;
}

export function ruleTargetFor(tx: {
  merchant?: string | null;
  smsBody?: string | null;
  rawSms?: string | null;
  bankName: string;
  accountLast4?: string | null;
  amount: number;
  type: TransactionType;
}): RuleTarget {
  return {
    merchant: tx.merchant ?? null,
    sms: tx.smsBody ?? tx.rawSms ?? null,
    account: `${tx.bankName} ${tx.accountLast4 ?? ''}`,
    amount: tx.amount,
    isDebit: !isCreditType(tx.type),
  };
}

// ── Named budgets ──────────────────────────────────────────────────────────

export interface NamedBudget {
  id: number;
  name: string;
  amount: number;
  categoryIds: number[];
}

export async function getNamedBudgets(): Promise<NamedBudget[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(`SELECT * FROM named_budgets ORDER BY id ASC`);
  return rows.map((r) => {
    let categoryIds: number[] = [];
    try {
      const parsed: unknown = JSON.parse(r.category_ids as string);
      if (Array.isArray(parsed)) categoryIds = parsed.filter((c): c is number => typeof c === 'number');
    } catch {
      // a damaged list counts nothing
    }
    return { id: r.id as number, name: r.name as string, amount: r.amount as number, categoryIds };
  });
}

export async function saveNamedBudget(id: number | null, budget: Omit<NamedBudget, 'id'>): Promise<void> {
  const database = await getDb();
  const values = [budget.name, budget.amount, JSON.stringify(budget.categoryIds)];
  if (id != null) {
    await database.runAsync(`UPDATE named_budgets SET name = ?, amount = ?, category_ids = ? WHERE id = ?`, [...values, id]);
  } else {
    await database.runAsync(
      `INSERT INTO named_budgets (name, amount, category_ids, created_at) VALUES (?, ?, ?, ?)`,
      [...values, Date.now()],
    );
  }
}

export async function deleteNamedBudget(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM named_budgets WHERE id = ?`, id);
}

// ── Savings goals ───────────────────────────────────────────────────────────

export interface SavingsGoal {
  id: number;
  name: string;
  target: number;
  currency: string;
  targetDate: number | null;
  contributions: { id: number; amount: number; date: number }[];
}

export async function getGoals(): Promise<SavingsGoal[]> {
  const database = await getDb();
  const goals = await database.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM savings_goals WHERE deleted_at IS NULL ORDER BY created_at ASC`,
  );
  const rows = await database.getAllAsync<{ id: number; goal_id: number; amount: number; date: number }>(
    `SELECT * FROM goal_contributions ORDER BY date DESC, id DESC`,
  );
  return goals.map((g) => ({
    id: g.id as number,
    name: g.name as string,
    target: g.target as number,
    currency: g.currency as string,
    targetDate: (g.target_date as number | null) ?? null,
    contributions: rows.filter((r) => r.goal_id === g.id).map(({ id, amount, date }) => ({ id, amount, date })),
  }));
}

export async function saveGoal(
  id: number | null,
  goal: Pick<SavingsGoal, 'name' | 'target' | 'currency' | 'targetDate'>,
): Promise<void> {
  if (!goal.name.trim()) throw new Error('Give the goal a name.');
  if (!(goal.target > 0)) throw new Error('Enter a target above zero.');
  const database = await getDb();
  const values = [goal.name.trim(), goal.target, goal.currency, goal.targetDate];
  if (id == null) {
    await database.runAsync(
      `INSERT INTO savings_goals (name, target, currency, target_date, created_at) VALUES (?, ?, ?, ?, ?)`,
      [...values, Date.now()],
    );
  } else {
    await database.runAsync(`UPDATE savings_goals SET name = ?, target = ?, currency = ?, target_date = ? WHERE id = ?`, [...values, id]);
  }
}

export async function deleteGoal(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE savings_goals SET deleted_at = ? WHERE id = ?`, Date.now(), id);
}

/** A negative amount is money taken back out of the goal. */
export async function addGoalContribution(goalId: number, amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter an amount.');
  const database = await getDb();
  await database.runAsync(`INSERT INTO goal_contributions (goal_id, amount, date) VALUES (?, ?, ?)`, goalId, amount, Date.now());
}

export async function removeGoalContribution(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM goal_contributions WHERE id = ?`, id);
}

// ── Investments ─────────────────────────────────────────────────────────────

export interface Investment {
  id: number;
  name: string;
  currency: string;
  /** Newest first */
  snapshots: { id: number; date: number; invested: number; value: number }[];
}

export async function getInvestments(): Promise<Investment[]> {
  const database = await getDb();
  const investments = await database.getAllAsync<{ id: number; name: string; currency: string }>(
    `SELECT id, name, currency FROM investments WHERE deleted_at IS NULL ORDER BY created_at ASC`,
  );
  const rows = await database.getAllAsync<{ id: number; investment_id: number; date: number; invested: number; value: number }>(
    `SELECT * FROM investment_snapshots ORDER BY date DESC, id DESC`,
  );
  return investments.map((i) => ({
    ...i,
    snapshots: rows.filter((r) => r.investment_id === i.id).map(({ id, date, invested, value }) => ({ id, date, invested, value })),
  }));
}

/** Records what has been put in and what it is worth today; creates the investment when id is null. */
export async function recordInvestment(
  id: number | null,
  input: { name: string; currency: string; invested: number; value: number },
): Promise<void> {
  if (!input.name.trim()) throw new Error('Give the investment a name.');
  if (!(input.invested >= 0) || !(input.value >= 0)) throw new Error('Enter the invested amount and current value.');
  const database = await getDb();
  await database.runAsync('BEGIN');
  try {
    let investmentId = id;
    if (investmentId == null) {
      investmentId = (await database.runAsync(
        `INSERT INTO investments (name, currency, created_at) VALUES (?, ?, ?)`,
        input.name.trim(), input.currency, Date.now(),
      )).lastInsertRowId;
    } else {
      await database.runAsync(`UPDATE investments SET name = ? WHERE id = ?`, input.name.trim(), investmentId);
    }
    await database.runAsync(
      `INSERT INTO investment_snapshots (investment_id, date, invested, value) VALUES (?, ?, ?, ?)`,
      investmentId, Date.now(), input.invested, input.value,
    );
    await database.runAsync('COMMIT');
  } catch (e) {
    await database.runAsync('ROLLBACK');
    throw e;
  }
}

export async function removeInvestmentSnapshot(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`DELETE FROM investment_snapshots WHERE id = ?`, id);
}

export async function deleteInvestment(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(`UPDATE investments SET deleted_at = ? WHERE id = ?`, Date.now(), id);
}

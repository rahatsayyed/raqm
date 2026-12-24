import React, {
  useEffect,
  useRef,
  useMemo,
  useState,
  useCallback,
} from "react";
import {
  View,
  Text,
  ScrollView,
  Animated,
  Modal,
  Pressable,
  TouchableOpacity,
  PermissionsAndroid,
  Alert,
  useColorScheme,
} from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useStartupStore } from "../../store/startupStore";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Colors, Spacing, Radius } from "../../theme";
import { accountLabel } from "../../utils/accountLabel";
import { useTxStore } from "../../store/txStore";
import { TransactionType } from "@rahatsayyed/bank-sms-parser";
import type {
  TxRecord,
  GroceryList,
  Category,
  Reminder,
} from "../../db/database";
import {
  getSetting,
  getCategories,
  getGroceryLists,
  linkTxToList,
  getReminders,
  getAccounts,
  type Account,
  getDismissedMismatchKeys,
  dismissMismatchKey,
  getFailedSms,
  getNotificationSuggestions,
  getAccountOrder,
  getInvestments,
  type Investment,
} from "../../db/database";
import { countsTowardTotals } from "../../services/txIntelligence";
import { isRefundCredit, nettedPartner, toSpendRows } from "../../services/txIntelligenceCore";
import { detectBalanceMismatches, type BalanceMismatch } from "../../services/balanceIntegrity";
import { cardDues, detectRecurringDues, mergeDues } from "../../services/dues";
import { accountKey, sortByAccountOrder } from "../../utils/accountOrder";
import { getBudgetStatuses } from "../../services/budgets";
import { getCycleBounds, getDayBounds } from "../../utils/period";
import { getCycleConfig } from "../../services/cycle";
import type { MainStackParamList } from "../../navigation/types";
import { formatAmount, overByPrefix } from "../../utils/format";
import { resolveDisplayIncome } from "../../utils/displayIncome";
import { spendForecast, USUAL_PERIODS, type SpendForecast } from "../../utils/forecast";
import { MaskedValue, MASK_TEXT } from "../../components/MaskedValue";
import { useHiddenBalanceStore } from "../../store/hiddenBalanceStore";
import { TuneIcon, SearchIcon } from "../../components/TabIcon";
import { cn } from "../../utils/cn";
import { TopHeader } from "../../components/TopHeader";
import { useStatusStripStore } from "../../store/statusStripStore";
import { Colors as ThemeColors } from "../../theme";
import {
  HomeHero,
  HomeTransactionRow,
  AdvisorCard,
  SectionHeader,
  BalanceMismatchStack,
  NeedsAttentionCard,
  ObligationCard,
} from "../../components/dashboard";
import { AccountLiquidityCard } from "../../components/AccountLiquidityCard";
import { RefreshAccountSheet } from "../../components/RefreshAccountSheet";
import { homeCurrency } from '../../utils/homeCurrency';
import { balanceCurrencies } from '../../services/netWorthMath';
import { homeValue } from '../../services/fx';
import { getFxRates } from '../../services/money';
import { UnconvertedNote } from '../../components/UnconvertedNote';
import { investmentValues, sumByCurrency } from '../../services/netWorthMath';

const GROCERY_KEYWORDS = /grocer|bigbasket|blinkit|zepto|dmart|instamart/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const DRAWER_ROWS = 30;

function isDebit(type: TransactionType): boolean {
  return (
    type === TransactionType.EXPENSE ||
    type === TransactionType.TRANSFER ||
    type === TransactionType.INVESTMENT
  );
}

function isCredit(type: TransactionType): boolean {
  return type === TransactionType.INCOME || type === TransactionType.CREDIT;
}

function dayTitle(ts: number): string {
  const day = new Date(ts).toDateString();
  if (day === new Date().toDateString()) return "Today";
  if (day === new Date(Date.now() - DAY_MS).toDateString()) return "Yesterday";
  return shortDate(ts);
}

function shortDate(ts: number): string {
  return new Date(ts).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

function shortTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "IN 3 DAYS" / "OCT 30" style labels for upcoming obligations. */
function upcomingLabel(ts: number): string {
  const rawDays = Math.round((ts - Date.now()) / DAY_MS);
  if (rawDays < 0)
    return rawDays === -1
      ? "OVERDUE 1 DAY"
      : `OVERDUE ${Math.abs(rawDays)} DAYS`;
  const days = rawDays;
  if (days === 0) return "TODAY";
  if (days === 1) return "TOMORROW";
  if (days <= 7) return `IN ${days} DAYS`;
  return new Date(ts)
    .toLocaleDateString("en-IN", { day: "numeric", month: "short" })
    .toUpperCase();
}

interface HomeMetrics {
  net: number;
  income: number;
  incomeIsLastMonth: boolean;
  monthSpent: number;
  spentToday: number;
  vsAvgPct: number | null; // today vs daily average, +ve = above average
  forecast: SpendForecast | null;
  vsLastMonthPct: number | null; // month-to-date vs same span last month, +ve = higher
  topCategoryName: string | null;
  // null when no top-level plan AND no per-category budgets are set — the safe-to-spend
  // card hides itself rather than show 0. When a top-level plan (planned_monthly_expense
  // setting) is set, it takes over from the per-category-budget sum below, since a
  // category-only sum silently ignores any spending in an unbudgeted category.
  safeToSpend: number | null;
  perDaySafeToSpend: number | null;
  plannedMonthlyExpense: number | null;
  budgetRemaining: number;
  budgetTotal: number | null;
  upcomingBillsSum: number;
  budgetsLoaded: boolean;
}

const EMPTY_METRICS: HomeMetrics = {
  net: 0,
  income: 0,
  incomeIsLastMonth: false,
  monthSpent: 0,
  spentToday: 0,
  vsAvgPct: null,
  forecast: null,
  vsLastMonthPct: null,
  topCategoryName: null,
  safeToSpend: null,
  perDaySafeToSpend: null,
  plannedMonthlyExpense: null,
  budgetRemaining: 0,
  budgetTotal: null,
  upcomingBillsSum: 0,
  budgetsLoaded: false,
};

/** Refund-netted expense sum over a window (same math as the rest of the app). */
function spentIn(txs: TxRecord[], from: number, to: number): number {
  let spent = 0;
  const byId = new Map(txs.map((t) => [t.id, t]));
  for (const tx of txs) {
    if (tx.timestamp < from || tx.timestamp > to) continue;
    if (tx.deletedAt) continue;
    if (!countsTowardTotals(tx)) continue;
    if (isRefundCredit(tx)) spent -= nettedPartner(tx, byId) ? tx.amount : 0;
    else if (isDebit(tx.type)) spent += tx.amount;
  }
  return spent;
}

// Animated.View isn't wrapped by NativeWind's interop — the toast keeps a
// style object so the animated opacity/translate compose with its layout.
const toastStyle = {
  position: "absolute" as const,
  top: 0,
  left: 0,
  right: 0,
  zIndex: 100,
  margin: Spacing.md,
  borderRadius: Radius.xl,
  backgroundColor: Colors.primary,
  paddingHorizontal: Spacing.md,
  paddingVertical: 12,
};

export function DashboardScreen() {
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const txs = useTxStore((s) => s.txs);
  const moneyTxs = useTxStore((s) => s.moneyTxs);
  const accountLabels = useTxStore((s) => s.accountLabels);
  const [newTxLabel, setNewTxLabel] = React.useState<string | null>(null);
  const toastAnim = useRef(new Animated.Value(0)).current;
  const [linkPromptTxId, setLinkPromptTxId] = useState<number | null>(null);
  const [showListPicker, setShowListPicker] = useState(false);
  // Snapshot of the tx id for the open picker — the toast's auto-dismiss timer clears
  // linkPromptTxId independently, which would otherwise null it under an open modal.
  const [pickerTxId, setPickerTxId] = useState<number | null>(null);
  const [activeGroceryLists, setActiveGroceryLists] = useState<GroceryList[]>(
    [],
  );
  const [categories, setCategories] = useState<Category[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [dismissedMismatchKeys, setDismissedMismatchKeys] = useState<Set<string>>(new Set());
  const [failedSmsCount, setFailedSmsCount] = useState(0);
  const [suggestionCount, setSuggestionCount] = useState(0);
  const [manualUpdateTarget, setManualUpdateTarget] = useState<BalanceMismatch | null>(null);
  const groceriesCategoryId = useMemo(
    () => categories.find((c) => c.key === "Groceries")?.id ?? null,
    [categories],
  );
  // Read inside the SMS listener instead of depending on it directly — categories load
  // asynchronously shortly after mount, so groceriesCategoryId flips from null to a real
  // id right around app startup. Depending on it directly tore down and recreated the
  // whole SMS subscription during that exact window, which could silently drop a
  // live-arriving SMS event landing in the gap between unsubscribe and resubscribe.
  const groceriesCategoryIdRef = useRef<number | null>(null);
  useEffect(() => {
    groceriesCategoryIdRef.current = groceriesCategoryId;
  }, [groceriesCategoryId]);

  const [dueAccounts, setDueAccounts] = useState<Account[]>([]);
  const loadReminders = useCallback(() => {
    getReminders().then(setReminders);
    getAccounts().then(setDueAccounts);
  }, []);
  useFocusEffect(loadReminders);

  useEffect(() => {
    getCategories().then(setCategories);
    loadReminders();
    getDismissedMismatchKeys().then(setDismissedMismatchKeys);
  }, [loadReminders]);

  // This screen stays mounted beneath the pushed Dues & Reminders / SMS Inbox screens, so
  // a reminder added there, or a dismiss recorded from a previous mount, needs a
  // focus-triggered reload to show up here.
  useFocusEffect(
    useCallback(() => {
      loadReminders();
      getDismissedMismatchKeys().then(setDismissedMismatchKeys);
      getFailedSms().then((rows) => setFailedSmsCount(rows.length));
      getNotificationSuggestions().then((rows) => setSuggestionCount(rows.length));
    }, [loadReminders]),
  );

  const handleDismissMismatch = useCallback((mismatch: BalanceMismatch) => {
    setDismissedMismatchKeys((prev) => {
      const next = new Set(prev);
      next.add(mismatch.key);
      return next;
    });
    dismissMismatchKey(mismatch.key);
  }, []);

  const handleUpdateMismatchBalance = useCallback(async (newBalance: number) => {
    if (!manualUpdateTarget) return;
    await useTxStore.getState().add({
      amount: 0,
      type: TransactionType.BALANCE_UPDATE,
      bankName: manualUpdateTarget.bankName,
      accountLast4: manualUpdateTarget.last4,
      timestamp: Date.now(),
      balance: newBalance,
      currency: manualUpdateTarget.currency,
      isManual: true,
    });
    // A manual correction is a resolution, not just an acknowledgement — the historical
    // mismatch record won't disappear on its own (it's dated in the past), so dismiss it.
    handleDismissMismatch(manualUpdateTarget);
  }, [manualUpdateTarget, handleDismissMismatch]);

  // Repair path for installs that predate requesting RECEIVE_SMS explicitly: onboarding
  // used to request only READ_SMS, assuming Android would auto-grant RECEIVE_SMS as a
  // sibling in the same permission group — that assumption doesn't hold on every OS/OEM
  // (confirmed false on at least one Samsung/OneUI build), so the live-SMS receiver can
  // end up permanently unable to fire with no visible error. Checking here means every
  // existing install gets this fixed the next time they open the app, without needing to
  // reinstall or redo onboarding.
  useEffect(() => {
    PermissionsAndroid.check("android.permission.RECEIVE_SMS" as never).then((granted) => {
      if (!granted) {
        PermissionsAndroid.request("android.permission.RECEIVE_SMS" as never, {
          title: "SMS Access",
          message: "Raqm needs this to detect new transactions the moment they arrive.",
          buttonPositive: "Allow",
        });
      }
    });
  }, []);

  // Actual parsing/insert/notification now happens exclusively in processIncomingSms
  // (src/services/smsProcessing.ts), invoked by the "SmsBackgroundTask" headless JS task
  // (index.ts) that HeadlessSmsTaskService starts natively — the only path that survives
  // Android killing the app's process. That single path also runs when this screen is
  // mounted (React Native reuses the already-running JS instance rather than booting a
  // second one), so this effect just watches the store for a newly-arrived transaction to
  // drive this screen's own toast/grocery-link UI, without doing any processing itself.
  const lastSeenTxIdRef = useRef<number | null>(null);
  useEffect(() => {
    const top = txs[0];
    if (!top) return;
    if (lastSeenTxIdRef.current === null) {
      lastSeenTxIdRef.current = top.id; // don't fire a toast for pre-existing data on mount
      return;
    }
    if (top.id === lastSeenTxIdRef.current) return;
    lastSeenTxIdRef.current = top.id;

    // Guards against a rescan/import/hide/merge reshuffling the top row from also firing
    // this toast — a genuinely new live SMS's timestamp is always "now".
    if (Date.now() - top.timestamp > 20_000) return;
    if (top.deletedAt || !countsTowardTotals(top)) return;

    const sign = isDebit(top.type) ? "-" : "+";
    const txBankLabel = accountLabel(top.bankName, top.accountLast4, accountLabels);
    const label = top.merchant
      ? `${sign}${formatAmount(top.amount, top.currency)} · ${top.merchantDisplay}`
      : `New transaction from ${txBankLabel}`;
    setNewTxLabel(label);

    const isGrocery =
      (top.categoryId !== null && top.categoryId === groceriesCategoryIdRef.current) ||
      (top.merchant ? GROCERY_KEYWORDS.test(top.merchant) : false);

    if (isGrocery) {
      setLinkPromptTxId(top.id);
      getGroceryLists().then((lists) => setActiveGroceryLists(lists.filter((l) => l.completedAt === null)));
    } else {
      setLinkPromptTxId(null);
    }

    const dismissDelay = isGrocery ? 6000 : 3000;
    Animated.sequence([
      Animated.timing(toastAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.delay(dismissDelay),
      Animated.timing(toastAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setNewTxLabel(null);
      setLinkPromptTxId(null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs, accountLabels]);

  const [metrics, setMetrics] = useState<HomeMetrics>(EMPTY_METRICS);
  const [monthBounds, setMonthBounds] = useState<{
    from: number;
    to: number;
  } | null>(null);

  const computeMetrics = useCallback(() => {
    let cancelled = false;
    (async () => {
      const cycleConfig = await getCycleConfig();
      const now = new Date();
      const { from, to } = getCycleBounds(now, cycleConfig);
      if (!cancelled) setMonthBounds({ from, to });

      const catSpend = new Map<number, number>();
      for (const tx of toSpendRows(moneyTxs)) {
        if (tx.timestamp < from || tx.timestamp > to) continue;
        if (tx.categoryId != null) {
          catSpend.set(
            tx.categoryId,
            (catSpend.get(tx.categoryId) ?? 0) + tx.amount,
          );
        }
      }
      const monthSpent = spentIn(moneyTxs, from, to);
      const last = getCycleBounds(new Date(from - 1), cycleConfig);
      const { income, isLastMonth: incomeIsLastMonth } = resolveDisplayIncome(
        moneyTxs,
        { from, to },
        last,
        categories.find((c) => c.key === "Salary")?.id ?? null,
      );
      const net = income - monthSpent;

      const day = getDayBounds(now);
      const spentToday = spentIn(moneyTxs, day.from, day.to);

      const daysElapsed = Math.max(
        1,
        Math.ceil((now.getTime() - from) / DAY_MS),
      );
      const totalDays = Math.max(daysElapsed, Math.round((to - from) / DAY_MS));
      const dailyAvg = monthSpent / daysElapsed;
      const vsAvgPct =
        dailyAvg > 0
          ? Math.round(((spentToday - dailyAvg) / dailyAvg) * 100)
          : null;
      const previousSpends: (number | null)[] = [];
      let cursor = from;
      for (let i = 0; i < USUAL_PERIODS; i++) {
        const period = getCycleBounds(new Date(cursor - 1), cycleConfig);
        const hasData = moneyTxs.some((t) => !t.deletedAt && t.timestamp >= period.from && t.timestamp <= period.to);
        previousSpends.push(hasData ? spentIn(moneyTxs, period.from, period.to) : null);
        cursor = period.from;
      }
      const forecast = spendForecast(monthSpent, daysElapsed, totalDays, previousSpends);

      // Same span last cycle: from last period's start, the same number of ms elapsed.
      const lastSpanSpent = spentIn(
        moneyTxs,
        last.from,
        last.from + (now.getTime() - from),
      );
      const vsLastMonthPct =
        lastSpanSpent > 0
          ? Math.round(((monthSpent - lastSpanSpent) / lastSpanSpent) * 100)
          : null;

      let topCategoryName: string | null = null;
      let topAmount = 0;
      for (const [catId, amount] of catSpend) {
        if (amount > topAmount) {
          topAmount = amount;
          topCategoryName =
            categories.find((c) => c.id === catId)?.name ?? null;
        }
      }

      // Core spend numbers first so the hero doesn't wait on the budget and FX lookups below.
      if (!cancelled) {
        setMetrics((prev) => ({ ...prev, net, income, incomeIsLastMonth, monthSpent, spentToday, vsAvgPct, forecast, vsLastMonthPct, topCategoryName }));
      }

      // Safe to spend = what's left against a top-level monthly plan (if the user set one
      // in Budgets), else the sum across per-category budgets — either way minus bills due
      // in the next 7 days. Traceable on tap (see the alert below) rather than PocketGuard's
      // black-box number, which was this case study's most-cited source of user distrust.
      //
      // The per-category-budget sum alone silently ignores spending in any category that
      // has no budget of its own — a user who only budgets "Food" but spends heavily
      // elsewhere would see a misleadingly small remaining number. A top-level plan (set
      // once in Budgets) fixes that by comparing against total month spend directly.
      const statuses = await getBudgetStatuses(now, moneyTxs);
      const budgetRemaining = statuses.reduce(
        (sum, s) => sum + Math.max(0, s.limit - s.spent),
        0,
      );
      const bills7d = mergeDues(
        detectRecurringDues(moneyTxs, 7 * DAY_MS),
        reminders,
      ).filter((d) => d.dueTs >= now.getTime());
      const home = homeCurrency(moneyTxs);
      const rates = await getFxRates();
      const upcomingBillsSum = bills7d.reduce(
        (sum, d) => sum + (homeValue({ amount: d.amount, currency: d.currency ?? home, rawSms: null }, home, rates) ?? 0),
        0,
      );

      const plannedStr = await getSetting("planned_monthly_expense");
      const plannedMonthlyExpense =
        plannedStr && Number(plannedStr) > 0 ? Number(plannedStr) : null;

      const budgetTotal =
        plannedMonthlyExpense ?? (statuses.length > 0 ? statuses.reduce((sum, s) => sum + s.limit, 0) : null);

      const safeToSpend =
        plannedMonthlyExpense != null
          ? plannedMonthlyExpense - monthSpent - upcomingBillsSum
          : statuses.length > 0
            ? budgetRemaining - upcomingBillsSum
            : null;

      // Days remaining in the current period, inclusive of today (daysElapsed already
      // counts today as elapsed via Math.ceil above).
      const daysRemaining = Math.max(1, totalDays - daysElapsed + 1);
      const perDaySafeToSpend =
        safeToSpend != null ? safeToSpend / daysRemaining : null;

      if (!cancelled) {
        setMetrics({
          net,
          income,
          incomeIsLastMonth,
          monthSpent,
          spentToday,
          vsAvgPct,
          forecast,
          vsLastMonthPct,
          topCategoryName,
          safeToSpend,
          perDaySafeToSpend,
          plannedMonthlyExpense,
          budgetRemaining,
          budgetTotal,
          upcomingBillsSum,
          budgetsLoaded: true,
        });
        useStartupStore.getState().markDashboardReady();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [moneyTxs, categories, reminders]);

  // Recompute when txs change.
  useEffect(() => {
    const cleanup = computeMetrics();
    return cleanup;
  }, [computeMetrics]);

  // Recompute when screen gains focus (e.g., after Settings change).
  useFocusEffect(
    useCallback(() => {
      return computeMetrics(); // chain the cancelled-flag cleanup on blur/unfocus
    }, [computeMetrics]),
  );

  const [accountOrder, setAccountOrderState] = useState<string[]>([]);
  useFocusEffect(
    useCallback(() => {
      getAccountOrder().then(setAccountOrderState);
    }, []),
  );

  const accounts = useMemo(() => {
    const map = new Map<
      string,
      {
        bankName: string;
        last4: string | null;
        balance: number;
        currency: string;
        timestamp: number;
        monthSpend: number;
      }
    >();
    const currencyOf = balanceCurrencies(txs, homeCurrency(txs));
    for (const tx of txs) {
      if (tx.isFromCard || tx.balance == null) continue;
      const key = `${tx.bankName}|${tx.accountLast4 ?? ""}`;
      const existing = map.get(key);
      if (!existing || tx.timestamp > existing.timestamp) {
        map.set(key, {
          bankName: tx.bankName,
          last4: tx.accountLast4,
          balance: tx.balance,
          currency: currencyOf(tx),
          timestamp: tx.timestamp,
          monthSpend: existing?.monthSpend ?? 0,
        });
      }
    }
    // Same debit convention as the rest of this screen (EXPENSE + TRANSFER + INVESTMENT).
    if (monthBounds) {
      for (const tx of toSpendRows(moneyTxs, isDebit)) {
        if (tx.timestamp < monthBounds.from || tx.timestamp > monthBounds.to)
          continue;
        const key = `${tx.bankName}|${tx.accountLast4 ?? ""}`;
        const acc = map.get(key);
        if (acc) acc.monthSpend += tx.amount;
      }
    }
    const bySpend = Array.from(map.values()).sort((a, b) => b.monthSpend - a.monthSpend);
    return sortByAccountOrder(bySpend, (a) => accountKey(a.bankName, a.last4), accountOrder);
  }, [txs, moneyTxs, monthBounds, accountOrder]);

  const [investments, setInvestments] = useState<Investment[]>([]);
  useFocusEffect(
    useCallback(() => {
      getInvestments().then(setInvestments);
    }, []),
  );

  // BALANCE_UPDATE rows are ₹0 internal bookkeeping markers (manual balance corrections /
  // balance-inquiry SMS) — real for balanceIntegrity.ts's mismatch math, but not activity
  // the user should see surfacing as a "recent" transaction.
  const recent = useMemo(
    () =>
      txs
        .filter((t) => t.type !== TransactionType.BALANCE_UPDATE)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, DRAWER_ROWS),
    [txs],
  );

  const recentGroups = useMemo(() => {
    const groups: { title: string; rows: TxRecord[] }[] = [];
    for (const tx of recent) {
      const title = dayTitle(tx.timestamp);
      const last = groups[groups.length - 1];
      if (last?.title === title) last.rows.push(tx);
      else groups.push({ title, rows: [tx] });
    }
    return groups;
  }, [recent]);

  const drawerGroups = recentGroups.length > 0 ? recentGroups : [{ title: "Today", rows: [] as TxRecord[] }];

  const openTx = useCallback(
    (id: number) => navigation.navigate("TransactionDetail", { transactionId: id }),
    [navigation],
  );

  const dark = useColorScheme() === "dark";
  // Drawer snaps between resting under the hero and covering the screen.
  const [heroHeight, setHeroHeight] = useState(0);
  const [viewHeight, setViewHeight] = useState(0);
  useFocusEffect(
    useCallback(() => {
      useStatusStripStore.setState({
        strip: { color: dark ? ThemeColors.homeBgDark : ThemeColors.homeBg, icons: dark ? "light" : "dark" },
      });
      return () => useStatusStripStore.setState({ strip: null });
    }, [dark]),
  );

  // Needs attention: a gap between the bank-reported balance and what our transaction
  // history would predict — usually means we missed/failed to parse an SMS. Dismissed
  // mismatches are keyed per-transaction, so a *new* gap still surfaces even after an
  // older one on the same account was dismissed.
  const balanceMismatches = useMemo(
    () => detectBalanceMismatches(txs).filter((m) => !dismissedMismatchKeys.has(m.key)),
    [txs, dismissedMismatchKeys],
  );

  // Dues & Reminders: recurring merchants' next expected charge, merged with manual
  // reminders, soonest first. Detection logic is shared with DuesRemindersScreen.
  const upcoming = useMemo(
    () =>
      mergeDues(detectRecurringDues(txs, 30 * DAY_MS), reminders, cardDues(dueAccounts)).slice(0, 5),
    [txs, reminders, dueAccounts],
  );

  const categoryName = useCallback(
    (id: number | null) =>
      id == null ? null : (categories.find((c) => c.id === id)?.name ?? null),
    [categories],
  );

  const currency = homeCurrency(txs);
  const netWorth = useMemo(
    () => sumByCurrency(
      [...accounts.map((a) => ({ amount: a.balance, currency: a.currency })), ...investmentValues(investments, Date.now())],
      currency,
    ),
    [accounts, investments, currency],
  );
  const hideBankText = useHiddenBalanceStore((s) => s.hidden.bank_balance || !s.hydrated);

  // The advisor sentence interpolates the month-spend figure into prose, so it
  // can't host a MaskedValue — substitute the mask text at the string level
  // instead, or the expense mask would be trivially bypassed by reading this
  // card. Masked-while-unhydrated for the same reason MaskedValue is.
  const hideExpenseText = useHiddenBalanceStore(
    (s) => s.hidden.expense || !s.hydrated,
  );

  // Advisor line: calm, factual, never shaming (DESIGN.md §11/§12).
  const advisorLine = useMemo(() => {
    if (txs.length === 0)
      return "We're still learning your financial patterns. Insights will appear as your timeline grows.";
    if (metrics.vsLastMonthPct == null) {
      return `You've spent ${
        hideExpenseText ? MASK_TEXT : formatAmount(metrics.monthSpent, currency)
      } so far this month.`;
    }
    if (metrics.vsLastMonthPct <= 0) {
      return `Your spending is ${Math.abs(metrics.vsLastMonthPct)}% lower than this time last month.`;
    }
    const driver = metrics.topCategoryName
      ? `, led by ${metrics.topCategoryName}`
      : "";
    return `Spending is ${metrics.vsLastMonthPct}% higher than this time last month${driver}.`;
  }, [txs.length, metrics, currency, hideExpenseText]);

  const forecastText = useMemo(() => {
    const f = metrics.forecast;
    if (!f) return null;
    const money = (v: number) => (hideExpenseText ? MASK_TEXT : formatAmount(Math.round(v), currency));
    let line = `At this pace you'll spend about ${money(f.projected)} by the end of this period.`;
    if (f.usual === null) return { line, footnote: undefined };
    const diff = f.projected - f.usual;
    if (!hideExpenseText) line += ` That is ${money(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than usual.`;
    if (f.dailyToUsual !== null) line += ` Keep to ${money(f.dailyToUsual)} a day to stay at your usual.`;
    return { line, footnote: `Usual: ${money(f.usual)}, the average of your last ${USUAL_PERIODS} periods` };
  }, [metrics.forecast, currency, hideExpenseText]);

  return (
    <View className="flex-1">
      {newTxLabel && (
        <Animated.View
          style={[
            toastStyle,
            {
              opacity: toastAnim,
              transform: [
                {
                  translateY: toastAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-16, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <Text className="font-inter-medium text-[16px] leading-[24px] text-on-primary-container">
            ⚡ {newTxLabel}
          </Text>
          {linkPromptTxId !== null && (
            <TouchableOpacity
              onPress={() => {
                setPickerTxId(linkPromptTxId);
                setShowListPicker(true);
              }}
              className="mt-[8px] self-start"
            >
              <Text className="font-mono text-[12px] leading-[16px] tracking-[0.6px] text-on-primary underline">
                Link to list?
              </Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      )}

      <Modal
        visible={showListPicker}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowListPicker(false);
          setPickerTxId(null);
        }}
      >
        <Pressable
          className="flex-1 bg-black/60 justify-center p-[24px]"
          onPress={() => {
            setShowListPicker(false);
            setPickerTxId(null);
          }}
        >
          <View className="bg-brand-surface rounded-[16px] border border-brand-line p-[24px]">
            <Text className="font-inter-bold text-[16px] leading-[26px] text-brand-ink mb-[16px]">
              Link to which list?
            </Text>
            {activeGroceryLists.map((l) => (
              <TouchableOpacity
                key={l.id}
                className="py-[12px] border-b border-brand-line"
                onPress={async () => {
                  if (pickerTxId !== null) await linkTxToList(l.id, pickerTxId);
                  setShowListPicker(false);
                  setPickerTxId(null);
                  setLinkPromptTxId(null);
                }}
              >
                <Text className="font-inter text-body-standard text-brand-ink">
                  {l.name}
                </Text>
              </TouchableOpacity>
            ))}
            {activeGroceryLists.length === 0 && (
              <Text className="font-inter text-[14px] leading-[20px] text-brand-muted py-[8px]">
                No active lists
              </Text>
            )}
          </View>
        </Pressable>
      </Modal>

      <ScrollView
        className="flex-1 bg-home-bg dark:bg-home-bg-dark"
        contentContainerClassName="grow"
        contentContainerStyle={{ minHeight: viewHeight + heroHeight }}
        showsVerticalScrollIndicator={false}
        onLayout={(e) => setViewHeight(e.nativeEvent.layout.height)}
        stickyHeaderIndices={drawerGroups.map((_, i) => 1 + i * 2)}
        snapToOffsets={heroHeight ? [heroHeight] : undefined}
        snapToEnd={false}
      >
        <View onLayout={(e) => setHeroHeight(e.nativeEvent.layout.height)}>
        <TopHeader
          light={!dark}
          onNotificationPress={() => navigation.navigate("DuesReminders")}
        />

        <HomeHero
          spent={metrics.monthSpent}
          currency={currency}
          insight={advisorLine}
          budgetTotal={metrics.budgetTotal}
          safeToSpend={metrics.safeToSpend}
          perDay={metrics.perDaySafeToSpend}
          budgetsLoaded={metrics.budgetsLoaded}
          onSetBudgetPress={() => navigation.navigate("Budgets")}
          onSafeToSpendPress={() =>
            Alert.alert(
              "Safe to spend",
              metrics.plannedMonthlyExpense != null
                ? `Planned this month: ${formatAmount(metrics.plannedMonthlyExpense, currency)}\n` +
                  `Spent so far: ${formatAmount(metrics.monthSpent, currency)}\n` +
                  `Bills due in 7 days: ${formatAmount(metrics.upcomingBillsSum, currency)}`
                : `Budget remaining: ${formatAmount(metrics.budgetRemaining, currency)}\n` +
                  `Bills due in 7 days: ${formatAmount(metrics.upcomingBillsSum, currency)}`,
            )
          }
        />

        </View>

        {drawerGroups.flatMap((group, groupIndex) => [
          <View key={`title-${group.title}`} className="bg-home-bg dark:bg-home-bg-dark">
            <View
              className={cn(
                "flex-row items-center justify-between px-lg pb-sm min-h-[72px] bg-home-sheet dark:bg-home-sheet-dark",
                groupIndex === 0 ? "rounded-t-[32px] pt-lg" : "pt-sm",
              )}
            >
              <Text className="font-inter-medium text-title-lg text-home-ink dark:text-white">{group.title} Transactions</Text>
              <View className="flex-row gap-md">
                <TouchableOpacity
                  accessibilityLabel="Filter transactions"
                  className="size-12 rounded-xl items-center justify-center bg-home-bg dark:bg-home-button-dark"
                  onPress={() => navigation.navigate("Transactions", { focusSearch: true })}
                >
                  <TuneIcon color={ThemeColors.brandInk} size={22} />
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityLabel="View all transactions"
                  className="size-12 rounded-xl items-center justify-center bg-home-bg dark:bg-home-button-dark"
                  onPress={() => navigation.navigate("Transactions", undefined)}
                >
                  <SearchIcon color={ThemeColors.brandInk} size={22} />
                </TouchableOpacity>
              </View>
            </View>
          </View>,
          <View key={`rows-${group.title}`} className="px-md pb-md bg-home-sheet dark:bg-home-sheet-dark">
            {group.rows.length === 0 ? (
              <Text className="font-inter text-supporting-text text-home-muted dark:text-white/80 px-sm">
                We're still learning your financial patterns.
              </Text>
            ) : (
              <View className="rounded-2xl bg-white/30 dark:bg-transparent">
                {group.rows.map((tx, i) => (
                  <HomeTransactionRow
                    key={tx.id}
                    id={tx.id}
                    merchant={tx.merchantDisplay || accountLabel(tx.bankName, tx.accountLast4, accountLabels)}
                    categoryName={categoryName(tx.categoryId)}
                    subtitle={`${shortDate(tx.timestamp)} · ${shortTime(tx.timestamp)}`}
                    amount={tx.amount}
                    currency={tx.currency}
                    isDebit={isDebit(tx.type)}
                    excluded={!countsTowardTotals(tx)}
                    divider={i < group.rows.length - 1}
                    onPress={openTx}
                  />
                ))}
              </View>
            )}
          </View>,
        ])}

        <View className="grow bg-home-sheet dark:bg-home-sheet-dark pt-md pb-[120px]">
        <UnconvertedNote from={monthBounds?.from} to={monthBounds?.to} className="px-lg" />

        {forecastText && (
          <AdvisorCard label="FORECAST" insight={forecastText.line} footnote={forecastText.footnote} />
        )}

        {suggestionCount > 0 && (
          <NeedsAttentionCard
            message={`${suggestionCount} app ${suggestionCount === 1 ? "alert needs" : "alerts need"} your confirmation before being added.`}
            ctaLabel="REVIEW PAYMENTS"
            onPressCta={() => navigation.navigate("NeedsAttention")}
          />
        )}

        {failedSmsCount > 0 && (
          <NeedsAttentionCard
            message={`${failedSmsCount} bank ${failedSmsCount === 1 ? "message" : "messages"} couldn't be read, so ${failedSmsCount === 1 ? "it isn't" : "they aren't"} in your transactions.`}
            ctaLabel="REVIEW MESSAGES"
            onPressCta={() => navigation.navigate("NeedsAttention")}
          />
        )}

        {/* Needs attention — balance mismatch: a gap between the bank-reported balance
          and what our transaction history predicts, usually a missed/unparsed SMS.
          Swipeable stack (up to 3 shown); dismissing one persists so it won't resurface
          unless the same account produces a *new* mismatch. */}
        <BalanceMismatchStack
          mismatches={balanceMismatches}
          onDismiss={handleDismissMismatch}
          onReportSms={() => navigation.navigate("SmsInbox")}
          onUpdateBalance={(mismatch) => setManualUpdateTarget(mismatch)}
        />

        {/* Dues & Reminders — detected recurring charges + manually-added reminders. Always shown
          (not just when data exists) since the header is how a user opens the screen to add one. */}
        <View className="mx-[24px] mb-[32px]">
          <SectionHeader light={!dark}
            title="DUES & REMINDERS"
            onPress={() => navigation.navigate("DuesReminders")}
          />
          {upcoming.length === 0 ? (
            <TouchableOpacity
              onPress={() => navigation.navigate("DuesReminders")}
              activeOpacity={0.7}
              className="border border-dashed border-brand-line dark:border-home-line-dark rounded-md py-xl px-lg items-center justify-center min-h-[150px]"
            >
              <Text className="font-inter text-body-sm text-brand-subtle dark:text-white/80 text-center">
                Your dues and reminders are clear.
              </Text>
            </TouchableOpacity>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-[16px] pr-[24px]"
            >
              {upcoming.map((u) => (
                <ObligationCard light={!dark}
                  key={u.key}
                  dueLabel={upcomingLabel(u.dueTs)}
                  soon={u.dueTs - Date.now() <= 3 * DAY_MS}
                  name={u.name}
                  amountLabel={u.source === 'card' ? 'Card bill' : formatAmount(u.amount, u.currency ?? currency)}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {/* Accounts — entry point to AccountDetail, same balance card used on the Briefing tab */}
        {accounts.length > 0 && (
          <View className="mb-[32px]">
            <View className="mx-[24px]">
              <SectionHeader light={!dark} title="ACCOUNTS" onPress={() => navigation.navigate("ManageAccounts")} />
              <TouchableOpacity
                className="flex-row items-center gap-[8px] -mt-[8px] mb-[16px]"
                onPress={() => navigation.navigate("NetWorth")}
              >
                <Text className="font-inter text-annotation text-brand-muted dark:text-white/80">
                  Net worth
                </Text>
                <MaskedValue
                  kind="bank_balance"
                  value={netWorth.total}
                  currency={currency}
                  prefix={netWorth.total < 0 ? "−" : ""}
                  className="font-mono-medium text-body-standard text-brand-ink dark:text-white"
                />
                {!hideBankText && netWorth.others.length > 0 && (
                  <Text className="font-mono text-label-sm text-brand-muted dark:text-white/80">
                    + {netWorth.others.map((o) => formatAmount(o.amount, o.currency)).join(" + ")}
                  </Text>
                )}
                <Text className="font-inter text-body-md text-brand-muted dark:text-white/80">›</Text>
              </TouchableOpacity>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-[12px] px-container-margin pr-[24px]"
            >
              {accounts.map((acc) => (
                <AccountLiquidityCard
                light={!dark}
                  key={`${acc.bankName}|${acc.last4 ?? ""}`}
                  bankName={acc.bankName}
                  displayName={accountLabel(acc.bankName, acc.last4, accountLabels)}
                  last4={acc.last4}
                  balance={acc.balance}
                  currency={acc.currency}
                  updatedAt={acc.timestamp}
                  monthSpend={acc.monthSpend}
                  onManualUpdate={(newBalance) =>
                    useTxStore.getState().add({
                      amount: 0,
                      type: TransactionType.BALANCE_UPDATE,
                      bankName: acc.bankName,
                      accountLast4: acc.last4,
                      timestamp: Date.now(),
                      balance: newBalance,
                      currency: acc.currency,
                      isManual: true,
                    })
                  }
                  onPress={() =>
                    navigation.navigate("SpendDetail", {
                      filterType: "account",
                      bankName: acc.bankName,
                      last4: acc.last4 ?? undefined,
                    })
                  }
                />
              ))}
            </ScrollView>
          </View>
        )}

        </View>
      </ScrollView>

      {manualUpdateTarget && (
        <RefreshAccountSheet
          visible
          initialMode="manual"
          onClose={() => setManualUpdateTarget(null)}
          bankName={manualUpdateTarget.bankName}
          displayName={accountLabel(manualUpdateTarget.bankName, manualUpdateTarget.last4, accountLabels)}
          last4={manualUpdateTarget.last4}
          // Pre-fill with the bank's own reported balance — the correct figure the user
          // would otherwise have to look up, since the alert never states the gap amount.
          initialAmount={manualUpdateTarget.actual}
          onManualUpdate={handleUpdateMismatchBalance}
        />
      )}
    </View>
  );
}

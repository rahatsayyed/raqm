import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { UnconvertedNote } from '../../components/UnconvertedNote';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { Colors } from '../../theme';
import { useTxStore } from '../../store/txStore';
import { getAccounts, getCategories, getReminders, type Account, type Category, type TxRecord, type Reminder } from '../../db/database';
import { countsTowardTotals } from '../../services/txIntelligence';
import { toSpendRows } from '../../services/txIntelligenceCore';
import { cardDues, detectRecurringDues, mergeDues } from '../../services/dues';
import { getDayBounds, getCycleBounds, periodLabelDate, LAST_WORKING_DAY, type PeriodBounds, type CycleConfig } from '../../utils/period';
import { getCycleConfig } from '../../services/cycle';
import { BriefingHero, NarrativeAdvisor, CategoryShift } from '../../components/analytics';
import { SectionHeader, TransactionRow, ObligationCard } from '../../components/dashboard';
import { AccountLiquidityCard } from '../../components/AccountLiquidityCard';
import { TopHeader } from '../../components/TopHeader';
import { TrendingUpIcon, TrendingDownIcon, ChevronRightIcon } from '../../components/TabIcon';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { MainTabScreenProps, MainStackParamList } from '../../navigation/types';
import { formatAmount } from '../../utils/format';
import { MaskedValue } from '../../components/MaskedValue';
import { accountLabel } from '../../utils/accountLabel';
import { homeCurrency } from '../../utils/homeCurrency';
import { balanceCurrencies } from '../../services/netWorthMath';
import { sumByCurrency } from '../../services/netWorthMath';

/** Whether a transaction should be included in analytics at all (soft-deleted rows are always excluded). */
function isCounted(tx: TxRecord): boolean {
  return !tx.deletedAt && countsTowardTotals(tx);
}

function isDebit(type: TransactionType): boolean {
  return type === TransactionType.EXPENSE || type === TransactionType.TRANSFER || type === TransactionType.INVESTMENT;
}

function shortDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function shortTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "IN 3 DAYS" / "OCT 30" style labels for dues — same convention as DashboardScreen. */
function upcomingLabel(ts: number): string {
  const rawDays = Math.round((ts - Date.now()) / DAY_MS);
  if (rawDays < 0) return rawDays === -1 ? 'OVERDUE 1 DAY' : `OVERDUE ${Math.abs(rawDays)} DAYS`;
  if (rawDays === 0) return 'TODAY';
  if (rawDays === 1) return 'TOMORROW';
  if (rawDays <= 7) return `IN ${rawDays} DAYS`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toUpperCase();
}

export function AnalyticsScreen({ navigation }: MainTabScreenProps<'Analytics'>) {
  const { txs, moneyTxs, accountLabels } = useTxStore();
  const currency = homeCurrency(txs);
  const [cycleConfig, setCycleConfig] = useState<CycleConfig>({ mode: 'calendar', monthStartDay: 1, days: 30, anchor: Date.now() });
  const [categories, setCategories] = useState<Category[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);

  // Categories and reminders rarely change and aren't affected by settings changes made
  // from the pushed Settings screen (categories are only ever added from
  // TransactionDetailScreen) — load them once on mount rather than on every tx update/focus.
  useEffect(() => {
    getCategories().then(setCategories);
  }, []);

  const [dueAccounts, setDueAccounts] = useState<Account[]>([]);
  useFocusEffect(
    useCallback(() => {
      getReminders().then(setReminders);
      getAccounts().then(setDueAccounts);
    }, []),
  );

  const loadCycleConfig = useCallback(() => {
    getCycleConfig().then(setCycleConfig);
  }, []);

  useEffect(() => {
    loadCycleConfig();
  }, [loadCycleConfig]);

  // Re-read the cycle config when returning from Settings — this screen stays mounted
  // beneath the pushed Settings screen, so a mount-only effect alone won't re-fire.
  useFocusEffect(
    useCallback(() => {
      loadCycleConfig();
    }, [loadCycleConfig]),
  );

  // Current cycle bounds — the single period reference for everything below.
  const bounds: PeriodBounds = useMemo(() => getCycleBounds(new Date(), cycleConfig), [cycleConfig]);

  const periodTxs = useMemo(
    () => moneyTxs.filter((tx) => tx.timestamp >= bounds.from && tx.timestamp <= bounds.to && isCounted(tx)),
    [moneyTxs, bounds],
  );

  // Refund-netted EXPENSE rows; every spend figure below sums these
  const spendRows = useMemo(() => toSpendRows(moneyTxs), [moneyTxs]);

  // Merchant snapshot — top merchant by spend + most frequent merchant by order count, both
  // period-filtered, each compared against the immediately preceding period of equal length.
  const merchantSnapshot = useMemo(() => {
    const spendByMerchant = (from: number, to: number) => {
      const map = new Map<string, number>();
      for (const tx of spendRows) {
        if (tx.timestamp < from || tx.timestamp > to) continue;
        const name = tx.merchantDisplay || accountLabel(tx.bankName, tx.accountLast4, accountLabels);
        map.set(name, (map.get(name) ?? 0) + tx.amount);
      }
      return map;
    };
    const countByMerchant = (list: TxRecord[]) => {
      const map = new Map<string, number>();
      for (const tx of list) {
        if (tx.type !== TransactionType.EXPENSE) continue;
        const name = tx.merchantDisplay || accountLabel(tx.bankName, tx.accountLast4, accountLabels);
        map.set(name, (map.get(name) ?? 0) + 1);
      }
      return map;
    };

    const currSpend = spendByMerchant(bounds.from, bounds.to);
    const currCount = countByMerchant(periodTxs);

    const prevDurationMs = bounds.to - bounds.from;
    const prevBounds = { from: bounds.from - prevDurationMs, to: bounds.from };
    const prevTxs = moneyTxs.filter((tx) => tx.timestamp >= prevBounds.from && tx.timestamp < prevBounds.to && isCounted(tx));
    const prevSpend = spendByMerchant(prevBounds.from, prevBounds.to - 1);
    const prevCount = countByMerchant(prevTxs);

    const topMerchantEntry = Array.from(currSpend.entries()).sort(([, a], [, b]) => b - a)[0];
    const mostFrequentEntry = Array.from(currCount.entries()).sort(([, a], [, b]) => b - a)[0];

    return {
      topMerchant: topMerchantEntry
        ? { name: topMerchantEntry[0], spendDelta: topMerchantEntry[1] - (prevSpend.get(topMerchantEntry[0]) ?? 0) }
        : null,
      mostFrequent: mostFrequentEntry
        ? {
            name: mostFrequentEntry[0],
            count: mostFrequentEntry[1],
            countDelta: mostFrequentEntry[1] - (prevCount.get(mostFrequentEntry[0]) ?? 0),
          }
        : null,
    };
  }, [periodTxs, moneyTxs, spendRows, bounds, accountLabels]);

  // Dues & Reminders — detected recurring charges + manually-added reminders, soonest
  // first. Detection logic is shared with DashboardScreen and DuesRemindersScreen.
  const upcoming = useMemo(
    () => mergeDues(detectRecurringDues(txs, 30 * DAY_MS), reminders, cardDues(dueAccounts)).slice(0, 5),
    [txs, reminders, dueAccounts],
  );

  // Liquidity snapshot — latest known balance per non-card account, summed for the total.
  const liquiditySnapshot = useMemo(() => {
    const map = new Map<
      string,
      { bankName: string; last4: string | null; balance: number; currency: string; timestamp: number; monthSpend: number }
    >();
    const currencyOf = balanceCurrencies(txs, homeCurrency(txs));
    for (const tx of txs) {
      if (tx.isFromCard || tx.balance == null) continue;
      const key = `${tx.bankName}|${tx.accountLast4 ?? ''}`;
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
    // Same EXPENSE-only convention this screen uses everywhere else (unlike Dashboard's
    // EXPENSE+TRANSFER+INVESTMENT).
    for (const tx of spendRows) {
      if (tx.timestamp < bounds.from || tx.timestamp > bounds.to) continue;
      const key = `${tx.bankName}|${tx.accountLast4 ?? ''}`;
      const acc = map.get(key);
      if (acc) acc.monthSpend += tx.amount;
    }
    const accounts = Array.from(map.values()).sort((a, b) => b.monthSpend - a.monthSpend);
    const { total } = sumByCurrency(accounts.map((acc) => ({ amount: acc.balance, currency: acc.currency })), homeCurrency(txs));
    return { accounts, total };
  }, [txs, spendRows, bounds]);

  // Shift by category — top 6 categories by this-month-to-date spend, vs. the same categories'
  // full prior month, independent of the period picker above (like V9's trend line). The mini
  // chart shows last month split into 4 weekly bars (gray) followed by this month's weeks so
  // far (colored by the overall trend direction), each fixed-length except a trailing bucket
  // that absorbs whatever days are left in a 29-31 day month.
  const categoryShift = useMemo(() => {
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const now = new Date();
    const currMonth = getCycleBounds(now, cycleConfig);
    const prevMonth = getCycleBounds(new Date(currMonth.from - 1), cycleConfig);

    const prevWeekBounds = Array.from({ length: 4 }, (_, i) => ({
      from: prevMonth.from + i * WEEK_MS,
      to: i === 3 ? prevMonth.to : prevMonth.from + (i + 1) * WEEK_MS,
    }));
    const elapsedMs = Math.min(now.getTime(), currMonth.to) - currMonth.from;
    const weekCount = Math.min(4, Math.max(1, Math.ceil(elapsedMs / WEEK_MS)));
    const currWeekBounds = Array.from({ length: weekCount }, (_, i) => ({
      from: currMonth.from + i * WEEK_MS,
      to: i === weekCount - 1 ? Math.min(now.getTime(), currMonth.to) : currMonth.from + (i + 1) * WEEK_MS,
    }));

    const currMonthTotals = new Map<number, number>();
    const prevMonthTotals = new Map<number, number>();
    const bucketTotals = new Map<string, number>();

    for (const tx of spendRows) {
      const key = tx.categoryId ?? -1;
      if (tx.timestamp >= currMonth.from && tx.timestamp < currMonth.to) {
        currMonthTotals.set(key, (currMonthTotals.get(key) ?? 0) + tx.amount);
      }
      if (tx.timestamp >= prevMonth.from && tx.timestamp < prevMonth.to) {
        prevMonthTotals.set(key, (prevMonthTotals.get(key) ?? 0) + tx.amount);
      }
      const prevIdx = prevWeekBounds.findIndex((b) => tx.timestamp >= b.from && tx.timestamp < b.to);
      if (prevIdx !== -1) {
        const k = `${key}|prev|${prevIdx}`;
        bucketTotals.set(k, (bucketTotals.get(k) ?? 0) + tx.amount);
      }
      const currIdx = currWeekBounds.findIndex((b) => tx.timestamp >= b.from && tx.timestamp <= b.to);
      if (currIdx !== -1) {
        const k = `${key}|curr|${currIdx}`;
        bucketTotals.set(k, (bucketTotals.get(k) ?? 0) + tx.amount);
      }
    }

    const categoryMeta = new Map(categories.map((c) => [c.id, c]));
    const ranked = Array.from(currMonthTotals.entries())
      .filter(([, total]) => total > 0)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 6);

    return ranked.map(([catKey, total]) => {
      const name = catKey === -1 ? 'Uncategorized' : (categoryMeta.get(catKey)?.name ?? 'Unknown');
      const prevTotal = prevMonthTotals.get(catKey) ?? 0;
      const pctChange = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : total > 0 ? 100 : 0;
      const trendColor = pctChange > 0 ? Colors.brandMuted : pctChange < 0 ? Colors.brandGreen : Colors.brandLine;

      const trend = [
        ...prevWeekBounds.map((b, i) => ({
          label: `Last Wk ${i + 1}`,
          value: bucketTotals.get(`${catKey}|prev|${i}`) ?? 0,
          color: Colors.brandLine,
        })),
        ...currWeekBounds.map((b, i) => ({
          label: `This Wk ${i + 1}`,
          value: bucketTotals.get(`${catKey}|curr|${i}`) ?? 0,
          color: trendColor,
        })),
      ];

      return { categoryId: catKey === -1 ? null : catKey, name, total, pctChange, trend };
    });
  }, [spendRows, categories, cycleConfig]);

  // Hero — current calendar month-to-date spend + a daily sparkline.
  const heroTotal = useMemo(
    () =>
      Math.max(0, spendRows
        .filter((tx) => tx.timestamp >= bounds.from && tx.timestamp <= bounds.to)
        .reduce((s, tx) => s + tx.amount, 0)),
    [spendRows, bounds],
  );

  const heroSparkline = useMemo(() => {
    const out: { label: string; value: number }[] = [];
    const start = new Date(bounds.from);
    const end = new Date(Math.min(Date.now(), bounds.to));
    const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    while (cursor.getTime() <= end.getTime()) {
      const b = getDayBounds(cursor);
      const value = Math.max(0, spendRows
        .filter((tx) => tx.timestamp >= b.from && tx.timestamp <= b.to)
        .reduce((s, tx) => s + tx.amount, 0));
      out.push({ label: cursor.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value });
      cursor.setDate(cursor.getDate() + 1);
    }
    // Early in the month there are too few real days to read as a line (a single dot on day 1) —
    // pad the front with zero-value points so the sparkline always has at least 5 to draw through.
    const MIN_POINTS = 5;
    const padCount = Math.max(0, MIN_POINTS - out.length);
    const padding: { label: string; value: number }[] = Array.from({ length: padCount }, () => ({ label: '', value: 0 }));
    return [...padding, ...out];
  }, [spendRows, bounds]);

  const heroDate = cycleConfig.mode === 'calendar' && cycleConfig.monthStartDay === LAST_WORKING_DAY ? periodLabelDate(bounds.from, LAST_WORKING_DAY) : new Date();
  const heroLabel = `${heroDate.toLocaleDateString('en-IN', { month: 'long' }).toUpperCase()} SPENDING`;

  // Recent Activity — same pattern as DashboardScreen: most recent transactions, unfiltered by period.
  const recent = useMemo(() => [...txs].sort((a, b) => b.timestamp - a.timestamp).slice(0, 4), [txs]);

  const categoryName = useCallback(
    (id: number | null) => (id == null ? null : categories.find((c) => c.id === id)?.name ?? null),
    [categories],
  );

  // Narrative Advisor — cycle-to-date spend vs. the same date range one full cycle
  // earlier (calendar month or fixed N-day, whichever the user has set), plus whichever
  // category swung the most in that direction.
  const narrativeComparison = useMemo(() => {
    const elapsedMs = Math.min(Date.now(), bounds.to) - bounds.from;
    const prevBounds = getCycleBounds(new Date(bounds.from - 1), cycleConfig);
    const prevTo = Math.min(prevBounds.to, prevBounds.from + elapsedMs);

    const prevTxs = spendRows.filter((tx) => tx.timestamp >= prevBounds.from && tx.timestamp <= prevTo);
    const prevTotal = prevTxs.reduce((s, tx) => s + tx.amount, 0);
    if (prevTotal === 0) return null;

    const pctChange = ((heroTotal - prevTotal) / prevTotal) * 100;
    const direction: 'lower' | 'higher' = heroTotal < prevTotal ? 'lower' : 'higher';

    const currTxs = spendRows.filter((tx) => tx.timestamp >= bounds.from && tx.timestamp <= bounds.to);

    const sumByCategory = (list: TxRecord[]) => {
      const map = new Map<number, number>();
      for (const tx of list) {
        if (tx.categoryId == null) continue;
        map.set(tx.categoryId, (map.get(tx.categoryId) ?? 0) + tx.amount);
      }
      return map;
    };
    const currByCat = sumByCategory(currTxs);
    const prevByCat = sumByCategory(prevTxs);
    const categoryIds = new Set([...currByCat.keys(), ...prevByCat.keys()]);

    let bestCategoryId: number | null = null;
    let bestSwing = 0;
    for (const id of categoryIds) {
      const diff = (currByCat.get(id) ?? 0) - (prevByCat.get(id) ?? 0);
      const swingMatchesDirection = direction === 'lower' ? diff < 0 : diff > 0;
      if (swingMatchesDirection && Math.abs(diff) > Math.abs(bestSwing)) {
        bestSwing = diff;
        bestCategoryId = id;
      }
    }

    let driverLabel: string | null = null;
    if (bestCategoryId != null) {
      const cat = categories.find((c) => c.id === bestCategoryId);
      if (cat) {
        driverLabel = `${direction === 'lower' ? 'reduced' : 'increased'} ${cat.name.toLowerCase()}`;
      }
    }

    return { pctChange, direction, driverLabel };
  }, [spendRows, bounds, heroTotal, cycleConfig, categories]);

  return (
    <ScrollView className="flex-1 bg-brand-canvas" contentContainerClassName="pb-[160px]" showsVerticalScrollIndicator={false}>
      <TopHeader
        light
        onSearchPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('Transactions', { focusSearch: true })}
      />

      <BriefingHero
        label={heroLabel}
        value={
          <MaskedValue
            kind="expense"
            value={heroTotal}
            currency={currency}
            className="font-mono-medium text-metric-hero text-brand-ink tracking-tight"
          />
        }
        data={heroSparkline}
        currency={currency}
      />

      <UnconvertedNote from={bounds.from} to={bounds.to} />

      {narrativeComparison && (
        <NarrativeAdvisor
          pctChange={narrativeComparison.pctChange}
          direction={narrativeComparison.direction}
          driverLabel={narrativeComparison.driverLabel}
        />
      )}

      <TouchableOpacity
        className="mx-[24px] mb-[32px] flex-row items-center justify-between bg-brand-surface border border-brand-line rounded-md p-lg"
        onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('Insights')}
      >
        <Text className="font-inter-semibold text-body-sm text-brand-ink">Income vs spend, tags, weekdays</Text>
        <ChevronRightIcon color={Colors.brandMuted} size={18} />
      </TouchableOpacity>

      {/* Recent activity — same component/data pattern as DashboardScreen's Home tab. */}
      <View className="mx-[24px] mb-[32px]">
        <SectionHeader
          light
          title="RECENT ACTIVITY"
          onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('Transactions', undefined)}
        />
        {recent.length === 0 ? (
          <Text className="font-inter text-supporting-text text-brand-muted">We're still learning your financial patterns.</Text>
        ) : (
          recent.map((tx) => (
            <TransactionRow
              light
              key={tx.id}
              merchant={tx.merchantDisplay || accountLabel(tx.bankName, tx.accountLast4, accountLabels)}
              categoryName={categoryName(tx.categoryId)}
              dateLabel={shortDate(tx.timestamp)}
              timeLabel={shortTime(tx.timestamp)}
              amountLabel={formatAmount(tx.amount, tx.currency)}
              isDebit={isDebit(tx.type)}
              excluded={!countsTowardTotals(tx)}
              onPress={() =>
                navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('TransactionDetail', { transactionId: tx.id })
              }
            />
          ))
        )}
      </View>

      {/* Shift by category — top categories' spend vs. the prior equal period, with a 7-day trend */}
      <CategoryShift
        data={categoryShift}
        currency={currency}
        onPressHeader={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('CategoryOverview')}
        onPressRow={(categoryId, name) =>
          navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('SpendDetail', { filterType: 'category', categoryId, categoryName: name })
        }
      />

      {/* Merchant snapshot — top merchant by spend, most frequent by order count */}
      <View className="px-container-margin mb-xl flex-row gap-md">
        <View className="flex-1 bg-brand-surface border border-brand-line rounded-md p-lg">
          <Text className="font-inter-semibold text-[9px] leading-[14px] tracking-[0.05em] text-brand-muted mb-[8px]">
            TOP MERCHANT
          </Text>
          <Text className="font-inter-semibold text-body-sm text-brand-ink mb-[12px]" numberOfLines={1}>
            {merchantSnapshot.topMerchant?.name ?? '—'}
          </Text>
          {merchantSnapshot.topMerchant && (
            <View className="flex-row items-center gap-[4px]">
              {merchantSnapshot.topMerchant.spendDelta <= 0 ? (
                <TrendingDownIcon color={Colors.brandGreen} size={14} />
              ) : (
                <TrendingUpIcon color={Colors.brandMuted} size={14} />
              )}
              <Text className={`font-inter text-annotation ${merchantSnapshot.topMerchant.spendDelta <= 0 ? 'text-brand-green' : 'text-brand-muted'}`}>
                {formatAmount(Math.abs(merchantSnapshot.topMerchant.spendDelta), currency)} {merchantSnapshot.topMerchant.spendDelta <= 0 ? 'less' : 'more'}
              </Text>
            </View>
          )}
        </View>
        <View className="flex-1 bg-brand-surface border border-brand-line rounded-md p-lg">
          <Text className="font-inter-semibold text-[9px] leading-[14px] tracking-[0.05em] text-brand-muted mb-[8px]">
            MOST FREQUENT
          </Text>
          <Text className="font-inter-semibold text-body-sm text-brand-ink mb-[12px]" numberOfLines={1}>
            {merchantSnapshot.mostFrequent?.name ?? '—'}
          </Text>
          {merchantSnapshot.mostFrequent && (
            <View className="flex-row items-center gap-[4px]">
              {merchantSnapshot.mostFrequent.countDelta > 0 ? (
                <TrendingUpIcon color={Colors.brandMuted} size={14} />
              ) : (
                <TrendingDownIcon color={Colors.brandGreen} size={14} />
              )}
              <Text className={`font-inter text-annotation ${merchantSnapshot.mostFrequent.countDelta > 0 ? 'text-brand-muted' : 'text-brand-green'}`}>
                {merchantSnapshot.mostFrequent.count} visit{merchantSnapshot.mostFrequent.count === 1 ? '' : 's'}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Dues & Reminders — detected recurring charges + manually-added reminders. Always shown
          (not just when data exists) since the header is how a user opens the screen to add one. */}
      <View className="mx-[24px] mb-[32px]">
        <SectionHeader
          light
          title="DUES & REMINDERS"
          onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('DuesReminders')}
        />
        {upcoming.length === 0 ? (
          <TouchableOpacity
            onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('DuesReminders')}
            activeOpacity={0.7}
            className="border border-dashed border-brand-line rounded-xl py-xl px-lg items-center justify-center min-h-[120px]"
          >
            <Text className="font-inter text-body-md text-brand-muted text-center">
              Your dues and reminders are clear for the next 30 days.
            </Text>
          </TouchableOpacity>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-[16px] pr-[24px]">
            {upcoming.map((u) => (
              <ObligationCard
                light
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

      {/* Account Analysis / Liquidity — total across non-card accounts, latest known balance each */}
      {liquiditySnapshot.accounts.length > 0 && (
        <View className="mb-xl">
          <TouchableOpacity
            className="flex-row items-center justify-between mx-container-margin mb-lg pb-md border-b border-brand-line"
            activeOpacity={0.7}
            onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('ManageAccounts')}
          >
            <View>
              <Text className="font-inter-semibold text-section-header text-brand-muted mb-[4px] uppercase tracking-wider">
                TOTAL LIQUIDITY
              </Text>
              <MaskedValue
                kind="bank_balance"
                value={liquiditySnapshot.total}
                currency={currency}
                className="font-mono-medium text-statement-lg text-brand-ink"
              />
            </View>
            <ChevronRightIcon color={Colors.brandMuted} size={18} />
          </TouchableOpacity>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-md px-container-margin pb-[8px]">
            {liquiditySnapshot.accounts.map((acc) => (
              <AccountLiquidityCard
                light
                key={`${acc.bankName}|${acc.last4 ?? ''}`}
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
                  navigation
                    .getParent<NavigationProp<MainStackParamList>>()
                    ?.navigate('SpendDetail', { filterType: 'account', bankName: acc.bankName, last4: acc.last4 ?? undefined })
                }
              />
            ))}
          </ScrollView>
        </View>
      )}
    </ScrollView>
  );
}

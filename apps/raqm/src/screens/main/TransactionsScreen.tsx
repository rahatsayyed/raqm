import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TextInput, TouchableOpacity, Modal, Pressable } from 'react-native';
import { Colors } from '../../theme';
import { useTxStore } from '../../store/txStore';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { MainStackParamList } from '../../navigation/types';
import { getCategories, getSetting, mergeTxs, groupTxs, type Category, type TxRecord } from '../../db/database';
import { getMonthBounds } from '../../utils/period';
import { MonthSwitcher } from '../../components/MonthSwitcher';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { FilterSheet, type FilterOption } from '../../components/FilterSheet';
import { filterLedger, hasFilters, NO_FILTERS, UNCATEGORIZED_FILTER, type LedgerFilters } from '../../services/ledgerFilter';
import { cn } from '../../utils/cn';
import { countsTowardTotals } from '../../services/txIntelligence';
import { isRefundCredit, nettedPartner } from '../../services/txIntelligenceCore';
import { formatAmount } from '../../utils/format';
import { MaskedTxAmount } from '../../components/MaskedTxAmount';
import { accountLabel } from '../../utils/accountLabel';
import { MaskedValue } from '../../components/MaskedValue';
import {
  SearchIcon, TrendingUpIcon, WalletCardsIcon,
  ArrowLeftRightIcon, BadgePercentIcon, LayersIcon, BackIcon,
} from '../../components/TabIcon';
import {
  iconForCategoryName, FALLBACK_CATEGORY_ICON, type CategoryIconComponent,
} from '../../constants/categories';
import { homeCurrency } from '../../utils/homeCurrency';
import { unconvertedSummary } from '../../services/fx';

const DAY_MS = 86_400_000;

function startOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function dayLabel(ts: number): string {
  const now = Date.now();
  const diff = Math.round((startOfDay(now) - startOfDay(ts)) / DAY_MS);
  if (diff === 0) return 'TODAY';
  if (diff === 1) return 'YESTERDAY';
  const d = new Date(ts);
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };
  if (d.getFullYear() !== new Date(now).getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-IN', opts).toUpperCase();
}

function isCredit(type: TransactionType): boolean {
  return type === TransactionType.INCOME || type === TransactionType.CREDIT;
}

function isDebit(type: TransactionType): boolean {
  return type === TransactionType.EXPENSE || type === TransactionType.TRANSFER || type === TransactionType.INVESTMENT;
}

export function txTypeLabel(type: TransactionType): string {
  switch (type) {
    case TransactionType.INCOME: return 'Income';
    case TransactionType.CREDIT: return 'Credit';
    case TransactionType.EXPENSE: return 'Expense';
    case TransactionType.TRANSFER: return 'Transfer';
    case TransactionType.INVESTMENT: return 'Investment';
    case TransactionType.BALANCE_UPDATE: return 'Balance';
    default: return type;
  }
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
}

type ListItem =
  | { kind: 'header'; key: string; label: string; total: number }
  | { kind: 'single'; key: string; tx: TxRecord }
  | { kind: 'group'; key: string; groupId: number; members: TxRecord[] };

/** Row-tile icon: category name first (shared constant), then tx-type fallbacks. */
function categoryIconFor(categoryName: string | null, tx: TxRecord): CategoryIconComponent {
  const byName = iconForCategoryName(categoryName);
  if (byName) return byName;
  if (tx.linkType === 'refund') return BadgePercentIcon;
  if (tx.linkType === 'self_transfer' || tx.type === TransactionType.TRANSFER) return ArrowLeftRightIcon;
  if (tx.type === TransactionType.INVESTMENT) return TrendingUpIcon;
  if (isCredit(tx.type)) return WalletCardsIcon;
  return FALLBACK_CATEGORY_ICON;
}

// FAB glow shadow — shadow* values aren't expressible as core NativeWind classes.
const fabShadow = {
  shadowColor: Colors.brandGreen,
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.35,
  shadowRadius: 14,
  elevation: 8,
};

export function TransactionsScreen() {
  const txs = useTxStore((s) => s.txs);
  const refresh = useTxStore((s) => s.refresh);
  const accountLabels = useTxStore((s) => s.accountLabels);
  const navigation = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const route = useRoute<RouteProp<MainStackParamList, 'Transactions'>>();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filters, setFilters] = useState<LedgerFilters>(NO_FILTERS);
  const [filterSheet, setFilterSheet] = useState<keyof LedgerFilters | null>(null);
  const deferredQuery = useDeferredValue(query);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<number>>(new Set());
  const [modal, setModal] = useState<null | 'merge' | 'group'>(null);
  const [modalName, setModalName] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [monthStartDay, setMonthStartDay] = useState(1);
  const [refDate, setRefDate] = useState(() => new Date());

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      getCategories().then((cats) => { if (!cancelled) setCategories(cats); }).catch(() => {});
      getSetting('month_start_day').then((v) => { if (!cancelled) setMonthStartDay(v ? Number(v) : 1); }).catch(() => {});
      return () => { cancelled = true; };
    }, []),
  );

  const bounds = useMemo(() => getMonthBounds(refDate, monthStartDay), [refDate, monthStartDay]);
  const disableNextMonth = bounds.to >= Date.now();

  const categoryNames = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  // "View Merchant" (Transaction Detail) pre-fills the search once via this
  // param, then we clear it — otherwise a later push here would keep
  // re-applying a stale filter the user already cleared.
  useEffect(() => {
    const initialQuery = route.params?.initialQuery;
    const focusSearch = route.params?.focusSearch;
    if (initialQuery) {
      setQuery(initialQuery);
      setSearchOpen(true);
      navigation.setParams({ initialQuery: undefined });
    } else if (focusSearch) {
      setSearchOpen(true);
      navigation.setParams({ focusSearch: undefined });
    }
  }, [route.params?.initialQuery, route.params?.focusSearch, navigation]);

  const currency = homeCurrency(txs);
  const moneyTxs = useTxStore((s) => s.moneyTxs);
  const unconverted = useTxStore((s) => s.unconverted);

  // BALANCE_UPDATE rows are ₹0 internal bookkeeping markers (manual balance corrections /
  // balance-inquiry SMS) that balanceIntegrity.ts's mismatch detection needs present in the
  // store, but they aren't real activity — never show them in the user-facing ledger.
  const realTxs = useMemo(
    () => txs.filter((t) => t.type !== TransactionType.BALANCE_UPDATE),
    [txs],
  );

  const homeAmounts = useMemo(() => new Map(moneyTxs.map((t) => [t.id, t.amount])), [moneyTxs]);

  const selectionTotals = useMemo(() => {
    let expense = 0;
    let income = 0;
    if (selected.size > 0) {
      const byId = new Map(moneyTxs.map((t) => [t.id, t]));
      for (const t of moneyTxs) {
        if (!selected.has(t.id) || !countsTowardTotals(t)) continue;
        if (isRefundCredit(t)) expense -= nettedPartner(t, byId) ? t.amount : 0;
        else if (isCredit(t.type)) income += t.amount;
        else if (isDebit(t.type)) expense += t.amount;
      }
    }
    return { expense, income, net: income - expense };
  }, [moneyTxs, selected]);

  const selectedUnconverted = useMemo(
    () => (selected.size > 0 ? unconvertedSummary(unconverted.filter((t) => selected.has(t.id))) : ''),
    [unconverted, selected],
  );

  const sorted = useMemo(
    () => [...realTxs].sort((a, b) => b.timestamp - a.timestamp),
    [realTxs],
  );

  // Month-scoped by default; a search query looks across all months instead — matching
  // "View Merchant"'s expectation of finding a transaction regardless of which month it's in.
  const monthScoped = useMemo(
    () => sorted.filter((t) => t.timestamp >= bounds.from && t.timestamp <= bounds.to),
    [sorted, bounds],
  );

  const searching = deferredQuery.trim() !== '' || hasFilters(filters);

  const filtered = useMemo(() => {
    if (!searching) return monthScoped;
    return filterLedger(
      sorted,
      deferredQuery,
      filters,
      (id) => categoryNames.get(id),
      (tx) => accountLabel(tx.bankName, tx.accountLast4, accountLabels),
    );
  }, [sorted, monthScoped, searching, deferredQuery, filters, categoryNames, accountLabels]);

  const typeOptions = useMemo<FilterOption<TransactionType>[]>(() => [
    { value: null, label: 'All types' },
    ...[TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.CREDIT, TransactionType.TRANSFER, TransactionType.INVESTMENT]
      .map((t) => ({ value: t, label: txTypeLabel(t) })),
  ], []);
  const categoryOptions = useMemo<FilterOption<number>[]>(() => [
    { value: null, label: 'All categories' },
    { value: UNCATEGORIZED_FILTER, label: 'Uncategorized' },
    ...categories.map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` })),
  ], [categories]);
  const accountOptions = useMemo<FilterOption<string>[]>(() => {
    const seen = new Map<string, string>();
    for (const t of realTxs) {
      const key = `${t.bankName}|${t.accountLast4 ?? ''}`;
      if (!seen.has(key)) seen.set(key, accountLabel(t.bankName, t.accountLast4, accountLabels));
    }
    return [{ value: null, label: 'All accounts' }, ...Array.from(seen, ([value, label]) => ({ value, label }))];
  }, [realTxs, accountLabels]);

  const chips: { key: keyof LedgerFilters; label: string }[] = [
    { key: 'type', label: filters.type != null ? txTypeLabel(filters.type) : 'Type' },
    { key: 'categoryId', label: categoryOptions.find((o) => o.value === filters.categoryId && o.value != null)?.label ?? 'Category' },
    { key: 'accountKey', label: accountOptions.find((o) => o.value === filters.accountKey && o.value != null)?.label ?? 'Account' },
  ];

  // Narrative statement: this week (since Monday) vs the same span last week.
  const statement = useMemo(() => {
    if (realTxs.length === 0) return null;
    const now = new Date();
    const monday = startOfDay(now.getTime()) - ((now.getDay() + 6) % 7) * DAY_MS;
    const span = now.getTime() - monday;
    const thisWeek = realTxs.filter(t => t.timestamp >= monday).length;
    if (thisWeek === 0) return 'A quiet week so far — no transactions since Monday.';
    const lastWeek = realTxs.filter(t => t.timestamp >= monday - 7 * DAY_MS && t.timestamp < monday - 7 * DAY_MS + span).length;
    const pace = thisWeek < lastWeek ? 'quiet' : thisWeek > lastWeek ? 'busy' : 'steady';
    return `You had a ${pace} start to the week, with ${thisWeek} transaction${thisWeek === 1 ? '' : 's'} since Monday.`;
  }, [realTxs]);

  // Day-grouped ledger: header items interleaved with rows; grouped txs stay
  // one row (expandable) keyed to their most recent member's day. The header
  // total is that day's outflow (debits only), matching the design's day sums.
  const items: ListItem[] = useMemo(() => {
    const dayTotals = new Map<number, number>();
    for (const tx of filtered) {
      const amount = homeAmounts.get(tx.id);
      if (amount == null || !isDebit(tx.type)) continue;
      const day = startOfDay(tx.timestamp);
      dayTotals.set(day, (dayTotals.get(day) ?? 0) + amount);
    }
    // Bucket group members once up front instead of re-filtering `filtered` for every grouped
    // tx encountered below — that was an O(n×groups) rescan, recomputed on every screen push.
    const membersByGroup = new Map<number, TxRecord[]>();
    for (const tx of filtered) {
      if (tx.groupId == null) continue;
      const bucket = membersByGroup.get(tx.groupId);
      if (bucket) bucket.push(tx);
      else membersByGroup.set(tx.groupId, [tx]);
    }

    const seenGroups = new Set<number>();
    const out: ListItem[] = [];
    let currentDay = -1;
    for (const tx of filtered) {
      if (tx.groupId != null && seenGroups.has(tx.groupId)) continue;
      const day = startOfDay(tx.timestamp);
      if (day !== currentDay) {
        currentDay = day;
        out.push({ kind: 'header', key: `h${day}`, label: dayLabel(tx.timestamp), total: dayTotals.get(day) ?? 0 });
      }
      if (tx.groupId != null) {
        seenGroups.add(tx.groupId);
        out.push({
          kind: 'group',
          key: `g${tx.groupId}`,
          groupId: tx.groupId,
          members: membersByGroup.get(tx.groupId) ?? [],
        });
      } else {
        out.push({ kind: 'single', key: `t${tx.id}`, tx });
      }
    }
    return out;
  }, [filtered, homeAmounts]);

  const handleRowPress = useCallback((id: number) => {
    if (selectMode) {
      setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
    } else {
      navigation.navigate('TransactionDetail', { transactionId: id });
    }
  }, [selectMode, navigation]);

  const handleRowLongPress = useCallback((id: number) => {
    if (!selectMode) {
      setSelectMode(true);
      setSelected(new Set([id]));
    }
  }, [selectMode]);

  const toggleGroup = useCallback((groupId: number) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
  }, []);

  function exitSelectMode() {
    setSelectMode(false);
    setSelected(new Set());
  }

  // In-flight guard: a double-tap on Confirm used to run mergeTxs twice, producing
  // two merged rows (the second call re-merged the already-soft-deleted originals).
  const [modalBusy, setModalBusy] = useState(false);

  async function confirmMerge() {
    if (!modalName.trim() || selected.size < 2 || modalBusy) return;
    setModalBusy(true);
    setModalError(null);
    try {
      await mergeTxs(Array.from(selected), modalName.trim());
      await refresh();
      setModal(null);
      setModalName('');
      exitSelectMode();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : 'Could not merge transactions');
    } finally {
      setModalBusy(false);
    }
  }

  async function confirmGroup() {
    if (!modalName.trim() || selected.size < 2 || modalBusy) return;
    setModalBusy(true);
    try {
      await groupTxs(Array.from(selected), modalName.trim());
      await refresh();
      setModal(null);
      setModalName('');
      exitSelectMode();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : 'Could not group transactions');
    } finally {
      setModalBusy(false);
    }
  }

  const renderItem = useCallback(({ item }: { item: ListItem }) => {
    if (item.kind === 'header') {
      return (
        <View className="flex-row justify-between items-baseline bg-brand-canvas pt-[32px] pb-[12px] border-b border-brand-line">
          <Text className="font-inter-semibold text-section-header text-brand-subtle">{item.label}</Text>
          <MaskedValue
            kind="expense"
            value={item.total}
            currency={currency}
            className="font-mono text-[13px] leading-[20px] text-brand-subtle"
          />
        </View>
      );
    }
    if (item.kind === 'group') {
      // Unconverted foreign rows have no home amount, so they add nothing
      const sum = item.members.reduce((s, m) => s + (isDebit(m.type) ? 1 : -1) * (homeAmounts.get(m.id) ?? 0), 0);
      const expanded = expandedGroups.has(item.groupId);
      return (
        <View>
          <TouchableOpacity className="flex-row items-start gap-[12px] py-[10px]" activeOpacity={0.7} onPress={() => toggleGroup(item.groupId)}>
            <View className="w-[40px] h-[40px] rounded border border-brand-line items-center justify-center">
              <LayersIcon color={Colors.brandMuted} size={20} />
            </View>
            <View className="flex-1">
              <Text className="font-inter-medium text-body-sm text-brand-ink" numberOfLines={1}>Group · {item.members.length} transactions</Text>
              <Text className="font-inter text-caption text-brand-muted mt-[2px]">Tap to {expanded ? 'collapse' : 'expand'}</Text>
            </View>
            <Text className={`font-mono-medium text-numeric-sm ${sum < 0 ? 'text-brand-green' : 'text-brand-ink'}`}>
              {formatAmount(sum, currency)}
            </Text>
          </TouchableOpacity>
          {expanded && item.members.map(m => (
            <TxRow
              key={m.id}
              tx={m}
              categoryName={m.categoryId != null ? categoryNames.get(m.categoryId) ?? null : null}
              bankLabel={accountLabel(m.bankName, m.accountLast4, accountLabels)}
              indent
              selectMode={selectMode}
              selected={selected.has(m.id)}
              onPressId={handleRowPress}
              onLongPressId={handleRowLongPress}
            />
          ))}
        </View>
      );
    }
    return (
      <TxRow
        tx={item.tx}
        categoryName={item.tx.categoryId != null ? categoryNames.get(item.tx.categoryId) ?? null : null}
        bankLabel={accountLabel(item.tx.bankName, item.tx.accountLast4, accountLabels)}
        selectMode={selectMode}
        selected={selected.has(item.tx.id)}
        onPressId={handleRowPress}
        onLongPressId={handleRowLongPress}
      />
    );
  }, [expandedGroups, toggleGroup, currency, categoryNames, selectMode, selected, handleRowPress, handleRowLongPress, accountLabels, homeAmounts]);

  const keyExtractor = useCallback((item: ListItem) => item.key, []);

  // Sticky day headers: the current day's header pins to the top until the next
  // day's header pushes it away. Indices are ScrollView-cell positions, so
  // ListHeaderComponent (the narrative statement), when rendered, shifts them by 1.
  const showStatement = !searchOpen && statement !== null;
  const stickyIndices = useMemo(() => {
    const offset = showStatement ? 1 : 0;
    const out: number[] = [];
    items.forEach((item, i) => {
      if (item.kind === 'header') out.push(i + offset);
    });
    return out;
  }, [items, showStatement]);

  return (
    <View className="flex-1 bg-brand-canvas">
      {/* Top bar: back + Inter title, search / cancel on the right */}
      <View className="flex-row justify-between items-center px-[24px] pt-[8px] pb-[16px]">
        <View className="flex-row items-center gap-[12px]">
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8}>
            <BackIcon color={Colors.brandInk} size={22} />
          </TouchableOpacity>
          <Text className="font-inter-light text-[22px] leading-[28px] tracking-[-0.4px] text-brand-ink">Timeline</Text>
        </View>
        {selectMode ? (
          <TouchableOpacity onPress={exitSelectMode} hitSlop={8}>
            <Text className="font-inter text-body-standard text-brand-green">Cancel</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => {
              if (searchOpen) {
                setQuery('');
                setFilters(NO_FILTERS);
              }
              setSearchOpen(!searchOpen);
            }}
            hitSlop={8}
          >
            <SearchIcon color={Colors.brandGreen} size={22} />
          </TouchableOpacity>
        )}
      </View>

      {selectMode && selected.size > 0 && (
        <View className="flex-row justify-between px-[24px] pb-[16px]">
          <View>
            <Text className="font-inter text-[12px] text-brand-subtle">{selected.size} selected</Text>
            <Text className={`font-mono-medium text-numeric-sm ${selectionTotals.net < 0 ? 'text-brand-green' : 'text-brand-ink'}`}>
              Net {formatAmount(selectionTotals.net, currency)}
            </Text>
          </View>
          <View className="items-end">
            <Text className="font-mono text-[13px] leading-[20px] text-brand-subtle">Out {formatAmount(selectionTotals.expense, currency)}</Text>
            <Text className="font-mono text-[13px] leading-[20px] text-brand-subtle">In {formatAmount(selectionTotals.income, currency)}</Text>
          </View>
        </View>
      )}

      {selectMode && selectedUnconverted !== '' && (
        <Text className="px-[24px] pb-sm font-inter text-supporting-text text-brand-muted">Not in totals: {selectedUnconverted}</Text>
      )}

      {!searchOpen && (
        <View className="px-[24px] pb-[16px]">
          <MonthSwitcher
            light
            bounds={bounds}
            startDay={monthStartDay}
            disableNext={disableNextMonth}
            onChange={(direction) =>
              setRefDate(new Date(direction === 'next' ? bounds.to + 1 : bounds.from - 1))
            }
          />
        </View>
      )}

      {searchOpen && !selectMode && (
        <View className="px-[24px] pb-[16px]">
          <TextInput
            className="bg-brand-surface rounded-[12px] border border-brand-line px-[16px] py-[10px] font-inter text-body-standard text-brand-ink"
            placeholder="Search name, amount, note, tag…"
            placeholderTextColor={Colors.brandSubtle}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
          />
          <View className="flex-row gap-[8px] mt-[8px]">
            {chips.map((chip) => (
              <TouchableOpacity
                key={chip.key}
                className={cn('flex-1 rounded-full border px-[12px] py-[6px] items-center', filters[chip.key] != null ? 'border-brand-green bg-brand-green-soft' : 'border-brand-line')}
                onPress={() => setFilterSheet(chip.key)}
              >
                <Text className="font-inter text-caption text-brand-ink" numberOfLines={1}>{chip.label} ▾</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      <FlatList
        data={items}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        contentContainerClassName="px-[24px] pb-[100px]"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        stickyHeaderIndices={stickyIndices}
        ListHeaderComponent={
          !searchOpen && statement ? (
            <Text className="font-inter-light text-statement-mobile text-brand-ink mt-[8px] mb-[24px]">{statement}</Text>
          ) : null
        }
        ListEmptyComponent={
          <View className="pt-[80px] items-center px-[24px]">
            <Text className="font-inter text-supporting-text text-brand-muted text-center">
              {searching
                ? 'Nothing matches your search.'
                : "We're still learning your financial patterns. Transactions will appear as your timeline grows."}
            </Text>
          </View>
        }
      />

      {selectMode && selected.size >= 2 && (
        <View className="absolute left-0 right-0 bottom-0 flex-row gap-[8px] bg-brand-surface border-t border-brand-line p-[16px]">
          <TouchableOpacity className="flex-1 bg-brand-green rounded-[12px] py-[8px] items-center" onPress={() => { setModalError(null); setModal('merge'); }}>
            <Text className="font-inter-medium text-body-standard text-white">Merge ({selected.size})</Text>
          </TouchableOpacity>
          <TouchableOpacity className="flex-1 bg-brand-green rounded-[12px] py-[8px] items-center" onPress={() => { setModalError(null); setModal('group'); }}>
            <Text className="font-inter-medium text-body-standard text-white">Group ({selected.size})</Text>
          </TouchableOpacity>
        </View>
      )}

      {!selectMode && (
        <TouchableOpacity
          className="absolute right-[24px] bottom-[32px] w-[56px] h-[56px] rounded-full bg-brand-green items-center justify-center"
          style={fabShadow}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('AddTransaction')}
        >
          <Text className="text-[26px] leading-[28px] text-white">＋</Text>
        </TouchableOpacity>
      )}

      <FilterSheet
        visible={filterSheet === 'type'}
        title="Type"
        options={typeOptions}
        selected={filters.type}
        onSelect={(type) => setFilters((f) => ({ ...f, type }))}
        onClose={() => setFilterSheet(null)}
      />
      <FilterSheet
        visible={filterSheet === 'categoryId'}
        title="Category"
        options={categoryOptions}
        selected={filters.categoryId}
        onSelect={(categoryId) => setFilters((f) => ({ ...f, categoryId }))}
        onClose={() => setFilterSheet(null)}
      />
      <FilterSheet
        visible={filterSheet === 'accountKey'}
        title="Account"
        options={accountOptions}
        selected={filters.accountKey}
        onSelect={(accountKey) => setFilters((f) => ({ ...f, accountKey }))}
        onClose={() => setFilterSheet(null)}
      />

      <Modal visible={modal !== null} transparent animationType="fade" onRequestClose={() => { setModal(null); setModalError(null); }}>
        <Pressable className="flex-1 bg-black/50 items-center justify-center" onPress={() => { setModal(null); setModalError(null); }}>
          <Pressable className="w-[85%] bg-brand-surface rounded-[16px] border border-brand-line p-[24px] gap-[16px]" onPress={e => e.stopPropagation()}>
            <Text className="font-inter-medium text-insight-reading text-brand-ink">{modal === 'merge' ? 'Merge into' : 'Group name'}</Text>
            <TextInput
              className="bg-brand-surface rounded-[12px] border border-brand-line px-[16px] py-[10px] font-inter text-body-standard text-brand-ink"
              placeholder={modal === 'merge' ? 'Merchant name…' : 'e.g. Goa Trip'}
              placeholderTextColor={Colors.brandSubtle}
              value={modalName}
              onChangeText={setModalName}
              autoFocus
            />
            {modalError && <Text className="font-inter text-supporting-text text-brand-error">{modalError}</Text>}
            <TouchableOpacity
              className="bg-brand-green rounded-[12px] py-[8px] items-center"
              onPress={modal === 'merge' ? confirmMerge : confirmGroup}
            >
              <Text className="font-inter-medium text-body-standard text-white">Confirm</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const TxRow = memo(function TxRow({
  tx, categoryName, bankLabel, indent, selectMode, selected, onPressId, onLongPressId,
}: {
  tx: TxRecord;
  categoryName: string | null;
  bankLabel: string;
  indent?: boolean;
  selectMode: boolean;
  selected: boolean;
  onPressId: (id: number) => void;
  onLongPressId: (id: number) => void;
}) {
  const credit = isCredit(tx.type);
  const Icon = categoryIconFor(categoryName, tx);
  const excluded = !countsTowardTotals(tx);
  return (
    <TouchableOpacity
      className={`flex-row items-center gap-[16px] py-[16px] ${indent ? 'pl-[24px]' : ''} ${excluded ? 'opacity-40' : ''}`}
      onPress={() => onPressId(tx.id)}
      onLongPress={() => onLongPressId(tx.id)}
      activeOpacity={0.7}
    >
      {selectMode && (
        <View className={`w-[22px] h-[22px] rounded-full border-2 items-center justify-center self-center ${selected ? 'bg-brand-green border-brand-green' : 'border-brand-subtle'}`}>
          {selected && <Text className="text-white text-[12px] font-inter-bold">✓</Text>}
        </View>
      )}
      <View className={`w-[40px] h-[40px] rounded-sm items-center justify-center ${credit ? 'bg-brand-green-soft' : 'bg-brand-sunken'}`}>
        <Icon color={credit ? Colors.brandGreen : Colors.brandMuted} size={20} />
      </View>
      <View className="flex-1">
        <Text className="font-inter text-body-standard text-brand-ink" numberOfLines={1}>{tx.merchantDisplay || bankLabel}</Text>
        <Text className="font-inter text-annotation mt-[2px]" numberOfLines={1}>
          {categoryName
            ? <Text className="text-brand-subtle">{categoryName}</Text>
            : tx.type === TransactionType.EXPENSE
              ? <Text className="text-brand-muted">Uncategorized</Text>
              : <Text className="text-brand-subtle">{txTypeLabel(tx.type)}</Text>}
        </Text>
      </View>
      <View className="items-end">
        <MaskedTxAmount
          amount={tx.amount}
          currency={tx.currency}
          scope="list_widgets"
          className={`font-mono text-numeric-sm ${credit ? 'text-brand-green' : 'text-brand-ink'}`}
        />
        <Text className="font-inter text-annotation text-brand-subtle mt-[2px]">{timeLabel(tx.timestamp)}</Text>
      </View>
    </TouchableOpacity>
  );
});

import React, { useCallback, useMemo, useState } from 'react';
import { UnconvertedNote } from '../../components/UnconvertedNote';
import { View, Text, TouchableOpacity, FlatList } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { MainStackScreenProps } from '../../navigation/types';
import { getCategories, getMaskRuleForAmount, type Category, type TxRecord } from '../../db/database';
import { getCycleConfig } from '../../services/cycle';
import { byTag, byWeekday, cycleTotals, moneyRows, rowsIn, total, type Group } from '../../services/insightsMath';
import { TransactionRow } from '../../components/dashboard';
import { MaskedValue, MASK_TEXT } from '../../components/MaskedValue';
import { useAmountRulesStore } from '../../store/amountRulesStore';
import { useTxStore } from '../../store/txStore';
import { useHiddenBalanceStore } from '../../store/hiddenBalanceStore';
import { getCycleBounds, getDayBounds, type CycleConfig, type PeriodBounds } from '../../utils/period';
import { homeCurrency } from '../../utils/homeCurrency';
import { formatAmount } from '../../utils/format';
import { accountLabel } from '../../utils/accountLabel';
import { cn } from '../../utils/cn';

const CARD = 'bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm';
const CYCLES = 6;
type Range = 'cycle' | 'three' | 'custom';
type Drill = { kind: 'cycle'; index: number } | { kind: 'tag' | 'weekday'; key: string } | null;

const shortDate = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const shortTime = (ts: number) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const keyExtractor = (t: TxRecord) => String(t.id);

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} className={cn('px-md py-[6px] rounded-full', on ? 'bg-primary' : 'bg-surface-variant')}>
      <Text className={cn('font-inter-medium text-annotation', on ? 'text-on-primary' : 'text-on-surface-variant')}>{label}</Text>
    </TouchableOpacity>
  );
}

const InsightRow = React.memo(function InsightRow({ tx, category, label, masked, onOpen }: {
  tx: TxRecord; category: string | null; label: string; masked: boolean; onOpen: (id: number) => void;
}) {
  return (
    <TransactionRow
      merchant={label}
      categoryName={category}
      dateLabel={shortDate(tx.timestamp)}
      timeLabel={shortDate(tx.timestamp) + ' · ' + shortTime(tx.timestamp)}
      amountLabel={masked ? MASK_TEXT : formatAmount(tx.amount, tx.currency)}
      isDebit={(tx.type === 'EXPENSE') && tx.amount >= 0}
      onPress={() => onOpen(tx.id)}
    />
  );
});

function GroupBars({ title, groups, selected, currency, hidden, onSelect }: {
  title: string; groups: Group[]; selected: string | null; currency: string; hidden: boolean; onSelect: (key: string) => void;
}) {
  const max = Math.max(...groups.map((g) => g.total), 1);
  return (
    <View className={CARD}>
      <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest">{title}</Text>
      {groups.length === 0 && <Text className="font-inter text-body-sm text-on-surface-variant">No spending in this range.</Text>}
      {groups.map((g) => (
        <TouchableOpacity key={g.key} className="gap-[4px]" onPress={() => onSelect(g.key)}>
          <View className="flex-row justify-between gap-sm">
            <Text className={cn('flex-1 font-inter text-body-sm', selected === g.key ? 'text-primary' : 'text-on-surface')} numberOfLines={1}>{g.label}</Text>
            <Text className="font-mono text-label-sm text-on-surface-variant">{hidden ? '••••' : `${g.total < 0 ? '−' : ''}${formatAmount(g.total, currency)}`}</Text>
          </View>
          <View className="h-[6px] rounded-full bg-surface-variant overflow-hidden">
            <View className="h-[6px] rounded-full bg-primary" style={{ width: hidden ? 0 : `${Math.max(0, g.total / max) * 100}%` }} />
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function InsightsScreen({ navigation }: MainStackScreenProps<'Insights'>) {
  const txs = useTxStore((s) => s.moneyTxs);
  const accountLabels = useTxStore((s) => s.accountLabels);
  const currency = homeCurrency(txs);
  const hideExpense = useHiddenBalanceStore((s) => s.hidden.expense || !s.hydrated);
  const hideIncome = useHiddenBalanceStore((s) => s.hidden.income || !s.hydrated);
  const maskRules = useAmountRulesStore((s) => s.maskRules);
  const rulesHydrated = useAmountRulesStore((s) => s.hydrated);
  const hydrateRules = useAmountRulesStore((s) => s.hydrate);
  const [config, setConfig] = useState<CycleConfig>({ mode: 'calendar', monthStartDay: 1, days: 30, anchor: Date.now() });
  const [categories, setCategories] = useState<Category[]>([]);
  const [range, setRange] = useState<Range>('cycle');
  const [custom, setCustom] = useState<PeriodBounds>(() => ({ from: getDayBounds(new Date(Date.now() - 29 * 864e5)).from, to: getDayBounds(new Date()).to }));
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [drill, setDrill] = useState<Drill>(null);

  useFocusEffect(useCallback(() => {
    getCycleConfig().then(setConfig);
    getCategories().then(setCategories);
    void hydrateRules();
  }, [hydrateRules]));

  const cycles = useMemo(() => {
    const out = [getCycleBounds(new Date(), config)];
    while (out.length < CYCLES) out.unshift(getCycleBounds(new Date(out[0].from - 1), config));
    return out;
  }, [config]);
  const money = useMemo(() => moneyRows(txs, currency), [txs, currency]);
  const trend = useMemo(() => cycleTotals(money.income, money.spend, cycles), [money, cycles]);

  const bounds = range === 'custom' ? custom : { from: cycles[range === 'cycle' ? CYCLES - 1 : CYCLES - 3].from, to: cycles[CYCLES - 1].to };
  const { income, spend, tags, weekdays } = useMemo(() => {
    const inRange = rowsIn(money.spend, bounds);
    return { income: rowsIn(money.income, bounds), spend: inRange, tags: byTag(inRange), weekdays: byWeekday(inRange) };
  }, [money, bounds.from, bounds.to]);

  const drilled = useMemo(() => {
    if (!drill) return [];
    const rows = drill.kind === 'cycle'
      ? [...rowsIn(money.income, cycles[drill.index]), ...rowsIn(money.spend, cycles[drill.index])]
      : (drill.kind === 'tag' ? tags : weekdays).find((g) => g.key === drill.key)?.rows ?? [];
    return [...rows].sort((a, b) => b.timestamp - a.timestamp);
  }, [drill, money, cycles, tags, weekdays]);

  const categoryNames = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const openTx = useCallback((id: number) => navigation.navigate('TransactionDetail', { transactionId: id }), [navigation]);
  const renderItem = useCallback(({ item }: { item: TxRecord }) => (
    <InsightRow
      tx={item}
      category={item.categoryId != null ? categoryNames.get(item.categoryId) ?? null : null}
      label={item.merchantDisplay || accountLabel(item.bankName, item.accountLast4, accountLabels)}
      masked={
        (item.type === 'INCOME' || item.type === 'CREDIT' ? hideIncome : hideExpense) ||
        !rulesHydrated ||
        !!getMaskRuleForAmount(item.amount, maskRules)
      }
      onOpen={openTx}
    />
  ), [categoryNames, accountLabels, openTx, hideIncome, hideExpense, rulesHydrated, maskRules]);

  const selectRange = (next: Range) => { setRange(next); setDrill((d) => (d?.kind === 'cycle' ? d : null)); };
  const toggle = (next: NonNullable<Drill>) =>
    setDrill((d) => (JSON.stringify(d) === JSON.stringify(next) ? null : next));

  const max = Math.max(...trend.map((c) => Math.max(c.income, c.spend)), 1);
  const earned = total(income);
  const spent = total(spend);
  const saved = Math.round((earned - spent) * 100) / 100;

  const header = (
    <View className="gap-md">
      <TouchableOpacity onPress={() => navigation.goBack()}>
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="font-inter-bold text-headline-sm text-on-surface">Insights</Text>
      <UnconvertedNote from={bounds.from} to={bounds.to} />

      <View className={CARD}>
        <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest">Income vs spend per cycle</Text>
        <View className="flex-row gap-xs">
          {trend.map((c, index) => (
            <TouchableOpacity key={c.bounds.from} className="flex-1 items-center gap-[4px]" onPress={() => toggle({ kind: 'cycle', index })}>
              <View className="h-[100px] flex-row items-end gap-[2px]">
                <View className="w-[10px] rounded-sm bg-primary" style={{ height: hideIncome ? 0 : Math.max(0, c.income / max) * 100 }} />
                <View className="w-[10px] rounded-sm bg-on-surface-variant" style={{ height: hideExpense ? 0 : Math.max(0, c.spend / max) * 100 }} />
              </View>
              <Text className={cn('font-mono text-[10px]', drill?.kind === 'cycle' && drill.index === index ? 'text-primary' : 'text-on-surface-variant')}>
                {shortDate(c.bounds.from)}
              </Text>
              <Text className={cn('font-mono text-[10px]', c.savings < 0 ? 'text-error' : 'text-on-surface')} numberOfLines={1}>
                {hideIncome || hideExpense ? '••' : `${c.savings < 0 ? '−' : '+'}${Math.round(Math.abs(c.savings)).toLocaleString('en-IN')}`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text className="font-inter text-annotation text-on-surface-variant">Green is income, grey is spend, the figure is what was saved. Tap a cycle to see it.</Text>
      </View>

      <View className="flex-row flex-wrap gap-xs">
        <Chip label="This cycle" on={range === 'cycle'} onPress={() => selectRange('cycle')} />
        <Chip label="Last 3 cycles" on={range === 'three'} onPress={() => selectRange('three')} />
        <Chip label="Custom" on={range === 'custom'} onPress={() => selectRange('custom')} />
      </View>
      {range === 'custom' && (
        <View className="flex-row gap-sm">
          <Chip label={`From ${shortDate(custom.from)} ${new Date(custom.from).getFullYear()}`} on={false} onPress={() => setPicking('from')} />
          <Chip label={`To ${shortDate(custom.to)} ${new Date(custom.to).getFullYear()}`} on={false} onPress={() => setPicking('to')} />
        </View>
      )}
      {picking && (
        <DateTimePicker
          value={new Date(custom[picking])}
          mode="date"
          maximumDate={new Date()}
          onChange={(event, date) => {
            const edge = picking;
            setPicking(null);
            if (event.type !== 'set' || !date) return;
            const day = getDayBounds(date);
            setCustom((c) => (edge === 'from'
              ? { from: day.from, to: Math.max(c.to, day.to) }
              : { from: Math.min(c.from, day.from), to: day.to }));
          }}
        />
      )}

      <View className={cn(CARD, 'flex-row justify-between')}>
        {([['Income', 'income', earned], ['Spend', 'expense', spent], ['Saved', 'net', saved]] as const).map(([label, kind, value]) => (
          <View key={label}>
            <Text className="font-inter text-annotation text-on-surface-variant">{label}</Text>
            <MaskedValue kind={kind} value={value} currency={currency} prefix={value < 0 ? '−' : ''} className="font-mono-medium text-body-md text-on-surface" />
          </View>
        ))}
      </View>

      <GroupBars title="By weekday" groups={weekdays} currency={currency} hidden={hideExpense}
        selected={drill?.kind === 'weekday' ? drill.key : null} onSelect={(key) => toggle({ kind: 'weekday', key })} />
      <GroupBars title="By tag" groups={tags} currency={currency} hidden={hideExpense}
        selected={drill?.kind === 'tag' ? drill.key : null} onSelect={(key) => toggle({ kind: 'tag', key })} />

      {drill && (
        <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest">
          {drill.kind === 'cycle' ? `Cycle from ${shortDate(cycles[drill.index].from)}` : drill.key} · {drilled.length} transaction{drilled.length === 1 ? '' : 's'} below
        </Text>
      )}
    </View>
  );

  return (
    <FlatList
      className="flex-1 bg-background"
      contentContainerClassName="p-container-margin pb-[48px]"
      data={drilled}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      ListHeaderComponent={header}
    />
  );
}

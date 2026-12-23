import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getBudgetHistory, getNamedBudgetStatuses, type BudgetCycle, type NamedBudgetStatus } from '../services/budgets';
import { useTxStore } from '../store/txStore';
import { homeCurrency } from '../utils/homeCurrency';
import { formatAmount } from '../utils/format';
import { cn } from '../utils/cn';

const day = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Past cycles against the current limit; loaded only when opened. */
export function BudgetHistory({ categoryIds, limit }: { categoryIds: number[]; limit: number }) {
  const currency = useTxStore((s) => homeCurrency(s.txs));
  const [cycles, setCycles] = useState<BudgetCycle[] | null>(null);

  const toggle = async () => setCycles(cycles ? null : await getBudgetHistory(categoryIds));

  return (
    <View className="gap-[4px]">
      <TouchableOpacity onPress={toggle} hitSlop={8}>
        <Text className="font-inter-medium text-label-sm text-primary">{cycles ? 'Hide history' : 'History'}</Text>
      </TouchableOpacity>
      {cycles?.length === 0 && <Text className="font-inter text-supporting-text text-on-surface-variant">No earlier cycles yet.</Text>}
      {cycles?.map((c) => (
        <View key={c.from} className="flex-row justify-between">
          <Text className="font-mono text-label-sm text-on-surface-variant">{day(c.from)} – {day(c.to)}</Text>
          <Text className={cn('font-mono text-label-sm', c.spent > limit ? 'text-error' : 'text-on-surface')}>
            {formatAmount(c.spent, currency)}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function NamedBudgetsSection({ onOpen }: { onOpen: (budgetId?: number) => void }) {
  const txs = useTxStore((s) => s.txs);
  const currency = homeCurrency(txs);
  const [statuses, setStatuses] = useState<NamedBudgetStatus[]>([]);
  useFocusEffect(useCallback(() => { getNamedBudgetStatuses(new Date(), txs).then(setStatuses); }, [txs]));

  return (
    <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md mb-lg gap-sm">
      <Text className="font-inter-medium text-body-standard text-on-surface">Combined budgets</Text>
      {statuses.map(({ budget, spent, pct }) => (
        <TouchableOpacity key={budget.id} onPress={() => onOpen(budget.id)} className="gap-[4px] py-[8px] border-b border-outline-variant">
          <View className="flex-row justify-between gap-sm">
            <Text className="flex-1 font-inter text-body-standard text-on-surface" numberOfLines={1}>{budget.name}</Text>
            <Text className={cn('font-mono text-label-sm', pct >= 100 ? 'text-error' : 'text-on-surface-variant')}>
              {formatAmount(spent, currency)} / {formatAmount(budget.amount, currency)}
            </Text>
          </View>
        </TouchableOpacity>
      ))}
      <TouchableOpacity onPress={() => onOpen()} className="py-[8px]">
        <Text className="font-inter-medium text-body-md text-primary">+ Add a budget across categories</Text>
      </TouchableOpacity>
    </View>
  );
}

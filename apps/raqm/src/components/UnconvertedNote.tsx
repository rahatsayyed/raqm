import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useTxStore } from '../store/txStore';
import { useHiddenBalanceStore } from '../store/hiddenBalanceStore';
import { unconvertedSummary } from '../services/fx';
import { cn } from '../utils/cn';
import type { MainStackParamList } from '../navigation/types';

/** Foreign amounts with no rate, shown apart from the totals above them. */
export function UnconvertedNote({ from, to, className }: { from?: number; to?: number; className?: string }) {
  const navigation = useNavigation<NavigationProp<MainStackParamList>>();
  const unconverted = useTxStore((s) => s.unconverted);
  const hidden = useHiddenBalanceStore((s) => s.hidden.expense || s.hidden.income || !s.hydrated);
  const rows = from == null || to == null ? unconverted : unconverted.filter((t) => t.timestamp >= from && t.timestamp <= to);
  const summary = unconvertedSummary(rows);
  if (!summary) return null;
  return (
    <TouchableOpacity onPress={() => navigation.navigate('ExchangeRates')} className={cn('py-sm', className)}>
      <Text className="font-inter text-supporting-text text-brand-muted">
        Not in totals: {hidden ? 'some foreign amounts' : summary}. <Text className="text-brand-green">Add a rate</Text>
      </Text>
    </TouchableOpacity>
  );
}

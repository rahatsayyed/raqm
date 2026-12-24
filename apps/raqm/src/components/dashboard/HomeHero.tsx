import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MaskedValue, MASK_TEXT } from '../MaskedValue';
import { currencySymbol, formatAmount, overByPrefix } from '../../utils/format';
import { useHiddenBalanceStore } from '../../store/hiddenBalanceStore';
import { cn } from '../../utils/cn';

const TICKS = 40;
const CAPS = 'font-inter-semibold text-[11px] leading-[16px] tracking-[1.6px] uppercase text-home-ink dark:text-white';

interface HomeHeroProps {
  spent: number;
  currency: string;
  insight: string;
  budgetTotal: number | null;
  safeToSpend: number | null;
  perDay: number | null;
  onSafeToSpendPress: () => void;
  onSetBudgetPress: () => void;
}

export function HomeHero({ spent, currency, insight, budgetTotal, safeToSpend, perDay, onSafeToSpendPress, onSetBudgetPress }: HomeHeroProps) {
  const hidden = useHiddenBalanceStore((s) => s.hidden.expense || !s.hydrated);
  const [whole, decimals] = Math.abs(spent)
    .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split('.');
  const ratio = budgetTotal ? Math.max(0, spent) / budgetTotal : 0;
  const filled = hidden ? 0 : Math.round(Math.min(1, ratio) * TICKS);
  const over = overByPrefix(safeToSpend ?? 0) !== '';

  return (
    <View className="px-lg pt-sm pb-xl">
      <Text className={cn(CAPS, 'tracking-[4px]')}>Spent this month</Text>
      {hidden ? (
        <MaskedValue kind="expense" value={spent} currency={currency} className="font-inter-light text-[64px] leading-[80px] text-home-ink dark:text-white" />
      ) : (
        <Text className="font-inter-light text-[64px] leading-[80px] text-home-ink dark:text-white" numberOfLines={1} adjustsFontSizeToFit>
          {currencySymbol(currency)}{whole}
          <Text className="text-[28px] text-home-muted dark:text-home-accent-dark">.{decimals}</Text>
        </Text>
      )}
      <Text className="font-inter text-body-sm text-home-ink dark:text-white">{insight}</Text>

      {budgetTotal ? (
        <>
          <View className="flex-row justify-between mt-lg">
            {Array.from({ length: TICKS }, (_, i) => (
              <View
                key={i}
                className={cn(
                  'w-[3px] h-[24px] rounded-full bg-home-track dark:bg-home-accent-dark',
                  i < filled && (ratio > 1 ? 'bg-brand-error dark:bg-error' : 'bg-home-tick dark:bg-home-tick-dark'),
                )}
              />
            ))}
          </View>
          <View className="flex-row justify-between mt-sm">
            <Text className={CAPS}>
              {hidden ? MASK_TEXT : formatAmount(spent, currency)} of {hidden ? MASK_TEXT : formatAmount(budgetTotal, currency)}
            </Text>
            <Text className={cn(CAPS, 'text-home-accent dark:text-home-tick-dark')}>{hidden ? MASK_TEXT : `${Math.round(ratio * 100)}%`} used</Text>
          </View>
        </>
      ) : (
        <TouchableOpacity className="mt-lg" onPress={onSetBudgetPress} hitSlop={8}>
          <Text className={cn(CAPS, 'text-home-accent dark:text-home-tick-dark')}>Set a budget</Text>
        </TouchableOpacity>
      )}

      {safeToSpend !== null && (
        <TouchableOpacity activeOpacity={0.7} onPress={onSafeToSpendPress} className="flex-row items-center justify-between mt-lg">
          <View className="flex-row items-center">
            <Text className={CAPS}>Safe to spend </Text>
            <MaskedValue kind="net" value={safeToSpend} currency={currency} prefix={overByPrefix(safeToSpend)} className={cn(CAPS, over && 'text-brand-error dark:text-error')} />
          </View>
          {perDay !== null && !over && (
            <>
              <View className="w-[2px] h-[24px] bg-home-accent dark:bg-home-accent-dark" />
              <View className="flex-row items-center">
                <MaskedValue kind="net" value={perDay} currency={currency} className={CAPS} />
                <Text className={CAPS}> per day</Text>
              </View>
            </>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

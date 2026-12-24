import React, { useEffect, useRef, useState } from 'react';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { View, Text, TouchableOpacity, PixelRatio } from 'react-native';
import { MaskedValue, MASK_TEXT } from '../MaskedValue';
import { currencySymbol, formatAmount, overByPrefix } from '../../utils/format';
import { useHiddenBalanceStore } from '../../store/hiddenBalanceStore';
import { cn } from '../../utils/cn';

// Whole physical pixels keep the gaps even
const toPx = (dp: number) => Math.round(dp * PixelRatio.get()) / PixelRatio.get();
const BAR = toPx(3);
const GAP = toPx(1.5);
const SETTLE = Easing.bezier(0.16, 1, 0.3, 1);
const CAPS = 'font-inter-semibold text-[11px] leading-[16px] tracking-[1.6px] uppercase text-home-ink dark:text-white';

interface HomeHeroProps {
  spent: number;
  currency: string;
  insight: string;
  budgetTotal: number | null;
  safeToSpend: number | null;
  perDay: number | null;
  budgetsLoaded?: boolean;
  onSafeToSpendPress: () => void;
  onSetBudgetPress: () => void;
}

export function HomeHero({ spent, currency, insight, budgetTotal, safeToSpend, perDay, budgetsLoaded = true, onSafeToSpendPress, onSetBudgetPress }: HomeHeroProps) {
  const hidden = useHiddenBalanceStore((s) => s.hidden.expense || !s.hydrated);
  const [whole, decimals] = Math.abs(spent)
    .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split('.');
  const [barsWidth, setBarsWidth] = useState(0);
  const ticks = Math.floor((barsWidth + GAP) / (BAR + GAP));
  const ratio = budgetTotal ? Math.max(0, spent) / budgetTotal : 0;
  const filled = hidden ? 0 : Math.round(Math.min(1, ratio) * ticks);
  const over = overByPrefix(safeToSpend ?? 0) !== '';
  const reduced = useReducedMotion();
  const fillWidth = filled * (BAR + GAP);
  const reveal = useSharedValue(0);
  const firstFill = useRef(true);
  useEffect(() => {
    if (!barsWidth) return;
    reveal.value = withTiming(fillWidth, { duration: reduced ? 0 : firstFill.current ? 600 : 320, easing: SETTLE });
    firstFill.current = false;
  }, [fillWidth, barsWidth, reduced, reveal]);
  // Counter-translated mask: reveals the filled ticks without relayout per frame.
  const maskStyle = useAnimatedStyle(() => ({ transform: [{ translateX: reveal.value - barsWidth }] }));
  const maskInnerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: barsWidth - reveal.value }] }));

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

      {!budgetsLoaded ? (
        <View className="mt-lg h-[24px]" />
      ) : budgetTotal ? (
        <>
          <View className="flex-row mt-lg h-[24px]" style={{ gap: GAP }} onLayout={(e) => setBarsWidth(e.nativeEvent.layout.width)}>
            {Array.from({ length: ticks }, (_, i) => (
              <View key={i} style={{ width: BAR }} className="h-[24px] bg-home-track dark:bg-home-accent-dark" />
            ))}
            <Animated.View pointerEvents="none" className="absolute left-0 top-0 h-[24px] overflow-hidden" style={[{ width: barsWidth }, maskStyle]}>
              <Animated.View className="flex-row h-[24px]" style={[{ gap: GAP }, maskInnerStyle]}>
                {Array.from({ length: filled }, (_, i) => (
                  <View key={i} style={{ width: BAR }} className={cn('h-[24px]', ratio > 1 ? 'bg-brand-error dark:bg-error' : 'bg-home-tick dark:bg-home-tick-dark')} />
                ))}
              </Animated.View>
            </Animated.View>
          </View>
          <View className="flex-row justify-between mt-sm">
            <Text className={CAPS}>
              {hidden ? MASK_TEXT : formatAmount(budgetTotal - spent, currency)} {spent > budgetTotal ? 'over' : 'left of'} {hidden ? MASK_TEXT : formatAmount(budgetTotal, currency)}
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

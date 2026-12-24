import React, { useRef } from 'react';
import { View, TouchableOpacity } from 'react-native';
import Animated, { Easing, Keyframe, useReducedMotion } from 'react-native-reanimated';
import { ChevronLeftIcon, ChevronRightIcon } from './TabIcon';
import { Colors } from '../theme';
import { periodLabelDate, type PeriodBounds } from '../utils/period';

const settle = Easing.bezier(0.16, 1, 0.3, 1);
const slideFrom = (dx: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateX: dx }] },
    100: { opacity: 1, transform: [{ translateX: 0 }], easing: settle },
  }).duration(240);
const FROM_LEFT = slideFrom(-12);
const FROM_RIGHT = slideFrom(12);

interface MonthSwitcherProps {
  bounds: PeriodBounds; // the currently displayed period
  startDay: number;
  onChange: (direction: 'prev' | 'next') => void;
  disableNext?: boolean; // true when bounds.to is already >= now (can't go into the future)
  light?: boolean;
}

// Compact "‹  Month Year  ›" row for stepping the SpendDetail screen's period without
// opening the full filter sheet. Presentational only — the parent owns bounds math.
export function MonthSwitcher({ bounds, startDay, onChange, disableNext = false, light = false }: MonthSwitcherProps) {
  const label = periodLabelDate(bounds.from, startDay).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const reduced = useReducedMotion();
  const direction = useRef<'prev' | 'next' | null>(null);
  const step = (d: 'prev' | 'next') => {
    direction.current = d;
    onChange(d);
  };
  const entering = reduced || direction.current === null ? undefined : direction.current === 'prev' ? FROM_LEFT : FROM_RIGHT;

  return (
    <View className={`flex-row items-center justify-between rounded-xl border px-sm py-sm ${light ? 'bg-brand-surface border-brand-line' : 'bg-surface-container-lowest border-outline-variant'}`}>
      <TouchableOpacity onPress={() => step('prev')} hitSlop={8} className="p-xs">
        <ChevronLeftIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={20} />
      </TouchableOpacity>
      <Animated.Text key={label} entering={entering} className={`font-inter-medium text-body-standard ${light ? 'text-brand-ink' : 'text-on-surface'}`}>{label}</Animated.Text>
      <TouchableOpacity
        onPress={() => step('next')}
        disabled={disableNext}
        hitSlop={8}
        className={`p-xs ${disableNext ? 'opacity-30' : ''}`}
      >
        <ChevronRightIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={20} />
      </TouchableOpacity>
    </View>
  );
}

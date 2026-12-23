import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { ChevronLeftIcon, ChevronRightIcon } from './TabIcon';
import { Colors } from '../theme';
import { periodLabelDate, type PeriodBounds } from '../utils/period';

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

  return (
    <View className={`flex-row items-center justify-between rounded-xl border px-sm py-sm ${light ? 'bg-brand-surface border-brand-line' : 'bg-surface-container-lowest border-outline-variant'}`}>
      <TouchableOpacity onPress={() => onChange('prev')} hitSlop={8} className="p-xs">
        <ChevronLeftIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={20} />
      </TouchableOpacity>
      <Text className={`font-inter-medium text-body-standard ${light ? 'text-brand-ink' : 'text-on-surface'}`}>{label}</Text>
      <TouchableOpacity
        onPress={() => onChange('next')}
        disabled={disableNext}
        hitSlop={8}
        className={`p-xs ${disableNext ? 'opacity-30' : ''}`}
      >
        <ChevronRightIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={20} />
      </TouchableOpacity>
    </View>
  );
}

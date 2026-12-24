import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Colors } from '../../theme';
import { iconForCategoryName, FALLBACK_CATEGORY_ICON } from '../../constants/categories';
import { MaskedTxAmount } from '../MaskedTxAmount';
import { cn } from '../../utils/cn';

interface HomeTransactionRowProps {
  id: number;
  merchant: string;
  categoryName: string | null;
  subtitle: string;
  amount: number;
  currency?: string | null;
  isDebit: boolean;
  excluded: boolean;
  divider: boolean;
  onPress: (id: number) => void;
  onLongPress: (id: number) => void;
  selected?: boolean;
}

export const HomeTransactionRow = React.memo(function HomeTransactionRow({ id, merchant, categoryName, subtitle, amount, currency, isDebit, excluded, divider, onPress, onLongPress, selected }: HomeTransactionRowProps) {
  const Icon = iconForCategoryName(categoryName) ?? FALLBACK_CATEGORY_ICON;

  return (
    <TouchableOpacity activeOpacity={0.7} onPress={() => onPress(id)} onLongPress={() => onLongPress(id)} className={cn('px-md', selected && 'bg-brand-green/15 dark:bg-brand-green/15', excluded && 'opacity-40')}>
      <View className={cn('flex-row items-center gap-md py-md', divider && 'border-b border-home-line')}>
        <View className="size-12 rounded-full items-center justify-center bg-white/60 dark:bg-black/5">
          {selected ? <Text className="text-body-lg text-home-ink">✓</Text> : <Icon color={Colors.brandInk} size={22} />}
        </View>
        <View className="flex-1">
          <Text className="font-inter-semibold text-body-md text-home-ink" numberOfLines={1}>{merchant}</Text>
          <Text className="font-inter text-supporting-text text-home-muted">{subtitle}</Text>
        </View>
        <View className="flex-row items-center">
          {!isDebit && <Text className="font-inter-semibold text-body-md text-home-accent">+</Text>}
          <MaskedTxAmount amount={amount} currency={currency} scope="list_widgets" className="font-inter-semibold text-body-md text-home-ink" />
        </View>
      </View>
    </TouchableOpacity>
  );
});

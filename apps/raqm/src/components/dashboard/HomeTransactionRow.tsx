import React from 'react';
import { View, Text, TouchableOpacity, useColorScheme } from 'react-native';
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
}

export const HomeTransactionRow = React.memo(function HomeTransactionRow({ id, merchant, categoryName, subtitle, amount, currency, isDebit, excluded, divider, onPress }: HomeTransactionRowProps) {
  const dark = useColorScheme() === 'dark';
  const Icon = iconForCategoryName(categoryName) ?? FALLBACK_CATEGORY_ICON;

  return (
    <TouchableOpacity activeOpacity={0.7} onPress={() => onPress(id)} className={cn('px-md', excluded && 'opacity-40')}>
      <View className={cn('flex-row items-center gap-md py-md', divider && 'border-b border-home-line dark:border-home-line-dark')}>
        <View className="size-12 rounded-full items-center justify-center bg-white/60 dark:bg-white/5">
          <Icon color={dark ? Colors.brandSurface : Colors.brandInk} size={22} />
        </View>
        <View className="flex-1">
          <Text className="font-inter-semibold text-body-md text-home-ink dark:text-white" numberOfLines={1}>{merchant}</Text>
          <Text className="font-inter text-supporting-text text-home-muted dark:text-white/80">{subtitle}</Text>
        </View>
        <View className="flex-row items-center">
          {!isDebit && <Text className="font-inter-semibold text-body-md text-home-accent dark:text-home-tick-dark">+</Text>}
          <MaskedTxAmount amount={amount} currency={currency} scope="list_widgets" className="font-inter-semibold text-body-md text-home-ink dark:text-white" />
        </View>
      </View>
    </TouchableOpacity>
  );
});

import React from 'react';
import { View, Text } from 'react-native';

interface ObligationCardProps {
  light?: boolean;
  dueLabel: string;
  soon?: boolean;
  name: string;
  amountLabel: string;
}

/** Single upcoming-obligation card for the horizontal-scroll strip. */
export const ObligationCard = React.memo(function ObligationCard({ dueLabel, soon, name, amountLabel, light = false }: ObligationCardProps) {
  return (
    <View className={`min-w-[180px] border rounded-[12px] p-[16px] ${light ? "bg-brand-surface border-brand-line" : "bg-bg-surface-raised border-border-subtle"}`}>
      <Text className={`font-inter-semibold text-label-caps mb-[16px] ${soon ? 'text-secondary' : light ? 'text-brand-subtle' : 'text-ink-label'}`}>{dueLabel}</Text>
      <Text className={`font-inter text-body-standard mb-[4px] ${light ? "text-brand-ink" : "text-on-surface"}`} numberOfLines={1}>
        {name}
      </Text>
      <Text className={`font-mono-medium text-numeric-md ${light ? "text-brand-ink" : "text-on-surface"}`}>{amountLabel}</Text>
    </View>
  );
});

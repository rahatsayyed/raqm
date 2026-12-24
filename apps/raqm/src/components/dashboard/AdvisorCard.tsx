import React from 'react';
import { View, Text } from 'react-native';

interface AdvisorCardProps {
  label?: string;
  insight: string;
  footnote?: string;
}

/** Bordered card surfacing a single calm, factual insight line (DESIGN.md §11/§12). */
export function AdvisorCard({ label = 'PERSONAL ADVISOR', insight, footnote }: AdvisorCardProps) {
  return (
    <View className="mx-[24px] mb-[24px] bg-brand-surface dark:bg-home-bg-dark border border-brand-line dark:border-home-line-dark rounded-[24px] p-[24px]">
      <Text className="font-inter-semibold text-section-header text-brand-green dark:text-home-tick-dark mb-[16px]">{label}</Text>
      <Text className="font-inter-medium text-insight-reading text-brand-ink dark:text-white">{insight}</Text>
      {footnote && <Text className="font-inter text-annotation text-brand-subtle dark:text-white/70 mt-[16px] opacity-80">{footnote}</Text>}
    </View>
  );
}

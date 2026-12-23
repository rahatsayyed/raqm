import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native';
import {
  getAmountRules,
  getCategoryRules,
  getMerchantPrivacyRules,
  getWordMatchRules,
  type TxRecord,
} from '../db/database';
import { findAppliedRules, type RuleSet } from '../services/appliedRules';
import type { MainStackParamList } from '../navigation/types';

export function AppliedRules({ tx }: { tx: TxRecord }) {
  const navigation = useNavigation<NavigationProp<MainStackParamList>>();
  const [rules, setRules] = useState<RuleSet | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      Promise.all([getCategoryRules(), getWordMatchRules(), getAmountRules(), getMerchantPrivacyRules()])
        .then(([category, wordMatch, amount, privacy]) => {
          if (!cancelled) setRules({ category, wordMatch, amount, privacy });
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const applied = useMemo(() => (rules ? findAppliedRules(tx, rules) : []), [tx, rules]);
  if (applied.length === 0) return null;

  return (
    <View className="mb-[48px]">
      <Text className="font-inter-semibold text-section-header text-brand-muted mb-md">YOUR RULES</Text>
      <View className="bg-brand-surface rounded-md border border-brand-line overflow-hidden">
        {applied.map((rule) => (
          <TouchableOpacity
            key={rule.title}
            className="p-md gap-[2px]"
            onPress={() => navigation.navigate('Rules', { section: rule.section })}
          >
            <Text className="font-inter-medium text-body-standard text-brand-ink">{rule.title}</Text>
            <Text className="font-inter text-supporting-text text-brand-muted">{rule.detail}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

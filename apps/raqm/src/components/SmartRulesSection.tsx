import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Switch, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getSmartRules, saveSmartRule } from '../db/database';
import type { SmartRule } from '../services/smartRules';
import { importRules, shareRules } from '../services/smartRuleFiles';
import { Colors } from '../theme';

export function SmartRulesSection({ onOpen }: { onOpen: (ruleId?: number) => void }) {
  const [rules, setRules] = useState<SmartRule[]>([]);
  const busyRef = useRef(false);
  const reload = useCallback(() => getSmartRules().then(setRules), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const guard = async (op: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await op();
    } catch (e) {
      Alert.alert('Something went wrong', e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
    }
  };

  const handleImport = () => guard(async () => {
    const result = await importRules();
    if (!result) return;
    await reload();
    Alert.alert(
      'Rules imported',
      `${result.added} added.${result.skipped > 0 ? ` ${result.skipped} could not be read, for example an unknown category.` : ''}`,
    );
  });

  return (
    <View className="gap-sm pb-[32px]">
      <Text className="font-inter text-supporting-text text-on-surface-variant">
        Combine several conditions and actions. These apply to new messages and win over the other category rules.
      </Text>
      <TouchableOpacity onPress={() => onOpen()} className="py-sm items-center rounded-sm bg-surface-variant">
        <Text className="font-inter-medium text-on-surface-variant">+ Add custom rule</Text>
      </TouchableOpacity>
      {rules.map((rule) => (
        <View key={rule.id} className="flex-row items-center justify-between py-sm gap-sm border-b border-outline-variant">
          <TouchableOpacity className="flex-1" onPress={() => onOpen(rule.id)}>
            <Text className="font-inter-medium text-body-standard text-on-surface" numberOfLines={1}>{rule.name}</Text>
            <Text className="font-inter text-annotation text-on-surface-variant mt-[2px]">
              {rule.conditions.length} condition{rule.conditions.length === 1 ? '' : 's'} · {rule.actions.length} action{rule.actions.length === 1 ? '' : 's'}
            </Text>
          </TouchableOpacity>
          <Switch
            value={rule.enabled}
            onValueChange={(enabled) => guard(async () => {
              await saveSmartRule(rule.id, { ...rule, enabled });
              await reload();
            })}
            trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
          />
        </View>
      ))}
      <View className="flex-row gap-sm mt-sm">
        <TouchableOpacity onPress={handleImport} className="flex-1 py-sm items-center rounded-sm border border-outline-variant">
          <Text className="font-inter-medium text-on-surface">Import JSON</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => guard(shareRules)}
          disabled={rules.length === 0}
          className={`flex-1 py-sm items-center rounded-sm border border-outline-variant ${rules.length === 0 ? 'opacity-40' : ''}`}
        >
          <Text className="font-inter-medium text-on-surface">Export JSON</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

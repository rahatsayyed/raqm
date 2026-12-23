import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Alert } from 'react-native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { BudgetHistory } from '../../components/BudgetHistory';
import { MainStackScreenProps } from '../../navigation/types';
import {
  deleteNamedBudget, getCategories, getNamedBudgets, saveNamedBudget, type Category, type NamedBudget,
} from '../../db/database';
import { cn } from '../../utils/cn';

const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';
const LABEL = 'font-mono text-label-sm text-on-surface-variant';

export function NamedBudgetScreen({ navigation, route }: MainStackScreenProps<'NamedBudget'>) {
  const budgetId = route.params?.budgetId ?? null;
  const [categories, setCategories] = useState<Category[]>([]);
  const [saved, setSaved] = useState<NamedBudget | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const busyRef = useRef(false);

  useEffect(() => {
    getCategories('expense').then(setCategories);
    if (budgetId == null) return;
    getNamedBudgets().then((rows) => {
      const budget = rows.find((b) => b.id === budgetId);
      if (!budget) return;
      setSaved(budget);
      setName(budget.name);
      setAmount(String(budget.amount));
      setSelected(budget.categoryIds);
    });
  }, [budgetId]);

  const toggle = (id: number) =>
    setSelected((list) => (list.includes(id) ? list.filter((c) => c !== id) : [...list, id]));

  const handleSave = async () => {
    const value = Number(amount);
    if (!name.trim() || !Number.isFinite(value) || value <= 0 || selected.length === 0) {
      Alert.alert('Missing details', 'Enter a name, an amount and at least one category.');
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await saveNamedBudget(budgetId, { name: name.trim(), amount: value, categoryIds: selected });
      navigation.goBack();
    } finally {
      busyRef.current = false;
    }
  };

  const handleDelete = () => {
    Alert.alert('Delete budget?', 'Transactions and category budgets are not affected.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteNamedBudget(budgetId!); navigation.goBack(); } },
    ]);
  };

  return (
    <KeyboardAwareScrollView
      className="flex-1 bg-background"
      contentContainerClassName="p-container-margin pb-[48px] gap-md"
      enableOnAndroid
      extraScrollHeight={Spacing.lg}
      keyboardShouldPersistTaps="handled"
    >
      <TouchableOpacity onPress={() => navigation.goBack()}>
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="font-inter-bold text-headline-sm text-on-surface">{budgetId == null ? 'New budget' : 'Budget'}</Text>
      <View className="gap-[4px]">
        <Text className={LABEL}>Name</Text>
        <TextInput className={INPUT} value={name} onChangeText={setName} placeholder="e.g. Eating out and fun" placeholderTextColor={Colors.onSurfaceVariant} />
      </View>
      <View className="gap-[4px]">
        <Text className={LABEL}>Amount per cycle</Text>
        <TextInput className={INPUT} value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="0" placeholderTextColor={Colors.onSurfaceVariant} />
      </View>
      <Text className={LABEL}>Categories</Text>
      <View className="flex-row flex-wrap gap-xs">
        {categories.filter((c) => !c.hidden || selected.includes(c.id)).map((c) => {
          const on = selected.includes(c.id);
          return (
            <TouchableOpacity key={c.id} onPress={() => toggle(c.id)} className={cn('px-md py-[6px] rounded-full', on ? 'bg-primary' : 'bg-surface-variant')}>
              <Text className={cn('font-inter-medium text-annotation', on ? 'text-on-primary' : 'text-on-surface-variant')}>{c.emoji} {c.name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <TouchableOpacity className="bg-primary rounded-lg py-[12px] items-center" onPress={handleSave}>
        <Text className="font-inter-medium text-body-md text-on-primary">Save budget</Text>
      </TouchableOpacity>
      {saved && <BudgetHistory categoryIds={saved.categoryIds} limit={saved.amount} />}
      {budgetId != null && (
        <TouchableOpacity className="py-[8px] items-center" onPress={handleDelete}>
          <Text className="font-inter-medium text-body-md text-error">Delete budget</Text>
        </TouchableOpacity>
      )}
    </KeyboardAwareScrollView>
  );
}

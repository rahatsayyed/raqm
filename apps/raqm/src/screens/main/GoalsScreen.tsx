import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import {
  addGoalContribution, deleteGoal, getGoals, removeGoalContribution, saveGoal, type SavingsGoal,
} from '../../db/database';
import { goalProgress } from '../../services/goalMath';
import { refreshWidgets } from '../../native/widgets';
import { useTxStore } from '../../store/txStore';
import { homeCurrency } from '../../utils/homeCurrency';
import { formatAmount } from '../../utils/format';

const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';
const CARD = 'bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm';

const shortDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const signed = (n: number, currency: string) => `${n < 0 ? '−' : '+'}${formatAmount(n, currency)}`;

export function GoalsScreen({ navigation }: MainStackScreenProps<'Goals'>) {
  const txs = useTxStore((s) => s.txs);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  // 'new', a goal id being edited, or closed
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const busyRef = useRef(false);

  const reload = useCallback(() => getGoals().then(setGoals), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  /** One write at a time, so a double tap cannot record twice. */
  const guard = async (op: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await op();
      await reload();
      refreshWidgets();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
    }
  };

  const startEdit = (goal: SavingsGoal | null) => {
    setEditing(goal?.id ?? 'new');
    setName(goal?.name ?? '');
    setTarget(goal ? String(goal.target) : '');
    setTargetDate(goal?.targetDate ?? null);
  };

  const handleSave = () => guard(async () => {
    const existing = goals.find((g) => g.id === editing);
    await saveGoal(existing?.id ?? null, {
      name,
      target: Number(target),
      currency: existing?.currency ?? homeCurrency(txs),
      targetDate,
    });
    setEditing(null);
  });

  const contribute = (goalId: number, sign: 1 | -1) => guard(async () => {
    const value = Number(amount);
    if (!(value > 0)) throw new Error('Enter an amount above zero.');
    await addGoalContribution(goalId, sign * value);
    setAmount('');
  });

  const confirmDelete = (goal: SavingsGoal) =>
    Alert.alert(`Delete ${goal.name}?`, 'The goal and its history are removed. No transaction is touched.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => guard(() => deleteGoal(goal.id)) },
    ]);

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
      <Text className="font-inter-bold text-headline-sm text-on-surface">Savings goals</Text>
      <Text className="font-inter text-supporting-text text-on-surface-variant">
        Track what you set aside. Adding here does not create a transaction.
      </Text>

      {editing != null ? (
        <View className={CARD}>
          <TextInput className={INPUT} value={name} onChangeText={setName} placeholder="Goal name" placeholderTextColor={Colors.onSurfaceVariant} />
          <TextInput className={INPUT} value={target} onChangeText={setTarget} placeholder="Target amount" keyboardType="numeric" placeholderTextColor={Colors.onSurfaceVariant} />
          <View className="flex-row items-center gap-md">
            <TouchableOpacity className="flex-1" onPress={() => setPicking(true)}>
              <Text className={INPUT}>{targetDate ? `By ${shortDate(targetDate)}` : 'Target date (optional)'}</Text>
            </TouchableOpacity>
            {targetDate != null && (
              <TouchableOpacity hitSlop={8} onPress={() => setTargetDate(null)}>
                <Text className="font-inter text-label-sm text-on-surface-variant">Clear</Text>
              </TouchableOpacity>
            )}
          </View>
          {picking && (
            <DateTimePicker
              value={new Date(targetDate ?? Date.now())}
              mode="date"
              minimumDate={new Date()}
              onChange={(event, date) => {
                setPicking(false);
                if (event.type === 'set' && date) setTargetDate(date.getTime());
              }}
            />
          )}
          <View className="flex-row gap-sm">
            <TouchableOpacity className="flex-1 bg-surface-variant rounded-lg py-[10px] items-center" onPress={() => setEditing(null)}>
              <Text className="font-inter-medium text-body-md text-on-surface">Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity className="flex-1 bg-primary rounded-lg py-[10px] items-center" onPress={handleSave}>
              <Text className="font-inter-medium text-body-md text-on-primary">Save</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity className="bg-surface-container-lowest border border-outline-variant rounded-lg py-[12px] items-center" onPress={() => startEdit(null)}>
          <Text className="font-inter-medium text-body-md text-primary">+ New goal</Text>
        </TouchableOpacity>
      )}

      {goals.length === 0 && (
        <Text className="font-inter text-body-md text-on-surface-variant text-center p-lg">No goals yet.</Text>
      )}
      {goals.map((goal) => {
        const p = goalProgress(goal.target, goal.contributions, goal.targetDate);
        return (
          <View key={goal.id} className={CARD}>
            <TouchableOpacity className="gap-xs" onPress={() => { setOpen(open === goal.id ? null : goal.id); setAmount(''); }}>
              <View className="flex-row items-center justify-between gap-sm">
                <Text className="flex-1 font-inter-medium text-body-md text-on-surface" numberOfLines={1}>{goal.name}</Text>
                <Text className="font-mono-medium text-body-md text-on-surface">{Math.floor(p.ratio * 100)}%</Text>
              </View>
              <View className="h-[8px] rounded-full bg-surface-variant overflow-hidden">
                <View className="h-[8px] rounded-full bg-primary" style={{ width: `${p.ratio * 100}%` }} />
              </View>
              <Text className="font-mono text-label-sm text-on-surface-variant">
                {p.saved < 0 ? '−' : ''}{formatAmount(p.saved, goal.currency)} of {formatAmount(goal.target, goal.currency)}
                {p.remaining === 0 ? ' · Reached' : ''}
              </Text>
              {p.perMonth != null && goal.targetDate != null && (
                <Text className="font-mono text-label-sm text-on-surface-variant">
                  {formatAmount(p.perMonth, goal.currency)}/month to reach it by {shortDate(goal.targetDate)}
                </Text>
              )}
            </TouchableOpacity>
            {open === goal.id && (
              <>
                <TextInput className={INPUT} value={amount} onChangeText={setAmount} placeholder="Amount" keyboardType="numeric" placeholderTextColor={Colors.onSurfaceVariant} />
                <View className="flex-row gap-sm">
                  <TouchableOpacity className="flex-1 bg-primary rounded-lg py-[8px] items-center" onPress={() => contribute(goal.id, 1)}>
                    <Text className="font-inter-medium text-body-sm text-on-primary">Add</Text>
                  </TouchableOpacity>
                  <TouchableOpacity className="flex-1 bg-surface-variant rounded-lg py-[8px] items-center" onPress={() => contribute(goal.id, -1)}>
                    <Text className="font-inter-medium text-body-sm text-on-surface">Take out</Text>
                  </TouchableOpacity>
                </View>
                {goal.contributions.map((c) => (
                  <View key={c.id} className="flex-row items-center justify-between gap-sm py-[8px] border-t border-outline-variant">
                    <Text className="flex-1 font-mono text-label-sm text-on-surface-variant">{shortDate(c.date)}</Text>
                    <Text className="font-mono-medium text-body-sm text-on-surface">{signed(c.amount, goal.currency)}</Text>
                    <TouchableOpacity hitSlop={8} onPress={() => Alert.alert('Remove this entry?', 'This cannot be undone.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => guard(() => removeGoalContribution(c.id)) },
                    ])}>
                      <Text className="font-inter text-label-sm text-error">Remove</Text>
                    </TouchableOpacity>
                  </View>
                ))}
                <View className="flex-row justify-between pt-xs">
                  <TouchableOpacity hitSlop={8} onPress={() => startEdit(goal)}>
                    <Text className="font-inter text-body-sm text-primary">Edit goal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity hitSlop={8} onPress={() => confirmDelete(goal)}>
                    <Text className="font-inter text-body-sm text-error">Delete goal</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        );
      })}
    </KeyboardAwareScrollView>
  );
}

import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import { useTxStore } from '../../store/txStore';
import { getReminders, getSplits, getSplitParticipants, getAccounts, upsertMerchantPrivacyRule, type Account, type Reminder, type Split, type SplitParticipant } from '../../db/database';
import { cardDues, detectRecurringDues, mergeDues, splitDues, type DueItem } from '../../services/dues';
import { runAutoAddBills } from '../../services/bills';
import { formatAmount } from '../../utils/format';
import { PeopleIcon } from '../../components/TabIcon';
import { homeCurrency } from '../../utils/homeCurrency';

const DAY_MS = 24 * 60 * 60 * 1000;
const FUTURE_WINDOW_MS = 90 * DAY_MS;

function dueLabel(ts: number): string {
  const rawDays = Math.round((ts - Date.now()) / DAY_MS);
  if (rawDays < 0) return rawDays === -1 ? 'Overdue 1 day' : `Overdue ${Math.abs(rawDays)} days`;
  if (rawDays === 0) return 'Today';
  if (rawDays === 1) return 'Tomorrow';
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function DuesRemindersScreen({ navigation }: MainStackScreenProps<'DuesReminders'>) {
  const txs = useTxStore((s) => s.txs);
  const currency = homeCurrency(txs);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [splits, setSplits] = useState<Split[]>([]);
  const [participantsBySplit, setParticipantsBySplit] = useState<Map<number, SplitParticipant[]>>(new Map());
  const [accounts, setAccounts] = useState<Account[]>([]);
  const loadReminders = useCallback(() => {
    getReminders().then(setReminders);
  }, []);

  const loadSplits = useCallback(async () => {
    const openSplits = await getSplits();
    setSplits(openSplits);
    const entries = await Promise.all(openSplits.map(async (s) => [s.id, await getSplitParticipants(s.id)] as const));
    setParticipantsBySplit(new Map(entries));
  }, []);

  useFocusEffect(
    useCallback(() => {
      runAutoAddBills().catch(() => {}).finally(loadReminders);
      loadSplits();
      getAccounts().then(setAccounts);
    }, [loadReminders, loadSplits]),
  );

  const inactive = useMemo(() => reminders.filter((r) => r.paused || r.endedAt != null), [reminders]);
  const detected = useMemo(() => detectRecurringDues(txs, FUTURE_WINDOW_MS), [txs]);
  const splitItems = useMemo(() => splitDues(splits, participantsBySplit), [splits, participantsBySplit]);
  const cardItems = useMemo(() => cardDues(accounts), [accounts]);
  const dues: DueItem[] = useMemo(
    () => mergeDues(detected, reminders, [...splitItems, ...cardItems]),
    [detected, reminders, splitItems, cardItems],
  );

  // "Cancelled" only stops future charges from this merchant counting toward budgets —
  // it doesn't touch past transactions or the recurring-detection flag itself, which
  // will naturally stop resurfacing this merchant once ~90 days pass with no new charge.
  const handleMarkCancelled = (merchant: string, label: string = merchant) => {
    Alert.alert(
      'Still using this?',
      `Mark "${label}" as cancelled? Future charges from this merchant will stop counting toward your budgets.`,
      [
        { text: 'Still using it', style: 'cancel' },
        {
          text: 'Mark cancelled',
          style: 'destructive',
          onPress: async () => {
            await upsertMerchantPrivacyRule(null, merchant, false, true);
            Alert.alert('Done', `${label} won't count toward budgets anymore.`);
          },
        },
      ],
    );
  };

  return (
    <KeyboardAwareScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ padding: Spacing.lg }}
      enableOnAndroid
      extraScrollHeight={Spacing.lg}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <TouchableOpacity onPress={() => navigation.goBack()} className="mb-md">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>

      <Text className="font-inter-bold text-headline-sm text-on-surface mb-lg">Dues & Reminders</Text>

      <View className="gap-sm mb-lg">
        {dues.length === 0 && (
          <Text className="font-inter text-body-md text-on-surface-variant text-center p-lg">
            No dues detected yet — add one manually below.
          </Text>
        )}
        {dues.map((d) => (
          <TouchableOpacity
            key={d.key}
            activeOpacity={d.source === 'card' ? 1 : 0.7}
            disabled={d.source === 'card'}
            onPress={() => {
              if (d.source === 'split' && d.splitId != null) navigation.navigate('SplitDetail', { splitId: d.splitId });
              else if (d.source === 'manual') navigation.navigate('Bill', { reminderId: d.reminderId });
              else if (d.source === 'detected') {
                navigation.navigate('Bill', { name: d.rawMerchant ?? d.name, amount: d.amount, dueDate: d.dueTs });
              }
            }}
            className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md flex-row items-center gap-sm"
          >
            <View className="flex-1 gap-[4px]">
              <View className="flex-row items-center gap-[4px]">
                {d.source === 'split' && <PeopleIcon color={Colors.onSurfaceVariant} size={14} />}
                <Text className="font-inter-medium text-body-sm text-on-surface" numberOfLines={1}>{d.name}</Text>
              </View>
              <Text className="font-mono text-label-sm text-on-surface-variant">{dueLabel(d.dueTs)}</Text>
            </View>
            {d.source !== 'card' && (
              <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(d.amount, d.currency ?? currency)}</Text>
            )}
            {d.source === 'detected' && (
              <TouchableOpacity hitSlop={8} onPress={() => handleMarkCancelled(d.rawMerchant ?? d.name, d.name)}>
                <Text className="font-inter-medium text-label-sm text-primary">Cancel?</Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity
        className="bg-surface-container-lowest border border-outline-variant rounded-lg py-[12px] items-center"
        onPress={() => navigation.navigate('Bill')}
      >
        <Text className="font-inter-medium text-body-md text-primary">+ Add bill or reminder</Text>
      </TouchableOpacity>

      {inactive.length > 0 && (
        <View className="gap-sm mt-lg">
          <Text className="font-mono text-label-sm text-on-surface-variant">Paused and ended</Text>
          {inactive.map((r) => (
            <TouchableOpacity
              key={r.id}
              onPress={() => navigation.navigate('Bill', { reminderId: r.id })}
              className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md flex-row items-center gap-sm opacity-60"
            >
              <View className="flex-1 gap-[4px]">
                <Text className="font-inter-medium text-body-sm text-on-surface" numberOfLines={1}>{r.name}</Text>
                <Text className="font-mono text-label-sm text-on-surface-variant">{r.endedAt != null ? 'Ended' : 'Paused'}</Text>
              </View>
              <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(r.amount, r.currency ?? currency)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </KeyboardAwareScrollView>
  );
}

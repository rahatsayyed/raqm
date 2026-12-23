import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MaskedValue } from '../../components/MaskedValue';
import { TrendLine } from '../../components/TrendLine';
import { MainStackScreenProps } from '../../navigation/types';
import {
  deleteInvestment, getInvestments, recordInvestment, removeInvestmentSnapshot, type Investment,
} from '../../db/database';
import { accountBalances, investmentValues, netWorthSeries, sumByCurrency } from '../../services/netWorthMath';
import { useTxStore } from '../../store/txStore';
import { useHiddenBalanceStore } from '../../store/hiddenBalanceStore';
import { homeCurrency } from '../../utils/homeCurrency';
import { formatAmount } from '../../utils/format';

const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';
const CARD = 'bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm';

const shortDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function NetWorthScreen({ navigation }: MainStackScreenProps<'NetWorth'>) {
  const txs = useTxStore((s) => s.txs);
  const currency = homeCurrency(txs);
  const hideBalances = useHiddenBalanceStore((s) => s.hidden.bank_balance || !s.hydrated);
  const [investments, setInvestments] = useState<Investment[]>([]);
  // 'new', an investment id being updated, or closed
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [name, setName] = useState('');
  const [invested, setInvested] = useState('');
  const [value, setValue] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const busyRef = useRef(false);

  const reload = useCallback(() => getInvestments().then(setInvestments), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const { total, others, series } = useMemo(() => {
    const now = Date.now();
    return {
      ...sumByCurrency([...accountBalances(txs, now, currency), ...investmentValues(investments, now)], currency),
      series: netWorthSeries(txs, investments, currency, now).map((p) => ({
        label: new Date(p.at).toLocaleDateString('en-IN', { month: 'narrow' }),
        value: p.total,
      })),
    };
  }, [txs, investments, currency]);

  /** One write at a time, so a double tap cannot record twice. */
  const guard = async (op: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await op();
      await reload();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
    }
  };

  const startEdit = (item: Investment | null) => {
    const last = item?.snapshots[0];
    setEditing(item?.id ?? 'new');
    setName(item?.name ?? '');
    setInvested(last ? String(last.invested) : '');
    setValue(last ? String(last.value) : '');
  };

  const handleSave = () => guard(async () => {
    const existing = investments.find((i) => i.id === editing);
    await recordInvestment(existing?.id ?? null, {
      name,
      currency: existing?.currency ?? currency,
      invested: invested.trim() ? Number(invested) : NaN,
      value: value.trim() ? Number(value) : NaN,
    });
    setEditing(null);
  });

  const confirmDelete = (item: Investment) =>
    Alert.alert(`Delete ${item.name}?`, 'It leaves your net worth, including past months.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => guard(() => deleteInvestment(item.id)) },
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
      <Text className="font-inter-bold text-headline-sm text-on-surface">Net worth</Text>

      <View className={CARD}>
        <MaskedValue
          kind="bank_balance"
          value={total}
          currency={currency}
          prefix={total < 0 ? '−' : ''}
          className="font-mono-medium text-statement-lg text-on-surface"
        />
        {!hideBalances && others.map((o) => (
          <Text key={o.currency} className="font-mono text-label-sm text-on-surface-variant">
            plus {o.amount < 0 ? '−' : ''}{formatAmount(o.amount, o.currency)}, not converted
          </Text>
        ))}
        <Text className="font-inter text-supporting-text text-on-surface-variant">
          Latest bank balances plus investments. Card dues and loans are not subtracted.
        </Text>
        {!hideBalances && series.length > 1 && <TrendLine data={series} />}
      </View>

      <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest">Investments</Text>

      {editing != null ? (
        <View className={CARD}>
          <TextInput className={INPUT} value={name} onChangeText={setName} placeholder="Name, e.g. Index fund" placeholderTextColor={Colors.onSurfaceVariant} />
          <TextInput className={INPUT} value={invested} onChangeText={setInvested} placeholder="Total invested" keyboardType="numeric" placeholderTextColor={Colors.onSurfaceVariant} />
          <TextInput className={INPUT} value={value} onChangeText={setValue} placeholder="Current value" keyboardType="numeric" placeholderTextColor={Colors.onSurfaceVariant} />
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
          <Text className="font-inter-medium text-body-md text-primary">+ Add investment</Text>
        </TouchableOpacity>
      )}

      {investments.map((item) => {
        const last = item.snapshots[0];
        const gain = last ? Math.round((last.value - last.invested) * 100) / 100 : 0;
        const percent = last && last.invested > 0 ? ` (${((gain / last.invested) * 100).toFixed(1)}%)` : '';
        return (
          <View key={item.id} className={CARD}>
            <TouchableOpacity className="gap-xs" onPress={() => setOpen(open === item.id ? null : item.id)}>
              <View className="flex-row items-center justify-between gap-sm">
                <Text className="flex-1 font-inter-medium text-body-md text-on-surface" numberOfLines={1}>{item.name}</Text>
                {last && <MaskedValue kind="bank_balance" value={last.value} currency={item.currency} className="font-mono-medium text-body-md text-on-surface" />}
              </View>
              {last && !hideBalances && (
                <Text className={gain < 0 ? 'font-mono text-label-sm text-error' : 'font-mono text-label-sm text-on-surface-variant'}>
                  Invested {formatAmount(last.invested, item.currency)} · {gain < 0 ? 'Loss' : 'Gain'} {formatAmount(gain, item.currency)}{percent}
                </Text>
              )}
            </TouchableOpacity>
            {open === item.id && (
              <>
                {!hideBalances && item.snapshots.map((s) => (
                  <View key={s.id} className="flex-row items-center justify-between gap-sm py-[8px] border-t border-outline-variant">
                    <Text className="flex-1 font-mono text-label-sm text-on-surface-variant">{shortDate(s.date)}</Text>
                    <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(s.value, item.currency)}</Text>
                    <TouchableOpacity hitSlop={8} onPress={() => Alert.alert('Remove this value?', 'This cannot be undone.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => guard(() => removeInvestmentSnapshot(s.id)) },
                    ])}>
                      <Text className="font-inter text-label-sm text-error">Remove</Text>
                    </TouchableOpacity>
                  </View>
                ))}
                <View className="flex-row justify-between pt-xs">
                  <TouchableOpacity hitSlop={8} onPress={() => startEdit(item)}>
                    <Text className="font-inter text-body-sm text-primary">Update value</Text>
                  </TouchableOpacity>
                  <TouchableOpacity hitSlop={8} onPress={() => confirmDelete(item)}>
                    <Text className="font-inter text-body-sm text-error">Delete</Text>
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

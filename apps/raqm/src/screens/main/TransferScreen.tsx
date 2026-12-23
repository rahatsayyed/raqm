import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Alert } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import { createTransfer, getAccounts, moveToCash, type TransferAccount } from '../../db/database';
import { cashBalance, isAtmWithdrawal } from '../../services/cashWallet';
import { runExclusive } from '../../services/rescan';
import { useTxStore } from '../../store/txStore';
import { accountLabel } from '../../utils/accountLabel';
import { homeCurrency } from '../../utils/homeCurrency';
import { formatAmount } from '../../utils/format';
import { showToast } from '../../utils/toast';
import { cn } from '../../utils/cn';

const ATM_LOOKBACK_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_ATM_ROWS = 30;
const CASH: TransferAccount = { bankName: 'Cash', last4: null, isCard: false };
const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';
const LABEL = 'font-mono text-label-sm text-on-surface-variant';

const shortDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const keyOf = (a: TransferAccount) => `${a.bankName}|${a.last4 ?? ''}`;

export function TransferScreen({ navigation }: MainStackScreenProps<'Transfer'>) {
  const txs = useTxStore((s) => s.txs);
  const refresh = useTxStore((s) => s.refresh);
  const labels = useTxStore((s) => s.accountLabels);
  const currency = homeCurrency(txs);

  const [accounts, setAccounts] = useState<TransferAccount[]>([CASH]);
  const [from, setFrom] = useState<TransferAccount | null>(null);
  const [to, setTo] = useState<TransferAccount | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const busyRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      getAccounts().then((rows) => setAccounts([
        CASH,
        ...rows
          .filter((a) => a.hiddenAt == null && !(a.bankName === 'Cash' && a.last4 == null))
          .map((a) => ({ bankName: a.bankName, last4: a.last4, isCard: a.isCard })),
      ]));
    }, []),
  );

  const wallet = useMemo(() => cashBalance(txs, currency), [txs, currency]);
  const atmRows = useMemo(() => {
    const since = Date.now() - ATM_LOOKBACK_MS;
    return txs.filter((t) => t.timestamp >= since && !t.linkType && isAtmWithdrawal(t)).slice(0, MAX_ATM_ROWS);
  }, [txs]);

  /** One write at a time, so a double tap cannot transfer twice. */
  const guard = async (op: () => Promise<unknown>, done: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await runExclusive(op);
      await refresh();
      showToast(done);
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
    }
  };

  const handleTransfer = () => {
    const value = Number(amount);
    if (!from || !to || keyOf(from) === keyOf(to) || !Number.isFinite(value) || value <= 0) {
      Alert.alert('Missing details', 'Pick two different accounts and enter an amount.');
      return;
    }
    guard(async () => {
      await createTransfer({ from, to, amount: value, currency, timestamp: date.getTime() });
      setAmount('');
    }, 'Transfer saved');
  };

  const picker = (title: string, selected: TransferAccount | null, onPick: (a: TransferAccount) => void) => (
    <View className="gap-[4px]">
      <Text className={LABEL}>{title}</Text>
      <View className="flex-row flex-wrap gap-xs">
        {accounts.map((a) => {
          const on = selected != null && keyOf(selected) === keyOf(a);
          return (
            <TouchableOpacity key={keyOf(a)} onPress={() => onPick(a)} className={cn('px-md py-[6px] rounded-full', on ? 'bg-primary' : 'bg-surface-variant')}>
              <Text className={cn('font-inter-medium text-annotation', on ? 'text-on-primary' : 'text-on-surface-variant')}>
                {accountLabel(a.bankName, a.last4, labels)}{a.last4 ? ` ··${a.last4}` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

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
      <Text className="font-inter-bold text-headline-sm text-on-surface">Transfer & Cash</Text>

      {wallet != null && (
        <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md flex-row justify-between items-center">
          <Text className="font-inter-medium text-body-md text-on-surface">Cash in wallet</Text>
          <Text className="font-mono-medium text-body-md text-on-surface">{formatAmount(wallet, currency)}</Text>
        </View>
      )}

      <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm">
        <Text className="font-inter text-supporting-text text-on-surface-variant">
          Moves money between your own accounts. It is not counted as spending or income, so do not
          add one for a transfer your bank messages already show.
        </Text>
        {picker('From', from, setFrom)}
        {picker('To', to, setTo)}
        <TextInput className={INPUT} value={amount} onChangeText={setAmount} placeholder="Amount" keyboardType="numeric" placeholderTextColor={Colors.onSurfaceVariant} />
        <TouchableOpacity className="bg-surface-variant rounded-md px-sm py-[10px]" onPress={() => setShowDatePicker(true)}>
          <Text className="font-inter text-body-md text-on-surface">{shortDate(date.getTime())}</Text>
        </TouchableOpacity>
        {showDatePicker && (
          <DateTimePicker
            value={date}
            mode="date"
            display="default"
            maximumDate={new Date()}
            onChange={(_e, selected) => {
              setShowDatePicker(false);
              if (selected) setDate(selected);
            }}
          />
        )}
        <TouchableOpacity className="bg-primary rounded-lg py-[12px] items-center" onPress={handleTransfer}>
          <Text className="font-inter-medium text-body-md text-on-primary">Save transfer</Text>
        </TouchableOpacity>
      </View>

      {atmRows.length > 0 && (
        <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm">
          <Text className="font-inter-medium text-body-md text-on-surface">ATM withdrawals counted as spending</Text>
          <Text className="font-inter text-supporting-text text-on-surface-variant">
            Move one to the cash wallet, then log what you buy with it. It is counted only once.
          </Text>
          {atmRows.map((t) => (
            <View key={t.id} className="flex-row items-center gap-sm py-[8px] border-t border-outline-variant">
              <View className="flex-1">
                <Text className="font-inter text-body-sm text-on-surface" numberOfLines={1}>{accountLabel(t.bankName, t.accountLast4, labels)}</Text>
                <Text className={LABEL}>{shortDate(t.timestamp)}</Text>
              </View>
              <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(t.amount, t.currency)}</Text>
              <TouchableOpacity hitSlop={8} onPress={() => guard(() => moveToCash(t.id), 'Moved to cash')}>
                <Text className="font-inter-medium text-label-sm text-primary">Move</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </KeyboardAwareScrollView>
  );
}

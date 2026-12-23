import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Switch, Alert } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import {
  deleteReminder, getBillLinkedTxIds, getBillPayments, getCategories, getReminder, saveReminder,
  type BillPayment, type Category, type Reminder, type TxRecord,
} from '../../db/database';
import { BILL_FREQUENCIES, isPriceChange, type BillFrequency } from '../../services/billMath';
import { markBillPaid, runAutoAddBills } from '../../services/bills';
import { syncCardDueReminders } from '../../services/cardDueReminders';
import { useTxStore } from '../../store/txStore';
import { homeCurrency } from '../../utils/homeCurrency';
import { formatAmount } from '../../utils/format';
import { cn } from '../../utils/cn';

const DAY_MS = 24 * 60 * 60 * 1000;
const LINK_WINDOW_MS = 20 * DAY_MS;
const MAX_CANDIDATES = 15;
const FREQUENCY_LABEL: Record<BillFrequency, string> = { once: 'Once', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';
const LABEL = 'font-mono text-label-sm text-on-surface-variant';

const shortDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} className={cn('px-md py-[6px] rounded-full', on ? 'bg-primary' : 'bg-surface-variant')}>
      <Text className={cn('font-inter-medium text-annotation', on ? 'text-on-primary' : 'text-on-surface-variant')}>{label}</Text>
    </TouchableOpacity>
  );
}

export function BillScreen({ navigation, route }: MainStackScreenProps<'Bill'>) {
  const params = route.params;
  const reminderId = params?.reminderId ?? null;
  const txs = useTxStore((s) => s.txs);
  const currency = homeCurrency(txs);

  const [bill, setBill] = useState<Reminder | null>(null);
  const [payments, setPayments] = useState<BillPayment[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState(params?.name ?? '');
  const [amount, setAmount] = useState(params?.amount != null ? String(params.amount) : '');
  const [dueDate, setDueDate] = useState(() => new Date(params?.dueDate ?? Date.now()));
  const [frequency, setFrequency] = useState<BillFrequency>('monthly');
  const [endsAfter, setEndsAfter] = useState('');
  const [autoAdd, setAutoAdd] = useState(false);
  const [paused, setPaused] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [merchant, setMerchant] = useState(params?.name ?? '');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [candidates, setCandidates] = useState<TxRecord[] | null>(null);
  const busyRef = useRef(false);

  const fill = useCallback((r: Reminder) => {
    setBill(r);
    setName(r.name);
    setAmount(String(r.amount));
    setDueDate(new Date(r.dueDate));
    setFrequency(r.frequency);
    setEndsAfter(r.remaining ? String(r.remaining) : '');
    setAutoAdd(r.autoAdd);
    setPaused(r.paused);
    setCategoryId(r.categoryId);
    setMerchant(r.merchant ?? '');
  }, []);

  const reload = useCallback(async () => {
    if (reminderId == null) return;
    const [r, history] = await Promise.all([getReminder(reminderId), getBillPayments(reminderId)]);
    if (r) fill(r);
    setPayments(history);
  }, [reminderId, fill]);

  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  useEffect(() => { getCategories('expense').then(setCategories); }, []);

  /** One write at a time, so a double tap cannot save or pay twice. */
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

  const formInput = () => ({
    name: name.trim(),
    amount: Number(amount),
    dueDate: dueDate.getTime(),
    currency: bill?.currency ?? currency,
    frequency,
    remaining: frequency !== 'once' && Number(endsAfter) >= 1 ? Math.floor(Number(endsAfter)) : null,
    paused,
    autoAdd,
    categoryId,
    merchant: merchant.trim() || null,
  });

  const handleSave = () => guard(async () => {
    const input = formInput();
    if (!input.name || !Number.isFinite(input.amount) || input.amount <= 0) {
      Alert.alert('Missing details', 'Enter a name and a valid amount.');
      return;
    }
    await saveReminder(reminderId, input);
    await runAutoAddBills();
    syncCardDueReminders();
    navigation.goBack();
  });

  const handleDelete = () => {
    Alert.alert('Delete bill?', 'Its payment history goes with it. Transactions stay on the ledger.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => guard(async () => {
          await deleteReminder(reminderId!);
          syncCardDueReminders();
          navigation.goBack();
        }),
      },
    ]);
  };

  const pay = (payment: { txId?: number; amount: number; createCash?: boolean }) => guard(async () => {
    if (!bill) return;
    await markBillPaid(bill.id, bill.dueDate, payment);
    setCandidates(null);
    await reload();
    if (payment.txId != null && isPriceChange(bill.amount, payment.amount)) {
      Alert.alert(
        'Price changed',
        `This bill was ${formatAmount(bill.amount, bill.currency ?? currency)} and you paid ${formatAmount(payment.amount, bill.currency ?? currency)}.`,
        [
          { text: 'Keep old amount', style: 'cancel' },
          {
            text: 'Update bill',
            onPress: () => guard(async () => {
              const latest = await getReminder(bill.id);
              if (!latest) return;
              await saveReminder(latest.id, { ...latest, amount: payment.amount });
              await reload();
              syncCardDueReminders();
            }),
          },
        ],
      );
    }
  });

  const openLinkPicker = () => guard(async () => {
    if (!bill) return;
    const used = new Set(await getBillLinkedTxIds());
    setCandidates(
      txs
        .filter((t) => t.type === TransactionType.EXPENSE && t.linkType !== 'loan' && !used.has(t.id) && Math.abs(t.timestamp - bill.dueDate) <= LINK_WINDOW_MS)
        .sort((a, b) =>
          Math.abs(a.amount - bill.amount) - Math.abs(b.amount - bill.amount) ||
          Math.abs(a.timestamp - bill.dueDate) - Math.abs(b.timestamp - bill.dueDate))
        .slice(0, MAX_CANDIDATES),
    );
  });

  const canPay = bill != null && bill.endedAt == null && !bill.paused;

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
      <Text className="font-inter-bold text-headline-sm text-on-surface">{reminderId == null ? 'New bill' : 'Bill'}</Text>

      {canPay && (
        <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm">
          <Text className="font-inter-medium text-body-md text-on-surface">Due {shortDate(bill.dueDate)}</Text>
          <View className="flex-row flex-wrap gap-xs">
            <Chip label="Paid in cash" on={false} onPress={() => pay({ amount: bill.amount, createCash: true })} />
            <Chip label="Link a transaction" on={candidates != null} onPress={openLinkPicker} />
            <Chip label="Just mark paid" on={false} onPress={() => pay({ amount: bill.amount })} />
          </View>
          {candidates?.length === 0 && (
            <Text className="font-inter text-supporting-text text-on-surface-variant">No expense near this due date.</Text>
          )}
          {candidates?.map((t) => (
            <TouchableOpacity
              key={t.id}
              onPress={() => pay({ txId: t.id, amount: t.amount })}
              className="flex-row items-center justify-between gap-sm py-[8px] border-t border-outline-variant"
            >
              <View className="flex-1">
                <Text className="font-inter text-body-sm text-on-surface" numberOfLines={1}>{t.merchantDisplay ?? t.merchant ?? t.bankName}</Text>
                <Text className={LABEL}>{shortDate(t.timestamp)}</Text>
              </View>
              <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(t.amount, t.currency)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View className="gap-[4px]">
        <Text className={LABEL}>Name</Text>
        <TextInput className={INPUT} value={name} onChangeText={setName} placeholder="e.g. House Rent" placeholderTextColor={Colors.onSurfaceVariant} />
      </View>
      <View className="gap-[4px]">
        <Text className={LABEL}>Amount</Text>
        <TextInput className={INPUT} value={amount} onChangeText={setAmount} placeholder="0" placeholderTextColor={Colors.onSurfaceVariant} keyboardType="numeric" />
      </View>
      <View className="gap-[4px]">
        <Text className={LABEL}>Next due date</Text>
        <TouchableOpacity className="bg-surface-variant rounded-md px-sm py-[10px]" onPress={() => setShowDatePicker(true)}>
          <Text className="font-inter text-body-md text-on-surface">{shortDate(dueDate.getTime())}</Text>
        </TouchableOpacity>
      </View>
      {showDatePicker && (
        <DateTimePicker
          value={dueDate}
          mode="date"
          display="default"
          onChange={(_e, selected) => {
            setShowDatePicker(false);
            if (selected) setDueDate(new Date(selected.setHours(9, 0, 0, 0)));
          }}
        />
      )}
      <View className="gap-[4px]">
        <Text className={LABEL}>Repeats</Text>
        <View className="flex-row flex-wrap gap-xs">
          {BILL_FREQUENCIES.map((f) => (
            <Chip key={f} label={FREQUENCY_LABEL[f]} on={frequency === f} onPress={() => setFrequency(f)} />
          ))}
        </View>
      </View>
      {frequency !== 'once' && (
        <View className="gap-[4px]">
          <Text className={LABEL}>Ends after this many payments (blank = never)</Text>
          <TextInput className={INPUT} value={endsAfter} onChangeText={setEndsAfter} keyboardType="number-pad" placeholder="e.g. 12" placeholderTextColor={Colors.onSurfaceVariant} />
        </View>
      )}
      <View className="gap-[4px]">
        <Text className={LABEL}>Payee name in bank messages (optional)</Text>
        <TextInput className={INPUT} value={merchant} onChangeText={setMerchant} placeholder="Used to spot price changes" placeholderTextColor={Colors.onSurfaceVariant} />
      </View>
      <View className="gap-[4px]">
        <Text className={LABEL}>Category for cash entries</Text>
        <View className="flex-row flex-wrap gap-xs">
          {categories.filter((c) => !c.hidden || c.id === categoryId).map((c) => (
            <Chip key={c.id} label={`${c.emoji} ${c.name}`} on={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
          ))}
        </View>
      </View>
      <View className="flex-row justify-between items-center gap-sm">
        <Text className="flex-1 font-inter text-body-standard text-on-surface">Add a cash entry automatically on the due date (rent, maid)</Text>
        <Switch value={autoAdd} onValueChange={setAutoAdd} trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }} />
      </View>
      {reminderId != null && (
        <View className="flex-row justify-between items-center">
          <Text className="font-inter text-body-standard text-on-surface">Paused</Text>
          <Switch value={paused} onValueChange={setPaused} trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }} />
        </View>
      )}

      <TouchableOpacity className="bg-primary rounded-lg py-[12px] items-center" onPress={handleSave}>
        <Text className="font-inter-medium text-body-md text-on-primary">Save</Text>
      </TouchableOpacity>
      {reminderId != null && (
        <TouchableOpacity className="py-[8px] items-center" onPress={handleDelete}>
          <Text className="font-inter-medium text-body-md text-error">Delete bill</Text>
        </TouchableOpacity>
      )}

      {payments.length > 0 && (
        <View className="gap-[4px]">
          <Text className={LABEL}>Payments</Text>
          {payments.slice(0, 24).map((p) => (
            <TouchableOpacity
              key={p.id}
              disabled={p.txId == null}
              onPress={() => navigation.navigate('TransactionDetail', { transactionId: p.txId! })}
              className="flex-row justify-between py-[8px] border-b border-outline-variant"
            >
              <Text className="font-inter text-body-sm text-on-surface">{shortDate(p.dueDate)}{p.txId != null ? '  ›' : ''}</Text>
              <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(p.amount, bill?.currency ?? currency)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </KeyboardAwareScrollView>
  );
}

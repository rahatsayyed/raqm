import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import { addLoanEntry, getLoanEntries, removeLoanEntry } from '../../db/database';
import { isMoneyOut, summarizeLoans, type LoanEntry, type LoanKind, type PersonBalance } from '../../services/loanMath';
import { runExclusive } from '../../services/rescan';
import { isCreditType } from '../../services/txIntelligence';
import { useTxStore } from '../../store/txStore';
import { homeCurrency } from '../../utils/homeCurrency';
import { formatAmount } from '../../utils/format';
import { cn } from '../../utils/cn';

const KIND_LABEL: Record<LoanKind, string> = {
  lent: 'I lent',
  borrowed: 'I borrowed',
  received_back: 'They repaid',
  paid_back: 'I repaid',
};
const KINDS = Object.keys(KIND_LABEL) as LoanKind[];
const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';

const shortDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} className={cn('px-md py-[6px] rounded-full', on ? 'bg-primary' : 'bg-surface-variant')}>
      <Text className={cn('font-inter-medium text-annotation', on ? 'text-on-primary' : 'text-on-surface-variant')}>{label}</Text>
    </TouchableOpacity>
  );
}

export function LoansScreen({ navigation, route }: MainStackScreenProps<'Loans'>) {
  const txs = useTxStore((s) => s.txs);
  const refresh = useTxStore((s) => s.refresh);
  const linked = useMemo(
    () => (route.params?.txId != null ? txs.find((t) => t.id === route.params!.txId) ?? null : null),
    [txs, route.params?.txId],
  );
  const currency = linked?.currency ?? homeCurrency(txs);
  const kinds = linked ? KINDS.filter((k) => isMoneyOut(k) !== isCreditType(linked.type)) : KINDS;

  const [entries, setEntries] = useState<LoanEntry[]>([]);
  const [formOpen, setFormOpen] = useState(route.params?.txId != null);
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState(linked ? String(linked.amount) : '');
  const [kind, setKind] = useState<LoanKind>(kinds[0]);
  const [note, setNote] = useState('');
  const [cash, setCash] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const busyRef = useRef(false);

  const people = useMemo(() => summarizeLoans(entries), [entries]);
  const reload = useCallback(() => getLoanEntries().then(setEntries), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  /** One write at a time, so a double tap cannot record twice. */
  const guard = async (op: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await runExclusive(op);
      await reload();
      await refresh();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
    }
  };

  const handleSave = () => guard(async () => {
    await addLoanEntry({
      person,
      kind,
      amount: linked ? linked.amount : Number(amount),
      currency,
      date: linked ? linked.timestamp : Date.now(),
      note: note.trim() || null,
      txId: linked?.id ?? null,
      recordCash: cash,
    });
    setFormOpen(false);
    setPerson('');
    setAmount('');
    setNote('');
    setCash(false);
    if (linked) navigation.setParams({ txId: undefined });
  });

  const settle = (p: PersonBalance) => {
    const record = (recordCash: boolean) => guard(() => addLoanEntry({
      person: p.person,
      kind: p.balance > 0 ? 'received_back' : 'paid_back',
      amount: Math.abs(p.balance),
      currency: p.currency,
      date: Date.now(),
      note: 'Settle up',
      recordCash,
    }));
    Alert.alert(
      `Settle up with ${p.person}?`,
      `${formatAmount(Math.abs(p.balance), p.currency)} in full. If it came through your bank, use "Add to Loans" on that transaction instead.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Just mark', onPress: () => record(false) },
        { text: 'Paid in cash', onPress: () => record(true) },
      ],
    );
  };

  const handleRemove = (entry: LoanEntry) => {
    Alert.alert('Remove entry?', 'A linked bank transaction goes back into your totals.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => guard(() => removeLoanEntry(entry.id)) },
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
      <Text className="font-inter-bold text-headline-sm text-on-surface">Loans</Text>
      <Text className="font-inter text-supporting-text text-on-surface-variant">
        Money lent or borrowed stays out of spending and income. For a shared bill, use Split.
      </Text>

      {formOpen ? (
        <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm">
          {linked && (
            <Text className="font-inter-medium text-body-sm text-on-surface">
              {formatAmount(linked.amount, linked.currency)} · {linked.merchantDisplay ?? linked.merchant ?? linked.bankName} · {shortDate(linked.timestamp)}
            </Text>
          )}
          <View className="flex-row flex-wrap gap-xs">
            {kinds.map((k) => <Chip key={k} label={KIND_LABEL[k]} on={kind === k} onPress={() => setKind(k)} />)}
          </View>
          <TextInput className={INPUT} value={person} onChangeText={setPerson} placeholder="Person's name" placeholderTextColor={Colors.onSurfaceVariant} />
          {people.length > 0 && (
            <View className="flex-row flex-wrap gap-xs">
              {[...new Set(people.map((p) => p.person))].slice(0, 8).map((n) => (
                <Chip key={n} label={n} on={person === n} onPress={() => setPerson(n)} />
              ))}
            </View>
          )}
          {!linked && (
            <TextInput className={INPUT} value={amount} onChangeText={setAmount} placeholder="Amount" keyboardType="numeric" placeholderTextColor={Colors.onSurfaceVariant} />
          )}
          <TextInput className={INPUT} value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={Colors.onSurfaceVariant} />
          {!linked && (
            <View className="flex-row">
              <Chip label={cash ? '✓ Add to cash wallet' : 'Add to cash wallet'} on={cash} onPress={() => setCash((v) => !v)} />
            </View>
          )}
          <View className="flex-row gap-sm">
            <TouchableOpacity className="flex-1 bg-surface-variant rounded-lg py-[10px] items-center" onPress={() => setFormOpen(false)}>
              <Text className="font-inter-medium text-body-md text-on-surface">Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity className="flex-1 bg-primary rounded-lg py-[10px] items-center" onPress={handleSave}>
              <Text className="font-inter-medium text-body-md text-on-primary">Save</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity className="bg-surface-container-lowest border border-outline-variant rounded-lg py-[12px] items-center" onPress={() => setFormOpen(true)}>
          <Text className="font-inter-medium text-body-md text-primary">+ Add loan or repayment</Text>
        </TouchableOpacity>
      )}

      {people.length === 0 && (
        <Text className="font-inter text-body-md text-on-surface-variant text-center p-lg">Nothing lent or borrowed yet.</Text>
      )}
      {people.map((p) => (
        <View key={p.key} className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm">
          <TouchableOpacity className="flex-row items-center justify-between gap-sm" onPress={() => setExpanded(expanded === p.key ? null : p.key)}>
            <View className="flex-1">
              <Text className="font-inter-medium text-body-md text-on-surface" numberOfLines={1}>{p.person}</Text>
              <Text className="font-mono text-label-sm text-on-surface-variant">
                {p.balance === 0 ? 'Settled' : p.balance > 0 ? 'Owes you' : 'You owe'}
              </Text>
            </View>
            <Text className="font-mono-medium text-body-md text-on-surface">{formatAmount(Math.abs(p.balance), p.currency)}</Text>
          </TouchableOpacity>
          {expanded === p.key && p.entries.map((e) => (
            <View key={e.id} className="flex-row items-center justify-between gap-sm py-[8px] border-t border-outline-variant">
              <TouchableOpacity
                className="flex-1"
                disabled={e.txId == null}
                onPress={() => navigation.navigate('TransactionDetail', { transactionId: e.txId! })}
              >
                <Text className="font-inter text-body-sm text-on-surface">{KIND_LABEL[e.kind]}{e.note ? ` · ${e.note}` : ''}</Text>
                <Text className="font-mono text-label-sm text-on-surface-variant">{shortDate(e.date)}{e.txId != null ? '  ›' : ''}</Text>
              </TouchableOpacity>
              <Text className="font-mono-medium text-body-sm text-on-surface">{formatAmount(e.amount, e.currency)}</Text>
              <TouchableOpacity hitSlop={8} onPress={() => handleRemove(e)}>
                <Text className="font-inter text-label-sm text-error">Remove</Text>
              </TouchableOpacity>
            </View>
          ))}
          {p.balance !== 0 && (
            <TouchableOpacity className="py-[8px] items-center rounded-lg bg-surface-variant" onPress={() => settle(p)}>
              <Text className="font-inter-medium text-body-sm text-on-surface">Settle up</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </KeyboardAwareScrollView>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Switch, Alert } from 'react-native';
import { MainStackScreenProps } from '../../navigation/types';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { BackIcon } from '../../components/TabIcon';
import { Colors, Spacing } from '../../theme';
import {
  dismissFailedSms,
  getFailedSms,
  getNotificationSuggestions,
  hasTxNear,
  resolveNotificationSuggestion,
} from '../../db/database';
import { confirmSuggestion, type SuggestionChoice, type ConfirmResult } from '../../services/notificationProcessing';
import { confirmFailedSms, smsBankName } from '../../services/smsRules';
import { findAmount, guessDirection, type Direction } from '../../services/notificationText';
import { currencySymbol } from '../../utils/format';
import { cn } from '../../utils/cn';

const DIRECTIONS: { value: Direction; label: string }[] = [
  { value: 'expense', label: 'Money out' },
  { value: 'income', label: 'Money in' },
];

const INPUT_CLASS = 'bg-surface-container-lowest border border-border-subtle rounded-lg py-[10px] px-md';

/** One form for both sources: a notification suggestion or an unparsed SMS. */
interface Draft {
  source: string;
  body: string;
  currency: string;
  amount: number | null;
  direction: Direction;
  timestamp: number;
  confirm: (choice: SuggestionChoice) => Promise<ConfirmResult>;
  dismiss: () => Promise<unknown>;
}

async function loadDraft(params: MainStackScreenProps<'ConfirmPayment'>['route']['params']): Promise<Draft | null> {
  if ('failedSmsId' in params) {
    const sms = (await getFailedSms()).find((s) => s.id === params.failedSmsId);
    if (!sms) return null;
    const found = findAmount(sms.body);
    return {
      source: smsBankName(sms.sender),
      body: sms.body,
      currency: found?.currency ?? 'INR',
      amount: found?.amount ?? null,
      direction: guessDirection(sms.body),
      timestamp: sms.timestamp,
      confirm: (choice) => confirmFailedSms(sms, choice),
      dismiss: () => dismissFailedSms(sms.id),
    };
  }
  const s = (await getNotificationSuggestions()).find((n) => n.id === params.suggestionId);
  if (!s) return null;
  return {
    source: s.appName,
    body: s.body,
    currency: s.currency,
    amount: s.amount,
    direction: s.direction,
    timestamp: s.timestamp,
    confirm: (choice) => confirmSuggestion(s, choice),
    dismiss: () => resolveNotificationSuggestion(s.id),
  };
}

export function ConfirmPaymentScreen({ navigation, route }: MainStackScreenProps<'ConfirmPayment'>) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [direction, setDirection] = useState<Direction>('expense');
  const [remember, setRemember] = useState(false);
  const [possibleDuplicate, setPossibleDuplicate] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    (async () => {
      const found = await loadDraft(route.params);
      if (!found) return;
      setDraft(found);
      setAmount(found.amount != null ? String(found.amount) : '');
      setDirection(found.direction);
      if (found.amount != null) setPossibleDuplicate(await hasTxNear(found.amount, found.timestamp));
    })();
  }, [route.params]);

  const run = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await action();
    } catch {
      Alert.alert("Couldn't save", 'Please try again.');
    } finally {
      busy.current = false;
    }
  };

  const handleConfirm = () =>
    run(async () => {
      const value = Number(amount.replace(/,/g, ''));
      if (!draft) return;
      if (!Number.isFinite(value) || value <= 0) {
        Alert.alert('Check the amount', 'Enter an amount above zero.');
        return;
      }
      const result = await draft.confirm({ amount: value, merchant, direction, remember });
      if (result === 'duplicate') Alert.alert('Not added', 'This payment is already recorded, or its payee is hidden.');
      if (result === 'booked-not-learned') {
        Alert.alert('Added', 'Messages like this could not be learned, so the next one will still ask.');
      }
      navigation.goBack();
    });

  const handleDismiss = () =>
    run(async () => {
      await draft?.dismiss();
      navigation.goBack();
    });

  return (
    <View className="flex-1 bg-background p-container-margin">
      <View className="flex-row items-center justify-between mt-sm mb-md">
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8}>
          <BackIcon color={Colors.onSurface} size={22} />
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface flex-1 text-center">Confirm payment</Text>
        <View className="w-[22px]" />
      </View>

      {draft && (
        <KeyboardAwareScrollView
          enableOnAndroid
          extraScrollHeight={Spacing.lg}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="pb-[32px]"
        >
          <Text className="font-inter text-annotation text-on-surface-variant mb-xs">{draft.source}</Text>
          <Text className="font-inter text-body-standard text-on-surface mb-md">{draft.body}</Text>
          {possibleDuplicate && (
            <Text className="font-inter text-annotation text-error-muted mb-md">
              A transaction with this amount was recorded around the same time. Check before adding.
            </Text>
          )}

          <Text className="font-inter text-annotation text-on-surface-variant mb-xs">
            Amount ({currencySymbol(draft.currency)})
          </Text>
          <TextInput
            className={cn(INPUT_CLASS, 'font-mono text-body-standard text-on-surface mb-md')}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
          />

          <Text className="font-inter text-annotation text-on-surface-variant mb-xs">Paid to / from</Text>
          <TextInput
            className={cn(INPUT_CLASS, 'font-inter text-body-standard text-on-surface mb-md')}
            value={merchant}
            onChangeText={setMerchant}
            placeholder="Name as written in the message"
            placeholderTextColor={Colors.inkLabel}
          />

          <View className="flex-row gap-sm mb-md">
            {DIRECTIONS.map((d) => (
              <TouchableOpacity
                key={d.value}
                onPress={() => setDirection(d.value)}
                className={cn(
                  'flex-1 items-center py-[10px] rounded-lg border',
                  direction === d.value ? 'bg-primary border-primary' : 'border-outline-variant',
                )}
              >
                <Text
                  className={cn(
                    'font-inter-semibold text-annotation',
                    direction === d.value ? 'text-on-primary' : 'text-on-surface',
                  )}
                >
                  {d.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View className="flex-row items-center justify-between py-md">
            <Text className="font-inter text-body-standard text-on-surface flex-1 pr-sm">
              Add messages worded like this automatically
            </Text>
            <Switch
              value={remember}
              onValueChange={setRemember}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>

          <TouchableOpacity className="bg-primary rounded-lg py-[12px] items-center mt-sm" onPress={handleConfirm}>
            <Text className="font-inter-semibold text-annotation text-on-primary">ADD TRANSACTION</Text>
          </TouchableOpacity>
          <TouchableOpacity className="py-[12px] items-center" onPress={handleDismiss}>
            <Text className="font-inter-semibold text-annotation text-on-surface-variant">NOT A PAYMENT</Text>
          </TouchableOpacity>
        </KeyboardAwareScrollView>
      )}
    </View>
  );
}

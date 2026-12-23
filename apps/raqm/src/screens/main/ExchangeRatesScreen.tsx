import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert } from 'react-native';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { getFxRates, setFxRates } from '../../services/money';
import { fxKey, isForeign, type Rates } from '../../services/fx';
import { useTxStore } from '../../store/txStore';
import { homeCurrency } from '../../utils/homeCurrency';
import { currencySymbol } from '../../utils/format';
import { showToast } from '../../utils/toast';
import { Colors, Spacing } from '../../theme';
import type { MainStackScreenProps } from '../../navigation/types';

export function ExchangeRatesScreen({ navigation }: MainStackScreenProps<'ExchangeRates'>) {
  const txs = useTxStore((s) => s.txs);
  const home = homeCurrency(txs);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Rates>({});
  const saving = useRef(false);

  useEffect(() => {
    getFxRates().then((rates) => {
      setSaved(rates);
      setDrafts(Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, String(v)])));
    });
  }, []);

  const currencies = useMemo(
    () => [...new Set([...txs.filter((t) => isForeign(t, home)).map((t) => fxKey(t.currency)), ...Object.keys(saved)])].sort(),
    [txs, home, saved],
  );

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      const rates: Rates = {};
      for (const code of currencies) {
        const value = Number((drafts[code] ?? '').replace(/,/g, ''));
        if (Number.isFinite(value) && value > 0) rates[code] = value;
      }
      await setFxRates(rates);
      await useTxStore.getState().refresh();
      showToast('Rates saved');
      navigation.goBack();
    } catch (e) {
      Alert.alert('Could not save rates', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      saving.current = false;
    }
  };

  return (
    <KeyboardAwareScrollView
      className="flex-1 bg-background"
      contentContainerClassName="p-container-margin pb-[40px]"
      enableOnAndroid
      extraScrollHeight={Spacing.lg}
      keyboardShouldPersistTaps="handled"
    >
      <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="mt-md font-inter-bold text-headline-sm text-on-surface">Exchange rates</Text>
      <Text className="mb-md mt-sm font-inter text-supporting-text text-on-surface-variant">
        Raqm stays offline, so you set the rates. One rate applies to all past and new spends in that currency, unless the
        message itself states the value. Without a rate, amounts are listed apart from totals.
      </Text>
      {currencies.length === 0 ? (
        <Text className="font-inter text-body-sm text-on-surface-variant">No foreign currency transactions yet.</Text>
      ) : (
        <View className="gap-md">
          {currencies.map((code) => (
            <View key={code} className="flex-row items-center gap-sm">
              <Text className="w-[96px] font-mono text-numeric-sm text-on-surface">1 {code} =</Text>
              <TextInput
                value={drafts[code] ?? ''}
                onChangeText={(v) => setDrafts((d) => ({ ...d, [code]: v }))}
                keyboardType="decimal-pad"
                placeholder="Not set"
                placeholderTextColor={Colors.onSurfaceVariant}
                className="flex-1 rounded-xl border border-outline-variant px-3 py-2 font-mono text-numeric-sm text-on-surface"
              />
              <Text className="font-mono text-numeric-sm text-on-surface">{currencySymbol(home)}</Text>
            </View>
          ))}
          <TouchableOpacity onPress={save} className="mt-sm rounded-2xl bg-primary px-6 py-3">
            <Text className="text-center font-inter-semibold text-body-sm text-on-primary">Save</Text>
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAwareScrollView>
  );
}

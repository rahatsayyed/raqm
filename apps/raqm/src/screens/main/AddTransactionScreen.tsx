import React, { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Platform, View, Text, TextInput, TouchableOpacity } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import { useTxStore } from '../../store/txStore';
import { getCategories } from '../../db/database';
import type { Category } from '../../db/database';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { isCreditType } from '../../services/txIntelligence';
import { confirmNotDuplicate } from '../../utils/confirmDuplicate';
import { showToast } from '../../utils/toast';
import { attachReceipt, discardPickedPhoto, pickReceiptPhoto } from '../../services/receipts';
import { parseReceipt, toRows } from '../../services/receiptParse';
import { parseSharedText } from '../../services/shareParse';
import { recognizeText } from '../../../modules/sms-reader/src/SmsReaderModule';
import { AmountPad } from '../../components/NumberPad';

function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function AddTransactionScreen({ route, navigation }: MainStackScreenProps<'AddTransaction'>) {
  const addTx = useTxStore((s) => s.add);

  const [amount, setAmount] = useState('');
  const [padOpen, setPadOpen] = useState(true);
  const [type, setType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [merchant, setMerchant] = useState('');
  const [bankName, setBankName] = useState('Cash');
  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [subcategoryId, setSubcategoryId] = useState<number | undefined>(undefined);
  const [categoryLabel, setCategoryLabel] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const scanningRef = useRef(false);
  const receiptRef = useRef<string | null>(null);
  receiptRef.current = receipt;

  // Drops the temporary photo if the screen closes without saving it.
  useEffect(() => () => {
    if (receiptRef.current) discardPickedPhoto(receiptRef.current);
  }, []);

  const parsedAmount = parseFloat(amount);
  const canSave = !Number.isNaN(parsedAmount) && parsedAmount > 0 && bankName.trim().length > 0;

  const prefill = (found: { amount: number | null; merchant: string | null; timestamp: number | null; income?: boolean }) => {
    if (found.amount != null) {
      setAmount(String(found.amount));
      setType(found.income ? TransactionType.INCOME : TransactionType.EXPENSE);
      setPadOpen(false);
    }
    if (found.merchant) setMerchant(found.merchant);
    if (found.timestamp != null) setDate(new Date(found.timestamp));
  };

  const readPhoto = async (uri: string) => {
    if (receiptRef.current) discardPickedPhoto(receiptRef.current);
    setReceipt(uri);
    const found = parseReceipt(toRows(await recognizeText(uri)));
    prefill(found);
    showToast(found.amount != null ? 'Check the details before saving' : "Couldn't read the amount. Photo attached.");
  };

  // Content shared from another app only fills the form; saving stays a manual tap.
  useEffect(() => {
    const { sharedText, sharedImage, shareId } = route.params ?? {};
    if (shareId == null) return;
    navigation.setParams({ sharedText: undefined, sharedImage: undefined, shareId: undefined });
    if (sharedImage) {
      scanningRef.current = true;
      setScanning(true);
      readPhoto(sharedImage)
        .catch(() => showToast("Couldn't read the receipt. Photo attached."))
        .finally(() => {
          scanningRef.current = false;
          setScanning(false);
        });
    } else if (sharedText) {
      const found = parseSharedText(sharedText);
      prefill(found);
      setNotes(sharedText);
      showToast(found.amount != null ? 'Check the details before saving' : "Couldn't read an amount. Text added to notes.");
    }
  }, [route.params?.shareId]);

  const handleScan = async () => {
    if (scanningRef.current || saving) return;
    scanningRef.current = true;
    setScanning(true);
    try {
      const uri = await pickReceiptPhoto();
      if (uri) await readPhoto(uri);
    } catch {
      showToast("Couldn't read the receipt. Photo attached.");
    } finally {
      scanningRef.current = false;
      setScanning(false);
    }
  };

  const removeReceiptPhoto = () => {
    if (receipt) discardPickedPhoto(receipt);
    setReceipt(null);
  };

  const openCategoryPicker = () => {
    navigation.navigate('CategoryPicker', {
      returnTo: 'AddTransaction',
      direction: isCreditType(type) ? 'income' : 'expense',
    });
  };

  useEffect(() => {
    const pickedCategoryId = route.params?.pickedCategoryId;
    const pickedSubcategoryId = route.params?.pickedSubcategoryId;
    if (pickedCategoryId == null) return;

    setCategoryId(pickedCategoryId);
    setSubcategoryId(pickedSubcategoryId);
    getCategories().then((categories: Category[]) => {
      const cat = categories.find((c) => c.id === pickedCategoryId);
      setCategoryLabel(cat ? `${cat.emoji} ${cat.name}` : null);
    });
    navigation.setParams({ pickedCategoryId: undefined, pickedSubcategoryId: undefined });
  }, [route.params?.pickedCategoryId, route.params?.pickedSubcategoryId]);

  const addTag = () => {
    const trimmed = newTag.trim();
    if (!trimmed || tags.includes(trimmed)) {
      setNewTag('');
      return;
    }
    setTags([...tags, trimmed]);
    setNewTag('');
  };

  const removeTag = (tag: string) => setTags(tags.filter((t) => t !== tag));

  const handleSave = async () => {
    if (!canSave || saving || scanningRef.current) return;
    setSaving(true);
    try {
      if (!(await confirmNotDuplicate(parsedAmount, type, date.getTime()))) {
        navigation.goBack();
        return;
      }
      const id = await addTx({
        amount: parsedAmount,
        type,
        merchant: merchant.trim() || null,
        bankName: bankName.trim(),
        timestamp: date.getTime(),
        categoryId,
        subcategoryId: subcategoryId ?? null,
        notes: notes.trim() || null,
        tags,
        isManual: true,
      });
      if (receipt) await attachReceipt(id, receipt).catch(() => showToast('Saved, but the receipt photo could not be stored'));
      navigation.goBack();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-brand-canvas">
      <View className="flex-row items-center justify-between px-container-margin pt-sm pb-md">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text className="font-inter text-body-md text-brand-green w-[70px]">✕ Close</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-title-lg text-brand-ink">Add Transaction</Text>
        <View className="w-[60px]" />
      </View>

      <KeyboardAwareScrollView enableOnAndroid extraScrollHeight={Spacing.lg} keyboardShouldPersistTaps="handled" contentContainerClassName="px-container-margin pb-[48px]" showsVerticalScrollIndicator={false}>
        {Platform.OS === 'android' && (
          <TouchableOpacity
            className={`items-center py-[12px] rounded-xl border border-brand-green bg-brand-green-soft ${scanning ? 'opacity-40' : ''}`}
            onPress={handleScan}
            disabled={scanning || saving}
          >
            <Text className="font-inter-medium text-body-md text-brand-green">{scanning ? 'Reading receipt…' : 'Scan receipt'}</Text>
          </TouchableOpacity>
        )}
        {receipt && (
          <View className="flex-row items-center gap-md mt-md">
            <Image source={{ uri: receipt }} className="w-[64px] h-[64px] rounded-md bg-brand-sunken" resizeMethod="resize" />
            <Text className="flex-1 font-inter text-body-sm text-brand-muted">Receipt attached</Text>
            <TouchableOpacity onPress={removeReceiptPhoto} hitSlop={8}>
              <Text className="font-inter text-body-sm text-brand-muted">Remove</Text>
            </TouchableOpacity>
          </View>
        )}

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Amount</Text>
        <AmountPad
          value={amount}
          active={padOpen}
          onPress={() => {
            Keyboard.dismiss();
            setPadOpen(true);
          }}
          onChange={setAmount}
          className="bg-brand-surface border-brand-line"
          keyClassName="bg-brand-surface border-brand-line"
          textClassName="text-brand-ink"
        />

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Type</Text>
        <View className="flex-row gap-sm">
          <TouchableOpacity
            className={`flex-1 items-center py-[12px] rounded-lg border ${
              type === TransactionType.EXPENSE
                ? 'bg-brand-green-soft border-brand-green'
                : 'bg-brand-surface border-brand-line'
            }`}
            onPress={() => setType(TransactionType.EXPENSE)}
          >
            <Text
              className={`text-body-sm ${
                type === TransactionType.EXPENSE
                  ? 'font-inter-medium text-brand-green'
                  : 'font-inter text-brand-muted'
              }`}
            >
              Expense
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            className={`flex-1 items-center py-[12px] rounded-lg border ${
              type === TransactionType.INCOME
                ? 'bg-brand-green-soft border-brand-green'
                : 'bg-brand-surface border-brand-line'
            }`}
            onPress={() => setType(TransactionType.INCOME)}
          >
            <Text
              className={`text-body-sm ${
                type === TransactionType.INCOME
                  ? 'font-inter-medium text-brand-green'
                  : 'font-inter text-brand-muted'
              }`}
            >
              Income
            </Text>
          </TouchableOpacity>
        </View>

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Merchant</Text>
        <TextInput
          className="font-inter text-body-md text-brand-ink bg-brand-surface rounded-xl border border-brand-line px-md py-[12px]"
          placeholder="e.g. Blue Tokai Coffee"
          placeholderTextColor={Colors.brandSubtle}
          value={merchant}
          onFocus={() => setPadOpen(false)}
          onChangeText={setMerchant}
        />

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Account / Bank</Text>
        <TextInput
          className="font-inter text-body-md text-brand-ink bg-brand-surface rounded-xl border border-brand-line px-md py-[12px]"
          placeholder="e.g. Cash, HDFC"
          placeholderTextColor={Colors.brandSubtle}
          value={bankName}
          onFocus={() => setPadOpen(false)}
          onChangeText={setBankName}
        />

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Date</Text>
        <TouchableOpacity
          className="bg-brand-surface rounded-xl border border-brand-line px-md py-[12px]"
          onPress={() => setShowDatePicker(true)}
        >
          <Text className="font-inter text-body-md text-brand-ink">{fmtDate(date.getTime())}</Text>
        </TouchableOpacity>
        {showDatePicker && (
          <DateTimePicker
            value={date}
            mode="date"
            display="default"
            maximumDate={new Date()}
            onChange={(_event, selected) => {
              setShowDatePicker(false);
              if (selected) setDate(selected);
            }}
          />
        )}

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Category</Text>
        <TouchableOpacity
          className="flex-row items-center justify-between bg-brand-surface rounded-xl border border-brand-line px-md py-[12px]"
          onPress={openCategoryPicker}
        >
          <Text className="font-inter text-body-md text-brand-ink">{categoryLabel ?? 'Choose a category'}</Text>
          <Text className="font-inter text-body-md text-brand-muted">›</Text>
        </TouchableOpacity>

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Notes</Text>
        <TextInput
          className="font-inter text-body-md text-brand-ink bg-brand-surface rounded-xl border border-brand-line px-md py-[12px] min-h-[72px]"
          style={{ textAlignVertical: 'top' }}
          placeholder="Optional note…"
          placeholderTextColor={Colors.brandSubtle}
          value={notes}
          onFocus={() => setPadOpen(false)}
          onChangeText={setNotes}
          multiline
        />

        <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">Tags</Text>
        <View className="flex-row flex-wrap gap-sm">
          {tags.map((tag) => (
            <View key={tag} className="flex-row items-center gap-[6px] bg-brand-sunken rounded-full px-sm py-[6px]">
              <Text className="font-mono text-label-sm text-brand-muted tracking-[0]">{tag}</Text>
              <TouchableOpacity onPress={() => removeTag(tag)}>
                <Text className="font-mono text-label-sm text-brand-muted tracking-[0]">✕</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
        <View className="flex-row gap-sm mt-sm">
          <TextInput
            className="flex-1 font-inter text-body-md text-brand-ink bg-brand-surface rounded-lg border border-brand-line px-md py-[8px]"
            placeholder="Add tag…"
            placeholderTextColor={Colors.brandSubtle}
            value={newTag}
          onFocus={() => setPadOpen(false)}
            onChangeText={setNewTag}
            onSubmitEditing={addTag}
            autoCapitalize="none"
          />
          <TouchableOpacity onPress={addTag} className="px-md items-center justify-center bg-brand-green rounded-lg">
            <Text className="font-inter-medium text-body-sm text-white">Add</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          className={`mt-xl py-md items-center bg-brand-green rounded-xl ${!canSave || saving || scanning ? 'opacity-40' : ''}`}
          onPress={handleSave}
          disabled={!canSave || saving || scanning}
        >
          <Text className="font-inter-medium text-body-md text-white">Save transaction</Text>
        </TouchableOpacity>
      </KeyboardAwareScrollView>
    </View>
  );
}

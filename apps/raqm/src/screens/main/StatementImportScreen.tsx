import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, FlatList } from 'react-native';
import { File } from 'expo-file-system';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { guessMapping, mapCsvRows, readCsvTable, type CsvField, type CsvMapping, type CsvTable } from '../../services/csvImport';
import { extractPdfLines, PdfPasswordError } from '../../services/imports/pdfText';
import { parseBankPdf } from '../../services/imports/bankPdf';
import type { ImportRow } from '../../services/imports/statementCore';
import { importStatementRows, previewStatementImport } from '../../db/database';
import { runPostImportDetection } from '../../services/rescan';
import { useTxStore } from '../../store/txStore';
import { formatAmount } from '../../utils/format';
import { isCreditType } from '../../services/txIntelligenceCore';
import { cn } from '../../utils/cn';
import { Colors, Spacing } from '../../theme';
import type { MainStackScreenProps } from '../../navigation/types';

const FIELDS: [CsvField, string][] = [
  ['date', 'Date'], ['merchant', 'Description'], ['amount', 'Amount'], ['debit', 'Debit'], ['credit', 'Credit'],
  ['type', 'Dr / Cr'], ['reference', 'Reference'], ['category', 'Category'], ['notes', 'Notes'], ['currency', 'Currency'],
];

type Step = 'pick' | 'password' | 'map' | 'preview';

interface PreviewItem {
  row: ImportRow;
  duplicate: boolean;
}

const PreviewRow = React.memo(function PreviewRow(props: {
  date: number; merchant: string | null; amount: number; credit: boolean; currency: string | null; duplicate: boolean;
}) {
  return (
    <View className={cn('flex-row justify-between gap-sm border-b border-outline-variant py-sm', props.duplicate && 'opacity-40')}>
      <View className="flex-1">
        <Text className="font-inter text-body-sm text-on-surface" numberOfLines={1}>{props.merchant ?? 'No description'}</Text>
        <Text className="font-inter text-supporting-text text-on-surface-variant">
          {new Date(props.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          {props.duplicate ? ' · already added' : ''}
        </Text>
      </View>
      <Text className="font-mono text-label-sm text-on-surface">
        {props.credit ? '+' : '−'}{formatAmount(props.amount, props.currency)}
      </Text>
    </View>
  );
});

const renderItem = ({ item }: { item: PreviewItem }) => (
  <PreviewRow
    date={item.row.timestamp}
    merchant={item.row.merchant}
    amount={item.row.amount}
    credit={isCreditType(item.row.type)}
    currency={item.row.currency}
    duplicate={item.duplicate}
  />
);
const keyExtractor = (_: PreviewItem, index: number) => String(index);

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      className={cn('rounded-full border px-3 py-1', selected ? 'border-primary bg-primary' : 'border-outline-variant')}
    >
      <Text className={cn('font-inter text-supporting-text', selected ? 'text-on-primary' : 'text-on-surface')}>{label}</Text>
    </TouchableOpacity>
  );
}

function Button({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity disabled={disabled} onPress={onPress} className={cn('mt-md rounded-2xl bg-primary px-6 py-3', disabled && 'opacity-50')}>
      <Text className="text-center font-inter-semibold text-body-sm text-on-primary">{label}</Text>
    </TouchableOpacity>
  );
}

const inputClass = 'rounded-xl border border-outline-variant px-3 py-2 font-inter text-body-sm text-on-surface';

export function StatementImportScreen({ navigation }: MainStackScreenProps<'StatementImport'>) {
  const [step, setStep] = useState<Step>('pick');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const pdf = useRef<Uint8Array | null>(null);
  const [password, setPassword] = useState('');
  const [table, setTable] = useState<CsvTable>({ headers: [], body: [] });
  const [mapping, setMapping] = useState<CsvMapping>({});
  const [monthFirst, setMonthFirst] = useState(false);
  const [positiveIsExpense, setPositiveIsExpense] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [accountLast4, setAccountLast4] = useState('');
  const [preview, setPreview] = useState<PreviewItem[]>([]);
  const [skipped, setSkipped] = useState(0);

  // A ref blocks a double tap before the state update lands
  const run = useCallback(async (op: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await op();
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const showPreview = async (rows: ImportRow[], skippedRows: number) => {
    if (rows.length === 0) {
      Alert.alert('Nothing to import', 'No rows with a readable date and amount were found.');
      return;
    }
    const duplicates = await previewStatementImport(rows);
    setPreview(rows.map((row, i) => ({ row, duplicate: duplicates[i] })));
    setSkipped(skippedRows);
    setStep('preview');
  };

  const readPdf = async (secret?: string) => {
    try {
      const result = parseBankPdf(await extractPdfLines(pdf.current as Uint8Array, secret));
      if (!result) {
        Alert.alert('Not supported', 'Only ICICI and PhonePe PDF statements can be read. Export a CSV from your bank instead.');
        return;
      }
      await showPreview(result.rows, result.skipped);
    } catch (e) {
      if (!(e instanceof PdfPasswordError)) throw e;
      setStep('password');
      if (e.incorrect) Alert.alert('Wrong password', 'Check the password and try again.');
    }
  };

  const pickFile = () => run(async () => {
    const pick = await File.pickFileAsync({
      mimeTypes: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain', 'application/pdf'],
    });
    if (pick.canceled || !pick.result) return;
    const bytes = await pick.result.bytes();
    const magic = String.fromCharCode(...bytes.slice(0, 4));
    if (magic === '%PDF') {
      pdf.current = bytes;
      await readPdf();
      return;
    }
    // Zip and OLE headers are Excel workbooks
    if (magic.startsWith('PK') || bytes[0] === 0xd0) {
      Alert.alert('Excel not supported', 'Save the sheet as CSV and pick that file.');
      return;
    }
    const next = readCsvTable(await pick.result.text());
    setTable(next);
    setMapping(guessMapping(next.headers));
    setStep('map');
  });

  const previewCsv = () => run(async () => {
    const { rows, skipped: bad } = mapCsvRows(table.body, {
      mapping, monthFirst, positiveIsExpense, accountName,
      accountLast4: accountLast4.length === 4 ? accountLast4 : null,
    });
    await showPreview(rows, bad);
  });

  const confirm = () => run(async () => {
    const { inserted, duplicates, hidden } = await importStatementRows(preview.map((p) => p.row));
    await useTxStore.getState().refresh();
    if (inserted > 0) void runPostImportDetection();
    Alert.alert(
      'Import complete',
      `${inserted} added, ${duplicates} already present${hidden > 0 ? `, ${hidden} hidden by your rules` : ''}.`,
    );
    navigation.goBack();
  });

  const fresh = useMemo(() => preview.filter((p) => !p.duplicate).length, [preview]);

  const header = (title: string) => (
    <View>
      <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="mb-md mt-md font-inter-bold text-headline-sm text-on-surface">{title}</Text>
    </View>
  );

  if (step === 'preview') {
    return (
      <View className="flex-1 bg-background p-container-margin">
        {header('Review import')}
        <Text className="mb-sm font-inter text-supporting-text text-on-surface-variant">
          {fresh} new, {preview.length - fresh} already added{skipped > 0 ? `, ${skipped} unreadable` : ''}. Check dates and +/− before importing.
        </Text>
        <FlatList data={preview} renderItem={renderItem} keyExtractor={keyExtractor} className="flex-1" />
        <Button label={fresh > 0 ? `Import ${fresh}` : 'Nothing new'} disabled={busy || fresh === 0} onPress={confirm} />
      </View>
    );
  }

  return (
    <KeyboardAwareScrollView
      className="flex-1 bg-background"
      contentContainerClassName="p-container-margin pb-[40px]"
      enableOnAndroid
      extraScrollHeight={Spacing.lg}
      keyboardShouldPersistTaps="handled"
    >
      {header('Bank statement')}
      {step === 'pick' && (
        <View>
          <Text className="font-inter text-supporting-text text-on-surface-variant">
            CSV from any bank, or an ICICI or PhonePe PDF statement. PDF reading is new, so check the preview.
          </Text>
          <Button label={busy ? 'Reading file…' : 'Choose file'} disabled={busy} onPress={pickFile} />
        </View>
      )}
      {step === 'password' && (
        <View>
          <Text className="mb-sm font-inter text-supporting-text text-on-surface-variant">
            This PDF is locked. The password is only used on this phone and is not saved.
          </Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            placeholder="PDF password"
            placeholderTextColor={Colors.onSurfaceVariant}
            className={inputClass}
          />
          <Button label={busy ? 'Opening…' : 'Open'} disabled={busy || !password} onPress={() => run(() => readPdf(password))} />
        </View>
      )}
      {step === 'map' && (
        <View className="gap-md">
          <Text className="font-inter text-supporting-text text-on-surface-variant">
            {table.body.length} rows. Match your columns; pick a selected one again to clear it.
          </Text>
          {FIELDS.map(([field, label]) => (
            <View key={field} className="gap-[6px]">
              <Text className="font-inter-semibold text-body-sm text-on-surface">{label}</Text>
              <View className="flex-row flex-wrap gap-[6px]">
                {table.headers.map((name, i) => (
                  <Chip
                    key={i}
                    label={name.trim() || `Column ${i + 1}`}
                    selected={mapping[field] === i}
                    onPress={() => setMapping((m) => ({ ...m, [field]: m[field] === i ? undefined : i }))}
                  />
                ))}
              </View>
            </View>
          ))}
          <View className="flex-row flex-wrap gap-[6px]">
            <Chip label="Day/Month" selected={!monthFirst} onPress={() => setMonthFirst(false)} />
            <Chip label="Month/Day" selected={monthFirst} onPress={() => setMonthFirst(true)} />
          </View>
          {mapping.amount != null && (
            <View className="flex-row flex-wrap gap-[6px]">
              <Chip label="Minus = spent" selected={!positiveIsExpense} onPress={() => setPositiveIsExpense(false)} />
              <Chip label="Plus = spent" selected={positiveIsExpense} onPress={() => setPositiveIsExpense(true)} />
            </View>
          )}
          <TextInput
            value={accountName}
            onChangeText={setAccountName}
            placeholder="Bank name (e.g. HDFC Bank)"
            placeholderTextColor={Colors.onSurfaceVariant}
            className={inputClass}
          />
          <TextInput
            value={accountLast4}
            onChangeText={(v) => setAccountLast4(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            placeholder="Account last 4 digits (optional)"
            placeholderTextColor={Colors.onSurfaceVariant}
            className={inputClass}
          />
          <Button
            label="Preview"
            disabled={busy || mapping.date == null || (mapping.amount == null && mapping.debit == null && mapping.credit == null)}
            onPress={previewCsv}
          />
        </View>
      )}
    </KeyboardAwareScrollView>
  );
}

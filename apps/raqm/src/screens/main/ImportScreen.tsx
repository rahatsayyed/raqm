import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { File } from 'expo-file-system';
import { TransactionType } from '@rahatsayyed/bank-sms-parser';
import { parseImportCsv } from '../../services/csvImport';
import { runPostImportDetection } from '../../services/rescan';
import { insertCsvRows } from '../../db/database';
import { useTxStore } from '../../store/txStore';
import { MainStackScreenProps } from '../../navigation/types';

interface SourceOption {
  key: 'axio' | 'csv' | 'pennywise' | 'bank-pdf' | 'gpay-pdf';
  title: string;
  subtitle: string;
  enabled: boolean;
}

const SOURCES: SourceOption[] = [
  { key: 'axio', title: 'Axio CSV', subtitle: 'Import categories, notes, and tags from an Axio expense report', enabled: true },
  { key: 'gpay-pdf', title: 'Google Pay (PDF)', subtitle: 'Import transactions and full merchant names from a Google Pay statement', enabled: true },
  { key: 'csv', title: 'Other CSV', subtitle: 'Any file with date and amount (or debit/credit) columns', enabled: true },
  { key: 'pennywise', title: 'Pennywise', subtitle: 'Coming soon', enabled: false },
  { key: 'bank-pdf', title: 'Bank statement (PDF)', subtitle: 'Coming soon', enabled: false },
];

export function ImportScreen({ navigation }: MainStackScreenProps<'Import'>) {
  const [importing, setImporting] = useState(false);
  const busy = useRef(false);

  const handleImportCsv = async () => {
    // A ref blocks a double tap before the state update lands
    if (busy.current) return;
    busy.current = true;
    try {
      const pick = await File.pickFileAsync({
        mimeTypes: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain'],
      });
      if (pick.canceled || !pick.result) return;


      const text = await pick.result.text();
      const { rows, skipped } = parseImportCsv(text);
      if (rows.length === 0) {
        Alert.alert('Nothing to import', 'No rows with a recognizable date and amount were found in that file.');
        return;
      }

      // Shown so a file with unsigned amounts is caught before it lands as income
      const expenses = rows.filter((r) => r.type === TransactionType.EXPENSE).length;
      Alert.alert(
        'Import CSV',
        `Found ${rows.length} transaction${rows.length === 1 ? '' : 's'}: ${expenses} expense, ${rows.length - expenses} income` +
          (skipped > 0 ? ` (${skipped} row${skipped === 1 ? '' : 's'} skipped — missing date/amount).` : '.'),
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Import',
            onPress: async () => {
              if (busy.current) return;
              busy.current = true;
              setImporting(true);
              try {
                const { inserted, duplicates } = await insertCsvRows(rows);
                await useTxStore.getState().refresh();
                if (inserted > 0) void runPostImportDetection();
                Alert.alert(
                  'Import complete',
                  `${inserted} transaction${inserted === 1 ? '' : 's'} added` +
                    (duplicates > 0 ? `, ${duplicates} already present (skipped).` : '.'),
                );
              } catch (e) {
                Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
              } finally {
                busy.current = false;
                setImporting(false);
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      busy.current = false;
    }
  };

  return (
    <View className="flex-1 bg-background p-container-margin">
      <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="font-inter-bold text-headline-sm text-on-surface mt-md">Import</Text>
      <Text className="font-inter text-supporting-text text-on-surface-variant mt-sm mb-md">
        Bring in transactions from another app or a statement export.
      </Text>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        {SOURCES.map((source) => (
          <TouchableOpacity
            key={source.key}
            disabled={!source.enabled || importing}
            onPress={
              source.key === 'axio'
                ? () => navigation.navigate('AxioImport')
                : source.key === 'gpay-pdf'
                  ? () => navigation.navigate('GPayPdfImport')
                  : source.key === 'csv'
                    ? handleImportCsv
                    : undefined
            }
            className={`mb-3 rounded-2xl border border-outline-variant bg-surface-container-high p-4 ${
              source.enabled ? '' : 'opacity-50'
            }`}
          >
            <Text className="font-inter-semibold text-body-sm text-on-surface">{source.title}</Text>
            <Text className="mt-1 font-inter text-supporting-text text-on-surface-variant">{source.key === 'csv' && importing ? 'Importing…' : source.subtitle}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

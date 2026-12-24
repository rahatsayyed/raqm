import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Alert, ScrollView } from 'react-native';
import { File } from 'expo-file-system';
import { MainStackScreenProps } from '../../navigation/types';
import { parseAxioCsv } from '../../services/imports/axioCsv';
import { buildReconciliationPlan, computeConflict, resolveCategoryId, type ReconciliationPlan } from '../../services/imports/reconcile';
import {
  getReconciliationCandidates,
  getCategories,
  getSubcategories,
  applyImportReconciliation,
  type Category,
  type Subcategory,
} from '../../db/database';
import { useTxStore } from '../../store/txStore';
import { runPostImportDetection } from '../../services/rescan';

type Step = 'idle' | 'categories' | 'preview' | 'importing';
type Override = { categoryId: number | null; subcategoryId: number | null };

function resolvePlanWithOverrides(basePlan: ReconciliationPlan, overrides: Record<string, Override>): ReconciliationPlan {
  return {
    ...basePlan,
    updates: basePlan.updates.map((u) => {
      const o = u.categoryRaw ? overrides[u.categoryRaw] : undefined;
      if (!o) return u;
      return {
        ...u,
        ...o,
        conflict: computeConflict(u.existingCategoryId, u.existingNotes, u.existingTags, o.categoryId, u.notes, u.tags),
      };
    }),
    inserts: basePlan.inserts.map((ins) => {
      const o = ins.categoryRaw ? overrides[ins.categoryRaw] : undefined;
      return o ? { ...ins, ...o } : ins;
    }),
  };
}

export function AxioImportScreen({ navigation, route }: MainStackScreenProps<'AxioImport'>) {
  const [step, setStep] = useState<Step>('idle');
  const [plan, setPlan] = useState<ReconciliationPlan | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, Override>>({});
  const [categoryCounts, setCategoryCounts] = useState<[string, number][]>([]);
  const [subcategories, setSubcategories] = useState<Record<number, Subcategory[]>>({});
  const [conflictPolicy, setConflictPolicy] = useState<'overwrite' | 'skip'>('skip');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const { pickedKey, pickedCategoryId, pickedSubcategoryId } = route.params ?? {};
    if (!pickedKey || pickedCategoryId == null) return;
    // Reload first so a category added in the picker has a label
    Promise.all([getCategories(), getSubcategories(pickedCategoryId)]).then(([cats, subs]) => {
      setCategories(cats);
      setSubcategories((prev) => ({ ...prev, [pickedCategoryId]: subs }));
      setCategoryOverrides((prev) => ({
        ...prev,
        [pickedKey]: { categoryId: pickedCategoryId, subcategoryId: pickedSubcategoryId ?? null },
      }));
    });
  }, [route.params]);

  const categoryLabel = (choice: Override): string => {
    const category = categories.find((c) => c.id === choice.categoryId);
    if (!category) return 'Select category';
    const sub = subcategories[category.id]?.find((s) => s.id === choice.subcategoryId);
    return `${category.emoji} ${category.name}${sub ? ` › ${sub.name}` : ''}`;
  };

  const handlePickFile = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const pick = await File.pickFileAsync({
        mimeTypes: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain'],
      });
      if (pick.canceled || !pick.result) return;

      const text = await pick.result.text();
      const { rows, skipped } = parseAxioCsv(text);
      if (rows.length === 0) {
        Alert.alert('Nothing to import', 'No Axio transaction rows were found in that file.');
        return;
      }

      const [candidates, cats] = await Promise.all([getReconciliationCandidates(), getCategories()]);
      const builtPlan = buildReconciliationPlan(rows, candidates, cats);
      const finalPlan: ReconciliationPlan = { ...builtPlan, skippedRows: skipped };
      setPlan(finalPlan);
      setCategories(cats);
      const counts = new Map<string, number>();
      for (const row of rows) {
        if (row.categoryRaw) counts.set(row.categoryRaw, (counts.get(row.categoryRaw) ?? 0) + 1);
      }
      setCategoryCounts([...counts].sort((a, b) => b[1] - a[1]));
      setCategoryOverrides({});
      setStep(counts.size > 0 ? 'categories' : 'preview');
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'idle') {
    return (
      <View className="flex-1 bg-background p-container-margin">
        <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
          <Text className="font-inter text-body-md text-primary">← Back</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface mt-md">Axio import</Text>
        <Text className="font-inter text-supporting-text text-on-surface-variant mt-sm mb-md">
          Pick an Axio expense report CSV to match against your existing transactions.
        </Text>

        <View className="flex-1 items-center justify-center">
          <TouchableOpacity
            disabled={busy}
            onPress={handlePickFile}
            className={`rounded-2xl bg-surface-container-high border border-outline-variant px-6 py-3 ${
              busy ? 'opacity-50' : ''
            }`}
          >
            <Text className="font-inter-semibold text-body-sm text-on-surface">
              {busy ? 'Reading file…' : 'Choose file'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (step === 'categories' && plan) {
    return (
      <View className="flex-1 bg-background p-container-margin">
        <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
          <Text className="font-inter text-body-md text-primary">← Back</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface mt-md">Match categories</Text>
        <Text className="font-inter text-supporting-text text-on-surface-variant mt-sm mb-md">
          Check where each Axio category goes. Tap one to change it or to pick a sub-category.
        </Text>

        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
          {categoryCounts.map(([rawName, count]) => {
            const choice = categoryOverrides[rawName] ?? {
              categoryId: resolveCategoryId(rawName, categories),
              subcategoryId: null,
            };
            return (
              <View key={rawName} className="mb-4">
                <Text className="mb-2 font-inter-semibold text-body-sm text-on-surface">
                  {rawName} · {count}
                </Text>
                <View className="flex-row items-center gap-2">
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Category for ${rawName}: ${categoryLabel(choice)}`}
                    onPress={() => navigation.navigate('CategoryPicker', { returnTo: 'AxioImport', pickKey: rawName })}
                    className="flex-1 flex-row items-center justify-between rounded-lg border border-outline-variant px-3 py-3"
                  >
                    <Text className="font-inter text-body-sm text-on-surface">{categoryLabel(choice)}</Text>
                    <Text className="font-inter text-body-sm text-on-surface-variant">▾</Text>
                  </TouchableOpacity>
                  {choice.categoryId !== null && (
                    <TouchableOpacity
                      accessibilityLabel={`Leave ${rawName} blank`}
                      hitSlop={8}
                      onPress={() =>
                        setCategoryOverrides((prev) => ({ ...prev, [rawName]: { categoryId: null, subcategoryId: null } }))
                      }
                    >
                      <Text className="font-inter text-body-md text-on-surface-variant px-1">✕</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>
        <TouchableOpacity onPress={() => setStep('preview')} className="mt-2 rounded-2xl bg-primary px-6 py-3">
          <Text className="text-center font-inter-semibold text-body-sm text-on-primary">Continue</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (step === 'preview' && plan) {
    const resolved = resolvePlanWithOverrides(plan, categoryOverrides);
    const conflictCount = resolved.updates.filter((u) => u.conflict).length;
    const cleanUpdateCount = resolved.updates.length - conflictCount;

    const handleConfirm = async () => {
      if (busy) return;
      setBusy(true);
      setStep('importing');
      try {
        const { updated, inserted } = await applyImportReconciliation({
          updates: resolved.updates,
          inserts: resolved.inserts,
          conflictPolicy,
        });
        await useTxStore.getState().refresh();
        if (inserted > 0) void runPostImportDetection();
        Alert.alert(
          'Import complete',
          `${updated} transaction${updated === 1 ? '' : 's'} updated, ${inserted} new transaction${inserted === 1 ? '' : 's'} added.`,
        );
        navigation.goBack();
      } catch (e) {
        Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
        setStep('preview');
      } finally {
        setBusy(false);
      }
    };

    return (
      <View className="flex-1 bg-background p-container-margin">
        <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
          <Text className="font-inter text-body-md text-primary">← Back</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface mt-md">Review import</Text>
        <Text className="font-inter text-supporting-text text-on-surface-variant mt-sm mb-md">
          Confirm what will change before importing.
        </Text>

        <View className="flex-1">
          <Text className="mb-2 font-inter text-body-sm text-on-surface">
            {cleanUpdateCount} transaction{cleanUpdateCount === 1 ? '' : 's'} will be updated
          </Text>
          <Text className="mb-2 font-inter text-body-sm text-on-surface">
            {resolved.inserts.length} new transaction{resolved.inserts.length === 1 ? '' : 's'} will be created
          </Text>
          {resolved.skippedRows > 0 && (
            <Text className="mb-2 font-inter text-supporting-text text-on-surface-variant">
              {resolved.skippedRows} row{resolved.skippedRows === 1 ? '' : 's'} skipped (unparseable)
            </Text>
          )}
          {conflictCount > 0 && (
            <View className="mt-2">
              <Text className="mb-2 font-inter text-body-sm text-on-surface">
                {conflictCount} of those already have a category, note, or tags set. What should happen to them?
              </Text>
              <View className="flex-row gap-2">
                <TouchableOpacity
                  onPress={() => setConflictPolicy('overwrite')}
                  className={`rounded-lg border px-3 py-2 ${
                    conflictPolicy === 'overwrite' ? 'border-primary bg-primary/10' : 'border-outline-variant'
                  }`}
                >
                  <Text className="font-inter text-caption text-on-surface">Overwrite</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setConflictPolicy('skip')}
                  className={`rounded-lg border px-3 py-2 ${
                    conflictPolicy === 'skip' ? 'border-primary bg-primary/10' : 'border-outline-variant'
                  }`}
                >
                  <Text className="font-inter text-caption text-on-surface">Skip conflicts</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          <TouchableOpacity
            disabled={busy}
            onPress={handleConfirm}
            className={`mt-6 rounded-2xl bg-primary px-6 py-3 ${busy ? 'opacity-50' : ''}`}
          >
            <Text className="text-center font-inter-semibold text-body-sm text-on-primary">Import</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (step === 'importing') {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="font-inter text-supporting-text text-on-surface-variant">Importing…</Text>
      </View>
    );
  }

  return null;
}

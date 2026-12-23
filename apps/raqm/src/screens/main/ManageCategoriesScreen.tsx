import React, { useCallback, useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { MainStackScreenProps } from '../../navigation/types';
import {
  countCategoryTxs, deleteCategory, getCategories, renameCategory, reorderCategories, setCategoryHidden,
  type Category,
} from '../../db/database';
import { useTxStore } from '../../store/txStore';
import { ReorderList } from '../../components/ReorderList';
import { FilterSheet } from '../../components/FilterSheet';
import { EditFieldSheet } from '../../components/EditFieldSheet';
import { showToast } from '../../utils/toast';

type Sheet = 'actions' | 'rename' | 'replace' | null;

export function ManageCategoriesScreen({ navigation }: MainStackScreenProps<'ManageCategories'>) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [selected, setSelected] = useState<Category | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const busy = useRef(false);

  const reload = useCallback(async () => setCategories(await getCategories()), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const run = async (op: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await op();
      await reload();
    } catch (e) {
      Alert.alert('Could not update category', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      busy.current = false;
    }
  };

  const confirmDelete = async (category: Category, replacementId: number | null) => {
    const count = await countCategoryTxs(category.id);
    const target = categories.find((c) => c.id === replacementId)?.name ?? 'Uncategorized';
    Alert.alert(
      `Delete ${category.name}?`,
      `${count} transaction${count === 1 ? '' : 's'} will move to ${target}. Its budget and sub-categories are removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => run(async () => {
            await deleteCategory(category.id, replacementId);
            await useTxStore.getState().refresh();
            showToast('Category deleted');
          }),
        },
      ],
    );
  };

  const actions = selected
    ? [
        { value: 'rename', label: 'Rename' },
        { value: 'hide', label: selected.hidden ? 'Show in pickers' : 'Hide from pickers' },
        ...(selected.isCustom ? [{ value: 'delete', label: 'Delete' }] : []),
      ]
    : [];

  return (
    <View className="flex-1 bg-background p-container-margin">
      <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="font-inter-bold text-headline-sm text-on-surface mt-md">Categories</Text>
      <Text className="font-inter text-supporting-text text-on-surface-variant mt-sm mb-md">
        Tap to rename or hide. Drag ≡ to reorder. Built-in categories can be hidden, not deleted.
      </Text>

      <ReorderList
        items={categories.map((c) => ({
          id: String(c.id),
          title: `${c.emoji} ${c.name}`,
          subtitle: [c.isCustom ? 'Custom' : 'Built-in', c.direction === 'both' ? 'income & expense' : c.direction, c.hidden ? 'hidden' : null]
            .filter(Boolean)
            .join(' · '),
        }))}
        onReorder={(ids) => run(() => reorderCategories(ids.map(Number)))}
        onPressItem={(id) => {
          setSelected(categories.find((c) => c.id === Number(id)) ?? null);
          setSheet('actions');
        }}
      />

      <FilterSheet
        visible={sheet === 'actions'}
        title={selected?.name ?? ''}
        options={actions}
        selected={null}
        onSelect={(action) => {
          if (!selected) return;
          if (action === 'rename') setSheet('rename');
          else if (action === 'delete') setSheet('replace');
          else run(() => setCategoryHidden(selected.id, !selected.hidden));
        }}
        onClose={() => setSheet(null)}
      />
      <FilterSheet
        visible={sheet === 'replace'}
        title="Move its transactions to"
        options={[
          { value: 0, label: 'Uncategorized' },
          ...categories.filter((c) => c.id !== selected?.id && !c.hidden).map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` })),
        ]}
        selected={null}
        onSelect={(id) => { if (selected) confirmDelete(selected, id || null); }}
        onClose={() => setSheet(null)}
      />
      <EditFieldSheet
        visible={sheet === 'rename'}
        title="Rename category"
        initialValue={selected?.name ?? ''}
        onClose={() => setSheet(null)}
        onConfirm={(name) => {
          setSheet(null);
          if (selected && name) run(() => renameCategory(selected.id, name));
        }}
      />
    </View>
  );
}

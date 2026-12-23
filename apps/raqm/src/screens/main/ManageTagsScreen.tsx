import React, { useCallback, useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { MainStackScreenProps } from '../../navigation/types';
import { getTags, rewriteTag, setTagHidden, setTagOrder, type TagUsage } from '../../db/database';
import { useTxStore } from '../../store/txStore';
import { ReorderList } from '../../components/ReorderList';
import { FilterSheet } from '../../components/FilterSheet';
import { EditFieldSheet } from '../../components/EditFieldSheet';

type Sheet = 'actions' | 'rename' | null;

export function ManageTagsScreen({ navigation }: MainStackScreenProps<'ManageTags'>) {
  const [tags, setTags] = useState<TagUsage[]>([]);
  const [selected, setSelected] = useState<TagUsage | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const busy = useRef(false);

  const reload = useCallback(async () => setTags(await getTags()), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const run = async (op: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await op();
      await useTxStore.getState().refresh();
      await reload();
    } catch (e) {
      Alert.alert('Could not update tag', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      busy.current = false;
    }
  };

  const confirmDelete = (tag: TagUsage) =>
    Alert.alert(
      `Delete #${tag.name}?`,
      `It is removed from ${tag.count} transaction${tag.count === 1 ? '' : 's'}. The transactions stay.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => run(() => rewriteTag(tag.name, null)) },
      ],
    );

  return (
    <View className="flex-1 bg-background p-container-margin">
      <TouchableOpacity onPress={() => navigation.goBack()} className="mt-sm">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="font-inter-bold text-headline-sm text-on-surface mt-md">Tags</Text>
      <Text className="font-inter text-supporting-text text-on-surface-variant mt-sm mb-md">
        {tags.length === 0
          ? 'No tags yet. Add one from any transaction.'
          : 'Tap to rename, hide or delete. Drag ≡ to set the order tags are suggested in.'}
      </Text>

      <ReorderList
        items={tags.map((t) => ({
          id: t.name,
          title: `#${t.name}`,
          subtitle: `${t.count} transaction${t.count === 1 ? '' : 's'}${t.hidden ? ' · hidden' : ''}`,
        }))}
        onReorder={(names) => run(() => setTagOrder(names))}
        onPressItem={(name) => {
          setSelected(tags.find((t) => t.name === name) ?? null);
          setSheet('actions');
        }}
      />

      <FilterSheet
        visible={sheet === 'actions'}
        title={selected ? `#${selected.name}` : ''}
        options={[
          { value: 'rename', label: 'Rename' },
          { value: 'hide', label: selected?.hidden ? 'Show in suggestions' : 'Hide from suggestions' },
          { value: 'delete', label: 'Delete' },
        ]}
        selected={null}
        onSelect={(action) => {
          if (!selected) return;
          if (action === 'rename') setSheet('rename');
          else if (action === 'delete') confirmDelete(selected);
          else run(() => setTagHidden(selected.name, !selected.hidden));
        }}
        onClose={() => setSheet(null)}
      />
      <EditFieldSheet
        visible={sheet === 'rename'}
        title="Rename tag"
        initialValue={selected?.name ?? ''}
        onClose={() => setSheet(null)}
        onConfirm={(name) => {
          setSheet(null);
          if (selected && name && name !== selected.name) run(() => rewriteTag(selected.name, name));
        }}
      />
    </View>
  );
}

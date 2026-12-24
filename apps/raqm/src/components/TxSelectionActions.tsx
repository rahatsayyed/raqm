import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable, TextInput } from 'react-native';
import { mergeTxs, groupTxs } from '../db/database';
import { useTxStore } from '../store/txStore';
import { Colors } from '../theme';

/** Merge/Group bar and name prompt for a multi-selection of transactions. */
export function TxSelectionActions({ selected, onDone }: { selected: Set<number>; onDone: () => void }) {
  const [modal, setModal] = useState<null | 'merge' | 'group'>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Double-tap on Confirm used to merge twice
  const [busy, setBusy] = useState(false);

  function close() {
    setModal(null);
    setError(null);
  }

  async function confirm() {
    if (!name.trim() || selected.size < 2 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await (modal === 'merge' ? mergeTxs : groupTxs)(Array.from(selected), name.trim());
      await useTxStore.getState().refresh();
      setModal(null);
      setName('');
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not ${modal} transactions`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View className="flex-row gap-[8px]">
        {(['merge', 'group'] as const).map((action) => (
          <TouchableOpacity
            key={action}
            disabled={selected.size < 2}
            className={`flex-1 bg-brand-green rounded-[12px] py-[8px] items-center ${selected.size < 2 ? 'opacity-40' : ''}`}
            onPress={() => { setError(null); setModal(action); }}
          >
            <Text className="font-inter-medium text-body-standard text-white">{action === 'merge' ? 'Merge' : 'Group'} ({selected.size})</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Modal visible={modal !== null} transparent animationType="fade" onRequestClose={close}>
        <Pressable className="flex-1 bg-black/50 items-center justify-center" onPress={close}>
          <Pressable className="w-[85%] bg-brand-surface rounded-[16px] border border-brand-line p-[24px] gap-[16px]" onPress={(e) => e.stopPropagation()}>
            <Text className="font-inter-medium text-insight-reading text-brand-ink">{modal === 'merge' ? 'Merge into' : 'Group name'}</Text>
            <TextInput
              className="bg-brand-surface rounded-[12px] border border-brand-line px-[16px] py-[10px] font-inter text-body-standard text-brand-ink"
              placeholder={modal === 'merge' ? 'Merchant name…' : 'e.g. Goa Trip'}
              placeholderTextColor={Colors.brandSubtle}
              value={name}
              onChangeText={setName}
              autoFocus
            />
            {error && <Text className="font-inter text-supporting-text text-brand-error">{error}</Text>}
            <TouchableOpacity className="bg-brand-green rounded-[12px] py-[8px] items-center" onPress={confirm}>
              <Text className="font-inter-medium text-body-standard text-white">Confirm</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

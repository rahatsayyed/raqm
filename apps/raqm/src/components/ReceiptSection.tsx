import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getReceipts, type Receipt } from '../db/database';
import { attachReceipt, detachReceipt, pickReceiptPhoto, receiptUri } from '../services/receipts';
import { showToast } from '../utils/toast';

export function ReceiptViewer({ uri, onClose, onRemove }: { uri: string | null; onClose: () => void; onRemove: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={uri != null} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View className="flex-1 bg-brand-canvas" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View className="flex-row justify-between px-container-margin py-md">
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <Text className="font-inter text-body-md text-brand-green">✕ Close</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onRemove} hitSlop={8}>
            <Text className="font-inter text-body-md text-brand-ink">Remove</Text>
          </TouchableOpacity>
        </View>
        {uri && <Image source={{ uri }} className="flex-1" resizeMode="contain" />}
      </View>
    </Modal>
  );
}

export function ReceiptSection({ txId }: { txId: number }) {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [open, setOpen] = useState<Receipt | null>(null);
  const busyRef = useRef(false);

  const load = useCallback(() => getReceipts(txId).then(setReceipts).catch(() => {}), [txId]);

  useEffect(() => {
    load();
  }, [load]);

  const guarded = async (work: () => Promise<void>, failure: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await work();
      await load();
    } catch {
      showToast(failure);
    } finally {
      busyRef.current = false;
    }
  };

  const handleAdd = () =>
    guarded(async () => {
      const uri = await pickReceiptPhoto();
      if (uri) await attachReceipt(txId, uri);
    }, "Couldn't save the receipt");

  const handleRemove = (receipt: Receipt) =>
    Alert.alert('Remove receipt?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          guarded(async () => {
            await detachReceipt(receipt.id, receipt.fileName);
            setOpen(null);
          }, "Couldn't remove the receipt"),
      },
    ]);

  return (
    <View className="mb-[48px]">
      <View className="flex-row justify-between items-center mb-md">
        <Text className="font-inter-semibold text-section-header text-brand-muted">RECEIPTS</Text>
        <TouchableOpacity onPress={handleAdd} hitSlop={8}>
          <Text className="font-inter-medium text-body-sm text-brand-green">Add photo</Text>
        </TouchableOpacity>
      </View>
      <View className="flex-row flex-wrap gap-sm pl-sm">
        {receipts.length === 0 && (
          <Text className="font-inter text-supporting-text text-brand-subtle">No receipt yet</Text>
        )}
        {receipts.map((r) => (
          <TouchableOpacity key={r.id} onPress={() => setOpen(r)} accessibilityLabel="View receipt">
            <Image
              source={{ uri: receiptUri(r.fileName) }}
              className="w-[96px] h-[96px] rounded-md bg-brand-sunken"
              resizeMethod="resize"
            />
          </TouchableOpacity>
        ))}
      </View>
      <ReceiptViewer
        uri={open ? receiptUri(open.fileName) : null}
        onClose={() => setOpen(null)}
        onRemove={() => open && handleRemove(open)}
      />
    </View>
  );
}

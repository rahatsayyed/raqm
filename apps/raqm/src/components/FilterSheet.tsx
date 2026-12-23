import React from 'react';
import { FlatList, Modal, Pressable, Text, TouchableOpacity } from 'react-native';
import { cn } from '../utils/cn';

export interface FilterOption<T> {
  value: T | null;
  label: string;
}

export function FilterSheet<T extends string | number>({
  visible, title, options, selected, onSelect, onClose,
}: {
  visible: boolean;
  title: string;
  options: FilterOption<T>[];
  selected: T | null;
  onSelect: (value: T | null) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/50 justify-end" onPress={onClose}>
        <Pressable className="max-h-[70%] bg-brand-surface rounded-t-[16px] border-t border-brand-line px-[24px] pt-[16px] pb-[24px]">
          <Text className="font-inter-medium text-insight-reading text-brand-ink mb-[8px]">{title}</Text>
          <FlatList
            data={options}
            keyExtractor={(o) => String(o.value)}
            renderItem={({ item }) => (
              <TouchableOpacity className="py-[12px] border-b border-brand-line" onPress={() => { onClose(); onSelect(item.value); }}>
                <Text className={cn('font-inter text-body-standard', item.value === selected ? 'text-brand-green' : 'text-brand-ink')}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            )}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

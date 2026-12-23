import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { applyAmountKey, type AmountKey } from '../utils/amountInput';
import { cn } from '../utils/cn';

const ROWS: AmountKey[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'back'],
];

interface FieldProps {
  value: string;
  active: boolean;
  onPress: () => void;
  onChange: (next: string) => void;
  className?: string;
  keyClassName?: string;
  textClassName?: string;
}

/** Amount box plus its pad; replaces a TextInput so the system keyboard never opens. */
export function AmountPad({ value, active, onPress, onChange, className, keyClassName, textClassName }: FieldProps) {
  return (
    <View>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={onPress}
        accessibilityLabel={`Amount ${value || '0'}`}
        className={cn('rounded-xl border px-md py-md', className)}
      >
        <Text className={cn('font-mono-medium text-numeric-lg', textClassName, !value && 'opacity-40')}>
          {value || '0'}
        </Text>
      </TouchableOpacity>
      {active && (
        <View className="mt-sm gap-sm">
          {ROWS.map((row) => (
            <View key={row[0]} className="flex-row gap-sm">
              {row.map((key) => (
                <TouchableOpacity
                  key={key}
                  onPress={() => onChange(applyAmountKey(value, key))}
                  onLongPress={key === 'back' ? () => onChange(applyAmountKey(value, 'clear')) : undefined}
                  accessibilityRole="button"
                  accessibilityLabel={key === 'back' ? 'Delete digit' : key === '.' ? 'Decimal point' : key}
                  className={cn('flex-1 h-[48px] items-center justify-center rounded-lg border', keyClassName)}
                >
                  <Text className={cn('font-mono-medium text-numeric-lg', textClassName)}>
                    {key === 'back' ? '⌫' : key}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

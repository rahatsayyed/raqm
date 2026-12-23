export type AmountKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back' | 'clear';

const MAX_WHOLE_DIGITS = 9;

export function applyAmountKey(value: string, key: AmountKey): string {
  if (key === 'clear') return '';
  if (key === 'back') return value.slice(0, -1);
  if (key === '.') return value.includes('.') ? value : `${value || '0'}.`;
  const [whole, fraction] = value.split('.');
  if (fraction !== undefined) return fraction.length >= 2 ? value : value + key;
  if (whole === '0') return key;
  return whole.length >= MAX_WHOLE_DIGITS ? value : value + key;
}

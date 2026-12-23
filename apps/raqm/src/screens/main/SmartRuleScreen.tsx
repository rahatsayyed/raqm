import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Alert } from 'react-native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import { deleteSmartRule, getCategories, getSmartRules, saveSmartRule, type Category } from '../../db/database';
import {
  FIELD_OPS, isValidCondition,
  type ConditionField, type ConditionOp, type RuleAction, type RuleCondition, type SmartRule,
} from '../../services/smartRules';
import { countSmartRuleMatches, reapplySmartRule } from '../../services/rulesReapply';
import { cn } from '../../utils/cn';

const FIELD_LABEL: Record<ConditionField, string> = {
  merchant: 'Payee', sms: 'Message', account: 'Account', amount: 'Amount', direction: 'Direction',
};
const OP_LABEL: Record<ConditionOp, string> = {
  contains: 'contains', not_contains: 'does not contain', at_least: 'at least', at_most: 'at most', is: 'is',
};
const FIELDS = Object.keys(FIELD_LABEL) as ConditionField[];
const INPUT = 'font-inter text-body-md text-on-surface bg-surface-variant rounded-md px-sm py-[8px]';
const LABEL = 'font-mono text-label-sm text-on-surface-variant';

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} className={cn('px-md py-[6px] rounded-full', on ? 'bg-primary' : 'bg-surface-variant')}>
      <Text className={cn('font-inter-medium text-annotation', on ? 'text-on-primary' : 'text-on-surface-variant')}>{label}</Text>
    </TouchableOpacity>
  );
}

const newCondition = (): RuleCondition => ({ field: 'merchant', op: 'contains', value: '' });

export function SmartRuleScreen({ navigation, route }: MainStackScreenProps<'SmartRule'>) {
  const ruleId = route.params?.ruleId ?? null;
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState('');
  const [match, setMatch] = useState<SmartRule['match']>('all');
  const [conditions, setConditions] = useState<RuleCondition[]>([newCondition()]);
  const [enabled, setEnabled] = useState(true);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [tags, setTags] = useState('');
  const [note, setNote] = useState('');
  const [transfer, setTransfer] = useState(false);
  const [exclude, setExclude] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    getCategories().then(setCategories);
    if (ruleId == null) return;
    getSmartRules().then((rules) => {
      const rule = rules.find((r) => r.id === ruleId);
      if (!rule) return;
      setName(rule.name);
      setMatch(rule.match);
      setConditions(rule.conditions);
      setEnabled(rule.enabled);
      const tagList: string[] = [];
      for (const a of rule.actions) {
        if (a.type === 'category') setCategoryId(a.categoryId);
        else if (a.type === 'tag') tagList.push(a.tag);
        else if (a.type === 'note') setNote(a.note);
        else if (a.type === 'transfer') setTransfer(true);
        else setExclude(true);
      }
      setTags(tagList.join(', '));
    });
  }, [ruleId]);

  const patch = (index: number, next: Partial<RuleCondition>) =>
    setConditions((list) => list.map((c, i) => (i === index ? { ...c, ...next } : c)));

  const setField = (index: number, field: ConditionField) =>
    patch(index, { field, op: FIELD_OPS[field][0], value: field === 'direction' ? 'debit' : '' });

  const actions = (): RuleAction[] => [
    ...(categoryId != null ? [{ type: 'category', categoryId } as const] : []),
    ...tags.split(',').map((t) => t.trim()).filter(Boolean).map((tag) => ({ type: 'tag', tag }) as const),
    ...(note.trim() ? [{ type: 'note', note: note.trim() } as const] : []),
    ...(transfer ? [{ type: 'transfer' } as const] : []),
    ...(exclude ? [{ type: 'exclude' } as const] : []),
  ];

  const handleSave = async () => {
    if (busyRef.current) return;
    const rule = { name: name.trim() || 'Custom rule', match, conditions, actions: actions(), enabled };
    if (conditions.length === 0 || !conditions.every(isValidCondition) || rule.actions.length === 0) {
      Alert.alert('Missing details', 'Fill every condition and choose at least one action.');
      return;
    }
    busyRef.current = true;
    try {
      await saveSmartRule(ruleId, rule);
      const saved = { ...rule, id: ruleId ?? 0, enabled: true };
      const count = enabled ? await countSmartRuleMatches(saved) : 0;
      navigation.goBack();
      if (count === 0) return;
      Alert.alert(
        'Apply to past transactions?',
        `${count} existing transaction${count === 1 ? ' matches' : 's match'}. Changing them cannot be undone.`,
        [
          { text: 'From now on only', style: 'cancel' },
          {
            text: 'Apply to past too',
            onPress: async () => {
              const done = await reapplySmartRule(saved);
              Alert.alert('Done', `${done} transaction${done === 1 ? '' : 's'} updated.`);
            },
          },
        ],
      );
    } finally {
      busyRef.current = false;
    }
  };

  const handleDelete = () => {
    Alert.alert('Delete rule?', 'Past transactions keep what it already set.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteSmartRule(ruleId!); navigation.goBack(); } },
    ]);
  };

  return (
    <KeyboardAwareScrollView
      className="flex-1 bg-background"
      contentContainerClassName="p-container-margin pb-[48px] gap-md"
      enableOnAndroid
      extraScrollHeight={Spacing.lg}
      keyboardShouldPersistTaps="handled"
    >
      <TouchableOpacity onPress={() => navigation.goBack()}>
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>
      <Text className="font-inter-bold text-headline-sm text-on-surface">{ruleId == null ? 'New rule' : 'Rule'}</Text>
      <TextInput className={INPUT} value={name} onChangeText={setName} placeholder="Rule name" placeholderTextColor={Colors.onSurfaceVariant} />

      <Text className={LABEL}>When</Text>
      <View className="flex-row gap-xs">
        <Chip label="All conditions match" on={match === 'all'} onPress={() => setMatch('all')} />
        <Chip label="Any one matches" on={match === 'any'} onPress={() => setMatch('any')} />
      </View>
      {conditions.map((c, i) => (
        <View key={i} className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md gap-sm">
          <View className="flex-row flex-wrap gap-xs">
            {FIELDS.map((f) => <Chip key={f} label={FIELD_LABEL[f]} on={c.field === f} onPress={() => setField(i, f)} />)}
          </View>
          {c.field === 'direction' ? (
            <View className="flex-row gap-xs">
              <Chip label="Money out" on={c.value === 'debit'} onPress={() => patch(i, { value: 'debit' })} />
              <Chip label="Money in" on={c.value === 'credit'} onPress={() => patch(i, { value: 'credit' })} />
            </View>
          ) : (
            <>
              <View className="flex-row flex-wrap gap-xs">
                {FIELD_OPS[c.field].map((op) => <Chip key={op} label={OP_LABEL[op]} on={c.op === op} onPress={() => patch(i, { op })} />)}
              </View>
              <TextInput
                className={INPUT}
                value={c.value}
                onChangeText={(value) => patch(i, { value })}
                keyboardType={c.field === 'amount' ? 'numeric' : 'default'}
                placeholder={c.field === 'amount' ? '0' : 'Text'}
                placeholderTextColor={Colors.onSurfaceVariant}
              />
            </>
          )}
          {conditions.length > 1 && (
            <TouchableOpacity onPress={() => setConditions((list) => list.filter((_, j) => j !== i))}>
              <Text className="font-inter text-label-sm text-error">Remove condition</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      <TouchableOpacity onPress={() => setConditions((list) => [...list, newCondition()])}>
        <Text className="font-inter-medium text-body-md text-primary">+ Add condition</Text>
      </TouchableOpacity>

      <Text className={LABEL}>Then set category</Text>
      <View className="flex-row flex-wrap gap-xs">
        {categories.filter((c) => !c.hidden || c.id === categoryId).map((c) => (
          <Chip key={c.id} label={`${c.emoji} ${c.name}`} on={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
        ))}
      </View>
      <Text className={LABEL}>Add tags (comma separated)</Text>
      <TextInput className={INPUT} value={tags} onChangeText={setTags} autoCapitalize="none" placeholder="work, reimbursable" placeholderTextColor={Colors.onSurfaceVariant} />
      <Text className={LABEL}>Add note</Text>
      <TextInput className={INPUT} value={note} onChangeText={setNote} placeholder="Optional" placeholderTextColor={Colors.onSurfaceVariant} />
      <View className="flex-row flex-wrap gap-xs">
        <Chip label="Mark as transfer" on={transfer} onPress={() => setTransfer((v) => !v)} />
        <Chip label="Leave out of totals" on={exclude} onPress={() => setExclude((v) => !v)} />
      </View>

      <TouchableOpacity className="bg-primary rounded-lg py-[12px] items-center" onPress={handleSave}>
        <Text className="font-inter-medium text-body-md text-on-primary">Save rule</Text>
      </TouchableOpacity>
      {ruleId != null && (
        <TouchableOpacity className="py-[8px] items-center" onPress={handleDelete}>
          <Text className="font-inter-medium text-body-md text-error">Delete rule</Text>
        </TouchableOpacity>
      )}
    </KeyboardAwareScrollView>
  );
}

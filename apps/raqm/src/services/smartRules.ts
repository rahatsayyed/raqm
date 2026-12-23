// Pure and Node-runnable.
export type ConditionField = 'merchant' | 'sms' | 'account' | 'amount' | 'direction';
export type ConditionOp = 'contains' | 'not_contains' | 'at_least' | 'at_most' | 'is';

export interface RuleCondition {
  field: ConditionField;
  op: ConditionOp;
  value: string;
}

export type RuleAction =
  | { type: 'category'; categoryId: number }
  | { type: 'tag'; tag: string }
  | { type: 'note'; note: string }
  | { type: 'transfer' }
  | { type: 'exclude' };

export interface SmartRule {
  id: number;
  name: string;
  match: 'all' | 'any';
  conditions: RuleCondition[];
  actions: RuleAction[];
  enabled: boolean;
}

export interface RuleTarget {
  merchant: string | null;
  sms: string | null;
  account: string;
  amount: number;
  isDebit: boolean;
}

export interface RuleOutcome {
  categoryId: number | null;
  tags: string[];
  note: string | null;
  transfer: boolean;
  exclude: boolean;
}

export const FIELD_OPS: Record<ConditionField, ConditionOp[]> = {
  merchant: ['contains', 'not_contains'],
  sms: ['contains', 'not_contains'],
  account: ['contains', 'not_contains'],
  amount: ['at_least', 'at_most'],
  direction: ['is'],
};

export function isValidCondition(c: RuleCondition): boolean {
  if (!FIELD_OPS[c.field]?.includes(c.op) || typeof c.value !== 'string') return false;
  const value = c.value.trim();
  if (c.field === 'amount') return value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  if (c.field === 'direction') return value === 'debit' || value === 'credit';
  return value !== '';
}

function holds(c: RuleCondition, t: RuleTarget): boolean {
  if (c.field === 'amount') return c.op === 'at_least' ? t.amount >= Number(c.value) : t.amount <= Number(c.value);
  if (c.field === 'direction') return t.isDebit === (c.value === 'debit');
  const text = ((c.field === 'merchant' ? t.merchant : c.field === 'sms' ? t.sms : t.account) ?? '').toLowerCase();
  return text.includes(c.value.trim().toLowerCase()) === (c.op === 'contains');
}

export function matchesRule(rule: SmartRule, target: RuleTarget): boolean {
  if (!rule.enabled || rule.conditions.length === 0 || !rule.conditions.every(isValidCondition)) return false;
  return rule.match === 'all'
    ? rule.conditions.every((c) => holds(c, target))
    : rule.conditions.some((c) => holds(c, target));
}

/** Every matching rule applies; for category and note the earliest rule wins. */
export function evaluateRules(rules: SmartRule[], target: RuleTarget): RuleOutcome {
  const out: RuleOutcome = { categoryId: null, tags: [], note: null, transfer: false, exclude: false };
  for (const rule of rules) {
    if (!matchesRule(rule, target)) continue;
    for (const action of rule.actions) {
      if (action.type === 'category') out.categoryId ??= action.categoryId;
      else if (action.type === 'note') out.note ??= action.note;
      else if (action.type === 'tag') {
        if (!out.tags.some((t) => t.toLowerCase() === action.tag.toLowerCase())) out.tags.push(action.tag);
      } else if (action.type === 'transfer') out.transfer = true;
      else out.exclude = true;
    }
  }
  return out;
}

interface CategoryRef { id: number; name: string; key: string }

/** Categories travel by name, because ids differ between installs. */
export function exportRules(rules: SmartRule[], categories: CategoryRef[]): string {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  return JSON.stringify(
    {
      app: 'raqm',
      kind: 'rules',
      version: 1,
      rules: rules.map((r) => ({
        name: r.name,
        match: r.match,
        enabled: r.enabled,
        conditions: r.conditions,
        actions: r.actions.map((a) =>
          a.type === 'category' ? { type: 'category', category: names.get(a.categoryId) ?? '' } : a,
        ),
      })),
    },
    null,
    2,
  );
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Throws on a foreign file; rules or actions that cannot be read are skipped and counted. */
export function parseRulesFile(text: string, categories: CategoryRef[]): { rules: Omit<SmartRule, 'id'>[]; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not a Raqm rules file.');
  }
  if (!isObject(data) || data.app !== 'raqm' || data.kind !== 'rules' || data.version !== 1 || !Array.isArray(data.rules)) {
    throw new Error('This is not a Raqm rules file.');
  }
  const byName = new Map<string, number>();
  for (const c of categories) byName.set(c.key.toLowerCase(), c.id);
  for (const c of categories) byName.set(c.name.toLowerCase(), c.id);

  const toAction = (a: unknown): RuleAction | null => {
    if (!isObject(a)) return null;
    if (a.type === 'transfer' || a.type === 'exclude') return { type: a.type };
    if (a.type === 'tag' && typeof a.tag === 'string' && a.tag.trim()) return { type: 'tag', tag: a.tag.trim() };
    if (a.type === 'note' && typeof a.note === 'string' && a.note.trim()) return { type: 'note', note: a.note.trim() };
    if (a.type === 'category' && typeof a.category === 'string') {
      const categoryId = byName.get(a.category.toLowerCase());
      if (categoryId != null) return { type: 'category', categoryId };
    }
    return null;
  };

  const rules: Omit<SmartRule, 'id'>[] = [];
  let skipped = 0;
  for (const r of data.rules) {
    if (!isObject(r) || !Array.isArray(r.conditions) || !Array.isArray(r.actions)) { skipped++; continue; }
    const conditions = r.conditions.filter(
      (c): c is RuleCondition => isObject(c) && isValidCondition(c as unknown as RuleCondition),
    );
    const actions = r.actions.map(toAction);
    // A dropped condition or action would widen or change what the rule does
    if (conditions.length === 0 || conditions.length !== r.conditions.length || actions.length === 0 || actions.includes(null)) {
      skipped++;
      continue;
    }
    rules.push({
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Imported rule',
      match: r.match === 'any' ? 'any' : 'all',
      enabled: r.enabled !== false,
      conditions: conditions.map(({ field, op, value }) => ({ field, op, value })),
      actions: actions as RuleAction[],
    });
  }
  return { rules, skipped };
}

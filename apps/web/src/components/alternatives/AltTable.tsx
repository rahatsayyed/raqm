import { BinaryValue } from '@/components/sections/comparison/marks';
import type { ComparisonRow } from '@/components/sections/ComparisonCard';

const COLS = 'grid-cols-[minmax(0,1fr)_5.75rem_6.75rem] md:grid-cols-[minmax(0,1fr)_12rem_12rem]';
const MONO = 'font-[family-name:var(--font-fira-mono)] text-[11px] uppercase tracking-[0.06em] md:text-[12px] md:tracking-[0.14em]';

export function AltTable({ rows, otherLabel }: { rows: ComparisonRow[]; otherLabel: string }) {
  return (
    <div role="table" aria-label={`Raqm compared with ${otherLabel}`} className="w-full text-ink">
      <div role="row" className={`grid ${COLS} items-end ${MONO}`}>
        <span role="columnheader" className="sr-only">Feature</span>
        <span aria-hidden />
        <span role="columnheader" className="rounded-t-[12px] bg-surface px-3 pb-3 pt-4 text-ink md:px-5">Raqm</span>
        <span role="columnheader" className="min-w-0 break-words pl-3 pr-1 pb-3 text-ink-subtle md:px-5" title={otherLabel}>{otherLabel.split(/[:(]/)[0].trim()}</span>
      </div>
      {rows.map((r, i) => (
        <div key={r.feature} role="row" className={`grid ${COLS} items-stretch`}>
          <span role="rowheader" className="flex items-center border-t border-line py-4 pr-3 text-[15px] leading-snug text-ink-muted md:text-[17px]">{r.feature}</span>
          <span role="cell" className={`flex items-center border-t border-line bg-surface px-3 py-4 text-[15px] md:px-5 md:text-[17px] ${i === rows.length - 1 ? 'rounded-b-[12px]' : ''}`}>
            <BinaryValue value={r.raqm} tone="raqm" />
          </span>
          <span role="cell" className="flex items-center border-t border-line px-3 py-4 text-[15px] md:px-5 md:text-[17px]">
            <BinaryValue value={r.other} tone="other" source={r.source} />
          </span>
        </div>
      ))}
      <p className="border-t border-line pt-5 text-[13px] leading-relaxed text-ink-subtle">A dash means the fact is not confirmed in the public listing.</p>
    </div>
  );
}

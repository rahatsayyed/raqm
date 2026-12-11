import { Count, Live } from './Live';
import { CATS, TXS, WEEK, type Tx } from './data';

const TONE: Record<Tx['tone'], string> = {
  food: 'bg-brand-soft text-brand',
  move: 'bg-surface-sunken text-ink-muted',
  shop: 'bg-brand-soft text-ink',
  bill: 'bg-surface-sunken text-ink',
  in: 'bg-positive/15 text-positive',
};

function Dot({ tx, size = 28 }: { tx: Tx; size?: number }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-[4px] font-mono text-[11px] font-semibold ${TONE[tx.tone]}`}
      style={{ width: size, height: size }}
    >
      {tx.merchant[0]}
    </span>
  );
}

function TxRow({ tx, compact, delay = 0 }: { tx: Tx; compact?: boolean; delay?: number }) {
  return (
    <div className={`flex items-center gap-3 ${compact ? 'py-2' : 'py-2.5'}`}>
      <Dot tx={tx} size={compact ? 30 : 32} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-ink">{tx.merchant}</div>
        <div className="text-[11px] text-ink-subtle">{tx.category} · {tx.time}</div>
      </div>
      <div className={`font-mono text-[13px] ${tx.tone === 'in' ? 'text-positive' : 'text-ink'}`}><Count text={tx.amount} delay={delay} /></div>
    </div>
  );
}

const NAV = ['Home', 'Transactions', 'Analytics', 'Split', 'Chat'];

function Sidebar({ active }: { active: string }) {
  return (
    <aside className="flex w-[190px] shrink-0 flex-col gap-1 border-r border-line bg-surface-sunken p-4">
      <div className="mb-4 px-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/raqm-logo-green.svg" alt="Raqm" className="h-[22px] w-auto" />
      </div>
      {NAV.map((n) => (
        <div
          key={n}
          className={`rounded-[4px] px-3 py-2 text-[13px] ${n === active ? 'bg-surface font-medium text-ink shadow-ring' : 'text-ink-muted'}`}
        >
          {n}
        </div>
      ))}
    </aside>
  );
}

export function DesktopDashboard() {
  const max = Math.max(...WEEK);
  return (
    <Live className="flex h-full bg-canvas">
      <Sidebar active="Home" />
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-6">
        <div className="flex items-end justify-between">
          <div>
            <div className="font-[family-name:var(--font-fira-mono)] text-[10px] uppercase tracking-[0.14em] text-ink-subtle">Spent this month</div>
            <div className="font-sans text-[40px] font-light leading-none tracking-[0] text-ink"><Count text="₹42,680" duration={1100} /></div>
          </div>
          <div className="rounded-[4px] bg-brand-soft px-3 py-1 text-[12px] text-brand"><Count text="₹7,320 less than last month" delay={100} /></div>
        </div>
        <div className="grid grid-cols-[1.3fr_1fr] gap-cell">
          <div className="rounded-[12px] border border-line bg-surface p-4">
            <div className="mb-3 flex justify-between text-[12px] text-ink-subtle">
              <span>This week</span>
              <span className="font-mono"><Count text="71% of ₹60,000" delay={150} /></span>
            </div>
            <div className="flex h-[96px] items-end gap-2">
              {WEEK.map((v, i) => (
                <div key={i} className="flex h-full flex-1 flex-col justify-end">
                  <div className={`origin-bottom scale-y-0 rounded-[3px] transition-transform duration-[600ms] ease-out group-data-[live=true]/live:scale-y-100 ${i === 5 ? 'bg-brand' : 'bg-surface-sunken'}`} style={{ height: `${(v / max) * 100}%`, transitionDelay: `${i * 50}ms` }} />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between font-mono text-[10px] text-ink-subtle">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="flex-1 text-center">{d}</span>)}
            </div>
          </div>
          <div className="rounded-[12px] border border-line bg-surface p-4">
            <div className="mb-3 text-[12px] text-ink-subtle">Top categories</div>
            <div className="flex flex-col gap-3">
              {CATS.map((c, ci) => (
                <div key={c.name}>
                  <div className="mb-1 flex justify-between text-[12px] text-ink">
                    <span>{c.name}</span>
                    <span className="font-mono text-ink-muted"><Count text={c.spent} delay={250 + ci * 70} /></span>
                  </div>
                  <div className="h-1.5 rounded-[4px] bg-surface-sunken">
                    <div className="h-full origin-left scale-x-0 rounded-[4px] bg-brand transition-transform duration-[700ms] ease-out group-data-[live=true]/live:scale-x-100" style={{ width: `${c.pct}%`, transitionDelay: `${250 + ci * 70}ms` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden rounded-[12px] border border-line bg-surface px-4 pt-3">
          <div className="mb-1 flex justify-between text-[12px] text-ink-subtle"><span>Recent</span><span>View all</span></div>
          <div className="divide-y divide-line">
            {TXS.slice(0, 4).map((t, i) => <TxRow key={t.merchant} tx={t} compact delay={200 + i * 80} />)}
          </div>
        </div>
      </div>
    </Live>
  );
}

export function PhoneHome() {
  return (
    <Live className="flex h-full flex-col gap-3 bg-canvas px-4 pb-4 pt-3">
      <div className="flex items-center justify-between font-mono text-[10px] text-ink-subtle">
        <span>9:41</span><span>●●●</span>
      </div>
      <div className="flex items-center justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/raqm-logo-green.svg" alt="Raqm" className="h-[20px] w-auto" />
        <span className="grid size-7 place-items-center rounded-[4px] bg-surface-sunken text-[11px] text-ink-muted">A</span>
      </div>
      <div className="rounded-[12px] border border-line bg-surface p-4">
        <div className="font-[family-name:var(--font-fira-mono)] text-[9px] uppercase tracking-[0.14em] text-ink-subtle">Spent this month</div>
        <div className="font-sans text-[34px] font-light leading-tight tracking-[0] text-ink"><Count text="₹42,680" duration={1100} /></div>
        <div className="mt-3 h-1.5 rounded-[4px] bg-surface-sunken"><div className="h-full w-[71%] origin-left scale-x-0 rounded-[4px] bg-brand transition-transform duration-[1000ms] ease-out group-data-[live=true]/live:scale-x-100" /></div>
        <div className="mt-2 flex justify-between text-[10px] text-ink-subtle"><span><Count text="71% used" delay={200} /></span><span className="font-mono"><Count text="₹17,320 left" delay={200} /></span></div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-[12px] border border-line bg-surface px-3 pt-2">
        <div className="text-[11px] text-ink-subtle">Today</div>
        <div className="divide-y divide-line">
          {TXS.slice(0, 5).map((t, i) => <TxRow key={t.merchant} tx={t} compact delay={200 + i * 80} />)}
        </div>
      </div>
      <div className="flex justify-around rounded-[4px] bg-inverse py-2 text-[10px] text-inverse-ink">
        <span>Home</span><span className="opacity-60">Analytics</span><span className="opacity-60">Split</span><span className="opacity-60">Chat</span>
      </div>
    </Live>
  );
}

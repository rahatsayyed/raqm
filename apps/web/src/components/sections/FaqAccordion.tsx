'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Link from 'next/link';
import { FAQ_GROUPS, type FaqGroup } from '@/content/faq';
import { FEATURED_FAQS } from '@/lib/faq-data';

gsap.registerPlugin(ScrollTrigger);

type Variant = 'inverse' | 'light';

type Props = {
  categories?: FaqGroup[];
  compact?: boolean;
  defaultOpenFirst?: boolean;
  variant?: Variant;
  showChips?: boolean;
  showSearch?: boolean;
  className?: string;
};

const EASE = 'cubic-bezier(.4,0,.2,1)';

const V = {
  inverse: {
    divider: 'bg-inverse-line',
    open: 'text-inverse-ink',
    closed: 'text-inverse-ink/60',
    body: 'text-inverse-ink/70',
    chipOn: 'bg-inverse-ink text-inverse',
    chipOff: 'text-inverse-ink/60 hover:text-inverse-ink ring-1 ring-inverse-line',
    input: 'bg-inverse-ink/5 text-inverse-ink placeholder:text-inverse-ink/45 ring-1 ring-inverse-line',
    empty: 'text-inverse-ink/60',
    focus: 'focus-visible:outline-inverse-ink',
  },
  light: {
    divider: 'bg-line',
    open: 'text-ink',
    closed: 'text-ink-muted',
    body: 'text-ink-muted',
    chipOn: 'bg-brand text-brand-ink',
    chipOff: 'text-ink-muted hover:text-ink border border-line hover:border-brand',
    input: 'bg-transparent text-ink placeholder:text-ink-subtle border border-line/70 focus:bg-surface',
    empty: 'text-ink-muted',
    focus: 'focus-visible:outline-ring',
  },
} as const;

function Item({ id, q, a, open, onToggle, v, compact }: { id: string; q: string; a: string; open: boolean; onToggle: () => void; v: (typeof V)[Variant]; compact: boolean }) {
  return (
    <div>
      <h3 className="text-base font-medium">
        <button
          type="button"
          id={`${id}-t`}
          aria-expanded={open}
          aria-controls={`${id}-p`}
          onClick={onToggle}
          style={compact ? { paddingBottom: open ? 12 : 'clamp(0.75rem,2.2lvh,1.5rem)', transition: `padding-bottom 350ms ${EASE}, color 250ms ${EASE}` } : undefined}
          className={`group flex w-full items-center ${compact ? 'gap-5 text-[clamp(1.125rem,min(1.9vw,3.1lvh),1.75rem)] font-light leading-[1.2] tracking-[0]' : 'gap-3 text-lead'} rounded-tag ${compact ? 'pt-[clamp(0.75rem,2.2lvh,1.5rem)]' : 'py-5'} text-left transition-colors duration-250 motion-reduce:transition-none! focus-visible:outline-2 focus-visible:outline-offset-2 ${v.focus} ${open ? v.open : v.closed}`}
        >
          <span className={`relative size-3.5 shrink-0 ${compact ? (v === V.light ? 'text-brand' : 'text-accent') : ''}`} aria-hidden="true">
            <svg viewBox="0 0 14 14" className="absolute inset-0 transition-[opacity,transform] duration-150 motion-reduce:transition-none" style={{ opacity: open ? 0 : 1, transform: open ? 'scale(.85)' : 'scale(1)' }}>
              <path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <svg viewBox="0 0 14 14" className="absolute inset-0 transition-[opacity,transform] duration-200 motion-reduce:transition-none" style={{ opacity: open ? 1 : 0, transform: open ? 'scale(1)' : 'scale(.85)' }}>
              <path d="M1 7h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </span>
          <span className="text-balance">{q}</span>
        </button>
      </h3>
      <div
        id={`${id}-p`}
        role="region"
        aria-labelledby={`${id}-t`}
        className="grid motion-reduce:transition-none!"
        style={{ gridTemplateRows: open ? '1fr' : '0fr', transition: `grid-template-rows 350ms ${EASE}` }}
      >
        <div className="min-h-0 overflow-hidden" inert={!open}>
          <p
            className={`${compact ? 'pb-[clamp(0.75rem,2.2lvh,1.5rem)] pl-[2.375rem] pr-8 pt-0 text-[16px] leading-6' : 'pb-6 pl-[26px] pr-2 leading-6'} text-base motion-reduce:transition-none! ${v.body}`}
            style={{ opacity: open ? 1 : 0, transform: open ? 'none' : 'translateY(-6px)', transition: `opacity 300ms ${EASE} 50ms, transform 300ms ${EASE} 50ms` }}
          >
            {a}
          </p>
        </div>
      </div>
    </div>
  );
}

export function FaqAccordion({ categories = FAQ_GROUPS, variant = 'inverse', showChips = false, showSearch = false, compact = false, defaultOpenFirst = false, className }: Props) {
  const v = V[variant];
  const uid = useId();
  const [cat, setCat] = useState('all');
  const [raw, setRaw] = useState('');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(defaultOpenFirst ? 'first' : null);

  useEffect(() => {
    const t = setTimeout(() => setQuery(raw.trim().toLowerCase()), 160);
    return () => clearTimeout(t);
  }, [raw]);

  const items = useMemo(() => {
    const pool = categories.filter((c) => cat === 'all' || c.id === cat);
    return pool.flatMap((c) => c.items.map((it, i) => ({ ...it, key: `${c.id}-${i}` }))).filter((it) => !query || `${it.q} ${it.a}`.toLowerCase().includes(query));
  }, [categories, cat, query]);

  return (
    <div className={className}>
      {(showChips || showSearch) && (
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          {showChips && (
            <div role="group" aria-label="FAQ categories" className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none]">
              {[{ id: 'all', label: 'All' }, ...categories].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={cat === c.id}
                  onClick={() => setCat(c.id)}
                  className={`shrink-0 rounded-[4px] px-4 py-2 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.1em] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 ${v.focus} ${cat === c.id ? v.chipOn : v.chipOff}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
          {showSearch && (
            <input
              type="search"
              aria-label="Search questions"
              placeholder="Search questions"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              className={`h-10 w-full rounded-[4px] px-4 text-sm outline-none transition-shadow duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-64 ${v.focus} ${v.input}`}
            />
          )}
        </div>
      )}
      <div role="list">
        {items.map((it, i) => {
          const id = `${uid}-${it.key}`;
          const isOpen = openId === id || (openId === 'first' && i === 0);
          return (
            <div role="listitem" key={it.key}>
              {i > 0 && <div className={`h-px ${v.divider}`} />}
              <Item id={id} q={it.q} a={it.a} open={isOpen} onToggle={() => setOpenId(isOpen ? null : id)} v={v} compact={compact} />
            </div>
          );
        })}
        {items.length === 0 && <p className={`py-8 text-base ${v.empty}`}>No questions match that search.</p>}
      </div>
    </div>
  );
}

export function FaqSection() {
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.to(body.current, {
          opacity: 0,
          scale: 0.94,
          y: -50,
          ease: 'none',
          transformOrigin: '50% 40%',
          scrollTrigger: { trigger: root.current, start: 'bottom 90%', end: 'bottom 20%', scrub: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root }
  );

  return (
    <section ref={root} id="faq" aria-labelledby="faq-heading" className="flex min-h-[100lvh] items-center bg-inverse px-4 pb-6 pt-20 md:px-6 lg:min-h-[100lvh] lg:items-center lg:py-10">
      <div ref={body} className="mx-auto grid w-full max-w-[var(--site-w)] gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-20">
        <div>
          <h2 id="faq-heading" className="text-balance text-[clamp(2rem,9vw,2.75rem)] font-light sm:text-[clamp(2.25rem,4.6vw,4rem)] leading-[1.02] tracking-[0] text-inverse-ink">
            Some frequently asked questions.
          </h2>
          <p className="mt-3 max-w-[34rem] text-[16px] leading-[1.45] sm:mt-5 sm:text-lead text-inverse-ink/60">The short answers about your data, your phone and what Raqm reads.</p>
        </div>
        <div className="border-t border-inverse-line">
          <FaqAccordion variant="inverse" categories={[{ id: 'featured', label: 'Featured', items: FEATURED_FAQS }]} compact defaultOpenFirst />
          <Link
            href="/faq"
            className="group mt-[clamp(1rem,3lvh,2rem)] inline-flex items-center gap-2.5 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.14em] text-inverse-ink transition-colors duration-200 hover:text-accent"
          >
            <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden />
            See all questions
            <span aria-hidden className="transition-transform duration-300 group-hover:translate-x-1">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

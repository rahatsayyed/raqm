'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PostCover } from './PostCover';
import { Chips, SearchPill, fold } from './FilterBar';

export interface PostEntry {
  slug: string;
  title: string;
  description: string;
  tag: string;
  cover: number;
  date: string;
  minutes: number;
}

const slugTag = (t: string) => fold(t).replace(/[^a-z0-9]+/g, '-');

export function PostIndex({ entries }: { entries: PostEntry[] }) {
  const tags = useMemo(() => Array.from(new Set(entries.map((e) => e.tag))), [entries]);
  const [tag, setTag] = useState('all');
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [fading, setFading] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    const read = () => {
      const h = decodeURIComponent(location.hash.replace(/^#tag=/, ''));
      const match = tags.find((t) => slugTag(t) === h);
      setTag(match ? slugTag(match) : 'all');
    };
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, [tags]);

  useEffect(() => {
    const t = setTimeout(() => setQ(input), 160);
    return () => clearTimeout(t);
  }, [input]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setFading(true);
    const t = setTimeout(() => setFading(false), 180);
    return () => clearTimeout(t);
  }, [tag, q]);

  const pick = (id: string) => {
    setTag(id);
    history.replaceState(null, '', id === 'all' ? location.pathname : `#tag=${id}`);
  };

  const needle = fold(q);
  const shown = entries.filter(
    (e) =>
      (tag === 'all' || slugTag(e.tag) === tag) &&
      (!needle || fold(`${e.title} ${e.description} ${e.tag}`).includes(needle)),
  );
  const flat = tag !== 'all' || needle.length > 0;

  const chipItems = [{ id: 'all', label: 'All' }, ...tags.map((t) => ({ id: slugTag(t), label: t }))];

  return (
    <div className="mx-auto w-full max-w-[var(--site-w)] px-4 pb-28 md:px-6 lg:pb-48">
      <div className="relative mb-10 flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center">
        <div className="relative flex min-w-0 flex-1">
          <Chips items={chipItems} active={tag} onPick={pick} label="Filter posts by topic" />
          <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-16 bg-linear-to-l from-canvas to-transparent sm:block" />
        </div>
        <SearchPill value={input} onChange={setInput} label="Search posts" />
      </div>

      <div
        className={`transition-[opacity,transform] duration-[180ms] ease-standard ${fading ? 'translate-y-2 opacity-0' : ''}`}
      >
        {shown.length === 0 ? (
          <p className="rounded-[12px] border border-line bg-surface p-12 text-center text-ink-muted">
            No posts match that. Try another word or clear the filter.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((p, i) => (
              <PostCard key={p.slug} p={p} featured={!flat && i === 0} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function PostCard({ p, featured = false, as: Title = 'h2' }: { p: PostEntry; featured?: boolean; as?: 'h2' | 'h3' }) {
  return (
    <li className={featured ? 'sm:col-span-2 lg:col-span-3' : ''}>
      <Link
        href={`/blog/${p.slug}`}
        className={`group flex h-full overflow-hidden rounded-[12px] border border-line bg-surface p-3 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(hover:hover)]:hover:border-brand ${featured ? 'flex-col lg:flex-row lg:gap-3' : 'flex-col'}`}
      >
        <div className={`relative overflow-hidden rounded-[8px] ${featured ? 'lg:w-[58%]' : ''}`}>
          <PostCover
            variant={p.cover}
            className={`transition-transform duration-[600ms] ease-out [@media(hover:hover)]:group-hover:scale-[1.03] motion-reduce:transition-none ${featured ? 'aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[22rem]' : 'aspect-[340/222]'}`}
          />
        </div>
        <div className={`flex flex-1 flex-col justify-between gap-10 ${featured ? 'p-4 sm:p-6 lg:p-8' : 'px-3 pb-3 pt-5'}`}>
          <div>
            <p className="flex items-center gap-2.5 font-[family-name:var(--font-fira-mono)] text-[11px] uppercase tracking-[0.12em] text-ink-subtle">
              <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden />
              {p.tag}
            </p>
            <Title className={`mt-4 text-balance font-light leading-[1.08] tracking-[0] text-ink ${featured ? 'text-[clamp(1.75rem,2.6vw,2.5rem)]' : 'text-[clamp(1.25rem,1.7vw,1.5rem)]'}`}>
              {p.title}
            </Title>
            {featured && <p className="mt-4 max-w-[44ch] text-[16px] leading-6 text-ink-muted">{p.description}</p>}
          </div>
          <p className="font-[family-name:var(--font-fira-mono)] text-[12px] tracking-[0.04em] text-ink-subtle">
            {p.date} · {p.minutes} min read
          </p>
        </div>
      </Link>
    </li>
  );
}

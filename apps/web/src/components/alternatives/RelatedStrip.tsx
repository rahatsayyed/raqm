import Link from 'next/link';
import { ALTERNATIVES } from '@/content/alternatives';

const LINK =
  'inline-flex h-10 items-center rounded-[4px] border border-line px-4 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.1em] text-ink-muted transition-colors duration-150 hover:border-brand hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none';

export function RelatedStrip({ currentSlug }: { currentSlug: string }) {
  const others = ALTERNATIVES.filter((a) => a.slug !== currentSlug);
  return (
    <nav aria-label="Related pages">
      <ul className="flex flex-wrap gap-2.5">
        <li>
          <Link href="/alternatives" className={LINK}>All alternatives</Link>
        </li>
        {others.map((a) => (
          <li key={a.slug}>
            <Link href={`/alternatives/${a.slug}`} className={LINK}>vs {a.name}</Link>
          </li>
        ))}
        <li>
          <Link href="/compare" className={LINK}>How Raqm differs</Link>
        </li>
        <li>
          <Link href="/download" className={LINK}>Download status</Link>
        </li>
      </ul>
    </nav>
  );
}

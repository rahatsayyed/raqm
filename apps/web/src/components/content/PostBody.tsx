import Link from 'next/link';
import { slugify, type Block } from '@/content/posts';
import { PromoCard } from './PromoCard';

function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(\/[^)]*\))/g).map((part, i) => {
        if (part.startsWith('**')) {
          return (
            <strong key={i} className="font-semibold text-ink">
              {part.slice(2, -2)}
            </strong>
          );
        }
        const link = /^\[([^\]]+)\]\((\/[^)]*)\)$/.exec(part);
        if (link) {
          return (
            <Link key={i} href={link[2]} className="text-ink underline underline-offset-4 hover:text-brand">
              {link[1]}
            </Link>
          );
        }
        return part;
      })}
    </>
  );
}

const MONO = 'font-[family-name:var(--font-fira-mono)]';

export function PostBody({ blocks }: { blocks: Block[] }) {
  return (
    <div className="text-[16px] leading-[1.65] text-ink-muted md:text-[18px]">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'h2': {
            const n = blocks.slice(0, i + 1).filter((x) => x.type === 'h2').length;
            return (
              <h2 key={i} id={slugify(b.text)} className="mt-14 mb-5 scroll-mt-28 border-t border-line pt-7 text-[clamp(1.625rem,2.6vw,2.25rem)] font-light leading-[1.1] tracking-[0] text-ink text-balance">
                <span className={`${MONO} mb-3 block text-[12px] tracking-[0.14em] text-ink-subtle`} aria-hidden="true">
                  {String(n).padStart(2, '0')}
                </span>
                {b.text}
              </h2>
            );
          }
          case 'h3':
            return (
              <h3 key={i} className="mt-9 mb-3 text-[20px] font-medium leading-7 text-ink md:text-[22px]">
                {b.text}
              </h3>
            );
          case 'p':
            return (
              <p key={i} className="mb-6">
                <Inline text={b.text} />
              </p>
            );
          case 'ul':
            return (
              <ul key={i} className="mb-8 border-t border-line">
                {b.items.map((it) => (
                  <li key={it} className="relative border-b border-line py-3.5 pl-6">
                    <span className="absolute left-0 top-[1.55rem] size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
                    <Inline text={it} />
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={i} className="mb-8 border-t border-line">
                {b.items.map((it, n) => (
                  <li key={it} className="grid grid-cols-[2.5rem_minmax(0,1fr)] border-b border-line py-3.5">
                    <span className={`${MONO} text-[13px] leading-[inherit] text-ink-subtle`} aria-hidden="true">
                      {String(n + 1).padStart(2, '0')}
                    </span>
                    <span>
                      <Inline text={it} />
                    </span>
                  </li>
                ))}
              </ol>
            );
          case 'sms':
            return (
              <figure key={i} className="my-8 rounded-[12px] border border-line bg-surface p-4 sm:p-5">
                <figcaption className={`${MONO} mb-3 text-[11px] uppercase leading-4 tracking-[0.12em] text-ink-subtle`}>
                  {b.label}
                </figcaption>
                <blockquote className={`${MONO} w-fit max-w-full rounded-[12px] rounded-bl-[4px] bg-surface-sunken px-4 py-3 text-[13px] leading-6 break-words text-ink sm:text-[14px]`}>
                  {b.text}
                </blockquote>
              </figure>
            );
          case 'callout':
            return (
              <aside key={i} className="my-8 rounded-[12px] border border-line bg-brand-soft p-5 sm:p-6">
                <p className={`${MONO} flex items-center gap-2.5 text-[11px] uppercase tracking-[0.12em] text-ink-muted`}>
                  <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
                  {b.label}
                </p>
                <p className="mt-3 text-[16px] leading-6 text-ink">
                  <Inline text={b.text} />
                </p>
              </aside>
            );
          case 'cta':
            return <PromoCard key={i} className="my-10 lg:hidden" />;
        }
      })}
    </div>
  );
}

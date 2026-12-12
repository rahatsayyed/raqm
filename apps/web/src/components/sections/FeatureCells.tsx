'use client';

import { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { featureCells } from '@/lib/features-data';
import { cn } from './cn';

gsap.registerPlugin(ScrollTrigger);

export function FeatureCells({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from('[data-word]', {
          yPercent: 115,
          duration: 1.2,
          ease: 'expo.out',
          stagger: 0.09,
          scrollTrigger: { trigger: ref.current, start: 'top 75%', toggleActions: 'play none none reset' },
        });
        gsap.from('[data-head]', {
          y: 32,
          opacity: 0,
          duration: 1,
          ease: 'expo.out',
          stagger: 0.12,
          delay: 0.35,
          scrollTrigger: { trigger: ref.current, start: 'top 75%', toggleActions: 'play none none reset' },
        });
        gsap.utils.toArray<HTMLElement>('[data-cell]').forEach((row) => {
          const line = row.querySelector('[data-line]');
          const parts = row.querySelectorAll('[data-part]');
          gsap.fromTo(line, { scaleX: 0 }, { scaleX: 1, ease: 'none', scrollTrigger: { trigger: row, start: 'top 95%', end: 'top 70%', scrub: 0.5 } });
          gsap.fromTo(parts, { y: 40, opacity: 0.1 }, { y: 0, opacity: 1, ease: 'none', stagger: 0.12, scrollTrigger: { trigger: row, start: 'top 95%', end: 'top 68%', scrub: 0.5 } });
          ScrollTrigger.create({ trigger: row, start: 'top 58%', end: 'bottom 42%', toggleClass: { targets: row, className: 'is-active' } });
        });
      });
      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <section id="features" aria-labelledby="features-heading" className={cn('mx-auto w-full max-w-[var(--site-w)] scroll-mt-24 px-4 py-20 md:px-6 lg:py-28', className)}>
      <div ref={ref} className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <h2 id="features-heading" className="text-[clamp(2.25rem,4.6vw,4rem)] font-light leading-[1.02] tracking-[0] text-ink">
            {['The small', 'things,', 'handled.'].map((w) => (
              <span key={w} className="block overflow-hidden pb-[0.1em]">
                <span data-word className="block">{w}</span>
              </span>
            ))}
          </h2>
          <p data-head className="mt-5 max-w-[34rem] text-lead text-ink-muted">Twelve quiet details that keep your numbers honest.</p>
          <p data-head className="mt-8 flex items-center gap-2 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.14em] text-ink-subtle">
            <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden />
            Android first. iPhone is in progress.
          </p>
        </div>
        <ul className="relative border-t border-line">
          {featureCells.map((c, i) => (
            <li key={c.title} data-cell className="group relative">
              <span data-line aria-hidden className="absolute inset-x-0 bottom-0 h-px origin-left bg-line" />
              <div className="grid grid-cols-[2.5rem_1fr] items-baseline gap-x-4 gap-y-1 py-5 transition-[padding] duration-300 ease-out md:grid-cols-[3rem_14rem_1fr] md:py-6 md:group-hover:pl-3 md:group-[.is-active]:pl-3">
                <span data-part className="font-[family-name:var(--font-fira-mono)] text-[12px] tracking-[0.1em] text-ink-subtle transition-colors duration-300 group-hover:text-brand group-[.is-active]:text-brand">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 data-part className="text-[22px] font-light leading-tight tracking-[0] text-ink transition-colors duration-300 group-[.is-active]:text-brand md:text-[26px]">{c.title}</h3>
                <p data-part className="col-start-2 text-[15px] leading-6 text-ink-muted md:col-start-3">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

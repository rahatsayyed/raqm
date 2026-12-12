'use client';

import { useRef, useState } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Link from 'next/link';
import { WidgetPhone } from './feature-cells/WidgetPhone';
import { Count, Live } from './showcase/Live';

gsap.registerPlugin(ScrollTrigger);

const STATS = [
  ['120+', 'bank SMS formats read the moment they arrive'],
  ['0', 'messages ever uploaded to a server'],
  ['7', 'home-screen widgets, resizable and tintable'],
];


function Panel({ side }: { side: 'l' | 'r' }) {
  const left = side === 'l';
  return (
    <div
      data-panel={side}
      className={`absolute inset-y-0 w-1/2 bg-brand will-change-transform max-md:overflow-hidden ${left ? 'left-0' : 'right-0'}`}
    >
      <div data-seam className={`absolute inset-y-0 flex items-center max-md:hidden ${left ? 'right-0' : 'left-0'}`}>
        <p className={`text-[clamp(1.75rem,4.4vw,4.25rem)] font-light leading-[1.02] tracking-[0] text-brand-ink ${left ? 'pr-[0.14em] text-right' : 'pl-[0.14em] text-left'}`}>
          {left ? 'Every SMS, read' : 'right where it lands.'}
        </p>
      </div>
      <div data-seam className={`absolute inset-y-0 flex w-[200%] items-center justify-center px-6 text-center md:hidden ${left ? 'left-0' : 'right-0'}`}>
        <p className="text-balance text-[clamp(2rem,9vw,2.75rem)] font-light leading-[1.05] tracking-[0] text-brand-ink">Every SMS, read<br />right where it lands.</p>
      </div>
    </div>
  );
}

export function FeatureCurtain() {
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const bento = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);

  useGSAP(
    () => {
      const open = () => window.innerWidth / 2 + 40;
      const mm = gsap.matchMedia();
      mm.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
        const cards = gsap.utils.toArray<HTMLElement>('[data-card]', bento.current);
        gsap.set(bento.current, { opacity: 0 });
        gsap.set(cards, { scale: 0.95, y: 16 });
        const tl: gsap.core.Timeline = gsap.timeline({
          defaults: { ease: 'none' },
          onUpdate: () => setRevealed(tl.time() >= 1.9),
          scrollTrigger: { trigger: stage.current, start: 'top top', end: '+=900', pin: true, scrub: 0.4, invalidateOnRefresh: true },
        });
        tl.to('[data-seam]', { opacity: 0, duration: 1.2 }, 0)
          .to('[data-panel="l"]', { x: () => -open(), duration: 4, ease: 'power2.inOut' }, 0)
          .to('[data-panel="r"]', { x: () => open(), duration: 4, ease: 'power2.inOut' }, 0)
          .to(bento.current, { opacity: 1, duration: 1.4 }, 1.4)
          .to(cards, { scale: 1, y: 0, duration: 1.8, stagger: 0.15 }, 1.4)
          .to({}, { duration: 2 });
        gsap.to(body.current, {
          opacity: 0,
          scale: 0.92,
          y: -60,
          ease: 'none',
          transformOrigin: '50% 40%',
          scrollTrigger: { trigger: root.current, start: 'bottom 95%', end: 'bottom 25%', scrub: true },
        });
      });
      mm.add('(min-width: 768px) and (prefers-reduced-motion: reduce)', () => {
        gsap.set('[data-panel="l"]', { x: () => -open() });
        gsap.set('[data-panel="r"]', { x: () => open() });
        gsap.set(bento.current, { opacity: 1 });
        setRevealed(true);
      });
      mm.add('(max-width: 767px) and (prefers-reduced-motion: no-preference)', () => {
        gsap.set(bento.current, { opacity: 1 });
        const tl: gsap.core.Timeline = gsap.timeline({
          defaults: { ease: 'none' },
          onUpdate: () => setRevealed(tl.time() >= 4.2),
          scrollTrigger: { trigger: stage.current, start: 'top top', end: '+=130%', pin: true, anticipatePin: 1, scrub: 0.4, invalidateOnRefresh: true },
        });
        tl.to({}, { duration: 2 }, 0)
          .to('[data-seam]', { opacity: 0, duration: 1.2 }, 2)
          .to('[data-panel="l"]', { x: () => -open(), duration: 4, ease: 'power2.inOut' }, 2)
          .to('[data-panel="r"]', { x: () => open(), duration: 4, ease: 'power2.inOut' }, 2);
        gsap.to(body.current, {
          opacity: 0,
          scale: 0.94,
          y: -40,
          ease: 'none',
          transformOrigin: '50% 40%',
          scrollTrigger: { trigger: root.current, start: 'bottom 95%', end: 'bottom 25%', scrub: true },
        });
      });
      mm.add('(max-width: 767px) and (prefers-reduced-motion: reduce)', () => {
        gsap.set(bento.current, { opacity: 1 });
        gsap.set('[data-panel]', { display: 'none' });
        setRevealed(true);
      });
      return () => mm.revert();
    },
    { scope: root }
  );

  return (
    <section ref={root} className="relative z-10 bg-canvas">
      <div ref={stage} className="relative flex min-h-[100lvh] items-center justify-center max-md:grid max-md:overflow-x-clip md:overflow-hidden">
        <div ref={body} className="relative z-0 mx-auto w-full max-w-[var(--site-w)] px-4 max-md:col-start-1 max-md:row-start-1 max-md:py-section md:px-6">
          <div ref={bento}>
            <Live active={revealed}>
            <div className="grid items-end gap-10 md:grid-cols-2 md:gap-14">
              <div data-card className="flex flex-col gap-8 pb-4 md:pb-10">
                <div>
                  <h2 className="text-[clamp(2rem,9vw,2.75rem)] font-light sm:text-[clamp(2.25rem,4.6vw,3.75rem)] leading-[1.02] tracking-[0] text-ink">Always one glance away.</h2>
                  <p className="mt-5 max-w-[34rem] text-[16px] leading-[1.45] sm:text-lead text-ink-muted">
                    Seven Android widgets keep your safe-to-spend where you will see it, and everything behind them stays on your phone.
                  </p>
                </div>
                <ul className="divide-y divide-line border-y border-line">
                  {STATS.map(([n, label], i) => (
                    <li
                      key={label}
                      className="flex translate-y-3 items-center gap-6 py-4 opacity-0 transition-[opacity,transform] duration-700 ease-out group-data-[live=true]/live:translate-y-0 group-data-[live=true]/live:opacity-100"
                      style={{ transitionDelay: `${250 + i * 140}ms` }}
                    >
                      <span className="w-[5.5rem] shrink-0 font-sans text-[40px] font-light leading-none tracking-[0] text-brand tabular-nums"><Count text={n} delay={300 + i * 140} duration={1100} /></span>
                      <span className="text-[15px] leading-snug text-ink-muted">{label}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href="/features"
                  className="group inline-flex w-fit items-center gap-2.5 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.14em] text-ink transition-colors duration-200 hover:text-brand"
                >
                  <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden />
                  Explore more features
                  <span aria-hidden className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                </Link>
              </div>
              <div data-card className="relative flex items-end self-stretch">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(color-mix(in_oklab,var(--color-ink)_16%,transparent)_1px,transparent_1px)] bg-[length:20px_20px] [mask-image:radial-gradient(closest-side,black,transparent)]"
                />
                <div className="relative w-full lg:[zoom:1.6]">
                  <WidgetPhone />
                </div>
              </div>
            </div>
            </Live>
          </div>
        </div>
        <div className="pointer-events-none z-10 max-md:sticky max-md:top-0 max-md:col-start-1 max-md:row-start-1 max-md:h-[100lvh] max-md:w-full max-md:self-start md:absolute md:inset-0">
          <Panel side="l" />
          <Panel side="r" />
        </div>
      </div>
    </section>
  );
}

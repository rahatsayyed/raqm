'use client';

import { useRef } from 'react';
import Image from 'next/image';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Scaled } from './showcase/Scaled';
import { DesktopDashboard, PhoneHome } from './showcase/screens';

gsap.registerPlugin(ScrollTrigger);

type Props = {
  desktopSrc?: string;
  mobileSrc?: string;
  desktopAlt?: string;
  mobileAlt?: string;
  title?: string;
  body?: string;
};

const DW = 1000;
const DH = 620;
const MW = 280;
const MH = 600;

export function DesktopMobileShowcase({
  desktopSrc,
  mobileSrc,
  desktopAlt = 'Raqm dashboard on a large screen',
  mobileAlt = 'Raqm home screen on a phone',
  title = 'Your data stays on your phone.',
  body = 'Raqm reads your bank messages and sorts them right on your device. No bank login, no cloud account, just a calm view of what already happened.',
}: Props) {
  const root = useRef<HTMLElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from([frame.current, phone.current], {
          y: 80,
          opacity: 0,
          duration: 1.1,
          ease: 'power3.out',
          scrollTrigger: { trigger: frame.current, start: 'top 85%', toggleActions: 'play none none reset' },
        });
      });
      mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
        const next = root.current?.nextElementSibling;
        if (!next || !inner.current) return;
        gsap.fromTo(
          inner.current,
          { scale: 1, opacity: 1 },
          { scale: 0.7, opacity: 0.25, ease: 'none', transformOrigin: '50% 35%', scrollTrigger: { trigger: next, start: 'top bottom', end: 'top top', scrub: true } }
        );
      });
      mm.add('(max-width: 1023px) and (prefers-reduced-motion: no-preference)', () => {
        const el = root.current;
        const next = el?.nextElementSibling;
        if (!el || !next || !inner.current) return;
        const place = () => {
          el.style.position = 'sticky';
          el.style.top = `${Math.min(0, window.innerHeight - el.offsetHeight)}px`;
          el.style.zIndex = '0';
        };
        place();
        const ro = new ResizeObserver(place);
        ro.observe(el);
        window.addEventListener('resize', place);
        gsap.fromTo(
          inner.current,
          { scale: 1, opacity: 1 },
          { scale: 0.8, opacity: 0.25, ease: 'none', transformOrigin: '50% 35%', scrollTrigger: { trigger: next, start: 'top bottom', end: 'top 30%', scrub: true } }
        );
        return () => {
          ro.disconnect();
          window.removeEventListener('resize', place);
          el.style.position = '';
          el.style.top = '';
          el.style.zIndex = '';
        };
      });
      mm.add('(prefers-reduced-motion: reduce)', () => {
        gsap.set([frame.current, phone.current], { opacity: 1, x: 0, y: 0 });
      });
      return () => mm.revert();
    },
    { scope: root }
  );

  return (
    <section ref={root} className="overflow-x-clip bg-canvas py-section lg:sticky lg:top-0 lg:z-0 lg:flex lg:min-h-[100dvh] lg:items-center lg:py-24">
      <div ref={inner} className="mx-auto w-full max-w-[var(--showcase-w)] px-4 md:px-6">
        <div className="mx-auto mb-10 max-w-[1100px] text-center md:mb-14 lg:mb-8">
          <h2 className="text-[clamp(2rem,9vw,2.75rem)] font-light sm:text-[clamp(2.25rem,min(5.5vw,6.5dvh),4.75rem)] leading-[1] tracking-[0] text-ink">{title}</h2>
          <p className="mx-auto mt-5 max-w-[34rem] text-[16px] leading-[1.45] sm:text-lead text-ink-muted">{body}</p>
        </div>

        <div className="group relative mx-auto max-w-[1180px] pb-[14%] md:pb-[3%] lg:flex lg:items-end lg:gap-6 lg:pb-0 lg:w-[min(100%,max(560px,calc((100dvh-380px)*2)))]">
          <div ref={frame} className="lg:min-w-0 lg:flex-1 rounded-[12px] bg-surface-sunken p-2 shadow-ring transition-transform duration-[650ms] ease-out group-hover:-translate-y-1.5 md:p-3">
            <div className="overflow-hidden rounded-[6px] border border-line bg-surface shadow-3">
              <div className="flex items-center gap-2 border-b border-line bg-surface-sunken px-4 py-2.5">
                <span className="size-2.5 rounded-[2px] bg-line" />
                <span className="size-2.5 rounded-[2px] bg-line" />
                <span className="size-2.5 rounded-[2px] bg-line" />
                <span className="mx-auto rounded-[4px] bg-surface px-10 py-0.5 text-[11px] text-ink-subtle shadow-ring">Raqm</span>
              </div>
              {desktopSrc ? (
                <div className="relative" style={{ aspectRatio: `${DW} / ${DH}` }}>
                  <Image src={desktopSrc} alt={desktopAlt} fill sizes="1080px" className="object-cover object-top-left" />
                </div>
              ) : (
                <div role="img" aria-label={desktopAlt}>
                  <Scaled w={DW} h={DH}><DesktopDashboard /></Scaled>
                </div>
              )}
            </div>
          </div>

          <div
            ref={phone}
            className="absolute bottom-0 right-[3%] w-[30%] max-w-[300px] transition-transform duration-[650ms] ease-out group-hover:-translate-y-3 md:right-[-1%] md:w-[27%] lg:static lg:w-[24.4%] lg:shrink-0"
          >
            <div className="rounded-[12px] bg-surface-sunken p-2 shadow-ring md:p-3">
              <div className="overflow-hidden rounded-[6px] border border-line bg-surface shadow-3">
                {mobileSrc ? (
                  <div className="relative" style={{ aspectRatio: `${MW} / ${MH}` }}>
                    <Image src={mobileSrc} alt={mobileAlt} fill sizes="300px" className="object-cover object-top" />
                  </div>
                ) : (
                  <div role="img" aria-label={mobileAlt}>
                    <Scaled w={MW} h={MH}><PhoneHome /></Scaled>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
}

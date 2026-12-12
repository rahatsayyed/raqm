'use client';

import { useEffect, useRef } from 'react';

const ANGLE = -19.1;
const CARD_W = 330;
const CARD_H = 76;
const RADIUS = 4;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Tone = 'amber' | 'slate' | 'green';
const TONES: Record<Tone, string> = {
  amber: 'bg-[#ffb448]/25 text-[#ffd9a0]',
  slate: 'bg-white/15 text-white/85',
  green: 'bg-[#7fd1a8]/25 text-[#b5ecce]',
};

function Card({ letter, title, sub, amount, when, tone, income }: { letter: string; title: string; sub: string; amount: string; when: string; tone: Tone; income?: boolean }) {
  return (
    <div
      data-card
      className="relative size-full overflow-hidden bg-white/[0.09] ring-1 ring-white/20 backdrop-blur-xl shadow-[0_18px_40px_-14px_rgb(0_0_0/0.5)]"
      style={{ borderRadius: RADIUS }}
    >
      <div data-fill className="absolute inset-0 bg-[#f4f1ea] opacity-0" />
      <div data-c className="relative flex size-full items-center gap-3.5 px-4">
        <span className={`flex size-11 shrink-0 items-center justify-center rounded-[4px] text-[16px] font-medium ${TONES[tone]}`}>{letter}</span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-[15px] font-medium leading-tight tracking-[-0.01em] text-white">{title}</span>
          <span className="mt-1 block truncate text-[12.5px] leading-tight text-white/55">{sub}</span>
        </span>
        <span className="text-right">
          <span className={`block text-[15px] font-medium tabular-nums leading-tight ${income ? 'text-[#b5ecce]' : 'text-white'}`}>{amount}</span>
          <span className="mt-1 block text-[11.5px] leading-tight text-white/55">{when}</span>
        </span>
      </div>
    </div>
  );
}

type Spec = { fx: number; fy: number; rot: number; dx: number; dy: number; fadeFrom: number; fadeTo: number; hero?: boolean };

const SPECS: Spec[] = [
  { fx: -1.04, fy: 26, rot: -4, dx: -70, dy: 50, fadeFrom: 0.25, fadeTo: 0.65 },
  { fx: 0, fy: 52, rot: -1.5, dx: 0, dy: 0, fadeFrom: 0.84, fadeTo: 1, hero: true },
  { fx: 1.04, fy: 36, rot: 3, dx: 70, dy: 80, fadeFrom: 0.35, fadeTo: 0.75 },
];

export function HeroCards() {
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let settledAt = Infinity;

    const apply = () => {
      raf = 0;
      if (window.scrollY >= settledAt) return;
      settledAt = Infinity;
      const banner = document.querySelector<HTMLElement>('[data-sms-banner]');
      const sticky = banner?.closest<HTMLElement>('.sticky');
      const fit = document.querySelector<HTMLElement>('[data-phone-fit]');
      const wrap = sticky?.parentElement;
      if (!banner || !sticky || !fit || !wrap) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const wrapTop = window.scrollY + wrap.getBoundingClientRect().top;
      const t = clamp01(window.scrollY / Math.max(1, wrapTop));
      const e = ease(t);

      const br = banner.getBoundingClientRect();
      const st = sticky.getBoundingClientRect().top;
      const fitScale = new DOMMatrix(getComputedStyle(fit).transform).a || 1;
      const targetW = banner.offsetWidth * fitScale;
      const targetH = banner.offsetHeight * fitScale;
      const tx = br.left + br.width / 2;
      const ty = br.top + br.height / 2 - st * (1 - ease(clamp01((t - 0.4) / 0.55)));
      const cw = vw > 760 ? Math.min(CARD_W, vw * 0.28) : Math.min(CARD_W, vw * 0.82);

      SPECS.forEach((spec, i) => {
        const el = refs.current[i];
        if (!el) return;
        const k = spec.hero ? e : Math.min(1, e * 1.05);
        const sx = vw * 0.5 + cw * spec.fx;
        const sy = vh - spec.fy;
        const ex = tx + spec.dx;
        const ey = ty + spec.dy;
        const w = spec.hero ? lerp(cw, targetW, k) : lerp(cw, cw * 0.8, k);
        const h = spec.hero ? lerp(CARD_H, targetH, k) : lerp(CARD_H, CARD_H * 0.8, k);
        const cx = lerp(sx, ex, k);
        const cy = lerp(sy, ey, k);
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        el.style.opacity = String(1 - clamp01((t - spec.fadeFrom) / (spec.fadeTo - spec.fadeFrom)));
        el.style.transform = `translate(${cx - w / 2}px, ${cy - h / 2}px) rotate(${lerp(spec.rot, ANGLE, k)}deg)`;
        const content = el.querySelector<HTMLElement>('[data-c]');
        if (content) content.style.opacity = spec.hero ? String(1 - clamp01((t - 0.55) / 0.3)) : '1';
        const card = el.querySelector<HTMLElement>('[data-card]');
        if (card) card.style.borderRadius = `${spec.hero ? lerp(RADIUS, 12, clamp01((t - 0.4) / 0.4)) : RADIUS}px`;
        const fill = el.querySelector<HTMLElement>('[data-fill]');
        if (fill) fill.style.opacity = spec.hero ? String(clamp01((t - 0.5) / 0.35)) : '0';
      });

      banner.style.opacity = String(clamp01((t - 0.78) / 0.2));
      if (t >= 1) settledAt = wrapTop;
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onResize = () => {
      settledAt = Infinity;
      onScroll();
    };
    apply();
    const late = window.setTimeout(apply, 400);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const cards = [
    { letter: 'U', title: 'Uber', sub: 'Transport · HDFC Card', amount: '−₹280', when: '9:12 AM', tone: 'slate' as Tone },
    { letter: 'S', title: 'Swiggy', sub: 'Food · HDFC Card', amount: '−₹420', when: 'Just now', tone: 'amber' as Tone },
    { letter: '₹', title: 'Salary', sub: 'Income · HDFC', amount: '+₹85,000', when: 'Today', tone: 'green' as Tone, income: true },
  ];

  return (
    <div aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-30 motion-reduce:hidden">
      {cards.map((c, i) => (
        <div
          key={c.title}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className="absolute left-0 top-0 origin-center will-change-transform"
        >
          <div className="bracket-in size-full" style={{ animationDelay: `${450 + i * 100}ms` }}>
            <Card {...c} />
          </div>
        </div>
      ))}
    </div>
  );
}

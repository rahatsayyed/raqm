'use client';

import { useEffect, useRef, useState } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { RaqmMark } from '@/components/RaqmMark';
import { lenisInstance, scrollState } from '@/components/SmoothScrollProvider';
import { SAMPLE_CATEGORIES, SAMPLE_DASHBOARD, SAMPLE_TRANSACTIONS, type SampleCategory } from '@/lib/sample-transactions';

gsap.registerPlugin(ScrollTrigger);

const tx = SAMPLE_TRANSACTIONS[0];
const tx2 = SAMPLE_TRANSACTIONS[1];
const tx3 = SAMPLE_TRANSACTIONS[2];
const d = SAMPLE_DASHBOARD;
const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const dashOffset = RING_CIRCUMFERENCE * (1 - d.usedPct / 100);
const NOTE_TEXT = 'Team lunch after standup';
const MAP_IMAGE_URL = '/images/koramangala-map.webp';

function formatBodyTime(d: Date) {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

function formatSmsDate(d: Date) {
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  const year = String(d.getFullYear()).slice(-2);
  return `${day}-${month}-${year}`;
}

function stripSign(amount: string) {
  return amount.replace(/^[+\-−]\s*/, '');
}

const STEPS = [
  { number: '01', caption: 'Payment happens', side: 'left', x: 44, y: 108 },
  { number: '02', caption: 'Raqm reads it', side: 'right', x: 216, y: 108 },
  { number: '03', caption: 'Upgraded, instantly', side: 'left', x: 60, y: 108 },
  { number: '04', caption: 'Add a note, a tag', side: 'right', x: 190, y: 196 },
  { number: '05', caption: 'Tagged with place', side: 'left', x: 80, y: 330 },
  { number: '06', caption: 'Always in view', side: 'right', x: 208, y: 116 },
] as const;

const CALLOUT_INK_PX = 8;
const CALLOUT_REACH_PX = 112;
const FRAME_W = 264;

const KEY_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

function MessageMark() {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-tag bg-surface-sunken text-ink-subtle">
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
        <path
          d="M4 5h16v11H9l-4 4V5Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function SpinnerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 animate-spin text-brand" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function CategoryIcon({ kind }: { kind: SampleCategory }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-brand-soft text-brand">
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
        {kind === 'food' && <path {...common} d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 1.5-3 4-3 7v3h3" />}
        {kind === 'transport' && <path {...common} d="M5 16V11l2-5h10l2 5v5H5ZM5 11h14M8 19v-3M16 19v-3" />}
        {kind === 'shopping' && <path {...common} d="M5 8h14l-1 13H6L5 8ZM9 10V7a3 3 0 0 1 6 0v3" />}
        {kind === 'groceries' && <path {...common} d="M3 10h18l-2 10H5L3 10Zm5 0 3-6m4 6 3-6M9 14v3m6-3v3" />}
      </svg>
    </span>
  );
}

function PinIcon({ className = 'text-brand' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 ${className}`} aria-hidden="true">
      <path
        d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="9.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function NoteIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true">
      <path
        d="M6 3h9l3 3v15H6V3Z M15 3v3h3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronDown() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
      <path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TrendDownIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3" aria-hidden="true">
      <path d="m3 7 7 7 4-4 7 7M21 12v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EnterIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
      <path d="M19 6v6H8l3-3M8 12l3 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MiniKeyboard({
  keyboardRef,
  registerKeyRef,
}: {
  keyboardRef: React.RefObject<HTMLDivElement | null>;
  registerKeyRef: (char: string, el: HTMLSpanElement | null) => void;
}) {
  const keyClass = 'flex h-6 flex-1 items-center justify-center rounded-tag bg-surface font-sans text-[9px] lowercase text-ink-muted';
  return (
    <div ref={keyboardRef} className="absolute inset-x-0 bottom-0 z-20 bg-surface-sunken border-t border-line pb-2 pt-0">
      <div className="flex items-center divide-x divide-line border-b border-line px-2 py-1 font-sans text-[9px] text-ink-subtle">
        <span className="flex-1 px-1 text-center">Team</span>
        <span className="flex-1 px-1 text-center">Lunch</span>
        <span className="flex-1 px-1 text-center">Standup</span>
      </div>
      <div className="px-1 pt-1.5">
        {KEY_ROWS.map((row, i) => (
          <div key={i} className="mb-1 flex justify-center gap-[3px]" style={i === 1 ? { paddingLeft: '4%', paddingRight: '4%' } : undefined}>
            {i === 2 && <span className="flex h-6 flex-[1.4] items-center justify-center rounded-tag bg-surface font-sans text-[9px] text-ink-subtle">⇧</span>}
            {row.map((k) => (
              <span
                key={k}
                ref={(el) => registerKeyRef(k, el)}
                className={keyClass}
                style={{ transformOrigin: 'center' }}
              >
                {k}
              </span>
            ))}
            {i === 2 && <span className="flex h-6 flex-[1.4] items-center justify-center rounded-tag bg-surface font-sans text-[9px] text-ink-subtle">⌫</span>}
          </div>
        ))}
        <div className="mt-1 flex justify-center gap-[3px]">
          <span className="flex h-6 flex-1 items-center justify-center rounded-tag bg-surface font-sans text-[9px] text-ink-subtle">,</span>
          <span ref={(el) => registerKeyRef(' ', el)} className="flex h-6 flex-[5] items-center justify-center rounded-tag bg-surface" style={{ transformOrigin: 'center' }}>
            <span className="font-sans text-[8px] text-ink-subtle">English (India)</span>
          </span>
          <span className="flex h-6 flex-1 items-center justify-center rounded-tag bg-surface font-sans text-[9px] text-ink-subtle">.</span>
          <span className="flex h-6 flex-[1.3] items-center justify-center rounded-tag bg-brand text-brand-ink">
            <EnterIcon />
          </span>
        </div>
      </div>
    </div>
  );
}


const HOME_ICONS = ['#F2A58E', '#8EC1EC', '#F4CF6B', '#8FD3AE', '#B7A8EC', '#EF8FA8', '#7FCBC8', '#E9A35F', '#9FB4F0', '#C9D77A', '#F0B7D6', '#86C7E3'];
const DOCK_ICONS = ['#5FBF8F', '#6FA8F0', '#F08A6B', '#B79AF0'];

const SCREEN_MATRIX = 'matrix(0.944634,-0.327849,0.322362,0.946615,22.5692,88.2958)';

const tokClass = 'rounded-[3px] px-[2px] -mx-[2px]';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// Scroll progress at which the timeline reaches each step's transition (index 0 = start, last = end).
const P_ANCHORS = [0.03, 0.17, 0.32, 0.47, 0.62, 0.77, 0.93];

function stepForProgress(p: number) {
  return Math.min(STEPS.length - 1, Math.max(0, Math.floor((p - 0.05) / 0.15)));
}

function frameScale() {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  if (vw >= 1024) return (vh - 150) / 590;
  return Math.min((vh - 250) / 590, (vw - 16) / FRAME_W);
}

export function HowItWorksPhone() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const captionsRef = useRef<HTMLDivElement>(null);
  const calloutsRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const screenARef = useRef<HTMLDivElement>(null);
  const raqmTileRef = useRef<HTMLSpanElement>(null);
  const launchRef = useRef<HTMLDivElement>(null);
  const launchMarkRef = useRef<HTMLDivElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const plainRef = useRef<HTMLDivElement>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const scanLineRef = useRef<HTMLDivElement>(null);
  const scanLabelRef = useRef<HTMLDivElement>(null);
  const upgradedRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const locationRowRef = useRef<HTMLDivElement>(null);
  const noteBoxRef = useRef<HTMLDivElement>(null);
  const noteTextWrapRef = useRef<HTMLSpanElement>(null);
  const keyboardRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLSpanElement>(null);
  const dashboardRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const keyElRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  // null until mount keeps the server-render and first client paint identical (no hydration
  // mismatch); the clock/date/month then go live and keep ticking from there.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  const bodyTime = now ? formatBodyTime(now) : '10:24 AM';
  const smsDate = now ? formatSmsDate(now) : '27-Sep-26';
  const monthName = now ? now.toLocaleDateString('en-US', { month: 'long' }) : 'September';
  const prevMonthName = now
    ? new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString('en-US', { month: 'long' })
    : 'August';

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const wrap = wrapRef.current;
        const fit = fitRef.current;
        const overlay = overlayRef.current;
        const captions = captionsRef.current;
        const callouts = calloutsRef.current;
        const dots = dotsRef.current?.querySelectorAll<HTMLElement>('[data-dot-fill]') ?? [];
        const noteTextWrap = noteTextWrapRef.current;
        if (!wrap || !fit || !overlay || !captions || !callouts || !noteTextWrap) return;

        const noteFullWidth = noteTextWrap.scrollWidth;
        const endFade = wrap.querySelector<HTMLElement>('[data-end-fade]');
        const pillItems = captions.querySelectorAll<HTMLElement>('[data-pill]');
        const calloutEls = callouts.querySelectorAll<HTMLElement>('[data-callout]');
        const rail = railRef.current;
        const railCaps = rail ? Array.from(rail.querySelectorAll<HTMLElement>('[data-rail-cap]')) : [];
        const railFills = rail ? Array.from(rail.querySelectorAll<HTMLElement>('[data-rail-fill]')) : [];
        const railNum = rail?.querySelector<HTMLElement>('[data-rail-num]');
        const tokEls = wrap.querySelectorAll<HTMLElement>('[data-tok]');
        const chipEls = wrap.querySelectorAll<HTMLElement>('[data-chip]');

                gsap.set(detailRef.current, { yPercent: 100, opacity: 0 });
        gsap.set(dashboardRef.current, { xPercent: 100, opacity: 0 });
        gsap.set(bannerRef.current, { opacity: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0 });
        gsap.set(scanRef.current, { opacity: 0 });
        gsap.set(scanLabelRef.current, { opacity: 0, y: 6 });
        gsap.set(chipEls, { opacity: 0, y: 8, scale: 0.9 });
        gsap.set(tokEls, { backgroundImage: 'linear-gradient(rgb(255 180 72 / 0.55), rgb(255 180 72 / 0.55))', backgroundRepeat: 'no-repeat', backgroundSize: '0% 100%' });
        gsap.set(upgradedRef.current, { opacity: 0, scale: 0.92 });
        gsap.set(locationRowRef.current, { opacity: 0, y: 8 });
        gsap.set(noteBoxRef.current, { opacity: 0, y: 8 });
        gsap.set(keyboardRef.current, { yPercent: 100, autoAlpha: 0 });
        gsap.set(noteTextWrap, { width: 0 });
        gsap.set(tagRef.current, { opacity: 0, y: 4 });
        gsap.set(captions, { opacity: 0 });
        gsap.set(callouts, { opacity: 0 });
        if (rail) gsap.set(rail, { opacity: 0 });
        gsap.set(railCaps, { opacity: 0, y: 14 });
        pillItems.forEach((el, i) => gsap.set(el, { opacity: i === 0 ? 1 : 0 }));
        calloutEls.forEach((el) => {
          const [dot, line, label] = Array.from(el.children);
          gsap.set(dot, { scale: 0 });
          gsap.set(line, { scaleX: 0, transformOrigin: el.dataset.side === 'left' ? 'right center' : 'left center' });
          gsap.set(label, { opacity: 0, y: 6 });
        });

        let activeStep = -1;
        const setStep = (index: number) => {
          if (index === activeStep) return;
          activeStep = index;
          railCaps.forEach((el, i) => gsap.to(el, { opacity: i === index ? 1 : 0, y: i === index ? 0 : i < index ? -14 : 14, duration: 0.45, ease: 'power3.out', overwrite: true }));
          railFills.forEach((el, i) => gsap.to(el, { scaleX: i <= index ? 1 : 0, duration: 0.5, ease: 'power3.out', overwrite: true }));
          if (railNum) railNum.textContent = String(index + 1).padStart(2, '0');
          dots.forEach((dot, i) => gsap.to(dot, { width: i <= index ? '100%' : '0%', duration: 0.3, overwrite: true }));
          pillItems.forEach((el, i) => gsap.to(el, { opacity: i === index ? 1 : 0, duration: 0.3, ease: 'power1.inOut', overwrite: true }));
          calloutEls.forEach((el, i) => {
            const [dot, line, label] = Array.from(el.children);
            if (i === index) {
              gsap.to(dot, { scale: 1, duration: 0.15, overwrite: true });
              gsap.to(line, { scaleX: 1, duration: 0.3, ease: 'power2.out', overwrite: true });
              gsap.to(label, { opacity: 1, y: 0, duration: 0.25, delay: 0.15, overwrite: true });
            } else {
              gsap.to(dot, { scale: 0, duration: 0.2, overwrite: true });
              gsap.to(label, { opacity: 0, y: 6, duration: 0.2, overwrite: true });
              gsap.to(line, { scaleX: 0, duration: 0.2, overwrite: true });
            }
          });
        };
        setStep(0);

        const tl = gsap.timeline({ paused: true });

        tl.to({}, { duration: 0.5 });

        // 01 -> 02: scan reveal
        tl.addLabel('a1')
          .to(scanRef.current, { opacity: 1, duration: 0.12 })
          .to(scanLabelRef.current, { opacity: 1, y: 0, duration: 0.15 }, '<')
          .fromTo(scanLineRef.current, { x: -100 }, { x: () => (bannerRef.current?.offsetWidth ?? 216) + 10, duration: 0.9, ease: 'none' }, '<')
          .to(chipEls, { opacity: 1, y: 0, scale: 1, duration: 0.14, ease: 'back.out(2)', stagger: 0.12 }, '<0.12')
          .to({}, { duration: 0.3 });

        const banner = bannerRef.current;
        tokEls.forEach((tok) => {
          let x = 0;
          for (let el: HTMLElement | null = tok; el && el !== banner; el = el.offsetParent as HTMLElement | null) x += el.offsetLeft;
          const at = Math.max(0, Math.min(0.9, ((x + tok.offsetWidth * 0.5 + 100) / ((banner?.offsetWidth ?? 216) + 110)) * 0.9 - 0.02));
          tl.to(tok, { backgroundSize: '100% 100%', color: 'var(--color-ink)', fontWeight: 600, duration: 0.18, ease: 'power2.out' }, `a1+=${at.toFixed(3)}`);
        });

        // 02 -> 03: banner upgrades, with a little pop of delight
        tl.addLabel('a2')
          .to(plainRef.current, { opacity: 0, duration: 0.1 })
          .to(scanRef.current, { opacity: 0, duration: 0.1 }, '<')
          .to(chipEls, { opacity: 0, duration: 0.1 }, '<')
          .to(scanLabelRef.current, { opacity: 0, y: -6, duration: 0.1 }, '<')
          .to(upgradedRef.current, { opacity: 1, scale: 1, duration: 0.22, ease: 'back.out(2)' }, '<')
          .to({}, { duration: 0.45 });

        // 03 -> 04: push transition, whole lock screen -> transaction detail
        const tile = raqmTileRef.current;
        const launch = launchRef.current;
        const launchMark = launchMarkRef.current;
        const stage = launch?.parentElement;
        if (tile && launch && launchMark && stage) {
          let tx = 0;
          let ty = 0;
          for (let el: HTMLElement | null = tile; el && el !== stage; el = el.offsetParent as HTMLElement | null) {
            tx += el.offsetLeft;
            ty += el.offsetTop;
          }
          gsap.set(launch, { left: tx, top: ty, width: tile.offsetWidth, height: tile.offsetHeight, borderRadius: 11, opacity: 0 });
          tl.addLabel('a3')
            .to(tile, { scale: 0.86, duration: 0.12, ease: 'power1.out' })
            .set(launch, { opacity: 1 })
            .to(launch, { left: 0, top: 0, width: stage.offsetWidth, height: stage.offsetHeight, borderRadius: 0, duration: 0.42, ease: 'power3.inOut' })
            .to(launchMark, { height: 92, duration: 0.42, ease: 'power3.inOut' }, '<')
            .fromTo(screenARef.current, { opacity: 1 }, { opacity: 0, duration: 0.001, immediateRender: false })
            .fromTo(detailRef.current, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.001, immediateRender: false })
            .to(launch, { opacity: 0, duration: 0.28, ease: 'power1.out' })
            .to(noteBoxRef.current, { opacity: 1, y: 0, duration: 0.2 }, '<0.1')
            .to({}, { duration: 0.35 });
        } else {
          tl.addLabel('a3')
            .fromTo(screenARef.current, { yPercent: 0, opacity: 1 }, { yPercent: -100, opacity: 0, duration: 0.3, ease: 'power2.in', immediateRender: false })
            .fromTo(detailRef.current, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.32, ease: 'power2.out', immediateRender: false }, '<0.05')
            .to(noteBoxRef.current, { opacity: 1, y: 0, duration: 0.2 }, '<0.15')
            .to({}, { duration: 0.35 });
        }

        // Keyboard rises, text types itself key by key (with a press flash per key), keyboard drops, tag lands
        const noteBlockStart = tl.duration();
        tl.to(keyboardRef.current, { yPercent: 0, autoAlpha: 1, duration: 0.32, ease: 'power2.out' }).to(noteTextWrap, {
          width: noteFullWidth,
          duration: 0.8,
          ease: 'none',
        });

        const typingStart = noteBlockStart + 0.32;
        const typingDuration = 0.8;
        const chars = NOTE_TEXT.toLowerCase().split('');
        chars.forEach((ch, i) => {
          const keyEl = keyElRefs.current[ch];
          if (!keyEl) return;
          const at = typingStart + (i / Math.max(1, chars.length - 1)) * typingDuration;
          tl.to(keyEl, { scale: 0.85, backgroundColor: 'var(--color-brand-soft)', duration: 0.035, yoyo: true, repeat: 1 }, at);
        });

        tl.to(keyboardRef.current, { yPercent: 100, duration: 0.28, ease: 'power2.in' }, '+=0.05')
          .to(tagRef.current, { opacity: 1, y: 0, duration: 0.16 }, '<0.1')
          .set(keyboardRef.current, { autoAlpha: 0 }, '>')
          .to({}, { duration: 0.2 });

        // Location card reveals with the map
        tl.addLabel('a4')
          .to(locationRowRef.current, { opacity: 1, y: 0, duration: 0.22 })
          .to({}, { duration: 0.3 });

        // 05 -> 06: push transition, detail -> dashboard
        tl.addLabel('a5')
          .fromTo(detailRef.current, { xPercent: 0, opacity: 1 }, { xPercent: -100, opacity: 0, duration: 0.3, ease: 'power2.in', immediateRender: false })
          .fromTo(dashboardRef.current, { xPercent: 100, opacity: 0 }, { xPercent: 0, opacity: 1, duration: 0.35, ease: 'power2.out', immediateRender: false }, '<0.05')
          .to({}, { duration: 0.85 });

        const anchorTimes = [0, tl.labels.a1, tl.labels.a2, tl.labels.a3, tl.labels.a4, tl.labels.a5, tl.duration()];
        const timeForProgress = (p: number) => {
          if (p <= P_ANCHORS[0]) return 0;
          for (let i = 1; i < P_ANCHORS.length; i++) {
            if (p <= P_ANCHORS[i]) {
              const k = (p - P_ANCHORS[i - 1]) / (P_ANCHORS[i] - P_ANCHORS[i - 1]);
              return anchorTimes[i - 1] + k * (anchorTimes[i] - anchorTimes[i - 1]);
            }
          }
          return anchorTimes[anchorTimes.length - 1];
        };

        // completed is set only by onLeave (bottom passed the viewport top), never from progress.
        let completed = false;
        let staticMode = false;
        let range = 1;
        let wrapDocTop = 0;

        const measure = () => {
          range = Math.max(1, wrap.offsetHeight - window.innerHeight);
          wrapDocTop = window.scrollY + wrap.getBoundingClientRect().top;
        };

        const update = () => {
          if (staticMode) {
            // Reset once the phone top drops to mid-viewport (~50% of it still visible).
            if (fit.getBoundingClientRect().top >= window.innerHeight * 0.5) exitStatic();
            return;
          }
          const p = (window.scrollY - wrapDocTop) / range;
          if (p <= 0) completed = false;
          const engage = clamp01(p / 0.03);
          const exit = clamp01((p - 0.93) / 0.06);
          const scale = frameScale() * (0.93 + 0.07 * engage - 0.1 * exit);
          const y = -12 + 12 * engage + 48 * exit;

          fit.style.transform = `translateY(${y}px) scale(${scale})`;
          overlay.style.opacity = '1';
          if (endFade) endFade.style.opacity = String(clamp01((p - 0.85) / 0.1));
          const uiOpacity = String(engage * (1 - exit));
          captions.style.opacity = uiOpacity;
          callouts.style.opacity = uiOpacity;
          if (rail) rail.style.opacity = uiOpacity;
          if (headingRef.current) headingRef.current.style.opacity = uiOpacity;
          tl.time(timeForProgress(clamp01(p)), false);
          setStep(stepForProgress(clamp01(p)));
        };

        const jumpTo = (y: number) => {
          if (lenisInstance) lenisInstance.scrollTo(y, { immediate: true, force: true });
          else window.scrollTo(0, y);
        };

        const exitStatic = () => {
          if (!staticMode) return;
          staticMode = false;
          completed = false;
          wrap.style.height = '';
          if (stickyRef.current) stickyRef.current.style.position = '';
          ScrollTrigger.refresh();
          update();
        };

        const enterStatic = () => {
          const sticky = stickyRef.current;
          if (!sticky) return;
          staticMode = true;
          const bottomBefore = wrap.getBoundingClientRect().bottom;
          wrap.style.height = 'auto';
          sticky.style.position = 'relative';
          fit.style.transform = `scale(${frameScale()})`;
          overlay.style.opacity = '1';
          overlay.style.maskImage = 'none';
          overlay.style.webkitMaskImage = 'none';
          if (endFade) endFade.style.opacity = '1';
          captions.style.opacity = '0';
          callouts.style.opacity = '0';
          if (rail) rail.style.opacity = '0';
          if (headingRef.current) headingRef.current.style.opacity = '0';
          tl.time(tl.duration(), false);
          gsap.set(bannerRef.current, { opacity: 1 });
          setStep(STEPS.length - 1);

          jumpTo(window.scrollY + (wrap.getBoundingClientRect().bottom - bottomBefore));
          ScrollTrigger.refresh();
        };

        const st = ScrollTrigger.create({
          trigger: wrap,
          start: 'top bottom',
          end: 'bottom top',
          invalidateOnRefresh: true,
          onUpdate: update,
          onRefresh: () => {
            if (!staticMode) measure();
            update();
          },
          onEnter: () => {
            completed = false;
            exitStatic();
          },
          onLeave: () => {
            completed = true;
            update();
          },
          onEnterBack: () => {
            if (completed && !staticMode && !scrollState.programmatic) enterStatic();
          },
          onLeaveBack: () => {
            completed = false;
            exitStatic();
          },
        });
        measure();
        update();

        return () => {
          staticMode = false;
          wrap.style.height = '';
          if (stickyRef.current) stickyRef.current.style.position = '';
          st.kill();
          tl.kill();
          fit.style.transform = '';
          overlay.style.opacity = '';
          if (endFade) endFade.style.opacity = '';
          if (headingRef.current) headingRef.current.style.opacity = '';
        };
      });

      mm.add('(prefers-reduced-motion: reduce)', () => {
        gsap.set([screenARef.current, scanLabelRef.current, scanRef.current, upgradedRef.current], { opacity: 0 });
        gsap.set(keyboardRef.current, { yPercent: 100, autoAlpha: 0 });
        gsap.set(detailRef.current, { xPercent: -100, yPercent: 0, opacity: 0 });
        gsap.set(dashboardRef.current, { xPercent: 0, opacity: 1 });
      });

      return () => mm.revert();
    },
    { scope: wrapRef }
  );

  return (
    <div className="w-full">
      <div ref={wrapRef} className="pointer-events-none relative h-[320vh] sm:h-[460vh] motion-reduce:h-auto sm:motion-reduce:h-auto">
        <div ref={stickyRef} className="sticky top-0 flex h-[100lvh] items-center justify-center overflow-hidden pt-52 lg:pt-28 motion-reduce:static motion-reduce:h-auto motion-reduce:overflow-visible motion-reduce:py-12">
          <h2 ref={headingRef as unknown as React.RefObject<HTMLHeadingElement>} className="sr-only">
            How it works: one SMS, quietly upgraded
          </h2>
          <div ref={overlayRef} aria-hidden="true" className="absolute inset-0 z-10 bg-[color-mix(in_srgb,var(--color-brand)_70%,black)] bg-[image:radial-gradient(70%_55%_at_50%_55%,rgb(255_255_255/0.06),transparent)] opacity-0 motion-reduce:hidden" />

          <div ref={railRef} aria-hidden="true" className="pointer-events-none absolute left-5 top-24 z-30 lg:left-[140px] lg:top-28 motion-reduce:hidden">
            <div className="flex items-center gap-3 font-[family-name:var(--font-fira-mono)] text-[11px] uppercase tracking-[0.16em] text-accent">
              <span data-rail-num>01</span>
              <span className="h-px w-6 bg-accent/60" />
              <span className="text-white/45">{String(STEPS.length).padStart(2, '0')}</span>
            </div>
            <div className="relative mt-2 h-[44px] w-[calc(100vw-40px)] overflow-hidden lg:mt-3 lg:h-[128px] lg:w-[280px]">
              {STEPS.map((step) => (
                <span key={step.number} data-rail-cap className="absolute inset-x-0 top-0 block font-sans text-[34px] font-light leading-[44px] tracking-[0] text-white lg:text-[54px] lg:leading-[62px]">
                  {step.caption}
                </span>
              ))}
            </div>
          </div>

          <div ref={fitRef} data-phone-fit className="relative z-20 flex flex-col items-center motion-reduce:[zoom:1.2]">
            <div className="relative h-[520px] w-[264px]">
              <div className="absolute z-10" style={{ left: -90.9, top: -44.4, width: 876.8, height: 852.1 }}>
                <div className="flex flex-col overflow-hidden rounded-[34px] bg-canvas" style={{ width: 240, height: 539.6, transformOrigin: '0 0', transform: SCREEN_MATRIX }}>
                  <div className="relative min-h-0 flex-1 overflow-hidden">
                    <div ref={launchRef} aria-hidden="true" className="pointer-events-none absolute z-20 flex items-center justify-center overflow-hidden bg-brand opacity-0">
                      <div ref={launchMarkRef} className="flex h-[22px] items-center justify-center">
                        <RaqmMark className="h-full w-auto" />
                      </div>
                    </div>
                    {/* Screen A: lock screen with morphing notification banner */}
                    <div ref={screenARef} className="absolute inset-0 flex flex-col items-center overflow-hidden px-3 pt-3">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-[linear-gradient(165deg,color-mix(in_srgb,var(--color-brand)_22%,white),color-mix(in_srgb,var(--color-brand)_45%,#d4e6dd)_60%,color-mix(in_srgb,var(--color-brand)_60%,#bcd6ca))]"
                      />
                      <div aria-hidden="true" data-home-grid className="pointer-events-none absolute inset-x-5 top-[15.5rem] grid grid-cols-4 gap-x-3 gap-y-4">
                        {HOME_ICONS.map((c, i) =>
                          i === HOME_ICONS.length - 1 ? (
                            <span key={i} className="relative mx-auto flex flex-col items-center">
                              <span ref={raqmTileRef} className="flex size-9 items-center justify-center rounded-[11px] bg-brand shadow-[0_2px_5px_rgb(0_0_0/0.15)]">
                                <RaqmMark className="h-[22px] w-auto" />
                              </span>
                              <span className="absolute top-full mt-0.5 font-sans text-[8px] font-medium leading-none text-white">Raqm</span>
                            </span>
                          ) : (
                            <span key={i} className="mx-auto size-9 rounded-[11px] shadow-[0_2px_5px_rgb(0_0_0/0.15)]" style={{ background: c }} />
                          ),
                        )}
                      </div>
                      <div aria-hidden="true" className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-between rounded-[22px] bg-white/35 px-4 py-2.5 backdrop-blur-sm">
                        {DOCK_ICONS.map((c, i) => (
                          <span key={i} className="size-9 rounded-[11px] shadow-[0_2px_5px_rgb(0_0_0/0.15)]" style={{ background: c }} />
                        ))}
                      </div>
                      <span aria-hidden="true" className="absolute bottom-1.5 left-1/2 h-1 w-20 -translate-x-1/2 rounded-full bg-ink/40" />
                      <div
                        ref={bannerRef}
                        data-sms-banner
                        className="absolute inset-x-3 top-3 rounded-[12px] bg-[#f4f1ea] p-3 shadow-[0_8px_24px_rgb(0_0_0/0.25)]"
                      >
                        <div ref={plainRef} className="relative flex items-start gap-2">
                          <MessageMark />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-sans text-xs font-semibold text-ink">{tx.source}</span>
                              <span className="shrink-0 font-sans text-[9px] text-ink-subtle">now</span>
                            </div>
                            <p className="mt-0.5 font-sans text-[9.5px] leading-snug text-ink-muted">
                              Rs.<span data-tok className={tokClass}>420.00</span> debited from A/c <span data-tok className={tokClass}>XX2461</span> on {smsDate} to VPA{' '}
                              <span data-tok className={tokClass}>swiggy@ybl</span>. Avl Bal Rs.24,560.00
                            </p>
                          </div>
                        </div>

                        <div ref={scanRef} className="pointer-events-none absolute inset-0 overflow-hidden rounded-[12px]">
                          <span className="absolute inset-0 rounded-[12px] shadow-[inset_0_0_0_1.5px_rgb(255_180_72/0.6)]" />
                          <div ref={scanLineRef} className="absolute inset-y-[-12%] left-0 w-24 -skew-x-[14deg] bg-[linear-gradient(90deg,transparent,rgb(255_180_72/0.18)_55%,rgb(255_180_72/0.55)_92%,rgb(255_226_170/0.95))] shadow-[6px_0_18px_2px_rgb(255_180_72/0.55)]" />
                        </div>

                        <div ref={upgradedRef} className="absolute inset-2.5 flex items-center gap-2">
                          <CategoryIcon kind={tx.kind} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-sans text-xs font-semibold text-ink">{tx.merchant}</span>
                              <span className="shrink-0 font-sans tabular-nums text-xs font-semibold text-ink">{stripSign(tx.amount)}</span>
                            </div>
                            <div className="mt-0.5 truncate font-sans text-[10px] text-ink-subtle">
                              {tx.source} · {tx.category} · {bodyTime}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div ref={scanLabelRef} className="absolute inset-x-0 top-[8.25rem] flex flex-col items-center gap-2">
                        <span className="flex items-center gap-2">
                          <SpinnerIcon />
                          <span className="font-sans text-[11px] font-medium text-ink-muted">Parsing on-device…</span>
                        </span>
                        <div className="flex flex-wrap justify-center gap-1.5 px-3 lg:hidden">
                          {[
                            ['Amount', '₹420.00'],
                            ['Account', 'XX2461'],
                            ['Merchant', 'Swiggy'],
                          ].map(([k, v]) => (
                            <span key={k} data-chip className="flex flex-col rounded-[4px] border border-line bg-surface px-2 py-1 shadow-1">
                              <span className="font-sans text-[7px] uppercase tracking-wider text-ink-subtle">{k}</span>
                              <span className="font-sans text-[10px] font-semibold tabular-nums text-ink">{v}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                    </div>

                    {/* Screen B: transaction detail */}
                    <div ref={detailRef} className="absolute inset-0 flex flex-col px-3 pt-8">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-pill bg-surface-sunken text-ink-subtle">
                          <svg viewBox="0 0 24 24" className="h-3 w-3" aria-hidden="true">
                            <path d="m15 6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                        <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-ink-subtle">Transaction</span>
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        <CategoryIcon kind={tx.kind} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-sans text-sm font-semibold text-ink">{tx.merchant}</div>
                          <span className="mt-0.5 inline-block w-fit rounded-pill bg-brand-soft px-2 py-0.5 font-sans text-[9px] font-medium text-brand">
                            {tx.category}
                          </span>
                        </div>
                        <span className="shrink-0 font-sans tabular-nums text-sm font-semibold text-ink">{tx.amount}</span>
                      </div>

                      <div className="my-3 h-px bg-line" />

                      <div ref={noteBoxRef} className="flex flex-col gap-2">
                        <div className="flex items-start gap-2 rounded-chip bg-surface px-3 py-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-surface-sunken">
                            <NoteIcon />
                          </span>
                          <div className="min-w-0 flex-1 pt-0.5">
                            <div className="font-sans text-[9px] uppercase tracking-wider text-ink-subtle">Note</div>
                            <div className="mt-0.5 flex items-center">
                              <span ref={noteTextWrapRef} className="inline-block overflow-hidden whitespace-nowrap align-bottom">
                                <span className="font-sans text-[11px] text-ink-muted">{NOTE_TEXT}</span>
                              </span>
                              <span className="ml-px inline-block h-3 w-[1.5px] shrink-0 animate-pulse bg-brand align-bottom" />
                            </div>
                          </div>
                        </div>
                        <span ref={tagRef} className="w-fit rounded-pill bg-surface-sunken px-2.5 py-1 font-sans text-[9px] font-medium text-ink-muted">
                          #Work
                        </span>
                      </div>

                      <div ref={locationRowRef} className="relative mt-2 h-[8.5rem] overflow-hidden rounded-chip">
                        <img src={MAP_IMAGE_URL} alt="Map of Koramangala, Bengaluru" loading="lazy" className="h-full w-full object-cover" />
                        <div className="pointer-events-none absolute inset-0" style={{ boxShadow: "inset 0 0 22px 6px rgb(var(--shadow-ink) / 0.35)" }} />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-inverse/65 via-inverse/5 to-transparent" />
                        <span className="absolute left-1/2 top-[46%] flex h-6 w-6 -translate-x-1/2 -translate-y-full items-center justify-center rounded-pill bg-surface shadow-3">
                          <PinIcon className="h-3.5 w-3.5 text-brand" />
                        </span>
                        <div className="absolute bottom-1.5 left-3 right-3">
                          <div className="font-sans text-[8px] uppercase tracking-wider text-inverse-ink/70">Location</div>
                          <div className="truncate font-sans text-[11px] font-medium text-inverse-ink">Koramangala, Bengaluru</div>
                        </div>
                      </div>
                    </div>

                    <MiniKeyboard
                      keyboardRef={keyboardRef}
                      registerKeyRef={(char, el) => {
                        keyElRefs.current[char] = el;
                      }}
                    />

                    {/* Screen C: dashboard glimpse */}
                    <div ref={dashboardRef} className="absolute inset-0 flex flex-col px-3 pt-8">
                      <div className="relative overflow-hidden rounded-cell border border-line bg-surface p-3 shadow-1">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -right-6 -top-10 h-28 w-32 rounded-pill bg-brand/15 blur-2xl"
                        />
                        <div className="relative flex items-center gap-1 font-sans text-[10px] font-medium text-ink-subtle">
                          {monthName} <ChevronDown />
                        </div>
                        <div className="relative mt-1.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans tabular-nums text-xl font-semibold leading-none tracking-tight text-ink">{d.spent}</div>
                            <div className="mt-1 font-sans text-[10px] text-ink-subtle">spent this month</div>
                          </div>
                          <div className="relative h-10 w-10 shrink-0">
                            <svg viewBox="0 0 44 44" className="h-10 w-10 -rotate-90" aria-hidden="true">
                              <circle cx="22" cy="22" r={RING_RADIUS} fill="none" strokeWidth="4" className="stroke-surface-sunken" />
                              <circle
                                cx="22"
                                cy="22"
                                r={RING_RADIUS}
                                fill="none"
                                strokeWidth="4"
                                strokeLinecap="round"
                                className="stroke-brand"
                                strokeDasharray={RING_CIRCUMFERENCE}
                                strokeDashoffset={dashOffset}
                              />
                            </svg>
                            <div className="absolute inset-0 flex items-center justify-center font-sans tabular-nums text-[9px] font-semibold text-ink">
                              {d.usedPct}%
                            </div>
                          </div>
                        </div>
                        <span className="relative mt-2 inline-flex items-center gap-1 rounded-tag bg-brand-soft px-1.5 py-0.5 font-sans text-[9px] font-medium text-brand">
                          <TrendDownIcon />
                          {d.lessThanLastMonth} less than {prevMonthName}
                        </span>
                        <div className="relative my-2 h-px bg-line" />
                        <div className="relative flex items-stretch gap-3">
                          <div>
                            <div className="font-sans text-[8px] uppercase tracking-wider text-ink-subtle">Safe to spend today</div>
                            <div className="mt-0.5 font-sans tabular-nums text-xs font-semibold text-ink">{d.safeToSpendPerDay}</div>
                          </div>
                          <span className="w-px bg-line" />
                          <div>
                            <div className="font-sans text-[8px] uppercase tracking-wider text-ink-subtle">Earned</div>
                            <div className="mt-0.5 font-sans tabular-nums text-xs font-semibold text-ink">{d.earned}</div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between px-0.5">
                        <span className="font-sans text-[11px] font-semibold text-ink">Recent transactions</span>
                        <span className="font-sans text-[10px] font-medium text-brand">See all ›</span>
                      </div>
                      <div className="mt-1 flex flex-col divide-y divide-line rounded-chip bg-surface">
                        {[tx, tx2, tx3].map((row) => (
                          <div key={row.merchant} className="flex items-center gap-2 px-2.5 py-1.5">
                            <CategoryIcon kind={row.kind} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-sans text-[11px] font-semibold text-ink">{row.merchant}</div>
                              <div className="truncate font-sans text-[9px] text-ink-subtle">{row.category}</div>
                            </div>
                            <span className="shrink-0 font-sans tabular-nums text-[11px] font-semibold text-ink">{row.amount}</span>
                          </div>
                        ))}
                      </div>

                      <div className="mt-2 flex items-center justify-between px-0.5">
                        <span className="font-sans text-[11px] font-semibold text-ink">Categories</span>
                        <span className="font-sans text-[10px] font-medium text-brand">See all ›</span>
                      </div>
                      <div className="mt-1 flex flex-col gap-1.5">
                        {SAMPLE_CATEGORIES.slice(0, 2).map((cat) => (
                          <div key={cat.name} className="flex items-center gap-2 rounded-chip bg-surface px-2.5 py-1.5">
                            <CategoryIcon kind={cat.kind} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-sans text-[11px] font-semibold text-ink">{cat.name}</div>
                              <div className="mt-1 h-1 overflow-hidden rounded-pill bg-surface-sunken">
                                <div className="h-full rounded-pill bg-brand" style={{ width: `${cat.pct}%` }} />
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="font-sans tabular-nums text-[11px] font-semibold text-ink">{cat.spent}</div>
                              <div className="font-sans text-[8px] text-ink-subtle">of {cat.budget}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
                <img src="/images/hand-phone-2.webp" alt="" aria-hidden="true" draggable={false} className="pointer-events-none absolute inset-0 size-full max-w-none select-none" />
              </div>


              <div ref={calloutsRef} className="motion-reduce:hidden">
                <div className="absolute hidden flex-col items-end gap-4 lg:flex" style={{ right: 354, top: 142 }}>
                  {[
                    ['01', 'Amount', '₹420.00'],
                    ['02', 'Account', 'XX2461'],
                    ['03', 'Merchant', 'Swiggy'],
                  ].map(([n, k, v]) => (
                    <span key={k} data-chip className="relative flex w-[168px] flex-col items-start py-3 pl-4 pr-4">
                      <span aria-hidden="true" className="absolute left-0 top-0 size-2.5 border-l border-t border-white/55" />
                      <span aria-hidden="true" className="absolute right-0 top-0 size-2.5 border-r border-t border-white/55" />
                      <span aria-hidden="true" className="absolute bottom-0 left-0 size-2.5 border-b border-l border-white/55" />
                      <span aria-hidden="true" className="absolute bottom-0 right-0 size-2.5 border-b border-r border-white/55" />
                      <span className="font-[family-name:var(--font-fira-mono)] text-[10px] uppercase tracking-[0.16em] text-accent">
                        {n} / {k}
                      </span>
                      <span className="mt-1 font-sans text-[30px] font-light leading-none tracking-[0] tabular-nums text-white">{v}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div ref={captionsRef} className="mt-4 hidden flex-col items-center motion-reduce:hidden">
              <span className="h-4 w-px bg-inverse-ink/70" />
              <div className="relative mt-2 h-[24px] w-[260px]">
                {STEPS.map((step) => (
                  <div key={step.number} data-pill className="absolute inset-0 flex items-center justify-center gap-2">
                    <span className="flex h-[18px] w-[18px] items-center justify-center rounded-pill border border-inverse-ink/70 font-sans tabular-nums text-[9px] font-bold text-inverse-ink">
                      {step.number}
                    </span>
                    <span className="font-sans text-[12px] font-medium text-inverse-ink/90">{step.caption}</span>
                  </div>
                ))}
              </div>
            </div>

            <ol className="mt-6 hidden w-[264px] flex-col gap-2 motion-reduce:flex">
              {STEPS.map((step) => (
                <li key={step.number} className="flex items-center gap-2 font-sans text-xs font-medium text-ink">
                  <span className="flex h-[18px] w-[18px] items-center justify-center rounded-pill border border-line font-sans tabular-nums text-[9px] font-bold">
                    {step.number}
                  </span>
                  {step.caption}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

'use client';

import { useEffect } from 'react';
import type Lenis from 'lenis';

export let lenisInstance: Lenis | null = null;

export const scrollState = { programmatic: false };

export function scrollToHash(hash: string) {
  const target = document.querySelector(hash);
  if (!target) return;

  history.pushState(null, '', hash);
  if (lenisInstance) {
    scrollState.programmatic = true;
    const offset = -(parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
    lenisInstance.scrollTo(target as HTMLElement, { duration: 2.2, offset, onComplete: () => { scrollState.programmatic = false; } });
  } else {
    target.scrollIntoView({ behavior: 'smooth' });
  }
}

export function SmoothScrollProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === 'reload' && !window.location.hash) {
      history.scrollRestoration = 'manual';
      window.scrollTo(0, 0);
    }
  }, []);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      return;
    }

    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const start = async () => {
      const [{ default: LenisCtor }, { default: gsap }, { ScrollTrigger }] = await Promise.all([
        import('lenis'),
        import('gsap'),
        import('gsap/ScrollTrigger'),
      ]);
      if (cancelled) return;
      gsap.registerPlugin(ScrollTrigger);

      const lenis = new LenisCtor({ duration: 1.1, smoothWheel: true });
      lenisInstance = lenis;

      const onTick = (time: number) => lenis.raf(time * 1000);
      gsap.ticker.add(onTick);
      gsap.ticker.lagSmoothing(0);
      lenis.on('scroll', ScrollTrigger.update);

      let lastH = document.documentElement.scrollHeight;
      let lastScroll = 0;
      let settle = 0;
      const onScrollMark = () => {
        lastScroll = performance.now();
      };
      const trySettle = () => {
        if (performance.now() - lastScroll < 200) {
          settle = window.setTimeout(trySettle, 200);
          return;
        }
        const h = document.documentElement.scrollHeight;
        if (h === lastH) return;
        lastH = h;
        ScrollTrigger.refresh();
      };
      // GSAP ignores toolbar resizes on touch, so re-measure pins when the page height shifts
      const heightWatch = new ResizeObserver(() => {
        window.clearTimeout(settle);
        settle = window.setTimeout(trySettle, 200);
      });
      heightWatch.observe(document.body);
      window.addEventListener('scroll', onScrollMark, { passive: true });

      cleanup = () => {
        heightWatch.disconnect();
        window.clearTimeout(settle);
        window.removeEventListener('scroll', onScrollMark);
        gsap.ticker.remove(onTick);
        lenis.destroy();
        lenisInstance = null;
      };
    };

    const hasRic = 'requestIdleCallback' in window;
    const handle = hasRic ? window.requestIdleCallback(() => void start(), { timeout: 300 }) : window.setTimeout(() => void start(), 300);

    return () => {
      cancelled = true;
      if (hasRic) window.cancelIdleCallback(handle);
      else clearTimeout(handle);
      cleanup?.();
    };
  }, []);

  return <>{children}</>;
}

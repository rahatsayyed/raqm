'use client';

import { useEffect } from 'react';

export function HeroFade() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const hero = document.getElementById('hero');
    const target = hero?.querySelector<HTMLElement>('[data-hero-fade]');
    if (!hero || !target) return;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const p = Math.min(1, Math.max(0, window.scrollY / (hero.offsetHeight * 0.5)));
      target.style.opacity = String(1 - p);
      target.style.transform = p > 0 ? `translateY(${-p * 48}px)` : '';
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return null;
}

'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { lenisInstance, scrollToHash } from './SmoothScrollProvider';
import { cx } from './ui/cx';

const LINKS = [
  { label: 'Home', href: '/' },
  { label: 'Features', href: '/features' },
  { label: 'Compare', href: '/compare' },
  { label: 'Blog', href: '/blog' },
  { label: 'FAQ', href: '/faq' },
] as const;

const CTA = { label: 'Join waitlist', href: '/#waitlist' };

const tile = 'relative flex h-11 items-center rounded-[4px] bg-surface/85 p-1 shadow-3 backdrop-blur-md';
const item =
  'flex h-9 w-max items-center gap-2 rounded-[2px] px-5 font-[family-name:var(--font-fira-mono)] text-[13px] font-medium uppercase tracking-[0.04em] text-ink transition-[color,background-color] duration-[400ms] ease-[cubic-bezier(0.4,0,0.2,1)]';
const itemHover = 'group relative overflow-hidden';
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function Roll({ children }: { children: string }) {
  const ease = 'duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]';
  return (
    <>
      <span aria-hidden="true" className={`absolute inset-0 origin-left scale-x-0 bg-accent transition-transform ${ease} group-hover:scale-x-100`} />
      <span className="relative block h-[1.25em] overflow-hidden leading-[1.25em] group-hover:text-ink">
        <span className={`block transition-transform ${ease} group-hover:-translate-y-full`}>{children}</span>
        <span aria-hidden="true" className={`absolute inset-x-0 top-full block transition-transform ${ease} group-hover:-translate-y-full`}>{children}</span>
      </span>
    </>
  );
}

function isActive(href: string, pathname: string) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Logo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/raqm-logo-green.svg" alt="Raqm" width={67} height={22} className="h-[22px] w-auto" />
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const upDist = useRef(0);
  const rootRef = useRef<HTMLElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const activeIndex = LINKS.findIndex((link) => isActive(link.href, pathname));

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const delay = 0.15;
        gsap.from(rootRef.current, { y: -64, opacity: 0, duration: 1, ease: 'power3.out', delay, clearProps: 'transform,opacity' });
      });
    },
    { scope: rootRef },
  );

  useEffect(() => {
    lastY.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastY.current;
      lastY.current = y;
      if (y < 80) {
        upDist.current = 0;
        setHidden(false);
      } else if (dy > 0) {
        upDist.current = 0;
        setHidden(true);
      } else if (dy < 0) {
        upDist.current -= dy;
        if (upDist.current > 48) setHidden(false);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    const onDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  useGSAP(
    () => {
      if (!open || !sheetRef.current) return;
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from(sheetRef.current, { y: -12, opacity: 0, scale: 0.98, duration: 0.35, ease: 'power3.out', transformOrigin: 'top center' });
        gsap.from('[data-sheet-item]', { y: 10, opacity: 0, duration: 0.4, ease: 'power3.out', stagger: 0.04, delay: 0.05 });
      });
    },
    { dependencies: [open], scope: rootRef },
  );

  const onNavigate = (event: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    setOpen(false);
    if (pathname !== '/' || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (href === '/') {
      event.preventDefault();
      history.pushState(null, '', '/');
      if (lenisInstance) lenisInstance.scrollTo(0, { duration: 2.2 });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (href.startsWith('/#')) {
      event.preventDefault();
      scrollToHash(href.slice(1));
    }
  };

  return (
    <header ref={rootRef} onFocusCapture={() => setHidden(false)} className="fixed inset-x-0 top-4 z-40 px-4 md:top-6">
      <div
        className={cx(
          'relative mx-auto w-fit max-w-full transition-[transform,opacity] duration-250 ease-out max-md:w-full motion-reduce:transition-none',
          hidden && !open && '-translate-y-[calc(100%+2rem)] opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100',
        )}
      >
        <nav aria-label="Primary" className="flex items-stretch justify-between gap-[2px]">
          <div className={tile}>
            <Link href="/" aria-label="Raqm home" onClick={(event) => onNavigate(event, '/')} className={cx(item, '!px-3', focusRing)}>
              <Logo />
            </Link>
          </div>

          <ul className={cx(tile, 'hidden gap-1 md:flex')}>
            {LINKS.map((link, index) => (
              <li key={link.label}>
                <Link
                  href={link.href}
                  aria-current={index === activeIndex ? 'page' : undefined}
                  onClick={(event) => onNavigate(event, link.href)}
                  className={cx(item, itemHover, focusRing, index === activeIndex && 'bg-brand !text-brand-ink')}
                >
                  <Roll>{link.label}</Roll>
                </Link>
              </li>
            ))}
          </ul>

          <ul className={cx(tile, 'hidden md:flex')}>
            <li>
              <Link href={CTA.href} onClick={(event) => onNavigate(event, CTA.href)} className={cx(item, itemHover, focusRing)}>
                <Roll>{CTA.label}</Roll>
              </Link>
            </li>
          </ul>

          <button
            type="button"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((value) => !value)}
            className={cx(tile, 'w-11 justify-center text-ink md:hidden', focusRing)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M4 4l10 10M14 4L4 14" /> : <path d="M3 6h12M3 12h12" />}
            </svg>
          </button>
        </nav>

        {open && (
          <div
            ref={sheetRef}
            id="mobile-menu"
            className="absolute inset-x-0 top-full mt-[2px] rounded-[4px] bg-surface/90 p-1 shadow-3 backdrop-blur-md md:hidden"
          >
            <ul className="flex flex-col">
              {[...LINKS, { label: CTA.label, href: CTA.href }].map((link, index) => (
                <li key={link.label} data-sheet-item>
                  <Link
                    href={link.href}
                    aria-current={index === activeIndex ? 'page' : undefined}
                    onClick={(event) => onNavigate(event, link.href)}
                    className={cx(
                      'flex h-12 items-center justify-between rounded-[2px] px-3 font-[family-name:var(--font-fira-mono)] text-sm uppercase tracking-[0.04em] text-ink transition-colors duration-[400ms] hover:bg-brand hover:text-brand-ink',
                      focusRing,
                      index === activeIndex && 'bg-brand !text-brand-ink',
                    )}
                  >
                    {link.label}
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-ink-muted">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </header>
  );
}

'use client';

import { lenisInstance, scrollState } from './SmoothScrollProvider';

export function BackToTop() {
  return (
    <button
      type="button"
      onClick={() => {
        if (lenisInstance) {
          scrollState.programmatic = true;
          lenisInstance.scrollTo(0, {
            duration: 2.2,
            force: true,
            lock: true,
            onComplete: () => {
              scrollState.programmatic = false;
              window.scrollTo(0, 0);
            },
          });
        } else window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      className="group absolute right-0 top-0 inline-flex -translate-y-1/2 items-center gap-3 bg-accent py-1 pl-4 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.14em] text-brand transition-colors duration-200 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
    >
      Back to top
      <svg aria-hidden viewBox="0 0 20 20" className="size-[12px] transition-transform duration-300 group-hover:-translate-y-1" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" strokeLinejoin="miter">
        <path d="M10 18V2.5M4 8.5l6-6 6 6" />
      </svg>
    </button>
  );
}

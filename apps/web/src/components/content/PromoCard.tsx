import Link from 'next/link';

export function PromoCard({ className = '' }: { className?: string }) {
  return (
    <div className={`rounded-[12px] bg-inverse p-6 text-inverse-ink ${className}`}>
      <p className="flex items-center gap-2.5 font-[family-name:var(--font-fira-mono)] text-[11px] uppercase tracking-[0.12em] text-inverse-ink/60">
        <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
        Raqm
      </p>
      <p className="mt-4 text-[1.375rem] font-light leading-[1.15] text-inverse-ink">Know where your money goes, automatically.</p>
      <p className="mt-2 text-sm text-inverse-ink/70">
        Bank SMS read on your phone, never uploaded. Join the waitlist.
      </p>
      <Link
        href="/#waitlist"
        className="mt-5 inline-flex rounded-[4px] bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink transition-transform duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-inverse-ink"
      >
        Join the waitlist
      </Link>
    </div>
  );
}

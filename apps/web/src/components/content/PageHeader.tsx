import { Rise } from './Rise';

export function PageHeader({
  eyebrow,
  title,
  sub,
  children,
}: {
  eyebrow: string;
  title: React.ReactNode;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <Rise as="header" className="mx-auto w-full max-w-[var(--site-w)] px-4 pb-12 pt-32 md:px-6 lg:pb-16 lg:pt-40">
      <p className="flex items-center gap-2.5 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.14em] text-ink-subtle">
        <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden />
        {eyebrow}
      </p>
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-end lg:gap-16">
        <h1 className="text-balance text-[clamp(2.5rem,min(5.6vw,10dvh),5.25rem)] font-light leading-[0.98] tracking-[0] text-ink">{title}</h1>
        {sub && <p className="max-w-[34rem] text-lead text-ink-muted lg:justify-self-end">{sub}</p>}
      </div>
      {children}
    </Rise>
  );
}

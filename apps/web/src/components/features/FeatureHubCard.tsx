import type { HubFeature } from '@/lib/features-data';

export function FeatureHubCard({ feature, index }: { feature: HubFeature; index: number }) {
  return (
    <article className="flex min-h-[24rem] flex-col justify-between gap-14 p-7 sm:p-10">
      <div>
        <span className="font-[family-name:var(--font-fira-mono)] text-[12px] tracking-[0.1em] text-ink-subtle">{String(index + 1).padStart(2, '0')}</span>
        <p className="mt-8 text-[clamp(2.75rem,4.4vw,4rem)] font-light leading-none tracking-[0] text-brand tabular-nums">{feature.art.value}</p>
        <p className="mt-3 max-w-[22ch] text-[14px] leading-5 text-ink-muted">{feature.art.caption}</p>
      </div>
      <div>
        <h2 className="text-[clamp(1.375rem,1.9vw,1.75rem)] font-light leading-[1.1] tracking-[0] text-ink">{feature.name}</h2>
        <p className="mt-3 text-[15px] leading-6 text-ink-muted">{feature.summary}</p>
      </div>
    </article>
  );
}

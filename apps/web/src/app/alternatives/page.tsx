import Link from 'next/link';
import { ALTERNATIVES } from '@/content/alternatives';
import { absoluteUrl } from '@/content/site';
import { pageMeta } from '@/lib/seo/meta';
import { PAGE_SEO } from '@/lib/seo/pages';
import { breadcrumbNode, graph, itemListNode, siteNodes, webPageNode } from '@/lib/seo/schema';
import { JsonLd } from '@/components/content/JsonLd';
import { PageHeader } from '@/components/content/PageHeader';
import { formatVerified } from '@/components/alternatives/format';

export const metadata = pageMeta('/alternatives');

const PATH = '/alternatives';
const ET_SOURCE = 'https://play.google.com/store/apps/details?id=com.smartspends&hl=en_IN&gl=IN';
const latest = ALTERNATIVES.map((a) => a.verifiedOn).sort().at(-1);

const jsonLd = graph(
  ...siteNodes(),
  webPageNode('CollectionPage', PATH, PAGE_SEO[PATH].title, PAGE_SEO[PATH].description, {
    mainEntity: { '@id': `${absoluteUrl(PATH)}#list` },
    ...(latest ? { dateModified: latest } : {}),
  }),
  itemListNode(PATH, ALTERNATIVES.map((a) => ({ name: `Raqm vs ${a.name}`, path: `${PATH}/${a.slug}` }))),
  breadcrumbNode(PATH, [{ name: 'Alternatives', path: PATH }]),
);

const HINTS: Record<string, string> = {
  axio: 'Credit and expenses',
  pennywise: 'SMS expense tracker',
  splitwise: 'Group expense splitting',
  'money-manager': 'Expense ledger app',
  wallet: 'Budget planner app',
  'money-view': 'Loan and credit app',
};

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const MONO = 'font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.14em]';
const H2 = 'text-[clamp(1.75rem,3.4vw,2.75rem)] font-light leading-[1.05] tracking-[0] text-ink';

export default function AlternativesHubPage() {
  return (
    <main id="main-content" className="pb-28 lg:pb-48">
      <JsonLd data={jsonLd} />
      <PageHeader
        eyebrow="Alternatives"
        title="Raqm next to the apps you already know."
        sub="One app at a time, using public facts only. Every fact links to where it came from."
      />

      <div className="mx-auto w-full max-w-[var(--site-w)] px-4 md:px-6">
        <div className="border-t border-line pt-10">
          <ul className="grid overflow-hidden rounded-[12px] border-l border-t border-line sm:grid-cols-2 lg:grid-cols-3 [&>li]:border-b [&>li]:border-r [&>li]:border-line">
            {ALTERNATIVES.map((a, i) => (
              <li key={a.slug}>
                <Link
                  href={`/alternatives/${a.slug}`}
                  className={`group flex h-full min-h-[18rem] flex-col justify-between gap-10 p-7 transition-colors duration-200 hover:bg-surface sm:p-8 ${FOCUS}`}
                >
                  <div>
                    <div className={`flex items-center justify-between text-ink-subtle ${MONO}`}>
                      <span>{String(i + 1).padStart(2, '0')}</span>
                      <span>{HINTS[a.slug] ?? 'Expense app'}</span>
                    </div>
                    <p className="mt-8 text-[clamp(1.75rem,2.6vw,2.5rem)] font-light leading-[1.05] tracking-[0] text-ink">
                      Raqm <span className="text-ink-subtle">vs</span> {a.name}
                    </p>
                    <p className="mt-4 text-[15px] leading-snug text-ink-muted">{a.lede}</p>
                  </div>
                  <span className={`inline-flex items-center gap-2.5 text-ink ${MONO}`}>
                    <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden />
                    Read the comparison
                    <span aria-hidden className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <section aria-labelledby="how-we-compare" className="mt-16 grid gap-8 border-t border-line pt-12 lg:mt-24 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16 lg:pt-16">
          <h2 id="how-we-compare" className={H2}>How we compare</h2>
          <ul className="space-y-4 text-base leading-relaxed text-ink-muted marker:text-ink-subtle [&>li]:ml-5 [&>li]:list-disc">
            <li>We use public sources only: store listings, privacy policies and help pages. We do not use private tests or leaked material.</li>
            <li>Every page shows the date its facts were checked, and every fact in the table links to where it came from.</li>
            <li>A dash in the table means the fact is not confirmed in the public listing. We never turn a missing fact into a cross.</li>
            <li>Apps change. If something here is out of date, tell us and we will fix it.</li>
          </ul>
        </section>

        <section aria-labelledby="et-money" className="mt-12 grid gap-8 border-t border-line pt-12 lg:mt-16 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16 lg:pt-16">
          <h2 id="et-money" className={H2}>A note on ET Money</h2>
          <div>
            <p className="text-base leading-relaxed text-ink-muted">
              People often ask about ET Money as an expense tracker. As of {formatVerified('2026-11-08')}, its Google Play listing describes investing only. A developer reply on that listing, dated 21 April 2025, says
              &ldquo;expense tracking and credit score are no longer available&rdquo;. We have not made a comparison page for it.
            </p>
            <a
              href={ET_SOURCE}
              target="_blank"
              rel="noopener noreferrer"
              className={`mt-5 inline-block rounded-[2px] text-sm font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink ${FOCUS}`}
            >
              Source: ET Money on Google Play (opens in a new tab)
            </a>
            <p className="mt-10 text-base text-ink-muted">
              Want the short version of how Raqm differs from most apps? Read{' '}
              <Link href="/compare" className={`rounded-[2px] font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink ${FOCUS}`}>
                how Raqm compares
              </Link>
              .
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

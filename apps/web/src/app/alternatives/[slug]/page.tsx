import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ALTERNATIVES, getAlternative } from '@/content/alternatives';
import { pageMeta } from '@/lib/seo/meta';
import { breadcrumbNode, faqPageNode, graph, siteNodes, webPageNode } from '@/lib/seo/schema';
import { JsonLd } from '@/components/content/JsonLd';
import { PageHeader } from '@/components/content/PageHeader';
import { AltTable } from '@/components/alternatives/AltTable';
import { FaqAccordion } from '@/components/sections/FaqAccordion';
import { Disclaimer } from '@/components/alternatives/Disclaimer';
import { RelatedStrip } from '@/components/alternatives/RelatedStrip';
import { formatVerified } from '@/components/alternatives/format';

export const dynamicParams = false;

export function generateStaticParams() {
  return ALTERNATIVES.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const alt = getAlternative(slug);
  if (!alt) return {};
  return pageMeta(`/alternatives/${alt.slug}`, alt.seoTitle, alt.seoDescription);
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const SECTION = 'border-t border-line py-12 lg:py-16';
const SPLIT = 'grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16';
const H2 = 'scroll-mt-28 text-[clamp(1.75rem,3.4vw,2.75rem)] font-light leading-[1.05] tracking-[0] text-ink';

export default async function AlternativePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const alt = getAlternative(slug);
  if (!alt) notFound();

  const path = `/alternatives/${alt.slug}`;
  const verified = formatVerified(alt.verifiedOn);

  return (
    <main id="main-content" className="pb-28 lg:pb-48">
      <JsonLd
        data={graph(
          ...siteNodes(),
          webPageNode('WebPage', path, alt.seoTitle, alt.seoDescription, { dateModified: alt.verifiedOn }),
          breadcrumbNode(path, [
            { name: 'Alternatives', path: '/alternatives' },
            { name: alt.name, path },
          ]),
          faqPageNode(path, alt.faq),
        )}
      />
      <PageHeader eyebrow="Alternatives" title={alt.h1} sub={alt.lede}>
        <p className="mt-8 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.1em] text-ink-subtle">
          Last verified <time dateTime={alt.verifiedOn}>{verified}</time>
          {alt.nameNote && <span className="block pt-2 normal-case tracking-normal">{alt.nameNote}</span>}
        </p>
      </PageHeader>

      <div className="mx-auto w-full max-w-[var(--site-w)] px-4 md:px-6">
        <section aria-label={`Raqm compared with ${alt.name}`} className="border-t border-line pt-10 pb-12 lg:pb-16">
          <AltTable rows={alt.rows} otherLabel={alt.name} />
        </section>

        <section aria-labelledby="faq" className={`${SECTION} ${SPLIT}`}>
          <h2 id="faq" className={H2}>Common questions</h2>
          <FaqAccordion variant="light" categories={[{ id: 'alt', label: 'Questions', items: alt.faq }]} compact />
        </section>

        <section aria-labelledby="sources" className={`${SECTION} ${SPLIT}`}>
          <h2 id="sources" className={H2}>Sources</h2>
          <div>
            <ol className="list-decimal space-y-2.5 pl-6 text-base text-ink-muted marker:font-mono marker:text-ink-subtle">
              {alt.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className={`rounded-[2px] text-ink underline decoration-line underline-offset-4 hover:decoration-ink ${FOCUS}`}>
                    {s.label}
                  </a>
                </li>
              ))}
            </ol>
            <div className="mt-8">
              <Disclaimer name={alt.name} verifiedOn={alt.verifiedOn} />
            </div>
          </div>
        </section>

        <section aria-labelledby="more" className={`${SECTION} ${SPLIT}`}>
          <h2 id="more" className={H2}>More to read</h2>
          <RelatedStrip currentSlug={alt.slug} />
        </section>
      </div>
    </main>
  );
}

import { FaqAccordion } from '@/components/sections/FaqAccordion';
import { JsonLd } from '@/components/content/JsonLd';
import { PageHeader } from '@/components/content/PageHeader';
import { FAQ_GROUPS, FAQ_UPDATED } from '@/content/faq';
import { pageMeta } from '@/content/meta';
import { formatDate } from '@/content/posts';
import { absoluteUrl } from '@/content/site';
import { PAGE_SEO } from '@/lib/seo/pages';
import { breadcrumbNode, graph, siteNodes, webPageNode } from '@/lib/seo/schema';

export const metadata = pageMeta('/faq');

export default function FaqPage() {
  return (
    <main id="main-content">
      <JsonLd
        data={graph(
          ...siteNodes(),
          webPageNode('WebPage', '/faq', PAGE_SEO['/faq'].title, PAGE_SEO['/faq'].description, { dateModified: FAQ_UPDATED }),
          breadcrumbNode('/faq', [{ name: 'FAQ', path: '/faq' }]),
          {
            '@type': 'FAQPage',
            '@id': `${absoluteUrl('/faq')}#faq`,
            mainEntity: FAQ_GROUPS.flatMap((g) => g.items).map((f) => ({
              '@type': 'Question',
              name: f.q,
              acceptedAnswer: { '@type': 'Answer', text: f.a },
            })),
          },
        )}
      />
      <PageHeader eyebrow="FAQ" title="Frequently asked questions" sub="Short, honest answers. If something is missing, tell us.">
        <p className="mt-6 flex items-center gap-2.5 font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.12em] text-ink-subtle">
          <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
          Last updated {formatDate(FAQ_UPDATED)}
        </p>
      </PageHeader>
      <div className="px-4 pb-28 md:px-6 lg:pb-48">
        <div className="mx-auto w-full max-w-[var(--site-w)] border-t border-line pt-12">
          <div className="lg:px-[140px]">
          <FaqAccordion variant="light" categories={FAQ_GROUPS} showChips showSearch compact />
          </div>
        </div>
      </div>
    </main>
  );
}

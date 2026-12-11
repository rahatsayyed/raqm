import { absoluteUrl } from '@/content/site';
import { pageMeta } from '@/lib/seo/meta';
import { PAGE_SEO } from '@/lib/seo/pages';
import { breadcrumbNode, graph, itemListNode, siteNodes, webPageNode } from '@/lib/seo/schema';
import { hubFeatures } from '@/lib/features-data';
import { JsonLd } from '@/components/content/JsonLd';
import { PageHeader } from '@/components/content/PageHeader';
import { FeatureHubCard } from '@/components/features/FeatureHubCard';
import { FeaturesMotion } from '@/components/features/FeaturesMotion';

export const metadata = pageMeta('/features');

const jsonLd = graph(
  ...siteNodes(),
  webPageNode('CollectionPage', '/features', PAGE_SEO['/features'].title, PAGE_SEO['/features'].description, {
    mainEntity: { '@id': `${absoluteUrl('/features')}#list` },
  }),
  itemListNode('/features', hubFeatures.map((f) => ({ name: f.name, path: `/features/${f.slug}` }))),
  breadcrumbNode('/features', [{ name: 'Features', path: '/features' }]),
);

export default function FeaturesPage() {
  return (
    <main id="main-content">
      <JsonLd data={jsonLd} />
      <PageHeader
        eyebrow="Features"
        title="Everything Raqm does with your money."
        sub="From the bank SMS to a clear month, in rupees. Pick a feature to see how it works, all of it on your phone."
      />
      <div className="bg-canvas">
        <FeaturesMotion className="mx-auto w-full max-w-[var(--site-w)] px-4 pb-28 md:px-6 lg:pb-48">
          <div className="border-t border-line pt-10">
            <div className="grid overflow-hidden rounded-[12px] border-l border-t border-line sm:grid-cols-2 lg:grid-cols-3 [&>*]:border-b [&>*]:border-r [&>*]:border-line">
              {hubFeatures.map((f, i) => (
                <div key={f.slug} data-reveal className="bg-surface">
                  <FeatureHubCard feature={f} index={i} />
                </div>
              ))}
            </div>
          </div>
        </FeaturesMotion>
      </div>
    </main>
  );
}

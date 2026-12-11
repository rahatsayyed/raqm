import { ComparisonSection } from '@/components/sections/ComparisonCard';
import { PageHeader } from '@/components/content/PageHeader';
import { pageMeta } from '@/content/meta';
import { JsonLd } from '@/components/content/JsonLd';
import { PAGE_SEO } from '@/lib/seo/pages';
import { breadcrumbNode, graph, siteNodes, webPageNode } from '@/lib/seo/schema';

export const metadata = pageMeta('/compare');

export default function FreePage() {
  return (
    <main id="main-content" className="pb-20 lg:pb-28">
      <JsonLd
        data={graph(
          ...siteNodes(),
          webPageNode('WebPage', '/compare', PAGE_SEO['/compare'].title, PAGE_SEO['/compare'].description),
          breadcrumbNode('/compare', [{ name: 'Raqm vs other apps', path: '/compare' }]),
        )}
      />
      <PageHeader
        eyebrow="Compare"
        title="Same clear picture, different home for your data."
        sub="Raqm reads the SMS you already have, on your phone, with no bank login and no account. Here is how that stacks up against how many cloud-first finance apps work."
      />
      <ComparisonSection standalone />
    </main>
  );
}

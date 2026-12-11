import { Hero } from '@/components/Hero';
import { HowItWorks } from '@/components/HowItWorks';
import { DesktopMobileShowcase } from '@/components/sections/DesktopMobileShowcase';
import { FeatureCurtain } from '@/components/sections/FeatureCurtain';
import { BillSection } from '@/components/sections/BillSection';
import { FaqSection } from '@/components/sections/FaqAccordion';
import { JsonLd } from '@/components/content/JsonLd';
import { pageMeta } from '@/lib/seo/meta';
import { HOME_SEO } from '@/lib/seo/pages';
import { graph, ids, mobileAppNode, siteNodes, webPageNode } from '@/lib/seo/schema';

export const metadata = pageMeta('/');

export default function HomePage() {
  return (
    <main id="main-content">
      <JsonLd
        data={graph(
          ...siteNodes(),
          webPageNode('WebPage', '/', HOME_SEO.title, HOME_SEO.description, { about: { '@id': ids.app } }, false),
          mobileAppNode(),
        )}
      />
      <Hero />
      <HowItWorks />
      <DesktopMobileShowcase />
      <div className="relative z-10 bg-canvas">
      <FeatureCurtain />
      <BillSection />
      <FaqSection />
      </div>
    </main>
  );
}

import type { Metadata, Viewport } from 'next';
import { firaMono, jetbrainsMono } from './fonts';
import { ACTIVE_PALETTE } from '@/styles/palette.config';
import { SmoothScrollProvider } from '@/components/SmoothScrollProvider';
import { SiteHeader } from '@/components/SiteHeader';
import { Footer } from '@/components/Footer';
import { SITE_NAME, SITE_URL } from '@/content/site';
import { MOSS, OG_DEFAULT_ALT, OG_SIZE } from '@/lib/seo/constants';
import { HOME_SEO } from '@/lib/seo/pages';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: HOME_SEO.title, template: '%s | Raqm' },
  description: HOME_SEO.description,
  applicationName: SITE_NAME,
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_IN',
    title: HOME_SEO.title,
    description: HOME_SEO.description,
    images: [{ url: '/opengraph-image', ...OG_SIZE, alt: OG_DEFAULT_ALT }],
  },
  twitter: { card: 'summary_large_image', title: HOME_SEO.title, description: HOME_SEO.description, images: ['/opengraph-image'] },
  icons: {
    icon: [
      { url: '/icon.svg?v=2', type: 'image/svg+xml' },
      { url: '/favicon.ico?v=2', sizes: '48x48' },
    ],
    apple: [{ url: '/apple-icon', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: MOSS.canvas,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-palette={ACTIVE_PALETTE}
      className={`${jetbrainsMono.variable} ${firaMono.variable}`}
      suppressHydrationWarning
    >
      <body className="antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-pill focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-brand-ink"
        >
          Skip to main content
        </a>
        <SmoothScrollProvider>
          <SiteHeader />
          {children}
          <Footer />
        </SmoothScrollProvider>
      </body>
    </html>
  );
}

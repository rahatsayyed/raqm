import { BackToTop } from './BackToTop';
import { FooterStack } from './FooterStack';
import Link from 'next/link';
import { ALTERNATIVES } from '@/content/alternatives';
import { WaitlistForm } from './WaitlistForm';
import { HeroDots } from './HeroDots';
import { FooterWordmark } from './FooterFx';

const shortName = (name: string) => name.split(':')[0].replace(/\s+by\s.*$/, '').trim();

const COLUMNS = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '/features' },
      { label: 'How it works', href: '/#how-it-works' },
      { label: 'Download', href: '/download' },
      { label: 'Join waitlist', href: '/#waitlist' },
    ],
  },
  {
    title: 'Compare',
    links: [
      { label: 'How Raqm differs', href: '/compare' },
      { label: 'All alternatives', href: '/alternatives' },
      ...ALTERNATIVES.map((a) => ({ label: `vs ${shortName(a.name)}`, href: `/alternatives/${a.slug}` })),
    ],
  },
  {
    title: 'Learn',
    links: [
      { label: 'Blog', href: '/blog' },
      { label: 'FAQ', href: '/faq' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About', href: '/about' },
      { label: 'Privacy', href: '/privacy' },
    ],
  },
];

const LINK =
  'relative inline-flex text-[15px] font-normal leading-[18px] text-brand/80 transition-colors duration-150 after:absolute after:-inset-x-1 after:-inset-y-[6px] hover:text-brand hover:underline hover:decoration-1 hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none';

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={LINK}>
      {children}
    </Link>
  );
}

export function Footer() {
  return (
    <footer className="relative z-20 overflow-hidden bg-accent px-4 pb-0 pt-20 text-brand md:px-6">
      <FooterStack />
      <div className="mx-auto flex w-full max-w-[var(--site-w)] flex-col">
        <div id="waitlist" className="relative mb-0 flex min-h-[600px] scroll-mt-24 flex-col items-center justify-center overflow-hidden rounded-[12px] bg-[#FFC36D] px-6 py-24 text-center text-brand md:min-h-[640px]">
          <div
            aria-hidden="true"
            className="absolute inset-0 overflow-hidden"
            style={{ background: 'linear-gradient(180deg, #FFC36D 0%, #FFBB5C 100%)' }}
          >
            <HeroDots corners className="max-md:opacity-70" ink="--brand" glowVar="--brand" strength={2.8} />
          </div>
          <div className="relative flex w-full max-w-[860px] flex-col items-center">
            <h2 className="text-balance text-[clamp(2rem,9vw,2.75rem)] font-light sm:text-[clamp(2.25rem,min(5vw,6.5dvh),4.25rem)] leading-[1.05] tracking-[0] text-brand">
              Know where your money went,
              <br className="hidden md:block" />
              without handing it over.
            </h2>
            <p className="mt-6 max-w-[34rem] text-[16px] leading-[1.45] sm:text-lead text-brand/75">Join the waitlist with just an email. No account, no card.</p>
            <div className="mt-12 w-full max-w-[600px]">
              <WaitlistForm source="footer_cta" tone="paper" />
            </div>
          </div>
        </div>

        <div className="mt-16 flex flex-col items-start gap-10 pb-10 md:flex-row md:items-stretch md:justify-between">
          <div className="flex flex-col justify-between gap-10">
            <p className="max-w-[22rem] text-[clamp(1.5rem,2.4vw,2.25rem)] font-light leading-[1.1] tracking-[0] text-brand">
              A private expense tracker that works on your phone.
            </p>
            <p className="font-[family-name:var(--font-fira-mono)] text-[12px] uppercase tracking-[0.1em] text-brand/70">&copy; 2027 Raqm. All rights reserved.</p>
          </div>
          <nav aria-label="Footer" className="grid w-full grid-cols-2 gap-x-6 gap-y-8 md:flex md:flex-row md:gap-[56px]">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <h3 className="mb-4 font-[family-name:var(--font-fira-mono)] text-[12px] font-medium uppercase leading-[17px] tracking-[0.14em] text-brand">{column.title}</h3>
                <ul className="flex flex-col gap-2">
                  {column.links.map((link) => (
                    <li key={link.label} className="py-px">
                      <FooterLink href={link.href}>{link.label}</FooterLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="relative border-t border-brand/15">
          <BackToTop />
        </div>

        <FooterWordmark />
      </div>
    </footer>
  );
}

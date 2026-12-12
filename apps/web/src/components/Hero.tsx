import { HashAnchor } from './HashAnchor';
import { HeroCards } from './HeroCards';
import { HeroDots } from './HeroDots';
import { HeroFade } from './HeroFade';
import { HeroTitle } from './HeroTitle';

export function Hero() {
  return (
    <section id="hero" className="relative min-h-[100lvh] overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden"
        style={{
          background:
            'linear-gradient(180deg, color-mix(in srgb, var(--brand) 82%, white) 0%, var(--brand) 55%, color-mix(in srgb, var(--brand) 70%, black) 100%)',
        }}
      >
        <HeroDots />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[color-mix(in_srgb,var(--brand)_70%,black)]" />
      </div>

      <div className="relative mx-auto flex min-h-[100lvh] max-w-[1400px] flex-col items-center justify-center px-4 pb-28 pt-28 text-center text-white sm:px-6">
        <div data-hero-fade className="flex flex-col items-center will-change-[opacity,transform]">
          <HeroTitle />
          <p className="sub-in mt-4 w-0 min-w-full text-balance px-6 text-[18px] font-normal sm:text-[20px] leading-[1.3] tracking-[-0.01em] text-white/75 sm:px-10">
            Type it, say it, snap a statement, or just do nothing. Raqm logs it for you. Your SMS and transactions never leave your phone.
          </p>
          <HashAnchor
            hash="#waitlist"
            style={{ animationDelay: '100ms' }}
            className="sub-in group relative mt-8 flex h-12 items-center overflow-hidden rounded-[4px] bg-white px-8 font-[family-name:var(--font-fira-mono)] text-[13px] font-medium uppercase tracking-[0.04em] text-ink shadow-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          >
            <span aria-hidden="true" className="absolute inset-0 origin-left scale-x-0 bg-accent transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-x-100" />
            <span className="relative block h-[1.25em] overflow-hidden leading-[1.25em]">
              <span className="block transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-full">Join waitlist</span>
              <span aria-hidden="true" className="absolute inset-x-0 top-full block transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-full">Join waitlist</span>
            </span>
          </HashAnchor>
        </div>
      </div>
      <HeroFade />
      <HeroCards />
    </section>
  );
}

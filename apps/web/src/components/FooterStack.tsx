'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export function FooterStack() {
  const pathname = usePathname();

  useEffect(() => {
    const mm = gsap.matchMedia();
    const timer = window.setTimeout(() => {
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const main = document.getElementById('main-content');
        const footer = document.querySelector('footer');
        if (!main || !footer) return;
        const probe = document.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100lvh;visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);
        const place = () => {
          const vh = probe.offsetHeight || window.innerHeight;
          main.style.position = 'sticky';
          main.style.top = `${Math.min(0, vh - main.offsetHeight)}px`;
        };
        place();
        const ro = new ResizeObserver(place);
        ro.observe(main);
        ro.observe(probe);
        const fade =
          pathname === '/'
            ? undefined
            : gsap.to(main, {
                opacity: 0.15,
                scale: 0.92,
                transformOrigin: '50% 35%',
                ease: 'none',
                scrollTrigger: { trigger: footer, start: 'top bottom', end: 'top 15%', scrub: true },
              });
        return () => {
          ro.disconnect();
          probe.remove();
          fade?.scrollTrigger?.kill();
          fade?.kill();
          main.style.position = '';
          main.style.top = '';
          gsap.set(main, { clearProps: 'opacity,transform' });
        };
      });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      mm.revert();
    };
  }, [pathname]);

  return null;
}

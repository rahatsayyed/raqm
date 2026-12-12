'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';

const LiveContext = createContext(true);

export function Live({ children, className = '', active }: { children: React.ReactNode; className?: string; active?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setOn] = useState(false);
  const on = active ?? seen;

  useEffect(() => {
    const el = ref.current;
    if (!el || active !== undefined) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setOn(true);
          io.disconnect();
        }
      },
      { threshold: 0.25 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [active]);

  return (
    <LiveContext.Provider value={on}>
      <div ref={ref} data-live={on} className={`group/live ${className}`}>
        {children}
      </div>
    </LiveContext.Provider>
  );
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');

function Tick({ to, delay, duration }: { to: number; delay: number; duration: number }) {
  const on = useContext(LiveContext);
  const [v, setV] = useState(to);
  const armed = useRef(false);

  useEffect(() => {
    if (!armed.current) {
      armed.current = true;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setV(0);
    }
  }, []);

  useEffect(() => {
    if (!on) {
      if (armed.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) setV(0);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delay;
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / duration));
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [on, to, delay, duration]);

  return <>{fmt(v)}</>;
}

export function Count({ text, delay = 0, duration = 850 }: { text: string; delay?: number; duration?: number }) {
  const parts = text.split(/(\d[\d,]*)/);
  return (
    <span className="tabular-nums">
      {parts.map((p, i) =>
        /^\d/.test(p) ? <Tick key={i} to={Number(p.replace(/,/g, ''))} delay={delay} duration={duration} /> : <span key={i}>{p}</span>
      )}
    </span>
  );
}

'use client';

import { useEffect, useRef } from 'react';

type Dot = { x: number; y: number; c: number; d: number; h: number };

const RATIO = 871 / 2656;
const RADIUS = 200;

export function FooterWordmark() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const img = new Image();
    const mouse = { x: -9999, y: -9999 };
    let dots: Dot[] = [];
    let cell = 14;
    let dpr = 1;
    let raf = 0;
    let visible = false;
    let cancelled = false;
    let loaded = false;
    let rebuild = 0;
    let start = 0;
    let ink: [number, number, number] = [31, 74, 59];

    const draw = (t: number) => {
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const run = reduce ? 1 : Math.min(1, (t - start) / 1800);
      for (const d of dots) {
        const local = reduce ? 1 : Math.min(1, Math.max(0, run * 1.6 - d.d * 0.6));
        const grow = local * local * (3 - 2 * local);
        const dx = d.x + cell / 2 - mouse.x;
        const dy = d.y + cell / 2 - mouse.y;
        const dist = Math.hypot(dx, dy);
        const wave = reduce ? 1 : 0.7 + 0.3 * Math.sin(t / 150 - dist / 16);
        const target = dist < RADIUS ? (1 - dist / RADIUS) * wave : 0;
        d.h += (target - d.h) * 0.14;
        const s = cell * (0.5 + 0.42 * d.c) * (1 + 0.5 * d.h) * grow;
        if (s < 0.5) continue;
        const push = d.h * cell * 0.7;
        const ox = dist > 0 ? (dx / dist) * push : 0;
        const oy = dist > 0 ? (dy / dist) * push : 0;
        ctx.fillStyle = `rgb(${ink[0]},${ink[1]},${ink[2]})`;
        ctx.beginPath();
        ctx.roundRect(d.x + (cell - s) / 2 + ox, d.y + (cell - s) / 2 + oy, s, s, s * 0.3);
        ctx.fill();
      }
    };

    const build = () => {
      const w = canvas.parentElement?.clientWidth ?? 0;
      if (!w) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const h = Math.round(w * RATIO);
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      cell = Math.max(9, Math.min(18, Math.round(w / 100)));
      const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
      const px = document.createElement('canvas');
      px.width = px.height = 1;
      const pctx = px.getContext('2d', { willReadFrequently: true });
      if (pctx && brand) {
        pctx.fillStyle = brand;
        pctx.fillRect(0, 0, 1, 1);
        const c = pctx.getImageData(0, 0, 1, 1).data;
        ink = [c[0], c[1], c[2]];
      }
      const off = document.createElement('canvas');
      off.width = Math.round(w);
      off.height = h;
      const octx = off.getContext('2d', { willReadFrequently: true });
      if (!octx) return;
      octx.drawImage(img, 0, 0, off.width, off.height);
      const data = octx.getImageData(0, 0, off.width, off.height).data;
      dots = [];
      const cols = Math.ceil(off.width / cell);
      const rows = Math.ceil(off.height / cell);
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          let sum = 0;
          let n = 0;
          for (let sy = 0; sy < cell; sy += 3) {
            for (let sx = 0; sx < cell; sx += 3) {
              const x = Math.min(off.width - 1, gx * cell + sx);
              const y = Math.min(off.height - 1, gy * cell + sy);
              sum += data[(y * off.width + x) * 4 + 3] / 255;
              n++;
            }
          }
          const cov = sum / n;
          if (cov < 0.15) continue;
          dots.push({ x: gx * cell, y: gy * cell, c: Math.min(1, cov), d: gx / cols, h: 0 });
        }
      }
      draw(performance.now());
    };

    const loop = (t: number) => {
      if (!visible || cancelled) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
      draw(t);
    };

    const onMove = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
    };

    img.onload = () => {
      if (cancelled) return;
      loaded = true;
      build();
      if (visible && !raf) raf = requestAnimationFrame(loop);
    };
    img.src = '/raqm-logo-green.svg';

    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !visible) start = performance.now();
      visible = e.isIntersecting;
      if (visible && loaded && !raf) raf = requestAnimationFrame(loop);
    }, { threshold: 0.15 });
    io.observe(canvas);
    const ro = new ResizeObserver(() => {
      if (!img.complete) return;
      window.clearTimeout(rebuild);
      rebuild = window.setTimeout(build, 120);
    });
    ro.observe(canvas.parentElement as Element);
    window.addEventListener('mousemove', onMove, { passive: true });

    return () => {
      cancelled = true;
      img.onload = null;
      window.clearTimeout(rebuild);
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  return (
    <div className="mt-16 w-full">
      <canvas ref={ref} role="img" aria-label="Raqm" className="block w-full" />
    </div>
  );
}

'use client';

import { useEffect, useRef } from 'react';

const LEFT = { x: 0, y: 40, w: 290, h: 790 };
const RIGHT = { x: 312, y: 40, w: 290, h: 790 };
const HOVER_RADIUS = 230;

type Cell = { x: number; y: number; c: number; phase: number; dash: boolean; h: number };

function sizeFor(width: number) {
  if (width < 640) return Math.max(5, Math.round(width / 62));
  return Math.max(16, Math.min(26, Math.round(width / 58)));
}

function rgbOf(color: string): [number, number, number] {
  const px = document.createElement('canvas');
  px.width = px.height = 1;
  const c = px.getContext('2d', { willReadFrequently: true });
  if (!c) return [220, 233, 227];
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  const d = c.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

export function HeroDots({ className = '', ink = '--brand-soft', glowVar = '--accent', strength = 1, corners = false }: { className?: string; ink?: string; glowVar?: string; strength?: number; corners?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const img = new Image();
    let raf = 0;
    let visible = true;
    let cancelled = false;
    let loaded = false;
    let cells: Cell[] = [];
    let cell = 16;
    let dpr = 1;
    let mint: [number, number, number] = [220, 233, 227];
    let glow: [number, number, number] = [255, 180, 72];
    const mouse = { x: -9999, y: -9999 };
    const born = performance.now() + 50;

    const draw = (t: number) => {
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const raw = reduce ? 1 : Math.min(1, Math.max(0, (t - born) / 800));
      const intro = raw * raw * (3 - 2 * raw);
      for (const c of cells) {
        const fade = Math.max(0.15, 1 - Math.pow(c.y / h, 3) * 0.7);
        const k = 1;
        const pulse = reduce ? 1 : 0.85 + 0.15 * Math.sin(t / 800 + c.phase);

        let target = 0;
        const dx = c.x + cell / 2 - mouse.x;
        const dy = c.y + cell / 2 - mouse.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < HOVER_RADIUS) {
          const wave = reduce ? 1 : 0.65 + 0.35 * Math.sin(t / 140 - dist / 14 + c.phase);
          target = (1 - dist / HOVER_RADIUS) * wave;
        }
        c.h += (target - c.h) * 0.18;

        const base = (0.07 + 0.22 * Math.min(1, c.c)) * fade * pulse * k * strength;
        const a = intro * Math.min(1, base + c.h * 0.75 * Math.max(fade, 0.4) * (k > 0 ? 1 : 0));
        if (a < 0.02) continue;
        const r = Math.round(mint[0] + (glow[0] - mint[0]) * c.h);
        const g = Math.round(mint[1] + (glow[1] - mint[1]) * c.h);
        const b = Math.round(mint[2] + (glow[2] - mint[2]) * c.h);
        ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
        if (c.dash) {
          ctx.fillRect(c.x + cell * 0.4, c.y + cell * 0.1, Math.max(2, cell * 0.16), cell * 0.8);
        } else {
          const s = cell * (0.34 + 0.3 * Math.min(1, c.c)) * (1 + 0.22 * c.h);
          ctx.beginPath();
          ctx.roundRect(c.x + (cell - s) / 2, c.y + (cell - s) / 2, s, s, s * 0.3);
          ctx.fill();
        }
      }
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      cell = sizeFor(rect.width);
      glow = rgbOf(getComputedStyle(document.documentElement).getPropertyValue(glowVar).trim() || '#FFB448');
      mint = rgbOf(getComputedStyle(document.documentElement).getPropertyValue(ink).trim() || '#DCE9E3');

      const narrow = rect.width < 640;
      const cornerMode = narrow && corners;
      const targetH = cornerMode ? (rect.width * 0.22 * LEFT.h * 0.7) / LEFT.w : narrow ? (rect.width * 0.34 * LEFT.h * 1.5) / LEFT.w : rect.height * 1.3;
      const scale = targetH / LEFT.h;
      const pw = cornerMode ? rect.width * 0.22 : narrow ? rect.width * 0.34 : LEFT.w * scale;
      const dy = narrow ? rect.height * 0.04 : -rect.height * 0.08;

      const off = document.createElement('canvas');
      off.width = Math.round(rect.width);
      off.height = Math.round(rect.height);
      const octx = off.getContext('2d', { willReadFrequently: true });
      if (!octx) return;
      octx.drawImage(img, LEFT.x, LEFT.y, LEFT.w, LEFT.h, -pw * 0.15, cornerMode ? rect.height - targetH : dy, pw, targetH);
      octx.drawImage(img, RIGHT.x, RIGHT.y, RIGHT.w, RIGHT.h, rect.width - pw * 0.85, cornerMode ? 0 : dy, pw, targetH);
      const data = octx.getImageData(0, 0, off.width, off.height).data;

      cells = [];
      const cols = Math.ceil(rect.width / cell);
      const rows = Math.ceil(rect.height / cell);
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          let sum = 0;
          let n = 0;
          for (let sy = 0; sy < cell; sy += 3) {
            for (let sx = 0; sx < cell; sx += 3) {
              const px = Math.min(off.width - 1, gx * cell + sx);
              const py = Math.min(off.height - 1, gy * cell + sy);
              sum += data[(py * off.width + px) * 4 + 3] / 255;
              n++;
            }
          }
          const cov = sum / n;
          if (cov < 0.12) continue;
          const dash = cov < 0.4 && (gx * 7 + gy * 13) % 3 === 0;
          cells.push({ x: gx * cell, y: gy * cell, c: dash ? 0.55 : Math.min(1, cov * 1.1), phase: ((gx * 31 + gy * 17) % 100) / 16, dash, h: 0 });
        }
      }
      draw(performance.now());
    };

    let last = 0;
    const loop = (t: number) => {
      if (!visible || cancelled) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
      if (mouse.x < 0 && t - last < 33) return;
      last = t;
      draw(t);
    };

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };
    const onLeave = () => {
      mouse.x = mouse.y = -9999;
    };

    img.onload = () => {
      if (cancelled) return;
      loaded = true;
      build();
      if (visible) raf = requestAnimationFrame(loop);
      window.addEventListener('mousemove', onMove, { passive: true });
      document.documentElement.addEventListener('mouseleave', onLeave);
    };
    img.src = '/raqm-logo.svg';

    const ro = new ResizeObserver(() => img.complete && build());
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && loaded && !raf) raf = requestAnimationFrame(loop);
    });
    io.observe(canvas);

    return () => {
      cancelled = true;
      img.onload = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('mousemove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 size-full ${className}`}
    />
  );
}

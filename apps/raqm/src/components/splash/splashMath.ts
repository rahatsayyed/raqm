// Pure geometry/timing for the startup splash (variant G), in Raqm mark units; every function is a worklet.

export const CX = 510.197;
export const CY = 509.5;
const ORX = 1004.6;
const ORY = 465.802;
const OLX = 15.793;
const OLY = 553.198;
const SR = 0.52;
const IN_R1 = 251.63;
const IN_R2 = 372.17;
const IN_D = 222.21;
const OUT_R1 = 375.87;
const OUT_RR = 474.98;
const OUT_DELTA = 99.12;
const OUT_D = 317.65;
const OVER = -130;
const H0 = IN_R1 + 3;
const WO = 720 / 2955;
const WI = -1080 / 2855;
export const LOOP_START = 1450;
const P = 2400;
const MS = 150;
const TMIN = 600;
const UD = 700;
export const SLIDE_MS = 700;
const OVERLAP = 60;

export interface Cyc {
  dO: number;
  dI: number;
  r2I: number;
  h: number;
  B: number;
}

export interface PairPlan {
  th0: number;
  V: number;
  D: number;
  T: number;
  sw: boolean;
}

export interface SplashPlan {
  R: number;
  E: number;
  po: PairPlan;
  pi: PairPlan;
  Ue: number;
  Us: number;
  S: number;
}

export interface SplashState extends Cyc {
  u: number;
  thO: number;
  thI: number;
  swO: boolean;
  swI: boolean;
  e: number;
  k: number;
  delta: number;
}

function bez(x1: number, y1: number, x2: number, y2: number, p: number): number {
  'worklet';
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const t = (lo + hi) / 2;
    const x = 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    if (x < p) lo = t;
    else hi = t;
  }
  const s = (lo + hi) / 2;
  return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}

function cl(x: number): number {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function pr(t: number, a: number, b: number): number {
  'worklet';
  return cl((t - a) / (b - a));
}

function eio(t: number, a: number, b: number): number {
  'worklet';
  return bez(0.65, 0, 0.35, 1, pr(t, a, b));
}

function soft(t: number, a: number, b: number): number {
  'worklet';
  return bez(0.45, 0, 0.55, 1, pr(t, a, b));
}

function lerp(a: number, b: number, p: number): number {
  'worklet';
  return a + (b - a) * p;
}

// Integral of smootherstep on 0..1, ends at 0.5.
function iss(x: number): number {
  'worklet';
  return x <= 0 ? 0 : x >= 1 ? x - 0.5 : x * x * x * x * (2.5 + x * (-3 + x));
}

export function spinO(t: number): number {
  'worklet';
  return WO * 1150 * iss((t - 620) / 1150);
}

export function spinI(t: number): number {
  'worklet';
  return WI * 1150 * iss((t - 720) / 1150);
}

function hump(t: number, a: number, b: number, c: number): number {
  'worklet';
  return t < b ? soft(t, a, b) : 1 - soft(t, b, c);
}

// Cubic Hermite from value v0 with speed m0 (per ms) to rest value v1 over D ms.
function herm(x: number, v0: number, m0: number, v1: number, D: number): number {
  'worklet';
  const s = cl(x / D);
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * D * m0 + (3 * s2 - 2 * s3) * v1;
}

// One wait cycle: arcs spin, melt into one disc, reopen; every channel rests at the cycle seam.
export function cyc(m: number): Cyc {
  'worklet';
  const a = m < 1150;
  return {
    dO: a ? lerp(OUT_D, OVER, eio(m, 0, 750)) : lerp(OVER, OUT_D, eio(m, 1450, 2200)),
    dI: a ? lerp(IN_D, OVER, eio(m, 100, 850)) : lerp(OVER, IN_D, eio(m, 1350, 2100)),
    r2I: a ? lerp(IN_R2, 381, eio(m, 350, 750)) : lerp(381, IN_R2, eio(m, 1550, 1950)),
    h: a ? H0 * (1 - bez(0.3, 0, 0.75, 0.55, pr(m, 350, 1050))) : H0 * bez(0.2, 0.45, 0.55, 1, pr(m, 1200, 1800)),
    B: 1 + 0.06 * hump(m, 350, 1125, 1950),
  };
}

function mOf(t: number): number {
  'worklet';
  return t >= LOOP_START ? ((t - LOOP_START) % P) - MS : -MS;
}

// Extra wait when ready lands while the disc is closed, so it splits into arcs first.
function exitLag(E: number): number {
  'worklet';
  const c = cyc(mOf(E));
  return 380 * Math.max(cl(1 - c.dI / IN_D), cl(1 - c.h / H0));
}

// Spin of one pair eases to rest on a multiple of 180 deg; an odd half turn swaps the pair's logo slots.
function pairPlan(E: number, outer: boolean): PairPlan {
  'worklet';
  const th0 = outer ? spinO(E) : spinI(E);
  const om = outer ? spinO(E + 0.5) - spinO(E - 0.5) : spinI(E + 0.5) - spinI(E - 0.5);
  const a = th0 + 0.5 * om * TMIN;
  const tgt = om >= 0 ? 180 * Math.ceil(a / 180) : 180 * Math.floor(a / 180);
  const D = tgt - th0;
  const T = om === 0 ? TMIN : Math.max(TMIN, D / (0.8 * om));
  return { th0, V: om * T, D, T, sw: Math.abs(Math.round(tgt / 180)) % 2 === 1 };
}

// Quintic Hermite: starts at the loop speed, ends at rest with no jerk.
function rotQ(x: number, p: PairPlan): number {
  'worklet';
  const s = cl(x / p.T);
  const s3 = s * s * s;
  return p.th0 + p.V * (s - 6 * s3 + 8 * s3 * s - 3 * s3 * s * s) + p.D * (10 * s3 - 15 * s3 * s + 6 * s3 * s * s);
}

// True while every loop channel rests in the open-arcs pose (cycle seam), never mid-melt.
function arcsRest(t: number): boolean {
  'worklet';
  const ph = (t - LOOP_START) % P;
  return ph < 150 || ph >= P - 50;
}

// The exit always starts at the first moment the loop sits in the open-arcs pose.
export function makePlan(R: number): SplashPlan {
  'worklet';
  let E = Math.max(R, LOOP_START);
  while (!arcsRest(E)) E += 4;
  const lag = exitLag(E);
  const po = pairPlan(E, true);
  const pi = pairPlan(E, false);
  const Ue = E + Math.max(po.T, pi.T, lag + UD);
  return { R, E, po, pi, Ue, Us: Ue - UD, S: Ue - OVERLAP };
}

export function splashEnd(plan: SplashPlan): number {
  'worklet';
  return plan.S + SLIDE_MS;
}

export function stateAt(t: number, plan: SplashPlan | null): SplashState {
  'worklet';
  const looping = plan === null || t < plan.E;
  const c = cyc(looping ? mOf(t) : -MS);
  const s: SplashState = {
    ...c,
    u: eio(t, 240, 1400),
    thO: spinO(t),
    thI: spinI(t),
    swO: false,
    swI: false,
    e: 0,
    k: 1,
    delta: OUT_DELTA,
  };
  if (plan !== null && t >= plan.E) {
    const x = t - plan.E;
    const a = cyc(mOf(plan.E - 0.5));
    const b = cyc(mOf(plan.E + 0.5));
    s.dO = Math.max(herm(x, (a.dO + b.dO) / 2, b.dO - a.dO, OUT_D, 520), -300);
    s.dI = Math.max(herm(x, (a.dI + b.dI) / 2, b.dI - a.dI, IN_D, 520), -220);
    s.r2I = herm(x, (a.r2I + b.r2I) / 2, b.r2I - a.r2I, IN_R2, 400);
    s.h = Math.max(0, herm(x, (a.h + b.h) / 2, b.h - a.h, H0, 300));
    s.B = herm(x, (a.B + b.B) / 2, b.B - a.B, 1, 520);
    s.thO = rotQ(x, plan.po);
    s.thI = rotQ(x, plan.pi);
    s.swO = plan.po.sw;
    s.swI = plan.pi.sw;
    s.u = 1 - eio(t, plan.Us, plan.Ue);
    s.e = bez(0.4, 0, 0.2, 1, pr(t, plan.S, plan.S + SLIDE_MS));
  }
  s.k = lerp(1, SR, s.u);
  s.delta = lerp(OUT_DELTA, 0, s.u);
  return s;
}

function n(v: number): string {
  'worklet';
  return String(Math.round(v * 100) / 100);
}

// Band on the -x side of its own centre (annulus/crescent cut by x=-d), with its transform baked into the path.
export function bandD(s: SplashState, outer: boolean, right: boolean, slideUnits: number): string {
  'worklet';
  const sw = outer ? s.swO : s.swI;
  const fromLeft = right === sw;
  const ox = fromLeft ? OLX : ORX;
  const oy = fromLeft ? OLY : ORY;
  const r1 = outer ? OUT_R1 : IN_R1;
  const delta = outer ? s.delta : 0;
  const rOut = outer ? OUT_RR - s.delta : s.r2I;
  const d = outer ? s.dO : s.dI;
  const yB = Math.sqrt(Math.max(0, rOut * rOut - (delta - d) * (delta - d)));
  const yA = Math.sqrt(Math.max(0, r1 * r1 - d * d));
  const ang = (((outer ? s.thO : s.thI) + (right ? 0 : 180)) * Math.PI) / 180;
  const cs = Math.cos(ang) * s.k;
  const sn = Math.sin(ang) * s.k;
  const tx = CX + (fromLeft ? 1 : -1) * slideUnits * s.e + (lerp(ox, CX, s.u) - CX) * s.B;
  const ty = CY + (lerp(oy, CY, s.u) - CY) * s.B;
  const sc = s.k * s.B;
  const px = (x: number, y: number) => n(tx + (cs * x - sn * y) * s.B) + ' ' + n(ty + (sn * x + cs * y) * s.B);
  return (
    'M' + px(-d, -yB) +
    'A' + n(rOut * sc) + ' ' + n(rOut * sc) + ' 0 ' + (delta - d > 0 ? 1 : 0) + ' 0 ' + px(-d, yB) +
    'L' + px(-d, yA) +
    'A' + n(r1 * sc) + ' ' + n(r1 * sc) + ' 0 ' + (d < 0 ? 1 : 0) + ' 1 ' + px(-d, -yA) + 'Z'
  );
}

function circ(r: number): string {
  'worklet';
  return 'M' + n(CX - r) + ' ' + n(CY) + 'A' + n(r) + ' ' + n(r) + ' 0 1 0 ' + n(CX + r) + ' ' + n(CY) + 'A' + n(r) + ' ' + n(r) + ' 0 1 0 ' + n(CX - r) + ' ' + n(CY) + 'Z';
}

// Disc that fills the ring centre while it melts; drawn with even-odd so the shrinking hole stays open.
export function irisD(s: SplashState): string {
  'worklet';
  if (s.h >= H0 - 0.01) return 'M0 0';
  const sc = SR * s.B;
  return circ(H0 * sc) + (s.h > 0.01 ? circ(s.h * sc) : '');
}

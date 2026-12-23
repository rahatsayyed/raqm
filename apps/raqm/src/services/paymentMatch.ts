/** Pure payee matching for one payment reported by two channels; unsure means no match. */

const NOISE_WORDS = new Set([
  'ltd', 'limited', 'pvt', 'private', 'inc', 'llp', 'llc', 'co', 'com', 'in', 'india', 'upi', 'vpa', 'the',
]);
const MIN_KEY_LEN = 3;
const MIN_PREFIX_LEN = 4;

export function payeeTokens(name: string | null | undefined): string[] {
  const raw = (name ?? '').trim().toLowerCase();
  const local = /^[^\s@]+@[a-z0-9.]+$/.test(raw) ? raw.slice(0, raw.indexOf('@')) : raw;
  const tokens = local.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const meaningful = tokens.filter((t) => !NOISE_WORDS.has(t));
  return meaningful.length > 0 ? meaningful : tokens;
}

export function payeesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const ta = payeeTokens(a);
  const tb = payeeTokens(b);
  const ca = ta.join('');
  const cb = tb.join('');
  if (ca.length < MIN_KEY_LEN || cb.length < MIN_KEY_LEN) return false;
  if (ca === cb) return true;

  const [short, long] = ca.length <= cb.length ? [ta, tb] : [tb, ta];
  const contained = short.every((t, i) =>
    long.some((l) => l === t || (i === short.length - 1 && t.length >= MIN_PREFIX_LEN && l.startsWith(t))),
  );
  if (contained && short.join('').length >= MIN_KEY_LEN) return true;

  const shortKey = short.join('');
  return shortKey.length >= MIN_PREFIX_LEN + 1 && long.join('').startsWith(shortKey);
}

const normalizeCurrency = (c: string | null | undefined): string => {
  const v = (c ?? '').trim().toUpperCase();
  return v === '' || v === '₹' || v === 'RS' ? 'INR' : v;
};

export function sameCurrency(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeCurrency(a) === normalizeCurrency(b);
}

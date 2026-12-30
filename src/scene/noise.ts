export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, y: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t: number) => t * t * (3 - 2 * t);

/** Value noise in [-1,1] */
export function vnoise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

export function fbm(x: number, y: number, oct = 4) {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y);
    const nx = x * 1.6 + y * 1.2 + 17.3;
    y = y * 1.6 - x * 1.2 + 9.1;
    x = nx;
    a *= 0.5;
  }
  return s;
}

export function ridged(x: number, y: number, oct = 4) {
  let s = 0;
  let a = 0.5;
  let prev = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(vnoise(x, y));
    n *= n;
    s += n * a * prev;
    prev = n;
    const nx = x * 1.7 + y * 1.1 + 5.2;
    y = y * 1.7 - x * 1.1 + 1.3;
    x = nx;
    a *= 0.55;
  }
  return s;
}

/** Tileable value noise, period p (integer), returns [0,1] */
export function pnoise(x: number, y: number, p: number, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const x0 = ((xi % p) + p) % p;
  const y0 = ((yi % p) + p) % p;
  const x1 = (x0 + 1) % p;
  const y1 = (y0 + 1) % p;
  const a = hash2(x0 + seed * 131, y0);
  const b = hash2(x1 + seed * 131, y0);
  const c = hash2(x0 + seed * 131, y1);
  const d = hash2(x1 + seed * 131, y1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** u,v in [0,1] tileable fbm in [0,1] */
export function tfbm(u: number, v: number, base: number, oct: number, seed = 0) {
  let s = 0;
  let a = 0.5;
  let p = base;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    s += a * pnoise(u * p, v * p, p, seed + i);
    norm += a;
    a *= 0.55;
    p *= 2;
  }
  return s / norm;
}

export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

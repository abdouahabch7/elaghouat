/**
 * Hollow, enterable ksar houses. One description drives both what is drawn and
 * what the visitor can walk on or bump into.
 *
 * House-local frame: x across, z depth; the front door is always on the +z face,
 * the mud stair to the roof always climbs the inside of the -x wall.
 */
import type { Builder, RGB, V3 } from "./builder";
import { clamp, fbm, mulberry32 } from "./noise";
import {
  CASBAH, GATES, MOSQUES, RIDGE_AXIS, SQUARE, STREETS, SUMMIT_TOWERS, WALL, inPoly, lineDist, wallDist, type P,
} from "./layout";

export const T = 0.34; // outer wall thickness
export const STAIR_W = 1.15;
export const DOOR_W = 1.2;
export const DOOR_H = 2.2;
/** minimum passage left between two neighbouring houses */
const GAP = 1.25;

export interface Box { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }
export interface Opening { c: number; w: number; sill: number; top: number }
export interface Run {
  axis: "x" | "z"; at: number; a0: number; a1: number; t: number;
  openings: Opening[]; court: boolean; face: number;
}
export interface Segment { a0: number; a1: number; y0: number; y1: number; kind: "full" | "sill" | "lintel" | "plinth" }
export interface House {
  id: number;
  x: number; z: number; rot: number; cos: number; sin: number;
  w: number; d: number;
  lo: number; floor: number; roofY: number;
  color: RGB; seed: number;
  doorX: number;
  /** height of the threshold above the ground outside, and length of the entry steps */
  drop: number; stepLen: number;
  court: null | { x0: number; x1: number; z0: number; z1: number };
  runs: Run[];
  /** static colliders: walls, parapets, guard rails */
  boxes: Box[];
  /** colliders of furniture, filled in when the interior is furnished */
  furniture: Box[];
}

export const toWorld = (h: House, lx: number, lz: number): P => [h.x + lx * h.cos - lz * h.sin, h.z + lx * h.sin + lz * h.cos];
export const toLocal = (h: House, x: number, z: number): P => {
  const dx = x - h.x, dz = z - h.z;
  return [dx * h.cos + dz * h.sin, -dx * h.sin + dz * h.cos];
};

/** stair footprint (also the hatch in the roof): bottom at zb (front), top at zt (back) */
export function stairOf(h: House) {
  const ix = h.w / 2 - T, iz = h.d / 2 - T;
  return { x0: -ix, x1: -ix + STAIR_W, zb: iz - 1.15, zt: -iz + 1.05 };
}
export const stairHeight = (h: House, lz: number) => {
  const s = stairOf(h);
  return h.floor + (h.roofY - h.floor) * clamp((s.zb - lz) / (s.zb - s.zt), 0, 1);
};

export function segments(h: House, r: Run): Segment[] {
  const base = r.court ? h.floor : h.lo - 1;
  const top = h.roofY - 0.2;
  const out: Segment[] = [];
  let a = r.a0;
  for (const o of [...r.openings].sort((p, q) => p.c - q.c)) {
    const s = o.c - o.w / 2, e = o.c + o.w / 2;
    if (s > a) out.push({ a0: a, a1: s, y0: base, y1: top, kind: "full" });
    if (o.sill > 0) out.push({ a0: s, a1: e, y0: base, y1: h.floor + o.sill, kind: "sill" });
    else if (!r.court) out.push({ a0: s, a1: e, y0: base, y1: h.floor, kind: "plinth" });
    out.push({ a0: s, a1: e, y0: h.floor + o.top, y1: top, kind: "lintel" });
    a = e;
  }
  if (r.a1 > a) out.push({ a0: a, a1: r.a1, y0: base, y1: top, kind: "full" });
  return out;
}

export const runRect = (r: Run, a0: number, a1: number) =>
  r.axis === "x"
    ? { x0: a0, x1: a1, z0: r.at - r.t / 2, z1: r.at + r.t / 2 }
    : { x0: r.at - r.t / 2, x1: r.at + r.t / 2, z0: a0, z1: a1 };

/** footprint split into rectangles, leaving out the courtyard and the stair hatch */
export function roofRects(h: House) {
  const s = stairOf(h);
  const holes = [{ x0: s.x0, x1: s.x1, z0: s.zt, z1: s.zb }, ...(h.court ? [h.court] : [])];
  const cuts = (a: number, b: number, vals: number[]) => [...new Set([a, b, ...vals])].sort((p, q) => p - q);
  const xs = cuts(-h.w / 2, h.w / 2, holes.flatMap((o) => [o.x0, o.x1]));
  const zs = cuts(-h.d / 2, h.d / 2, holes.flatMap((o) => [o.z0, o.z1]));
  const out: { x0: number; x1: number; z0: number; z1: number }[] = [];
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < xs.length - 1; i++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
      if (!holes.some((o) => cx > o.x0 && cx < o.x1 && cz > o.z0 && cz < o.z1))
        out.push({ x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] });
    }
  return out;
}

/* ---------------------------------- planning ---------------------------------- */

function makeRuns(h: House, rnd: () => number): Run[] {
  const { w, d, court } = h;
  const run = (face: number, axis: "x" | "z", at: number, a0: number, a1: number, t = T, isCourt = false): Run => ({ face, axis, at, a0, a1, t, openings: [], court: isCourt });
  const front = run(0, "x", d / 2 - T / 2, -w / 2, w / 2);
  const right = run(1, "z", w / 2 - T / 2, -d / 2 + T, d / 2 - T);
  const back = run(2, "x", -d / 2 + T / 2, -w / 2, w / 2);
  const left = run(3, "z", -w / 2 + T / 2, -d / 2 + T, d / 2 - T);
  front.openings.push({ c: h.doorX, w: DOOR_W, sill: 0, top: DOOR_H });
  const window = (r: Run) => {
    const ww = 0.5 + rnd() * 0.25;
    const len = r.a1 - r.a0 - 2.2;
    const c = (r.a0 + r.a1) / 2 + (rnd() - 0.5) * len;
    if (r.openings.some((o) => Math.abs(o.c - c) < (o.w + ww) / 2 + 0.45)) return;
    r.openings.push({ c, w: ww, sill: 1.35, top: 2.05 + rnd() * 0.2 });
  };
  window(front);
  window(right);
  if (rnd() < 0.6) window(back);
  if (rnd() < 0.3) window(right);
  const runs = [front, right, back, left];
  if (court) {
    const t = 0.28;
    const sides = [
      run(0, "x", court.z1 + t / 2, court.x0 - t, court.x1 + t, t, true),
      run(1, "z", court.x1 + t / 2, court.z0, court.z1, t, true),
      run(2, "x", court.z0 - t / 2, court.x0 - t, court.x1 + t, t, true),
      run(3, "z", court.x0 - t / 2, court.z0, court.z1, t, true),
    ];
    for (const r of sides) r.openings.push({ c: (r.a0 + r.a1) / 2, w: 1.6, sill: 0, top: 2.4 });
    runs.push(...sides);
  }
  return runs;
}

function makeBoxes(h: House): Box[] {
  const out: Box[] = [];
  for (const r of h.runs)
    for (const s of segments(h, r)) {
      if (s.kind === "plinth") continue; // the entry steps decide what is walkable there
      out.push({ ...runRect(r, s.a0, s.a1), y0: s.y0, y1: s.kind === "sill" ? s.y1 : h.roofY });
    }
  const y0 = h.roofY - 0.05;
  // parapet all round the terrace
  for (const r of h.runs) if (!r.court) out.push({ ...runRect(r, r.a0, r.a1), y0, y1: h.roofY + 0.65 });
  // guard rails round the hatch (open at the head of the stair) and the courtyard
  const s = stairOf(h);
  out.push({ x0: s.x1, x1: s.x1 + 0.1, z0: s.zt, z1: s.zb + 0.1, y0, y1: h.roofY + 0.5 });
  out.push({ x0: s.x0, x1: s.x1, z0: s.zb, z1: s.zb + 0.1, y0, y1: h.roofY + 0.5 });
  const c = h.court;
  if (c) {
    const y1 = h.roofY + 0.5;
    out.push({ x0: c.x0 - 0.12, x1: c.x0, z0: c.z0, z1: c.z1, y0, y1 }, { x0: c.x1, x1: c.x1 + 0.12, z0: c.z0, z1: c.z1, y0, y1 });
    out.push({ x0: c.x0, x1: c.x1, z0: c.z0 - 0.12, z1: c.z0, y0, y1 }, { x0: c.x0, x1: c.x1, z0: c.z1, z1: c.z1 + 0.12, y0, y1 });
  }
  return out;
}

export function planHouses(H: (x: number, z: number) => number): House[] {
  const rnd = mulberry32(4121852);

  /* static ground that no house may cover: 1 = street, 2 = wall, monument or square */
  const CS = 0.5, OX = -295, OZ = -190, GW = 1180, GH = 760;
  const occ = new Uint8Array(GW * GH);
  const cr = Math.cos(CASBAH.rot), sr = Math.sin(CASBAH.rot);
  for (let j = 0; j < GH; j++)
    for (let i = 0; i < GW; i++) {
      const x = OX + i * CS, z = OZ + j * CS;
      let v = !inPoly(x, z, WALL) || wallDist(x, z) < 4 ? 2 : 0;
      if (!v && ((x - SQUARE.c[0]) / SQUARE.rx) ** 2 + ((z - SQUARE.c[1]) / SQUARE.rz) ** 2 < 1) v = 2;
      if (!v && MOSQUES.some((m) => Math.hypot(x - m.c[0], z - m.c[1]) < 19)) v = 2;
      if (!v) {
        const dx = x - CASBAH.c[0], dz = z - CASBAH.c[1];
        if (Math.abs(dx * cr + dz * sr) < 34 && Math.abs(-dx * sr + dz * cr) < 29) v = 2;
      }
      if (!v && SUMMIT_TOWERS.some((t) => Math.hypot(x - t.p[0], z - t.p[1]) < 12 || lineDist(x, z, [t.p, t.spur]) < 4)) v = 2;
      if (!v && GATES.some((g) => Math.hypot(x - g.p[0], z - g.p[1]) < 10)) v = 2;
      if (!v && STREETS.some((s) => lineDist(x, z, s.pts) < s.w / 2)) v = 1;
      occ[j * GW + i] = v;
    }
  const at = (x: number, z: number) => {
    const i = Math.round((x - OX) / CS), j = Math.round((z - OZ) / CS);
    return i < 0 || j < 0 || i >= GW || j >= GH ? 2 : occ[j * GW + i];
  };

  const houses: House[] = [];
  const hash = new Map<string, number[]>();
  const HC = 20;
  const near = (x: number, z: number) => {
    const out: number[] = [];
    const ci = Math.floor(x / HC), cj = Math.floor(z / HC);
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++) out.push(...(hash.get(`${i},${j}`) ?? []));
    return out;
  };

  /** separating-axis test with a passage of GAP between the two rectangles */
  const collides = (x: number, z: number, w: number, d: number, rot: number, o: House) => {
    const dx = o.x - x, dz = o.z - z;
    const a = [Math.cos(rot), Math.sin(rot)], b = [o.cos, o.sin];
    const axes = [a, [-a[1], a[0]], b, [-b[1], b[0]]];
    for (const [ux, uz] of axes) {
      const ra = (w / 2 + GAP / 2) * Math.abs(a[0] * ux + a[1] * uz) + (d / 2 + GAP / 2) * Math.abs(-a[1] * ux + a[0] * uz);
      const rb = (o.w / 2 + GAP / 2) * Math.abs(b[0] * ux + b[1] * uz) + (o.d / 2 + GAP / 2) * Math.abs(-b[1] * ux + b[0] * uz);
      if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
    }
    return true;
  };

  const fits = (x: number, z: number, w: number, d: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const nx = Math.ceil(w / 0.6), nz = Math.ceil(d / 0.6);
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= nz; j++) {
        const lx = (i / nx - 0.5) * w, lz = (j / nz - 0.5) * d;
        const v = at(x + lx * c - lz * s, z + lx * s + lz * c);
        // street cells are forgiven along the edge, so that frontages can hug the lane
        if (v === 2 || (v === 1 && Math.abs(lx) < w / 2 - 0.35 && Math.abs(lz) < d / 2 - 0.35)) return false;
      }
    return !near(x, z).some((k) => collides(x, z, w, d, rot, houses[k]));
  };

  /** try to build at (x,z); `turns` lists the quarter-turns allowed for the front door */
  const place = (x: number, z: number, w0: number, d0: number, rot0: number, turns: number[]) => {
    if (!fits(x, z, w0, d0, rot0)) return false;
    let lo = 1e9, hi = -1e9;
    const c0 = Math.cos(rot0), s0 = Math.sin(rot0);
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 8; j++) {
        const lx = (i / 8 - 0.5) * w0, lz = (j / 8 - 0.5) * d0;
        const h = H(x + lx * c0 - lz * s0, z + lx * s0 + lz * c0);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (hi - lo > 3.6) return false;
    const floor = hi + 0.08;

    let best: null | { rot: number; w: number; d: number; doorX: number; drop: number; score: number } = null;
    for (const k of turns) {
      const rot = rot0 + (k * Math.PI) / 2;
      const w = k % 2 ? d0 : w0, d = k % 2 ? w0 : d0;
      const c = Math.cos(rot), s = Math.sin(rot);
      const min = -w / 2 + T + STAIR_W + 0.75, max = w / 2 - T - 0.7;
      const doorX = min + rnd() * (max - min);
      const out = (o: number): P => [x + doorX * c - (d / 2 + o) * s, z + doorX * s + (d / 2 + o) * c];
      const p = out(0.7);
      if (at(p[0], p[1]) === 2 && lineDist(p[0], p[1], WALL) < 3) continue;
      const q = out(0.45);
      const drop = floor - H(q[0], q[1]);
      // the ground just outside must not fall or climb too sharply to walk up
      const far = out(1.15);
      if (Math.abs(H(far[0], far[1]) - H(q[0], q[1])) > 0.45) continue;
      let street = 30;
      for (const st of STREETS) street = Math.min(street, lineDist(p[0], p[1], st.pts) - st.w / 2);
      const score = Math.max(0, drop) * 8 + street * 0.2 + rnd();
      if (!best || score < best.score) best = { rot, w, d, doorX, drop: Math.max(0, drop), score };
    }
    if (!best || best.drop > 1.1) return false;

    const { rot, w, d, doorX, drop } = best;
    const k = 0.8 + rnd() * 0.34, warm = rnd();
    const color: RGB = rnd() < 0.05 ? [1.28 * k, 1.3 * k, 1.3 * k] : [k * (1 + warm * 0.06), k * (0.97 + warm * 0.02), k * (0.95 - warm * 0.04)];
    const house: House = {
      id: houses.length, x, z, rot, cos: Math.cos(rot), sin: Math.sin(rot), w, d, lo, floor,
      roofY: floor + 3.05 + rnd() * 0.3 + (rnd() < 0.2 ? 0.6 : 0),
      color, seed: (rnd() * 1e9) | 0, doorX, drop, stepLen: drop > 0.12 ? Math.min(1.05, drop * 0.8 + 0.2) : 0,
      court: w >= 10 && d >= 9.6 ? { x0: -w / 2 + 3, x1: w / 2 - 2.7, z0: -d / 2 + 2.7, z1: d / 2 - 2.7 } : null,
      runs: [], boxes: [], furniture: [],
    };
    house.runs = makeRuns(house, rnd);
    house.boxes = makeBoxes(house);
    houses.push(house);
    const key = `${Math.floor(x / HC)},${Math.floor(z / HC)}`;
    if (!hash.has(key)) hash.set(key, []);
    hash.get(key)!.push(house.id);
    return true;
  };

  // 1. continuous frontages lining every street, doors opening onto it
  for (const st of STREETS) {
    for (let i = 0; i < st.pts.length - 1; i++) {
      const a = st.pts[i], b = st.pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      for (const side of [-1, 1]) {
        const nx = -uz * side, nz = ux * side;
        const rot = Math.atan2(nx, -nz);
        for (let s = 1; s < len; ) {
          const w = 5.6 + rnd() * 3.4, d = 5.6 + rnd() * 2.6;
          const o = st.w / 2 + 0.08 + d / 2;
          const x = a[0] + ux * (s + w / 2) + nx * o, z = a[1] + uz * (s + w / 2) + nz * o;
          s += place(x, z, w, d, rot, [0]) ? w + GAP + 0.02 : 0.4;
        }
      }
    }
  }

  // 2. fill the quarters: courtyard houses first, then small dwellings in the gaps
  const axisAng = Math.atan2(RIDGE_AXIS[1], RIDGE_AXIS[0]);
  for (let attempt = 0; attempt < 110000 && houses.length < 900; attempt++) {
    const x = -290 + rnd() * 580;
    const z = -185 + rnd() * 370;
    if (at(x, z)) continue;
    const big = attempt < 14000;
    const w = big ? 10 + rnd() * 3 : attempt < 40000 ? 6.5 + rnd() * 2.5 : 5.6 + rnd() * 1.4;
    const d = big ? 9.6 + rnd() * 2.4 : attempt < 40000 ? 6 + rnd() * 2.5 : 5.6 + rnd() * 1;
    const gx = H(x + 9, z) - H(x - 9, z);
    const gz = H(x, z + 9) - H(x, z - 9);
    let rot = Math.hypot(gx, gz) > 1.4 ? Math.atan2(gz, gx) + Math.PI / 2 : axisAng;
    rot += (rnd() - 0.5) * 0.16 + fbm(x / 60, z / 60, 2) * 0.2;
    place(x, z, w, d, rot, [0, 1, 2, 3]);
  }
  return houses;
}

/* ---------------------------------- drawing ---------------------------------- */

export interface ShellBuilders { mud: Builder; roof: Builder; ceil: Builder }

/** box given by a house-local rectangle, optionally closed underneath */
export function localBox(
  b: Builder, h: House, r: { x0: number; x1: number; z0: number; z1: number }, y0: number, y1: number, c: RGB,
  o: { taper?: number; base?: number; top?: Builder | null; topColor?: RGB; jitter?: number; rnd?: () => number; under?: Builder; underColor?: RGB } = {},
) {
  if (r.x1 - r.x0 < 0.005 || r.z1 - r.z0 < 0.005 || y1 - y0 < 0.005) return;
  const [x, z] = toWorld(h, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
  b.box(x, z, y0, y1, r.x1 - r.x0, r.z1 - r.z0, h.rot, c, o);
  if (o.under) {
    const v = ([[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]] as P[]).map(([a, q]): V3 => {
      const p = toWorld(h, a, q);
      return [p[0], y0, p[1]];
    });
    o.under.quad(v[0], v[1], v[2], v[3], o.underColor ?? c);
  }
}

export function buildShell(h: House, b: ShellBuilders, rnd: () => number) {
  const { mud, roof, ceil } = b;
  const c = h.color;
  const inner: RGB = [c[0] * 0.97, c[1] * 0.95, c[2] * 0.92];
  for (const r of h.runs)
    for (const s of segments(h, r))
      localBox(mud, h, runRect(r, s.a0, s.a1), s.y0, s.y1, r.court ? inner : c, {
        base: s.kind === "full" || s.kind === "sill" ? 0.78 : 1,
        top: s.kind === "sill" ? mud : null,
        under: s.kind === "lintel" ? mud : undefined,
      });
  // beaten-earth floor
  localBox(roof, h, { x0: -h.w / 2 + 0.05, x1: h.w / 2 - 0.05, z0: -h.d / 2 + 0.05, z1: h.d / 2 - 0.05 }, h.floor - 0.3, h.floor, [0.72, 0.62, 0.52]);
  // terrace of palm trunks and rammed earth
  for (const r of roofRects(h))
    localBox(mud, h, r, h.roofY - 0.2, h.roofY, c, { top: roof, topColor: [c[0] * 0.95, c[1] * 0.95, c[2] * 0.95], under: ceil, underColor: [0.72, 0.55, 0.36] });
  // parapet
  for (const r of h.runs) {
    if (r.court) continue;
    const q = runRect(r, r.a0, r.a1);
    localBox(mud, h, q, h.roofY, h.roofY + 0.45 + rnd() * 0.3, c, { jitter: 0.07, rnd });
  }
  // guard walls
  for (const g of h.boxes.slice(-(h.court ? 6 : 2))) localBox(mud, h, g, h.roofY, g.y1 - 0.08 + rnd() * 0.1, c, { jitter: 0.05, rnd });
  // the stair: solid steps of mud brick with palm-wood nosings
  const s = stairOf(h);
  const rise = h.roofY - h.floor, n = Math.max(10, Math.round(rise / 0.24));
  const run = (s.zb - s.zt) / n;
  for (let i = 0; i < n; i++) {
    const z1 = s.zb - i * run;
    const y = h.floor + ((i + 0.85) * rise) / n;
    localBox(mud, h, { x0: s.x0, x1: s.x1, z0: z1 - run, z1 }, h.floor, Math.min(y, h.roofY - 0.01), inner, { top: roof, topColor: [0.88, 0.74, 0.58] });
    localBox(ceil, h, { x0: s.x0, x1: s.x1, z0: z1 - 0.09, z1: z1 + 0.015 }, y - 0.07, y + 0.008, [0.6, 0.45, 0.3]);
  }
  // entry steps outside the door
  if (h.stepLen > 0) {
    const k = Math.max(1, Math.ceil(h.drop / 0.2));
    for (let i = 0; i < k; i++) {
      const z0 = h.d / 2 + (i * h.stepLen) / k;
      localBox(mud, h, { x0: h.doorX - 0.72, x1: h.doorX + 0.72, z0, z1: z0 + h.stepLen / k }, h.lo - 0.8, h.floor - ((i + 0.5) * h.drop) / k, inner, { top: roof });
    }
  }
}

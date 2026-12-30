/** Close-up exterior architecture: door frames, lattice windows, footings, brick scars, benches, awnings. */
import { Builder, type RGB, type V3 } from "./builder";
import { mulberry32 } from "./noise";
import { STREETS, lineDist } from "./layout";
import { DOOR_H, DOOR_W, toWorld, type House } from "./houses";
import type { PBR } from "./textures";

export interface DetailBuilders {
  wood: Builder; stone: Builder; brick: Builder; dark: Builder; paint: Builder;
  cloth: Builder; mat: Builder; plaster: Builder; pot: Builder;
}

export const detailBuilders = (): DetailBuilders => ({
  wood: new Builder(1.6), stone: new Builder(1.4), brick: new Builder(2.6), dark: new Builder(1),
  paint: new Builder(1.6), cloth: new Builder(1.2), mat: new Builder(0.8), plaster: new Builder(4.6), pot: new Builder(2),
});

export type DetailMaterialKey = keyof DetailBuilders;
export type DetailTextures = Record<DetailMaterialKey, PBR>;

const IRON: RGB = [0.1, 0.085, 0.075];
const PAINTS: RGB[] = [[0.3, 0.62, 0.66], [0.25, 0.45, 0.72], [0.34, 0.55, 0.35], [0.85, 0.34, 0.22]];

const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export function addHouseDetails(houses: House[], b: DetailBuilders, H: (x: number, z: number) => number) {
  const rnd = mulberry32(1853);
  const CLOTHS: RGB[] = [[0.75, 0.12, 0.08], [0.1, 0.16, 0.42], [0.95, 0.92, 0.85], [0.75, 0.5, 0.12], [0.2, 0.1, 0.08]];

  for (const h of houses) {
    const faces = [0, 1, 2, 3].map((face) => {
      const half = face % 2 === 0 ? h.d / 2 : h.w / 2;
      const len = face % 2 === 0 ? h.w : h.d;
      const sign = face === 0 || face === 1 ? 1 : -1;
      /** local point: `a` along the face, `o` outward from the wall */
      const at = (a: number, o: number): [number, number] =>
        face % 2 === 0 ? toWorld(h, a, sign * (half + o)) : toWorld(h, sign * (half + o), a);
      const m = at(0, 1);
      let d = 1e9;
      for (const s of STREETS) d = Math.min(d, lineDist(m[0], m[1], s.pts) - s.w / 2);
      return { face, len, at, d, rot: face % 2 === 0 ? h.rot : h.rot + Math.PI / 2 };
    });
    type F = (typeof faces)[number];

    /** box flat on a face: centred at `a`, from y0..y1, width wd, protruding between o0..o1 */
    const slab = (bl: Builder, f: F, a: number, y0: number, y1: number, wd: number, o0: number, o1: number, c: RGB, taper = 1) => {
      const p = f.at(a, (o0 + o1) / 2);
      bl.box(p[0], p[1], y0, y1, wd, o1 - o0, f.rot, c, { taper });
    };
    const P = (f: F, a: number, o: number, y: number): V3 => {
      const p = f.at(a, o);
      return [p[0], y, p[1]];
    };

    /* ---- the doorway: stone jambs, lintel and a leaf standing open inside ---- */
    const front = faces[0];
    const street = front.d < 4;
    const y = h.floor;
    const at = h.doorX;
    const dw = DOOR_W;
    const painted = rnd() < 0.3;
    const tone = painted ? PAINTS[(rnd() * PAINTS.length) | 0] : ([0.82, 0.68, 0.55] as RGB);
    const leaf = painted ? b.paint : b.wood;
    // hinged on the inner face and folded back against the wall
    const lx = at + dw / 2 + 0.03;
    const n = 5, lw = Math.min(dw - 0.05, h.w / 2 - 0.36 - lx);
    if (lw > 0.3) {
      for (let i = 0; i < n; i++)
        slab(leaf, front, lx + ((i + 0.5) * lw) / n, y + 0.02, y + DOOR_H - 0.04, lw / n - 0.012, -0.43, -0.37, mul(tone, 0.82 + rnd() * 0.36));
      for (const yy of [0.38, DOOR_H - 0.45]) {
        slab(leaf, front, lx + lw / 2, y + yy, y + yy + 0.13, lw - 0.04, -0.46, -0.43, mul(tone, 0.6));
        for (let k = 0; k < 5; k++) slab(b.dark, front, lx + ((k + 0.5) * lw) / 5, y + yy + 0.045, y + yy + 0.085, 0.045, -0.475, -0.46, IRON, 0.7);
      }
    }
    for (const s of [-1, 1]) {
      let yy = y - 0.1;
      while (yy < y + DOOR_H - 0.05) {
        const hh = Math.min(0.24 + rnd() * 0.24, y + DOOR_H - yy);
        const wd = 0.17 + rnd() * 0.12;
        slab(b.stone, front, at + s * (dw / 2 + wd / 2), yy, yy + hh - 0.018, wd, -0.05, 0.07 + rnd() * 0.03, mul([1.55, 1.38, 1.16], 0.8 + rnd() * 0.35), 0.97);
        yy += hh;
      }
    }
    for (let i = 0; i < 3; i++)
      slab(b.wood, front, at + (rnd() - 0.5) * 0.06, y + DOOR_H + i * 0.085, y + DOOR_H + i * 0.085 + 0.075, dw + 0.62 - i * 0.05, -0.05, 0.1 + rnd() * 0.04, mul([0.75, 0.62, 0.5], 0.75 + rnd() * 0.4));
    slab(b.stone, front, at, y - 0.06, y + 0.012, dw, -0.34, 0.1, [1.3, 1.2, 1.04]);

    if (street) {
      const side = rnd() < 0.5 ? -1 : 1;
      const beside = at + side * (dw / 2 + 0.75);
      if (rnd() < 0.3 && Math.abs(beside) < front.len / 2 - 0.4) {
        const [jx, jz] = front.at(beside, 0.24);
        const s = 0.55 + rnd() * 0.25, k2 = 0.75 + rnd() * 0.35;
        b.pot.lathe(jx, H(jx, jz) - 0.03, jz, [[0.14 * s, 0], [0.3 * s, 0.18 * s], [0.35 * s, 0.4 * s], [0.3 * s, 0.58 * s], [0.12 * s, 0.74 * s], [0.11 * s, 0.8 * s], [0.17 * s, 0.88 * s], [0.12 * s, 0.88 * s], [0.08 * s, 0.78 * s]], 14, [k2 * 1.15, k2 * 0.62, k2 * 0.4]);
      }
      if (rnd() < 0.12) {
        // palm-mat awning cantilevered over the door, leaving the narrow lane clear
        const wd = dw + 0.8, yy = y + DOOR_H + 0.55;
        for (const s of [-1, 1]) b.wood.beam(P(front, at + s * (wd / 2 - 0.08), -0.1, yy), P(front, at + s * (wd / 2 - 0.08), 0.75, yy - 0.2), 0.035, [0.7, 0.58, 0.45]);
        for (let i = 0; i < 9; i++) {
          const a0 = at - wd / 2 + (i * wd) / 9, a1 = a0 + wd / 9 - 0.015;
          const q: V3[] = [P(front, a0, 0, yy + 0.05), P(front, a1, 0, yy + 0.05), P(front, a1, 0.8 + rnd() * 0.12, yy - 0.18), P(front, a0, 0.8 + rnd() * 0.12, yy - 0.18)];
          const c = mul([0.95, 0.72, 0.36], 0.6 + rnd() * 0.45);
          b.mat.quad(q[0], q[1], q[2], q[3], c);
          b.mat.quad(q[3], q[2], q[1], q[0], mul(c, 0.7));
        }
      }
    }

    /* ---- windows: timber frame and grille set into the real openings ---- */
    for (const r of h.runs) {
      if (r.court) continue;
      const f = faces[r.face];
      for (const o of r.openings) {
        if (o.sill === 0) continue;
        const wy = y + o.sill, wh = o.top - o.sill, ww = o.w, a = o.c;
        const wc: RGB = mul([0.8, 0.66, 0.52], 0.75 + rnd() * 0.4);
        slab(b.stone, f, a, wy - 0.08, wy + 0.005, ww + 0.22, -0.05, 0.1, [1.4, 1.27, 1.08]);
        slab(b.wood, f, a, wy + wh, wy + wh + 0.11, ww + 0.26, -0.03, 0.09, wc);
        for (const s of [-1, 1]) slab(b.wood, f, a + s * (ww / 2 + 0.02), wy, wy + wh, 0.07, -0.08, 0.05, wc);
        const bars = ww > 0.62 ? 3 : 2;
        for (let i = 1; i <= bars; i++) slab(b.wood, f, a - ww / 2 + (i * ww) / (bars + 1), wy, wy + wh, 0.028, -0.07, -0.04, wc);
        slab(b.wood, f, a, wy + wh * 0.5, wy + wh * 0.5 + 0.028, ww, -0.07, -0.04, wc);
        if (rnd() < 0.14) {
          const s = rnd() < 0.5 ? -1 : 1;
          const pc = PAINTS[(rnd() * PAINTS.length) | 0];
          for (let i = 0; i < 3; i++)
            slab(b.paint, f, a + s * (ww / 2 + 0.1 + (i * ww) / 6), wy + 0.02, wy + wh - 0.02, ww / 6 - 0.012, 0.03, 0.06, mul(pc, 0.8 + rnd() * 0.3));
        }
      }
    }

    for (const f of faces) {
      if (f.d > 6) continue;
      // irregular limestone footing
      for (let a = -f.len / 2; a < f.len / 2 - 0.15; ) {
        const wd = Math.min(0.28 + rnd() * 0.45, f.len / 2 - a);
        const [px, pz] = f.at(a + wd / 2, 0.06);
        const gy = H(px, pz);
        if (!(f.face === 0 && Math.abs(a + wd / 2 - at) < 1.05)) {
          const k = 0.62 + rnd() * 0.45;
          b.stone.box(px, pz, gy - 0.3, gy + 0.04 + rnd() * rnd() * 0.24, wd - 0.01, 0.09 + rnd() * 0.08, f.rot, [k * 1.75, k * 1.58, k * 1.36], { taper: 0.6, jitter: 0.1, rnd });
        }
        a += wd;
      }
      // patches where the render has fallen away from the mud bricks
      if (rnd() < 0.25) {
        const a0 = (rnd() - 0.5) * (f.len - 2.6), [px, pz] = f.at(a0, 0.2);
        const by = H(px, pz) + 0.45 + rnd() * 0.5;
        const clash = h.runs[f.face].openings.some((o) => Math.abs(o.c - a0) < o.w / 2 + 1);
        if (!clash) {
          const rows = 4 + ((rnd() * 5) | 0);
          for (let r = 0; r < rows; r++) {
            const yy = by + r * 0.095;
            const wide = Math.sin(((r + 0.7) / (rows + 0.4)) * Math.PI) * (1.3 + rnd() * 0.5);
            for (let a = -wide / 2 + (r % 2) * 0.12; a < wide / 2; a += 0.27)
              slab(b.brick, f, a0 + a, yy, yy + 0.08, 0.245, -0.05, 0.012 + rnd() * 0.018, mul([0.92, 0.7, 0.52], 0.75 + rnd() * 0.45));
          }
        }
      }
    }
    // palm-wood rain spouts and joist ends
    const spout = faces[(rnd() * 4) | 0], sa = (rnd() - 0.5) * (spout.len - 1.6);
    b.wood.beam(P(spout, sa, -0.15, h.roofY + 0.04), P(spout, sa, 0.55, h.roofY - 0.06), 0.055, [0.55, 0.44, 0.34]);
    if (rnd() < 0.45) {
      const f = faces[rnd() < 0.5 ? 1 : 2];
      for (let a = -f.len / 2 + 0.8; a < f.len / 2 - 0.5; a += 0.85) b.wood.beam(P(f, a, -0.1, h.roofY - 0.32), P(f, a, 0.3, h.roofY - 0.34), 0.06, [0.6, 0.5, 0.4]);
    }
    // rugs and washing hung over the parapet
    if (rnd() < 0.1) {
      const f = faces[(rnd() * 4) | 0];
      const a = (rnd() - 0.5) * (f.len - 2);
      const col = CLOTHS[(rnd() * CLOTHS.length) | 0], trim = CLOTHS[(rnd() * CLOTHS.length) | 0];
      const width = 0.85 + rnd() * 0.5, low = h.roofY - 0.45 - rnd() * 0.35;
      const bands = 11, bh = (h.roofY + 0.7 - low) / bands;
      for (let k = 0; k < bands; k++) {
        const c2: RGB = k === 0 || k === bands - 1 || k === 5 ? trim : k % 3 === 1 ? [0.85, 0.74, 0.55] : col;
        slab(b.cloth, f, a, low + k * bh, low + (k + 1) * bh, width, 0.02, 0.07 + (k % 2) * 0.006, c2);
      }
      for (let u = -width / 2 + 0.04; u < width / 2; u += 0.07) slab(b.cloth, f, a + u, low - 0.09 - rnd() * 0.05, low, 0.025, 0.02, 0.06, [0.85, 0.76, 0.6]);
    }
  }
}

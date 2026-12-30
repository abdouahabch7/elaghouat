/** Close-up architecture: doors, lattice windows, stone footings, brick scars, benches, awnings. */
import { Builder, type RGB, type V3 } from "./builder";
import { mulberry32 } from "./noise";
import { SQUARE, STREETS, lineDist } from "./layout";
import type { PBR } from "./textures";

export interface Facade {
  x: number; z: number; w: number; d: number; rot: number;
  top: number; storeys: number; color: RGB;
}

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

const DARK: RGB = [0.04, 0.028, 0.02];
const IRON: RGB = [0.1, 0.085, 0.075];
const PAINTS: RGB[] = [[0.3, 0.62, 0.66], [0.25, 0.45, 0.72], [0.34, 0.55, 0.35], [0.85, 0.34, 0.22]];

const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export function addHouseDetails(houses: Facade[], b: DetailBuilders, H: (x: number, z: number) => number) {
  const rnd = mulberry32(1853);

  for (const h of houses) {
    const cs = Math.cos(h.rot), sn = Math.sin(h.rot);
    // score each face by how close it is to a street or the market
    const faces = [0, 1, 2, 3].map((face) => {
      const half = face % 2 === 0 ? h.d / 2 : h.w / 2;
      const len = face % 2 === 0 ? h.w : h.d;
      const sign = face === 0 || face === 3 ? -1 : 1;
      /** local point: `a` along the face, `o` outward from the wall */
      const at = (a: number, o: number): [number, number] => {
        const lx = face % 2 === 0 ? a : sign * (half + o);
        const lz = face % 2 === 0 ? sign * (half + o) : a;
        return [h.x + lx * cs - lz * sn, h.z + lx * sn + lz * cs];
      };
      const m = at(0, 1.5);
      let d = Math.hypot((m[0] - SQUARE.c[0]) / SQUARE.rx, (m[1] - SQUARE.c[1]) / SQUARE.rz) < 1.25 ? 0 : 1e9;
      for (const s of STREETS) d = Math.min(d, lineDist(m[0], m[1], s.pts) - s.w / 2);
      return { face, len, at, d, rot: face % 2 === 0 ? h.rot : h.rot + Math.PI / 2 };
    });
    faces.sort((a, b2) => a.d - b2.d);
    const street = faces[0].d < 9;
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

    /* ---- door ---- */
    const door = (f: F, along: number) => {
      const [gx, gz] = f.at(along, 0.4);
      const y = H(gx, gz);
      const room = h.top - y;
      if (room < 2.1 || room > 9) return;
      const dh = Math.min(2.05, room - 0.6);
      const dw = 1.05 + rnd() * 0.2;
      const painted = rnd() < 0.3;
      const tone = painted ? PAINTS[(rnd() * PAINTS.length) | 0] : ([0.82, 0.68, 0.55] as RGB);
      const leaf = painted ? b.paint : b.wood;
      slab(b.dark, f, along, y - 0.5, y + dh, dw + 0.08, -0.02, 0.04, DARK);
      const n = 5;
      for (let i = 0; i < n; i++)
        slab(leaf, f, along - dw / 2 + ((i + 0.5) * dw) / n, y - 0.3, y + dh - 0.02, dw / n - 0.014, 0.03, 0.075 + rnd() * 0.012, mul(tone, 0.82 + rnd() * 0.36));
      for (const yy of [0.38, dh - 0.45]) {
        slab(leaf, f, along, y + yy, y + yy + 0.13, dw - 0.06, 0.07, 0.11, mul(tone, 0.7));
        for (let i = 0; i < n; i++)
          slab(b.dark, f, along - dw / 2 + ((i + 0.5) * dw) / n, y + yy + 0.04, y + yy + 0.085, 0.045, 0.1, 0.132, IRON, 0.6);
      }
      // iron ring
      const k = P(f, along + dw * 0.2, 0.11, y + 1.05);
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
        const q = P(f, along + dw * 0.2 + Math.cos(a0) * 0.075, 0.12, k[1] + Math.sin(a0) * 0.075);
        const r = P(f, along + dw * 0.2 + Math.cos(a1) * 0.075, 0.12, k[1] + Math.sin(a1) * 0.075);
        b.dark.beam(q, r, 0.012, IRON);
      }
      // dressed stone jambs
      for (const s of [-1, 1]) {
        let yy = y - 0.3;
        while (yy < y + dh - 0.05) {
          const hh = Math.min(0.24 + rnd() * 0.24, y + dh - yy);
          const wd = 0.19 + rnd() * 0.14;
          slab(b.stone, f, along + s * (dw / 2 + wd / 2 + 0.02), yy, yy + hh - 0.018, wd, -0.05, 0.1 + rnd() * 0.03, mul([1.55, 1.38, 1.16], 0.8 + rnd() * 0.35), 0.97);
          yy += hh;
        }
      }
      if (rnd() < 0.4 && room > dh + 1) {
        // round-headed stone arch with a dark tympanum
        const r = dw / 2 + 0.14;
        for (let i = 0; i < 9; i++) {
          const a0 = Math.PI - (i / 9) * Math.PI, a1 = Math.PI - ((i + 1) / 9) * Math.PI;
          const c = mul([1.55, 1.36, 1.14], 0.82 + rnd() * 0.3);
          const pt = (a: number, rr: number, o: number) => P(f, along + Math.cos(a) * rr, o, y + dh + Math.sin(a) * rr * 0.85);
          const q: V3[] = [pt(a0, r - 0.14, 0.12), pt(a1, r - 0.14, 0.12), pt(a1, r + 0.13, 0.12), pt(a0, r + 0.13, 0.12)];
          b.stone.quad(q[0], q[1], q[2], q[3], c);
          b.stone.quad(q[3], q[2], q[1], q[0], c);
          b.dark.tri(P(f, along, 0.03, y + dh), pt(a0, r - 0.14, 0.035), pt(a1, r - 0.14, 0.035), DARK);
          b.dark.tri(P(f, along, 0.03, y + dh), pt(a1, r - 0.14, 0.035), pt(a0, r - 0.14, 0.035), DARK);
        }
      } else {
        for (let i = 0; i < 3; i++)
          slab(b.wood, f, along + (rnd() - 0.5) * 0.06, y + dh + i * 0.085, y + dh + i * 0.085 + 0.075, dw + 0.62 - i * 0.05, -0.05, 0.14 + rnd() * 0.04, mul([0.75, 0.62, 0.5], 0.75 + rnd() * 0.4));
      }
      slab(b.stone, f, along, y - 0.3, y + 0.1, dw + 0.35, 0, 0.42, [1.3, 1.2, 1.04], 0.94);

      if (street) {
        const side = rnd() < 0.5 ? -1 : 1;
        const beside = along + side * (dw / 2 + 1.15);
        if (rnd() < 0.3 && Math.abs(beside) < f.len / 2 - 0.8) {
          // dukkana: built-in bench by the door
          const [bx, bz] = f.at(beside, 0.25);
          slab(b.plaster, f, beside, H(bx, bz) - 0.4, H(bx, bz) + 0.44, 1.3, 0, 0.4, mul(h.color, 0.92), 0.93);
        } else if (rnd() < 0.45 && Math.abs(beside) < f.len / 2 - 0.3) {
          const [jx, jz] = f.at(beside, 0.34);
          const s = 0.7 + rnd() * 0.45, k2 = 0.75 + rnd() * 0.35;
          b.pot.lathe(jx, H(jx, jz) - 0.03, jz, [[0.14 * s, 0], [0.3 * s, 0.18 * s], [0.35 * s, 0.4 * s], [0.3 * s, 0.58 * s], [0.12 * s, 0.74 * s], [0.11 * s, 0.8 * s], [0.17 * s, 0.88 * s], [0.12 * s, 0.88 * s], [0.08 * s, 0.78 * s]], 14, [k2 * 1.15, k2 * 0.62, k2 * 0.4]);
        }
        if (rnd() < 0.14 && room > 2.9) {
          // palm-mat awning on two poles
          const wd = dw + 1.3, yy = y + dh + 0.55;
          for (const s of [-1, 1]) {
            const [px, pz] = f.at(along + s * (wd / 2 - 0.08), 1.1);
            b.wood.beam([px, H(px, pz) - 0.1, pz], [px, yy - 0.32, pz], 0.045, [0.7, 0.58, 0.45]);
            b.wood.beam(P(f, along + s * (wd / 2 - 0.08), 0, yy), P(f, along + s * (wd / 2 - 0.08), 1.25, yy - 0.34), 0.035, [0.7, 0.58, 0.45]);
          }
          const strips = 9;
          for (let i = 0; i < strips; i++) {
            const a0 = along - wd / 2 + (i * wd) / strips, a1 = a0 + wd / strips - 0.015;
            const q: V3[] = [P(f, a0, 0, yy + 0.05), P(f, a1, 0, yy + 0.05), P(f, a1, 1.3 + rnd() * 0.15, yy - 0.3), P(f, a0, 1.3 + rnd() * 0.15, yy - 0.3)];
            const c = mul([0.95, 0.72, 0.36], 0.6 + rnd() * 0.45);
            b.mat.quad(q[0], q[1], q[2], q[3], c);
            b.mat.quad(q[3], q[2], q[1], q[0], mul(c, 0.7));
          }
        }
      }
    };

    /* ---- window with timber frame and wooden grille ---- */
    const window = (f: F, along: number, y: number) => {
      const ww = 0.42 + rnd() * 0.28, wh = ww * (1.15 + rnd() * 0.25);
      const [gx, gz] = f.at(along, 0.3);
      if (y - H(gx, gz) < 1.3) return;
      slab(b.dark, f, along, y, y + wh, ww, -0.02, 0.035, DARK);
      const wc: RGB = mul([0.8, 0.66, 0.52], 0.75 + rnd() * 0.4);
      slab(b.stone, f, along, y - 0.09, y, ww + 0.28, -0.03, 0.14, [1.4, 1.27, 1.08]);
      slab(b.wood, f, along, y + wh, y + wh + 0.11, ww + 0.3, -0.03, 0.12, wc);
      for (const s of [-1, 1]) slab(b.wood, f, along + s * (ww / 2 + 0.035), y, y + wh, 0.07, 0, 0.085, wc);
      const bars = ww > 0.55 ? 3 : 2;
      for (let i = 1; i <= bars; i++) slab(b.wood, f, along - ww / 2 + (i * ww) / (bars + 1), y, y + wh, 0.028, 0.035, 0.065, wc);
      slab(b.wood, f, along, y + wh * 0.5, y + wh * 0.5 + 0.028, ww, 0.04, 0.07, wc);
      if (rnd() < 0.14) {
        const s = rnd() < 0.5 ? -1 : 1;
        const pc = PAINTS[(rnd() * PAINTS.length) | 0];
        for (let i = 0; i < 3; i++)
          slab(b.paint, f, along + s * (ww / 2 + 0.12 + (i * ww) / 6), y + 0.02, y + wh - 0.02, ww / 6 - 0.012, 0.09, 0.12, mul(pc, 0.8 + rnd() * 0.3));
      }
    };

    const span = (f: F, margin: number) => (rnd() - 0.5) * Math.max(0, f.len - margin);
    const main = street ? faces[0] : faces[(rnd() * 4) | 0];
    const doorAt = span(main, 3.2);
    door(main, doorAt);
    if (faces[1].d < 6 && rnd() < 0.55) door(faces[1], span(faces[1], 3.2));

    const used: { f: F; a: number }[] = [];
    for (let i = 0; i < (street ? 4 : 2); i++) {
      const f = faces[(rnd() * (street ? 2 : 4)) | 0];
      let a = span(f, 2);
      if (f === main && Math.abs(a - doorAt) < 1.35) a = doorAt + (a < doorAt ? -1.5 : 1.5);
      if (Math.abs(a) > f.len / 2 - 0.7 || used.some((u) => u.f === f && Math.abs(u.a - a) < 1.45)) continue;
      used.push({ f, a });
      window(f, a, h.top - 1.3 - (rnd() < 0.2 ? 0.25 : 0));
    }
    // upper-storey openings on two different walls, clear of the awnings
    if (h.storeys === 2 && h.top - H(h.x, h.z) > 4.6) for (let i = 0; i < 2; i++) window(faces[i], span(faces[i], 2), h.top - 2.85);

    for (const f of faces.slice(0, 3)) {
      if (f.d > 11) continue;
      // irregular limestone footing
      for (let a = -f.len / 2; a < f.len / 2 - 0.15; ) {
        const wd = Math.min(0.28 + rnd() * 0.45, f.len / 2 - a);
        const [px, pz] = f.at(a + wd / 2, 0.1);
        const y = H(px, pz);
        if (!(f === main && Math.abs(a + wd / 2 - doorAt) < 1.05)) {
          const k = 0.62 + rnd() * 0.45;
          b.stone.box(px, pz, y - 0.3, y + 0.04 + rnd() * rnd() * 0.24, wd - 0.01, 0.11 + rnd() * 0.12, f.rot, [k * 1.75, k * 1.58, k * 1.36], { taper: 0.6, jitter: 0.13, rnd });
        }
        a += wd;
      }
      // patches where the render has fallen away from the mud bricks
      if (rnd() < 0.4) {
        const a0 = span(f, 2.6), [px, pz] = f.at(a0, 0.2);
        const y0 = H(px, pz) + 0.45 + rnd() * 1.4;
        if (f !== main || Math.abs(a0 - doorAt) > 1.9) {
          const rows = 4 + ((rnd() * 5) | 0);
          for (let r = 0; r < rows; r++) {
            const y = y0 + r * 0.095;
            if (y > h.top - 0.3) break;
            const wide = Math.sin(((r + 0.7) / (rows + 0.4)) * Math.PI) * (1.3 + rnd() * 0.5);
            for (let a = -wide / 2 + (r % 2) * 0.12; a < wide / 2; a += 0.27)
              slab(b.brick, f, a0 + a, y, y + 0.08, 0.245, -0.05, 0.014 + rnd() * 0.022, mul([0.92, 0.7, 0.52], 0.75 + rnd() * 0.45));
          }
        }
      }
    }
    // palm-wood rain spouts
    for (let i = 0; i < 2; i++) {
      if (rnd() < 0.4) continue;
      const f = faces[(rnd() * 3) | 0], a = span(f, 1.6);
      b.wood.beam(P(f, a, -0.15, h.top + 0.04), P(f, a, 0.55, h.top - 0.06), 0.055, [0.55, 0.44, 0.34]);
    }
  }
}

/**
 * Furniture and decoration of a Saharan household around 1850. Houses are furnished
 * only as the visitor comes near, deterministically from each house's seed.
 */
import * as THREE from "three";
import { Builder, type RGB, type V3 } from "./builder";
import {
  STAIR_W, T, roofRects, runRect, segments, stairOf, toWorld, type House,
} from "./houses";
import { mulberry32 } from "./noise";

export interface InteriorMaterials {
  cloth: THREE.Material; wood: THREE.Material; plaster: THREE.Material; clay: THREE.Material;
}

const RED: RGB = [0.62, 0.07, 0.045];
const DEEP: RGB = [0.3, 0.035, 0.035];
const INDIGO: RGB = [0.07, 0.1, 0.33];
const SAFFRON: RGB = [0.85, 0.5, 0.07];
const WOOL: RGB = [1.05, 0.98, 0.84];
const BLACK: RGB = [0.07, 0.05, 0.04];
const GREEN: RGB = [0.1, 0.25, 0.12];
const PALM: RGB = [0.95, 0.72, 0.36];
const BRASS: RGB = [2.3, 1.45, 0.35];
const COPPER: RGB = [1.7, 0.62, 0.28];
const CLAY: RGB = [1.05, 0.6, 0.38];
const WOOD: RGB = [0.62, 0.46, 0.32];
const LEATHER: RGB = [0.55, 0.22, 0.09];
const IRON: RGB = [0.14, 0.13, 0.13];
const LIME: RGB = [1.25, 1.2, 1.08];

function furnish(h: House, mats: InteriorMaterials) {
  const rnd = mulberry32(h.seed);
  const cloth = new Builder(1.2), wood = new Builder(1.6), plaster = new Builder(3), clay = new Builder(2);
  h.furniture = [];
  const y0 = h.floor;
  const pick = <V,>(a: V[]) => a[(rnd() * a.length) | 0];

  /* ---- helpers in house-local coordinates, heights above the floor ---- */
  const W = (lx: number, y: number, lz: number): V3 => {
    const p = toWorld(h, lx, lz);
    return [p[0], y0 + y, p[1]];
  };
  const box = (b: Builder, x: number, z: number, a: number, c: number, wx: number, dz: number, col: RGB, taper = 1, turn = 0) => {
    const p = toWorld(h, x, z);
    b.box(p[0], p[1], y0 + a, y0 + c, wx, dz, h.rot + turn, col, { taper });
  };
  const lathe = (b: Builder, x: number, y: number, z: number, prof: [number, number][], col: RGB, seg = 10) => {
    const p = toWorld(h, x, z);
    b.lathe(p[0], y0 + y, p[1], prof, seg, col);
  };
  const beam = (b: Builder, a: V3, c: V3, r: number, col: RGB) => b.beam(W(...a), W(...c), r, col);
  const solid = (x: number, z: number, wx: number, dz: number, height: number) =>
    h.furniture.push({ x0: x - wx / 2, x1: x + wx / 2, z0: z - dz / 2, z1: z + dz / 2, y0, y1: y0 + height });
  /** double-sided flat triangle */
  const tri = (b: Builder, a: V3, c: V3, d: V3, col: RGB) => {
    b.tri(W(...a), W(...c), W(...d), col);
    b.tri(W(...a), W(...d), W(...c), col);
  };

  /* ---- objects ---- */

  /** a woven carpet with banded border, central lozenges and fringes */
  const rug = (x: number, z: number, w: number, d: number, y = 0) => {
    const field = pick([RED, DEEP, RED, INDIGO]);
    const second = pick([WOOL, SAFFRON, BLACK]);
    const layer = (ww: number, dd: number, col: RGB, lift: number) => box(cloth, x, z, y, y + lift, ww, dd, col);
    layer(w, d, field, 0.012);
    layer(w - 0.14, d - 0.14, second, 0.014);
    layer(w - 0.28, d - 0.28, BLACK, 0.016);
    layer(w - 0.34, d - 0.34, field, 0.018);
    const along = w > d;
    const n = Math.max(2, Math.floor((Math.max(w, d) - 0.5) / 0.55));
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n - 0.5) * (Math.max(w, d) - 0.45);
      const cx = along ? x + u : x, cz = along ? z : z + u;
      const r = Math.min(Math.min(w, d) * 0.28, 0.34);
      for (const [k, col, lift] of [[1, second, 0.021], [0.66, BLACK, 0.023], [0.36, SAFFRON, 0.025]] as [number, RGB, number][]) {
        const s = r * k;
        tri(cloth, [cx - s, y + lift, cz], [cx, y + lift, cz - s], [cx + s, y + lift, cz], col);
        tri(cloth, [cx - s, y + lift, cz], [cx + s, y + lift, cz], [cx, y + lift, cz + s], col);
      }
    }
    const len = along ? d : w;
    for (let u = -len / 2 + 0.04; u < len / 2; u += 0.09)
      for (const s of [-1, 1])
        box(cloth, along ? x + s * (w / 2 + 0.06) : x + u, along ? z + u : z + s * (d / 2 + 0.06), y, y + 0.008, along ? 0.12 : 0.025, along ? 0.025 : 0.12, WOOL);
  };

  /** plaited palm-leaf mat */
  const mat = (x: number, z: number, w: number, d: number, y = 0) => {
    for (let i = 0, n = Math.floor(w / 0.12); i < n; i++) {
      const k = i % 2 ? 1 : 0.78;
      box(cloth, x - w / 2 + ((i + 0.5) * w) / n, z, y, y + 0.012 + (i % 2) * 0.003, w / n, d, [PALM[0] * k, PALM[1] * k, PALM[2] * k]);
    }
  };

  const cushion = (x: number, y: number, z: number, w: number, d: number, col = pick([RED, INDIGO, SAFFRON, GREEN])) => {
    box(cloth, x, z, y, y + 0.14, w, d, col, 0.9);
    box(cloth, x, z, y + 0.14, y + 0.2, w * 0.86, d * 0.86, col, 0.65);
    box(cloth, x, z, y + 0.06, y + 0.09, w + 0.008, d + 0.008, WOOL);
  };

  /** masonry sleeping bench with mattress, striped blanket and bolsters; runs along x */
  const bench = (x: number, z: number, w: number, d = 0.9) => {
    box(plaster, x, z, 0, 0.36, w, d, LIME, 0.98);
    box(plaster, x, z, 0.04, 0.09, w + 0.01, d + 0.01, [0.8, 0.28, 0.15]);
    box(cloth, x, z, 0.36, 0.46, w - 0.06, d - 0.08, WOOL, 0.97);
    const blanket = pick([RED, INDIGO, DEEP]);
    const bw = w * 0.55;
    for (let i = 0; i < 9; i++)
      box(cloth, x + (rnd() < 0.5 ? 0 : 0.003) - w * 0.18 + ((i + 0.5) / 9 - 0.5) * bw, z, 0.42, 0.49 + (i % 2) * 0.003, bw / 9, d - 0.04, i % 4 === 1 ? WOOL : i % 4 === 3 ? BLACK : blanket);
    cushion(x + w / 2 - 0.32, 0.46, z, 0.45, d * 0.65);
    if (w > 2.2) cushion(x + w / 2 - 0.85, 0.46, z - d * 0.2, 0.42, 0.3);
    solid(x, z, w, d, 0.7);
  };

  /** painted wedding chest studded with brass */
  const chest = (x: number, z: number, turn = 0) => {
    const col = pick([GREEN, DEEP, [0.35, 0.18, 0.08] as RGB]);
    const q = Math.abs(Math.sin(turn)) > 0.5;
    const w = 1.05, d = 0.5;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) box(wood, x + sx * (q ? 0.18 : 0.45), z + sz * (q ? 0.45 : 0.18), 0, 0.1, 0.09, 0.09, WOOD);
    box(wood, x, z, 0.1, 0.56, w, d, col, 1, turn);
    box(wood, x, z, 0.56, 0.66, w + 0.05, d + 0.05, col, 0.86, turn);
    for (const yy of [0.14, 0.5]) box(clay, x, z, yy, yy + 0.035, w + 0.015, d + 0.015, BRASS, 1, turn);
    for (let u = -0.42; u <= 0.43; u += 0.14)
      for (const s of [-1, 1]) {
        const px = q ? x + s * 0.258 : x + u, pz = q ? z + u : z + s * 0.258;
        box(clay, px, pz, 0.31, 0.35, 0.035, 0.035, BRASS);
      }
    solid(x, z, q ? d : w, q ? w : d, 0.7);
  };

  /** great storage jar for grain, dates, oil or water */
  const jar = (x: number, z: number, s: number, y = 0) => {
    const k = 0.75 + rnd() * 0.4;
    const col: RGB = [CLAY[0] * k, CLAY[1] * k, CLAY[2] * k];
    lathe(clay, x, y, z, [[0.14 * s, 0], [0.3 * s, 0.18 * s], [0.35 * s, 0.42 * s], [0.28 * s, 0.62 * s], [0.13 * s, 0.76 * s], [0.12 * s, 0.82 * s], [0.18 * s, 0.9 * s], [0.13 * s, 0.9 * s], [0.1 * s, 0.84 * s], [0, 0.83 * s]], col, 12);
    lathe(clay, x, y + 0.4 * s, z, [[0.355 * s, 0], [0.352 * s, 0.05 * s]], BLACK, 12);
    if (y === 0) solid(x, z, 0.6 * s, 0.6 * s, 0.9 * s);
  };

  const basket = (x: number, y: number, z: number, r: number, goods?: RGB) => {
    lathe(clay, x, y, z, [[0, 0.01], [r * 0.7, 0], [r, r * 0.75], [r * 1.07, r * 0.86], [r * 0.94, r * 0.86]], [1.3, 0.95, 0.45], 12);
    if (goods) lathe(clay, x, y, z, [[r * 0.95, r * 0.75], [r * 0.55, r * 1.05], [0, r * 1.15]], goods, 10);
  };

  /** low round table with a brass tray, a coffee pot and little cups */
  const table = (x: number, z: number) => {
    lathe(wood, x, 0, z, [[0.2, 0], [0.11, 0.12], [0.13, 0.26], [0, 0.26]], WOOD, 8);
    lathe(wood, x, 0.26, z, [[0.1, 0], [0.42, 0.02], [0.42, 0.07], [0, 0.07]], WOOD, 16);
    lathe(clay, x, 0.33, z, [[0.3, 0], [0.37, 0.025], [0.34, 0.028], [0, 0.012]], BRASS, 18);
    lathe(clay, x - 0.08, 0.345, z - 0.05, [[0.06, 0], [0.11, 0.08], [0.07, 0.17], [0.035, 0.24], [0.05, 0.26], [0, 0.31]], COPPER);
    beam(clay, [x - 0.01, 0.43, z - 0.05], [x + 0.11, 0.54, z - 0.05], 0.012, COPPER);
    for (let i = 0; i < 4; i++) {
      const a = 0.4 + i * 0.75;
      lathe(clay, x + Math.cos(a) * 0.2, 0.345, z + Math.sin(a) * 0.2, [[0.025, 0], [0.042, 0.07], [0.033, 0.07], [0, 0.02]], [1.4, 1.5, 1.45], 8);
    }
    basket(x - 0.17, 0.345, z + 0.17, 0.09, [0.4, 0.12, 0.02]);
    solid(x, z, 0.75, 0.75, 0.55);
  };

  /** the three-stone hearth with its cooking pot and couscous steamer */
  const hearth = (x: number, z: number) => {
    lathe(plaster, x, 0, z, [[0.46, 0], [0.42, 0.02], [0, 0.022]], [0.25, 0.2, 0.17], 14);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      lathe(plaster, x + Math.cos(a) * 0.22, 0, z + Math.sin(a) * 0.22, [[0.09, 0], [0.11, 0.08], [0.05, 0.17], [0, 0.18]], [0.5, 0.42, 0.34], 6);
    }
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + 0.5;
      beam(wood, [x, 0.04, z], [x + Math.cos(a) * 0.38, 0.05, z + Math.sin(a) * 0.38], 0.018, [0.2, 0.13, 0.09]);
      lathe(clay, x + (rnd() - 0.5) * 0.18, 0.02, z + (rnd() - 0.5) * 0.18, [[0.03, 0], [0, 0.04]], [6, 1.2, 0.1], 5);
    }
    lathe(clay, x, 0.18, z, [[0.1, 0], [0.2, 0.08], [0.2, 0.19], [0.14, 0.24]], [0.28, 0.18, 0.13]);
    lathe(clay, x, 0.42, z, [[0.14, 0], [0.19, 0.16], [0.16, 0.16], [0.09, 0.2], [0, 0.22]], CLAY);
    solid(x, z, 0.65, 0.65, 0.6);
  };

  /** rotary hand quern on a mat */
  const quern = (x: number, z: number) => {
    mat(x, z, 0.8, 0.8);
    lathe(plaster, x, 0.012, z, [[0.26, 0], [0.26, 0.1], [0, 0.11]], [0.62, 0.58, 0.52], 14);
    lathe(plaster, x, 0.122, z, [[0.23, 0], [0.22, 0.09], [0.05, 0.11], [0, 0.11]], [0.72, 0.67, 0.6], 14);
    beam(wood, [x + 0.15, 0.2, z], [x + 0.15, 0.38, z], 0.018, WOOD);
    basket(x - 0.28, 0.012, z + 0.26, 0.13, [1.3, 1.05, 0.5]);
  };

  /** upright loom with a burnous half woven; stands against a wall, running along z */
  const loom = (x: number, z: number, side: number) => {
    for (const s of [-1, 1]) beam(wood, [x, 0, z + s * 0.75], [x, 1.9, z + s * 0.75], 0.045, WOOD);
    for (const yy of [0.22, 1.82]) beam(wood, [x, yy, z - 0.82], [x, yy, z + 0.82], 0.04, WOOD);
    for (let u = -0.66; u <= 0.67; u += 0.055) beam(cloth, [x, 0.22, z + u], [x, 1.82, z + u], 0.004, WOOL);
    const rows = 14;
    for (let i = 0; i < rows; i++)
      box(cloth, x + side * 0.008, z, 0.24 + i * 0.055, 0.29 + i * 0.055, 0.015, 1.36, i % 7 === 2 ? RED : i % 7 === 4 ? BLACK : WOOL);
    beam(wood, [x + side * 0.05, 1.02, z - 0.75], [x + side * 0.05, 1.02, z + 0.75], 0.016, WOOD);
    for (let i = 0; i < 3; i++) lathe(cloth, x + side * 0.26, 0, z - 0.5 + i * 0.22, [[0, 0], [0.09, 0.04], [0.09, 0.11], [0, 0.16]], pick([WOOL, RED, INDIGO]), 8);
    solid(x + side * 0.08, z, 0.4, 1.7, 1.9);
  };

  /** goatskin water bag slung from a tripod */
  const guerba = (x: number, z: number) => {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      beam(wood, [x + Math.cos(a) * 0.36, 0, z + Math.sin(a) * 0.36], [x - Math.cos(a) * 0.05, 1.3, z - Math.sin(a) * 0.05], 0.025, WOOD);
    }
    lathe(clay, x, 0.46, z, [[0, 0], [0.17, 0.08], [0.2, 0.25], [0.12, 0.44], [0.045, 0.53], [0, 0.55]], [0.3, 0.17, 0.1]);
    beam(cloth, [x, 1.0, z], [x, 1.24, z], 0.008, BLACK);
    lathe(clay, x + 0.18, 0, z + 0.2, [[0.06, 0], [0.11, 0.05], [0.1, 0.13], [0.07, 0.11], [0, 0.05]], COPPER);
    solid(x, z, 0.6, 0.6, 1.3);
  };

  const sacks = (x: number, z: number) => {
    for (const [dx, dz, s] of [[0, 0, 1], [0.04, 0.46, 0.85], [-0.02, 0.2, 0.7]]) {
      const k = 0.75 + rnd() * 0.4;
      lathe(cloth, x + dx, s === 0.7 ? 0.5 : 0, z + dz, [[0.2 * s, 0], [0.27 * s, 0.2 * s], [0.22 * s, 0.5 * s], [0.08 * s, 0.63 * s], [0.12 * s, 0.73 * s], [0, 0.7 * s]], [0.8 * k, 0.62 * k, 0.38 * k]);
    }
    solid(x, z + 0.23, 0.55, 1, 0.8);
  };

  const cradle = (x: number, z: number) => {
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) beam(wood, [x + s * 0.5, 0, z + t * 0.28], [x + s * 0.45, 1.15, z], 0.022, WOOD);
    }
    beam(wood, [x - 0.45, 1.13, z], [x + 0.45, 1.13, z], 0.025, WOOD);
    box(cloth, x, z, 0.5, 0.66, 0.66, 0.34, RED, 1.08);
    box(cloth, x, z, 0.65, 0.69, 0.66, 0.32, WOOL);
    for (const s of [-1, 1]) beam(cloth, [x + s * 0.3, 0.66, z], [x + s * 0.3, 1.13, z], 0.007, WOOL);
    solid(x, z, 1.05, 0.6, 1.1);
  };

  /* ---- wall decoration; (x,z) lies on the wall face, `n` points into the room ---- */
  type Wall = { x: number; z: number; nx: number; nz: number };
  const onWall = (p: Wall, a: number, o: number): [number, number] => [p.x + p.nz * a + p.nx * o, p.z - p.nx * a + p.nz * o];
  const panel = (b: Builder, p: Wall, a: number, ya: number, yb: number, len: number, depth: number, col: RGB, o = depth / 2) => {
    const [x, z] = onWall(p, a, o);
    const alongX = p.nx === 0;
    box(b, x, z, ya, yb, alongX ? len : depth, alongX ? depth : len, col);
  };
  const hanging = (p: Wall, w: number) => {
    const main = pick([RED, DEEP, INDIGO]);
    beam(wood, [onWall(p, -w / 2 - 0.08, 0.06)[0], 2.12, onWall(p, -w / 2 - 0.08, 0.06)[1]], [onWall(p, w / 2 + 0.08, 0.06)[0], 2.12, onWall(p, w / 2 + 0.08, 0.06)[1]], 0.022, WOOD);
    for (let i = 0; i < 16; i++) {
      const col = i % 5 === 0 ? WOOL : i % 5 === 2 ? (i % 2 ? BLACK : SAFFRON) : main;
      panel(cloth, p, 0, 1.0 + i * 0.07, 1.07 + i * 0.07, w, 0.03 + (i % 2) * 0.004, col, 0.05);
    }
    for (let a = -w / 2 + 0.05; a < w / 2; a += 0.1) panel(cloth, p, a, 0.88, 1.0, 0.025, 0.015, WOOL, 0.05);
  };
  const niche = (p: Wall, a: number) => {
    panel(plaster, p, a, 1.3, 1.82, 0.5, 0.02, [0.2, 0.14, 0.1], 0.015);
    for (const s of [-1, 1]) panel(plaster, p, a + s * 0.28, 1.27, 1.84, 0.06, 0.1, LIME);
    panel(plaster, p, a, 1.84, 1.9, 0.62, 0.1, LIME);
    panel(plaster, p, a, 1.24, 1.3, 0.62, 0.15, LIME);
    const [x, z] = onWall(p, a, 0.08);
    lathe(clay, x, 1.3, z, [[0.03, 0], [0.07, 0.035], [0.06, 0.055], [0, 0.055]], CLAY, 8);
    lathe(clay, x, 1.36, z, [[0.012, 0], [0.02, 0.035], [0, 0.085]], [8, 3.5, 0.6], 6);
  };
  const shelf = (p: Wall, a: number) => {
    panel(wood, p, a, 1.55, 1.6, 1.1, 0.24, WOOD);
    for (let i = 0; i < 4; i++) {
      const [x, z] = onWall(p, a - 0.39 + i * 0.26, 0.12);
      const s = 0.7 + rnd() * 0.5;
      lathe(clay, x, 1.6, z, [[0.05 * s, 0], [0.11 * s, 0.09 * s], [0.06 * s, 0.19 * s], [0.085 * s, 0.24 * s], [0, 0.22 * s]], pick([CLAY, COPPER, [0.4, 0.55, 0.45] as RGB, WOOL]), 9);
    }
  };
  /** long flintlock (moukahla) and curved sabre on pegs */
  const arms = (p: Wall) => {
    const pt = (a: number, y: number, o = 0.07): V3 => {
      const [x, z] = onWall(p, a, o);
      return [x, y, z];
    };
    beam(clay, pt(-0.55, 1.78), pt(0.75, 1.88), 0.016, IRON);
    beam(wood, pt(-0.75, 1.74), pt(0.35, 1.83), 0.028, [0.4, 0.2, 0.1]);
    beam(wood, pt(-0.75, 1.74), pt(-0.9, 1.66), 0.045, [0.4, 0.2, 0.1]);
    for (const a of [-0.4, 0, 0.4]) panel(clay, p, a, 1.79, 1.87, 0.04, 0.09, BRASS);
    for (let i = 0; i < 6; i++) beam(clay, pt(-0.4 + i * 0.13, 1.42 - Math.sin((i / 6) * 2.6) * 0.1), pt(-0.27 + i * 0.13, 1.42 - Math.sin(((i + 1) / 6) * 2.6) * 0.1), 0.015, [1.2, 1.2, 1.2]);
    beam(clay, pt(-0.58, 1.44), pt(-0.4, 1.42), 0.022, BRASS);
  };
  /** hanging sieve, fan and leather satchel */
  const utensils = (p: Wall, a: number) => {
    const disc = (u: number, y: number, r: number, col: RGB) => {
      for (let i = 0; i < 12; i++) {
        const t0 = (i / 12) * Math.PI * 2, t1 = ((i + 1) / 12) * Math.PI * 2;
        const q = (uu: number, yy: number): V3 => {
          const [x, z] = onWall(p, uu, 0.05);
          return [x, yy, z];
        };
        tri(cloth, q(u, y), q(u + Math.cos(t0) * r, y + Math.sin(t0) * r), q(u + Math.cos(t1) * r, y + Math.sin(t1) * r), col);
      }
    };
    disc(a - 0.3, 1.65, 0.22, PALM);
    disc(a - 0.3, 1.65, 0.16, WOOL);
    panel(cloth, p, a + 0.25, 1.2, 1.58, 0.34, 0.09, LEATHER);
    panel(cloth, p, a + 0.25, 1.4, 1.6, 0.36, 0.11, [0.4, 0.14, 0.06]);
    for (let u = -0.14; u <= 0.15; u += 0.04) panel(cloth, p, a + 0.25 + u, 1.04, 1.21, 0.018, 0.02, LEATHER, 0.06);
    for (const s of [-1, 1]) {
      const [x, z] = onWall(p, a + 0.25 + s * 0.15, 0.05);
      const [mx, mz] = onWall(p, a + 0.25, 0.05);
      beam(cloth, [x, 1.56, z], [mx, 1.93, mz], 0.008, LEATHER);
    }
  };

  /* ---- limewash with a red-ochre dado on every inner wall ---- */
  const ix = h.w / 2 - T, iz = h.d / 2 - T;
  const tone = 0.86 + rnd() * 0.16;
  const white: RGB = [LIME[0] * tone, LIME[1] * tone, LIME[2] * tone * (0.92 + rnd() * 0.12)];
  const dado = pick([[0.85, 0.3, 0.16], [1.1, 0.68, 0.24], [0.62, 0.22, 0.14], [0.28, 0.45, 0.62]] as RGB[]);
  for (const r of h.runs) {
    // inner face: toward the centre for outer walls, away from the courtyard for court walls
    const sign = (r.face === 0 || r.face === 1 ? -1 : 1) * (r.court ? -1 : 1);
    const at = r.at + sign * (r.t / 2 + 0.008);
    const lim = r.axis === "x" ? (r.court ? r.a1 : ix) : r.court ? r.a1 : iz;
    const min = r.axis === "x" ? (r.court ? r.a0 : -ix) : r.court ? r.a0 : -iz;
    for (const s of segments(h, r)) {
      if (s.kind === "plinth") continue;
      const a0 = Math.max(min, s.a0), a1 = Math.min(lim, s.a1);
      if (a1 <= a0) continue;
      const q = runRect({ ...r, at, t: 0.012 }, a0, a1);
      const band = (lo: number, hi: number, col: RGB, grow: number) => {
        const a = Math.max(lo, s.y0 - y0), b = Math.min(hi, s.y1 - y0);
        if (b <= a) return;
        box(plaster, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, a, b, q.x1 - q.x0 + (r.axis === "z" ? grow : 0), q.z1 - q.z0 + (r.axis === "x" ? grow : 0), col);
      };
      band(0, h.roofY - y0 - 0.2, white, 0);
      band(0, 0.85, dado, 0.008);
      band(0.85, 0.9, BLACK, 0.012);
    }
  }

  /* ---- palm-trunk joists under the ceiling ---- */
  const ceiling = h.roofY - y0 - 0.27;
  for (const r of roofRects(h))
    for (let z = Math.ceil((r.z0 + 0.1) / 0.7) * 0.7; z < r.z1 - 0.05; z += 0.7) {
      const a = Math.max(r.x0, -ix), b = Math.min(r.x1, ix);
      if (b - a > 0.3) beam(wood, [a, ceiling, z], [b, ceiling, z], 0.065, [0.55, 0.4, 0.27]);
    }

  /* ---- the rooms ---- */
  const trade = (rnd() * 4) | 0; // weaver, merchant, family, horseman
  const stair = stairOf(h);
  const x0 = stair.x0 + STAIR_W + 0.15; // first free metre right of the stair

  if (!h.court) {
    const roomW = ix - x0;
    const cx = (x0 + ix) / 2;
    const rightWall: Wall = { x: ix, z: 0, nx: -1, nz: 0 };
    const backWall: Wall = { x: cx, z: -iz, nx: 0, nz: 1 };
    bench(cx, -iz + 0.47, roomW - 0.1);
    hanging(backWall, Math.min(2.2, roomW - 0.9));
    niche(backWall, roomW / 2 - 0.4);
    rug(cx, 0.05, Math.min(2.6, roomW - 0.3), Math.min(1.7, iz * 2 - 2.6));
    if (roomW > 2.4) {
      table(cx - 0.15, -0.05);
      cushion(cx - 0.85, 0.02, -0.05, 0.45, 0.45);
    }
    hearth(ix - 0.45, iz - 0.45);
    const za = -iz + 1.35; // start of the clear stretch of the right wall
    if (trade === 0 && iz * 2 > 5.2 && roomW > 2.9) loom(ix - 0.14, za + 0.75, -1);
    else if (trade === 1) sacks(ix - 0.35, za + 0.1);
    else chest(ix - 0.3, za + 0.55, Math.PI / 2);
    jar(ix - 0.33, Math.min(iz - 1.35, za + 2.1), 0.85);
    if (trade === 3) arms(rightWall);
    else if (trade === 0) utensils(rightWall, 0.2);
    else shelf(rightWall, 0.1);
    // under the head of the stair: stores
    jar(stair.x0 + 0.34, -iz + 0.34, 0.75);
    basket(stair.x0 + 0.85, 0, -iz + 0.35, 0.22, [0.4, 0.12, 0.02]);
    utensils({ x: 0, z: iz, nx: 0, nz: -1 }, -(h.doorX > 0 ? h.doorX - 1.25 : h.doorX + 1.25));
  } else {
    const c = h.court;
    const mx = (c.x0 + c.x1) / 2, mz = (c.z0 + c.z1) / 2;
    // guest room at the back
    const back: Wall = { x: mx, z: -iz, nx: 0, nz: 1 };
    bench(mx, -iz + 0.45, Math.min(4.5, c.x1 - c.x0 + 0.6), 0.85);
    hanging(back, 2);
    niche(back, -1.55);
    niche(back, 1.55);
    rug(mx, -iz + 1.4, Math.min(3, c.x1 - c.x0), 0.85);
    // storeroom and loom in the right wing
    const rw: Wall = { x: ix, z: mz, nx: -1, nz: 0 };
    if (trade === 0 || trade === 2) loom(ix - 0.14, mz - 0.4, -1);
    else sacks(ix - 0.35, mz - 0.6);
    chest(ix - 0.3, mz + 1.55, Math.PI / 2);
    jar(ix - 0.35, -iz + 1.35, 1.05);
    jar(ix - 0.95, -iz + 0.4, 0.9);
    arms(rw);
    // kitchen in the front wing
    const kx = h.doorX < mx ? ix - 0.5 : x0 + 0.4;
    hearth(kx, iz - 0.45);
    quern(kx + (h.doorX < mx ? -1.15 : 1.15), iz - 0.45);
    shelf({ x: kx, z: iz, nx: 0, nz: -1 }, 0);
    jar(stair.x0 + 0.34, -iz + 0.34, 0.8);
    // the open courtyard: water, a young palm or fig, and mats in the shade
    const gx = c.x1 - 0.5, gz = c.z0 + 0.5;
    if (rnd() < 0.6) {
      lathe(clay, gx, 0, gz, [[0.34, 0], [0.42, 0.32], [0.34, 0.34], [0, 0.22]], CLAY, 12);
      beam(wood, [gx, 0.2, gz], [gx + 0.05, 3.4, gz], 0.09, [0.55, 0.42, 0.3]);
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4, len = 1.1 + rnd() * 0.4;
        const dx = Math.cos(a), dz = Math.sin(a);
        const tip: V3 = [gx + dx * len, 3.3 + rnd() * 0.4, gz + dz * len];
        const mid: V3 = [gx + dx * len * 0.55, 3.75, gz + dz * len * 0.55];
        tri(cloth, [gx, 3.4, gz], [mid[0] - dz * 0.2, mid[1], mid[2] + dx * 0.2], tip, [0.12, 0.27, 0.05]);
        tri(cloth, [gx, 3.4, gz], tip, [mid[0] + dz * 0.2, mid[1], mid[2] - dx * 0.2], [0.17, 0.34, 0.07]);
      }
      solid(gx, gz, 0.75, 0.75, 1.5);
    } else guerba(c.x1 - 0.45, c.z0 + 0.45);
    jar(c.x0 + 0.35, c.z0 + 0.35, 0.95);
    mat(c.x0 + 0.75, c.z1 - 0.7, 1.2, 1);
    cushion(c.x0 + 0.55, 0.015, c.z1 - 0.7, 0.45, 0.45);
  }
  if (trade === 2 && !h.court && ix - x0 > 3) cradle(x0 + 0.65, -iz + 1.45);
  if (trade === 2 && h.court) cradle(h.court.x0 + 0.1, -iz + 0.45 + 0.95);

  /* ---- summer life on the terrace: bedding, dates and grain drying ---- */
  const up = h.roofY - y0;
  const rx = ix - 0.85;
  if (h.court || ix - x0 > 1.8) {
    mat(rx, h.court ? (h.court.z0 + h.court.z1) / 2 : -0.2, 1.2, 2, up);
    const z = h.court ? (h.court.z0 + h.court.z1) / 2 : -0.2;
    box(cloth, rx, z + 0.15, up + 0.014, up + 0.07, 0.8, 1.4, pick([RED, INDIGO, WOOL]));
    cushion(rx, up + 0.015, z - 0.75, 0.6, 0.3);
  }
  mat(x0 + 0.65, iz - 0.6, 1.3, 0.9, up);
  for (let i = 0; i < 90; i++)
    box(clay, x0 + 0.1 + rnd() * 1.1, iz - 0.98 + rnd() * 0.76, up + 0.012, up + 0.04, 0.05, 0.03, pick([[0.5, 0.15, 0.02], [0.8, 0.35, 0.04], [0.28, 0.08, 0.02]] as RGB[]), 0.6, rnd() * 3);
  jar(ix - 0.28, -iz + 0.28, 0.65, up);
  if (rnd() < 0.6) basket(ix - 0.35, up, iz - 0.35, 0.24, [1.25, 1.0, 0.45]);

  const group = new THREE.Group();
  for (const [b, m] of [[cloth, mats.cloth], [wood, mats.wood], [plaster, mats.plaster], [clay, mats.clay]] as [Builder, THREE.Material][]) {
    if (!b.pos.length) continue;
    const mesh = b.mesh(m);
    mesh.castShadow = false;
    group.add(mesh);
  }
  return group;
}

export class Interiors {
  group = new THREE.Group();
  /** warm glow of the oil lamp in the house the visitor is standing in */
  lamp = new THREE.PointLight(0xffb366, 0, 11, 1.6);
  private built = new Map<number, THREE.Group>();

  constructor(private houses: House[], private mats: InteriorMaterials) {
    this.group.add(this.lamp);
  }

  update(p: THREE.Vector3, inside: House | undefined) {
    if (inside && p.y < inside.roofY) {
      const [x, z] = toWorld(inside, inside.w * 0.12, 0);
      this.lamp.position.set(x, inside.floor + 2.4, z);
      this.lamp.intensity = 5;
    } else this.lamp.intensity = 0;

    const missing: { h: House; d: number }[] = [];
    for (const h of this.houses) {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      const g = this.built.get(h.id);
      if (g) {
        g.visible = d < 40;
        if (d > 90) {
          this.group.remove(g);
          g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
          this.built.delete(h.id);
          h.furniture = [];
        }
      } else if (d < 32) missing.push({ h, d });
    }
    // a few houses per frame, nearest first
    missing.sort((a, b) => a.d - b.d);
    for (const { h } of missing.slice(0, 2)) {
      const g = furnish(h, this.mats);
      this.built.set(h.id, g);
      this.group.add(g);
    }
  }
}

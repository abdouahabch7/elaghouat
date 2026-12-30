import * as THREE from "three";
import { Builder, type RGB, type V3 } from "./builder";
import { clamp, fbm, mulberry32 } from "./noise";
import {
  CANAL, CASBAH, GATES, MARABOUT, MOSQUES, RIDGE_AXIS, SQUARE, STREETS, SUMMIT_TOWERS, WALL, WALL_TOWERS,
  inPoly, lineDist, wallDist, type P,
} from "./layout";
import { addHouseDetails, detailBuilders, type Facade } from "./houseDetails";
import type { PBR, TextureSet } from "./textures";
import type { Terrain } from "./terrain";

export function pbrMaterial(t: PBR, uniforms: Record<string, THREE.IUniform>, extra: THREE.MeshStandardMaterialParameters = {}, detail = 0) {
  const m = new THREE.MeshStandardMaterial({
    map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap,
    roughness: 1, metalness: 0, vertexColors: true, ...extra,
  });
  m.normalScale.set(1.1, 1.1);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPbr = uniforms.uPbr;
    sh.uniforms.uDetail = { value: detail };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWp = (modelMatrix*vec4(position,1.)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uPbr, uDetail; varying vec3 vWp;
        float bh(vec3 p){ p = fract(mod(p, 289.0)*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
        float bn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(bh(i),bh(i+vec3(1,0,0)),f.x), mix(bh(i+vec3(0,1,0)),bh(i+vec3(1,1,0)),f.x), f.y),
                     mix(mix(bh(i+vec3(0,0,1)),bh(i+vec3(1,0,1)),f.x), mix(bh(i+vec3(0,1,1)),bh(i+vec3(1,1,1)),f.x), f.y), f.z); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D(map, vMapUv);
          vec3 flatC = textureLod(map, vMapUv, 12.0).rgb;
          sampledDiffuseColor.rgb = mix(flatC, sampledDiffuseColor.rgb, uPbr);
          diffuseColor *= sampledDiffuseColor;
        #endif
        // weathering: large blotches and vertical rain streaks
        float w1 = bn(vWp*0.23); float w2 = bn(vec3(vWp.x*2.1, vWp.y*0.18, vWp.z*2.1));
        diffuseColor.rgb *= mix(1.0, (0.8 + 0.4*w1) * (0.93 + 0.14*w2), uPbr);
        // close-up: hairline cracks, grit and chopped straw in the render
        float near = (1.0 - smoothstep(10.0, 38.0, length(vViewPosition))) * uDetail * uPbr;
        if (near > 0.0) {
          vec3 q = vWp + vec3(bn(vWp*5.0), bn(vWp*5.0+7.0), bn(vWp*5.0+13.0))*0.22;
          float cr = 1.0 - smoothstep(0.004, 0.022, abs(bn(q*1.9)-0.5));
          cr *= smoothstep(0.52, 0.7, bn(vWp*0.6+3.0));
          float grit = bn(vWp*38.0);
          float straw = step(0.8, bn(vec3(vWp.x*70.0, vWp.y*16.0, vWp.z*70.0)));
          diffuseColor.rgb *= 1.0 + near*((grit-0.5)*0.3 + straw*0.22 - cr*0.28);
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= mix(1.0, texture2D(roughnessMap, vRoughnessMapUv).g, uPbr);
        #endif`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale * uPbr;
          normal = normalize(tbn * mapN);
        #endif
        // trowelled, lumpy render relief visible from arm's length
        if (near > 0.0) {
          float hh = (bn(vWp*7.0)*0.022 + bn(vWp*23.0)*0.007 + bn(vWp*61.0)*0.0022) * near;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det)*normal - sign(det)*(dFdx(hh)*r1 + dFdy(hh)*r2));
        }`,
      );
  };
  return m;
}

export interface HouseRect { x: number; z: number; w: number; d: number; rot: number; y: number }

const WOOD: RGB = [0.85, 0.78, 0.7];
const DARK: RGB = [0.07, 0.05, 0.035];

export function buildTown(tex: TextureSet, uniforms: Record<string, THREE.IUniform>, terrain: Terrain) {
  const rnd = mulberry32(4121852);
  const mud = new Builder(4.6);
  const roof = new Builder(5);
  const wood = new Builder(1.6);
  const lime = new Builder(4);
  const cloth = new Builder(1.5);
  const dark = new Builder(1);
  const pot = new Builder(2);
  const H = (x: number, z: number) => terrain.height(x, z);

  const tint = (): RGB => {
    const k = 0.78 + rnd() * 0.36;
    const warm = rnd();
    if (rnd() < 0.05) return [1.28 * k, 1.3 * k, 1.3 * k];
    return [k * (1.0 + warm * 0.06), k * (0.97 + warm * 0.02), k * (0.95 - warm * 0.04)];
  };

  const local = (x: number, z: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    return (lx: number, lz: number): P => [x + lx * c - lz * s, z + lx * s + lz * c];
  };

  const ground = (x: number, z: number, w: number, d: number, rot: number) => {
    const L = local(x, z, rot);
    let lo = 1e9, hi = -1e9;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const p = L((a * w) / 2, (b * d) / 2);
      const h = H(p[0], p[1]);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return { lo, hi };
  };

  /** Door / window detail on one face of a rotated block. face: 0 -z, 1 +x, 2 +z, 3 -x */
  const onFace = (x: number, z: number, w: number, d: number, rot: number, face: number, along: number, out: number): [number, number, number] => {
    const L = local(x, z, rot);
    const half = face % 2 === 0 ? d / 2 : w / 2;
    const sign = face === 0 || face === 3 ? -1 : 1;
    const p = face % 2 === 0 ? L(along, sign * (half + out)) : L(sign * (half + out), along);
    return [p[0], p[1], face % 2 === 0 ? rot : rot + Math.PI / 2];
  };

  const parapet = (x: number, z: number, w: number, d: number, rot: number, y: number, c: RGB, h = 0.55) => {
    const L = local(x, z, rot);
    const t = 0.28;
    const sides: [P, number, number][] = [
      [L(0, -d / 2 + t / 2), w, t], [L(0, d / 2 - t / 2), w, t],
      [L(-w / 2 + t / 2, 0), t, d - 2 * t], [L(w / 2 - t / 2, 0), t, d - 2 * t],
    ];
    for (const [p, sw, sd] of sides) mud.box(p[0], p[1], y - 0.05, y + h * (0.75 + rnd() * 0.5), sw, sd, rot, c, { jitter: 0.14, rnd });
  };

  const jar = (x: number, y: number, z: number, s: number) => {
    const k = 0.7 + rnd() * 0.4;
    pot.lathe(x, y, z, [[0.14 * s, 0], [0.34 * s, 0.25 * s], [0.34 * s, 0.5 * s], [0.14 * s, 0.75 * s], [0.18 * s, 0.86 * s], [0, 0.84 * s]], 9, [k * 1.1, k * 0.66, k * 0.45]);
  };

  const block = (x: number, z: number, w: number, d: number, rot: number, y0: number, y1: number, c: RGB) => {
    mud.box(x, z, y0, y1, w, d, rot, c, { taper: 0.97, base: 0.7, top: roof, topColor: [c[0] * 0.95, c[1] * 0.95, c[2] * 0.95], jitter: 0.12, rnd });
    parapet(x, z, w * 0.97, d * 0.97, rot, y1, c);
  };

  /* -------- occupancy grid and houses -------- */
  const GW = 640, GH = 460, OX = -320, OZ = -230;
  const occ = new Uint8Array(GW * GH);
  const cell = (x: number, z: number) => {
    const i = Math.round(x - OX), j = Math.round(z - OZ);
    return i < 0 || j < 0 || i >= GW || j >= GH ? -1 : j * GW + i;
  };
  for (let j = 0; j < GH; j++)
    for (let i = 0; i < GW; i++) {
      const x = OX + i, z = OZ + j;
      let b = !inPoly(x, z, WALL) || wallDist(x, z) < 4.2;
      if (!b) b = STREETS.some((s) => lineDist(x, z, s.pts) < s.w / 2);
      if (!b) b = ((x - SQUARE.c[0]) / SQUARE.rx) ** 2 + ((z - SQUARE.c[1]) / SQUARE.rz) ** 2 < 1;
      if (!b) b = MOSQUES.some((m) => Math.hypot(x - m.c[0], z - m.c[1]) < 19);
      if (!b) b = Math.hypot((x - CASBAH.c[0]) / 36, (z - CASBAH.c[1]) / 32) < 1;
      if (!b) b = SUMMIT_TOWERS.some((t) => Math.hypot(x - t.p[0], z - t.p[1]) < 12 || lineDist(x, z, [t.p, t.spur]) < 3);
      if (!b) b = GATES.some((g) => Math.hypot(x - g.p[0], z - g.p[1]) < 11);
      occ[j * GW + i] = b ? 1 : 0;
    }

  const test = (L: (a: number, b: number) => P, w: number, d: number, mark: boolean) => {
    for (let a = -w / 2; a <= w / 2; a += 0.7)
      for (let b = -d / 2; b <= d / 2; b += 0.7) {
        const p = L(a, b);
        const c = cell(p[0], p[1]);
        if (c < 0) return false;
        if (mark) occ[c] = 1;
        else if (occ[c]) return false;
      }
    return true;
  };

  const houses: HouseRect[] = [];
  const facades: Facade[] = [];
  const axisAng = Math.atan2(RIDGE_AXIS[1], RIDGE_AXIS[0]);
  for (let attempt = 0; attempt < 90000 && houses.length < 820; attempt++) {
    const x = -290 + rnd() * 580;
    const z = -185 + rnd() * 370;
    const c = cell(x, z);
    if (c < 0 || occ[c]) continue;
    const small = attempt > 30000;
    const w = small ? 4.5 + rnd() * 4 : 8 + rnd() * 7;
    const d = small ? 4.5 + rnd() * 3.5 : 7.5 + rnd() * 6;
    // align with contour lines
    const gx = H(x + 9, z) - H(x - 9, z);
    const gz = H(x, z + 9) - H(x, z - 9);
    let rot = Math.hypot(gx, gz) > 1.4 ? Math.atan2(gz, gx) + Math.PI / 2 : axisAng;
    rot += (rnd() - 0.5) * 0.22 + fbm(x / 60, z / 60, 2) * 0.2;
    const L = local(x, z, rot);
    if (!test(L, w + 0.5, d + 0.5, false)) continue;
    test(L, w, d, true);
    const { lo, hi } = ground(x, z, w, d, rot);
    if (hi - lo > 10) continue;
    houses.push({ x, z, w, d, rot, y: hi });
    const color = tint();
    const storeys = rnd() < 0.2 ? 2 : 1;
    const top = lo + (hi - lo) * 0.45 + 3.1 + rnd() * 0.9 + (storeys - 1) * 2.4;
    const y0 = lo - 1;

    if (w > 8.8 && d > 8.4) {
      // courtyard house (wast ed-dar)
      const t = 2.7 + rnd() * 0.6;
      const wings: [number, number, number, number][] = [
        [0, -d / 2 + t / 2, w, t], [0, d / 2 - t / 2, w, t],
        [-w / 2 + t / 2, 0, t, d - 2 * t], [w / 2 - t / 2, 0, t, d - 2 * t],
      ];
      wings.forEach(([lx, lz, ww, wd], i) => {
        const p = L(lx, lz);
        const th = top + (rnd() - 0.5) * 0.7 + (i === 0 && rnd() < 0.3 ? 2.2 : 0);
        block(p[0], p[1], ww, wd, rot, y0, th, color);
        if (rnd() < 0.18) jar(p[0], th, p[1], 0.8 + rnd() * 0.5);
      });
      // courtyard floor
      const p = L(0, 0);
      roof.box(p[0], p[1], y0, hi + 0.15, w - 2 * t, d - 2 * t, rot, [0.8, 0.75, 0.7]);
    } else {
      block(x, z, w, d, rot, y0, top, color);
      if (rnd() < 0.35) {
        const p = L(-w / 2 + 1.5, -d / 2 + 1.5);
        block(p[0], p[1], 2.6, 2.6, rot, top - 0.1, top + 1.7 + rnd() * 0.5, color);
        const [fx, fz, fr] = onFace(p[0], p[1], 2.6, 2.6, rot, 2, 0, 0.03);
        dark.box(fx, fz, top, top + 1.35, 0.8, 0.08, fr, DARK);
      }
    }
    facades.push({ x, z, w, d, rot, top, storeys, color });
    // palm-wood roof beams poking through the walls
    if (rnd() < 0.55) {
      const face = rnd() < 0.5 ? 0 : 2;
      for (let a = -w / 2 + 0.8; a < w / 2 - 0.5; a += 0.85) {
        const i = onFace(x, z, w * 0.98, d * 0.98, rot, face, a, -0.1);
        const o = onFace(x, z, w * 0.98, d * 0.98, rot, face, a, 0.42);
        wood.beam([i[0], top - 0.45, i[1]], [o[0], top - 0.47, o[1]], 0.07, [0.6, 0.5, 0.4]);
      }
    }
    // rugs and washing hung over the parapet
    if (rnd() < 0.1) {
      const face = (rnd() * 4) | 0;
      const along = (rnd() - 0.5) * (Math.min(w, d) - 2);
      const cols: RGB[] = [[0.75, 0.12, 0.08], [0.1, 0.16, 0.42], [0.95, 0.92, 0.85], [0.75, 0.5, 0.12], [0.2, 0.1, 0.08]];
      const col = cols[(rnd() * cols.length) | 0];
      const [fx, fz, fr] = onFace(x, z, w, d, rot, face, along, 0.06);
      const width = 0.85 + rnd() * 0.5, low = top - 0.75 - rnd() * 0.55;
      const trim: RGB = cols[(rnd() * cols.length) | 0];
      const bands = 11, bh = (top + 0.6 - low) / bands;
      for (let k = 0; k < bands; k++) {
        const c2: RGB = k === 0 || k === bands - 1 || k === 5 ? trim : k % 3 === 1 ? [0.85, 0.74, 0.55] : col;
        cloth.box(fx, fz, low + k * bh, low + (k + 1) * bh, width, 0.06 + (k % 2) * 0.006, fr, c2);
      }
      const lc = local(fx, fz, fr);
      for (let u = -width / 2 + 0.04; u < width / 2; u += 0.07) {
        const p = lc(u, 0);
        cloth.box(p[0], p[1], low - 0.09 - rnd() * 0.05, low, 0.025, 0.04, fr, [0.85, 0.76, 0.6]);
      }
    }
    if (rnd() < 0.12) {
      const [fx, fz] = onFace(x, z, w, d, rot, (rnd() * 4) | 0, (rnd() - 0.5) * 3, 0.55);
      jar(fx, H(fx, fz), fz, 1 + rnd() * 0.3);
    }
  }

  const detail = detailBuilders();
  addHouseDetails(facades, detail, H);

  /* -------- ramparts -------- */
  const rampart = (a: P, b: P, height = 4) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(len / 3));
    const nx = dz / len, nz = -dx / len; // outward for our winding
    const color: RGB = [0.9, 0.86, 0.82];
    const pt = (i: number, off: number, y: number): V3 => {
      const t = i / n;
      return [a[0] + dx * t + nx * off, y, a[1] + dz * t + nz * off];
    };
    const g = Array.from({ length: n + 1 }, (_, i) => H(a[0] + (dx * i) / n, a[1] + (dz * i) / n));
    for (let i = 0; i < n; i++) {
      const k = 0.9 + rnd() * 0.2;
      const c: RGB = [color[0] * k, color[1] * k, color[2] * k];
      const y0 = g[i] - 2.5, y1 = g[i + 1] - 2.5, t0 = g[i] + height, t1 = g[i + 1] + height;
      mud.hexa(
        [pt(i, -1.05, y0), pt(i + 1, -1.05, y1), pt(i + 1, 1.05, y1), pt(i, 1.05, y0)],
        [pt(i, -0.6, t0), pt(i + 1, -0.6, t1), pt(i + 1, 0.6, t1), pt(i, 0.6, t0)],
        c, 0.68, roof,
      );
      // merlons & loopholes
      for (const s of [0.22, 0.72]) {
        const p = pt(i + s, 0.38, 0);
        const y = t0 + (t1 - t0) * s;
        const rot = Math.atan2(dz, dx);
        mud.box(p[0], p[2], y - 0.1, y + 0.75, 0.85, 0.42, rot, c, { taper: 0.82, jitter: 0.08, rnd });
      }
      const q = pt(i + 0.5, 0.82, 0);
      dark.box(q[0], q[2], (g[i] + g[i + 1]) / 2 + 2.1, (g[i] + g[i + 1]) / 2 + 2.65, 0.18, 0.18, Math.atan2(dz, dx), DARK);
    }
  };

  const gateAt = (p: P) => GATES.some((g) => Math.hypot(g.p[0] - p[0], g.p[1] - p[1]) < 1);
  for (let i = 0; i < WALL.length; i++) {
    let a = WALL[i], b = WALL[(i + 1) % WALL.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const cut = 4.2 / len;
    const na: P = gateAt(a) ? [a[0] + (b[0] - a[0]) * cut, a[1] + (b[1] - a[1]) * cut] : a;
    const nb: P = gateAt(b) ? [b[0] - (b[0] - a[0]) * cut, b[1] - (b[1] - a[1]) * cut] : b;
    a = na; b = nb;
    rampart(a, b);
  }

  const tower = (p: P, size: number, height: number, rot: number) => {
    const g = ground(p[0], p[1], size, size, rot);
    const y1 = g.hi + height;
    const k = 0.95 + rnd() * 0.12;
    const c: RGB = [k, k * 0.95, k * 0.9];
    mud.box(p[0], p[1], g.lo - 2, y1, size, size, rot, c, { taper: 0.66, base: 0.66, top: roof });
    const L = local(p[0], p[1], rot);
    const ts = size * 0.66;
    parapet(p[0], p[1], ts + 0.3, ts + 0.3, rot, y1, c, 0.7);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const q = L((sx * ts) / 2, (sz * ts) / 2);
      mud.box(q[0], q[1], y1, y1 + 1.5, 0.8, 0.8, rot, c, { taper: 0.25 });
    }
    for (let face = 0; face < 4; face++)
      for (const along of [-1.1, 1.1]) {
        const taperAt = 1 - 0.34 * ((y1 - 2.2 - g.lo + 2) / (y1 - g.lo + 2));
        const [fx, fz, fr] = onFace(p[0], p[1], size * taperAt, size * taperAt, rot, face, along, -0.02);
        dark.box(fx, fz, y1 - 2.4, y1 - 1.6, 0.22, 0.2, fr, DARK);
      }
    for (let a = -1; a <= 1; a++) {
      const i = onFace(p[0], p[1], ts, ts, rot, 2, a * 1.1, -0.2);
      const o = onFace(p[0], p[1], ts, ts, rot, 2, a * 1.1, 0.8);
      wood.beam([i[0], y1 - 0.5, i[1]], [o[0], y1 - 0.5, o[1]], 0.1, [0.55, 0.45, 0.36]);
    }
  };

  WALL_TOWERS.forEach((p, i) => tower(p, 7.5, 7.5 + (i % 3) * 0.6, Math.atan2(p[1], p[0])));
  for (const t of SUMMIT_TOWERS) {
    rampart(t.spur, t.p, 3.6);
    tower(t.p, 10.5, 11.5, 0.93);
  }

  /* -------- gates -------- */
  GATES.forEach((gt, gi) => {
    const idx = WALL.findIndex((w) => w[0] === gt.p[0] && w[1] === gt.p[1]);
    const prev = WALL[(idx + WALL.length - 1) % WALL.length], next = WALL[(idx + 1) % WALL.length];
    const rot = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
    const [x, z] = gt.p;
    const L = local(x, z, rot);
    const y = H(x, z);
    const c: RGB = [1.02, 0.95, 0.88];
    for (const s of [-1, 1]) {
      const p = L(s * 3.6, 0);
      mud.box(p[0], p[1], y - 2.5, y + 7.2, 3.4, 5.4, rot, c, { taper: 0.9, base: 0.66, top: roof });
    }
    // pointed arch built from voussoir slices
    const half = 1.95, spring = 2.6;
    for (let i = 0; i < 48; i++) {
      const u = -half + ((i + 0.5) / 48) * half * 2;
      const archY = spring + Math.sqrt(Math.max(0, (half * 1.35) ** 2 - (Math.abs(u) + half * 0.35) ** 2)) * 0.95;
      const p = L(u, 0);
      mud.box(p[0], p[1], y + archY, y + 7, (half * 2) / 48 + 0.01, 4.6, rot, c, { top: roof });
      // the underside of the vault
      const w2 = half / 48 + 0.005;
      const under = [L(u - w2, -2.3), L(u + w2, -2.3), L(u + w2, 2.3), L(u - w2, 2.3)].map((q): V3 => [q[0], y + archY, q[1]]);
      mud.quad(under[0], under[1], under[2], under[3], [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8]);
    }
    // alternating voussoirs and jamb stones on both faces
    const rise = (u: number) => spring + Math.sqrt(Math.max(0, (half * 1.35) ** 2 - (Math.abs(u) + half * 0.35) ** 2)) * 0.95;
    for (const face of [-2.36, 2.36]) {
      const at = (u: number, yy: number): V3 => {
        const p = L(u, face);
        return [p[0], y + yy, p[1]];
      };
      for (let i = 0; i < 17; i++) {
        const u0 = -half + (i / 17) * half * 2, u1 = -half + ((i + 0.92) / 17) * half * 2;
        const c2: RGB = i % 2 ? [1.3, 1.12, 0.92] : [0.82, 0.55, 0.4];
        const q = [at(u0, rise(u0)), at(u1, rise(u1)), at(u1 * 1.2, rise(u1) + 0.48), at(u0 * 1.2, rise(u0) + 0.48)];
        lime.quad(q[0], q[1], q[2], q[3], c2);
        lime.quad(q[3], q[2], q[1], q[0], c2);
      }
      for (const s of [-1, 1])
        for (let k = 0; k < 7; k++) {
          const p = L(s * (half + (k % 2 ? 0.24 : 0.34)), face);
          lime.box(p[0], p[1], y - 0.3 + k * 0.43, y + 0.11 + k * 0.43, k % 2 ? 0.48 : 0.7, 0.14, rot, [1.12, 0.98, 0.8], { taper: 0.95 });
        }
    }
    parapet(x, z, 10.4, 5.2, rot, y + 6.9, c, 0.8);
    for (let u = -4.6; u <= 4.6; u += 1.3) {
      for (const s of [-1, 1]) {
        const p = L(u, s * 2.45);
        mud.box(p[0], p[1], y + 7.3, y + 8.1, 0.7, 0.4, rot, c, { taper: 0.6 });
      }
    }
    // heavy palm-wood leaves, swung open
    for (const s of [-1, 1]) {
      const ang = rot + s * (gi % 2 ? 1.15 : 1.35);
      const hinge = L(s * 1.9, 0);
      const cx = hinge[0] - s * Math.cos(ang) * 0.95, cz = hinge[1] - s * Math.sin(ang) * 0.95;
      const leaf = local(cx, cz, ang);
      for (let k = 0; k < 7; k++) {
        const p = leaf(-0.82 + k * 0.273, 0), t = 0.55 + rnd() * 0.25;
        wood.box(p[0], p[1], y - 0.1, y + 3.3, 0.258, 0.16, ang, [t, t * 0.85, t * 0.7]);
      }
      for (const yy of [0.35, 1.6, 2.85]) {
        wood.box(cx, cz, y + yy, y + yy + 0.17, 1.9, 0.24, ang, [0.4, 0.33, 0.27]);
        for (let k = 0; k < 7; k++) {
          const p = leaf(-0.82 + k * 0.273, 0);
          dark.box(p[0], p[1], y + yy + 0.05, y + yy + 0.12, 0.07, 0.28, ang, [0.12, 0.1, 0.09], { taper: 0.6 });
        }
      }
    }
    for (const s of [-1, 1]) {
      const p = L(s * 2.8, -2.75);
      dark.box(p[0], p[1], y + 4.6, y + 5.3, 0.25, 0.1, rot, DARK);
    }
  });

  /* -------- arcade helper -------- */
  const arcade = (x: number, z: number, rot: number, len: number, y: number, h: number, b: Builder, c: RGB) => {
    const L = local(x, z, rot);
    const bays = Math.max(2, Math.round(len / 2.8));
    const bw = len / bays;
    for (let i = 0; i <= bays; i++) {
      const p = L(-len / 2 + i * bw, 0);
      b.box(p[0], p[1], y - 1, y + h, 0.55, 0.7, rot, c);
    }
    for (let i = 0; i < bays; i++)
      for (let s = 0; s < 10; s++) {
        const u = (s + 0.5) / 10 - 0.5;
        const r = (bw - 0.55) / 2;
        const ay = h - r - 0.15 + Math.sqrt(Math.max(0, 1 - (u * bw / r) ** 2)) * r;
        const p = L(-len / 2 + (i + 0.5 + u) * bw, 0);
        b.box(p[0], p[1], y + Math.min(h - 0.05, Math.abs(u * bw) > r ? h - r : ay), y + h + 0.45, bw / 10 + 0.01, 0.6, rot, c);
      }
  };

  const dome = (b: Builder, x: number, y: number, z: number, r: number, c: RGB, pointed = 1.15) => {
    const prof: [number, number][] = [];
    for (let i = 0; i <= 9; i++) {
      const a = (i / 9) * (Math.PI / 2);
      prof.push([i === 9 ? 0 : r * Math.cos(a), r * Math.sin(a) * pointed + (i === 9 ? r * 0.1 : 0)]);
    }
    b.lathe(x, y, z, prof, 20, c);
  };

  /* -------- mosques -------- */
  for (const m of MOSQUES) {
    const [x, z] = m.c;
    const rot = m.rot;
    const L = local(x, z, rot);
    const g = ground(x, z, 24, 26, rot);
    const y = g.hi + 0.3;
    mud.box(x, z, g.lo - 2, y, 24, 27, rot, [0.9, 0.85, 0.8], { top: roof });
    const hall = L(0, -5.5);
    const white: RGB = [0.95, 0.9, 0.82];
    lime.box(hall[0], hall[1], y, y + 5.6, 20, 13, rot, white, { taper: 0.985, base: 0.72, top: roof });
    parapet(hall[0], hall[1], 19.8, 12.8, rot, y + 5.6, [1.1, 1.05, 1]);
    for (let i = -2; i <= 2; i++) {
      const p = L(i * 3.8, -7);
      dome(lime, p[0], y + 5.6, p[1], 1.35, white);
    }
    const front = L(0, 2.2);
    arcade(front[0], front[1], rot, 18, y, 4, lime, white);
    const slab = L(0, 1.6);
    roof.box(slab[0], slab[1], y + 4.45, y + 4.7, 18.6, 1.8, rot, [0.9, 0.85, 0.8]);
    for (let i = -3; i <= 3; i++) {
      const p = L(i * 2.57, 1.02);
      dark.box(p[0], p[1], y, y + 2.6, 1.1, 0.1, rot, DARK);
    }
    // courtyard wall
    for (const [lx, lz, w, d] of [[-11, 7, 0.6, 12], [11, 7, 0.6, 12], [-6.5, 13, 9.5, 0.6], [6.5, 13, 9.5, 0.6]]) {
      const p = L(lx, lz);
      mud.box(p[0], p[1], y - 0.2, y + 2.7, w, d, rot, [1, 0.95, 0.9], { jitter: 0.1, rnd, top: roof });
    }
    // square Saharan minaret
    const mp = L(8.6, 9.6);
    const mc: RGB = [1.08, 0.98, 0.86];
    mud.box(mp[0], mp[1], y - 1, y + 17, 4.6, 4.6, rot, mc, { taper: 0.74, base: 0.75, top: roof });
    mud.box(mp[0], mp[1], y + 17, y + 17.45, 4.1, 4.1, rot, [0.8, 0.72, 0.65]);
    parapet(mp[0], mp[1], 3.9, 3.9, rot, y + 17.45, mc, 0.8);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const c = Math.cos(rot), s = Math.sin(rot), lx = sx * 1.75, lz = sz * 1.75;
      mud.box(mp[0] + lx * c - lz * s, mp[1] + lx * s + lz * c, y + 17.6, y + 19.1, 0.55, 0.55, rot, mc, { taper: 0.2 });
    }
    lime.box(mp[0], mp[1], y + 17.4, y + 19.8, 2, 2, rot, white);
    dome(lime, mp[0], y + 19.8, mp[1], 1.15, white, 1.3);
    wood.beam([mp[0], y + 21, mp[1]], [mp[0], y + 22.6, mp[1]], 0.05, [0.3, 0.25, 0.2]);
    for (let face = 0; face < 4; face++)
      for (const hy of [6, 10.5, 14]) {
        const w = 4.6 * (1 - 0.26 * ((hy + 1) / 18));
        const [fx, fz, fr] = onFace(mp[0], mp[1], w, w, rot, face, 0, 0);
        dark.box(fx, fz, y + hy, y + hy + 1.1, 0.42, 0.16, fr, DARK);
        lime.box(fx, fz, y + hy + 1.1, y + hy + 1.3, 0.8, 0.24, fr, white);
      }
  }

  /* -------- Casbah of Ben Salem (Dar Sfah) -------- */
  {
    const [x, z] = CASBAH.c;
    const rot = CASBAH.rot;
    const L = local(x, z, rot);
    const g = ground(x, z, CASBAH.w, CASBAH.d, rot);
    const y = g.hi * 0.6 + g.lo * 0.4 + 0.8;
    mud.box(x, z, g.lo - 3, y, CASBAH.w + 1, CASBAH.d + 1, rot, [0.82, 0.78, 0.74], { taper: 0.96, base: 0.7, top: roof });
    for (const [qx, qz, hh] of [[-1, -1, 8.6], [1, -1, 7.8], [1, 1, 8.2], [-1, 1, 9.4]]) {
      const c = L(qx * 13, qz * 10.5);
      const col: RGB = [1.08, 0.98, 0.9];
      const Q = local(c[0], c[1], rot);
      for (const [lx, lz, w, d] of [[0, -7.5, 21, 5], [0, 7.5, 21, 5], [-8, 0, 5, 10], [8, 0, 5, 10]]) {
        const p = Q(lx, lz);
        block(p[0], p[1], w, d, rot, y - 0.5, y + hh + (rnd() - 0.5) * 0.3, col);
      }
      for (const face of [qx > 0 ? 1 : 3, qz > 0 ? 2 : 0]) {
        const len = face % 2 === 0 ? 21 : 20;
        for (let a = -len / 2 + 2.4; a < len / 2 - 1; a += 3.1) {
          const [fx, fz, fr] = onFace(c[0], c[1], 21 * 0.985, 20 * 0.985, rot, face, a, 0);
          dark.box(fx, fz, y + 5.2, y + 6.3, 0.62, 0.16, fr, DARK);
          lime.box(fx, fz, y + 6.3, y + 6.55, 0.95, 0.2, fr, [0.9, 0.8, 0.65]);
          dark.box(fx, fz, y + 2.2, y + 2.7, 0.34, 0.16, fr, DARK);
        }
      }
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = L(sx * 23.5, sz * 20.5);
      tower(p, 7, y - H(p[0], p[1]) + 10.5, rot);
    }
    const [fx, fz, fr] = onFace(x, z, 47, 41, rot, 1, 0, 0.1);
    lime.box(fx, fz, y - 0.2, y + 4.4, 4, 0.5, fr, [0.92, 0.82, 0.66]);
    const [dx, dz] = onFace(x, z, 47, 41, rot, 1, 0, 0.45);
    dark.box(dx, dz, y, y + 3.3, 2.5, 0.1, fr, DARK);
    wood.box(dx, dz, y, y + 3.1, 1.15, 0.16, fr, [0.6, 0.5, 0.4]);
  }

  /* -------- marabout of Sidi el-Hadj Aïssa and its cemetery -------- */
  {
    const [x, z] = MARABOUT;
    const rot = 0.35;
    const L = local(x, z, rot);
    const g = ground(x, z, 9, 9, rot);
    const white: RGB = [1.08, 1.06, 1.0];
    lime.box(x, z, g.lo - 1.5, g.hi + 4.6, 7.6, 7.6, rot, white, { taper: 0.95, base: 0.75 });
    lime.box(x, z, g.hi + 4.6, g.hi + 5.5, 5.4, 5.4, rot, white);
    dome(lime, x, g.hi + 5.5, z, 2.7, white, 1.25);
    wood.beam([x, g.hi + 8.9, z], [x, g.hi + 10.2, z], 0.06, [0.25, 0.2, 0.15]);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = L(sx * 3.2, sz * 3.2);
      lime.box(p[0], p[1], g.hi + 4.5, g.hi + 6, 0.9, 0.9, rot, white, { taper: 0.2 });
    }
    const [fx, fz, fr] = onFace(x, z, 7.4, 7.4, rot, 2, 0, 0.02);
    dark.box(fx, fz, g.hi, g.hi + 2.3, 1.3, 0.14, fr, DARK);
    for (let i = 0; i < 240; i++) {
      const a = rnd() * Math.PI * 2, r = 9 + Math.sqrt(rnd()) * 34;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (wallDist(px, pz) < 6) continue;
      const h = H(px, pz);
      mud.box(px, pz, h - 0.2, h + 0.4 + rnd() * 0.4, 0.55, 0.3, 0.3, [0.75, 0.72, 0.7], { taper: 0.6, jitter: 0.1, rnd });
    }
  }

  /* -------- central market square, well and old quarter gate -------- */
  {
    const cols: RGB[] = [[0.85, 0.75, 0.55], [0.55, 0.16, 0.1], [0.75, 0.68, 0.56], [0.14, 0.2, 0.4], [0.5, 0.36, 0.2]];
    for (let i = 0; i < 64; i++) {
      const a = rnd() * Math.PI * 2, r = 0.35 + Math.sqrt(rnd()) * 0.55;
      const x = SQUARE.c[0] + Math.cos(a) * r * SQUARE.rx, z = SQUARE.c[1] + Math.sin(a) * r * SQUARE.rz;
      if (Math.abs(x) < 6 || lineDist(x, z, STREETS[1].pts) < 3.5) continue;
      const y = H(x, z);
      const rot = a + Math.PI / 2;
      const L = local(x, z, rot);
      if (i % 3 === 0) {
        const w = 2.6 + rnd() * 1.4, d = 2 + rnd(), col = cols[(rnd() * cols.length) | 0];
        const q = [L(-w / 2, -d / 2), L(w / 2, -d / 2), L(w / 2, d / 2), L(-w / 2, d / 2)];
        const hs = [2.5, 2.5, 2.0, 2.0];
        q.forEach((p, k) => wood.beam([p[0], y - 0.2, p[1]], [p[0], y + hs[k], p[1]], 0.06, WOOD));
        const v = q.map((p, k): V3 => [p[0], y + hs[k], p[1]]);
        const mid: V3 = [x, y + 2.05, z];
        for (let k = 0; k < 4; k++) {
          cloth.tri(v[(k + 1) % 4], v[k], mid, col);
          cloth.tri(v[k], v[(k + 1) % 4], mid, col);
        }
        cloth.box(x, z, y, y + 0.05, w * 0.85, d * 0.85, rot, cols[(rnd() * cols.length) | 0]);
      }
      for (let k = 0; k < 3; k++) {
        const p = L((rnd() - 0.5) * 2.4, (rnd() - 0.5) * 1.6);
        if (rnd() < 0.5) jar(p[0], H(p[0], p[1]), p[1], 0.5 + rnd() * 0.7);
        else
          cloth.lathe(p[0], H(p[0], p[1]), p[1], [[0.3, 0], [0.42, 0.2], [0.3, 0.55], [0.1, 0.68], [0, 0.66]], 8, [0.6, 0.48, 0.3]);
      }
    }
    // wares laid out around the stalls: woven baskets heaped with dates, grain, spice and fruit
    const goods: RGB[] = [[0.42, 0.14, 0.03], [0.85, 0.6, 0.18], [0.75, 0.1, 0.02], [0.28, 0.36, 0.08], [0.9, 0.78, 0.5], [0.3, 0.07, 0.03]];
    const basket = (x: number, z: number) => {
      const y = H(x, z), r = 0.24 + rnd() * 0.14, c = goods[(rnd() * goods.length) | 0];
      pot.lathe(x, y, z, [[r * 0.72, 0], [r, 0.2], [r * 1.08, 0.24], [r * 0.96, 0.26]], 14, [1.15, 0.85, 0.45]);
      pot.lathe(x, y, z, [[r * 0.96, 0.22], [r * 0.6, 0.34], [0, 0.4]], 14, [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8]);
      for (let k = 0; k < 26; k++) {
        const a = rnd() * 6.3, d = Math.sqrt(rnd()) * r * 0.8, t = 0.8 + rnd() * 0.5;
        const hy = y + 0.25 + (1 - d / r) * 0.15;
        pot.lathe(x + Math.cos(a) * d, hy, z + Math.sin(a) * d, [[0, 0], [0.035, 0.025], [0, 0.06]], 6, [c[0] * t, c[1] * t, c[2] * t]);
      }
    };
    for (let n = 0; n < 34; n++) {
      const a = rnd() * Math.PI * 2, r = 0.3 + rnd() * 0.55;
      const x = SQUARE.c[0] + Math.cos(a) * r * SQUARE.rx, z = SQUARE.c[1] + Math.sin(a) * r * SQUARE.rz;
      if (Math.abs(x) < 6 || lineDist(x, z, STREETS[1].pts) < 3.8 || lineDist(x, z, CANAL) < 3) continue;
      const rot = rnd() * 3, L = local(x, z, rot), y = H(x, z);
      const rug = cols[(rnd() * cols.length) | 0];
      cloth.box(x, z, y - 0.05, y + 0.035, 2.3, 1.5, rot, rug);
      cloth.box(x, z, y - 0.05, y + 0.042, 1.9, 1.15, rot, [0.82, 0.68, 0.48]);
      cloth.box(x, z, y - 0.05, y + 0.048, 1.5, 0.8, rot, rug);
      const count = 3 + ((rnd() * 4) | 0);
      for (let k = 0; k < count; k++) {
        const p = L(-0.8 + (k % 3) * 0.8, k < 3 ? -0.3 : 0.4);
        basket(p[0], p[1]);
      }
    }
    // dressed-stone lining of the seguia where it crosses the town
    for (let i = 0; i < CANAL.length - 1; i++) {
      const a = CANAL[i], b = CANAL[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let d = 0.5; d < len; d += 1.1) {
        const x = a[0] + ((b[0] - a[0]) * d) / len, z = a[1] + ((b[1] - a[1]) * d) / len;
        if (z < -190 || z > 190) continue;
        for (const s of [-1, 1]) {
          const px = x - Math.sin(ang) * 1.6 * s, pz = z + Math.cos(ang) * 1.6 * s;
          const y = H(px, pz);
          const k = 0.45 + rnd() * 0.25;
          mud.box(px, pz, y - 0.8, y + 0.22 + rnd() * 0.14, 1.05, 0.55, ang, [k, k * 0.98, k * 0.96], { jitter: 0.16, rnd });
        }
      }
    }
    const wy = H(14, 15);
    mud.lathe(14, wy - 0.3, 15, [[1.7, 0], [1.6, 1.15], [1.25, 1.15], [1.25, 0.3]], 16, [0.9, 0.85, 0.8]);
    wood.beam([12.4, wy, 15], [12.4, wy + 3, 15], 0.12, WOOD);
    wood.beam([15.6, wy, 15], [15.6, wy + 3, 15], 0.12, WOOD);
    wood.beam([12.2, wy + 3, 15], [15.8, wy + 3, 15], 0.1, WOOD);
  }

  /* -------- black tents of the Larbaâ nomads outside the walls -------- */
  const tents: P[] = [[-385, -175], [-405, -158], [-372, -198], [-432, -188], [-415, -215], [395, 205], [420, 188], [442, 222]];
  for (const [x, z] of tents) {
    const rot = rnd() * 3;
    const L = local(x, z, rot);
    const y = H(x, z);
    const col: RGB = [0.16 + rnd() * 0.06, 0.11, 0.075];
    const n = 8;
    const prof = (u: number): [number, number] => [(u - 0.5) * 10, 0.8 + Math.sin(u * Math.PI) * 1.1 + Math.abs(Math.sin(u * Math.PI * 3)) * 0.35];
    for (let i = 0; i < n; i++) {
      const [x0, h0] = prof(i / n), [x1, h1] = prof((i + 1) / n);
      for (const s of [-1, 1]) {
        const a = L(x0, 0), b = L(x1, 0), c = L(x1, s * 3), d = L(x0, s * 3);
        const A: V3 = [a[0], y + h0, a[1]], B: V3 = [b[0], y + h1, b[1]];
        const C: V3 = [c[0], y + 0.45 + h1 * 0.12, c[1]], D: V3 = [d[0], y + 0.45 + h0 * 0.12, d[1]];
        cloth.quad(A, B, C, D, col);
        cloth.quad(D, C, B, A, col);
      }
    }
    for (const u of [-3.3, 0, 3.3]) {
      const p = L(u, 0);
      wood.beam([p[0], y, p[1]], [p[0], y + 2.1, p[1]], 0.07, WOOD);
    }
  }

  const group = new THREE.Group();
  const mats = {
    mud: pbrMaterial(tex.mud, uniforms, {}, 1),
    roof: pbrMaterial(tex.earth, uniforms, {}, 0.6),
    wood: pbrMaterial(tex.wood, uniforms),
    lime: pbrMaterial(tex.lime, uniforms, {}, 0.7),
    cloth: pbrMaterial(tex.cloth, uniforms),
    pot: pbrMaterial(tex.earth, uniforms, { roughness: 0.7 }),
  };
  const darkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.3 });
  const solids: THREE.Mesh[] = [];
  for (const [b, m] of [[mud, mats.mud], [roof, mats.roof], [wood, mats.wood], [lime, mats.lime], [cloth, mats.cloth], [pot, mats.pot]] as const) {
    const meshes = b.tiles(m, 80);
    solids.push(...meshes);
    group.add(...meshes);
  }
  for (const m of dark.tiles(darkMat, 80)) {
    m.castShadow = false;
    group.add(m);
  }

  // fine architecture, only drawn when the visitor is close enough to see it
  const detailMats: Record<keyof typeof detail, THREE.Material> = {
    wood: mats.wood, stone: pbrMaterial(tex.rock, uniforms, {}, 0.5), brick: mats.mud, dark: darkMat,
    paint: pbrMaterial(tex.wood, uniforms, { roughness: 0.75 }), cloth: mats.cloth,
    mat: pbrMaterial(tex.cloth, uniforms), plaster: mats.mud, pot: mats.pot,
  };
  // painted timber keeps the plank grain but not the brown of the wood albedo
  (detailMats.paint as THREE.MeshStandardMaterial).map = tex.lime.map;
  const details: THREE.Mesh[] = [];
  for (const key of Object.keys(detail) as (keyof typeof detail)[]) {
    for (const m of detail[key].tiles(detailMats[key], 45)) {
      if (key === "dark" || key === "brick") m.castShadow = false;
      group.add(m);
      details.push(m);
      if (key === "plaster" || key === "pot") solids.push(m);
    }
  }

  return { group, houses, mats, solids, details, count: clamp(houses.length, 0, 9999) };
}

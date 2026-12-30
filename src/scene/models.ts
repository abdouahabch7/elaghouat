/** Close-range models of date palms and orchard trees: every leaflet is real geometry. */
import * as THREE from "three";
import type { RGB } from "./builder";

const V = THREE.Vector3;
type Vec = THREE.Vector3;
const UP = new V(0, 1, 0);
const v3 = (x = 0, y = 0, z = 0) => new V(x, y, z);

/** Small indexed-free triangle soup with per-vertex colour and normal */
class Soup {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  uv: number[] = [];

  vert(p: Vec, n: Vec, c: RGB) {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.col.push(c[0], c[1], c[2]);
    this.uv.push((p.x + p.z) * 0.8, p.y * 0.8);
  }

  /** flat triangle; `soft` bends the normal towards a given direction */
  tri(a: Vec, b: Vec, c: Vec, ca: RGB, cb = ca, cc = ca, soft?: Vec, k = 0.6) {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (soft) {
      if (n.dot(soft) < 0) n.negate();
      n.lerp(soft, k).normalize();
    }
    this.vert(a, n, ca);
    this.vert(b, n, cb);
    this.vert(c, n, cc);
  }

  /** tapered tube along a polyline, smooth shaded */
  tube(pts: Vec[], radii: number[], sides: number, colors: RGB[]) {
    const rings: { p: Vec; n: Vec }[][] = pts.map((p, i) => {
      const dir = pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
      const u = Math.abs(dir.y) > 0.95 ? v3(1, 0, 0) : UP.clone();
      const a = u.cross(dir).normalize(), b = dir.clone().cross(a).normalize();
      return Array.from({ length: sides }, (_, k) => {
        const t = (k / sides) * Math.PI * 2;
        const n = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
        return { p: p.clone().addScaledVector(n, radii[i]), n };
      });
    });
    for (let i = 0; i < pts.length - 1; i++)
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const q = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]];
        const c = [colors[i], colors[i], colors[i + 1], colors[i + 1]];
        for (const id of [0, 1, 2, 0, 2, 3]) this.vert(q[id].p, q[id].n, c[id]);
      }
  }

  /** eight-faced bead used for dates and fruit */
  bead(c: Vec, rx: number, ry: number, col: RGB) {
    const ring = [v3(rx, 0, 0), v3(0, 0, rx), v3(-rx, 0, 0), v3(0, 0, -rx)].map((p) => p.add(c));
    const top = c.clone().add(v3(0, ry, 0)), bot = c.clone().add(v3(0, -ry, 0));
    for (let i = 0; i < 4; i++) {
      const a = ring[i], b = ring[(i + 1) % 4];
      for (const [p, q, r] of [[a, top, b], [b, bot, a]]) for (const s of [p, q, r]) this.vert(s, s.clone().sub(c).normalize(), col);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Trunk with spiralled leaf-base scars, fibrous heart and root flare */
export function detailedTrunk(height: number, lean: number, rnd: () => number) {
  const s = new Soup();
  const rings = Math.round(height * 4);
  const axis = (t: number) => v3(lean * t * t, t * height, 0);
  const rad = (t: number) => 0.24 - t * 0.05 + Math.max(0, 0.08 - t) * 2.2 + Math.max(0, t - 0.9) * 0.9;
  const pts: Vec[] = [], rr: number[] = [], cc: RGB[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    pts.push(axis(t).add(v3(0, i === 0 ? -0.2 : 0, 0)));
    rr.push(rad(t));
    cc.push(mul([0.55, 0.45, 0.36], 0.8 + rnd() * 0.3));
  }
  s.tube(pts, rr, 12, cc);

  // diamond "boots" left by cut fronds, arranged in a phyllotaxis spiral
  const n = Math.round(height * 30);
  for (let i = 0; i < n; i++) {
    const t = (i + rnd() * 0.3) / n;
    const a = i * 2.39996;
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const side = v3(-out.z, 0, out.x);
    const r = rad(t);
    const c = axis(t).addScaledVector(out, r * 0.93);
    const young = THREE.MathUtils.smoothstep(t, 0.82, 1);
    const w = 0.09 + rnd() * 0.03;
    const L = c.clone().addScaledVector(side, -w);
    const R = c.clone().addScaledVector(side, w);
    const B = c.clone().add(v3(0, -0.13, 0));
    const T = c.clone().addScaledVector(out, 0.07 + rnd() * 0.05 + young * 0.18).add(v3(0, 0.09 + young * 0.2, 0));
    const k = 0.75 + rnd() * 0.5;
    const base: RGB = [(0.5 + young * 0.25) * k, (0.4 + young * 0.02) * k, (0.3 - young * 0.08) * k];
    const dark = mul(base, 0.42), tip = mul(base, 1.35);
    s.tri(B, R, T, dark, base, tip);
    s.tri(B, T, L, dark, tip, base);
    s.tri(L, T, R, mul(base, 0.8), tip, mul(base, 0.8));
  }
  return s.geometry();
}

/** Crown with rachis, hundreds of folded leaflets, dead fronds and date clusters. Origin at crown. */
export function detailedCrown(rnd: () => number) {
  const s = new Soup();
  const N = 32;
  for (let f = 0; f < N; f++) {
    const az = f * 2.39996 + rnd() * 0.3;
    const dead = f >= N - 4;
    let el = dead ? -0.95 - rnd() * 0.45 : 1.3 - (f / (N - 4)) * 1.55 + (rnd() - 0.5) * 0.25;
    const len = dead ? 2.6 + rnd() : 3.5 + rnd() * 1.3;
    const seg = 10;
    const dir = v3(Math.cos(az), 0, Math.sin(az));
    const right = v3(-dir.z, 0, dir.x);
    const spine: Vec[] = [dir.clone().multiplyScalar(0.12)];
    for (let i = 1; i <= seg; i++) {
      const t = i / seg;
      spine.push(spine[i - 1].clone().addScaledVector(dir, Math.cos(el) * (len / seg)).add(v3(0, Math.sin(el) * (len / seg), 0)));
      el -= (dead ? 0.03 : 0.12) + t * 0.06;
    }
    const stem: RGB = dead ? [0.36, 0.23, 0.09] : [0.33, 0.3, 0.08];
    s.tube(spine, spine.map((_, i) => 0.055 * (1 - i / seg) + 0.008), 4, spine.map(() => stem));

    const young = 1 - f / N;
    const green: RGB = dead
      ? [0.42, 0.25, 0.09]
      : [0.075 + (1 - young) * 0.055 + rnd() * 0.02, 0.17 + young * 0.06 + rnd() * 0.04, 0.036 + rnd() * 0.015];
    const M = dead ? 22 : 36;
    for (let i = 0; i < M; i++) {
      const t = 0.1 + (i / M) * 0.9;
      const u = t * seg, k = Math.min(seg - 1, u | 0);
      const base = spine[k].clone().lerp(spine[k + 1], u - k);
      const fwd = spine[k + 1].clone().sub(spine[k]).normalize();
      const nup = right.clone().cross(fwd).normalize();
      if (nup.y < 0) nup.negate();
      const ll = (0.3 + 0.55 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.82)) * (0.85 + rnd() * 0.3);
      for (const side of [-1, 1]) {
        const d = right.clone().multiplyScalar(side * (1 - t * 0.55))
          .addScaledVector(fwd, 0.35 + t * 0.75)
          .addScaledVector(nup, (i % 2 ? 0.55 : 0.18) + (rnd() - 0.5) * 0.25)
          .normalize();
        const wid = fwd.clone().multiplyScalar(0.033 + 0.012 * rnd());
        const droop = dead ? 0.45 : 0.1 + rnd() * 0.1;
        const mid = base.clone().addScaledVector(d, ll * 0.55).add(v3(0, -ll * droop * 0.3, 0));
        const tip = base.clone().addScaledVector(d, ll).add(v3(0, -ll * droop, 0));
        const a = base.clone().sub(wid.clone().multiplyScalar(0.4)), b = base.clone().add(wid.clone().multiplyScalar(0.4));
        const c = mid.clone().add(wid), e = mid.clone().sub(wid);
        const soft = base.clone().add(v3(0, 1.4, 0)).normalize();
        const col = mul(green, 0.8 + rnd() * 0.4);
        const tc = dead ? mul(col, 1.3) : ([col[0] * 2, col[1] * 1.35, col[2]] as RGB);
        s.tri(a, b, c, mul(col, 0.7), mul(col, 0.7), col, soft, 0.45);
        s.tri(a, c, e, mul(col, 0.7), col, col, soft, 0.45);
        s.tri(e, c, tip, col, col, tc, soft, 0.45);
      }
    }
  }
  // date clusters on arching orange stalks
  for (let d = 0; d < 6; d++) {
    const a = d * 1.05 + rnd() * 0.6;
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const p0 = v3(0, -0.1, 0), p1 = out.clone().multiplyScalar(0.6).add(v3(0, 0.05, 0)), p2 = out.clone().multiplyScalar(0.95).add(v3(0, -0.6, 0));
    s.tube([p0, p1, p2], [0.045, 0.035, 0.02], 4, [[0.7, 0.33, 0.02], [0.75, 0.36, 0.02], [0.55, 0.25, 0.02]]);
    const ripe: RGB = rnd() < 0.5 ? [0.55, 0.2, 0.012] : [0.24, 0.055, 0.012];
    for (let i = 0; i < 60; i++) {
      const t = rnd();
      const r = 0.17 * Math.sin(Math.min(1, t * 0.85 + 0.15) * Math.PI);
      const c = p2.clone().add(v3((rnd() - 0.5) * 2 * r, -t * 0.55 + 0.05, (rnd() - 0.5) * 2 * r));
      s.bead(c, 0.035, 0.058, mul(ripe, 0.65 + rnd() * 0.7));
    }
  }
  // fibrous heart of the crown
  for (let i = 0; i < 90; i++) {
    const a = rnd() * 6.3;
    const c = v3(Math.cos(a) * 0.22, -0.45 + rnd() * 0.55, Math.sin(a) * 0.22);
    const tip = c.clone().add(v3(Math.cos(a) * 0.22, 0.28 + rnd() * 0.3, Math.sin(a) * 0.22));
    const sd = v3(-Math.sin(a) * 0.07, 0, Math.cos(a) * 0.07);
    const col = mul([0.38, 0.23, 0.08], 0.6 + rnd() * 0.8);
    s.tri(c.clone().sub(sd), c.clone().add(sd), tip, col);
  }
  return s.geometry();
}

/** Orchard tree: branching wood + individual leaves + fruit. kind 0 pomegranate, 1 fig */
export function detailedTree(kind: number, rnd: () => number) {
  const wood = new Soup();
  const leaves = new Soup();
  const bark: RGB = kind ? [0.62, 0.55, 0.47] : [0.5, 0.38, 0.28];
  const rx = 2.3 - kind * 0.5, ry = 1.7 + kind * 0.5, cy = 2.7 + kind * 0.3;
  const jit = (k: number) => v3((rnd() - 0.5) * k, (rnd() - 0.5) * k, (rnd() - 0.5) * k);
  const center = v3(0, cy, 0);
  const fork = v3((rnd() - 0.5) * 0.25, 1.05, (rnd() - 0.5) * 0.25);
  wood.tube([v3(0, -0.2, 0), v3(0.04, 0.15, -0.02), v3(-0.03, 0.6, 0.03), fork], [0.3, 0.2, 0.16, 0.14], 9, [mul(bark, 0.7), bark, bark, bark]);

  const tips: Vec[] = [];
  const limbs = 6;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + rnd();
    const end = v3(Math.cos(a) * rx * 0.62, cy + (rnd() - 0.35) * ry, Math.sin(a) * rx * 0.62);
    const mid = fork.clone().lerp(end, 0.5).add(jit(0.45));
    wood.tube([fork, mid, end], [0.1, 0.065, 0.035], 6, [bark, bark, bark]);
    tips.push(end);
    for (let j = 0; j < 3; j++) {
      const t = end.clone().add(jit(1.6));
      t.y += 0.25;
      wood.tube([mid.clone().lerp(end, rnd()), t], [0.028, 0.01], 4, [bark, bark]);
      tips.push(t);
    }
  }
  for (let i = 0; i < 8; i++) tips.push(v3((rnd() - 0.5) * rx, cy + ry * (0.2 + rnd() * 0.65), (rnd() - 0.5) * rx));

  const base: RGB = kind ? [0.07, 0.15, 0.035] : [0.1, 0.2, 0.035];
  const size = kind ? 0.15 : 0.105;
  for (const t of tips) {
    const tone = 0.75 + rnd() * 0.5;
    for (let i = 0; i < (kind ? 75 : 100); i++) {
      const off = jit(1).normalize().multiplyScalar(Math.cbrt(rnd()) * 0.62);
      const p = t.clone().add(off);
      const along = jit(1).normalize();
      const side = along.clone().cross(UP).normalize().multiplyScalar(size * (kind ? 0.75 : 0.45));
      const L = along.multiplyScalar(size);
      const soft = p.clone().sub(center).add(v3(0, 0.9, 0)).normalize();
      const k = tone * (0.7 + rnd() * 0.5) * (0.75 + 0.35 * THREE.MathUtils.clamp((p.y - cy) / ry + 0.5, 0, 1));
      const c = mul(base, k);
      const a = p.clone().sub(L), b = p.clone().add(L), l = p.clone().add(side), r = p.clone().sub(side);
      const tipC: RGB = [c[0] * 1.7, c[1] * 1.3, c[2]];
      leaves.tri(a, l, b, mul(c, 0.8), c, tipC, soft, 0.55);
      leaves.tri(a, b, r, mul(c, 0.8), tipC, c, soft, 0.55);
    }
  }
  const fruit: RGB = kind ? [0.11, 0.035, 0.07] : [0.55, 0.045, 0.012];
  for (let i = 0; i < (kind ? 45 : 60); i++) {
    const t = tips[(rnd() * tips.length) | 0];
    const d = jit(1).normalize().multiplyScalar(0.55);
    d.y = -Math.abs(d.y);
    leaves.bead(t.clone().add(d), 0.065, kind ? 0.085 : 0.068, mul(fruit, 0.7 + rnd() * 0.6));
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}

/** Tuft of individual grass / dry-grass blades */
export function bladeTuft(rnd: () => number, blades: number, height: number, spread: number, base: RGB, tip: RGB) {
  const s = new Soup();
  for (let i = 0; i < blades; i++) {
    const a = rnd() * 6.3, r = Math.sqrt(rnd()) * spread;
    const p = v3(Math.cos(a) * r, -0.02, Math.sin(a) * r);
    const lean = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(height * (0.15 + rnd() * 0.55));
    const h = height * (0.5 + rnd() * 0.6);
    const w = v3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.008 + rnd() * 0.006);
    const mid = p.clone().addScaledVector(lean, 0.35).add(v3(0, h * 0.65, 0));
    const end = p.clone().add(lean).add(v3(0, h * 0.9, 0));
    const k = 0.75 + rnd() * 0.5;
    const b = mul(base, k), t = mul(tip, k);
    const m: RGB = [(b[0] + t[0]) / 2, (b[1] + t[1]) / 2, (b[2] + t[2]) / 2];
    const n = v3(0, 1, 0);
    const a0 = p.clone().sub(w), a1 = p.clone().add(w), m0 = mid.clone().addScaledVector(w, -0.7), m1 = mid.clone().addScaledVector(w, 0.7);
    s.tri(a0, a1, m1, b, b, m, n, 0.7);
    s.tri(a0, m1, m0, b, m, m, n, 0.7);
    s.tri(m0, m1, end, m, m, t, n, 0.7);
  }
  return s.geometry();
}

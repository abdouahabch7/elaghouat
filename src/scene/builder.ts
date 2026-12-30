import * as THREE from "three";

export type V3 = [number, number, number];
export type RGB = [number, number, number];

/** Accumulates many small shapes into one mesh with world-space UVs */
export class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  constructor(public texScale = 3) {}

  private vert(p: V3, n: V3, c: RGB, tx: number, tz: number) {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
    if (Math.abs(n[1]) > 0.7) this.uv.push(p[0] / this.texScale, p[2] / this.texScale);
    else this.uv.push((p[0] * tx + p[2] * tz) / this.texScale, p[1] / this.texScale);
  }

  tri(a: V3, b: V3, c: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const n: V3 = [nx, ny, nz];
    const hl = Math.hypot(nx, nz) || 1;
    const tx = nz / hl, tz = -nx / hl;
    this.vert(a, n, ca, tx, tz);
    this.vert(b, n, cb, tx, tz);
    this.vert(c, n, cc, tx, tz);
  }

  /** a,b,c,d counter-clockwise seen from the front */
  quad(a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, cd: RGB = ca) {
    this.tri(a, b, c, ca, cb, cc);
    this.tri(a, c, d, ca, cc, cd);
  }

  /** Hexahedron from 4 bottom + 4 top corners (ordered -x-z, +x-z, +x+z, -x+z) */
  hexa(b: V3[], t: V3[], c: RGB, base = 1, top: Builder | null = this, topColor: RGB = c) {
    const cb: RGB = [c[0] * base, c[1] * base, c[2] * base];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(b[j], b[i], t[i], t[j], cb, cb, c, c);
    }
    if (top) top.quad(t[0], t[3], t[2], t[1], topColor);
  }

  /** Box centred at (x,z) from y0 to y1, rotated around Y */
  box(
    x: number, z: number, y0: number, y1: number, w: number, d: number, rot: number, c: RGB,
    o: { taper?: number; base?: number; top?: Builder | null; topColor?: RGB; jitter?: number; rnd?: () => number } = {},
  ) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const tp = o.taper ?? 1;
    const j = o.jitter ?? 0;
    const r = o.rnd ?? Math.random;
    const corner = (sx: number, sz: number, y: number, k: number, jit: boolean): V3 => {
      const lx = (sx * w * k) / 2 + (jit ? (r() - 0.5) * j : 0);
      const lz = (sz * d * k) / 2 + (jit ? (r() - 0.5) * j : 0);
      return [x + lx * cs - lz * sn, y + (jit ? (r() - 0.5) * j : 0), z + lx * sn + lz * cs];
    };
    const S: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    this.hexa(
      S.map(([a, b]) => corner(a, b, y0, 1, false)),
      S.map(([a, b]) => corner(a, b, y1, tp, j > 0)),
      c, o.base ?? 1, o.top === undefined ? this : o.top, o.topColor ?? c,
    );
  }

  /** Surface of revolution around a vertical axis. profile: [radius, y] from bottom to top */
  lathe(x: number, y: number, z: number, profile: [number, number][], seg: number, c: RGB, base = 1, sx = 1, sz = 1, rot = 0) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (i: number, k: number): V3 => {
      const a = (k / seg) * Math.PI * 2;
      const lx = Math.cos(a) * profile[i][0] * sx, lz = -Math.sin(a) * profile[i][0] * sz;
      return [x + lx * cs - lz * sn, y + profile[i][1], z + lx * sn + lz * cs];
    };
    for (let i = 0; i < profile.length - 1; i++) {
      const c0: RGB = i === 0 ? [c[0] * base, c[1] * base, c[2] * base] : c;
      for (let k = 0; k < seg; k++) {
        const a = P(i, k), b = P(i, k + 1), cc = P(i + 1, k + 1), d = P(i + 1, k);
        if (profile[i + 1][0] < 1e-4) this.tri(a, b, d, c0, c0, c);
        else this.quad(a, b, cc, d, c0, c0, c, c);
      }
    }
  }

  /** Square-section beam between two points */
  beam(a: V3, b: V3, r: number, c: RGB) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const s = new THREE.Vector3(0, 1, 0).cross(d);
    if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
    s.normalize().multiplyScalar(r);
    const u = d.clone().cross(s).normalize().multiplyScalar(r);
    const at = (p: V3, i: number): V3 => {
      const sx = i === 0 || i === 3 ? -1 : 1;
      const su = i < 2 ? -1 : 1;
      return [p[0] + s.x * sx + u.x * su, p[1] + s.y * sx + u.y * su, p[2] + s.z * sx + u.z * su];
    };
    const A = [0, 1, 2, 3].map((i) => at(a, i));
    const B = [0, 1, 2, 3].map((i) => at(b, i));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(A[i], A[j], B[j], B[i], c);
    }
    this.quad(B[0], B[1], B[2], B[3], c);
    this.quad(A[3], A[2], A[1], A[0], c);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }

  mesh(mat: THREE.Material) {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /** Split into spatial tiles so that off-screen parts are culled */
  tiles(material: THREE.Material, size = 60) {
    const buckets = new Map<string, Builder>();
    for (let t = 0; t < this.pos.length / 3; t += 3) {
      const x = (this.pos[t * 3] + this.pos[t * 3 + 3] + this.pos[t * 3 + 6]) / 3;
      const z = (this.pos[t * 3 + 2] + this.pos[t * 3 + 5] + this.pos[t * 3 + 8]) / 3;
      const k = `${Math.floor(x / size)},${Math.floor(z / size)}`;
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = new Builder(this.texScale)));
      for (let n = t * 3; n < t * 3 + 9; n++) {
        b.pos.push(this.pos[n]);
        b.nrm.push(this.nrm[n]);
        b.col.push(this.col[n]);
      }
      for (let n = t * 2; n < t * 2 + 6; n++) b.uv.push(this.uv[n]);
    }
    return [...buckets.values()].map((b) => b.mesh(material));
  }
}

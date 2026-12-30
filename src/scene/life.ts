import * as THREE from "three";
import { Builder, type RGB } from "./builder";
import { mulberry32 } from "./noise";
import { MOSQUES, ROADS, SQUARE, STREETS, type P } from "./layout";
import type { Terrain } from "./terrain";

const ROBES: RGB[] = [[0.56, 0.5, 0.39], [0.42, 0.34, 0.23], [0.62, 0.59, 0.51], [0.2, 0.12, 0.07], [0.05, 0.07, 0.17], [0.36, 0.06, 0.035], [0.3, 0.22, 0.13], [0.08, 0.055, 0.045]];

/** A person in a hooded burnous. Local +x of `rot` is across the shoulders. */
function figure(b: Builder, x: number, y: number, z: number, robe: RGB, s: number, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const at = (lx: number, ly: number, lz: number): [number, number, number] => [
    x + (lx * cs - lz * sn) * s, y + ly * s, z + (lx * sn + lz * cs) * s,
  ];
  const k = (m: number): RGB => [robe[0] * m, robe[1] * m, robe[2] * m];
  const skin: RGB = [0.3, 0.16, 0.09];
  // gandoura, then the cloak over the shoulders
  b.lathe(x, y + 0.1 * s, z, [[0.25 * s, 0], [0.19 * s, 0.55 * s], [0.17 * s, 0.95 * s], [0.2 * s, 1.3 * s], [0, 1.45 * s]], 10, k(0.82), 0.75, 1, 0.7, rot);
  b.lathe(x, y + 0.55 * s, z, [[0.31 * s, 0], [0.29 * s, 0.4 * s], [0.3 * s, 0.75 * s], [0.22 * s, 0.9 * s], [0.08 * s, 1.0 * s], [0, 1.01 * s]], 10, robe, 0.85, 1, 0.66, rot);
  for (const side of [-1, 1]) {
    b.beam(at(side * 0.1, 0, 0), at(side * 0.09, 0.3, 0), 0.05 * s, skin);
    b.beam(at(side * 0.1, 0.02, 0), at(side * 0.1, 0.02, 0.14), 0.045 * s, [0.3, 0.2, 0.1]);
    b.beam(at(side * 0.25, 1.35, 0), at(side * 0.33, 0.95, 0.05), 0.065 * s, robe);
    b.beam(at(side * 0.33, 0.95, 0.05), at(side * 0.31, 0.76, 0.12), 0.032 * s, skin);
  }
  b.lathe(x, y + 1.52 * s, z, [[0, 0], [0.085 * s, 0.04 * s], [0.11 * s, 0.12 * s], [0.09 * s, 0.22 * s], [0, 0.25 * s]], 9, skin);
  const h = at(0, 0, -0.04);
  b.lathe(h[0], y + 1.6 * s, h[2], [[0.14 * s, 0], [0.14 * s, 0.11 * s], [0.1 * s, 0.19 * s], [0, 0.23 * s]], 10, k(1.08));
  b.beam(at(0, 1.66, -0.1), at(0, 1.25, -0.22), 0.07 * s, robe);
}

function ellipsoid(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function limb(mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const d = b.clone().sub(a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, d.length(), 7), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

function makeCamel(rnd: () => number, loaded: boolean) {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const k = 0.85 + rnd() * 0.3;
  const hide = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.36 * k, 0.21 * k, 0.1 * k), roughness: 0.92 });
  const g = new THREE.Group();
  g.add(ellipsoid(hide, 1.05, 0.56, 0.45, 0, 1.75, 0));
  g.add(ellipsoid(hide, 0.55, 0.5, 0.34, -0.05, 2.18, 0));
  g.add(ellipsoid(hide, 0.45, 0.55, 0.4, 0.65, 1.68, 0));
  const neck = new THREE.CatmullRomCurve3([V(0.85, 1.65, 0), V(1.35, 1.4, 0), V(1.7, 1.75, 0), V(1.78, 2.35, 0)]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(neck, 14, 0.17, 8), hide));
  g.add(ellipsoid(hide, 0.33, 0.17, 0.15, 1.98, 2.42, 0));
  for (const s of [-1, 1]) g.add(ellipsoid(hide, 0.05, 0.11, 0.04, 1.75, 2.62, s * 0.11));
  g.add(limb(hide, V(-0.98, 1.85, 0), V(-1.18, 1.1, 0), 0.03, 0.07));
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[0.68, 0.26], [0.68, -0.26], [-0.68, 0.26], [-0.68, -0.26]]) {
    const leg = new THREE.Group();
    leg.position.set(x, 1.6, z);
    const kx = x > 0 ? 0.07 : -0.1;
    leg.add(limb(hide, V(0, 0, 0), V(kx, -0.8, 0), 0.17, 0.085));
    leg.add(limb(hide, V(kx, -0.8, 0), V(0.02, -1.55, 0), 0.075, 0.055));
    leg.add(ellipsoid(hide, 0.13, 0.06, 0.11, 0.05, -1.56, 0));
    g.add(leg);
    legs.push(leg);
  }
  if (loaded) {
    const cols = [0x7a2218, 0x23304f, 0xb89b6a, 0x3a2416];
    const load = new THREE.MeshStandardMaterial({ color: cols[(rnd() * 4) | 0], roughness: 0.95 });
    g.add(ellipsoid(load, 0.62, 0.2, 0.56, -0.05, 2.5, 0));
    for (const s of [-1, 1]) g.add(ellipsoid(load, 0.48, 0.36, 0.2, -0.05, 1.85, s * 0.52));
  }
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  g.scale.setScalar(1.08);
  return { g, legs };
}

function pathSampler(pts: P[]) {
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = lens[lens.length - 1];
  return {
    total,
    at(d: number) {
      d = Math.max(0, Math.min(total - 0.01, d));
      let i = 1;
      while (lens[i] < d) i++;
      const t = (d - lens[i - 1]) / (lens[i] - lens[i - 1]);
      const a = pts[i - 1], b = pts[i];
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: b[0] - a[0], dz: b[1] - a[1] };
    },
  };
}

export function buildLife(terrain: Terrain) {
  const rnd = mulberry32(555);
  const group = new THREE.Group();
  const H = (x: number, z: number) => terrain.height(x, z);
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const robe = () => ROBES[(Math.pow(rnd(), 1.3) * ROBES.length) | 0];

  // standing / seated people
  const still = new Builder(1);
  for (let i = 0; i < 130; i++) {
    const a = rnd() * 6.3, r = Math.sqrt(rnd()) * 0.92;
    let x = SQUARE.c[0] + Math.cos(a) * r * SQUARE.rx, z = SQUARE.c[1] + Math.sin(a) * r * SQUARE.rz;
    if (i > 80) {
      const s = STREETS[(rnd() * 4) | 0].pts;
      const p = pathSampler(s).at(rnd() * pathSampler(s).total);
      x = p.x + (rnd() - 0.5) * 3;
      z = p.z + (rnd() - 0.5) * 3;
    }
    figure(still, x, H(x, z) - (rnd() < 0.18 ? 0.55 : 0.02), z, robe(), 0.92 + rnd() * 0.16, rnd() * 6.3);
  }
  group.add(still.mesh(cloth));

  // walkers
  const walkers: { m: THREE.Mesh; path: ReturnType<typeof pathSampler>; o: number; v: number; side: number }[] = [];
  for (let i = 0; i < 34; i++) {
    const b = new Builder(1);
    figure(b, 0, 0, 0, robe(), 0.92 + rnd() * 0.14);
    const m = b.mesh(cloth);
    group.add(m);
    const line = i < 22 ? STREETS[i % 3].pts : ROADS[i % 2].slice(0, 4);
    walkers.push({ m, path: pathSampler(line), o: rnd() * 1000, v: (0.7 + rnd() * 0.6) * (rnd() < 0.5 ? -1 : 1), side: (rnd() - 0.5) * 3 });
  }

  // caravans
  const camels: { g: THREE.Group; legs: THREE.Group[]; path: ReturnType<typeof pathSampler>; o: number; v: number }[] = [];
  const caravan = (road: P[], n: number, start: number, v: number) => {
    const path = pathSampler(road);
    for (let i = 0; i < n; i++) {
      const c = makeCamel(rnd, i > 0);
      group.add(c.g);
      camels.push({ ...c, path, o: start + i * 4.6 + rnd(), v });
      const b = new Builder(1);
      if (i % 3 === 0) {
        figure(b, 2.6, 0, 0.7, robe(), 1);
        const m = b.mesh(cloth);
        c.g.add(m);
        m.scale.setScalar(1 / 1.08);
      }
    }
  };
  caravan([...ROADS[0]].reverse(), 9, 560, 1.0);
  caravan([...ROADS[2]].reverse(), 8, 940, 1.0);
  caravan(ROADS[3], 5, 60, 0.9);

  // resting camels near the tents
  for (let i = 0; i < 9; i++) {
    const c = makeCamel(rnd, false);
    const x = -395 + (rnd() - 0.5) * 55, z = -135 + (rnd() - 0.5) * 30;
    c.g.position.set(x, H(x, z) - 0.02, z);
    c.g.rotation.y = rnd() * 6.3;
    group.add(c.g);
  }

  // birds circling the minarets
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute("position", new THREE.Float32BufferAttribute([0.25, 0, 0, -0.15, 0, 0, -0.1, 0, 0.75], 3));
  birdGeo.computeVertexNormals();
  const birdMat = new THREE.MeshStandardMaterial({ color: 0x14100d, side: THREE.DoubleSide, roughness: 1 });
  const birds: { g: THREE.Group; l: THREE.Mesh; r: THREE.Mesh; c: P; rad: number; h: number; ph: number }[] = [];
  for (let i = 0; i < 26; i++) {
    const g = new THREE.Group();
    const l = new THREE.Mesh(birdGeo, birdMat), r = new THREE.Mesh(birdGeo, birdMat);
    r.scale.z = -1;
    g.add(l, r);
    group.add(g);
    const c = MOSQUES[i % 2].c;
    birds.push({ g, l, r, c, rad: 12 + rnd() * 45, h: H(c[0], c[1]) + 20 + rnd() * 22, ph: rnd() * 100 });
  }

  const update = (t: number) => {
    for (const w of walkers) {
      const L = w.path.total;
      const raw = (((w.o + t * Math.abs(w.v)) % (2 * L)) + 2 * L) % (2 * L);
      const d = raw < L ? raw : 2 * L - raw;
      const p = w.path.at(d);
      const len = Math.hypot(p.dx, p.dz) || 1;
      const x = p.x - (p.dz / len) * w.side, z = p.z + (p.dx / len) * w.side;
      w.m.position.set(x, H(x, z) + Math.abs(Math.sin(t * 5 + w.o)) * 0.04, z);
      const dir = (raw < L ? 1 : -1);
      w.m.rotation.y = Math.atan2(p.dx * dir, p.dz * dir);
    }
    for (const c of camels) {
      const d = (c.o + t * c.v) % c.path.total;
      const p = c.path.at(d);
      const y = H(p.x, p.z);
      c.g.position.set(p.x, y + Math.abs(Math.sin(t * 2.6 + c.o)) * 0.05, p.z);
      c.g.rotation.y = Math.atan2(-p.dz, p.dx);
      c.legs.forEach((l, i) => (l.rotation.z = Math.sin(t * 2.6 + c.o + [0, Math.PI * 0.35, Math.PI, Math.PI * 1.35][i]) * 0.3));
    }
    for (const b of birds) {
      const a = t * (8 / b.rad) + b.ph;
      b.g.position.set(b.c[0] + Math.cos(a) * b.rad, b.h + Math.sin(a * 1.7 + b.ph) * 4, b.c[1] + Math.sin(a) * b.rad);
      b.g.rotation.y = -a - Math.PI / 2;
      const flap = Math.sin(t * 9 + b.ph) * 0.6;
      b.l.rotation.x = -flap;
      b.r.rotation.x = flap;
    }
  };
  update(0);
  return { group, update };
}

/** Water of the oued and the seguia */
export function buildWater(terrain: Terrain, uniforms: Record<string, THREE.IUniform>, lines: { pts: P[]; w: number; y?: number }[]) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.04, 0.055, 0.04), roughness: 0.05, metalness: 0, envMapIntensity: 0.85 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWp = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWp; uniform float uTime;")
      .replace(
        "#include <normal_fragment_maps>",
        `vec2 p = vWp.xz;
        vec2 g = vec2(0.);
        for(int i=0;i<4;i++){ float fi=float(i); vec2 d=vec2(cos(fi*1.9+.3), sin(fi*1.9+.3));
          float f = 1.3 + fi*1.1; g += d * cos(dot(p,d)*f + uTime*(1.2+fi*0.5)) * (0.03/(1.0+fi*0.4)); }
        normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x, 1., -g.y)), 0.)).xyz);`,
      );
  };
  const group = new THREE.Group();
  for (const line of lines) {
    const s = pathSampler(line.pts);
    const pos: number[] = [], idx: number[] = [];
    const n = Math.ceil(s.total / 4);
    for (let i = 0; i <= n; i++) {
      const p = s.at((i / n) * s.total);
      const len = Math.hypot(p.dx, p.dz) || 1;
      const nx = -p.dz / len, nz = p.dx / len;
      const wob = line.y !== undefined ? 1 + Math.sin(i * 0.23) * 0.45 + Math.sin(i * 0.071) * 0.3 : 1;
      const y = line.y ?? terrain.height(p.x, p.z) + 0.55;
      pos.push(p.x - nx * line.w * wob, y, p.z - nz * line.w * wob, p.x + nx * line.w * wob, y, p.z + nz * line.w * wob);
      if (i < n) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

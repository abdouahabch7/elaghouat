import * as THREE from "three";
import { mulberry32 } from "./noise";
import { MOSQUES, RIVER_Y, ROADS, type P } from "./layout";
import type { Terrain } from "./terrain";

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
  // caravans
  const camels: { g: THREE.Group; legs: THREE.Group[]; path: ReturnType<typeof pathSampler>; o: number; v: number }[] = [];
  const caravan = (road: P[], n: number, start: number, v: number) => {
    const path = pathSampler(road);
    for (let i = 0; i < n; i++) {
      const c = makeCamel(rnd, i > 0);
      group.add(c.g);
      camels.push({ ...c, path, o: start + i * 4.6 + rnd(), v });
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
    for (const c of camels) {
      const d = (c.o + t * c.v) % Math.max(1, c.path.total - 40);
      const p = c.path.at(d);
      const y = H(p.x, p.z);
      // keep to the verge so the middle of the road stays free for the visitor
      const len = Math.hypot(p.dx, p.dz) || 1;
      const x = p.x - (p.dz / len) * 2.6, z = p.z + (p.dx / len) * 2.6;
      c.g.position.set(x, Math.max(Math.abs(p.z) < 125 ? y : H(x, z), RIVER_Y - 1.1) + Math.abs(Math.sin(t * 2.6 + c.o)) * 0.05, z);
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
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.04, 0.055, 0.04), roughness: 0.08, metalness: 0, envMapIntensity: 0.5 });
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
  const riverMat = mat.clone();
  riverMat.color.setRGB(0.035, 0.15, 0.16);
  riverMat.envMapIntensity = 0.9;
  riverMat.onBeforeCompile = mat.onBeforeCompile;
  const group = new THREE.Group();
  for (const line of lines) {
    const s = pathSampler(line.pts);
    const pos: number[] = [], idx: number[] = [];
    const n = Math.ceil(s.total / 4);
    for (let i = 0; i <= n; i++) {
      const p = s.at((i / n) * s.total);
      const len = Math.hypot(p.dx, p.dz) || 1;
      const nx = -p.dz / len, nz = p.dx / len;
      const wob = 1;
      const y = line.y ?? terrain.height(p.x, p.z) + 0.2;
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
    const m = new THREE.Mesh(g, line.y !== undefined ? riverMat : mat);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

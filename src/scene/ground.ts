/** Pebbles, stones, grass, fallen palm litter and drifting dust scattered around the visitor. */
import * as THREE from "three";
import type { Collision } from "./collision";
import { CANAL, OUED, ROADS, STREETS, WALL, inPoly, lineDist } from "./layout";
import { bladeTuft } from "./models";
import { mulberry32 } from "./noise";
import { gardenMask, type Terrain } from "./terrain";

const CS = 3;
const R = 26;

function stoneGeometry(rnd: () => number, detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const memo = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!memo.has(key)) memo.set(key, 0.65 + rnd() * 0.65);
    const k = memo.get(key)!;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.55, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/** a dry fallen frond lying on the ground */
function litterGeometry(rnd: () => number) {
  const pos: number[] = [];
  for (let i = 0; i < 18; i++) {
    for (const s of [-1, 1]) {
      if (rnd() < 0.28) continue; // broken off
      const t = i / 18 - 0.5 + (rnd() - 0.5) * 0.07;
      const x = t * 1.5, len = 0.1 + 0.26 * (1 - Math.abs(t) * 1.6) * (0.4 + rnd());
      const reach = 0.35 + rnd() * 0.8;
      const a = [x - 0.014, 0.03, 0], b = [x + 0.014, 0.03, 0], c = [x + len * reach, 0.01 + rnd() * 0.11, s * len * (0.4 + rnd() * 0.6)];
      pos.push(...(s > 0 ? [...a, ...c, ...b] : [...a, ...b, ...c]));
    }
  }
  pos.push(-0.95, 0.035, -0.018, -0.95, 0.035, 0.018, 0.8, 0.035, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export class GroundDetail {
  group = new THREE.Group();
  private pebbles: THREE.InstancedMesh;
  private stones: THREE.InstancedMesh;
  private dry: THREE.InstancedMesh;
  private green: THREE.InstancedMesh;
  private litter: THREE.InstancedMesh;
  private dust: THREE.Points;
  private at = new THREE.Vector2(1e6, 1e6);

  constructor(private terrain: Terrain, private collision: Collision, private indoors: (x: number, z: number) => boolean) {
    const rnd = mulberry32(808);
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow: boolean) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.castShadow = shadow;
      this.group.add(m);
      return m;
    };
    const rock = () => new THREE.MeshStandardMaterial({ roughness: 0.93, flatShading: true });
    const plant = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    this.pebbles = make(stoneGeometry(rnd, 0), rock(), 9000, false);
    this.stones = make(stoneGeometry(rnd, 1), rock(), 700, true);
    this.dry = make(bladeTuft(rnd, 34, 0.3, 0.14, [0.19, 0.12, 0.045], [0.55, 0.4, 0.16]), plant(), 900, true);
    this.green = make(bladeTuft(rnd, 30, 0.3, 0.22, [0.035, 0.08, 0.012], [0.22, 0.31, 0.06]), plant(), 3200, false);
    this.litter = make(litterGeometry(rnd), new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), 300, true);

    const d = new Float32Array(700 * 3);
    for (let i = 0; i < d.length; i += 3) {
      d[i] = (rnd() - 0.5) * 30;
      d[i + 1] = rnd() * 5;
      d[i + 2] = (rnd() - 0.5) * 30;
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(d, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffdca8, size: 0.018, transparent: true, opacity: 0.45, depthWrite: false }));
    this.dust.frustumCulled = false;
    this.group.add(this.dust);
  }

  update(cam: THREE.Vector3, time: number) {
    const base = this.terrain.height(cam.x, cam.z);
    this.group.visible = cam.y - base < 14;
    if (!this.group.visible) return;

    // motes drift on the breeze and wrap around the visitor
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    const wrap = (v: number, c: number) => c + ((((v - c + 15) % 30) + 30) % 30) - 15;
    for (let i = 0; i < p.count; i++)
      p.setXYZ(i,
        wrap(p.getX(i) + 0.004 + Math.sin(time * 0.7 + i) * 0.002, cam.x),
        base + 0.2 + ((((p.getY(i) - base - 0.2 + Math.sin(time + i * 1.7) * 0.002) % 5) + 5) % 5),
        wrap(p.getZ(i) + 0.0015 + Math.cos(time * 0.5 + i) * 0.002, cam.z));
    p.needsUpdate = true;

    if (Math.hypot(cam.x - this.at.x, cam.z - this.at.y) < 2.5) return;
    this.at.set(cam.x, cam.z);

    const meshes = [this.pebbles, this.stones, this.dry, this.green, this.litter];
    const count = [0, 0, 0, 0, 0];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const ci = Math.floor(cam.x / CS), cj = Math.floor(cam.z / CS), n = Math.ceil(R / CS);
    for (let i = ci - n; i <= ci + n; i++)
      for (let j = cj - n; j <= cj + n; j++) {
        const cx = (i + 0.5) * CS, cz = (j + 0.5) * CS;
        const dist = Math.hypot(cx - cam.x, cz - cam.z);
        if (dist > R) continue;
        const rnd = mulberry32((i * 73856093) ^ (j * 19349663));
        const fade = Math.min(1, (R - dist) / 7);
        const town = inPoly(cx, cz, WALL);
        const garden = town ? 0 : gardenMask(cx, cz);
        const street = STREETS.some((st) => lineDist(cx, cz, st.pts) < st.w / 2);
        const water = lineDist(cx, cz, CANAL) < 5 || lineDist(cx, cz, OUED) < 38;
        const nearRoad = ROADS.some((r) => lineDist(cx, cz, r) < 6);

        const put = (kind: number, size: number, sy: number, col: [number, number, number], lift = 0, tilt = 0) => {
          const x = i * CS + rnd() * CS, z = j * CS + rnd() * CS;
          const ry = rnd() * 6.3;
          const mesh = meshes[kind];
          if (count[kind] >= mesh.instanceMatrix.count) return;
          if (this.collision.blocked(x, z) || this.indoors(x, z) || (water && lineDist(x, z, CANAL) < 1.9)) return;
          if (kind >= 2 && kind <= 3 && nearRoad && ROADS.some((r) => lineDist(x, z, r) < 3.4)) return;
          q.setFromEuler(e.set((rnd() - 0.5) * tilt, ry, (rnd() - 0.5) * tilt));
          const k = size * fade;
          m.compose(v.set(x, this.terrain.height(x, z) + lift * size, z), q, s.set(k, k * sy, k));
          mesh.setMatrixAt(count[kind], m);
          mesh.setColorAt(count[kind], c.setRGB(col[0], col[1], col[2]));
          count[kind]++;
        };
        const tone = (r: number, g: number, b: number): [number, number, number] => {
          const k = 0.6 + rnd() * 0.8;
          return [r * k, g * k, b * k];
        };
        const np = garden > 0.5 ? 9 : street ? 22 : 38;
        for (let k = 0; k < np; k++) put(0, 0.012 + rnd() * rnd() * 0.055, 1, tone(0.34, 0.23, 0.14), 0.15, 0.7);
        if (rnd() < (street ? 0.05 : 0.22)) put(1, 0.07 + rnd() * 0.13, 1, tone(0.3, 0.21, 0.14), 0.1, 0.5);
        if (!street && garden < 0.4 && rnd() < (town ? 0.1 : 0.34)) put(2, 0.55 + rnd() * 0.8, 1, [1, 1, 1]);
        if (garden > 0.3) for (let k = 0; k < 11; k++) put(3, 0.45 + rnd() * 0.8, 1, rnd() < 0.25 ? [4.2, 2.1, 1.1] : tone(1.5, 1.45, 1.2));
        else if (town && rnd() < 0.12) put(3, 0.3 + rnd() * 0.3, 1, [1.6, 1.2, 0.8]);
        if (rnd() < (garden > 0.3 ? 0.18 : 0.008)) put(4, 0.55 + rnd() * 0.5, 1, tone(0.25, 0.14, 0.05), 0.02, 0.2);
      }
    meshes.forEach((mesh, k) => {
      mesh.count = count[k];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    });
  }
}

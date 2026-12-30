import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Builder, type RGB, type V3 } from "./builder";
import { fbm, mulberry32 } from "./noise";
import { CANAL, GARDENS, OUED, RIVER_HALF, RIVER_Y, ROADS, SQUARE, WALL, inPoly, lineDist, type P } from "./layout";
import { gardenMask, type Terrain } from "./terrain";
import { frondTexture, grassTexture, leafTexture, type TextureSet } from "./textures";
import { pbrMaterial } from "./town";
import { LodSet, type Inst } from "./lod";
import { bladeTuft, detailedCrown, detailedTree, detailedTrunk } from "./models";

/** Gentle wind sway plus light leaking through leaves */
function foliageMaterial(map: THREE.Texture | null, uniforms: Record<string, THREE.IUniform>, sway: number) {
  const m = new THREE.MeshStandardMaterial({
    map, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.62, metalness: 0, vertexColors: true, envMapIntensity: 0.8,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.uniforms.uSunView = uniforms.uSunView;
    sh.uniforms.uSunCol = uniforms.uSunCol;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x*0.13 + instanceMatrix[3].z*0.17;
        #else
          float ph = 0.0;
        #endif
        float k = ${sway.toFixed(3)} * dot(position.xz, position.xz) * 0.05;
        transformed.x += sin(uTime*1.3 + ph)*k + sin(uTime*4.1 + ph + position.y*2.)*k*0.3;
        transformed.y += sin(uTime*2.2 + ph + position.x)*k*0.45;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSunView; uniform vec3 uSunCol;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float back = pow(max(dot(normalize(-vViewPosition), uSunView), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunCol * (0.012 + back*0.11) * vec3(1.0, 1.1, 0.5);`,
      );
  };
  m.customProgramCacheKey = () => `foliage-${sway}-${map ? 1 : 0}`;
  return m;
}

function frondGeometry(rnd: () => number) {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const N = 26;
  for (let f = 0; f < N; f++) {
    const az = f * 2.39996 + rnd() * 0.3;
    const dead = f >= N - 3;
    let el = dead ? -1.0 - rnd() * 0.3 : 1.25 - (f / (N - 3)) * 1.5 + (rnd() - 0.5) * 0.25;
    const len = 3.6 + rnd() * 1.3;
    const c: RGB = dead ? [1.5, 0.82, 0.42] : [0.8 + rnd() * 0.3, 0.9 + rnd() * 0.2, 0.85];
    const seg = 5;
    let r = 0.12, y = 0;
    const dx = Math.cos(az), dz = Math.sin(az);
    const start = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const w = 0.68 * (1 - t * t * 0.45);
      const fold = 0.3 * (1 - t * 0.6);
      for (const s of [-1, 0, 1]) {
        pos.push(dx * r - dz * s * w, y + (s === 0 ? 0 : fold), dz * r + dx * s * w);
        uv.push(0.5 + s * 0.5, t);
        col.push(...c);
      }
      el -= (dead ? 0.045 : 0.27) + t * 0.11;
      r += Math.cos(el) * (len / seg);
      y += Math.sin(el) * (len / seg);
    }
    for (let i = 0; i < seg; i++)
      for (let k = 0; k < 2; k++) {
        const a = start + i * 3 + k;
        idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // soften: bend normals outward/up so the crown shades as a volume
  const n = g.attributes.normal as THREE.BufferAttribute;
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i);
    if (v.y < 0) v.negate();
    q.fromBufferAttribute(p, i).add(new THREE.Vector3(0, 1.6, 0)).normalize();
    v.lerp(q, 0.55).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

function trunkGeometry(height: number, lean: number, rnd: () => number) {
  const b = new Builder(1.2);
  const seg = 6;
  const rings = 10;
  const off = (t: number) => lean * t * t;
  const ring = (i: number): V3[] => {
    const t = i / rings;
    const r = (0.3 - t * 0.08 + (t > 0.9 ? 0.12 : 0) + (t < 0.06 ? 0.14 : 0)) * (i % 2 ? 1.14 : 0.92);
    return Array.from({ length: seg }, (_, k) => {
      const a = (k / seg) * Math.PI * 2 + i * 0.4;
      return [off(t) + Math.cos(a) * r, t * height, -Math.sin(a) * r];
    });
  };
  for (let i = 0; i < rings; i++) {
    const a = ring(i), c = ring(i + 1);
    const k = 0.75 + rnd() * 0.3;
    for (let j = 0; j < seg; j++) b.quad(a[j], a[(j + 1) % seg], c[(j + 1) % seg], c[j], [k, k * 0.9, k * 0.8]);
  }
  // date clusters
  for (let d = 0; d < 4; d++) {
    const a = rnd() * 6.3;
    const x = lean + Math.cos(a) * 0.55, z = Math.sin(a) * 0.55;
    b.lathe(x, height - 1, z, [[0.02, 0], [0.2, 0.3], [0, 0.7]], 5, [2.2, 0.95, 0.2]);
    b.beam([x, height - 0.35, z], [lean, height, 0], 0.035, [1.6, 1.0, 0.3]);
  }
  return b.geometry();
}

function cardCluster(rnd: () => number, cards: number, rx: number, ry: number, cy: number, size: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < cards; i++) {
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateX((rnd() - 0.5) * 2.2);
    g.rotateY(rnd() * 6.3);
    const u = rnd() * 2 - 1, a = rnd() * 6.3, r = Math.cbrt(rnd());
    const s = Math.sqrt(1 - u * u);
    const x = Math.cos(a) * s * r * rx, y = u * r * ry, z = Math.sin(a) * s * r * rx;
    g.translate(x, cy + y, z);
    const n = g.attributes.normal as THREE.BufferAttribute;
    const v = new THREE.Vector3(x, y + ry * 0.6, z).normalize();
    const col: number[] = [];
    const k = 0.55 + 0.55 * ((y / ry + 1) / 2) + rnd() * 0.15;
    for (let j = 0; j < n.count; j++) {
      n.setXYZ(j, v.x, v.y, v.z);
      col.push(k, k, k);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

function chunked(
  group: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[], depth?: THREE.Material,
) {
  const buckets = new Map<string, Inst[]>();
  for (const i of list) {
    const k = `${Math.floor(i.x / 130)},${Math.floor(i.z / 130)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(i);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  for (const b of buckets.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, b.length);
    b.forEach((i, n) => {
      q.setFromAxisAngle(up, i.r);
      m.compose(new THREE.Vector3(i.x, i.y, i.z), q, new THREE.Vector3(i.s, i.s, i.s));
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, c.setRGB(i.tint, i.tint, i.tint * 0.95));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (depth) mesh.customDepthMaterial = depth;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

export function buildVegetation(tex: TextureSet, uniforms: Record<string, THREE.IUniform>, terrain: Terrain) {
  const rnd = mulberry32(31);
  const group = new THREE.Group();
  const wall = new Builder(3);
  const H = (x: number, z: number) => terrain.height(x, z);

  const palmsN = 4;
  const palmLists: Inst[][] = Array.from({ length: palmsN }, () => []);
  const treeLists: Inst[][] = [[], []];
  const grass: Inst[] = [];
  const bushes: Inst[] = [];

  const clear = (x: number, z: number) =>
    lineDist(x, z, CANAL) > 3.5 && ROADS.every((r) => lineDist(x, z, r) > 5.5) && lineDist(x, z, OUED) > RIVER_HALF + 8;

  const palm = (x: number, z: number, s = 0.7 + rnd() * 0.55) => {
    if (H(x, z) < RIVER_Y + 0.4) return; // never rooted under water
    palmLists[(rnd() * palmsN) | 0].push({ x, y: H(x, z) - 0.25, z, s, r: rnd() * 6.3, tint: 0.8 + rnd() * 0.35 });
  };

  // walled orchard plots
  const CS = 27;
  const nodes = new Map<string, P>();
  const node = (i: number, j: number): P => {
    const k = `${i},${j}`;
    let n = nodes.get(k);
    if (!n) {
      n = [i * CS + (rnd() - 0.5) * 11 + fbm(j * 0.3, i * 0.3) * 14, j * CS + (rnd() - 0.5) * 11 + fbm(i * 0.3, j * 0.2) * 14];
      nodes.set(k, n);
    }
    return n;
  };
  const gardenWall = (a: P, b: P) => {
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (gardenMask(mx, mz) < 0.5) return;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.ceil(len / 4.5);
    const rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const h = 1.3 + rnd() * 0.7;
    const gap = n >= 3 ? 1 + ((rnd() * (n - 2)) | 0) : -1;
    for (let i = 0; i < n; i++) {
      if (i === gap) continue; // a gateway into the orchard
      const t = (i + 0.5) / n;
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      if (!clear(x, z)) continue;
      const y = H(x, z);
      const k = 0.9 + rnd() * 0.2;
      wall.box(x, z, y - 0.8, y + h + (rnd() - 0.5) * 0.25, len / n + 0.1, 0.55, rot, [k, k * 0.95, k * 0.9], { taper: 0.9, base: 0.65, jitter: 0.2, rnd });
    }
  };

  for (const gd of GARDENS) {
    const i0 = Math.floor((gd.c[0] - gd.rx * 1.2) / CS), i1 = Math.ceil((gd.c[0] + gd.rx * 1.2) / CS);
    const j0 = Math.floor((gd.c[1] - gd.rz * 1.2) / CS), j1 = Math.ceil((gd.c[1] + gd.rz * 1.2) / CS);
    for (let i = i0; i < i1; i++)
      for (let j = j0; j < j1; j++) {
        const a = node(i, j), b = node(i + 1, j), c = node(i + 1, j + 1), d = node(i, j + 1);
        const cx = (a[0] + b[0] + c[0] + d[0]) / 4, cz = (a[1] + b[1] + c[1] + d[1]) / 4;
        if (gardenMask(cx, cz) < 0.35) continue;
        gardenWall(a, b);
        gardenWall(a, d);
        const at = (): P => {
          const u = 0.08 + rnd() * 0.84, v = 0.08 + rnd() * 0.84;
          return [
            (a[0] * (1 - u) + b[0] * u) * (1 - v) + (d[0] * (1 - u) + c[0] * u) * v,
            (a[1] * (1 - u) + b[1] * u) * (1 - v) + (d[1] * (1 - u) + c[1] * u) * v,
          ];
        };
        const np = 3 + ((rnd() * 8) | 0);
        for (let k = 0; k < np; k++) {
          const p = at();
          if (clear(p[0], p[1])) palm(p[0], p[1]);
        }
        const nt = (rnd() * 6) | 0;
        for (let k = 0; k < nt; k++) {
          const p = at();
          if (clear(p[0], p[1]))
            treeLists[rnd() < 0.6 ? 0 : 1].push({ x: p[0], y: H(p[0], p[1]), z: p[1], s: 0.7 + rnd() * 0.6, r: rnd() * 6.3, tint: 0.8 + rnd() * 0.4 });
        }
        if (rnd() < 0.55)
          for (let k = 0; k < 38; k++) {
            const p = at();
            if (clear(p[0], p[1]) && ROADS.every((r) => lineDist(p[0], p[1], r) > 7)) grass.push({ x: p[0], y: H(p[0], p[1]) - 0.05, z: p[1], s: 0.6 + rnd() * 0.8, r: rnd() * 6.3, tint: 0.8 + rnd() * 0.5 });
          }
      }
  }

  // an avenue of palms along the arrival road, where the visitor sets out
  const road = ROADS[0];
  for (let i = 0; i < 4; i++) {
    const a = road[i], b = road[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 3; d < len; d += 8.5) {
      for (const side of [-1, 1]) {
        const o = side * (6.2 + rnd() * 2.2);
        const x = a[0] + ((b[0] - a[0]) * d) / len - ((b[1] - a[1]) / len) * o;
        const z = a[1] + ((b[1] - a[1]) * d) / len + ((b[0] - a[0]) / len) * o;
        if (z < -515 || z > -150 || lineDist(x, z, CANAL) < 3 || rnd() < 0.12) continue;
        palm(x + (rnd() - 0.5) * 2, z + (rnd() - 0.5) * 2, 0.75 + rnd() * 0.45);
        for (let k = 0; k < 4; k++) {
          const gx = x + (rnd() - 0.5) * 3.5, gz = z + (rnd() - 0.5) * 3.5;
          grass.push({ x: gx, y: H(gx, gz) - 0.05, z: gz, s: 0.5 + rnd() * 0.6, r: rnd() * 6.3, tint: 0.9 + rnd() * 0.3 });
        }
      }
    }
  }

  // outliers: square, canal banks, scattered palms
  for (let i = 0; i < 16; i++) {
    const a = rnd() * 6.3;
    const x = SQUARE.c[0] + Math.cos(a) * SQUARE.rx * 0.82, z = SQUARE.c[1] + Math.sin(a) * SQUARE.rz * 0.82;
    if (Math.abs(x) > 8) palm(x, z, 0.75 + rnd() * 0.3);
  }
  for (let i = 0; i < CANAL.length - 1; i++) {
    const a = CANAL[i], b = CANAL[i + 1];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    for (let k = 0; k < n; k++) {
      const t = k / n, side = rnd() < 0.5 ? -1 : 1;
      const x = a[0] + (b[0] - a[0]) * t + side * (2.4 + rnd()), z = a[1] + (b[1] - a[1]) * t + (rnd() - 0.5);
      grass.push({ x, y: H(x, z) - 0.05, z, s: 0.5 + rnd() * 0.6, r: rnd() * 6.3, tint: 0.9 + rnd() * 0.3 });
    }
  }
  // the oasis forest: a dense belt of palms, pomegranates and reeds lining the inner bank
  for (let i = 0; i < OUED.length - 1; i++) {
    const a = OUED[i], b = OUED[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // unit normal pointing to the oasis side of the river
    let nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    if (!inPoly((a[0] + b[0]) / 2 + nx * 20, (a[1] + b[1]) / 2 + nz * 20, OUED)) { nx = -nx; nz = -nz; }
    const at = (d: number): P => {
      const t = rnd();
      return [a[0] + (b[0] - a[0]) * t + nx * d, a[1] + (b[1] - a[1]) * t + nz * d];
    };
    const free = (p: P, m: number) =>
      inPoly(p[0], p[1], OUED) && !inPoly(p[0], p[1], WALL) && lineDist(p[0], p[1], OUED) > RIVER_HALF + m &&
      lineDist(p[0], p[1], CANAL) > 3.5 && ROADS.every((r) => lineDist(p[0], p[1], r) > 5);
    for (let k = 0; k < len * 0.42; k++) {
      const p = at(RIVER_HALF + 6 + rnd() * rnd() * 70);
      if (!free(p, 5)) continue;
      if (rnd() < 0.82) palm(p[0], p[1], 0.7 + rnd() * 0.65);
      else treeLists[rnd() < 0.5 ? 0 : 1].push({ x: p[0], y: H(p[0], p[1]), z: p[1], s: 0.8 + rnd() * 0.6, r: rnd() * 6.3, tint: 0.75 + rnd() * 0.4 });
    }
    for (let k = 0; k < len * 0.7; k++) {
      const p = at(RIVER_HALF - 4 + rnd() * 16);
      const y = H(p[0], p[1]);
      if (y < RIVER_Y - 0.3 || lineDist(p[0], p[1], CANAL) < 3 || !ROADS.every((r) => lineDist(p[0], p[1], r) > 5)) continue;
      grass.push({ x: p[0], y: y - 0.05, z: p[1], s: 1.1 + rnd() * 1.2, r: rnd() * 6.3, tint: 0.7 + rnd() * 0.4 });
    }
  }

  // thorny scrub on the desert & along the oued
  for (let i = 0; i < 5200; i++) {
    let x: number, z: number;
    x = (rnd() - 0.5) * 2000;
    z = (rnd() - 0.5) * 2000;
    if (fbm(x / 130, z / 130) < 0.08 || lineDist(x, z, OUED) < RIVER_HALF + 6) continue;
    if (Math.abs(x) < 300 && Math.abs(z) < 200) continue;
    if (gardenMask(x, z) > 0.1 || ROADS.some((r) => lineDist(x, z, r) < 6)) continue;
    bushes.push({ x, y: H(x, z) - 0.15, z, s: 0.4 + rnd() * 0.9, r: rnd() * 6.3, tint: 0.7 + rnd() * 0.5 });
  }

  const frondTex = frondTexture();
  const leafTex = leafTexture();
  const grassTex = grassTexture();
  const depthFor = (map: THREE.Texture | null) =>
    new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: map ? 0.4 : 0, side: THREE.DoubleSide });

  /* ---- close-range models ---- */
  const nearTrunkMat = pbrMaterial(tex.earth, uniforms, {}, 1);
  const nearFrondMat = foliageMaterial(null, uniforms, 0.045);
  const nearTreeLeaf = foliageMaterial(null, uniforms, 0.012);
  const nearGrass = foliageMaterial(null, uniforms, 0.35);
  const heights = Array.from({ length: palmsN }, (_, v) => 7 + v * 1.9 + rnd());
  const leans = Array.from({ length: palmsN }, () => (rnd() - 0.5) * 1.6);
  const palmNear = heights.map((h, v) => {
    const crown = detailedCrown(rnd);
    crown.translate(leans[v], h, 0);
    return [{ geo: detailedTrunk(h, leans[v], rnd), mat: nearTrunkMat }, { geo: crown, mat: nearFrondMat }];
  });
  const treeNear = [0, 1].map((v) => {
    const t = detailedTree(v, rnd);
    return [{ geo: t.wood, mat: nearTrunkMat }, { geo: t.leaves, mat: nearTreeLeaf }];
  });
  const tuft = bladeTuft(rnd, 90, 0.55, 0.45, [0.08, 0.14, 0.025], [0.42, 0.46, 0.12]);

  const palmLod = new LodSet(palmLists, palmNear, 220);
  const treeLod = new LodSet(treeLists, treeNear, 130);
  const grassLod = new LodSet([grass], [[{ geo: tuft, mat: nearGrass }]], 700);

  /* ---- distant models ---- */
  const palmTrunkFar = palmLod.cull(pbrMaterial(tex.earth, uniforms, { color: new THREE.Color(0.55, 0.55, 0.55) }));
  const frondMat = palmLod.cull(foliageMaterial(frondTex, uniforms, 0.09));
  const frondDepth = palmLod.cull(depthFor(frondTex));
  const trunkDepth = palmLod.cull(depthFor(null));
  const treeTrunkFar = treeLod.cull(pbrMaterial(tex.earth, uniforms, { color: new THREE.Color(0.55, 0.55, 0.55) }));
  const leafMat = treeLod.cull(foliageMaterial(leafTex, uniforms, 0.02));
  const leafDepth = treeLod.cull(depthFor(leafTex));
  const treeTrunkDepth = treeLod.cull(depthFor(null));
  const grassMat = grassLod.cull(foliageMaterial(grassTex, uniforms, 0.08));
  const bushMat = foliageMaterial(leafTex, uniforms, 0.02);
  bushMat.color.setRGB(1.5, 1.0, 0.75);
  const bushDepth = depthFor(leafTex);

  for (let v = 0; v < palmsN; v++) {
    chunked(group, trunkGeometry(heights[v], leans[v], rnd), palmTrunkFar, palmLists[v], trunkDepth);
    const fronds = frondGeometry(rnd);
    fronds.translate(leans[v], heights[v], 0);
    // sway is computed around the trunk axis
    chunked(group, fronds, frondMat, palmLists[v], frondDepth);
  }
  for (let v = 0; v < 2; v++) {
    const crown = cardCluster(rnd, 46, 2.3 - v * 0.5, 1.7 + v * 0.5, 2.7 + v * 0.3, 1.5);
    chunked(group, crown, leafMat, treeLists[v], leafDepth);
    const b = new Builder(1.2);
    b.lathe(0, -0.2, 0, [[0.24, 0], [0.15, 1.2], [0.1, 2.6]], 6, [0.7, 0.6, 0.5]);
    for (let k = 0; k < 4; k++) b.beam([0, 1.2, 0], [Math.cos(k * 1.6) * 1.1, 2.7, Math.sin(k * 1.6) * 1.1], 0.06, [0.7, 0.6, 0.5]);
    chunked(group, b.geometry(), treeTrunkFar, treeLists[v], treeTrunkDepth);
  }
  const tuftParts = [0, 1.05, 2.1].map((a) => {
    const g = new THREE.PlaneGeometry(1.8, 0.8);
    g.translate(0, 0.38, 0);
    g.rotateY(a);
    const n = g.attributes.normal as THREE.BufferAttribute;
    const col: number[] = [];
    for (let i = 0; i < n.count; i++) {
      n.setXYZ(i, 0, 1, 0);
      col.push(1, 1, 1);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    return g;
  });
  chunked(group, mergeGeometries(tuftParts)!, grassMat, grass);
  chunked(group, cardCluster(rnd, 12, 0.9, 0.5, 0.45, 0.85), bushMat, bushes, bushDepth);
  palmLod.addTo(group);
  treeLod.addTo(group);
  grassLod.addTo(group);

  const gardenWalls = wall.mesh(pbrMaterial(tex.mud, uniforms, {}, 1));
  group.add(gardenWalls);

  const total = palmLists.reduce((s, l) => s + l.length, 0);
  const trunks = [
    ...palmLists.flat().map((i) => ({ x: i.x, z: i.z, r: 0.32 * i.s })),
    ...treeLists.flat().map((i) => ({ x: i.x, z: i.z, r: 0.2 * i.s })),
  ];
  return { group, palmCount: total, palmLod, treeLod, grassLod, gardenWalls, trunks };
}

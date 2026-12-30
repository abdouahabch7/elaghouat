import * as THREE from "three";
import { clamp, fbm, lerp, mulberry32, ridged, smoothstep } from "./noise";
import {
  CANAL, GARDENS, KNOLLS, OUED, RIVER_HALF, RIDGES, RIDGE_AXIS, ROADS, STREETS, WALL, inPoly, lineDist, wallDist,
} from "./layout";
import type { TextureSet } from "./textures";

export function gardenMask(x: number, z: number) {
  let m = 0;
  for (const g of GARDENS) {
    const dx = (x - g.c[0]) / g.rx;
    const dz = (z - g.c[1]) / g.rz;
    const r = Math.sqrt(dx * dx + dz * dz) + fbm(x / 70, z / 70, 3) * 0.22;
    m = Math.max(m, smoothstep(1.12, 0.92, r));
  }
  if (m > 0) {
    // keep a glacis clear around the ramparts and rocks
    const inside = inPoly(x, z, WALL);
    if (inside) return 0;
    m *= smoothstep(9, 24, wallDist(x, z));
    m *= smoothstep(9, 3, ridgeShape(x, z));
    m *= smoothstep(RIVER_HALF + 2, RIVER_HALF + 14, lineDist(x, z, OUED));
  }
  return m;
}

export function ridgeShape(x: number, z: number) {
  let h = 0;
  const [ax, az] = RIDGE_AXIS;
  // domain warp for irregular outlines
  const wx = x + fbm(x / 80, z / 80, 3) * 26;
  const wz = z + fbm(x / 80 + 31, z / 80 + 7, 3) * 26;
  for (const r of RIDGES) {
    const dx = wx - r.c[0];
    const dz = wz - r.c[1];
    const t = (dx * ax + dz * az) / r.len;
    const s = dx * r.out[0] + dz * r.out[1];
    const side = smoothstep(-22, 22, s);
    const rin = Math.sqrt(t * t + (s / 105) ** 2);
    const rout = Math.sqrt(t * t + (s / 78) ** 2);
    const hin = Math.exp(-Math.pow(rin, 2.4) * 1.7);
    const hout = Math.exp(-Math.pow(rout, 5) * 1.6);
    h = Math.max(h, r.h * lerp(hin, hout, side));
  }
  for (const k of KNOLLS) {
    const dx = wx - k.c[0];
    const dz = wz - k.c[1];
    h = Math.max(h, k.h * Math.exp(-(((dx * dx + dz * dz) / (k.r * k.r)) ** 1.3) * 1.4));
  }
  return h;
}

/** Analytic height before hydraulic erosion */
export function baseHeight(x: number, z: number) {
  let h = fbm(x / 310, z / 310, 4) * 4.5 + fbm(x / 47, z / 47, 3) * 0.7;
  const d0 = Math.hypot(x, z);

  // stony dunes in the far desert
  const dune = smoothstep(650, 1400, d0);
  if (dune > 0) h += dune * (ridged(x / 420 + 3, z / 260, 4) * 16 - 4);

  // northern rock barrier (Djebel) and distant spurs of the Amour range
  if (d0 > 1500) {
    const wx = x + fbm(x / 700, z / 700, 3) * 280;
    const wz = z + fbm(x / 700 + 9, z / 700, 3) * 280;
    const north = smoothstep(1600, 2100, -wz + Math.abs(wx) * 0.08) * smoothstep(3600, 2500, -wz);
    if (north > 0) h += north * (40 + ridged(wx / 520, wz / 520, 5) * 190);
    const west = smoothstep(2900, 4600, d0) * smoothstep(-0.4, 0.5, -wx / d0 - wz / d0 * 0.4);
    if (west > 0) h += west * (ridged(wx / 900 + 4, wz / 900, 5) * 340);
    const rim = smoothstep(4700, 6800, d0);
    if (rim > 0) h += rim * ridged(wx / 800, wz / 800, 4) * 170;
  }

  const rs = ridgeShape(x, z);
  if (rs > 0.3) {
    const mask = clamp(rs / 22, 0, 1);
    const town = inPoly(x, z, WALL) ? 0.4 : 1;
    let rock = ridged(x / 38, z / 38, 4) * 8 - 2.6 + fbm(x / 9, z / 9, 3) * 1.6;
    let hr = h + rs + rock * mask * town;
    // tilted limestone strata
    const st = 3.4;
    const k = (hr + (x * 0.6 + z * 0.8) * 0.045) / st;
    const terr = (Math.floor(k) + smoothstep(0.25, 0.75, k - Math.floor(k))) * st - (x * 0.6 + z * 0.8) * 0.045;
    hr = lerp(hr, terr, mask * 0.55 * town);
    h = hr;
  } else h += rs;

  // oasis floor is flat, irrigated ground
  const gm = gardenMask(x, z);
  if (gm > 0) h = lerp(h, 0.2 + fbm(x / 90, z / 90, 2) * 0.8, gm * 0.92);

  // the great river bed encircling the oasis
  if (Math.abs(x) < 680 && Math.abs(z) < 680) {
    const od = lineDist(x, z, OUED);
    if (od < 58) {
      const bed = -6.5 + fbm(x / 25, z / 25, 4) * 1.1;
      h = lerp(h, bed, smoothstep(50 + fbm(x / 60, z / 60) * 8, 26, od));
    }
  }
  // irrigation seguia
  if (Math.abs(x) < 70 && z > -580 && z < 480) {
    const cd = lineDist(x, z, CANAL);
    if (cd < 5) h -= 1.1 * smoothstep(4.2, 1.6, cd);
  }
  return h;
}

/* ---------------- hydraulic + thermal erosion ---------------- */

const N = 512;
const EXT = 900; // grid covers [-EXT, EXT]
const CELL = (EXT * 2) / (N - 1);

export class Terrain {
  delta = new Float32Array(N * N);
  flow = new Float32Array(N * N);

  erode(droplets = 170000) {
    const map = new Float32Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) map[j * N + i] = baseHeight(-EXT + i * CELL, -EXT + j * CELL) / CELL;
    const orig = map.slice();
    const rnd = mulberry32(1852);
    const R = 2;
    const brush: [number, number, number][] = [];
    let wsum = 0;
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const w = R + 0.3 - Math.hypot(x, y);
        if (w > 0) {
          brush.push([x, y, w]);
          wsum += w;
        }
      }
    for (const b of brush) b[2] /= wsum;

    for (let d = 0; d < droplets; d++) {
      // concentrate rainfall on the rocky heights around the town
      let px = rnd() * (N - 1);
      let py = rnd() * (N - 1);
      if (d % 3 !== 0) {
        px = (N - 1) * (0.14 + rnd() * 0.72);
        py = (N - 1) * (0.33 + rnd() * 0.34);
      }
      let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
      for (let life = 0; life < 36; life++) {
        const ix = px | 0, iy = py | 0;
        if (ix < 3 || iy < 3 || ix >= N - 4 || iy >= N - 4) break;
        const fx = px - ix, fy = py - iy;
        const id = iy * N + ix;
        const h00 = map[id], h10 = map[id + 1], h01 = map[id + N], h11 = map[id + N + 1];
        const gx = (h10 - h00) * (1 - fy) + (h11 - h01) * fy;
        const gy = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
        const hOld = h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
        dx = dx * 0.08 - gx * 0.92;
        dy = dy * 0.08 - gy * 0.92;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) break;
        dx /= len;
        dy /= len;
        px += dx;
        py += dy;
        const nx = px | 0, ny = py | 0;
        if (nx < 0 || ny < 0 || nx >= N - 1 || ny >= N - 1) break;
        const gfx = px - nx, gfy = py - ny;
        const nid = ny * N + nx;
        const hNew =
          map[nid] * (1 - gfx) * (1 - gfy) + map[nid + 1] * gfx * (1 - gfy) +
          map[nid + N] * (1 - gfx) * gfy + map[nid + N + 1] * gfx * gfy;
        const dh = hNew - hOld;
        const cap = Math.max(-dh, 0.012) * speed * water * 5;
        this.flow[id] += water;
        if (sed > cap || dh > 0) {
          const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.25;
          sed -= dep;
          map[id] += dep * (1 - fx) * (1 - fy);
          map[id + 1] += dep * fx * (1 - fy);
          map[id + N] += dep * (1 - fx) * fy;
          map[id + N + 1] += dep * fx * fy;
        } else {
          const er = Math.min((cap - sed) * 0.32, -dh);
          for (const [bx, by, w] of brush) map[id + by * N + bx] -= er * w;
          sed += er;
        }
        speed = Math.sqrt(Math.max(0, speed * speed - dh * 4));
        water *= 0.975;
      }
    }
    // thermal erosion (talus slumping)
    const talus = 1.15;
    for (let it = 0; it < 4; it++) {
      for (let j = 1; j < N - 1; j++)
        for (let i = 1; i < N - 1; i++) {
          const id = j * N + i;
          for (const o of [1, -1, N, -N]) {
            const diff = map[id] - map[id + o];
            if (diff > talus) {
              const m = (diff - talus) * 0.12;
              map[id] -= m;
              map[id + o] += m;
            }
          }
        }
    }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const id = j * N + i;
        const x = -EXT + i * CELL, z = -EXT + j * CELL;
        const edge = smoothstep(EXT, EXT - 120, Math.max(Math.abs(x), Math.abs(z)));
        let dd = clamp((map[id] - orig[id]) * CELL, -5, 3) * edge;
        if (Math.abs(x) < 70 && lineDist(x, z, CANAL) < 8) dd = 0;
        if (inPoly(x, z, WALL)) dd *= 0.45;
        this.delta[id] = dd;
      }
  }

  private sample(a: Float32Array, x: number, z: number) {
    const gx = (x + EXT) / CELL, gz = (z + EXT) / CELL;
    if (gx < 0 || gz < 0 || gx >= N - 1 || gz >= N - 1) return 0;
    const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j;
    const id = j * N + i;
    return (
      a[id] * (1 - fx) * (1 - fz) + a[id + 1] * fx * (1 - fz) + a[id + N] * (1 - fx) * fz + a[id + N + 1] * fx * fz
    );
  }

  heightMesh!: Float32Array;
  private coords!: Float32Array;

  private rawHeight(x: number, z: number) {
    return baseHeight(x, z) + this.sample(this.delta, x, z);
  }

  /** Height that matches the rendered triangle mesh */
  height(x: number, z: number) {
    if (!this.heightMesh) return this.rawHeight(x, z);
    const S = SEG + 1;
    const inv = (v: number) => {
      // binary search in the warped coordinate table
      let lo = 0, hi = SEG;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (this.coords[m] <= v) lo = m;
        else hi = m;
      }
      return lo + (v - this.coords[lo]) / (this.coords[hi] - this.coords[lo]);
    };
    const gx = clamp(inv(x), 0, SEG - 0.001), gz = clamp(inv(z), 0, SEG - 0.001);
    const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j;
    const h = this.heightMesh;
    const a = h[j * S + i], b = h[j * S + i + 1], c = h[(j + 1) * S + i], d = h[(j + 1) * S + i + 1];
    return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  buildMesh(tex: TextureSet, uniforms: Record<string, THREE.IUniform>) {
    const S = SEG + 1;
    const coords = new Float32Array(S);
    for (let i = 0; i < S; i++) {
      const u = (i / SEG) * 2 - 1;
      coords[i] = Math.sign(u) * (820 * Math.abs(u) + 6700 * Math.abs(u) ** 4.2);
    }
    this.coords = coords;
    const pos = new Float32Array(S * S * 3);
    const splat = new Float32Array(S * S * 4);
    const ero = new Float32Array(S * S);
    const hm = new Float32Array(S * S);
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        const id = j * S + i;
        const x = coords[i], z = coords[j];
        const h = this.rawHeight(x, z);
        hm[id] = h;
        pos.set([x, h, z], id * 3);
        const near = Math.abs(x) < 800 && Math.abs(z) < 800;
        const rs = near ? ridgeShape(x, z) : 0;
        let packed = 0, soil = 0, bed = 0;
        if (near) {
          if (inPoly(x, z, WALL)) packed = 0.85;
          for (const s of STREETS) packed = Math.max(packed, smoothstep(s.w * 0.9, s.w * 0.35, lineDist(x, z, s.pts)));
          soil = gardenMask(x, z);
          if (soil > 0) soil *= smoothstep(2.6, 4.8, Math.min(...ROADS.map((r) => lineDist(x, z, r))));
        }
        if (Math.abs(x) < 1600 && Math.abs(z) < 1600) {
          for (const r of ROADS) packed = Math.max(packed, smoothstep(6, 2, lineDist(x, z, r) + fbm(x / 12, z / 12) * 2));
          bed = smoothstep(52, 36, lineDist(x, z, OUED));
        }
        splat.set([clamp(rs / 14, 0, 1), packed, soil, bed], id * 4);
        ero[id] = near ? this.sample(this.delta, x, z) + (this.sample(this.flow, x, z) > 25 ? -0.25 : 0) : 0;
      }
    this.heightMesh = hm;
    const idx = new Uint32Array(SEG * SEG * 6);
    let k = 0;
    for (let j = 0; j < SEG; j++)
      for (let i = 0; i < SEG; i++) {
        const a = j * S + i, b = a + 1, c = a + S, d = c + 1;
        idx[k++] = a; idx[k++] = c; idx[k++] = b;
        idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSplat", new THREE.BufferAttribute(splat, 4));
    g.setAttribute("aErosion", new THREE.BufferAttribute(ero, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, terrainMaterial(tex, uniforms));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    return mesh;
  }
}

const SEG = 640;

function terrainMaterial(tex: TextureSet, uniforms: Record<string, THREE.IUniform>) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tSand: { value: tex.sand.map }, tSandN: { value: tex.sand.normalMap },
      tRock: { value: tex.rock.map }, tRockN: { value: tex.rock.normalMap },
      tEarth: { value: tex.earth.map }, tEarthN: { value: tex.earth.normalMap },
      uPbr: uniforms.uPbr, uErosionView: uniforms.uErosionView,
    });
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aSplat; attribute float aErosion;
        varying vec4 vSplat; varying float vEro; varying vec3 vWPos; varying vec3 vWNrm;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSplat = aSplat; vEro = aErosion; vWPos = position; vWNrm = normal;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D tSand, tSandN, tRock, tRockN, tEarth, tEarthN;
        uniform float uPbr, uErosionView;
        varying vec4 vSplat; varying float vEro; varying vec3 vWPos; varying vec3 vWNrm;
        float th(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(th(i),th(i+vec2(1,0)),f.x), mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x), f.y); }
        float tf(vec2 p){ return tn(p)*0.55 + tn(p*2.7+11.)*0.3 + tn(p*7.1+5.)*0.15; }
        vec3 tri(sampler2D t, vec3 p, vec3 w, float s){
          return texture2D(t, p.zy*s).rgb*w.x + texture2D(t, p.xz*s).rgb*w.y + texture2D(t, p.xy*s).rgb*w.z; }
        vec3 triN(sampler2D t, vec3 p, vec3 n, vec3 w, float s, float k){
          vec3 a = texture2D(t, p.zy*s).xyz*2.-1.; vec3 b = texture2D(t, p.xz*s).xyz*2.-1.; vec3 c = texture2D(t, p.xy*s).xyz*2.-1.;
          vec3 na = vec3(0., a.y, a.x); vec3 nb = vec3(b.x, 0., b.y); vec3 nc = vec3(c.x, c.y, 0.);
          return (na*w.x + nb*w.y + nc*w.z) * k; }
        vec2 tg(vec2 p){ float h = tn(p); return vec2(tn(p+vec2(0.12,0.))-h, tn(p+vec2(0.,0.12))-h)/0.12; }
        // distance to the nearest edge of a cellular pattern (dried mud crust)
        float crust(vec2 p){ vec2 i=floor(p), f=fract(p); float a=8., b=8.;
          for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y));
            vec2 o=vec2(th(i+g), th(i+g+19.7)); float d=length(g+o-f); if(d<a){b=a;a=d;} else if(d<b) b=d; }
          return b-a; }
        vec3 gN; float gRough;`,
      )
      .replace(
        "#include <map_fragment>",
        `
        vec3 wn = normalize(vWNrm);
        vec3 tw = pow(abs(wn), vec3(5.)); tw /= (tw.x+tw.y+tw.z);
        float dist = length(vWPos - cameraPosition);
        float macro = tf(vWPos.xz*0.009);
        float meso = tf(vWPos.xz*0.07);
        float slope = 1.0 - wn.y;
        float rockW = smoothstep(0.045, 0.17, slope + (meso-0.5)*0.12 + vSplat.x*0.05);
        rockW = max(rockW, vSplat.x * smoothstep(0.35, 0.65, meso) * (1.0 - vSplat.y));
        rockW = max(rockW, smoothstep(35., 90., vWPos.y));

        vec3 sandC = mix(tri(tSand, vWPos, tw, 0.11), tri(tSand, vWPos, tw, 0.0137), 0.45);
        sandC *= mix(vec3(0.86,0.8,0.72), vec3(1.12,1.05,0.95), macro);
        // desert pavement: patches of dark gravel
        float reg = smoothstep(0.52, 0.72, tf(vWPos.xz*0.0045+7.));
        sandC = mix(sandC, sandC*vec3(0.66,0.6,0.55), reg*(0.5+0.5*step(0.5,tn(vWPos.xz*1.7))));
        vec3 rockC = mix(tri(tRock, vWPos, tw, 0.085), tri(tRock, vWPos, tw, 0.017), 0.4);
        float strata = tn(vec2((vWPos.y + (vWPos.x*0.6+vWPos.z*0.8)*0.045)*0.75, 3.));
        rockC *= (0.72 + 0.5*strata) * vec3(0.7, 0.67, 0.68);
        rockC *= mix(vec3(0.82,0.76,0.72), vec3(1.15,1.06,0.95), macro);
        vec3 earthC = tri(tEarth, vWPos, tw, 0.16) * (0.88 + 0.24*meso);
        vec3 soilC = tri(tEarth, vWPos, tw, 0.13) * vec3(0.52,0.45,0.34);
        float veg = smoothstep(0.42, 0.66, tf(vWPos.xz*0.11)) * smoothstep(0.35,0.6,tn(vWPos.xz*0.045));
        soilC = mix(soilC, vec3(0.055,0.095,0.022)*(0.6+0.9*tn(vWPos.xz*1.3)), veg);

        vec3 col = mix(sandC, rockC, rockW);
        col = mix(col, earthC, vSplat.y * (1.0 - rockW*0.55));
        col = mix(col, soilC, vSplat.z);
        vec3 bedC = tri(tSand, vWPos, tw, 0.07)*vec3(1.08,1.04,0.98) * (0.8+0.35*tf(vWPos.xz*0.3));
        float wet = vSplat.w * smoothstep(-1.5, -2.6, vWPos.y);
        col = mix(col, bedC, vSplat.w);
        col *= 1.0 - wet*0.5;
        // erosion: gullies darkened, sediment fans lightened
        col *= 1.0 + clamp(vEro, -1.5, 0.0)*0.14;
        col = mix(col, sandC*1.08, clamp(vEro*0.6, 0.0, 0.6)*(1.0-vSplat.y));

        gRough = mix(0.96, 0.84, rockW) - wet*0.55;
        float nk = 1.0 - smoothstep(150., 900., dist)*0.7;
        vec3 n1 = triN(tSandN, vWPos, wn, tw, 0.11, mix(0.28, 0.7, smoothstep(8.0, 60.0, dist)));
        vec3 n2 = triN(tRockN, vWPos, wn, tw, 0.085, 1.5) + triN(tRockN, vWPos, wn, tw, 0.017, 1.1);
        vec3 n3 = triN(tEarthN, vWPos, wn, tw, 0.16, 0.8);
        vec3 nn = mix(n1, n2, rockW); nn = mix(nn, n3, vSplat.y*(1.0-rockW*0.5));
        gN = normalize(wn + nn*nk*uPbr);

        /* ---- what the sand looks like underfoot ---- */
        float nearW = (1.0 - smoothstep(14.0, 55.0, dist)) * uPbr;
        if (nearW > 0.0) {
          vec2 P = vWPos.xz;
          float loose = (1.0 - rockW) * (1.0 - vSplat.y) * (1.0 - vSplat.z);
          float hard = vSplat.y * (1.0 - rockW);
          vec2 bump = vec2(0.0);
          // wind ripples with a steep lee face, broken into drifting patches
          vec2 rd = normalize(vec2(0.45, 1.0));
          float ph = dot(P, rd)*19.0 + (tn(P*0.8)-0.5)*9.0 + (tn(P*2.6)-0.5)*2.2;
          float wav = ph + 0.55*sin(ph);
          float patchy = smoothstep(0.3, 0.62, tn(P*0.16+3.0));
          float rf = (1.0 - smoothstep(7.0, 30.0, dist)) * patchy * (loose + hard*0.12);
          bump += rd * cos(wav) * (1.0 + 0.55*cos(ph)) * 0.36 * rf;
          col *= 1.0 + sin(wav)*0.11*rf;
          // hollows, scuffs and footfall unevenness
          bump += tg(P*2.3) * 0.035 + tg(P*8.7) * 0.022;
          // individual grains and grit
          vec2 G = mod(P, 61.0);
          float gf = 1.0 - smoothstep(3.0, 16.0, dist);
          float g1 = tn(G*70.0), g2 = tn(G*27.0+9.0);
          col *= 1.0 + ((g1-0.5)*0.34 + (g2-0.5)*0.2) * gf;
          col *= 1.0 - smoothstep(0.78, 0.9, g2) * 0.16 * gf;
          col += smoothstep(0.82, 0.9, tn(G*47.0+31.0)) * vec3(0.14,0.11,0.07) * gf * loose;
          bump += (tg(G*31.0)*0.012 + tg(G*71.0)*0.004) * gf;
          // cracked crust on trodden earth and in dry patches
          float cz = max(hard*0.55, loose*(1.0-patchy)) * smoothstep(0.5, 0.68, tn(P*0.31+11.0)) * gf;
          cz *= 0.4;
          if (cz > 0.01) {
            float c = crust(G*5.5 + vec2(tn(G*5.0), tn(G*5.0+5.0))*0.25);
            col *= 1.0 - (1.0-smoothstep(0.01, 0.05, c))*0.34*cz;
            col *= 1.0 + smoothstep(0.08, 0.3, c)*0.07*cz;
          }
          // irrigation furrows in the orchard soil
          if (vSplat.z > 0.01) {
            vec2 fd = vec2(0.8, 0.6);
            float fp = dot(P, fd)*8.5 + tn(P*1.3)*1.6;
            bump += fd * cos(fp) * 0.3 * vSplat.z;
            col *= 1.0 + sin(fp)*0.14*vSplat.z;
          }
          gN = normalize(gN + vec3(-bump.x, 0.0, -bump.y) * nearW);
        }
        col = mix(mix(vec3(0.42,0.31,0.19), vec3(0.25,0.2,0.16), rockW), col, uPbr);

        if (uErosionView > 0.5) {
          vec3 e = mix(vec3(0.35), vec3(0.9,0.12,0.03), clamp(-vEro*0.3,0.,1.));
          col = mix(e, vec3(0.02,0.35,0.9), clamp(vEro*0.8,0.,1.));
        }
        diffuseColor.rgb = col;
        `,
      )
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(1.0, gRough, uPbr);`)
      .replace("#include <normal_fragment_maps>", `normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);`);
  };
  return mat;
}

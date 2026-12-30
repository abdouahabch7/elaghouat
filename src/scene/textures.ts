import * as THREE from "three";
import { clamp, mulberry32, smoothstep, tfbm } from "./noise";

export interface PBR {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}
export type TextureSet = Record<"mud" | "earth" | "sand" | "rock" | "wood" | "lime" | "cloth", PBR>;

type Sample = { h: number; c: [number, number, number]; r: number };

function tex(data: Uint8Array, size: number, srgb: boolean) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function make(size: number, strength: number, fn: (u: number, v: number) => Sample): PBR {
  const H = new Float32Array(size * size);
  const col = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const nrm = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const s = fn(x / size, y / size);
      H[i] = s.h;
      col.set([clamp(s.c[0], 0, 255), clamp(s.c[1], 0, 255), clamp(s.c[2], 0, 255), 255], i * 4);
      const r = clamp(s.r * 255, 0, 255);
      rough.set([r, r, r, 255], i * 4);
    }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (H[y * size + ((x + 1) % size)] - H[y * size + ((x - 1 + size) % size)]) * strength;
      const dy = (H[((y + 1) % size) * size + x] - H[((y - 1 + size) % size) * size + x]) * strength;
      const l = Math.hypot(dx, dy, 1);
      nrm.set([(-dx / l) * 127.5 + 127.5, (-dy / l) * 127.5 + 127.5, (1 / l) * 127.5 + 127.5, 255], i * 4);
    }
  return { map: tex(col, size, true), normalMap: tex(nrm, size, false), roughnessMap: tex(rough, size, false) };
}

const rgb = (r: number, g: number, b: number, k = 1): [number, number, number] => [r * k, g * k, b * k];

export function createTextures(): TextureSet {
  const rnd = mulberry32(7);
  const S = 512;

  // Sun-dried mud brick with eroded mud render (texture covers ~3 m)
  const brickTone = Array.from({ length: 2048 }, () => rnd());
  const mud = make(S, 5, (u, v) => {
    const warp = tfbm(u, v, 8, 4, 3) - 0.5;
    const rows = 34;
    const vv = v * rows + warp * 0.55;
    const row = Math.floor(vv);
    const uu = u * 14 + (row % 2) * 0.5 + warp * 0.35;
    const bx = uu - Math.floor(uu);
    const by = vv - row;
    const mortar = 1 - smoothstep(0.03, 0.12, Math.min(bx, 1 - bx) * 0.55) * smoothstep(0.05, 0.2, Math.min(by, 1 - by));
    const tone = brickTone[(((row % rows) + rows) % rows) * 14 + ((Math.floor(uu) % 14) + 14) % 14];
    const plaster = smoothstep(0.4, 0.58, tfbm(u, v, 5, 5, 11));
    const grain = tfbm(u, v, 64, 3, 5);
    const stain = tfbm(u * 1, v, 3, 4, 21);
    const straw = tfbm(u, v, 128, 2, 9) > 0.7 ? 1 : 0;
    const brickH = (1 - mortar) * (0.6 + tone * 0.25) + grain * 0.22;
    const plasterH = 0.95 + tfbm(u, v, 24, 4, 13) * 0.35;
    const k = 0.83 + grain * 0.34 + (stain - 0.5) * 0.2;
    const bc = mortar > 0.5 ? rgb(166, 129, 93, k) : rgb(166 + tone * 28, 124 + tone * 22, 87 + tone * 14, k);
    const pc = rgb(183, 142, 102, k);
    const c: [number, number, number] = [
      bc[0] + (pc[0] - bc[0]) * plaster + straw * 22,
      bc[1] + (pc[1] - bc[1]) * plaster + straw * 17,
      bc[2] + (pc[2] - bc[2]) * plaster + straw * 8,
    ];
    return { h: brickH + (plasterH - brickH) * plaster, c, r: 0.88 + grain * 0.12 };
  });

  const earth = make(S, 4, (u, v) => {
    const a = tfbm(u, v, 6, 5, 31);
    const g = tfbm(u, v, 96, 2, 33);
    const crack = 1 - smoothstep(0.0, 0.025, Math.abs(tfbm(u, v, 9, 4, 35) - 0.5));
    const peb = smoothstep(0.7, 0.78, tfbm(u, v, 40, 2, 37));
    const k = 0.74 + a * 0.42 + (g - 0.5) * 0.3 - crack * 0.14 + peb * 0.12;
    return { h: a * 1.2 + g * 0.25 + peb * 0.5 - crack * 0.3, c: rgb(178, 140, 102, k), r: 0.95 };
  });

  const sand = make(S, 3.5, (u, v) => {
    const w = tfbm(u, v, 4, 4, 41);
    const ripple = Math.pow(0.5 + 0.5 * Math.sin((v * 34 + u * 6 + w * 9) * Math.PI * 2), 2);
    const g = tfbm(u, v, 128, 2, 43);
    const peb = smoothstep(0.73, 0.8, tfbm(u, v, 48, 2, 45));
    const a = tfbm(u, v, 8, 4, 47);
    const k = 0.84 + a * 0.3 + (g - 0.5) * 0.28 - peb * 0.32;
    return { h: ripple * 0.35 * smoothstep(0.4, 0.6, a) + g * 0.3 + peb * 0.9, c: rgb(204, 164, 114, k), r: 0.93 };
  });

  const rock = make(S, 6, (u, v) => {
    const w = tfbm(u, v, 4, 4, 51) - 0.5;
    const layer = tfbm(u * 0.001, v + w * 0.12, 24, 2, 53);
    const cr = Math.abs(tfbm(u + w * 0.2, v, 7, 5, 55) - 0.5);
    const crack = 1 - smoothstep(0.0, 0.035, cr);
    const g = tfbm(u, v, 80, 3, 57);
    const facet = tfbm(u, v, 12, 4, 59);
    const h = layer * 1.4 + facet * 1.6 + g * 0.3 - crack * 0.6;
    const k = 0.62 + facet * 0.62 + (g - 0.5) * 0.4 - crack * 0.25 + (layer - 0.5) * 0.3;
    const patina = smoothstep(0.55, 0.7, tfbm(u, v, 5, 5, 61));
    return { h, c: rgb(166 - patina * 40, 128 - patina * 36, 96 - patina * 28, k), r: 0.82 + g * 0.15 };
  });

  const wood = make(256, 4, (u, v) => {
    const plank = Math.floor(u * 6);
    const fx = u * 6 - plank;
    const gap = smoothstep(0.0, 0.07, Math.min(fx, 1 - fx));
    const grain = tfbm(u * 1, v * 0.12, 48, 4, 71 + plank);
    const g2 = tfbm(u, v, 64, 2, 73);
    const nail = Math.hypot(fx - 0.5, ((v * 4) % 1) - 0.5) < 0.09 ? 1 : 0;
    const k = (0.5 + grain * 0.95 + (g2 - 0.5) * 0.25) * (0.4 + 0.6 * gap) * (nail ? 0.45 : 1);
    return { h: gap * 0.8 + grain * 0.7 + nail * 0.6, c: rgb(128, 92, 62, k), r: nail ? 0.5 : 0.8 };
  });

  const lime = make(256, 3, (u, v) => {
    const a = tfbm(u, v, 5, 5, 81);
    const g = tfbm(u, v, 48, 3, 83);
    const peel = smoothstep(0.66, 0.74, tfbm(u, v, 6, 5, 85));
    const k = 0.9 + a * 0.18 + (g - 0.5) * 0.1;
    const c = peel > 0.5 ? rgb(206, 186, 154, k) : rgb(232, 221, 198, k);
    return { h: a + g * 0.3 - peel * 0.4, c, r: 0.8 };
  });

  const cloth = make(256, 2, (u, v) => {
    const weave = (Math.sin(u * 256 * Math.PI) * Math.sin(v * 256 * Math.PI) + 1) / 2;
    const a = tfbm(u, v, 6, 4, 91);
    const stripe = Math.floor(v * 16) % 4 === 0 ? 0.6 : 1;
    const k = (0.82 + a * 0.3 + weave * 0.1) * stripe;
    return { h: weave * 0.3 + a, c: rgb(235, 228, 214, k), r: 0.95 };
  });

  return { mud, earth, sand, rock, wood, lime, cloth };
}

/* ---------- alpha-cut foliage textures drawn on canvas ---------- */

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function frondTexture() {
  const rnd = mulberry32(12);
  return canvasTex(256, 512, (g) => {
    g.lineCap = "round";
    for (let i = 0; i < 70; i++) {
      const y = 500 - i * 6.8;
      for (const s of [-1, 1]) {
        const len = 122 * Math.sin(Math.min(1, (i + 6) / 76) * Math.PI * 0.86) + 16;
        const tipX = 128 + s * len * (0.86 + rnd() * 0.14);
        const tipY = y - len * (0.55 + rnd() * 0.25);
        const gr = 92 + rnd() * 45;
        g.fillStyle = `rgb(${gr * (0.68 + rnd() * 0.25)},${gr + 14},${gr * 0.46})`;
        g.beginPath();
        g.moveTo(128, y + 5);
        g.quadraticCurveTo(128 + s * len * 0.5, y - len * 0.14, tipX, tipY);
        g.quadraticCurveTo(128 + s * len * 0.38, y - len * 0.36, 128, y - 4);
        g.fill();
      }
    }
    g.strokeStyle = "#a89a55";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(128, 512);
    g.lineTo(128, 20);
    g.stroke();
  });
}

export function leafTexture() {
  const rnd = mulberry32(99);
  return canvasTex(256, 256, (g) => {
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 112;
      const gr = 80 + rnd() * 80;
      g.fillStyle = `rgb(${gr * (0.55 + rnd() * 0.3)},${gr},${gr * 0.34})`;
      g.save();
      g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      g.rotate(rnd() * 6.3);
      g.beginPath();
      g.ellipse(0, 0, 13, 6.5, 0, 0, 6.3);
      g.fill();
      g.restore();
    }
  });
}

export function grassTexture() {
  const rnd = mulberry32(44);
  return canvasTex(256, 128, (g) => {
    for (let i = 0; i < 110; i++) {
      const x = 128 + (rnd() - 0.5) * (rnd() + 0.3) * 150;
      const gr = 90 + rnd() * 90;
      const w = 1.5 + rnd() * 2.5;
      const tx = x + (x - 128) * 0.5 + (rnd() - 0.5) * 50;
      const ty = 6 + rnd() * 90 + Math.abs(x - 128) * 0.25;
      g.fillStyle = `rgb(${gr * (0.65 + rnd() * 0.3)},${gr},${gr * 0.34})`;
      g.beginPath();
      g.moveTo(x - w, 128);
      g.quadraticCurveTo(x - w * 0.5, (128 + ty) / 2 - 10, tx, ty);
      g.quadraticCurveTo(x + w, (128 + ty) / 2, x + w, 128);
      g.fill();
    }
  });
}

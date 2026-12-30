/**
 * 2D walk-collision grid, rasterised straight from the rendered geometry:
 * any triangle crossing the body band (knee to head) blocks the cell below it.
 */
import type * as THREE from "three";

const CELL = 0.3;
const X0 = -640, Z0 = -640, X1 = 640, Z1 = 620;
const W = Math.ceil((X1 - X0) / CELL);
const D = Math.ceil((Z1 - Z0) / CELL);

export class Collision {
  private grid = new Uint8Array(W * D);

  constructor(private height: (x: number, z: number) => number) {}

  private set(x: number, z: number) {
    const i = ((x - X0) / CELL) | 0, j = ((z - Z0) / CELL) | 0;
    if (i >= 0 && j >= 0 && i < W && j < D) this.grid[j * W + i] = 1;
  }

  circle(x: number, z: number, r: number) {
    for (let a = -r; a <= r; a += CELL * 0.7)
      for (let b = -r; b <= r; b += CELL * 0.7) if (a * a + b * b <= r * r) this.set(x + a, z + b);
    this.set(x, z);
  }

  addGeometry(geo: THREE.BufferGeometry) {
    const p = geo.attributes.position.array as Float32Array;
    const index = geo.index?.array;
    const n = index ? index.length : p.length / 3;
    for (let t = 0; t < n; t += 3) {
      const a = (index ? index[t] : t) * 3, b = (index ? index[t + 1] : t + 1) * 3, c = (index ? index[t + 2] : t + 2) * 3;
      const ax = p[a], ay = p[a + 1], az = p[a + 2];
      if (ax < X0 || ax > X1 || az < Z0 || az > Z1) continue;
      const bx = p[b] - ax, by = p[b + 1] - ay, bz = p[b + 2] - az;
      const cx = p[c] - ax, cy = p[c + 1] - ay, cz = p[c + 2] - az;
      const g = this.height(ax + (bx + cx) / 3, az + (bz + cz) / 3);
      const lo = ay + Math.min(0, by, cy), hi = ay + Math.max(0, by, cy);
      if (hi < g - 1.5 || lo > g + 4) continue;
      const len = Math.max(Math.hypot(bx, by, bz), Math.hypot(cx, cy, cz), Math.hypot(cx - bx, cy - by, cz - bz));
      const s = Math.max(1, Math.ceil(len / 0.26));
      for (let i = 0; i <= s; i++)
        for (let j = 0; j <= s - i; j++) {
          const u = i / s, v = j / s;
          const x = ax + bx * u + cx * v, y = ay + by * u + cy * v, z = az + bz * u + cz * v;
          const h = y - this.height(x, z);
          if (h > 0.55 && h < 1.75) this.set(x, z);
        }
    }
  }

  blocked(x: number, z: number) {
    const i = ((x - X0) / CELL) | 0, j = ((z - Z0) / CELL) | 0;
    return i >= 0 && j >= 0 && i < W && j < D && this.grid[j * W + i] === 1;
  }

  /** Is there room for a walker of radius r at this spot? */
  free(x: number, z: number, r = 0.28) {
    if (this.blocked(x, z)) return false;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (this.blocked(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false;
    }
    return true;
  }
}

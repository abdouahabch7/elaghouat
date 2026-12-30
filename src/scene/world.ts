/** What the visitor can stand on and what stops them: terrain, houses, ramparts and the river. */
import type { Collision } from "./collision";
import { STAIR_W, stairHeight, stairOf, toLocal, type Box, type House } from "./houses";
import { OUED, RIVER_Y, acrossRiver, lineDist } from "./layout";

/** highest step that can be climbed without jumping */
const STEP = 0.55;
const CELL = 8;

const rectDist = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

export class World {
  private cells = new Map<number, House[]>();

  constructor(
    private height: (x: number, z: number) => number,
    private collision: Collision,
    houses: House[],
  ) {
    for (const h of houses) {
      const r = Math.hypot(h.w, h.d) / 2 + h.stepLen + 0.6;
      for (let i = Math.floor((h.x - r) / CELL); i <= Math.floor((h.x + r) / CELL); i++)
        for (let j = Math.floor((h.z - r) / CELL); j <= Math.floor((h.z + r) / CELL); j++) {
          const k = i * 10000 + j;
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(h);
        }
    }
  }

  private near(x: number, z: number) {
    return this.cells.get(Math.floor(x / CELL) * 10000 + Math.floor(z / CELL));
  }

  /** the house whose walls surround this point */
  houseAt(x: number, z: number): House | undefined {
    for (const h of this.near(x, z) ?? []) {
      const [lx, lz] = toLocal(h, x, z);
      if (Math.abs(lx) <= h.w / 2 && Math.abs(lz) <= h.d / 2) return h;
    }
  }

  /** height of the surface under someone whose feet are currently at `feet`; null inside solid masonry */
  ground(x: number, z: number, feet: number): number | null {
    let g = this.height(x, z);
    for (const h of this.near(x, z) ?? []) {
      const [lx, lz] = toLocal(h, x, z);
      if (Math.abs(lx) <= h.w / 2 && Math.abs(lz) <= h.d / 2) {
        const s = stairOf(h);
        if (lx >= s.x0 && lx <= s.x0 + STAIR_W && lz >= s.zt && lz <= s.zb) {
          const y = stairHeight(h, lz);
          return y - feet > 0.75 ? null : y;
        }
        const court = h.court && lx > h.court.x0 && lx < h.court.x1 && lz > h.court.z0 && lz < h.court.z1;
        return !court && h.roofY <= feet + STEP ? h.roofY : h.floor;
      }
      const o = lz - h.d / 2;
      if (o > 0 && o <= h.stepLen && Math.abs(lx - h.doorX) < 0.75) {
        const y = h.floor - (h.drop * o) / h.stepLen;
        if (y <= feet + STEP) g = Math.max(g, y);
      }
    }
    return g;
  }

  private blocked(x: number, z: number, feet: number, r: number) {
    for (const h of this.near(x, z) ?? []) {
      const [lx, lz] = toLocal(h, x, z);
      if (Math.abs(lx) > h.w / 2 + 1 || Math.abs(lz) > h.d / 2 + 1) continue;
      const hit = (b: Box) => feet + 0.45 < b.y1 && feet + 1.65 > b.y0 && rectDist(lx, lz, b.x0, b.x1, b.z0, b.z1) < r;
      if (h.boxes.some(hit) || h.furniture.some(hit)) return true;
      // flanks of the stair are solid
      const s = stairOf(h);
      if (rectDist(lx, lz, s.x0, s.x1, s.zt, s.zb) < r && feet > h.floor - 0.6 && stairHeight(h, lz) - feet > 0.75) return true;
    }
    // ramparts, monuments, garden walls and tree trunks, at street level only
    return feet - this.height(x, z) < 1.4 && !this.collision.free(x, z, r);
  }

  /** Try to walk from (x,z,feet) to (nx,nz). Returns the new foot height, or null if something is in the way. */
  step(x: number, z: number, feet: number, nx: number, nz: number): number | null {
    const d = Math.hypot(nx - x, nz - z);
    if (d < 1e-5) return feet;
    const g = this.ground(nx, nz, feet);
    if (g === null || g - feet > STEP) return null;
    // too steep to scramble up bare rock
    const t = this.height(x, z);
    if (Math.abs(feet - t) < 0.15 && !this.houseAt(nx, nz)) {
      const ux = (nx - x) / d, uz = (nz - z) / d;
      if (this.height(x + ux * 0.6, z + uz * 0.6) - t > 0.75) return null;
    }
    // the river: stop at the water's edge, and never cross its channel
    if (acrossRiver(nx, nz) && !acrossRiver(x, z)) return null;
    if (g < RIVER_Y + 0.2 && g < feet && lineDist(nx, nz, OUED) < 75) return null;
    if (this.blocked(nx, nz, g, 0.27) && !this.blocked(x, z, feet, 0.27)) return null;
    return g;
  }
}

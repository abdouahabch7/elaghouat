/**
 * Plan of El-Aghouat (Laghouat) on the eve of the French siege, late 1852.
 * Units are metres. +x = East, -z = North.
 * Reconstructed from period descriptions (du Barail, Cler, Mangin, Fromentin).
 */
export type P = [number, number];

export const RIDGE_AXIS: P = [0.6, 0.8]; // NW -> SE

export const RIDGES = [
  // c: centre, h: height, out: outward (steep) normal
  { c: [-170, 35] as P, h: 36, out: [-0.8, 0.6] as P, len: 165 },
  { c: [170, -35] as P, h: 42, out: [0.8, -0.6] as P, len: 160 },
];

export const KNOLLS = [
  { c: [-345, 5] as P, h: 15, r: 48 },
  { c: [-445, 75] as P, h: 10, r: 42 },
  { c: [-525, 35] as P, h: 7, r: 38 },
  { c: [-335, -75] as P, h: 17, r: 34 }, // marabout of Sidi el-Hadj Aïssa
];

export const MARABOUT: P = [-335, -75];

export const WALL: P[] = [
  [0, -120], [55, -150], [95, -178], [160, -165], [222, -95], [262, -5], [285, 80], [255, 125],
  [190, 128], [110, 120], [55, 128], [0, 125], [-55, 150], [-95, 178], [-160, 165], [-222, 95],
  [-262, 5], [-285, -80], [-255, -125], [-190, -128], [-110, -120], [-55, -130],
];

export const GATES = [
  { p: [0, -120] as P, name: "Bab el-Nord" },
  { p: [0, 125] as P, name: "Bab el-Sud" },
  { p: [255, 125] as P, name: "Bab el-Chergui" },
  { p: [-255, -125] as P, name: "Bab el-Gharbi" },
];

export const SUMMIT_TOWERS = [
  { p: [-176, 36] as P, spur: [-262, 5] as P, name: "Bordj el-Gharbi" },
  { p: [176, -38] as P, spur: [262, -5] as P, name: "Bordj Abdallah" },
];

export const WALL_TOWERS: P[] = [
  [95, -178], [222, -95], [285, 80], [110, 120], [-95, 178], [-222, 95], [-285, -80], [-110, -120],
];

export const SQUARE = { c: [0, 2] as P, rx: 34, rz: 30 };
export const CASBAH = { c: [-112, 108] as P, w: 56, d: 46, rot: 0.25 };
export const MOSQUES = [
  { c: [-78, -28] as P, rot: 0.6, name: "Mosque of the Ouled Serghine" },
  { c: [82, 30] as P, rot: 0.6, name: "Mosque of the Ahlaf" },
];

export const STREETS: { pts: P[]; w: number }[] = [
  { pts: [[0, -120], [6, -75], [-3, -30], [0, 2], [5, 45], [-4, 85], [0, 125]], w: 7 },
  { pts: [[-255, -125], [-190, -92], [-120, -68], [-60, -20], [0, 2], [60, 8], [125, 55], [190, 90], [255, 125]], w: 5 },
  { pts: [[-222, 85], [-190, 60], [-135, 40], [-100, 0], [-80, -55], [-55, -100]], w: 3.4 },
  { pts: [[222, -85], [185, -65], [140, -20], [100, -5], [75, -55], [55, -110]], w: 3.4 },
  { pts: [[-230, -60], [-175, -30], [-150, 0], [-165, 35]], w: 3 },
  { pts: [[230, 60], [190, 35], [165, 5], [176, -38]], w: 3 },
  { pts: [[-112, 80], [-60, 60], [-20, 30]], w: 4 },
  { pts: [[40, 115], [55, 70], [30, 25]], w: 3 },
  { pts: [[110, -150], [105, -100], [75, -55], [20, -15]], w: 3 },
  { pts: [[-160, 145], [-175, 110], [-190, 60]], w: 3 },
];

export const OUED: P[] = [
  [-1500, -760], [-900, -650], [-450, -560], [-40, -575], [330, -480], [500, -250], [560, 60], [740, 340], [1150, 640], [1600, 800],
];

export const CANAL: P[] = [
  [40, -568], [30, -430], [2, -330], [12, -230], [-8, -150], [-14, -110], [-18, -55], [-30, 0], [-16, 48], [-12, 110], [8, 170], [-6, 280], [10, 370], [0, 470],
];

export const ROADS: P[][] = [
  [[0, -120], [30, -210], [52, -330], [70, -470], [95, -640], [140, -1100]],
  [[0, 125], [24, 210], [30, 330], [55, 460], [90, 900]],
  [[-255, -125], [-330, -150], [-500, -140], [-900, -60], [-1500, 40]],
  [[255, 125], [340, 160], [460, 150], [620, 120], [1200, 60]],
];

export const GARDENS = [
  { c: [10, -325] as P, rx: 370, rz: 190 },
  { c: [20, 300] as P, rx: 290, rz: 160 },
];

export function segDist(px: number, pz: number, a: P, b: P) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = dx * dx + dz * dz || 1;
  let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / l;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = a[0] + dx * t - px;
  const z = a[1] + dz * t - pz;
  return Math.sqrt(x * x + z * z);
}

export function lineDist(px: number, pz: number, line: P[]) {
  let m = 1e9;
  for (let i = 0; i < line.length - 1; i++) m = Math.min(m, segDist(px, pz, line[i], line[i + 1]));
  return m;
}

export function inPoly(px: number, pz: number, poly: P[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export const wallDist = (px: number, pz: number) => lineDist(px, pz, [...WALL, WALL[0]]);

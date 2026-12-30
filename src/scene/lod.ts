/**
 * Distance level-of-detail for instanced plants. Detailed copies are packed around the
 * camera; the cheap far meshes collapse the same instances in the vertex shader.
 */
import * as THREE from "three";

export interface Inst { x: number; y: number; z: number; s: number; r: number; tint: number }

const CS = 32;

export class LodSet {
  uniforms = { uLodC: { value: new THREE.Vector2(1e6, 1e6) }, uLodR: { value: 0 } };
  private cells = new Map<string, number[]>();
  private meshes: THREE.InstancedMesh[] = [];
  private at = new THREE.Vector3(1e6, 0, 0);
  private lastR = -1;

  /** `near` lists one or more parts per variant */
  private items: { i: Inst; v: number }[] = [];

  constructor(
    lists: Inst[][],
    private near: { geo: THREE.BufferGeometry; mat: THREE.Material; depth?: THREE.Material }[][],
    private capacity: number,
  ) {
    lists.forEach((l, v) => {
      for (const i of l) {
        const k = `${Math.floor(i.x / CS)},${Math.floor(i.z / CS)}`;
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k)!.push(this.items.length);
        this.items.push({ i, v });
      }
    });
  }

  addTo(group: THREE.Group) {
    for (const parts of this.near)
      for (const p of parts) {
        const m = new THREE.InstancedMesh(p.geo, p.mat, this.capacity);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = true;
        m.receiveShadow = true;
        if (p.depth) m.customDepthMaterial = p.depth;
        this.meshes.push(m);
        group.add(m);
      }
  }

  /** Patch a far material so that instances handled by the near set disappear */
  cull<T extends THREE.Material>(mat: T): T {
    const prev = mat.onBeforeCompile.bind(mat);
    const prevKey = mat.customProgramCacheKey.bind(mat);
    const u = this.uniforms;
    mat.onBeforeCompile = (sh, r) => {
      prev(sh, r);
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform vec2 uLodC; uniform float uLodR;")
        .replace("#include <project_vertex>", `
          #ifdef USE_INSTANCING
            if (distance(instanceMatrix[3].xz, uLodC) < uLodR) transformed = vec3(0.0);
          #endif
          #include <project_vertex>`);
    };
    mat.customProgramCacheKey = () => prevKey() + "-lodcull";
    return mat;
  }

  /** Returns true when the near set was rebuilt */
  update(cam: THREE.Vector3, radius: number) {
    if (radius === this.lastR && Math.hypot(cam.x - this.at.x, cam.z - this.at.z) < 5) return false;
    this.lastR = radius;
    this.at.copy(cam);
    const found: { id: number; d: number }[] = [];
    if (radius > 0) {
      const n = Math.ceil(radius / CS);
      const ci = Math.floor(cam.x / CS), cj = Math.floor(cam.z / CS);
      for (let i = ci - n; i <= ci + n; i++)
        for (let j = cj - n; j <= cj + n; j++)
          for (const id of this.cells.get(`${i},${j}`) ?? []) {
            const t = this.items[id].i;
            const d = Math.hypot(t.x - cam.x, t.z - cam.z);
            if (d < radius) found.push({ id, d });
          }
    }
    // never cull a far instance that the near buffer cannot hold
    let r = radius;
    if (found.length > this.capacity) {
      found.sort((a, b) => a.d - b.d);
      r = found[this.capacity].d;
      found.length = 0 + found.findIndex((f) => f.d >= r);
    }
    this.uniforms.uLodC.value.set(cam.x, cam.z);
    this.uniforms.uLodR.value = r;

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    let mesh = 0;
    this.near.forEach((parts, v) => {
      let n = 0;
      for (const f of found) {
        const { i, v: iv } = this.items[f.id];
        if (iv !== v) continue;
        q.setFromAxisAngle(up, i.r);
        m.compose(p.set(i.x, i.y, i.z), q, s.setScalar(i.s));
        c.setRGB(i.tint, i.tint, i.tint * 0.95);
        for (let k = 0; k < parts.length; k++) {
          this.meshes[mesh + k].setMatrixAt(n, m);
          this.meshes[mesh + k].setColorAt(n, c);
        }
        n++;
      }
      for (let k = 0; k < parts.length; k++) {
        const im = this.meshes[mesh + k];
        im.count = n;
        im.instanceMatrix.needsUpdate = true;
        im.instanceColor!.needsUpdate = true;
      }
      mesh += parts.length;
    });
    return true;
  }
}

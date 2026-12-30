import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Sky, SUN_E, sunDirection, sunTransmittance } from "./atmosphere";
import { createTextures } from "./textures";
import { Terrain } from "./terrain";
import { buildTown } from "./town";
import { buildVegetation } from "./vegetation";
import { buildLife, buildWater } from "./life";
import { CANAL, OUED, RIVER_Y } from "./layout";
import { Post } from "./post";
import { Collision } from "./collision";
import { GroundDetail } from "./ground";
import { Walker } from "./walker";
import { World } from "./world";
import { Interiors } from "./interiors";
import { toWorld, type House } from "./houses";
import type { LodSet } from "./lod";

export interface Settings {
  hour: number;
  clouds: number;
  haze: number;
  motionBlur: number;
  exposure: number;
  look: number;
  grading: boolean;
  pbr: boolean;
  erosionView: boolean;
  ao: boolean;
  quality: number; // 0 performance, 1 balanced, 2 ultra
}

export const DEFAULTS: Settings = {
  hour: 16.25, clouds: 0.46, haze: 1, motionBlur: 0.5, exposure: 1, look: 0,
  grading: true, pbr: true, erosionView: false, ao: true, quality: 1,
};

type View = { name: string; pos: [number, number, number]; target: [number, number, number]; note: string };

export const VIEWS: View[] = [
  { name: "Fromentin's arrival", pos: [400, 80, 350], target: [20, 12, -15], note: "The ksar seen from the south-east across the palm gardens" },
  { name: "Bird's-eye plan", pos: [10, 720, 420], target: [0, 0, -30], note: "Two rocky hills, the saddle square, gardens north and south" },
  { name: "Upon the ramparts", pos: [-296, 62, 90], target: [-80, 14, -30], note: "Terraced houses of the western quarter below Bordj el-Gharbi" },
  { name: "North gate", pos: [22, 7, -185], target: [-2, 8, -105], note: "Caravan road and Bab el-Nord" },
  { name: "Market square", pos: [13, 8, 23], target: [-22, 3, -12], note: "Stalls, well and palms between the two quarters" },
  { name: "Gardens & seguia", pos: [6, 4.5, -285], target: [-4, 7, -120], note: "Walled orchards watered by the canal from the Oued M'zi" },
  { name: "Sidi el-Hadj Aïssa", pos: [-398, 34, -108], target: [-230, 18, -30], note: "The founder's white qoubba facing the western walls" },
  { name: "The great river", pos: [-720, 95, 330], target: [-420, 0, 60], note: "The Oued M'zi encircles the oasis: a natural rampart no traveller on foot can cross" },
  { name: "Casbah of Ben Salem", pos: [-20, 58, 195], target: [-118, 14, 96], note: "Dar Sfah, the khalifa's citadel" },
];

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(46, 1, 1, 26000);
  controls: OrbitControls;
  settings: Settings = { ...DEFAULTS };
  stats = { houses: 0, palms: 0, fps: 0 };
  onFrame?: (e: Engine) => void;
  onUserMove?: () => void;

  private sky: Sky;
  mode: "walk" | "orbit" = "walk";
  walker: Walker;
  collision: Collision;
  onGuide?: (on: boolean) => void;
  private ground?: GroundDetail;
  private interiors?: Interiors;
  world?: World;
  private houses: House[] = [];
  private lods: { set: LodSet; r: number[] }[] = [];
  private details: THREE.Mesh[] = [];
  private post!: Post;
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private bounce = new THREE.HemisphereLight(0x6f86a8, 0xa87448, 0.5);
  private terrain = new Terrain();
  private life!: ReturnType<typeof buildLife>;
  private uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 }, uPbr: { value: 1 }, uErosionView: { value: 0 },
    uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uSunView: { value: new THREE.Vector3() },
  };
  private raf = 0;
  private last = performance.now();
  private keys = new Set<string>();
  private flight: null | { t: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3; lift: number } = null;
  tour = false;
  private tourIndex = 0;
  private tourHold = 0;
  private shadowKey = "";
  private frames = 0;
  private fpsTime = 0;
  private fpsFrames = 0;
  private envHour = -99;
  private disposed = false;
  private ro!: ResizeObserver;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NoToneMapping;
    host.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxDistance = 1800;
    this.controls.minDistance = 3;
    this.controls.maxPolarAngle = Math.PI * 0.55;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener("start", () => {
      this.flight = null;
      this.tour = false;
      this.onUserMove?.();
    });
    this.sky = new Sky(this.renderer);
    const h = (x: number, z: number) => this.terrain.height(x, z);
    this.collision = new Collision(h);
    this.walker = new Walker(this.renderer.domElement, h);
    this.walker.onGuide = (on) => this.onGuide?.(on);
    this.controls.enabled = false;
    const v = VIEWS[0];
    this.camera.position.set(...v.pos);
    this.controls.target.set(...v.target);
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.blur);
  }

  private keyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const k = e.key.toLowerCase();
    if (this.mode === "orbit" && ("wasdqe".includes(k) || k === "shift")) this.keys.add(k);
  };
  private keyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  private blur = () => this.keys.clear();

  async build(progress: (p: number, label: string) => void) {
    const step = async (p: number, label: string) => {
      progress(p, label);
      await new Promise((r) => setTimeout(r, 30));
      if (this.disposed) throw new Error("disposed");
    };
    await step(0.04, "Baking sun-dried brick, limestone and sand (PBR maps)");
    const tex = createTextures();
    await step(0.18, "Raising the two rocky hills · hydraulic erosion");
    this.terrain.erode();
    await step(0.4, "Carving gullies and the bed of the Oued M'zi");
    this.scene.add(this.terrain.buildMesh(tex, this.uniforms));
    await step(0.6, "Building hundreds of houses you can enter, ramparts and mosques");
    const town = buildTown(tex, this.uniforms, this.terrain);
    this.scene.add(town.group);
    this.stats.houses = town.count;
    await step(0.75, "Planting the palm gardens");
    const veg = buildVegetation(tex, this.uniforms, this.terrain);
    this.scene.add(veg.group);
    this.stats.palms = veg.palmCount;
    await step(0.85, "Loading camels and filling the market");
    this.life = buildLife(this.terrain);
    this.scene.add(this.life.group);
    await step(0.89, "Laying out the paths you can walk");
    for (const m of [...town.solids, veg.gardenWalls]) this.collision.addGeometry(m.geometry);
    for (const t of veg.trunks) this.collision.circle(t.x, t.z, t.r);
    this.houses = town.houses;
    this.world = new World((x, z) => this.terrain.height(x, z), this.collision, this.houses);
    this.walker.world = this.world;
    this.interiors = new Interiors(this.houses, { cloth: town.mats.cloth, wood: town.mats.wood, plaster: town.mats.lime, clay: town.mats.pot });
    this.scene.add(this.interiors.group);
    this.ground = new GroundDetail(this.terrain, this.collision, (x, z) => !!this.world!.houseAt(x, z));
    this.scene.add(this.ground.group);
    this.details = town.details;
    for (const m of this.details) m.geometry.computeBoundingSphere();
    this.lods = [
      { set: veg.palmLod, r: [34, 62, 105] },
      { set: veg.treeLod, r: [26, 48, 85] },
      { set: veg.grassLod, r: [18, 34, 60] },
    ];
    this.walker.reset();
    this.scene.add(buildWater(this.terrain, this.uniforms, [{ pts: CANAL, w: 1.3 }, { pts: OUED, w: 48, y: RIVER_Y }]));
    await step(0.92, "Seeding volumetric clouds");
    this.post = new Post(this.renderer, this.sky.target.texture, this.uniforms);

    this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target, this.bounce);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.host);
    this.apply(this.settings, true);
    await step(0.97, "Lighting the sky");
    this.setMode(this.mode);
    this.last = performance.now();
    this.loop();
  }

  resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    const q = this.settings.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, q === 0 ? 0.8 : q === 1 ? 1.25 : 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.lens();
    this.post?.setSize(Math.floor(w * dpr), Math.floor(h * dpr), q === 0 ? 0 : 4);
    const size = q === 0 ? 2048 : 4096;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.shadowKey = "";
    }
  }

  private lens() {
    const narrow = this.camera.aspect < 1, walk = this.mode === "walk";
    // keep the town framed on narrow screens
    this.camera.fov = walk ? (narrow ? 82 : 64) : narrow ? 66 : 46;
    this.camera.near = walk ? 0.12 : 1;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode: "walk" | "orbit") {
    const changed = mode !== this.mode;
    this.mode = mode;
    this.walker.active = mode === "walk";
    this.controls.enabled = mode === "orbit";
    this.flight = null;
    this.tour = false;
    this.keys.clear();
    if (mode === "orbit") {
      if (document.pointerLockElement) document.exitPointerLock();
      this.walker.setGuide(false);
      if (changed) {
        // start the overview from where the visitor was standing
        const w = this.walker, y = this.terrain.height(w.x, w.z);
        this.controls.target.set(w.x, y + 2, w.z);
        this.camera.position.set(w.x - Math.sin(w.yaw) * 45, y + 30, w.z + Math.cos(w.yaw) * 45);
      }
    } else this.camera.rotation.order = "YXZ";
    this.shadowKey = "";
    this.lens();
    if (this.post) {
      this.updateExposure();
      this.post.cut();
    }
  }

  apply(s: Settings, force = false) {
    const prevQ = this.settings.quality;
    this.settings = { ...s };
    this.uniforms.uPbr.value = s.pbr ? 1 : 0;
    this.uniforms.uErosionView.value = s.erosionView ? 1 : 0;
    if (!this.post) return;
    this.post.shared.uCoverage.value = s.clouds;
    this.post.comp.uniforms.uAtmo.value = s.haze;
    this.post.comp.uniforms.uAO.value = s.ao ? 1 : 0;
    this.post.grade.uniforms.uGrade.value = s.grading ? 1 : 0;
    this.post.grade.uniforms.uLook.value = s.look;
    if (prevQ !== s.quality) this.resize();
    if (force || Math.abs(s.hour - this.envHour) > 0.01) this.updateSun(s.hour);
    this.updateExposure();
  }

  private updateExposure() {
    const y = this.uniforms.uSun.value.y as number;
    const auto = THREE.MathUtils.lerp(1.9, 0.62, THREE.MathUtils.smoothstep(y, -0.02, 0.6));
    // eyes adapt to the shade between the walls when on foot
    const walk = this.mode === "walk";
    this.post.grade.uniforms.uExposure.value = auto * this.settings.exposure * (walk ? 1.12 : 1);
    this.bounce.intensity = (0.2 + 1.15 * Math.max(0, y)) * (walk ? 1.7 : 1);
    this.bounce.color.set(walk ? 0xa9a8a8 : 0x6f86a8);
    this.bounce.groundColor.set(walk ? 0xc28a55 : 0xa87448);
  }

  private updateSun(hour: number) {
    this.envHour = hour;
    const dir = sunDirection(hour);
    this.uniforms.uSun.value.copy(dir);
    const col = sunTransmittance(dir.y);
    this.uniforms.uSunCol.value.copy(col);
    this.scene.environment = this.sky.update(dir);
    this.scene.environmentIntensity = 1.25;
    const max = Math.max(col.r, col.g, col.b, 1e-4);
    this.sun.color.copy(col).multiplyScalar(1 / max);
    this.sun.intensity = max * SUN_E * 0.62;
    this.shadowKey = "";
  }

  flyTo(i: number, dur = 4.2) {
    if (this.mode === "walk") this.setMode("orbit");
    const v = VIEWS[i];
    const p1 = new THREE.Vector3(...v.pos), q1 = new THREE.Vector3(...v.target);
    const dist = this.camera.position.distanceTo(p1);
    this.flight = {
      t: 0, dur, p0: this.camera.position.clone(), p1, q0: this.controls.target.clone(), q1,
      lift: Math.min(140, dist * 0.22),
    };
  }

  /** stand the visitor on the threshold of the closest other house */
  visitHouse() {
    const w = this.walker;
    const here = this.world?.houseAt(w.x, w.z);
    let best: House | undefined, bd = 1e9;
    for (const h of this.houses) {
      if (h === here) continue;
      const [x, z] = toWorld(h, h.doorX, h.d / 2);
      // prefer a doorway that is ahead of the visitor
      const ahead = Math.cos(Math.atan2(x - w.x, -(z - w.z)) - w.yaw);
      const d = Math.hypot(x - w.x, z - w.z) * (1.6 - ahead * 0.6);
      if (d < bd) { bd = d; best = h; }
    }
    if (!best) return;
    this.setMode("walk");
    const [x, z] = toWorld(best, best.doorX, best.d / 2 + 0.55);
    const [tx, tz] = toWorld(best, best.doorX - 0.5, 0);
    w.place(x, z, best.floor - best.drop, Math.atan2(tx - x, -(tz - z)));
    this.post?.cut();
  }

  setTour(on: boolean) {
    if (on && this.mode === "walk") this.setMode("orbit");
    this.tour = on;
    this.tourHold = 0;
    if (on) this.flyTo(this.tourIndex, 6);
    else this.flight = null;
  }
  get tourView() {
    return this.tourIndex;
  }

  private updateShadow() {
    const walk = this.mode === "walk";
    const tgt = this.controls.target;
    const dist = this.camera.position.distanceTo(tgt);
    // on foot: a small, sharp shadow map centred just ahead of the visitor
    const ext = walk ? 64 : Math.round(THREE.MathUtils.clamp(dist * 0.85, 70, 620) / 30) * 30;
    const snap = ext / 8;
    const fx = walk ? this.walker.x + Math.sin(this.walker.yaw) * 34 : tgt.x;
    const fz = walk ? this.walker.z - Math.cos(this.walker.yaw) * 34 : tgt.z;
    const cx = Math.round(fx / snap) * snap, cz = Math.round(fz / snap) * snap;
    const key = `${ext},${cx},${cz},${this.envHour.toFixed(2)}`;
    // refresh when the frustum changes, and periodically for moving caravans
    if (key === this.shadowKey && this.frames % 8 !== 0) return;
    this.shadowKey = key;
    const d = (this.uniforms.uSun.value as THREE.Vector3).clone();
    d.y = Math.max(d.y, 0.06);
    d.normalize();
    const base = walk ? this.terrain.height(cx, cz) : 0;
    const back = walk ? 320 : 1500;
    this.sun.target.position.set(cx, base, cz);
    this.sun.position.set(cx, base, cz).addScaledVector(d, back);
    const c = this.sun.shadow.camera;
    c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext;
    c.near = walk ? 100 : 500;
    c.far = walk ? 520 : 2600;
    c.updateProjectionMatrix();
    this.sun.shadow.bias = walk ? -0.00009 : -0.0002;
    this.sun.shadow.normalBias = (ext / this.sun.shadow.mapSize.x) * 1.8;
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** swap plant models and fine architecture according to distance */
  private updateDetail() {
    const p = this.camera.position, q = this.settings.quality;
    const high = p.y - this.terrain.height(p.x, p.z) > 45;
    for (const l of this.lods) if (l.set.update(p, high ? 0 : l.r[q])) this.shadowKey = "";
    const range = [55, 100, 170][q];
    for (const m of this.details) {
      const s = m.geometry.boundingSphere!;
      m.visible = s.center.distanceTo(p) - s.radius < range;
    }
    this.ground?.update(p, this.uniforms.uTime.value);
    this.interiors?.update(p, this.world!.houseAt(p.x, p.z));
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.uniforms.uTime.value += dt;
    this.life.update(this.uniforms.uTime.value);
    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime > 0.6) {
      this.stats.fps = Math.round((this.frames - this.fpsFrames) / this.fpsTime);
      this.fpsFrames = this.frames;
      this.fpsTime = 0;
    }

    const cam = this.camera, tgt = this.controls.target;
    if (this.mode === "walk") {
      this.walker.update(dt, cam);
    } else if (this.flight) {
      const f = this.flight;
      f.t += dt / f.dur;
      const t = Math.min(1, f.t);
      const e = t * t * t * (t * (t * 6 - 15) + 10);
      cam.position.lerpVectors(f.p0, f.p1, e);
      cam.position.y += Math.sin(e * Math.PI) * f.lift;
      tgt.lerpVectors(f.q0, f.q1, e);
      if (t >= 1) this.flight = null;
    } else if (this.tour) {
      // slow drift around the subject, then move on
      this.tourHold += dt;
      const off = cam.position.clone().sub(tgt).applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.035);
      cam.position.copy(tgt).add(off);
      if (this.tourHold > 8) {
        this.tourHold = 0;
        this.tourIndex = (this.tourIndex + 1) % VIEWS.length;
        this.flyTo(this.tourIndex, 6);
      }
    }
    if (this.keys.size) {
      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const move = new THREE.Vector3();
      if (this.keys.has("w")) move.add(fwd);
      if (this.keys.has("s")) move.sub(fwd);
      if (this.keys.has("d")) move.add(right);
      if (this.keys.has("a")) move.sub(right);
      if (this.keys.has("e")) move.y += 0.6;
      if (this.keys.has("q")) move.y -= 0.6;
      move.multiplyScalar(dt * (this.keys.has("shift") ? 110 : 32));
      cam.position.add(move);
      tgt.add(move);
      this.flight = null;
      this.tour = false;
    }
    if (this.mode === "orbit") {
      if (!this.flight) this.controls.update();
      else cam.lookAt(tgt);
      const ground = this.terrain.height(cam.position.x, cam.position.z) + 1.9;
      if (cam.position.y < ground) cam.position.y = ground;
      if (cam.position.y > 1200) cam.position.y = 1200;
      cam.lookAt(tgt);
    }
    cam.updateMatrixWorld();
    this.uniforms.uSunView.value.copy(this.uniforms.uSun.value).transformDirection(cam.matrixWorldInverse);

    this.updateDetail();
    this.updateShadow();
    // shutter: fraction of the inter-frame motion, normalised to a 1/48 s exposure
    const shutter = this.settings.motionBlur > 0 ? this.settings.motionBlur * Math.min(2, 1 / 48 / Math.max(dt, 1 / 240)) * (this.mode === "walk" ? 0.35 : 1.6) : 0;
    this.post.render(this.scene, cam, shutter);
    this.onFrame?.(this);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.blur);
    this.controls.dispose();
    this.walker.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

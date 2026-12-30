import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Sky, SUN_E, sunDirection, sunTransmittance } from "./atmosphere";
import { createTextures } from "./textures";
import { Terrain } from "./terrain";
import { buildTown } from "./town";
import { buildVegetation } from "./vegetation";
import { buildLife, buildWater } from "./life";
import { CANAL, OUED } from "./layout";
import { Post } from "./post";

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
    if ("wasdqe".includes(k) || k === "shift") this.keys.add(k);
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
    await step(0.6, "Building 700 houses, ramparts, gates and mosques");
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
    this.scene.add(buildWater(this.terrain, this.uniforms, [{ pts: CANAL, w: 1.3 }, { pts: OUED, w: 9, y: -4.85 }]));
    await step(0.92, "Seeding volumetric clouds");
    this.post = new Post(this.renderer, this.sky.target.texture, this.uniforms);

    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0002;
    this.scene.add(this.sun, this.sun.target, this.bounce);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.host);
    this.apply(this.settings, true);
    await step(0.97, "Lighting the sky");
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
    // keep the town framed on narrow screens
    this.camera.fov = w / h < 1 ? 66 : 46;
    this.camera.updateProjectionMatrix();
    this.post?.setSize(Math.floor(w * dpr), Math.floor(h * dpr), q === 0 ? 0 : 4);
    const size = q === 0 ? 2048 : 4096;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.shadowKey = "";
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
    this.post.grade.uniforms.uExposure.value = auto * this.settings.exposure;
  }

  private updateSun(hour: number) {
    this.envHour = hour;
    const dir = sunDirection(hour);
    this.uniforms.uSun.value.copy(dir);
    const col = sunTransmittance(dir.y);
    this.uniforms.uSunCol.value.copy(col);
    this.scene.environment = this.sky.update(dir);
    this.scene.environmentIntensity = 1.25;
    this.bounce.intensity = 0.2 + 1.15 * Math.max(0, dir.y);
    const max = Math.max(col.r, col.g, col.b, 1e-4);
    this.sun.color.copy(col).multiplyScalar(1 / max);
    this.sun.intensity = max * SUN_E * 0.62;
    this.shadowKey = "";
  }

  flyTo(i: number, dur = 4.2) {
    const v = VIEWS[i];
    const p1 = new THREE.Vector3(...v.pos), q1 = new THREE.Vector3(...v.target);
    const dist = this.camera.position.distanceTo(p1);
    this.flight = {
      t: 0, dur, p0: this.camera.position.clone(), p1, q0: this.controls.target.clone(), q1,
      lift: Math.min(140, dist * 0.22),
    };
  }

  setTour(on: boolean) {
    this.tour = on;
    this.tourHold = 0;
    if (on) this.flyTo(this.tourIndex, 6);
    else this.flight = null;
  }
  get tourView() {
    return this.tourIndex;
  }

  private updateShadow() {
    const tgt = this.controls.target;
    const dist = this.camera.position.distanceTo(tgt);
    const ext = Math.round(THREE.MathUtils.clamp(dist * 0.85, 70, 620) / 30) * 30;
    const snap = ext / 8;
    const cx = Math.round(tgt.x / snap) * snap, cz = Math.round(tgt.z / snap) * snap;
    const key = `${ext},${cx},${cz},${this.envHour.toFixed(2)}`;
    // refresh when the frustum changes, and periodically for moving caravans
    if (key === this.shadowKey && this.frames % 8 !== 0) return;
    this.shadowKey = key;
    const dir = this.uniforms.uSun.value as THREE.Vector3;
    const d = dir.clone();
    d.y = Math.max(d.y, 0.06);
    d.normalize();
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx, 0, cz).addScaledVector(d, 1500);
    const c = this.sun.shadow.camera;
    c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext;
    c.near = 500; c.far = 2600;
    c.updateProjectionMatrix();
    this.sun.shadow.normalBias = (ext / this.sun.shadow.mapSize.x) * 1.8;
    this.renderer.shadowMap.needsUpdate = true;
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
    if (this.flight) {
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
    if (!this.flight) this.controls.update();
    else cam.lookAt(tgt);
    const ground = this.terrain.height(cam.position.x, cam.position.z) + 1.9;
    if (cam.position.y < ground) cam.position.y = ground;
    if (cam.position.y > 1200) cam.position.y = 1200;
    cam.lookAt(tgt);
    cam.updateMatrixWorld();
    this.uniforms.uSunView.value.copy(this.uniforms.uSun.value).transformDirection(cam.matrixWorldInverse);

    this.updateShadow();
    // shutter: fraction of the inter-frame motion, normalised to a 1/48 s exposure
    const shutter = this.settings.motionBlur > 0 ? this.settings.motionBlur * Math.min(2, 1 / 48 / Math.max(dt, 1 / 240)) * 1.6 : 0;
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
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

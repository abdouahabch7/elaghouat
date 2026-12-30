/** First-person walking: keyboard, mouse/touch look, collision, head bob and a guided stroll. */
import * as THREE from "three";
import type { World } from "./world";
import type { P } from "./layout";

const EYE = 1.68;

/** The start of the palm gardens on the northern caravan road */
export const SPAWN: P = [73.5, -505];

export const GUIDE: P[] = [
  SPAWN, [70, -470], [52, -330], [30, -210], [4, -140], [-1.3, -127], [0, -120], [1.2, -113],
  [5.5, -78], [-2.5, -32], [0, 2], [4, 38],
];

export class Walker {
  active = false;
  x = SPAWN[0];
  z = SPAWN[1];
  yaw = 0;
  pitch = 0;
  guiding = false;
  onGuide?: (on: boolean) => void;
  world?: World;
  /** height of the visitor's feet: terrain, house floor, stair or terrace */
  feet = 0;
  /** joystick from touch, -1..1 */
  private stick = { x: 0, y: 0 };
  private keys = new Set<string>();
  private eyeY = 0;
  private bob = 0;
  private speed = 0;
  private vx = 0;
  private vz = 0;
  private wp = 1;
  private pointers = new Map<number, { x: number; y: number; ox: number; oy: number; move: boolean }>();

  constructor(private el: HTMLElement, private height: (x: number, z: number) => number) {
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.blur);
    el.addEventListener("pointerdown", this.down);
    el.addEventListener("pointermove", this.move);
    el.addEventListener("pointerup", this.up);
    el.addEventListener("pointercancel", this.up);
    el.addEventListener("dblclick", this.lock);
    document.addEventListener("mousemove", this.locked);
    this.reset();
  }

  reset() {
    [this.x, this.z] = SPAWN;
    this.yaw = this.headingTo(GUIDE[1]);
    this.pitch = 0.02;
    this.feet = this.height(this.x, this.z);
    this.eyeY = this.feet + EYE;
    this.vx = this.vz = 0;
    this.setGuide(false);
  }

  setGuide(on: boolean) {
    if (on) {
      // resume from the nearest waypoint ahead
      let best = 0, bd = 1e9;
      GUIDE.forEach((p, i) => {
        const d = Math.hypot(p[0] - this.x, p[1] - this.z);
        if (d < bd) { bd = d; best = i; }
      });
      if (bd > 45 || best >= GUIDE.length - 1 || this.world?.houseAt(this.x, this.z)) {
        [this.x, this.z] = SPAWN;
        this.feet = this.height(this.x, this.z);
        this.eyeY = this.feet + EYE;
        this.yaw = this.headingTo(GUIDE[1]);
        best = 0;
      }
      this.wp = Math.min(GUIDE.length - 1, best + 1);
    }
    this.guiding = on;
    this.onGuide?.(on);
  }

  place(x: number, z: number, feet: number, yaw: number) {
    this.setGuide(false);
    this.x = x;
    this.z = z;
    this.feet = feet;
    this.eyeY = feet + EYE;
    this.yaw = yaw;
    this.pitch = 0;
    this.vx = this.vz = 0;
  }

  private headingTo(p: P) {
    return Math.atan2(p[0] - this.x, -(p[1] - this.z));
  }

  private keyDown = (e: KeyboardEvent) => {
    if (!this.active || e.target instanceof HTMLInputElement) return;
    const k = e.code;
    if (/^(Key[WASDZQ]|Arrow|Shift)/.test(k)) {
      this.keys.add(k);
      if (k.startsWith("Arrow")) e.preventDefault();
      if (this.guiding && !k.startsWith("Shift")) this.setGuide(false);
    }
  };
  private keyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private blur = () => {
    this.keys.clear();
    this.pointers.clear();
    this.stick.x = this.stick.y = 0;
  };

  private lock = () => {
    if (this.active) Promise.resolve(this.el.requestPointerLock?.()).catch(() => {});
  };
  private locked = (e: MouseEvent) => {
    if (this.active && document.pointerLockElement === this.el) this.look(e.movementX, e.movementY, 0.0022);
  };

  private look(dx: number, dy: number, k: number) {
    this.yaw += dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -1.35, 1.35);
  }

  private down = (e: PointerEvent) => {
    if (!this.active) return;
    this.el.setPointerCapture?.(e.pointerId);
    const move = e.pointerType === "touch" && e.clientX < this.el.clientWidth * 0.42;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, move });
  };
  private move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p || !this.active || document.pointerLockElement) return;
    if (p.move) {
      this.stick.x = THREE.MathUtils.clamp((e.clientX - p.ox) / 60, -1, 1);
      this.stick.y = THREE.MathUtils.clamp((e.clientY - p.oy) / 60, -1, 1);
      if (this.guiding) this.setGuide(false);
    } else this.look(e.clientX - p.x, e.clientY - p.y, 0.0042);
    p.x = e.clientX;
    p.y = e.clientY;
  };
  private up = (e: PointerEvent) => {
    if (this.pointers.get(e.pointerId)?.move) this.stick.x = this.stick.y = 0;
    this.pointers.delete(e.pointerId);
  };

  private tryMove(nx: number, nz: number) {
    if (Math.abs(nx) > 620 || nz < -620 || nz > 600) return false;
    const y = this.world ? this.world.step(this.x, this.z, this.feet, nx, nz) : this.height(nx, nz);
    if (y === null) return false;
    this.x = nx;
    this.z = nz;
    this.feet = y;
    return true;
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    const k = this.keys;
    const run = k.has("ShiftLeft") || k.has("ShiftRight");
    if (k.has("ArrowLeft")) this.yaw -= dt * 1.9;
    if (k.has("ArrowRight")) this.yaw += dt * 1.9;
    let f = (k.has("KeyW") || k.has("KeyZ") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) - this.stick.y;
    let s = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") || k.has("KeyQ") ? 1 : 0) + this.stick.x;
    let speed = run ? 10 : 3.8;

    if (this.guiding) {
      const t = GUIDE[this.wp];
      if (Math.hypot(t[0] - this.x, t[1] - this.z) < 0.9) {
        if (this.wp < GUIDE.length - 1) this.wp++;
        else this.setGuide(false);
      }
      if (this.guiding) {
        const want = this.headingTo(GUIDE[this.wp]);
        const diff = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
        if (!this.pointers.size) {
          this.yaw += diff * Math.min(1, dt * 1.8);
          this.pitch += (0.03 - this.pitch) * Math.min(1, dt);
        }
        speed = run ? 10 : 4.6;
        // the guide walks toward the waypoint even while the visitor looks around
        const dx = GUIDE[this.wp][0] - this.x, dz = GUIDE[this.wp][1] - this.z, l = Math.hypot(dx, dz) || 1;
        this.vx += ((dx / l) * speed - this.vx) * Math.min(1, dt * 6);
        this.vz += ((dz / l) * speed - this.vz) * Math.min(1, dt * 6);
        this.x += this.vx * dt;
        this.z += this.vz * dt;
        this.feet = this.height(this.x, this.z);
      }
      f = s = 0;
    }

    if (!this.guiding) {
      const len = Math.max(1, Math.hypot(f, s));
      f /= len;
      s /= len;
      const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
      const a = Math.min(1, dt * 9);
      this.vx += ((sn * f + cs * s) * speed - this.vx) * a;
      this.vz += ((-cs * f + sn * s) * speed - this.vz) * a;
      // sub-step so that running never tunnels through walls; slide along them
      const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.2));
      for (let i = 0; i < steps; i++) {
        const nx = this.x + (this.vx * dt) / steps, nz = this.z + (this.vz * dt) / steps;
        if (!this.tryMove(nx, nz) && !this.tryMove(nx, this.z)) this.tryMove(this.x, nz);
      }
    }

    this.speed = Math.hypot(this.vx, this.vz);
    this.bob += dt * this.speed * 1.7;
    const amp = Math.min(1, this.speed / 4) * 0.035;
    const target = this.feet + EYE;
    this.eyeY += (target - this.eyeY) * Math.min(1, dt * 12);
    camera.position.set(this.x, this.eyeY + Math.sin(this.bob * 2) * amp, this.z);
    camera.rotation.set(this.pitch, -this.yaw, Math.sin(this.bob) * amp * 0.08, "YXZ");
  }

  dispose() {
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.blur);
    this.el.removeEventListener("pointerdown", this.down);
    this.el.removeEventListener("pointermove", this.move);
    this.el.removeEventListener("pointerup", this.up);
    this.el.removeEventListener("pointercancel", this.up);
    this.el.removeEventListener("dblclick", this.lock);
    document.removeEventListener("mousemove", this.locked);
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }
}

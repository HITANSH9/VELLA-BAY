/**
 * Third-person camera.
 *
 * One click on the world captures the mouse: after that you simply move the
 * mouse to look here and there, with no button held. Esc gives the cursor back.
 * If capture is not available (or the player prefers dragging) a right or left
 * drag does the same, and Q / R orbit, Z / X zoom, C looks behind, V re-centres.
 */
import { Vector3, type PerspectiveCamera } from "three";

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export type RayFn = (x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number) => number;
export type GroundFn = (x: number, z: number) => number;

export interface RigCar {
  yaw: number;
  speed: number;
  vx: number;
  vz: number;
  x?: number;
  y?: number;
  z?: number;
  height?: number;
  length?: number;
}

/** Orbit, eye-level first person, or the close hood view. */
export type CamMode = "third" | "first" | "hood";

export interface RigContext {
  car: RigCar | null;
  walking: number;
  /** −1 orbits the view left, +1 right. */
  orbit: number;
  /** −1 zooms in, +1 out. */
  zoom: number;
  lookBack: boolean;
  shake: number;
  /** Holding aim on foot: tighter frame over the shoulder. */
  aim?: boolean;
  /** A gun is in hand: step aside so the hero doesn't stand in the reticle. */
  armed?: boolean;
  /** Field of view while aiming. */
  aimFov?: number;
}

const MIN_POLAR = 0.32;
const _aimPoint = new Vector3();
/** In a car the view stays above the horizon; on foot you can look up at rooftops. */
const MAX_POLAR = 1.5;
const MAX_POLAR_FOOT = 2.05;
/** Aiming: camera distance, and how far it sits over the right shoulder. */
const AIM_DIST = 2.15;
const AIM_SIDE = 0.55;
const ARMED_SIDE = 0.5;
const ARMED_DIST = 4.3;
const FOOT = { min: 2.1, max: 14, polar: 1.3 };
const CAR = { min: 4.4, max: 27, polar: 1.4 };

export class CameraRig {
  /** Radians of turn per pixel of mouse motion at sensitivity 1. */
  private static readonly LOOK = 0.0024;
  private az = Math.PI;
  private pol = FOOT.polar;
  private dist = 5.4;
  private behind = 0;
  private reach = 1;
  private fov = 55;
  private mode: CamMode = "third";
  private lastInput = -1e9;
  private locked = false;
  private enabled = false;
  private sensitivity = 1;
  private readonly pts = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  /** 0 = free camera, 1 = fully aimed. */
  private aimK = 0;
  private armedK = 0;
  private side = 0;
  /** Recoil: where the kick wants the view, and where it is. */
  private readonly kickTo = { up: 0, side: 0 };
  private readonly kickAt = { up: 0, side: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: PerspectiveCamera,
    private readonly ray: RayFn,
    private readonly ground: GroundFn,
  ) {
    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
    window.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onMenu);
    document.addEventListener("pointerlockchange", this.onLock);
  }

  /** Takes over mouse movement while something on screen needs it, such as the weapon wheel. */
  divert: ((e: PointerEvent) => void) | null = null;

  /** Compass direction the view faces, in the same terms as a character's yaw. Glancing back does not change it. */
  get ahead(): number {
    return this.az + Math.PI;
  }

  get viewMode(): CamMode {
    return this.mode;
  }

  setViewMode(m: CamMode): void {
    this.mode = m;
  }

  get mouseLooking(): boolean {
    return this.locked;
  }

  /** Gun recoil: the view climbs, then settles back on its own. */
  kick(up: number, side: number): void {
    this.kickTo.up = Math.min(0.16, this.kickTo.up + up);
    this.kickTo.side = clamp(this.kickTo.side + side, -0.06, 0.06);
  }

  getSensitivity(): number {
    return this.sensitivity;
  }

  setSensitivity(v: number): void {
    this.sensitivity = clamp(v, 0.25, 3);
  }

  /** Only listen while the player is actually in the world. */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) {
      this.releaseLock();
      this.pts.clear();
      this.pinch = 0;
    }
  }

  /** `force` lets the Start button capture the mouse before the world is enabled. */
  requestLock(force = false): void {
    if (this.locked || (!this.enabled && !force)) return;
    // A captured mouse freezes finger positions, which would jam the stick and the weapon wheel.
    if (window.matchMedia("(hover: none) and (pointer: coarse)").matches) return;
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === "function") p.catch(() => undefined);
    } catch {
      /* capture is optional: dragging still works */
    }
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** Jump to a known azimuth / polar angle / distance (used when getting in or out of a car). */
  setView(az: number, pol: number, dist: number, target: Vector3): void {
    this.az = az;
    this.pol = clamp(pol, MIN_POLAR, MAX_POLAR);
    this.dist = dist;
    this.behind = 0;
    this.aimK = this.side = 0;
    this.kickTo.up = this.kickTo.side = this.kickAt.up = this.kickAt.side = 0;
    this.lastInput = -1e9;
    this.fov = this.dist > 8 ? 58 : 55;
    this.pose(target, 0, null);
  }

  /** Snap the camera directly behind whatever is facing `yaw`. */
  recenter(yaw: number): void {
    this.az = yaw + Math.PI;
    this.pol = clamp(this.pol, 0.9, 1.42);
    this.lastInput = performance.now();
  }

  update(dt: number, target: Vector3, ctx: RigContext): void {
    const now = performance.now();
    const car = ctx.car;
    const limits = car ? CAR : FOOT;

    if (ctx.orbit) {
      this.az -= ctx.orbit * 2.1 * dt;
      this.lastInput = now;
    }
    if (ctx.zoom) {
      this.dist *= Math.exp(ctx.zoom * 1.5 * dt);
      this.lastInput = now;
    }
    this.behind += ((ctx.lookBack ? 1 : 0) - this.behind) * (1 - Math.exp(-11 * dt));

    // Driving: when the mouse is still, ease back behind the car, following the
    // direction of travel so a slide reads properly.
    if (car) {
      const speed = Math.hypot(car.vx, car.vz);
      if (!ctx.lookBack && now - this.lastInput > 1300 && speed > 0.8) {
        const drift = car.speed > 3 ? wrap(Math.atan2(car.vx, car.vz) - car.yaw) : 0;
        const want = car.yaw + Math.PI + drift * 0.5;
        this.az += wrap(want - this.az) * (1 - Math.exp(-(1.9 + Math.min(speed, 16) * 0.16) * dt));
        if (speed > 2) this.pol += (CAR.polar - this.pol) * Math.min(1, 1.5 * dt);
      }
    }
    this.dist = clamp(this.dist, limits.min, limits.max);
    this.pol = clamp(this.pol, MIN_POLAR, car ? MAX_POLAR : MAX_POLAR_FOOT);

    const aim = !car && ctx.aim === true, armed = !car && ctx.armed === true;
    this.aimK += ((aim ? 1 : 0) - this.aimK) * (1 - Math.exp(-(aim ? 15 : 9) * dt));
    this.armedK += ((armed ? 1 : 0) - this.armedK) * (1 - Math.exp(-7 * dt));
    const snap = 1 - Math.exp(-34 * dt), back = Math.exp(-8.5 * dt);
    for (const k of ["up", "side"] as const) {
      this.kickAt[k] += (this.kickTo[k] - this.kickAt[k]) * snap;
      this.kickTo[k] *= back;
    }
    const speed = car ? Math.hypot(car.vx, car.vz) : 0;
    const fovWant = this.mode !== "third" && !aim
      ? (this.mode === "first" ? 68 : 62) + (car ? Math.min(10, speed * 0.22) : 0)
      : aim ? (ctx.aimFov ?? 46) : car ? 58 + Math.min(13, speed * 0.3) : 55 + Math.min(4, ctx.walking * 0.5);
    this.fov += (fovWant - this.fov) * (1 - Math.exp(-(aim || this.aimK > 0.05 ? 13 : 3) * dt));
    if (this.mode !== "third") this.poseFirst(target, car, ctx.shake);
    else this.pose(target, ctx.shake, dt);
  }

  /** First person at eye level; in a car, from the driver's seat over the nose —
   *  the hood view sits lower and further forward, close chase included. */
  private poseFirst(target: Vector3, car: RigCar | null, shake: number): void {
    const ang = this.az + this.behind * Math.PI + this.kickAt.side;
    const pol = Math.min(2.1, Math.max(0.18, this.pol + this.kickAt.up));
    const dx = Math.sin(ang) * Math.sin(pol), dy = Math.cos(pol), dz = Math.cos(ang) * Math.sin(pol);
    const cam = this.camera;
    let px: number, py: number, pz: number;
    if (car) {
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
      const len = car.length ?? 4.6, h = car.height ?? 1.45;
      const ahead = this.mode === "first" ? len * 0.28 : len * 0.52;
      const up = this.mode === "first" ? h * 0.88 : h * 0.6;
      const side = this.mode === "first" ? -0.36 : 0;
      px = (car.x ?? target.x) + fx * ahead + rx * side;
      py = (car.y ?? target.y - 1.2) + up;
      pz = (car.z ?? target.z) + fz * ahead + rz * side;
    } else {
      const back = this.mode === "first" ? 0 : 1.5;
      px = target.x + dx * back;
      py = target.y + (this.mode === "first" ? 0.04 : 0.16);
      pz = target.z + dz * back;
    }
    cam.position.set(px, Math.max(py, this.ground(px, pz) + 0.3), pz);
    if (shake > 0.004) {
      const k = shake * 0.2, t = performance.now() * 0.058;
      cam.position.x += Math.sin(t * 1.3) * k;
      cam.position.y += Math.sin(t * 1.7 + 1) * k * 0.7;
      cam.position.z += Math.cos(t * 1.1 + 2) * k;
    }
    cam.fov = this.fov;
    _aimPoint.set(px - dx * 12, cam.position.y - dy * 12, pz - dz * 12);
    cam.lookAt(_aimPoint);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Place the camera, pulled in front of anything solid between it and the subject. */
  private pose(target: Vector3, shake: number, dt: number | null): void {
    const portrait = this.camera.aspect < 0.8 ? 1.35 : 1;
    const ang = this.az + this.behind * Math.PI + this.kickAt.side, pol = Math.min(2.2, this.pol + this.kickAt.up), sinP = Math.sin(pol);
    const dx = Math.sin(ang) * sinP, dy = Math.cos(pol), dz = Math.cos(ang) * sinP;
    // With a gun up, the frame slides over the right shoulder so the hero never blocks the reticle.
    const rx = Math.cos(ang), rz = -Math.sin(ang), lift = 0.12 * this.aimK;
    let side = this.armedK * ARMED_SIDE + (AIM_SIDE - this.armedK * ARMED_SIDE) * this.aimK;
    if (side > 0.01) side = clamp(this.ray(target.x, target.y + lift, target.z, rx, 0, rz, side + 0.6) - 0.32, 0, side);
    this.side = dt === null || side < this.side ? side : this.side + (side - this.side) * Math.min(1, 10 * dt);
    const tx = target.x + rx * this.side, ty = target.y + lift, tz = target.z + rz * this.side;
    const loose = this.dist + (Math.min(this.dist, ARMED_DIST) - this.dist) * this.armedK;
    const want = (loose + (AIM_DIST - loose) * this.aimK) * portrait;
    const free = clamp((this.ray(tx, ty, tz, dx, dy, dz, want + 0.5) - 0.42) / want, 0.08, 1);
    if (dt !== null) this.reach = free < this.reach ? free : this.reach + (Math.min(1, free) - this.reach) * Math.min(1, 5 * dt);
    let d = Math.max(0.85, want * Math.min(1, dt === null ? free : this.reach));
    // Looking up: slide in along the line of sight instead of dipping under the pavement.
    if (dy < -0.01) d = Math.max(0.7, Math.min(d, (ty - this.ground(tx + dx * d, tz + dz * d) - 0.3) / -dy));

    const cam = this.camera;
    cam.position.set(tx + dx * d, ty + dy * d, tz + dz * d);
    cam.position.y = Math.max(cam.position.y, this.ground(cam.position.x, cam.position.z) + 0.28);
    _aimPoint.set(tx, ty, tz);
    if (shake > 0.004) {
      const k = shake * 0.24, t = performance.now() * 0.058;
      cam.position.x += Math.sin(t * 1.3) * k;
      cam.position.y += Math.sin(t * 1.7 + 1) * k * 0.7;
      cam.position.z += Math.cos(t * 1.1 + 2) * k;
    }
    cam.fov = this.fov;
    cam.lookAt(_aimPoint);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /* ================================================================ */
  /*  Input                                                            */
  /* ================================================================ */

  look(dxPx: number, dyPx: number): void {
    // Aiming turns slower, in step with the tighter lens.
    const k = CameraRig.LOOK * this.sensitivity * (1 - 0.42 * this.aimK);
    this.az -= dxPx * k;
    this.pol -= dyPx * k;
    this.testTouched();
  }

  /** Bookkeeping shared by every kind of look. */
  private testTouched(): void {
    this.lastInput = performance.now();
  }

  private spread(): number {
    const p = [...this.pts.values()];
    return p.length < 2 ? 0 : Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
  }

  /** Current orbit angles/distance, for photo mode to sync with look and wheel. */
  get azNow(): number { return this.az; }
  get polNow(): number { return this.pol; }
  get distNow(): number { return this.dist; }

  /** Direction of the reticle's side axis, for anything thrown out of the gun. */
  get right(): { x: number; z: number } {
    return { x: Math.cos(this.az), z: -Math.sin(this.az) };
  }

  private zoomBy(f: number): void {
    this.dist = clamp(this.dist * f, 2, 30);
    this.lastInput = performance.now();
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled || this.locked) return;
    if (e.pointerType === "mouse") {
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      e.preventDefault();
      // A left click asks for mouse capture; the same press still drags if capture is refused.
      if (e.button === 0) this.requestLock();
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        /* fine without capture */
      }
      return;
    }
    this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (this.pts.size === 2) this.pinch = this.spread();
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (this.divert && !this.pts.has(e.pointerId)) return this.divert(e);
    if (this.locked) {
      this.look(e.movementX || 0, e.movementY || 0);
      return;
    }
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pts.size >= 2) {
      const d = this.spread();
      if (this.pinch > 0 && d > 0) this.zoomBy(this.pinch / d);
      this.pinch = d;
      return;
    }
    if (dx || dy) this.look(dx * (e.pointerType === "mouse" ? 1.9 : 2.3), dy * (e.pointerType === "mouse" ? 1.9 : 2.3));
  };

  private readonly onUp = (e: PointerEvent): void => {
    this.pts.delete(e.pointerId);
    if (this.pts.size < 2) this.pinch = 0;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    if (!this.locked && e.target !== this.canvas) return;
    e.preventDefault();
    if (this.divert) return;
    this.zoomBy(Math.exp(e.deltaY * 0.0011));
  };

  private readonly onMenu = (e: Event): void => {
    if (this.enabled) e.preventDefault();
  };

  private readonly onLock = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    this.pts.clear();
    this.pinch = 0;
    this.lastInput = this.locked ? -1e9 : performance.now();
  };

  dispose(): void {
    this.releaseLock();
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
    window.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onMenu);
    document.removeEventListener("pointerlockchange", this.onLock);
    this.pts.clear();
  }
}

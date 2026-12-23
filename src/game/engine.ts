import * as THREE from "three";
import { CameraRig } from "./camera";
import { animateCharacter, createCharacterRig, type CharacterRig } from "./character";
import { stepCar } from "./driving";
import { EffectsSystem } from "./effects";
import { HAZE } from "./environment";
import { PIER, RING, SPAWN, WORLD_BOUNDS, isFirmAt, isRoadAt } from "./layout";
import { setMapFootprints, streetAt } from "./mapcanvas";
import { NpcSystem, type Agent, type Hitter, type NpcDialogue, type NpcEvent } from "./npcs";
import { PostFX, type Quality } from "./postfx";
import { findRoute, type RouteResult } from "./routing";
import { WATER_Y, clamp, groundY, pierSurfaceY, terrainGradient, terrainHeight } from "./terrain";
import { TrafficSystem, dampAngle, type RoadHazard, type TrafficCar } from "./traffic";
import { Fleet, Vehicle, randomCar } from "./vehicles";
import { SLOTS, WEAPONS, type WeaponDef, type WeaponId } from "./weapons";
import { buildWorld, type WorldBuild } from "./world";

export type GameMode = "foot" | "car";
export type { Quality } from "./postfx";

export interface FeedItem {
  id: number;
  kind: "hit" | "out";
  label: string;
  damage: number;
  hp: number;
  at: number;
}

export interface Telemetry {
  mode: GameMode;
  speedMph: number;
  vehicleName: string | null;
  location: string;
  street: string | null;
  prompt: string | null;
  npcPrompt: string | null;
  dialogue: NpcDialogue | null;
  drifting: boolean;
  driftTime: number;
  vehicleHealth: number | null;
  /** Front-wheel angle in degrees, positive to the right. */
  wheels: number;
  /** True while the mouse is captured for free look. */
  mouseLook: boolean;
  /** Player vitals and combat state. */
  playerHp: number;
  down: boolean;
  wanted: number;
  weapon: WeaponId;
  weaponName: string;
  mag: number;
  reserve: number;
  /** Reload progress 0..1, 0 when not reloading. */
  reload: number;
  /** A gun is in hand (fists are not "armed"). */
  armed: boolean;
  aiming: boolean;
  /** Fades from 1 after a bullet lands. */
  hitMark: number;
  /** Fades from 1 after the player is hurt. */
  healthFlash: number;
  /** Crosshair bloom, 0..1. */
  bloom: number;
  crashCount: number;
  feed: FeedItem[];
  waypoint: { x: number; z: number; distance: number; label: string } | null;
  arrivedAt: number;
}

export interface MapSnapshot {
  x: number;
  z: number;
  heading: number;
  mode: GameMode;
  waypoint: { x: number; z: number } | null;
  route: Array<[number, number]> | null;
  routeLength: number;
  waypointLabel: string | null;
  traffic: Array<[number, number]>;
  parked: Array<[number, number]>;
  people: Array<[number, number]>;
}

const FOOT_FOV = 55;
const FOOT_DIST = 5.4;
const DRIVE_DIST = 7.6;
const PARKED = 76;
const LOOK_KEY = "vela-look";
const SETTINGS = "vela-quality";

interface ShotHit {
  t: number;
  kind: "none" | "static" | "ground" | "npc" | "vehicle";
  agent?: Agent;
  vehicle?: Vehicle;
  head?: boolean;
}

/** Steps the renderer walks down when a machine can't keep up. */
const LADDER: ReadonlyArray<readonly [Quality, number]> = [["high", 1], ["high", 0.8], ["medium", 0.8], ["medium", 0.66], ["low", 0.75]];

export class OpenWorldGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOOT_FOV, 1, 0.25, 4200);
  private readonly cam: CameraRig;
  private readonly post: PostFX;
  private readonly world: WorldBuild;
  private readonly fleet: Fleet;
  private readonly traffic: TrafficSystem;
  private readonly npcs: NpcSystem;
  private readonly effects: EffectsSystem;
  private readonly rig: CharacterRig;
  private readonly observer: ResizeObserver;

  private raf = 0;
  private last = performance.now();
  private time = 0;
  private phase: "attract" | "transition" | "playing" = "attract";
  private paused = false;
  private dead = false;

  private quality: Quality = "high";
  private ladder = 0;
  private manual = false;
  private frames = 0;
  private frameTime = 0;

  /* on foot */
  private readonly pos = new THREE.Vector3(SPAWN.x, 0, SPAWN.z);
  private yaw = SPAWN.yaw;
  private walkX = 0;
  private walkZ = 0;
  private vy = 0;
  private grounded = true;
  private jump = false;
  private waving = 0;

  /* cars */
  private mode: GameMode = "foot";
  private car: Vehicle | null = null;
  private readonly parked: Vehicle[] = [];
  private near: { v: Vehicle; t: TrafficCar | null } | null = null;
  private readonly hazards: RoadHazard[] = [];
  private drifting = false;
  private driftTime = 0;
  private driftHold = 0;
  private readonly skid: Array<[number, number] | null> = [null, null];
  private puff = 0;
  private crashes = 0;
  private shake = 0;
  private squat = 0;

  /* people hit */
  private readonly feed: FeedItem[] = [];
  private feedId = 0;

  /* GPS */
  private waypoint: { x: number; z: number } | null = null;
  private route: RouteResult | null = null;
  private routeAge = 0;
  private arrivedAt = 0;
  private readonly beacon = new THREE.Group();

  /* input */
  private readonly keys = new Set<string>();
  private readonly stick = { x: 0, y: 0 };
  private touchRun = false;
  private touchBrake = false;

  /* camera */
  private readonly target = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly fromLook = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly look = new THREE.Vector3(70, 46, 110);
  private began = performance.now();
  private started: Promise<void> | null = null;
  private finishStart: (() => void) | null = null;

  /* combat */
  private readonly mags: Record<WeaponId, { mag: number; reserve: number }> = {
    fists: { mag: 0, reserve: 0 },
    pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve },
    smg: { mag: WEAPONS.smg.mag, reserve: WEAPONS.smg.reserve },
    shotgun: { mag: WEAPONS.shotgun.mag, reserve: WEAPONS.shotgun.reserve },
  };
  private weapon: WeaponId = "fists";
  private fireCool = 0;
  private reloadT = 0;
  private reloadTotal = 1;
  private fireHeld = false;
  private keyFire = false;
  private aimHeld = false;
  private touchCombat = false;
  private aiming = false;
  private bloom = 0;
  private hitMark = 0;
  private heroKick = 0;
  private playerHp = 100;
  private healthFlash = 0;
  private hurtAt = -1e9;
  private down = false;
  private downT = 0;
  private wanted = 0;
  private heat = 0;
  private crimeAge = 99;
  private noFire = 0;
  private readonly rayDir = new THREE.Vector3();
  private readonly shotDir = new THREE.Vector3();
  private readonly muzzlePos = new THREE.Vector3();

  /* sound */
  private audio: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private screech: GainNode | null = null;
  private motor: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;

  constructor(private readonly container: HTMLElement) {
    const flags = window as unknown as { __VELA_TEST__?: boolean; __VELA_FORCE_HIGH_FX__?: boolean; __vela?: unknown };
    const soft = !flags.__VELA_FORCE_HIGH_FX__ && OpenWorldGame.isSoftware();
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = !soft;
    const el = this.renderer.domElement;
    el.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    el.setAttribute("aria-label", "Vela Bay 3D game viewport");
    container.appendChild(el);

    this.scene.fog = new THREE.FogExp2(HAZE.getHex(), 0.00062);
    this.world = buildWorld(this.scene, this.renderer, soft);
    setMapFootprints(this.world.grid.all);
    this.effects = new EffectsSystem(this.scene);
    this.post = new PostFX(this.renderer, this.scene, this.camera);
    this.buildBeacon();

    this.cam = new CameraRig(
      el,
      this.camera,
      (x, y, z, dx, dy, dz, max) => this.world.grid.ray({ x, y, z }, dx, dy, dz, max),
      (x, z) => groundY(x, z),
    );

    try {
      const savedLook = Number(localStorage.getItem(LOOK_KEY));
      if (Number.isFinite(savedLook) && savedLook > 0) this.cam.setSensitivity(savedLook);
    } catch {
      /* storage may be blocked */
    }

    this.rig = createCharacterRig();
    this.scene.add(this.rig.root);
    this.pos.y = groundY(this.pos.x, this.pos.z);

    this.fleet = new Fleet(this.scene, soft);
    const hero = new Vehicle("sports", "#e0561d", "Kestrel GT");
    hero.place(SPAWN.carX, SPAWN.carZ, SPAWN.carYaw, 0);
    this.park(hero);
    for (const s of this.world.parkingSpots.slice(0, PARKED)) {
      const { type, color } = randomCar(Math.random);
      const v = new Vehicle(type === "taxi" ? "sedan" : type, type === "taxi" ? "#c9ccce" : color);
      v.place(s.x, s.z, s.yaw + (Math.random() - 0.5) * 0.05, groundY(s.x, s.z));
      this.park(v);
    }
    this.traffic = new TrafficSystem(this.fleet);
    this.traffic.spawnInitial(62, { x: SPAWN.carX, z: SPAWN.carZ });
    this.npcs = new NpcSystem(this.scene, this.world);

    window.addEventListener("keydown", this.onKey, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.release);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("contextmenu", this.onContext);
    document.addEventListener("pointerlockchange", this.onLockChange);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);

    let saved: string | null = null;
    try {
      saved = localStorage.getItem(SETTINGS);
    } catch {
      /* storage may be blocked */
    }
    if (soft) {
      this.manual = true;
      this.quality = "low";
      this.ladder = 4;
      this.applyQuality();
    } else if (saved === "high" || saved === "medium" || saved === "low") this.setQuality(saved);
    else this.applyQuality();
    if (flags.__VELA_TEST__) flags.__vela = this;
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Software rasterisers get the light path from the start. */
  private static isSoftware(): boolean {
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    } catch {
      return false;
    }
  }

  private park(v: Vehicle): void {
    v.role = "parked";
    this.parked.push(v);
    this.fleet.add(v);
  }

  /* ================================================================ */
  /*  Quality                                                          */
  /* ================================================================ */

  getQuality(): Quality {
    return this.quality;
  }

  setQuality(q: Quality): void {
    this.manual = true;
    this.quality = q;
    this.ladder = q === "high" ? 0 : q === "medium" ? 2 : 4;
    this.applyQuality();
    try {
      localStorage.setItem(SETTINGS, q);
    } catch {
      /* fine without it */
    }
  }

  private applyQuality(): void {
    const shadows = this.quality !== "low";
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const q of Array.isArray(m) ? m : m ? [m] : []) q.needsUpdate = true;
      });
    }
    this.resize();
  }

  private resize(): void {
    if (this.dead) return;
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.quality === "high" ? 2 : 1.5) * LADDER[this.ladder][1];
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post.configure(this.quality, w, h, ratio);
    this.effects.setScale((h * ratio * 0.5) / Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private watchFrameRate(dt: number): void {
    if (this.manual || dt > 1) return;
    this.frames++;
    this.frameTime += dt;
    if (this.frameTime < 3) return;
    const fps = this.frames / this.frameTime;
    this.frames = this.frameTime = 0;
    if (fps < 36 && this.ladder < LADDER.length - 1) {
      this.ladder++;
      this.quality = LADDER[this.ladder][0];
      this.applyQuality();
    }
  }

  /* ================================================================ */
  /*  Input                                                            */
  /* ================================================================ */

  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.phase !== "playing" || this.paused) return;
    if (!/^(Key[WASDEGHFCVZXR]|Digit[1-4]|Comma|Period|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space)$/.test(e.code)) return;
    e.preventDefault();
    this.wakeAudio();
    if (e.code === "KeyV") return void (e.repeat || this.recenterView());
    if (e.code === "KeyE") return void (e.repeat || this.triggerInteract());
    if (e.code === "KeyG" || e.code === "KeyH") return void (e.repeat || (this.car ? this.triggerHorn() : this.triggerGreet()));
    if (e.code === "KeyR") return void (e.repeat || this.triggerReload());
    if (e.code === "KeyF") {
      this.keyFire = true;
      return;
    }
    if (e.code.startsWith("Digit")) {
      const slot = Number(e.code.slice(5)) - 1;
      if (slot >= 0 && slot < SLOTS.length) this.selectWeapon(SLOTS[slot]);
      return;
    }
    if (e.code === "Space" && !this.car) return void (e.repeat || (this.jump = true));
    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "KeyF") this.keyFire = false;
    this.keys.delete(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== "playing" || this.paused) return;
    if (document.pointerLockElement !== this.renderer.domElement || performance.now() < this.noFire) return;
    if (e.button === 0) {
      this.fireHeld = true;
      e.preventDefault();
    } else if (e.button === 2) {
      this.aimHeld = true;
      this.wakeAudio();
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.fireHeld = false;
    else if (e.button === 2) this.aimHeld = false;
  };

  private readonly onContext = (e: Event): void => {
    if (this.phase === "playing" && document.pointerLockElement === this.renderer.domElement) e.preventDefault();
  };

  private readonly onLockChange = (): void => {
    // The click that captures the mouse shouldn't also pull the trigger.
    if (document.pointerLockElement === this.renderer.domElement) this.noFire = performance.now() + 280;
    else this.fireHeld = this.aimHeld = false;
  };

  private readonly release = (): void => {
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
    this.touchRun = this.touchBrake = false;
    this.fireHeld = this.keyFire = this.aimHeld = false;
  };

  private axis(neg: string, neg2: string, pos: string, pos2: string, extra: number): number {
    const k = this.keys;
    return clamp((k.has(pos) || k.has(pos2) ? 1 : 0) - (k.has(neg) || k.has(neg2) ? 1 : 0) + extra, -1, 1);
  }

  private get steer(): number {
    return this.axis("KeyA", "ArrowLeft", "KeyD", "ArrowRight", this.stick.x);
  }

  private get drive(): number {
    return this.axis("KeyS", "ArrowDown", "KeyW", "ArrowUp", this.stick.y);
  }

  /* ================================================================ */
  /*  Commands from the interface                                      */
  /* ================================================================ */

  start(): Promise<void> {
    if (this.started) return this.started;
    this.phase = "transition";
    this.began = performance.now();
    this.from.copy(this.camera.position);
    this.fromLook.copy(this.look);
    this.aim(this.target);
    const d = FOOT_DIST * (this.camera.aspect < 0.8 ? 1.35 : 1), sinP = Math.sin(1.3);
    this.to.set(-Math.sin(this.yaw) * sinP * d, Math.cos(1.3) * d, -Math.cos(this.yaw) * sinP * d).add(this.target);
    this.wakeAudio();
    // Capture the mouse right from the Start click, so once the camera has swept
    // in the player only has to move the mouse to look around.
    this.cam.requestLock(true);
    this.started = new Promise((done) => { this.finishStart = done; });
    return this.started;
  }

  setPaused(on: boolean): void {
    this.paused = on;
    if (on) {
      this.release();
      this.hush();
      this.aiming = false;
      this.cam.setEnabled(false);
    }
    this.last = performance.now();
  }

  /** Hold to shoot (or swing) with the current weapon. */
  setFireHeld(on: boolean): void {
    this.fireHeld = on;
    this.touchCombat = true;
    if (on) this.wakeAudio();
  }

  /** Hold to steady the gun: tighter camera and aim towards the reticle. */
  setAimHeld(on: boolean): void {
    this.aimHeld = on;
    this.touchCombat = true;
  }

  cycleWeapon(): void {
    if (this.phase !== "playing" || this.paused) return;
    this.selectWeapon(SLOTS[(SLOTS.indexOf(this.weapon) + 1) % SLOTS.length]);
  }

  triggerReload(): void {
    if (this.phase === "playing" && !this.paused) this.beginReload();
  }

  setTouchMove(x: number, y: number): void {
    this.stick.x = clamp(x, -1, 1);
    this.stick.y = clamp(y, -1, 1);
    if (x || y) this.wakeAudio();
  }

  setTouchSprint(on: boolean): void {
    this.touchRun = on;
  }

  setTouchBrake(on: boolean): void {
    this.touchBrake = on;
  }

  triggerJump(): void {
    if (this.phase === "playing" && !this.paused && !this.car) this.jump = true;
  }

  triggerGreet(): void {
    if (this.phase !== "playing" || this.paused || this.car) return;
    const a = this.npcs.greetTarget(this.pos.x, this.pos.z, 6);
    if (!a) return;
    this.npcs.greet(a);
    this.yaw = Math.atan2(a.x - this.pos.x, a.z - this.pos.z);
    this.waving = 1.8;
  }

  triggerHorn(): void {
    if (this.phase !== "playing" || this.paused || !this.car) return;
    this.wakeAudio();
    this.tone([392, 494], 0.34, 0.085);
    this.npcs.horn(this.car.x, this.car.z);
  }

  triggerInteract(): void {
    if (this.phase !== "playing" || this.paused) return;
    if (this.car) return this.leaveCar();
    this.findCar();
    if (this.near) this.enterCar(this.near.v, this.near.t);
  }

  setWaypoint(x: number, z: number): void {
    const wx = clamp(x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX), wz = clamp(z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
    this.waypoint = { x: wx, z: wz };
    this.arrivedAt = 0;
    this.beacon.visible = true;
    this.beacon.position.set(wx, Math.max(groundY(wx, wz), WATER_Y), wz);
    this.reroute();
  }

  clearWaypoint(): void {
    this.waypoint = this.route = null;
    this.beacon.visible = false;
  }

  /* ================================================================ */
  /*  Sound: everything is synthesised                                 */
  /* ================================================================ */

  private wakeAudio(): void {
    if (this.audio) {
      if (this.audio.state === "suspended") void this.audio.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      this.audio = ctx;
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      const loop = (type: BiquadFilterType, freq: number, q: number, level: number): GainNode => {
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = buf;
        s.loop = true;
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        g.gain.value = level;
        s.connect(f).connect(g).connect(ctx.destination);
        s.start();
        return g;
      };
      loop("lowpass", 240, 0.4, 0.02);
      this.screech = loop("bandpass", 1180, 6, 0);
      const a = ctx.createOscillator(), b = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      a.type = "sawtooth";
      b.type = "square";
      filter.type = "lowpass";
      gain.gain.value = 0;
      a.connect(filter);
      b.connect(filter);
      filter.connect(gain).connect(ctx.destination);
      a.start();
      b.start();
      this.motor = { a, b, filter, gain };
    } catch {
      this.audio = null;
    }
  }

  private hush(): void {
    if (!this.audio) return;
    this.screech?.gain.setTargetAtTime(0, this.audio.currentTime, 0.05);
    this.motor?.gain.gain.setTargetAtTime(0, this.audio.currentTime, 0.08);
  }

  private driveSound(v: Vehicle, throttle: number, squeal: number): void {
    const t = this.audio?.currentTime;
    if (t === undefined || !this.motor) return;
    const s = Math.abs(v.speed) / v.spec.maxSpeed, gears = [0.16, 0.31, 0.5, 0.74, 1.05];
    const g = gears.findIndex((k) => s < k), lo = g > 0 ? gears[g - 1] * 0.72 : 0, hi = gears[g < 0 ? 4 : g];
    const rev = 0.22 + 0.78 * clamp((s - lo) / (hi - lo), 0, 1), on = v.health > 0 ? 1 : 0;
    this.motor.a.frequency.setTargetAtTime(34 + rev * 96, t, 0.05);
    this.motor.b.frequency.setTargetAtTime(17 + rev * 48, t, 0.05);
    this.motor.filter.frequency.setTargetAtTime(220 + rev * 620 + Math.max(0, throttle) * 380, t, 0.06);
    this.motor.gain.gain.setTargetAtTime(on * (0.026 + 0.03 * Math.max(0, throttle) + 0.012 * rev), t, 0.07);
    this.screech?.gain.setTargetAtTime(squeal * 0.13, t, 0.05);
  }

  private tone(freqs: number[], len: number, level: number): void {
    const c = this.audio;
    if (!c) return;
    const g = c.createGain(), f = c.createBiquadFilter(), t = c.currentTime;
    f.type = "lowpass";
    f.frequency.value = 1500;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.02);
    g.gain.setValueAtTime(level, t + len * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    f.connect(g).connect(c.destination);
    for (const q of freqs) {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = q;
      o.connect(f);
      o.start(t);
      o.stop(t + len);
    }
  }

  private thud(k: number, bright: number): void {
    const c = this.audio;
    if (!c || !this.noise) return;
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = "lowpass";
    f.frequency.setValueAtTime(bright, t);
    f.frequency.exponentialRampToValueAtTime(140, t + 0.28);
    g.gain.setValueAtTime(clamp(k, 0.1, 1) * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2 + k * 0.3);
    s.connect(f).connect(g).connect(c.destination);
    s.start(t);
    s.stop(t + 0.6);
  }

  /* ================================================================ */
  /*  Getting in and out                                               */
  /* ================================================================ */

  private findCar(): void {
    this.near = null;
    let bd = 4.4;
    const look = (v: Vehicle, t: TrafficCar | null): void => {
      const d = Math.hypot(v.x - this.pos.x, v.z - this.pos.z);
      if (d < bd) {
        bd = d;
        this.near = { v, t };
      }
    };
    for (const v of this.parked) look(v, null);
    for (const t of this.traffic.cars) look(t.vehicle, t);
  }

  private enterCar(v: Vehicle, t: TrafficCar | null): void {
    if (t) {
      this.traffic.detach(t);
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      this.npcs.eject(v.x + c * 1.9, v.z - s * 1.9, c, -s);
    } else this.parked.splice(this.parked.indexOf(v), 1);
    v.role = "player";
    v.transient = false;
    v.vx = v.vz = v.speed = v.yawRate = v.steerInput = 0;
    this.fleet.personalise(v);
    this.car = v;
    this.mode = "car";
    this.rig.root.visible = false;
    this.near = null;
    this.skid[0] = this.skid[1] = null;
    this.setView(v.yaw + Math.PI, 1.33, DRIVE_DIST);
  }

  private leaveCar(): void {
    const v = this.car;
    if (!v || Math.hypot(v.vx, v.vz) > 9) return;
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw), w = v.spec.width / 2 + 0.6, l = v.spec.length / 2 + 0.7;
    const spot = [[c * w, -s * w], [-c * w, s * w], [-s * l, -c * l], [s * l, c * l]].map(([x, z]) => [v.x + x, v.z + z]).find(([x, z]) => this.canStand(x, z));
    if (!spot) return;
    this.park(v);
    v.braking = false;
    this.car = null;
    this.mode = "foot";
    this.drifting = false;
    this.hush();
    this.pos.set(spot[0], groundY(spot[0], spot[1]), spot[1]);
    this.yaw = v.yaw;
    this.walkX = this.walkZ = this.vy = 0;
    this.grounded = true;
    this.rig.root.visible = true;
    this.setView(Math.atan2(this.camera.position.x - v.x, this.camera.position.z - v.z), 1.3, FOOT_DIST);
  }

  /** Put the camera at an azimuth / polar angle / distance around the current subject. */
  private setView(az: number, polar: number, dist: number): void {
    this.aim(this.target);
    this.cam.setView(az, polar, dist, this.target);
  }

  /** Put the camera straight behind the character or the car (V). */
  recenterView(): void {
    if (this.phase !== "playing" || this.paused) return;
    this.cam.recenter(this.car ? this.car.yaw : this.yaw);
  }

  /** Capture the mouse so moving it looks around (clicking the world does this too). */
  requestMouseLook(): void {
    this.cam.requestLock();
  }

  getLookSensitivity(): number {
    return this.cam.getSensitivity();
  }

  setLookSensitivity(v: number): void {
    this.cam.setSensitivity(v);
    try {
      localStorage.setItem(LOOK_KEY, String(this.cam.getSensitivity()));
    } catch {
      /* optional */
    }
  }

  /* ================================================================ */
  /*  On foot                                                          */
  /* ================================================================ */

  private canStand(x: number, z: number): boolean {
    if (x < WORLD_BOUNDS.minX || x > WORLD_BOUNDS.maxX || z < WORLD_BOUNDS.minZ || z > WORLD_BOUNDS.maxZ) return false;
    if (pierSurfaceY(x, z) === null && terrainHeight(x, z) < WATER_Y - 1.1) return false;
    return !this.world.grid.blocked(x, z, 0.34);
  }

  private walk(dt: number): void {
    this.aim(this.target);
    const ix = this.steer, iz = this.drive;
    const a = Math.atan2(this.target.x - this.camera.position.x, this.target.z - this.camera.position.z), s = Math.sin(a), c = Math.cos(a);
    const m = Math.min(1, Math.hypot(ix, iz)), run = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touchRun;
    const wade = pierSurfaceY(this.pos.x, this.pos.z) === null && terrainHeight(this.pos.x, this.pos.z) < WATER_Y - 0.2 ? 0.5 : 1;
    const top = (run ? 6.6 : 3.4) * wade * m;
    const l = Math.hypot(ix, iz) || 1, wx = ((s * iz - c * ix) / l) * top, wz = ((c * iz + s * ix) / l) * top;
    const k = 1 - Math.exp(-(this.grounded ? 11 : 3) * dt);
    this.walkX += (wx - this.walkX) * k;
    this.walkZ += (wz - this.walkZ) * k;
    if (m > 0.05) {
      this.yaw = dampAngle(this.yaw, Math.atan2(wx, wz), 11, dt);
      this.waving = 0;
    }
    if (this.canStand(this.pos.x + this.walkX * dt, this.pos.z)) this.pos.x += this.walkX * dt;
    else this.walkX = 0;
    if (this.canStand(this.pos.x, this.pos.z + this.walkZ * dt)) this.pos.z += this.walkZ * dt;
    else this.walkZ = 0;

    // Cars, trees and posts are solid to people.
    const shove = (v: Vehicle): void => {
      const dx = this.pos.x - v.x, dz = this.pos.z - v.z;
      if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || this.pos.y > v.y + 1) return;
      const f = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw), q = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
      const pf = v.spec.length / 2 + 0.3 - Math.abs(f), pq = v.spec.width / 2 + 0.3 - Math.abs(q);
      if (pf <= 0 || pq <= 0) return;
      const nf = pf < pq ? Math.sign(f) * pf : 0, nq = pf < pq ? 0 : Math.sign(q) * pq;
      this.pos.x += Math.sin(v.yaw) * nf + Math.cos(v.yaw) * nq;
      this.pos.z += Math.cos(v.yaw) * nf - Math.sin(v.yaw) * nq;
    };
    for (const v of this.parked) shove(v);
    for (const t of this.traffic.cars) shove(t.vehicle);
    this.world.props.near(this.pos.x, this.pos.z, 0.32, (p) => {
      const dx = this.pos.x - p.x, dz = this.pos.z - p.z, d = Math.hypot(dx, dz) || 0.01, o = p.r + 0.3 - d;
      if (o > 0) {
        this.pos.x += (dx / d) * o;
        this.pos.z += (dz / d) * o;
      }
    });

    const floor = groundY(this.pos.x, this.pos.z);
    if (this.jump && this.grounded) {
      this.vy = 5.4;
      this.grounded = false;
    }
    this.jump = false;
    if (!this.grounded) {
      this.vy -= 15 * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= floor) {
        this.pos.y = floor;
        this.grounded = true;
      }
    } else if (this.pos.y - floor > 0.6) {
      this.grounded = false;
      this.vy = 0;
    } else this.pos.y += (floor - this.pos.y) * Math.min(1, 16 * dt);

  }

  /* ================================================================ */
  /*  Driving and collisions                                           */
  /* ================================================================ */

  private roll(dt: number): void {
    const v = this.car;
    if (!v) return;
    const input = { throttle: this.drive, steer: this.steer, handbrake: this.keys.has("Space") || this.touchBrake };
    const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
    let slide = 0, screech = false, drift = false, before = v.speed;
    for (let k = 0; k < n; k++) {
      const [gx, gz] = isRoadAt(v.x, v.z) ? [0, 0] : terrainGradient(v.x, v.z, 1.6);
      const r = stepCar(v, input, isFirmAt(v.x, v.z), -8.4 * (gx * Math.sin(v.yaw) + gz * Math.cos(v.yaw)), h);
      slide = Math.max(slide, Math.abs(r.slip));
      screech ||= r.screech;
      drift ||= r.drifting;
      this.travel(v, h);
      this.contacts(v, true);
    }
    this.squat += (clamp((v.speed - before) / dt, -14, 9) * -0.0052 - this.squat) * Math.min(1, 7 * dt);
    this.settle(v, dt, this.squat, clamp(v.speed * v.yawRate * 0.0044, -0.075, 0.075));
    before = v.speed;

    if (drift) {
      this.driftHold = 0.45;
      this.driftTime += dt;
      this.drifting = true;
    } else if ((this.driftHold -= dt) <= 0) {
      this.drifting = false;
      this.driftTime = 0;
    }
    const mark = screech && this.world.grid !== null && isFirmAt(v.x, v.z);
    this.tyres(v, mark, slide, dt);
    this.driveSound(v, input.throttle, mark ? clamp(0.3 + slide * 0.12, 0, 1) : 0);
    if (v.health < 45 && (this.puff -= dt) <= 0) {
      this.puff = v.health < 15 ? 0.06 : 0.14;
      const f = v.spec.length * 0.4;
      this.effects.emitSmoke(v.x + Math.sin(v.yaw) * f, v.y + 0.95, v.z + Math.cos(v.yaw) * f, 1, v.health < 20, 0.4);
    }
  }

  /** Integrate position; deep water and the pier turn cars back. */
  private travel(v: Vehicle, dt: number): void {
    const x = v.x + v.vx * dt, z = v.z + v.vz * dt;
    const sunk = terrainHeight(x, z) < WATER_Y - 0.35 && terrainHeight(x, z) < terrainHeight(v.x, v.z);
    const pier = x < PIER.rampX0 - 1 && x > PIER.deckX1 - 12 && Math.abs(z - PIER.z) < PIER.halfW + 1.6;
    const edge = x < WORLD_BOUNDS.minX || x > WORLD_BOUNDS.maxX || z < WORLD_BOUNDS.minZ || z > WORLD_BOUNDS.maxZ;
    if (sunk || pier || edge) {
      v.vx *= -0.2;
      v.vz *= -0.2;
      return;
    }
    v.x = x;
    v.z = z;
  }

  private contacts(v: Vehicle, isPlayer: boolean): void {
    const half = v.spec.length / 2, R = v.spec.width / 2 - 0.02;
    for (const o of [half - R, 0, R - half]) {
      this.world.grid.near(v.x + Math.sin(v.yaw) * o, v.z + Math.cos(v.yaw) * o, R, (c) => {
        const px = v.x + Math.sin(v.yaw) * o, pz = v.z + Math.cos(v.yaw) * o;
        const qx = clamp(px, c.minX, c.maxX), qz = clamp(pz, c.minZ, c.maxZ);
        let nx = px - qx, nz = pz - qz, d = Math.hypot(nx, nz);
        if (d >= R) return;
        if (d < 1e-4) {
          const gaps = [px - c.minX, c.maxX - px, pz - c.minZ, c.maxZ - pz], m = Math.min(...gaps), i = gaps.indexOf(m);
          nx = i === 0 ? -1 : i === 1 ? 1 : 0;
          nz = i === 2 ? -1 : i === 3 ? 1 : 0;
          d = -m;
        } else {
          nx /= d;
          nz /= d;
        }
        this.bounce(v, qx, qz, nx, nz, R - d, isPlayer);
      });
    }
    this.world.props.near(v.x, v.z, half + 0.3, (p) => {
      const dx = p.x - v.x, dz = p.z - v.z, s = Math.sin(v.yaw), c = Math.cos(v.yaw);
      const f = dx * s + dz * c, l = dx * c - dz * s;
      const ox = l - clamp(l, -R, R), oz = f - clamp(f, -half, half), d = Math.hypot(ox, oz);
      if (d >= p.r) return;
      const toward = d > 1e-4 ? [(ox / d) * c + (oz / d) * s, (-ox / d) * s + (oz / d) * c] : [Math.sign(f) * s, Math.sign(f) * c];
      const speed = v.vx * toward[0] + v.vz * toward[1];
      if (!p.solid && speed > 2) {
        this.world.props.knock(p, v.vx, v.vz);
        v.vx *= 0.93;
        v.vz *= 0.93;
        this.effects.emitSparks(p.x, v.y + 0.5, p.z, -toward[0], -toward[1], 8);
        if (isPlayer) {
          this.shake = Math.max(this.shake, 0.25);
          this.thud(0.35, 1500);
          v.health = Math.max(0, v.health - 1);
        }
      } else this.bounce(v, p.x - toward[0] * p.r, p.z - toward[1] * p.r, -toward[0], -toward[1], p.r - d, isPlayer);
    });
    for (const o of this.parked) if (o !== v) this.clash(v, o, isPlayer);
    for (const t of [...this.traffic.cars]) if (t.vehicle !== v) this.clash(v, t.vehicle, isPlayer);
    if (this.car && this.car !== v) this.clash(v, this.car, false);
  }

  /** Contact with something that won't move. */
  private bounce(v: Vehicle, cx: number, cz: number, nx: number, nz: number, depth: number, isPlayer: boolean): void {
    v.x += nx * depth;
    v.z += nz * depth;
    const rx = cx - v.x, rz = cz - v.z, arm = rz * nx - rx * nz;
    const vn = (v.vx + v.yawRate * rz) * nx + (v.vz - v.yawRate * rx) * nz;
    if (vn >= 0) return;
    const j = (-1.18 * vn) / (1 + (arm * arm) / 2.1);
    v.vx += nx * j;
    v.vz += nz * j;
    v.yawRate += (arm * j) / 2.1;
    const t = Math.abs(vn) * 0.12, along = v.vx * -nz + v.vz * nx;
    v.vx -= -nz * clamp(along, -t, t);
    v.vz -= nx * clamp(along, -t, t);
    v.speed = v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw);
    if (-vn > 2.6) this.damage(v, -vn, cx, cz, -nx, -nz, isPlayer);
  }

  /** Two cars: each is three discs; momentum is shared by mass. */
  private clash(a: Vehicle, b: Vehicle, isPlayer: boolean): void {
    if (Math.abs(a.x - b.x) > 6 || Math.abs(a.z - b.z) > 6) return;
    const ra = a.spec.width / 2, rb = b.spec.width / 2, la = a.spec.length / 2 - ra, lb = b.spec.length / 2 - rb;
    let best = 0, nx = 0, nz = 0, cx = 0, cz = 0;
    for (const i of [-la, 0, la]) for (const j of [-lb, 0, lb]) {
      const ax = a.x + Math.sin(a.yaw) * i, az = a.z + Math.cos(a.yaw) * i, bx = b.x + Math.sin(b.yaw) * j, bz = b.z + Math.cos(b.yaw) * j;
      const d = Math.hypot(ax - bx, az - bz) || 0.01, p = ra + rb - d;
      if (p > best) {
        best = p;
        nx = (ax - bx) / d;
        nz = (az - bz) / d;
        cx = bx + nx * rb;
        cz = bz + nz * rb;
      }
    }
    if (best <= 0) return;
    if (b.role === "traffic") {
      b.vx = Math.sin(b.yaw) * b.speed;
      b.vz = Math.cos(b.yaw) * b.speed;
    }
    const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz, hit = -vn;
    if (b.role === "traffic" && hit < 0.5) {
      a.x += nx * best;
      a.z += nz * best;
      return;
    }
    if (b.role === "traffic") this.loosen(b);
    const ma = a.spec.mass, mb = b.spec.mass, all = ma + mb;
    a.x += nx * best * (mb / all);
    a.z += nz * best * (mb / all);
    b.x -= nx * best * (ma / all);
    b.z -= nz * best * (ma / all);
    if (hit <= 0) return;
    const j = (1.2 * hit * ma * mb) / all;
    a.vx += (nx * j) / ma;
    a.vz += (nz * j) / ma;
    b.vx -= (nx * j) / mb;
    b.vz -= (nz * j) / mb;
    a.yawRate += (((cz - a.z) * nx - (cx - a.x) * nz) * j) / ma / 3.2;
    b.yawRate -= (((cz - b.z) * nx - (cx - b.x) * nz) * j) / mb / 3.2;
    a.speed = a.vx * Math.sin(a.yaw) + a.vz * Math.cos(a.yaw);
    if (hit > 2.6) {
      this.damage(a, hit * (mb / all) * 1.6, cx, cz, -nx, -nz, isPlayer);
      this.damage(b, hit * (ma / all) * 1.6, cx, cz, nx, nz, b === this.car);
    }
  }

  private loosen(v: Vehicle): void {
    const t = this.traffic.cars.find((c) => c.vehicle === v);
    if (!t) return;
    this.traffic.detach(t);
    v.role = "parked";
    v.transient = true;
    this.parked.push(v);
  }

  /** Dents, sparks, sound. (dx, dz) points from the car towards what it hit. */
  private damage(v: Vehicle, hit: number, cx: number, cz: number, dx: number, dz: number, isPlayer: boolean): void {
    v.health = Math.max(0, v.health - clamp((hit - 2.4) * 2.3, 0, 44));
    this.fleet.personalise(v);
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), rx = cx - v.x, rz = cz - v.z;
    v.dent(rx * c - rz * s, 0.66, rx * s + rz * c, -(dx * c - dz * s), -(dx * s + dz * c), 0.8 + hit * 0.055, Math.min(0.36, 0.035 * hit));
    this.effects.emitSparks(cx, v.y + 0.55, cz, -dx, -dz, 6 + hit * 2.4);
    this.effects.emitSmoke(cx, v.y + 0.6, cz, 1 + hit * 0.35, false, 0.7);
    if (!isPlayer) return;
    this.shake = Math.max(this.shake, Math.min(1, hit / 13));
    this.crashes++;
    this.thud(hit / 13, 2400);
    if (hit > 5) this.npcs.crash(cx, cz);
  }

  /** Follow kerbs and hills with all four wheels; lean with the forces. */
  private settle(v: Vehicle, dt: number, pitch = 0, lean = 0): void {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), l = v.spec.wheelBase / 2, w = v.spec.width / 2 - 0.13;
    const at = (f: number, q: number): number => groundY(v.x + s * f + c * q, v.z + c * f - s * q);
    const fl = at(l, w), fr = at(l, -w), rl = at(-l, w), rr = at(-l, -w);
    const k = 1 - Math.exp(-15 * dt);
    v.y += ((fl + fr + rl + rr) / 4 - v.y) * k;
    v.pitch += (-Math.atan2((fl + fr - rl - rr) / 2, l * 2) + pitch - v.pitch) * k;
    v.roll += (Math.atan2((fl + rl - fr - rr) / 2, w * 2) + lean - v.roll) * k;
  }

  /** Parked and knocked-loose cars slide to a stop. */
  private coast(dt: number): void {
    const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
    for (let i = this.parked.length - 1; i >= 0; i--) {
      const v = this.parked[i], s = Math.hypot(v.vx, v.vz);
      if (s < 0.02 && Math.abs(v.yawRate) < 0.02) {
        if (v.transient && Math.hypot(v.x - x, v.z - z) > 320) {
          this.fleet.remove(v);
          this.parked.splice(i, 1);
        }
        continue;
      }
      const k = s > 0 ? Math.max(0, s - (isFirmAt(v.x, v.z) ? 6 : 9) * dt) / s : 0;
      v.vx *= k;
      v.vz *= k;
      v.yawRate *= Math.exp(-2.6 * dt);
      v.yaw += v.yawRate * dt;
      v.spin += ((v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw)) / v.spec.wheelR) * dt;
      this.travel(v, dt);
      if (s > 0.6) this.contacts(v, false);
      if (s * k < 0.05) v.vx = v.vz = 0;
      if (Math.abs(v.yawRate) < 0.03) v.yawRate = 0;
      this.settle(v, dt);
    }
  }

  private tyres(v: Vehicle, on: boolean, slide: number, dt: number): void {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), l = v.spec.wheelBase / 2, w = v.spec.width / 2 - 0.13;
    this.puff -= dt;
    [w, -w].forEach((q, i) => {
      const x = v.x - s * l + c * q, z = v.z - c * l - s * q, was = this.skid[i];
      if (!on) {
        this.skid[i] = null;
        return;
      }
      if (was && Math.hypot(x - was[0], z - was[1]) < 0.28) return;
      if (was) this.effects.addSkid(was[0], was[1], x, z, v.y + 0.018, 0.2, clamp(0.25 + slide * 0.07, 0.25, 0.75));
      this.skid[i] = [x, z];
      if (slide > 1.5 && i === Math.floor(this.time * 30) % 2) this.effects.emitSmoke(x, v.y + 0.15, z, 1, false, 0.3);
    });
  }

  /* ================================================================ */
  /*  City life                                                        */
  /* ================================================================ */

  private live(dt: number): void {
    const v = this.car, x = v ? v.x : this.pos.x, z = v ? v.z : this.pos.z;
    const hitters: Hitter[] = [], cars: Array<{ x: number; z: number; vx: number; vz: number }> = [];
    const hit = (q: Vehicle, player: boolean): void => {
      hitters.push({ x: q.x, z: q.z, yaw: q.yaw, hl: q.spec.length / 2, hw: q.spec.width / 2, vx: q.vx, vz: q.vz, player });
    };
    if (v) hit(v, true);
    for (const p of this.parked) if (Math.hypot(p.vx, p.vz) > 1.5) hit(p, true);
    for (const t of this.traffic.cars) cars.push({ x: t.vehicle.x, z: t.vehicle.z, vx: Math.sin(t.yaw) * t.speed, vz: Math.cos(t.yaw) * t.speed });
    if (v) cars.push(v);
    const dir = this.camera.getWorldDirection(this.focus);
    const py = v ? v.y + 0.9 : this.pos.y + 1.05;
    this.npcs.step(dt, { px: x, py, pz: z, wanted: this.wanted, inCar: !!v, footSpeed: v ? 0 : Math.hypot(this.walkX, this.walkZ), camX: dir.x, camZ: dir.z, hitters, cars });
    for (const e of this.npcs.events) {
      if (e.type === "vanish") {
        this.effects.emitSmoke(e.x, e.y + 0.3, e.z, 5, false, 0.9);
        continue;
      }
      if (e.type === "shoot") {
        this.policeShot(e, x, py, z);
        continue;
      }
      if (!e.byPlayer) continue;
      this.feed.push({ id: ++this.feedId, kind: e.type, label: e.label, damage: e.damage, hp: e.hp, at: performance.now() });
      if (this.feed.length > 4) this.feed.shift();
      if (this.car) {
        this.car.vx *= 0.95;
        this.car.vz *= 0.95;
      }
      this.shake = Math.max(this.shake, Math.min(0.5, 0.12 + e.damage * 0.004));
      this.thud(0.3 + e.damage * 0.005, 620);
    }
    this.npcs.events.length = 0;

    this.hazards.length = 0;
    this.npcs.hazards(this.hazards);
    if (!v && isRoadAt(x, z)) this.hazards.push({ x, z, radius: 0.7 });
    for (const p of this.parked) if (isRoadAt(p.x, p.z)) this.hazards.push({ x: p.x, z: p.z, radius: 1.25 });
    this.traffic.update(dt, v, { x, z }, this.hazards);
  }

  /* ================================================================ */
  /*  Combat                                                           */
  /* ================================================================ */

  private selectWeapon(id: WeaponId): void {
    if (id === this.weapon) return;
    this.weapon = id;
    this.reloadT = 0;
    this.fireCool = Math.min(this.fireCool, 0.16);
    this.bloom = 0;
    this.wakeAudio();
    this.tone([id === "fists" ? 160 : 300], 0.05, 0.03);
  }

  private beginReload(): void {
    if (this.car || this.down || this.reloadT > 0) return;
    const w = WEAPONS[this.weapon], m = this.mags[this.weapon];
    if (w.kind !== "gun" || m.mag >= w.mag || m.reserve <= 0) return;
    this.reloadT = this.reloadTotal = w.reload;
    this.fireCool = Math.max(this.fireCool, 0.12);
    this.tone([760, 520], 0.07, 0.03);
  }

  private finishReload(): void {
    this.reloadT = 0;
    const w = WEAPONS[this.weapon], m = this.mags[this.weapon];
    if (w.kind !== "gun") return;
    const take = Math.min(w.mag - m.mag, m.reserve);
    m.mag += take;
    m.reserve -= take;
    this.tone([640, 860], 0.06, 0.035);
  }

  /** Heat rises with every crime; stars follow, and fall once things go quiet. */
  private commitCrime(points: number): void {
    if (points <= 0) return;
    this.crimeAge = 0;
    this.heat = Math.min(120, this.heat + points);
    this.syncWanted();
  }

  private syncWanted(): void {
    const w = this.heat <= 0.01 ? 0 : Math.min(5, Math.ceil(this.heat / 20));
    if (w === this.wanted) return;
    this.wanted = w;
    if (w === 0) this.npcs.standDown();
  }

  private policeShot(e: NpcEvent, px: number, py: number, pz: number): void {
    const tx = e.tx ?? px, ty = e.ty ?? py, tz = e.tz ?? pz;
    this.effects.emitTracer(e.x, e.y, e.z, tx, ty, tz);
    this.effects.emitFlash(e.x, e.y + 0.1, e.z, 0.32);
    this.thud(0.5, 3000);
    if (e.damage > 0) {
      if (this.car) this.damage(this.car, 4 + e.damage * 0.35, tx, tz, e.x - tx, e.z - tz, true);
      else this.hurtPlayer(e.damage);
    }
  }

  private hurtPlayer(amount: number): void {
    if (this.down || amount <= 0) return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.healthFlash = 1;
    this.hurtAt = performance.now();
    this.shake = Math.max(this.shake, 0.3);
    this.thud(0.4, 900);
    if (this.playerHp <= 0) this.goDown();
  }

  private goDown(): void {
    this.down = true;
    this.downT = 3.4;
    this.fireHeld = this.keyFire = this.aimHeld = false;
    this.release();
    this.hush();
    this.tone([180, 120], 0.55, 0.08);
  }

  private respawn(): void {
    this.down = false;
    this.grounded = true;
    this.vy = 0;
    this.playerHp = 100;
    this.heat = 0;
    this.wanted = 0;
    this.crimeAge = 99;
    this.healthFlash = 0;
    this.reloadT = 0;
    this.npcs.standDown();
    for (const id of SLOTS) {
      this.mags[id].mag = WEAPONS[id].mag;
      this.mags[id].reserve = WEAPONS[id].reserve;
    }
    this.pos.set(SPAWN.x, groundY(SPAWN.x, SPAWN.z), SPAWN.z);
    this.yaw = SPAWN.yaw;
    this.walkX = this.walkZ = 0;
    this.rig.root.rotation.set(0, this.yaw, 0, "YXZ");
    this.cam.setEnabled(true);
    this.setView(this.yaw + Math.PI, 1.3, FOOT_DIST);
    this.feed.length = 0;
  }

  /** Per-frame combat housekeeping, aiming and the trigger. */
  private combat(dt: number): void {
    this.fireCool = Math.max(0, this.fireCool - dt);
    this.bloom = Math.max(0, this.bloom - dt * 2.4);
    this.hitMark = Math.max(0, this.hitMark - dt * 3.2);
    this.healthFlash = Math.max(0, this.healthFlash - dt * 2.2);
    this.crimeAge += dt;
    if (this.heat > 0 && this.crimeAge > 12) {
      this.heat = Math.max(0, this.heat - 4.2 * dt);
      this.syncWanted();
    }
    if (this.down) {
      this.aiming = false;
      this.downT -= dt;
      if (this.downT <= 0) this.respawn();
      return;
    }
    const w = WEAPONS[this.weapon], gun = w.kind === "gun" && !this.car;
    this.aiming = gun && this.aimHeld;
    if (this.healthFlash <= 0 && this.playerHp < 100 && performance.now() - this.hurtAt > 4500) this.playerHp = Math.min(100, this.playerHp + 7 * dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.finishReload();
    }
    if (this.car) this.aimHeld = false;
    else if (gun && (this.aiming || this.fireHeld || this.keyFire)) {
      // Face where the reticle points, so the gun and the bullets agree.
      this.camera.getWorldDirection(this.focus);
      this.yaw = dampAngle(this.yaw, Math.atan2(this.focus.x, this.focus.z), 15, dt);
    }
    if (!this.car && (this.fireHeld || this.keyFire) && this.fireCool <= 0 && this.reloadT <= 0) this.attack();
  }

  private attack(): void {
    const id = this.weapon, w = WEAPONS[id], m = this.mags[id];
    if (w.kind === "melee") {
      this.fireCool = 1 / w.rate;
      this.heroKick = 1;
      this.shake = Math.max(this.shake, 0.1);
      this.tone([110], 0.05, 0.035);
      this.punch(w);
      return;
    }
    if (m.mag <= 0) {
      this.fireCool = 0.3;
      if (m.reserve > 0) this.beginReload();
      else this.tone([900], 0.04, 0.03);
      return;
    }
    m.mag--;
    this.fireCool = 1 / w.rate;
    this.bloom = Math.min(1, this.bloom + w.bloom);
    this.heroKick = 1;
    this.shake = Math.max(this.shake, w.kick * 0.3);
    this.camera.getWorldDirection(this.rayDir);
    const cam = this.camera.position;
    this.aimAssist(cam, this.rayDir, w.range);
    this.rig.root.updateMatrixWorld(true);
    (w.long ? this.rig.muzzles.long : this.rig.muzzles.pistol).getWorldPosition(this.muzzlePos);
    this.effects.emitFlash(this.muzzlePos.x, this.muzzlePos.y, this.muzzlePos.z, 0.34 + w.kick * 0.3);
    this.gunSound(w);
    // Aiming steadies the gun: a tighter cone, and recoil bloom barely matters.
    const cone = (this.aiming ? 0.3 : 1) * w.spread + this.bloom * (this.aiming ? 0.015 : 0.04);
    for (let i = 0; i < w.pellets; i++) this.fireRay(w, cam, this.scatter(this.rayDir, cone));
    this.commitCrime(w.heat);
  }

  /** Scratch direction inside a cone around `dir`. */
  private scatter(dir: THREE.Vector3, cone: number): THREE.Vector3 {
    const out = this.shotDir, a = Math.random() * Math.PI * 2, r = Math.tan(Math.sqrt(Math.random()) * cone);
    // Perpendicular basis: right = dir × up (fallback for vertical rays), up = right × dir.
    let rx = dir.z, rz = -dir.x, ry = 0;
    const rl = Math.hypot(rx, rz);
    if (rl < 0.05) {
      rx = 1;
      rz = 0;
      ry = 0;
    } else {
      rx /= rl;
      rz /= rl;
    }
    const ux = -rz * dir.y, uy = rz * dir.x - rx * dir.z, uz = rx * dir.y;
    const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
    return out.set(dir.x + rx * ca + ux * sa, dir.y + ry * ca + uy * sa, dir.z + rz * ca + uz * sa).normalize();
  }

  /** Gentle magnetism toward a person under the reticle; generous on touch screens. */
  private aimAssist(origin: THREE.Vector3, dir: THREE.Vector3, range: number): void {
    const cone = this.touchCombat ? 0.2 : 0.035;
    // Never pull a shot that already lands on someone: precise aim, headshots included, stays the player's.
    if (this.traceShot(origin, dir, Math.min(range, 140)).kind === "npc") return;
    let best = cone, hit = false, bx = 0, by = 0, bz = 0;
    for (const a of this.npcs.agents) {
      if (a.hp <= 0) continue;
      const st = a.state;
      if (st === "down" || st === "up" || st === "out") continue;
      const vx = a.x - origin.x, vy = a.y + 1.22 * a.look.height - origin.y, vz = a.z - origin.z, d = Math.hypot(vx, vy, vz);
      if (d < 1.5 || d > range) continue;
      const dot = (vx * dir.x + vy * dir.y + vz * dir.z) / d;
      if (dot < 0.9) continue;
      const ang = Math.acos(clamp(dot, -1, 1));
      if (ang > best) continue;
      if (this.world.grid.ray({ x: origin.x, y: origin.y, z: origin.z }, vx / d, vy / d, vz / d, d - 0.7) < d - 0.8) continue;
      best = ang;
      bx = vx / d;
      by = vy / d;
      bz = vz / d;
      hit = true;
    }
    if (hit) dir.set(bx, by, bz);
  }

  /** Nearest thing along the camera ray: a person, a car, a wall or the ground. */
  private traceShot(org: THREE.Vector3, dir: THREE.Vector3, max: number): ShotHit {
    let t = max, kind: ShotHit["kind"] = "none", agent: Agent | undefined, vehicle: Vehicle | undefined, head = false;
    const tb = this.world.grid.ray({ x: org.x, y: org.y, z: org.z }, dir.x, dir.y, dir.z, max);
    if (tb < t) {
      t = tb;
      kind = "static";
    }
    for (let s = 2.5; s < Math.min(t, max); s += 1.25) {
      if (org.y + dir.y * s <= groundY(org.x + dir.x * s, org.z + dir.z * s)) {
        t = s;
        kind = "ground";
        break;
      }
    }
    for (const a of this.npcs.agents) {
      if (a.hp <= 0) continue;
      const st = a.state;
      if (st === "out") continue;
      const ox = org.x - a.x, oz = org.z - a.z;
      if (Math.abs(ox) > t + 1.2 || Math.abs(oz) > t + 1.2) continue;
      if (st === "down" || st === "up") {
        // Someone already on the ground is a low target: no head shots, but they can be finished.
        const gy = org.y - (a.y + 0.3), gb = ox * dir.x + gy * dir.y + oz * dir.z, gc = ox * ox + gy * gy + oz * oz - 0.5 * 0.5;
        if (gb < 0 && gb * gb - gc >= 0) {
          const sHit = -gb - Math.sqrt(gb * gb - gc);
          if (sHit > 0.2 && sHit < t) {
            t = sHit;
            kind = "npc";
            agent = a;
            head = false;
          }
        }
        continue;
      }
      const h = a.look.height;
      // Torso, then head (a little sphere above it).
      const by = org.y - (a.y + 1.18 * h);
      const b = ox * dir.x + by * dir.y + oz * dir.z;
      const c = ox * ox + by * by + oz * oz - 0.37 * 0.37;
      let body = -1;
      if (b < 0 && b * b - c >= 0) {
        const sHit = -b - Math.sqrt(b * b - c);
        if (sHit > 0.6 && sHit < t) body = sHit;
      }
      const hy = org.y - (a.y + 1.58 * h);
      const bh = ox * dir.x + hy * dir.y + oz * dir.z;
      const ch = ox * ox + hy * hy + oz * oz - 0.175 * 0.175;
      let skull = -1;
      if (bh < 0 && bh * bh - ch >= 0) {
        const sHit = -bh - Math.sqrt(bh * bh - ch);
        if (sHit > 0.6 && sHit < (body > 0 ? body : t)) skull = sHit;
      }
      if (skull > 0) {
        t = skull;
        kind = "npc";
        agent = a;
        head = true;
      } else if (body > 0) {
        t = body;
        kind = "npc";
        agent = a;
        head = false;
      }
    }
    const test = (v: Vehicle): void => {
      const s = this.rayVehicle(org, dir, v, Math.min(t, max));
      if (s > 0.8 && s < t) {
        t = s;
        kind = "vehicle";
        vehicle = v;
        agent = undefined;
        head = false;
      }
    };
    for (const p of this.parked) test(p);
    for (const tc of this.traffic.cars) test(tc.vehicle);
    return { t, kind, agent, vehicle, head };
  }

  /** Slab test against a car's body, in its own frame. */
  private rayVehicle(o: THREE.Vector3, d: THREE.Vector3, v: Vehicle | null, max: number): number {
    if (!v) return 0;
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), ox = o.x - v.x, oy = o.y - v.y, oz = o.z - v.z;
    const px = [ox * c - oz * s, oy, ox * s + oz * c], dx = [d.x * c - d.z * s, d.y, d.x * s + d.z * c];
    const lo = [-v.spec.width / 2 - 0.04, 0.04, -v.spec.length / 2 - 0.06], hi = [v.spec.width / 2 + 0.04, v.spec.height, v.spec.length / 2 + 0.06];
    let t0 = 0.9, t1 = max;
    for (let k = 0; k < 3; k++) {
      const p = px[k], q = dx[k];
      if (Math.abs(q) < 1e-6) {
        if (p < lo[k] || p > hi[k]) return 0;
        continue;
      }
      let a = (lo[k] - p) / q, b = (hi[k] - p) / q;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return 0;
    }
    return t0;
  }

  private fireRay(w: WeaponDef, org: THREE.Vector3, dir: THREE.Vector3): void {
    const hit = this.traceShot(org, dir, w.range), t = hit.t;
    const ex = org.x + dir.x * t, ey = org.y + dir.y * t, ez = org.z + dir.z * t;
    this.effects.emitTracer(this.muzzlePos.x, this.muzzlePos.y, this.muzzlePos.z, ex, ey, ez);
    if (hit.kind === "npc" && hit.agent) {
      const a = hit.agent, cop = a.cop;
      const falloff = clamp(1 - (t / w.range) * 0.45, 0.55, 1);
      const dmg = Math.max(1, Math.round(w.damage * falloff * (hit.head ? w.headMul : 1)));
      this.npcs.shoot(a, dmg, dir.x, dir.z);
      const dead = a.hp <= 0;
      this.hitMark = 1;
      this.effects.emitSmoke(ex, ey, ez, 2, false, 0.25);
      this.effects.emitSparks(ex, ey, ez, -dir.x, -dir.z, hit.head ? 4 : 3);
      this.thud(0.3, 1500);
      // Wounding someone is one star's worth; killing a civilian two, an officer three.
      this.commitCrime(cop ? (dead ? 40 : 16) : dead ? 23 : 9);
    } else if (hit.kind === "vehicle" && hit.vehicle) {
      const v = hit.vehicle;
      this.damage(v, w.vehicle, ex, ez, -dir.x, -dir.z, v === this.car);
      if (v !== this.car) this.commitCrime(1.5);
    } else if (hit.kind !== "none") {
      this.effects.emitSparks(ex, ey, ez, -dir.x, -dir.z, 3);
      this.effects.emitSmoke(ex, ey, ez, 1, false, 0.25);
    }
  }

  /** Bare-knuckle swing at whomever is in front. */
  private punch(w: WeaponDef): void {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let victim: Agent | null = null, bd = w.range + 0.35;
    for (const a of this.npcs.agents) {
      if (a.hp <= 0) continue;
      const st = a.state;
      if (st === "down" || st === "up" || st === "out") continue;
      const dx = a.x - this.pos.x, dz = a.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d > bd || d < 0.01 || (dx * fx + dz * fz) / d < 0.4) continue;
      bd = d;
      victim = a;
    }
    if (!victim) return;
    const cop = victim.cop;
    this.npcs.shoot(victim, w.damage, fx, fz);
    this.hitMark = 1;
    this.effects.emitSmoke(victim.x - fx * 0.3, victim.y + 1.15, victim.z - fz * 0.3, 2, false, 0.3);
    this.thud(0.38, 520);
    this.commitCrime(cop ? 18 : 8);
  }

  private gunSound(w: WeaponDef): void {
    const c = this.audio;
    if (!c || !this.noise) return;
    const t = c.currentTime, sd = w.sound, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noise;
    src.playbackRate.value = sd.rate;
    f.type = "lowpass";
    f.frequency.setValueAtTime(sd.bright, t);
    f.frequency.exponentialRampToValueAtTime(240, t + sd.len);
    g.gain.setValueAtTime(sd.level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + sd.len);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + sd.len + 0.03);
    if (sd.thump > 0) {
      const o = c.createOscillator(), og = c.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(128, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      og.gain.setValueAtTime(sd.thump, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      o.connect(og).connect(c.destination);
      o.start(t);
      o.stop(t + 0.2);
    }
  }

  /** Carry the gun in hand and pose the hero every frame. */
  private poseHero(dt: number): void {
    this.waving = Math.max(0, this.waving - dt);
    this.heroKick = Math.max(0, this.heroKick - dt * 7);
    if (this.car) return;
    const w = WEAPONS[this.weapon];
    const gun = w.kind === "gun" && !this.down ? (w.long ? "long" : "pistol") : null;
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.set(this.down ? -1.45 : 0, this.yaw, 0, "YXZ");
    if (this.down) this.rig.root.position.y += 0.26;
    this.rig.root.visible = true;
    animateCharacter(this.rig, dt, {
      speed: this.down ? 0 : Math.hypot(this.walkX, this.walkZ),
      airborne: !this.grounded,
      wave: this.waving > 0,
      gun,
      kick: this.heroKick,
    });
    this.rig.root.updateMatrixWorld(true);
  }

  /* ================================================================ */
  /*  GPS                                                              */
  /* ================================================================ */

  private buildBeacon(): void {
    const glow = new THREE.MeshBasicMaterial({ color: 0xb58cff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.6, 90, 20, 1, true), glow);
    pillar.position.y = 45;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.4, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, depthWrite: false }));
    ring.position.y = 0.06;
    this.beacon.add(pillar, ring);
    this.beacon.visible = false;
    this.scene.add(this.beacon);
  }

  private reroute(): void {
    if (!this.waypoint) return;
    const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
    this.route = findRoute(this.traffic.nodes, this.traffic.edges, x, z, this.waypoint.x, this.waypoint.z);
  }

  private navigate(dt: number): void {
    if (!this.waypoint) return;
    const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
    if (Math.hypot(x - this.waypoint.x, z - this.waypoint.z) < 13) {
      this.arrivedAt = performance.now();
      this.tone([523, 659, 784], 0.5, 0.05);
      return this.clearWaypoint();
    }
    if ((this.routeAge -= dt) <= 0) {
      this.routeAge = 0.5;
      this.reroute();
    }
    this.beacon.children[1].scale.setScalar(1 + Math.sin(this.time * 3) * 0.12);
  }

  /* ================================================================ */
  /*  Camera                                                           */
  /* ================================================================ */

  private aim(out: THREE.Vector3): void {
    const v = this.car;
    if (v) out.set(v.x + Math.sin(v.yaw) * 0.5, v.y + 1.2, v.z + Math.cos(v.yaw) * 0.5);
    else out.set(this.pos.x, this.pos.y + 1.52, this.pos.z);
  }

  /** Drive the orbit from keys (Q/R, Z/X, C) and hand the subject to the rig. */
  private updateCamera(raw: number): void {
    const v = this.car;
    this.aim(this.target);
    this.cam.update(Math.min(raw, 0.1), this.target, {
      car: v,
      walking: v ? 0 : Math.hypot(this.walkX, this.walkZ),
      orbit: (this.keys.has("Period") ? 1 : 0) - (this.keys.has("Comma") ? 1 : 0),
      zoom: (this.keys.has("KeyX") ? 1 : 0) - (this.keys.has("KeyZ") ? 1 : 0),
      lookBack: this.keys.has("KeyC"),
      shake: this.shake,
      aim: this.aiming && !this.down && !v,
    });
    const sp = v ? Math.hypot(v.vx, v.vz) : 0;
    this.post.rush = v ? clamp((sp - 17) / 30, 0, 1) * 0.011 : 0;
  }

  /** Draw the frame from the camera the rig just positioned. */
  private present(): void {
    const cam = this.camera;
    this.fleet.sync(cam);
    this.npcs.draw(cam, this.time);
    this.post.render(this.time);
  }

  /* ================================================================ */
  /*  Loop                                                             */
  /* ================================================================ */

  private readonly tick = (now: number): void => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    const raw = Math.max(0.001, (now - this.last) / 1000), dt = Math.min(raw, 0.05);
    this.last = now;
    if (this.phase === "playing" && this.paused) return;
    this.cam.setEnabled(this.phase === "playing" && !this.paused);
    this.time += dt;
    this.shake *= Math.exp(-5 * dt);

    if (this.phase !== "playing") {
      const cam = this.camera, wide = this.phase === "attract";
      if (wide) {
        const t = (now - this.began) / 1000, a = -1.72 + Math.sin(t * 0.035) * 0.3;
        cam.position.set(this.look.x + Math.sin(a) * 590, 84 + Math.sin(t * 0.06) * 8, this.look.z + Math.cos(a) * 590);
        cam.fov = 40;
        cam.near = 4;
        cam.lookAt(this.look);
      } else {
        const t = clamp((now - this.began) / 2600, 0, 1), e = t * t * t * (t * (t * 6 - 15) + 10);
        cam.position.lerpVectors(this.from, this.to, e);
        cam.lookAt(this.focus.lerpVectors(this.fromLook, this.target, e));
        cam.fov = 40 + (FOOT_FOV - 40) * e;
        cam.near = 4 - 3.75 * e;
        if (t >= 1) {
          this.phase = "playing";
          this.cam.setEnabled(true);
          this.setView(this.yaw + Math.PI, 1.3, FOOT_DIST);
          this.finishStart?.();
        }
      }
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      this.live(dt);
      animateCharacter(this.rig, dt, { speed: 0, airborne: false, wave: false });
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      this.world.update(this.time, dt, cam, wide ? this.focus.set(-20, 0, 130) : this.focus.copy(this.pos), wide);
      this.fleet.sync(cam);
      this.npcs.draw(cam, this.time);
      this.post.render(this.time);
      return;
    }

    this.watchFrameRate(raw);
    // Slow machines still simulate in real time, in short slices.
    for (let left = Math.min(raw, 0.25); left > 1e-4; left -= 0.05) {
      const h = Math.min(left, 0.05);
      if (!this.down) {
        if (this.car) this.roll(h);
        else this.walk(h);
      }
      this.coast(h);
      this.live(h);
    }
    if (!this.car) this.findCar();
    this.combat(dt);
    this.effects.update(dt);
    this.navigate(dt);
    this.updateCamera(raw);
    this.poseHero(dt);
    // Centre shadows a little ahead of the view.
    this.camera.getWorldDirection(this.focus).setY(0).normalize().multiplyScalar(38).add(this.target).setY(0);
    this.world.update(this.time, dt, this.camera, this.focus, false);
    this.present();
  };

  /* ================================================================ */
  /*  Data for the interface                                           */
  /* ================================================================ */

  getTelemetry(): Telemetry {
    const v = this.car, x = v ? v.x : this.pos.x, z = v ? v.z : this.pos.z, now = performance.now();
    const who = v ? null : this.npcs.greetTarget(x, z, 4.4);
    return {
      mode: this.mode,
      speedMph: Math.round((v ? Math.hypot(v.vx, v.vz) : Math.hypot(this.walkX, this.walkZ)) * 2.237),
      vehicleName: v ? v.name : null,
      location: this.locationAt(x, z),
      street: streetAt(x, z),
      prompt: !v && this.near ? `Drive the ${this.near.v.name}` : null,
      npcPrompt: who ? `Talk to ${who.label}` : null,
      dialogue: this.npcs.dialogue(),
      drifting: this.drifting,
      driftTime: this.driftTime,
      vehicleHealth: v ? Math.round(v.health) : null,
      wheels: v ? -v.steerAngle * 57.3 : 0,
      mouseLook: this.cam.mouseLooking,
      playerHp: Math.round(this.playerHp),
      down: this.down,
      wanted: this.wanted,
      weapon: this.weapon,
      weaponName: WEAPONS[this.weapon].name,
      mag: this.mags[this.weapon].mag,
      reserve: this.mags[this.weapon].reserve,
      reload: this.reloadT > 0 ? 1 - this.reloadT / this.reloadTotal : 0,
      armed: WEAPONS[this.weapon].kind === "gun",
      aiming: this.aiming,
      hitMark: this.hitMark,
      healthFlash: this.healthFlash,
      bloom: this.bloom,
      crashCount: this.crashes,
      feed: this.feed.filter((f) => now - f.at < 4200),
      waypoint: this.waypoint ? { ...this.waypoint, distance: this.route ? this.route.length : 0, label: this.locationAt(this.waypoint.x, this.waypoint.z) } : null,
      arrivedAt: this.arrivedAt,
    };
  }

  getMapSnapshot(): MapSnapshot {
    const v = this.car;
    return {
      x: v ? v.x : this.pos.x,
      z: v ? v.z : this.pos.z,
      heading: v ? v.yaw : this.yaw,
      mode: this.mode,
      waypoint: this.waypoint,
      route: this.route ? this.route.points : null,
      routeLength: this.route ? this.route.length : 0,
      waypointLabel: this.waypoint ? this.locationAt(this.waypoint.x, this.waypoint.z) : null,
      traffic: this.traffic.cars.map((t) => [t.vehicle.x, t.vehicle.z]),
      parked: this.parked.map((p) => [p.x, p.z]),
      people: this.npcs.agents.filter((a) => a.hp > 0).map((a) => [a.x, a.z]),
    };
  }

  locationAt(x: number, z: number): string {
    if (pierSurfaceY(x, z) !== null) return "Pier 21";
    if (x < -338) return z > 560 ? "Sunset Flats" : z < -250 ? "Crestline Coast" : "Vesper Beach";
    if (z < RING.zMin) return x > 560 ? "Mesa Verde" : "Crestline Hills";
    if (z > RING.zMax) return x > 620 ? "Mesa Verde" : "Sunset Flats";
    if (x > RING.xMax) return "Mesa Verde";
    if (Math.abs(x + 165) < 47 && Math.abs(z - 95) < 47) return "Laurel Park";
    if (Math.abs(x - 165) < 47 && Math.abs(z - 205) < 47) return "Palm Grove";
    if (Math.abs(x - 275) < 47 && Math.abs(z - 315) < 47) return "Marina Green";
    if (z > 260) return x > 330 ? "Marina District" : "Southbank";
    if (x > 330) return "Eastgate";
    if (x > 110) return "Eastside";
    if (x > -110) return z < -70 ? "Midtown" : z < 150 ? "Downtown Vela" : "Midtown South";
    return z < 40 ? "Laurel Heights" : "Civic Quarter";
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.release);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("contextmenu", this.onContext);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.observer.disconnect();
    this.cam.dispose();
    this.effects.dispose();
    this.post.dispose();
    if (this.audio) void this.audio.close().catch(() => undefined);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const q of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) q.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

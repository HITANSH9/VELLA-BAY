import * as THREE from "three";
import { rayAgent, type V3, type Zone } from "./ballistics";
import { CameraRig, type CamMode } from "./camera";
import { CarSound, type DriveState, type Listener, type Passing } from "./carsound";
import { FIST, SEATED_HEAD, animateCharacter, createCharacterRig, poseDriving, type CharacterRig } from "./character";
import { stepCar } from "./driving";
import { EffectsSystem, type SkidEnd } from "./effects";
import { HAZE } from "./environment";
import { PIER, SPAWN, blockNear, districtAt, isPark, streetAt, WORLD_BOUNDS, isFirmAt, isRoadAt, SHOP, VENUES, shopAt, venueLocal, type VenueId, type Venue, type RoadPath } from "./layout";
import { dishGeometry, dishMaterial, sliceGeometry } from "./dishes";
import { EATERIES, ENERGY_MAX, ENERGY_PACE, FED_MAX, MEAL, RECOVER, type Dish, type DishId } from "./food";
import { setMapFootprints } from "./mapcanvas";
import { LOSE_SIGHT, POLICE, NpcSystem, type Agent, type Box, type Hitter, type NpcDialogue, type NpcEvent } from "./npcs";
import { PickupSystem } from "./pickups";
import { PostFX, type Quality } from "./postfx";
import { findRoute, type RouteResult } from "./routing";
import { CombatSfx } from "./sfx";
import { WATER_Y, clamp, groundY, pierSurfaceY, terrainGradient, terrainHeight } from "./terrain";
import { TrafficSystem, dampAngle, type RoadHazard, type TrafficCar } from "./traffic";
import { RACES, type RaceDef } from "./races";
import { BLINK_DUTY, BLINK_HZ, CAR_SPECS, Fleet, TYRE, Vehicle, driverSeat, driverShirt, randomCar, type CarModel } from "./vehicles";
import { COMBO, SLOTS, WEAPONS, falloffAt, type GunId, type WeaponDef, type WeaponId, AID_PRICE, ARMOUR_PRICE, ARMOUR_SOAK, GUNS, START_CASH } from "./weapons";
import { buildWorld, type WorldBuild } from "./world";

export type GameMode = "foot" | "car";
export type { Quality } from "./postfx";

export interface FeedItem {
  id: number;
  kind: "hit" | "out";
  label: string;
  damage: number;
  /** Health left, 0..100 percent. */
  hp: number;
  at: number;
  who: number;
  head: boolean;
}

/** Read every frame by the crosshair overlay; the same object is reused. */
export interface CombatView {
  weapon: WeaponId;
  /** Show the reticle. */
  on: boolean;
  /** Radius of the current cone of fire as a fraction of the view height. */
  spread: number;
  aim: number;
  /** What the shot would meet: `blocked` when something is in front of the muzzle. */
  over: "none" | "foe" | "person" | "blocked";
  hit: number;
  hitKind: "body" | "head" | "kill";
  reload: number;
  empty: boolean;
  /** Where damage is coming from: screen angle (0 = ahead, clockwise) and life 1..0. */
  hurt: Array<{ angle: number; life: number }>;
}

/** HH:MM from world-clock hours. */
function clockOf(hours: number): string {
  const hh = Math.floor(hours) % 24;
  const mm = Math.floor((hours - Math.floor(hours)) * 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export interface Telemetry {
  mode: GameMode;
  speedMph: number;
  photo: boolean;
  vehicleName: string | null;
  /** What the car is worth in dollars: the dearer it is, the rarer it is in the city. */
  vehiclePrice: number | null;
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
  /** Headlights and tail lamps are on. */
  headlights: boolean;
  /** World clock, HH:MM. */
  clock: string;
  /** How wet it is out, 0..1. */
  wet: number;
  /** Which indicator is going: −1 left, 0 neither, 1 right. */
  indicator: -1 | 0 | 1;
  /** True in the lit half of the flash, so the dashboard tell-tale blinks with the lamp. */
  indicatorLit: boolean;
  /** True while the brake lights are lit. */
  brakeLights: boolean;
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
  /** Stars are fading: nobody has eyes on the player. */
  evading: boolean;
  /** The car is on fire and about to go up. */
  burning: boolean;
  downBy: DownBy;
  notice: string | null;
  cash: number;
  /** Body armour left, 0..100. */
  armour: number;
  owned: WeaponId[];
  /** Which kind of counter the player is being served at. */
  shopping: "guns" | "food" | "cars" | null;
  /** Seconds left of quicker recovery and of quicker feet, and what is being eaten. */
  fed: number;
  energy: number;
  eating: { name: string; done: number; drink: boolean } | null;
  /** Fades from 1 after the player is hurt. */
  healthFlash: number;
  crashCount: number;
  feed: FeedItem[];
  waypoint: { x: number; z: number; distance: number; label: string } | null;
  arrivedAt: number;
  /** Street race on offer or in progress: `live` once the flag drops, `pos` 0 while only on offer. */
  race: { name: string; purse: number; pos: number; total: number; pct: number; live: boolean; best: number | null } | null;
  /** Courier work on offer or in progress: `offer` while only pitched, `leftS` the seconds to the deadline. */
  job: { pay: number; distM: number; leftS: number; offer: boolean; mult: number } | null;
  /** Third-person, first-person, or hood camera. */
  camMode: CamMode;
  /** The phone is up. */
  phoneOpen: boolean;
  /** Dawn, morning, noon, dusk, midnight… by the world clock. */
  dayPhase: string;
}

export interface MapSnapshot {
  x: number;
  z: number;
  heading: number;
  /** The way "forward" goes: along the car, or away from the camera on foot. Kept at the top of the minimap. */
  ahead: number;
  mode: GameMode;
  waypoint: { x: number; z: number } | null;
  route: Array<[number, number]> | null;
  routeLength: number;
  waypointLabel: string | null;
  traffic: Array<[number, number]>;
  parked: Array<[number, number]>;
  people: Array<[number, number]>;
  /** Street-race course being run, as [x, z] points; null when no race is live. */
  raceLine: Array<[number, number]> | null;
  photo: boolean;
  /** Start line of the race on offer, within reach; null while a race runs. */
  raceStart: [number, number] | null;
  /** Every race's start line, for pins on the map. */
  raceStarts: Array<[number, number]>;
  /** The car you own, when it is parked somewhere and not the one you are driving. */
  mine: [number, number] | null;
  /** Rivals still on the course, for red dots. */
  raceRivals: Array<[number, number]>;
  /** The law: foot cops and hunting cruisers, for blue dots. */
  police: Array<[number, number]>;
  /** Pay'n spray booths, for amber dots. */
  spray: Array<[number, number]>;
}

export interface ShopView {
  name: string;
  area: string;
  cash: number;
  hp: number;
  armour: number;
  guns: Array<{ id: GunId; owned: boolean; mag: number; reserve: number; room: number }>;
}

export interface MenuView {
  id: VenueId;
  name: string;
  area: string;
  cash: number;
  hp: number;
  fed: number;
  energy: number;
}

/** The weapon wheel, read every frame by its overlay; the same object is reused. */
export interface WheelView {
  open: boolean;
  /** Only what the player owns, clockwise from the bottom. */
  slots: Array<{ id: WeaponId; mag: number; reserve: number; angle: number }>;
  /** Under the pointer, or null in the middle. */
  pick: WeaponId;
  held: WeaponId;
  /** Pointer, in pixels from the centre of the screen. */
  x: number;
  y: number;
}

export type ShopItem = `gun:${GunId}` | `box:${GunId}` | `fill:${GunId}` | "armour" | "aid";

export type DownBy = "police" | "fight" | "blast";

const FOOT_FOV = 55;
const FOOT_DIST = 4.8;
const DRIVE_DIST = 7;
const PARKED = 460;
const LOOK_KEY = "vela-look";
const SETTINGS = "vela-quality";
const SAVE_KEY = "vela-bay-save-v1";
const RACE_BEST_KEY = "vela-bay-race-best-v1";
const GHOST_KEY = "vela-bay-ghosts-v1";

/** What survives between visits: the money, the armour, the guns and their ammunition. */
interface SaveData {
  cash: number;
  armour: number;
  owned: WeaponId[];
  mags: Partial<Record<WeaponId, { mag: number; reserve: number }>>;
  /** The car you own: model, paint, where it was left and how much of it is left. */
  car: { m: string; c: string; x: number; z: number; yaw: number; hp: number } | null;
}

/** Seconds a click is remembered, so a shot asked for a moment early still fires. */
const BUFFER = 0.16;
/** Seconds from a car catching fire to it going up. */
const FUSE = 4.5;
/** Sidestep, m/s. */
const DODGE_SPEED = 8.5;
/** Weapon wheel: how slowly the world runs while it is open, and the pixels around its centre that pick nothing. */
const WHEEL_TIME = 0.14;
const WHEEL_DEAD = 34;
/** Screen angle of slot `i` of `n`, clockwise from straight up. The first one, bare hands, sits at the bottom. */
const wheelAngle = (i: number, n: number): number => Math.PI + (i / n) * Math.PI * 2;
/** Mouthfuls per meal. */
const BITES = 5;
const BLAST = 8;
/** Seconds a burnt-out car stays, and the limit when the player is looking at it. */
const WRECK_LIFE = 75;
const WRECK_SEEN = 120;

/** 0..1: how near the mouth the hand is, `t` mouthfuls in. */
export const lifted = (t: number): number => Math.max(0, Math.sin((t - Math.floor(t)) * Math.PI)) ** 2;

interface ShotHit {
  t: number;
  kind: "none" | "static" | "ground" | "npc" | "vehicle";
  agent: Agent | null;
  vehicle: Vehicle | null;
  zone: Zone;
  /** Surface normal, for walls and ground. */
  n: V3;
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
  /** Seconds measured since the start or the last change of quality. */
  private settled = 0;
  private slow = 0;
  private quick = 0;
  /** Highest step this machine can hold. */
  private best = 0;
  /** No graphics card: everything is drawn by the processor. */
  private readonly soft: boolean;
  private odd = false;

  /* on foot */
  private readonly pos = new THREE.Vector3(SPAWN.x, 0, SPAWN.z);
  private yaw = SPAWN.yaw;
  private walkX = 0;
  private walkZ = 0;
  private strideAcc = 0;
  private waveGain: GainNode | null = null;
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
  /** Last point of the mark each tyre is laying: rear left, rear right, front left, front right. */
  private readonly skid: Array<{ x: number; z: number; w: number; end: SkidEnd } | null> = [null, null, null, null];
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
  private readonly sightDir = new THREE.Vector3();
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
    pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.mag * 2 },
    smg: { mag: 0, reserve: 0 },
    shotgun: { mag: 0, reserve: 0 },
  };
  private weapon: WeaponId = "fists";
  private fireCool = 0;
  private reloadT = 0;
  private reloadTotal = 1;
  private lastGun: WeaponId = "pistol";
  private readonly owned = new Set<WeaponId>(["fists", "pistol"]);
  private cash = START_CASH;
  private armour = 0;
  /** The shop whose counter the player is at, and the one whose screen is open. */
  private counter = -1;
  private shop = -1;
  private relock = false;
  /* eating */
  private fed = 0;
  private energy = 0;
  private meal: { dish: Dish; t: number; healed: number; bites: number } | null = null;
  private readonly plate = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.BufferGeometry(), dishMaterial());
  private readonly grip = new THREE.Vector3();
  private readonly seatAt = new THREE.Vector3();
  private readonly seatQ = new THREE.Quaternion();
  private readonly seatE = new THREE.Euler();
  /* weapon wheel */
  private readonly wheel: WheelView = { open: false, slots: [], pick: "fists", held: "fists", x: 0, y: 0 };
  private pace = 1;
  /** Raising the weapon after a switch. */
  private drawT = 0;
  /** Time left on a remembered trigger pull. */
  private pressT = 0;
  /** Keeps the gun up and the hero square to the target for a moment after firing. */
  private faceT = 0;
  private touchAimT = 0;
  /** Seconds since the last round left the gun. */
  private sinceShot = 9;
  private alarmT = 0;
  /** Bare-knuckle combo. */
  private swing: { step: number; t: number; landed: boolean } | null = null;
  private comboT = 0;
  private comboStep = 0;
  private meleeYaw = 0;
  /** Counts down through a sidestep and the beat before the next one. */
  private dodgeT = 0;
  private flinch = 0;
  /** A few frames of near-stillness when a heavy blow lands. */
  private hitStop = 0;
  private fireHeld = false;
  private keyFire = false;
  private aimHeld = false;
  private touchCombat = false;
  private aiming = false;
  /** Extra cone from sustained fire, radians. */
  private bloom = 0;
  private heroKick = 0;
  private playerHp = 100;
  private healthFlash = 0;
  private hurtAt = -1e9;
  private down = false;
  private downT = 0;
  /** Seconds cornered-and-stopped under the law's nose; fine owed when the police put you down. */
  private bustT = 0;
  private downFine = 0;
  private wanted = 0;
  private heat = 0;
  private crimeAge = 99;
  private noFire = 0;
  private downBy: DownBy = "fight";
  private notice = { text: "", at: -1e9 };
  private readonly rayDir = new THREE.Vector3();
  private readonly shotDir = new THREE.Vector3();
  private readonly muzzlePos = new THREE.Vector3();
  private readonly rayOrg = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly mark = new THREE.Vector3();
  private readonly fromChest = new THREE.Vector3();
  /** Where the damage came from, in world space. */
  private readonly wounds: Array<{ x: number; z: number; life: number }> = [];
  private readonly view: CombatView = { weapon: "fists", on: false, spread: 0, aim: 0, over: "none", hit: 0, hitKind: "body", reload: 0, empty: false, hurt: [] };
  private readonly pickups: PickupSystem;
  private readonly sfx = new CombatSfx();

  /* sound */
  private audio: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private rainGain: GainNode | null = null;
  private readonly carsound = new CarSound();
  private readonly ear: Listener = { x: 0, z: 0, vx: 0, vz: 0, rx: 1, rz: 0 };
  private readonly passing: Passing[] = [];
  /** The wheel has been turned since the signal went on, so it may cancel itself. */
  private signalTurned = false;
  /** Headlights already put themselves on for this night. */
  private nightLit = false;
  /** Police pursuit bookkeeping: grace after the chase ends, spawn pacing, nearest cruiser. */
  private pursueGrace = 0;
  private pursueSpawnT = 0;
  private nearestPursuer = Infinity;
  /** Street racing: the next race on the board, the one in progress, and the bookkeeping. */
  private raceIdx = 0;
  /** Courier jobs: a pitched offer, the delivery in progress, and the next roll. */
  private jobOffer: { x: number; z: number; pay: number; d: number } | null = null;
  private jobOfferT = 0;
  private jobActive: { x: number; z: number; pay: number; deadline: number } | null = null;
  private jobRollT = 6;
  private jobStreak = 0;
  private phoneOpen = false;
  private raceOfferT = 0;
  private raceSayT = -99;
  private raceLineCache: { def: RaceDef; pts: Array<[number, number]> } | null = null;
  /** Best winning time per race, seconds from the flag to the line. */
  private raceBest: Record<string, number> = {};
  /** Pay'n spray: seconds held still inside a booth, and whether the car is in one. */
  private sprayT = 0;
  /** Seconds until progress is written out again. */
  private saveT = 0;
  /** Last traffic density handed to the traffic system (it follows the light). */
  private trafficCountSet = 62;
  /** The car you bought at Sol Motors, and its saved state until the fleet is ready to place it. */
  private myCar: Vehicle | null = null;
  private savedCar: SaveData["car"] = null;
  private sprayIn = false;
  private race: {
    def: RaceDef;
    rivals: TrafficCar[];
    goT: number;
    playerIdx: number;
    playerS: number;
    awayT: number;
    wreckT: number;
    shownT: number;
    rivalDoneT: number;
    playerDoneT: number;
    /** The run being recorded (for the ghost), sampled every tenth of a second. */
    record: Array<[number, number, number, number]>;
    recT: number;
  } | null = null;
  /** The translucent replay of the best run, while a race is on. */
  private raceGhost: { vehicle: Vehicle; samples: Array<[number, number, number, number]>; i: number } | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private readonly driven: DriveState = { type: "sedan", maxSpeed: 36, speed: 0, pedal: 0, reverse: false, squeal: 0, spin: false, firm: true, alive: true };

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
    this.pickups = new PickupSystem(this.scene);
    this.post = new PostFX(this.renderer, this.scene, this.camera);
    this.post.plain = this.soft = soft;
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
    this.loadProgress();
    this.loadRaceBest();

    this.rig = createCharacterRig();
    this.scene.add(this.rig.root);
    this.plate.castShadow = true;
    this.plate.visible = false;
    this.rig.root.add(this.plate);
    this.pos.y = groundY(this.pos.x, this.pos.z);

    this.fleet = new Fleet(this.scene, soft);
    const hero = new Vehicle("revuelto", "#d8560c");
    hero.place(SPAWN.carX, SPAWN.carZ, SPAWN.carYaw, 0);
    this.park(hero);
    this.spawnSavedCar();
    this.buildDisplayCars();
    for (const s of this.world.parkingSpots.slice(0, PARKED)) {
      const { model, color } = randomCar(Math.random);
      const v = new Vehicle(model === "taxi" ? "corolla" : model, model === "taxi" ? "#c9ccce" : color);
      v.place(s.x, s.z, s.yaw + (Math.random() - 0.5) * 0.05, groundY(s.x, s.z));
      this.park(v);
    }
    // Two Rolls-Royces are put where they can be counted on: one down on the seafront by the pier, one
    // across town by Casa Luna. Everywhere else what a car costs decides how rare it is — a Ghost comes up
    // in about one car in seven hundred — so without these two the player could drive all day and never
    // meet one. They are the only cars in the city that are promised rather than hoped for.
    for (const [model, near] of [["ghost", "pier"], ["phantom", "luna"]] as const) {
      const at = VENUES.find((v) => v.id === near);
      if (!at) continue;
      let best: { x: number; z: number; yaw: number } | null = null, bestD = Infinity;
      for (const s of this.world.parkingSpots) {
        if (this.parked.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 3)) continue;
        const d = (s.x - at.x) ** 2 + (s.z - at.z) ** 2;
        if (d < bestD) { bestD = d; best = s; }
      }
      if (!best) continue;
      const v = new Vehicle(model, (CAR_SPECS[model].paints ?? ["#111416"])[0]);
      v.place(best.x, best.z, best.yaw, groundY(best.x, best.z));
      this.park(v);
    }
    this.traffic = new TrafficSystem(this.fleet);
    this.traffic.watched = (x, z) => this.inSight(x, z);
    this.traffic.spawnInitial(62, { x: SPAWN.carX, z: SPAWN.carZ });
    this.npcs = new NpcSystem(this.scene, this.world);
    this.npcs.onSmoke = (at, way, breath) => this.effects.emitWisp(at.x, at.y, at.z, way.x, way.y, way.z, breath);
    this.world.props.occupied = (x, z, r) => this.occupied(x, z, r);
    this.world.props.watched = (x, z) => this.watching(x, z);

    window.addEventListener("keydown", this.onKey, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.release);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("contextmenu", this.onContext);
    document.addEventListener("pointerlockchange", this.onLockChange);
    document.addEventListener("visibilitychange", this.onVisible);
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
    const shadows = !this.soft;
    // On the lowest step shadows are redrawn every other frame.
    this.renderer.shadowMap.autoUpdate = this.quality !== "low";
    this.renderer.shadowMap.needsUpdate = true;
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
    // One-off hitches (loading, compiling, another tab) say nothing about how fast this machine draws.
    if (this.manual || dt > 0.25) return;
    this.settled += dt;
    if (this.settled < 6) return;
    this.frames++;
    this.frameTime += dt;
    if (this.frameTime < 3) return;
    const fps = this.frames / this.frameTime;
    this.frames = this.frameTime = 0;
    this.slow = fps < 33 ? this.slow + 1 : 0;
    this.quick = fps > 56 ? this.quick + 1 : 0;
    const step = this.slow >= 2 && this.ladder < LADDER.length - 1 ? 1 : this.quick >= 5 && this.ladder > this.best ? -1 : 0;
    if (!step) return;
    // A step that proved too heavy is not tried again.
    if (step > 0) this.best = this.ladder + 1;
    this.ladder += step;
    this.quality = LADDER[this.ladder][0];
    this.slow = this.quick = 0;
    this.settled = 3;
    this.applyQuality();
  }

  /* ================================================================ */
  /*  Input                                                            */
  /* ================================================================ */

  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.phase !== "playing" || this.paused) return;
    if (e.code === "AltLeft" || e.code === "AltRight") {
      e.preventDefault();
      if (!e.repeat) this.openWheel();
      return;
    }
    if (!/^(Key[WASDEGHFCVZXRQLTPJBU]|Digit[1-4]|Comma|Period|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Bracket(Left|Right))$/.test(e.code)) return;
    e.preventDefault();
    this.wakeAudio();
    if (e.code === "KeyV") return void (e.repeat || this.recenterView());
    if (e.code === "KeyE") return void (e.repeat || this.triggerInteract());
    if (e.code === "KeyG" || e.code === "KeyH") return void (e.repeat || (this.car ? this.setHorn(true) : this.triggerGreet()));
    if (e.code === "KeyL") return void (e.repeat || this.lights());
    if (e.code === "KeyT") return void (e.repeat || this.world.env.skip(e.shiftKey ? 6 : 1));
    if (e.code === "KeyP") return void (e.repeat || this.togglePhoto());
    if (e.code === "KeyB") return void (e.repeat || this.cycleCamera());
    if (e.code === "KeyU") return void (e.repeat || this.togglePhone());
    if (this.photo && e.code === "Space") return void (e.repeat || (this.wantShot = true));
    if (this.photo) {
      if (/^(Key[WASD]|Shift(Left|Right)|Bracket(Left|Right))$/.test(e.code)) this.keys.add(e.code);
      return;
    }
    // At the wheel Q and R are the indicators, either side of the horn; on foot they are the weapons.
    if (this.car && (e.code === "KeyQ" || e.code === "KeyR")) return void (e.repeat || this.indicate(e.code === "KeyQ" ? -1 : 1));
    if (e.code === "KeyJ") return void (e.repeat || this.toggleJob());
    if (e.code === "KeyR") return void (e.repeat || this.triggerReload());
    if (e.code === "KeyF") {
      this.keyFire = true;
      if (!e.repeat) this.pressT = BUFFER;
      return;
    }
    if (this.wheel.open && /^(KeyQ|Digit)/.test(e.code)) return;
    if (e.code === "KeyQ") return void (e.repeat || this.selectWeapon(this.lastGun));
    if (e.code.startsWith("Digit")) {
      const slot = Number(e.code.slice(5)) - 1;
      if (slot >= 0 && slot < SLOTS.length) this.selectWeapon(SLOTS[slot]);
      return;
    }
    if (e.code === "Space" && !this.car) return void (e.repeat || (this.jump = true));
    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "AltLeft" || e.code === "AltRight") {
      // Left alone, a lone Alt moves the focus to the browser's own menu.
      if (this.phase === "playing") e.preventDefault();
      this.closeWheel(true);
    }
    if (e.code === "KeyF") this.keyFire = false;
    if (e.code === "KeyG" || e.code === "KeyH") this.setHorn(false);
    this.keys.delete(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== "playing" || this.paused) return;
    if (document.pointerLockElement !== this.renderer.domElement || performance.now() < this.noFire) return;
    if (this.wheel.open) return;
    if (e.button === 0) {
      this.fireHeld = true;
      this.pressT = BUFFER;
      this.wakeAudio();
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
    this.pressT = 0;
    this.setHorn(false);
    this.closeWheel(false);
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
    this.carsound.mute(on);
    if (on) {
      this.release();
      this.aiming = false;
      this.cam.setEnabled(false);
    }
    this.last = performance.now();
  }

  /** Hold to shoot (or swing) with the current weapon. */
  setFireHeld(on: boolean): void {
    this.fireHeld = on;
    this.touchCombat = true;
    if (!on) return;
    this.pressT = BUFFER;
    this.wakeAudio();
  }

  /** Hold to steady the gun: tighter camera and aim towards the reticle. */
  setAimHeld(on: boolean): void {
    this.aimHeld = on;
    this.touchCombat = true;
  }

  /** Thumb dragged on the fire button: steer the reticle while shooting. */
  dragLook(dx: number, dy: number): void {
    if (this.phase === "playing" && !this.paused) this.cam.look(dx * 1.5, dy * 1.5);
  }

  /* ---------------- weapon wheel ---------------- */

  /** Time slows and the mouse moves over the wheel instead of the view, until it is let go. */
  openWheel(): void {
    if (this.phase !== "playing" || this.paused || this.down || this.wheel.open) return;
    if (this.car) return this.say("Weapons stay put while you drive");
    const w = this.wheel, have = SLOTS.filter((id) => this.owned.has(id));
    w.open = true;
    w.slots = have.map((id, i) => ({ id, mag: this.mags[id].mag, reserve: this.mags[id].reserve, angle: wheelAngle(i, have.length) }));
    w.pick = w.held = this.weapon;
    w.x = w.y = 0;
    this.fireHeld = this.keyFire = false;
    this.pressT = 0;
    this.cam.divert = (e) => {
      if (e.pointerType === "touch") return;
      if (this.cam.mouseLooking) this.steerWheel(e.movementX || 0, e.movementY || 0);
      else {
        const b = this.renderer.domElement.getBoundingClientRect();
        this.pointWheel(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2);
      }
    };
    this.wakeAudio();
    this.sfx.wheel(true);
  }

  /** Move the wheel's pointer by some pixels. */
  steerWheel(dx: number, dy: number): void {
    if (this.wheel.open) this.pointWheel(this.wheel.x + dx, this.wheel.y + dy);
  }

  private pointWheel(x: number, y: number): void {
    const w = this.wheel, reach = Math.min(this.container.clientWidth, this.container.clientHeight) * 0.36, d = Math.hypot(x, y), k = d > reach ? reach / d : 1;
    w.x = x * k;
    w.y = y * k;
    if (d < WHEEL_DEAD) return;
    const at = Math.atan2(x, -y);
    let best = 9, pick = w.pick;
    for (const s of w.slots) {
      const off = Math.abs(Math.atan2(Math.sin(at - s.angle), Math.cos(at - s.angle)));
      if (off < best) {
        best = off;
        pick = s.id;
      }
    }
    if (pick === w.pick) return;
    w.pick = pick;
    this.sfx.tick();
  }

  /** Let go: `take` equips whatever is lit up. */
  closeWheel(take: boolean): void {
    if (!this.wheel.open) return;
    this.wheel.open = false;
    this.cam.divert = null;
    this.noFire = performance.now() + 120;
    if (take) this.selectWeapon(this.wheel.pick);
  }

  getWheel(): WheelView {
    return this.wheel;
  }

  cycleWeapon(): void {
    if (this.phase !== "playing" || this.paused) return;
    const have = SLOTS.filter((id) => this.owned.has(id));
    this.selectWeapon(have[(have.indexOf(this.weapon) + 1) % have.length]);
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
    this.npcs.greet(a, this.playerHp, WEAPONS[this.weapon].kind === "gun");
    this.yaw = Math.atan2(a.x - this.pos.x, a.z - this.pos.z);
    this.waving = 1.8;
  }

  triggerHorn(): void {
    if (this.phase !== "playing" || this.paused || !this.car) return;
    this.setHorn(true);
    window.setTimeout(() => this.setHorn(false), 180);
  }

  /** The horn sounds for as long as it is held. */
  setHorn(on: boolean): void {
    if (!on) {
      this.carsound.hornHeld(false);
      return;
    }
    if (this.phase !== "playing" || this.paused || !this.car || this.down) return;
    this.wakeAudio();
    this.carsound.hornHeld(true, this.car.spec.type);
    this.npcs.horn(this.car.x, this.car.z);
  }

  /** Headlights, and with them the tail lamps. They are left as they were set. */
  lights(): void {
    const v = this.car;
    if (!v) return;
    v.heads = !v.heads;
    this.signalTurned = false;
    this.tone(v.heads ? [520, 700] : [620, 440], 0.06, 0.05);
  }

  /** Indicate a turn: press once for the left or the right, again to cancel. */
  indicate(side: -1 | 1): void {
    const v = this.car;
    if (!v) return;
    v.signal = v.signal === side ? 0 : side;
    this.signalTurned = false;
    this.tone([900, 900], 0.05, 0.04);
  }

  triggerInteract(): void {
    if (this.phase !== "playing" || this.paused) return;
    if (this.car) return this.leaveCar();
    this.findCounter();
    if (this.counter >= 0) return this.openShop();
    this.findCar();
    if (this.near) this.enterCar(this.near.v, this.near.t);
  }

  /* ================================================================ */
  /*  Shops and restaurants                                            */
  /* ================================================================ */

  private findCounter(): void {
    this.counter = -1;
    if (this.car || this.down) return;
    const i = shopAt(this.pos.x, this.pos.z);
    if (i < 0) return;
    const front = venueLocal(VENUES[i], this.pos.x, this.pos.z)[1] - SHOP.counterZ;
    if (front > 0 && front < 2.4) this.counter = i;
  }

  private openShop(): void {
    const state = this.npcs.clerkAt(this.counter), food = VENUES[this.counter].kind === "food";
    if (this.meal) return this.say("Finish what you've got first");
    if (state !== "ready") return this.say(state === "gone" ? "Nobody at the counter · come back shortly" : `The ${food ? "cook" : "clerk"} is hiding · put the gun away`);
    this.shop = this.counter;
    this.release();
    this.relock = this.cam.mouseLooking;
    this.cam.releaseLock();
    this.wakeAudio();
    if (food) this.sfx.bell();
    else this.sfx.till();
  }

  closeShop(): void {
    if (this.shop < 0) return;
    const lines = EATERIES[VENUES[this.shop].id]?.goodbye ?? ["Mind how you go.", "Come back when you run dry.", "Safety on until you're outside."];
    this.npcs.serve(this.shop, lines[Math.floor(Math.random() * lines.length)]);
    this.shop = -1;
    this.noFire = performance.now() + 250;
    // The click that leaves the counter also hands the mouse back to the camera, if it had it before.
    if (this.relock) this.cam.requestLock(true);
  }

  getShop(): ShopView | null {
    const s = VENUES[this.shop];
    if (s?.kind !== "guns") return null;
    return {
      name: s.name, area: s.area, cash: this.cash, hp: Math.round(this.playerHp), armour: Math.round(this.armour),
      guns: GUNS.map((id) => ({ id, owned: this.owned.has(id), mag: this.mags[id].mag, reserve: this.mags[id].reserve, room: WEAPONS[id].maxReserve - this.mags[id].reserve })),
    };
  }

  getMenu(): MenuView | null {
    const s = VENUES[this.shop];
    if (s?.kind !== "food") return null;
    return { id: s.id, name: s.name, area: s.area, cash: this.cash, hp: Math.round(this.playerHp), fed: this.fed, energy: this.energy };
  }

  /** Pay for a dish and start on it; the screen closes and the hero eats where he stands. */
  order(id: DishId): { ok: boolean; text: string } {
    const dish = EATERIES[VENUES[this.shop]?.id]?.menu.find((d) => d.id === id);
    if (!dish) return { ok: false, text: "Not on the menu" };
    if (dish.price > this.cash) {
      this.sfx.dry();
      return { ok: false, text: `$${dish.price - this.cash} short` };
    }
    this.cash -= dish.price;
    this.sfx.till();
    this.meal = { dish, t: 0, healed: 0, bites: 0 };
    this.plate.geometry = id === "margherita" ? sliceGeometry() : dishGeometry(id);
    this.closeShop();
    return { ok: true, text: dish.name };
  }

  /** Whatever is left goes down in one, so stopping early never wastes the money. */
  private finishMeal(): void {
    const m = this.meal;
    if (!m) return;
    this.meal = null;
    this.playerHp = Math.min(100, this.playerHp + m.dish.heal - m.healed);
    this.fed = Math.min(FED_MAX, this.fed + m.dish.fed);
    this.energy = Math.min(ENERGY_MAX, this.energy + m.dish.energy);
    this.say(m.dish.fed && m.dish.energy ? "Well fed and full of energy" : m.dish.fed ? "Well fed · you recover faster" : "Full of energy · you move faster");
    this.sfx.pickup();
  }

  private digest(dt: number): void {
    this.fed = Math.max(0, this.fed - dt);
    this.energy = Math.max(0, this.energy - dt);
    const m = this.meal;
    if (!m) return;
    if (this.down) return void (this.meal = null);
    if (this.car || this.aimHeld || this.fireHeld || this.keyFire || this.swing || this.touchAimT > 0) return this.finishMeal();
    m.t += dt;
    const done = Math.min(1, m.t / MEAL), heal = m.dish.heal * done - m.healed;
    this.playerHp = Math.min(100, this.playerHp + heal);
    m.healed += heal;
    // One sound per mouthful, as the hand reaches the mouth.
    const bites = Math.floor((m.t / MEAL) * BITES + 0.5);
    if (bites > m.bites && bites <= BITES) {
      m.bites = bites;
      if (m.dish.kind === "drink") this.sfx.sip();
      else this.sfx.bite();
    }
    if (done >= 1) this.finishMeal();
  }

  /** What one purchase costs right now, and how many rounds come with it. Null when there is no use for it. */
  quote(item: ShopItem): { price: number; rounds: number } | null {
    if (item === "armour") return this.armour >= 99.5 ? null : { price: Math.max(20, Math.ceil(((100 - this.armour) / 100) * ARMOUR_PRICE)), rounds: 0 };
    if (item === "aid") return this.playerHp >= 99.5 ? null : { price: AID_PRICE, rounds: 0 };
    const [kind, id] = item.split(":") as ["gun" | "box" | "fill", GunId], w = WEAPONS[id], have = this.owned.has(id);
    if (kind === "gun") return have ? null : { price: w.price, rounds: w.mag * 2 };
    const room = w.maxReserve - this.mags[id].reserve;
    if (!have || room <= 0) return null;
    const rounds = kind === "box" ? Math.min(w.pickup, room) : room;
    // Part boxes are sold by the round.
    return { price: Math.ceil((rounds / w.pickup) * w.ammoPrice), rounds };
  }

  buy(item: ShopItem): { ok: boolean; text: string } {
    const q = this.shop >= 0 ? this.quote(item) : null;
    if (!q) return { ok: false, text: "Nothing more to buy there" };
    if (q.price > this.cash) {
      this.sfx.dry();
      return { ok: false, text: `$${q.price - this.cash} short` };
    }
    this.cash -= q.price;
    this.sfx.till();
    if (item === "armour") {
      this.armour = 100;
      return { ok: true, text: "Armour on" };
    }
    if (item === "aid") {
      this.playerHp = 100;
      return { ok: true, text: "Patched up" };
    }
    const [kind, id] = item.split(":") as ["gun" | "box" | "fill", GunId], w = WEAPONS[id], m = this.mags[id];
    if (kind === "gun") {
      this.owned.add(id);
      m.mag = w.mag;
      m.reserve = w.mag;
      this.selectWeapon(id);
      return { ok: true, text: `${w.name} is yours` };
    }
    m.reserve += q.rounds;
    return { ok: true, text: `+${q.rounds} ${w.shells ? "shells" : "rounds"}` };
  }

  /** What the dealership needs to know: your cash and the car you own (with its trade-in value). */
  dealerInfo(): { cash: number; mine: { model: CarModel; color: string; trade: number } | null } {
    return { cash: this.cash, mine: this.ownedCar() };
  }

  ownedCar(): { model: CarModel; color: string; trade: number } | null {
    return this.myCar ? { model: this.myCar.model, color: this.myCar.color, trade: Math.round(this.myCar.spec.price * 0.5) } : null;
  }

  /** Buy a car at Sol Motors: the old one is traded in at half its price, the new one waits out front. */
  buyCar(model: CarModel, color: string): { ok: boolean; text: string } {
    const spec = CAR_SPECS[model];
    const trade = this.myCar ? Math.round(this.myCar.spec.price * 0.5) : 0;
    const cost = spec.price - trade;
    if (cost > this.cash) {
      this.sfx.dry();
      return { ok: false, text: `$${cost - this.cash} short` };
    }
    this.cash -= cost;
    this.sfx.till();
    if (this.myCar) {
      const old = this.myCar;
      const i = this.parked.indexOf(old);
      if (i >= 0) this.parked.splice(i, 1);
      this.fleet.remove(old);
      this.myCar = null;
    }
    const dealer = VENUES.find((v) => v.kind === "cars");
    const bx = (dealer?.x ?? 235) + 29, bz = (dealer?.z ?? 512) + 9;
    const v = new Vehicle(model, color);
    v.place(bx, bz, 0, groundY(bx, bz));
    this.park(v);
    this.myCar = v;
    this.saveProgress();
    this.say(`${spec.name} is yours · parked out front`);
    return { ok: true, text: trade > 0 ? `Traded in · $${trade} back` : "Paid in full" };
  }

  /** Sell the car you own outright, at the same half-price the trade-in offers. */
  sellCar(): { ok: boolean; text: string } {
    if (!this.myCar || this.car === this.myCar) return { ok: false, text: "You have no car to sell" };
    const car = this.myCar;
    const trade = Math.round(car.spec.price * 0.5);
    const i = this.parked.indexOf(car);
    if (i >= 0) this.parked.splice(i, 1);
    this.fleet.remove(car);
    this.myCar = null;
    this.cash += trade;
    this.saveProgress();
    this.say(`${car.spec.name} sold · +$${trade}`);
    return { ok: true, text: `Sold for $${trade}` };
  }

  /** A standalone car for the showroom stand, with its own geometry the stand may throw away. */
  carPreview(model: CarModel, color: string): THREE.Group {
    const v = new Vehicle(model, color);
    v.role = "parked";
    this.fleet.personalise(v);
    const group = v.own!.group;
    this.fleet.group.remove(group);
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry = m.geometry.clone();
      // The stand's lamps are not the sun: brighten a copy of each material so the paint reads.
      const mat = m.material as THREE.MeshStandardMaterial | undefined;
      if (mat && "color" in mat) {
        m.material = mat.clone();
        (m.material as THREE.MeshStandardMaterial).color.multiplyScalar(1.9);
      }
    });
    return group;
  }

  private spawnSavedCar(): void {
    const s = this.savedCar;
    if (!s) return;
    this.savedCar = null;
    const v = new Vehicle(s.m as CarModel, s.c);
    v.place(s.x, s.z, s.yaw, groundY(s.x, s.z));
    v.health = s.hp;
    this.park(v);
    if (v.health <= 0.05) this.fleet.char(v);
    this.myCar = v;
  }

  /** The cars on show at Sol Motors: dressed, but not anybody's to drive away. */
  private buildDisplayCars(): void {
    const dealer = VENUES.find((v) => v.kind === "cars");
    if (!dealer) return;
    const show: Array<[CarModel, number]> = [["corolla", -8], ["bmw", -4], ["etron", 0], ["revuelto", 4], ["crownvic", 8]];
    for (const [model, dx] of show) {
      const v = new Vehicle(model, (CAR_SPECS[model].paints ?? ["#111416"])[0]);
      v.role = "parked";
      // On its showroom platform, nose to the door; in the fleet so it renders whole
      // (tyres included), but never in `parked`, so it cannot be driven away.
      const x = dealer.x + dx, z = dealer.z - 15;
      v.place(x, z, 0, groundY(x, z) + 0.18);
      this.fleet.personalise(v);
      this.fleet.add(v);
    }
  }

  private earn(amount: number, why: string): void {
    this.cash += amount;
    this.say(`${why} · +$${amount}`);
    this.sfx.pickup();
  }

  /** Line a street race up: rivals are recruited from traffic and put behind the start line. */
  private startRace(def: RaceDef): void {
    this.endRace();
    const pc = this.car;
    if (!pc) return;
    const rivals: TrafficCar[] = [];
    for (let i = 0; i < def.rivals; i++) {
      const car = this.traffic.spawnRacer(def.startX, def.startZ, pc.x, pc.z);
      if (car) rivals.push(car);
    }
    if (!rivals.length) {
      this.say("No rivals to race. Try the next one along.");
      this.raceOfferT = 25;
      return;
    }
    const slots = [-2.0, -0.4, -3.8, -1.2];
    rivals.forEach((car, i) => {
      this.traffic.placeOnPath(car, def.path, -3 - Math.floor(i / 2) * 6, slots[i % slots.length]);
      car.racerTop = 0;
    });
    // Where the player stands on the course, for progress tracking. The tail of a
    // looped course is the same place as its head, so it is left out of the search.
    let idx = 1, bd = Infinity;
    const pts = def.path.pts;
    for (let i = 1; i < pts.length - 6; i++) {
      const d = (pts[i].x - pc.x) ** 2 + (pts[i].z - pc.z) ** 2;
      if (d < bd) { bd = d; idx = i; }
    }
    this.race = {
      def, rivals, goT: this.time + 3.0, playerIdx: idx, playerS: pts[idx].s,
      awayT: 0, wreckT: 0, shownT: -1, rivalDoneT: 0, playerDoneT: 0,
      record: [], recT: 0,
    };
    this.spawnGhost(def, pc);
    this.say(`${def.name} · $${def.purse} to the winner`);
  }

  /** Pay'n spray: hold still in a booth for a moment and the car comes out repainted, heat gone. */
  private sprayUpdate(dt: number): void {
    const pc = this.car;
    let inside = false;
    if (pc && !this.down) {
      for (const b of this.world.sprayBooths) {
        const dx = pc.x - b.x, dz = pc.z - b.z;
        const along = dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw);
        const side = -dx * Math.cos(b.yaw) + dz * Math.sin(b.yaw);
        if (Math.abs(along) < 3.4 && Math.abs(side) < 2.0) { inside = true; break; }
      }
    }
    if (inside && !this.sprayIn && pc) this.say("Spray booth · $200 · hold still");
    this.sprayIn = inside;
    if (!inside || !pc) { this.sprayT = 0; return; }
    const still = Math.hypot(pc.vx, pc.vz) < 1.2;
    this.sprayT = still ? this.sprayT + dt : Math.max(0, this.sprayT - dt * 2);
    if (this.sprayT < 1.6) return;
    this.sprayT = -30; // once per visit: drive out and back in for another
    if (this.cash < 200) {
      this.say("Respray is $200 · not enough cash");
      return;
    }
    this.cash -= 200;
    const wasHurt = pc.health < 99 || pc.wrecked;
    const paints = ["#7a1f1f", "#1f3a7a", "#1f6b3a", "#c9c9c9", "#22242a", "#b8860b", "#5a2d82", "#0f766e"];
    let paint = paints[(Math.random() * paints.length) | 0];
    if (paint === pc.color) paint = paints[(paints.indexOf(paint) + 3) % paints.length];
    pc.color = paint;
    this.fleet.repair(pc);
    pc.health = 100;
    pc.burning = 0;
    const hadHeat = this.wanted > 0;
    this.wanted = 0;
    this.heat = 0;
    this.crimeAge = 99;
    this.say(hadHeat && wasHurt ? "Resprayed · $200 · heat off, good as new" : hadHeat ? "Resprayed · $200 · the heat is off" : wasHurt ? "Resprayed · $200 · good as new" : "Resprayed · $200");
    this.sfx.pickup();
  }

  /** Bring out the ghost of the best run so far, waiting under the road until the flag drops. */
  private spawnGhost(def: RaceDef, pc: Vehicle): void {
    let samples: Array<[number, number, number, number]> | null = null;
    try {
      const raw = localStorage.getItem(GHOST_KEY);
      if (raw) {
        const d = JSON.parse(raw) as Record<string, { samples?: unknown }>;
        const g = d[def.id];
        if (g && Array.isArray(g.samples) && g.samples.length > 2) samples = g.samples as Array<[number, number, number, number]>;
      }
    } catch {
      /* no ghost recorded yet */
    }
    if (!samples) return;
    const v = new Vehicle(pc.model, "#a8c4e8");
    v.place(samples[0][1], samples[0][2], samples[0][3], -60);
    this.fleet.add(v);
    this.fleet.personalise(v);
    if (v.own) {
      const paint = v.own.body.material as THREE.MeshStandardMaterial;
      paint.transparent = true;
      paint.opacity = 0.35;
      paint.depthWrite = false;
      paint.needsUpdate = true;
      v.own.group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = false;
      });
    }
    this.raceGhost = { vehicle: v, samples, i: 0 };
  }

  /** Keep the recording of a best run, to race against next time. */
  private saveGhost(def: RaceDef, samples: Array<[number, number, number, number]>): void {
    try {
      let all: Record<string, unknown> = {};
      const raw = localStorage.getItem(GHOST_KEY);
      if (raw) all = JSON.parse(raw) as Record<string, unknown>;
      all[def.id] = { samples };
      localStorage.setItem(GHOST_KEY, JSON.stringify(all));
    } catch {
      /* storage full or blocked: the best time still counts */
    }
  }

  /** Stand a race down: every rival goes back to being an ordinary driver. */
  private endRace(): void {
    if (this.raceGhost) {
      this.fleet.remove(this.raceGhost.vehicle);
      this.raceGhost = null;
    }
    if (!this.race) return;
    for (const r of this.race.rivals) this.traffic.endRacer(r);
    this.race = null;
  }

  /** Close a race out and move the board on to the next one. */
  private finishRace(won: boolean): void {
    this.endRace();
    this.raceIdx++;
    this.raceOfferT = won ? 30 : 15;
  }

  /** The live course as minimap points, rebuilt only when the race changes. */
  private raceLinePts(): Array<[number, number]> | null {
    const r = this.race;
    if (!r) return null;
    if (!this.raceLineCache || this.raceLineCache.def !== r.def) {
      const pts: Array<[number, number]> = [];
      const list = r.def.path.pts;
      for (let i = 0; i < list.length; i += 3) pts.push([list[i].x, list[i].z]);
      const last = list[list.length - 1];
      pts.push([last.x, last.z]);
      this.raceLineCache = { def: r.def, pts };
    }
    return this.raceLineCache.pts;
  }

  /** Player progress along a course, searched in a window so a looped course never jumps a lap. */
  private raceProgressS(path: RoadPath, idx: number, x: number, z: number): { idx: number; s: number } {
    const pts = path.pts;
    let best = idx, bd = Infinity;
    for (let i = Math.max(1, idx - 8); i <= Math.min(pts.length - 1, idx + 70); i++) {
      const pt = pts[i], d = (pt.x - x) ** 2 + (pt.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    const a = pts[best - 1], b = pts[best];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return { idx: best, s: a.s + (b.s - a.s) * t };
  }

  /** What the HUD shows about the race on offer or in progress. */
  private raceTelemetry(): { name: string; purse: number; pos: number; total: number; pct: number; live: boolean; best: number | null } | null {
    const pc = this.car;
    if (this.race) {
      const r = this.race;
      const pos = 1 + r.rivals.filter((c) => c.racerDone || c.racerS > r.playerS).length;
      return { name: r.def.name, purse: r.def.purse, pos, total: r.rivals.length + 1, pct: clamp(r.playerS / r.def.path.length, 0, 1), live: this.time >= r.goT, best: this.raceBest[r.def.id] ?? null };
    }
    if (pc && !this.down && this.raceOfferT <= 0) {
      const def = RACES[this.raceIdx % RACES.length];
      if (Math.hypot(pc.x - def.startX, pc.z - def.startZ) < 130) {
        return { name: def.name, purse: def.purse, pos: 0, total: def.rivals + 1, pct: 0, live: false, best: this.raceBest[def.id] ?? null };
      }
    }
    return null;
  }

  /** Street races: stop at a start line to line up; first to the finish takes the purse. */
  private raceDirector(dt: number): void {
    this.raceOfferT -= dt;
    const pc = this.car;
    const def = RACES[this.raceIdx % RACES.length];
    if (!this.race) {
      if (pc && !this.down && this.raceOfferT <= 0) {
        const dStart = Math.hypot(pc.x - def.startX, pc.z - def.startZ);
        const sp = Math.hypot(pc.vx, pc.vz);
        if (dStart < 26 && sp < 2.5) this.startRace(def);
        else if (dStart < 90 && sp < 9 && this.time - this.raceSayT > 24) {
          this.raceSayT = this.time;
          this.say(`Street race: ${def.name} · $${def.purse} — stop at the line`);
        }
      }
      return;
    }
    const r = this.race;
    if (!pc) {
      this.say("Race lost · you bailed out");
      this.finishRace(false);
      return;
    }
    // The countdown: rivals sit on the line, and driving off calls it off.
    const left = r.goT - this.time;
    if (left > 0) {
      const shown = Math.ceil(left);
      if (shown !== r.shownT) {
        r.shownT = shown;
        this.say(`${r.def.name} · ${shown}`);
        this.tone([shown === 1 ? 587 : 392], 0.12, 0.07);
      }
      if (Math.hypot(pc.x - r.def.startX, pc.z - r.def.startZ) > 170) {
        this.say("Race aborted · you drove off");
        this.finishRace(false);
      }
      return;
    }
    if (r.shownT !== 0) {
      r.shownT = 0;
      this.say(`${r.def.name} · GO!`);
      this.tone([784], 0.4, 0.09);
    }
    // Record the run as it happens, and run the ghost of the best one alongside.
    r.recT -= dt;
    if (r.recT <= 0) {
      r.recT = 0.1;
      const el = this.time - r.goT;
      r.record.push([Math.round(el * 100) / 100, Math.round(pc.x * 100) / 100, Math.round(pc.z * 100) / 100, Math.round(pc.yaw * 1000) / 1000]);
    }
    if (this.raceGhost) {
      const gh = this.raceGhost, sm = gh.samples, el = this.time - r.goT;
      while (gh.i < sm.length - 2 && sm[gh.i + 1][0] < el) gh.i++;
      const a = sm[gh.i], b = sm[Math.min(gh.i + 1, sm.length - 1)];
      const span = Math.max(1e-4, b[0] - a[0]);
      const u = Math.min(1, Math.max(0, (el - a[0]) / span));
      const gv = gh.vehicle;
      gv.x = a[1] + (b[1] - a[1]) * u;
      gv.z = a[2] + (b[2] - a[2]) * u;
      gv.y = groundY(gv.x, gv.z);
      let dy = b[3] - a[3];
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      gv.yaw = a[3] + dy * u;
    }
    // The rivals' pace is banded to yours, so the race is always winnable and losable.
    for (const c of r.rivals) {
      const gap = r.playerS - c.racerS;
      c.racerTop = c.racerDone ? 0 : clamp(r.def.rivalSpeed + gap * 0.035, r.def.rivalSpeed - 4, r.def.rivalSpeed + 5);
    }
    const pr = this.raceProgressS(r.def.path, r.playerIdx, pc.x, pc.z);
    r.playerIdx = pr.idx;
    r.playerS = pr.s;
    if (!r.playerDoneT && pr.s >= r.def.path.length - 6) r.playerDoneT = this.time;
    if (!r.rivalDoneT && r.rivals.some((c) => c.racerDone)) r.rivalDoneT = this.time;
    const at = r.def.path.at(clamp(pr.s, 0, r.def.path.length));
    r.awayT = Math.hypot(pc.x - at.x, pc.z - at.z) > 60 ? r.awayT + dt : 0;
    r.wreckT = pc.health <= 0 ? r.wreckT + dt : 0;
    if (r.playerDoneT && (!r.rivalDoneT || r.playerDoneT <= r.rivalDoneT)) {
      const t = r.playerDoneT - r.goT;
      const prev = this.raceBest[r.def.id];
      const isBest = !prev || t < prev;
      if (isBest) {
        this.raceBest[r.def.id] = t;
        this.saveRaceBest();
        this.saveGhost(r.def, r.record);
      }
      this.earn(r.def.purse, `${r.def.name} won in ${this.raceTimeText(t)}${isBest ? " · new best!" : ""}`);
      this.finishRace(true);
    } else if (r.rivalDoneT && (r.playerDoneT || this.time > r.rivalDoneT + 8)) {
      this.say(`${r.def.name} lost · beaten to the line`);
      this.finishRace(false);
    } else if (r.awayT > 6) {
      this.say("Race lost · you left the course");
      this.finishRace(false);
    } else if (r.wreckT > 6) {
      this.say("Race lost · your car is wrecked");
      this.finishRace(false);
    } else if (this.time - r.goT > 420) {
      this.say(`${r.def.name} called off`);
      this.finishRace(false);
    }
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
      this.sfx.attach(ctx, buf);
      this.carsound.attach(ctx, buf);
      // Thunder arrives on the environment's schedule; the shore breathes near the waterline.
      this.world.env.onThunder = (s, d) => this.sfx.thunder(s, d);
      const waveSrc = ctx.createBufferSource(), waveLp = ctx.createBiquadFilter(), waveG = ctx.createGain();
      waveSrc.buffer = buf;
      waveSrc.loop = true;
      waveLp.type = "lowpass";
      waveLp.frequency.value = 520;
      waveG.gain.value = 0;
      waveSrc.connect(waveLp).connect(waveG).connect(ctx.destination);
      waveSrc.start();
      this.waveGain = waveG;
      // The far-off hum of the city.
      const hum = ctx.createBufferSource(), low = ctx.createBiquadFilter(), level = ctx.createGain();
      hum.buffer = buf;
      hum.loop = true;
      low.type = "lowpass";
      low.frequency.value = 240;
      level.gain.value = 0.02;
      hum.connect(low).connect(level).connect(ctx.destination);
      hum.start();
      // Rain on rooftops and tarmac: hissy noise that follows the weather.
      const rainSrc = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), rg = ctx.createGain();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      hp.type = "highpass";
      hp.frequency.value = 380;
      lp.type = "lowpass";
      lp.frequency.value = 3800;
      rg.gain.value = 0;
      rainSrc.connect(hp).connect(lp).connect(rg).connect(ctx.destination);
      rainSrc.start();
      this.rainGain = rg;
      // The two-tone wail, kept at nothing until a cruiser is actually near.
      const siren = ctx.createOscillator(), sg = ctx.createGain();
      siren.type = "triangle";
      siren.frequency.value = 800;
      sg.gain.value = 0;
      siren.connect(sg).connect(ctx.destination);
      siren.start();
      this.sirenOsc = siren;
      this.sirenGain = sg;
    } catch {
      this.audio = null;
    }
  }

  private hush(): void {
    this.carsound.cut();
  }

  /** A hidden tab keeps no traffic droning on behind it. */
  private readonly onVisible = (): void => {
    if (!this.audio) return;
    if (document.hidden) void this.audio.suspend();
    else void this.audio.resume();
  };

  /** Traffic around the camera: engines, horns and brakes. */
  private streetSound(dt: number): void {
    if (!this.audio) return;
    if (this.waveGain) {
      const shore = clamp((2.4 - terrainHeight(this.pos.x, this.pos.z)) / 2.4, 0, 1);
      const target = shore * 0.13 * (0.75 + 0.25 * Math.sin(this.time * 0.35));
      this.waveGain.gain.value += (target - this.waveGain.gain.value) * Math.min(1, dt * 2);
    }
    const e = this.ear, p = this.camera.position, r = this.cam.right, v = this.car, k = 1 - Math.exp(-8 * dt);
    e.x = p.x;
    e.z = p.z;
    e.rx = r.x;
    e.rz = r.z;
    // The camera swings about; its pitch-bending speed is that of whoever it follows.
    e.vx += ((v ? v.vx : this.walkX) - e.vx) * k;
    e.vz += ((v ? v.vz : this.walkZ) - e.vz) * k;
    this.passing.length = 0;
    for (const t of this.traffic.cars) {
      const q = t.vehicle;
      if (Math.abs(q.x - e.x) < 100 && Math.abs(q.z - e.z) < 100) this.passing.push({ key: t, type: q.spec.type, x: q.x, z: q.z, vx: Math.sin(t.yaw) * t.speed, vz: Math.cos(t.yaw) * t.speed, speed: t.speed });
    }
    this.carsound.traffic(dt, this.passing, e, (x, z) => {
      const dx = x - p.x, dy = 0.8 - p.y, dz = z - p.z, d = Math.hypot(dx, dy, dz) || 1;
      return d > 4 && this.world.grid.ray(p, dx / d, dy / d, dz / d, d) < d - 1.5;
    });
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
    for (const v of this.parked) if (!v.wrecked && v.burning <= 0) look(v, null);
    for (const t of this.traffic.cars) look(t.vehicle, t);
  }

  private enterCar(v: Vehicle, t: TrafficCar | null): void {
    if (t) {
      this.traffic.detach(t);
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      this.npcs.eject(v.x + c * 1.9, v.z - s * 1.9, c, -s, undefined, driverShirt(v));
      this.commitCrime(14);
    } else this.parked.splice(this.parked.indexOf(v), 1);
    v.role = "player";
    v.transient = false;
    v.vx = v.vz = v.speed = v.yawRate = v.steerInput = 0;
    this.fleet.personalise(v);
    this.car = v;
    this.mode = "car";
    this.wakeAudio();
    this.carsound.enter(v.spec.type);
    this.reloadT = this.pressT = this.faceT = 0;
    this.swing = null;
    this.aiming = false;
    this.rig.root.visible = true;
    this.near = null;
    this.skid.fill(null);
    this.setView(v.yaw + Math.PI, 1.4, DRIVE_DIST);
  }

  private leaveCar(): void {
    const v = this.car;
    if (!v || Math.hypot(v.vx, v.vz) > 9) return;
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw), w = v.spec.width / 2 + 0.6, l = v.spec.length / 2 + 0.7;
    const spot = [[c * w, -s * w], [-c * w, s * w], [-s * l, -c * l], [s * l, c * l]].map(([x, z]) => [v.x + x, v.z + z]).find(([x, z]) => this.canStand(x, z));
    if (!spot) return;
    this.park(v);
    v.braking = false;
    // Parked cars are left dark, as they are found.
    v.heads = false;
    v.signal = 0;
    this.signalTurned = false;
    this.car = null;
    this.mode = "foot";
    this.drifting = false;
    this.carsound.leave();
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
    const a = this.cam.viewMode === "first" ? this.cam.ahead : Math.atan2(this.target.x - this.camera.position.x, this.target.z - this.camera.position.z), s = Math.sin(a), c = Math.cos(a);
    const m = Math.min(1, Math.hypot(ix, iz)), facing = this.facing, run = !facing && (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touchRun);
    const wade = pierSurfaceY(this.pos.x, this.pos.z) === null && terrainHeight(this.pos.x, this.pos.z) < WATER_Y - 0.2 ? 0.5 : 1;
    const pace = this.swing ? 1.1 : this.aiming ? 2.1 : this.guarding ? 2 : 3.4;
    const top = (run && !this.meal ? 6.6 : pace) * (this.energy > 0 ? ENERGY_PACE : 1) * wade * m;
    const l = Math.hypot(ix, iz) || 1, wx = ((s * iz - c * ix) / l) * top, wz = ((c * iz + s * ix) / l) * top;
    // A punch steps in at its own speed until the fist lands.
    this.dodgeT = Math.max(0, this.dodgeT - dt);
    const k = (this.swing && !this.swing.landed) || this.dodgeT > 0.12 ? 0 : 1 - Math.exp(-(this.grounded ? 11 : 3) * dt);
    this.walkX += (wx - this.walkX) * k;
    this.walkZ += (wz - this.walkZ) * k;
    if (m > 0.05) {
      // In a fight the hero keeps facing the target and strafes; otherwise he turns to where he's going.
      if (!facing) this.yaw = dampAngle(this.yaw, Math.atan2(wx, wz), 11, dt);
      this.waving = 0;
    }
    if (this.canStand(this.pos.x + this.walkX * dt, this.pos.z)) this.pos.x += this.walkX * dt;
    else this.walkX = 0;
    if (this.canStand(this.pos.x, this.pos.z + this.walkZ * dt)) this.pos.z += this.walkZ * dt;
    else this.walkZ = 0;
    // Footfalls land with the stride; the ground underfoot picks the sound.
    const wsp = Math.hypot(this.walkX, this.walkZ);
    if (wsp > 0.4 && this.grounded) {
      this.strideAcc += wsp * dt;
      if (this.strideAcc >= (wsp > 4.5 ? 2.3 : 1.5)) {
        this.strideAcc = 0;
        const surface = pierSurfaceY(this.pos.x, this.pos.z) !== null ? "wood"
          : terrainHeight(this.pos.x, this.pos.z) < WATER_Y + 0.7 ? "sand"
          : isRoadAt(this.pos.x, this.pos.z) ? "road" : "grass";
        this.sfx.footstep(wsp > 4.5, surface, this.world.env.wet > 0.35);
      }
    } else this.strideAcc = 0;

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

    // People give way: a nudge at a walk, a stumble at a run.
    const bump = this.npcs.jostle(this.pos.x, this.pos.y, this.pos.z, this.walkX, this.walkZ, WEAPONS[this.weapon].kind === "gun");
    if (this.canStand(this.pos.x + bump.x, this.pos.z + bump.z)) {
      this.pos.x += bump.x;
      this.pos.z += bump.z;
    }
    if (bump.keep < 1) {
      // Per second rather than per frame, so it feels the same at any frame rate.
      const keep = bump.keep ** Math.min(1, dt * 14);
      this.walkX *= keep;
      this.walkZ *= keep;
    }
    if (bump.hit > 0) {
      this.sfx.bump(bump.hit / 7);
      if (bump.hit > 5) this.shake = Math.max(this.shake, 0.07);
    }

    const floor = groundY(this.pos.x, this.pos.z);
    // Aiming or guarding, Space is a quick sidestep instead of a jump.
    if (this.jump && this.grounded && (this.aiming || this.guarding) && m > 0.2) {
      this.jump = false;
      if (this.dodgeT <= 0) {
        const p = Math.hypot(wx, wz) || 1;
        this.walkX = (wx / p) * DODGE_SPEED;
        this.walkZ = (wz / p) * DODGE_SPEED;
        this.dodgeT = 0.5;
        this.wakeAudio();
        this.sfx.whoosh(false);
      }
    }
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
      const r = stepCar(v, input, isFirmAt(v.x, v.z), -8.4 * (gx * Math.sin(v.yaw) + gz * Math.cos(v.yaw)), h, this.world.env.wet);
      slide = Math.max(slide, Math.abs(r.slip));
      screech ||= r.screech;
      drift ||= r.drifting;
      this.travel(v, h);
      this.contacts(v, true);
    }
    // Like a real one, the indicator cancels itself once the wheel has been turned and straightened.
    if (v.signal !== 0) {
      const into = v.steerInput * v.signal;
      if (into > 0.3) this.signalTurned = true;
      else if (this.signalTurned && into < 0.07) {
        v.signal = 0;
        this.signalTurned = false;
      }
    }
    this.squat += (clamp((v.speed - before) / dt, -14, 9) * -0.0052 - this.squat) * Math.min(1, 7 * dt);
    this.settle(v, dt, this.squat, clamp(v.speed * v.yawRate * 0.0044, -0.075, 0.075));
    before = v.speed;

    if (drift) {
      this.driftHold = 0.45;
      this.driftTime += dt;
      this.drifting = true;
    } else if ((this.driftHold -= dt) <= 0) {
      // A long, fast slide pays.
      if (this.driftTime > 1) this.earn(Math.round(this.driftTime * 18), `${this.driftTime.toFixed(1)}s drift`);
      this.drifting = false;
      this.driftTime = 0;
    }
    // Wheelspin off the line and a hard stop leave rubber too, not just a slide.
    const pace = Math.abs(v.speed), firm = isFirmAt(v.x, v.z);
    const spin = Math.abs(input.throttle) > 0.8 && pace > 0.4 && pace < 7 && input.throttle * v.speed > 0 && v.spec.accel > 6 && v.health > 0;
    const lock = pace > 7 && (input.handbrake || (Math.abs(input.throttle) > 0.8 && input.throttle * v.speed < 0));
    const mark = firm && (screech || spin || lock);
    this.tyres(v, mark, slide, lock || slide > 5, dt);
    // Rolling backwards with the stick back is driving, not braking.
    const back = v.speed < -0.4 || (pace <= 0.4 && input.throttle < 0), pedal = back ? -input.throttle : input.throttle;
    const d = this.driven;
    d.type = v.spec.type;
    d.maxSpeed = v.spec.maxSpeed;
    d.speed = v.speed;
    d.pedal = pedal;
    d.reverse = back;
    d.squeal = mark && !spin ? clamp(0.34 + slide * 0.1, 0, 1) : 0;
    d.spin = mark && spin;
    d.firm = firm;
    d.alive = v.health > 0;
    this.carsound.drive(dt, d);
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
    v.vx = Math.sin(v.yaw) * v.speed;
    v.vz = Math.cos(v.yaw) * v.speed;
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
    if (hit > 3.5) this.traffic.provoke(cx, cz);
  }

  /** Follow kerbs and hills with all four wheels; lean with the forces. */
  private settle(v: Vehicle, dt: number, pitch = 0, lean = 0): void {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), l = v.spec.wheelBase / 2, w = v.spec.wheelX;
    const at = (f: number, q: number): number => groundY(v.x + s * f + c * q, v.z + c * f - s * q);
    const fl = at(l, w), fr = at(l, -w), rl = at(-l, w), rr = at(-l, -w);
    // Follow the road promptly uphill so the body never lags below a rising crest
    // (that lag is what used to sink the car into the tarmac on the mountain road),
    // and settle back down a touch more gently so landings stay composed.
    const target = (fl + fr + rl + rr) / 4;
    v.y += (target - v.y) * (1 - Math.exp(-(target > v.y ? 55 : 30) * dt));
    const k = 1 - Math.exp(-34 * dt);
    v.pitch += (-Math.atan2((fl + fr - rl - rr) / 2, l * 2) + pitch - v.pitch) * k;
    v.roll += (Math.atan2((fl + rl - fr - rr) / 2, w * 2) + lean - v.roll) * k;
  }

  /** Close by and on screen. */
  private watching(x: number, z: number): boolean {
    const dx = x - this.camera.position.x, dz = z - this.camera.position.z, d = Math.hypot(dx, dz) || 1;
    const f = this.camera.getWorldDirection(this.sightDir), l = Math.hypot(f.x, f.z) || 1;
    return d < 90 && (d < 4 || (dx * f.x + dz * f.z) / (d * l) > 0.5);
  }

  /** In the picture with no building in front, however far off. */
  private inSight(x: number, z: number): boolean {
    const c = this.camera.position, dx = x - c.x, dy = 1 - c.y, dz = z - c.z, d = Math.hypot(dx, dy, dz) || 1, f = this.camera.getWorldDirection(this.sightDir);
    return (dx * f.x + dz * f.z) / (d * (Math.hypot(f.x, f.z) || 1)) > 0.45 && this.world.grid.ray({ x: c.x, y: c.y, z: c.z }, dx / d, dy / d, dz / d, d) >= d - 1;
  }

  /** People, the player and every car count as being in the way of something being put back. */
  private occupied(x: number, z: number, r: number): boolean {
    const over = (v: Vehicle): boolean => {
      const dx = x - v.x, dz = z - v.z, f = Math.abs(dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw)), q = Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw));
      return Math.hypot(Math.max(0, f - v.spec.length / 2), Math.max(0, q - v.spec.width / 2)) < r + 0.3;
    };
    return (
      (this.car ? over(this.car) : Math.hypot(x - this.pos.x, z - this.pos.z) < r + 0.6) ||
      this.parked.some(over) ||
      this.traffic.cars.some((t) => over(t.vehicle)) ||
      this.npcs.agents.some((a) => Math.hypot(a.x - x, a.z - z) < r + (a.lie ? 1 : 0.5))
    );
  }

  /** Parked and knocked-loose cars slide to a stop. */
  private coast(dt: number): void {
    const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
    for (let i = this.parked.length - 1; i >= 0; i--) {
      const v = this.parked[i], s = Math.hypot(v.vx, v.vz);
      if (v.wrecked) {
        // Burnt-out shells are cleared away, out of the player's sight if that comes soon enough.
        v.wreckAge += dt;
        if (v.wreckAge > WRECK_LIFE && s < 0.5 && (v.wreckAge > WRECK_SEEN || !this.watching(v.x, v.z))) {
          if (this.watching(v.x, v.z)) this.effects.emitSmoke(v.x, v.y + 0.7, v.z, 14, true, 1.6);
          this.fleet.remove(v);
          this.parked.splice(i, 1);
          continue;
        }
      }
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

  /**
   * Rubber on the road. The rear tyres mark whenever they slide, lock or spin; the
   * fronts join in under a locked brake or a big slide. Width follows how far
   * sideways the tyre is being dragged.
   */
  private tyres(v: Vehicle, on: boolean, slide: number, front: boolean, dt: number): void {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), l = v.spec.wheelBase / 2, w = v.spec.wheelX;
    const speed = Math.hypot(v.vx, v.vz), dark = clamp(0.42 + slide * 0.07, 0.42, 0.86);
    this.puff -= dt;
    [[-l, w], [-l, -w], [l, w], [l, -w]].forEach(([f, q], i) => {
      const x = v.x + s * f + c * q, z = v.z + c * f - s * q, was = this.skid[i];
      if (!on || (i > 1 && !front) || !isFirmAt(x, z)) {
        // Let the mark fade out instead of ending in a hard edge.
        if (was?.end) this.effects.addSkid(was.end, this.skidEnd(x, z, was.x, was.z, was.w, 0));
        this.skid[i] = null;
        return;
      }
      const dx = was ? x - was.x : v.vx * dt, dz = was ? z - was.z : v.vz * dt, d = Math.hypot(dx, dz);
      if (was && (d < 0.3 || d > 6)) {
        if (d > 6) this.skid[i] = null;
        return;
      }
      const across = speed > 0.5 ? Math.abs((v.vx * c - v.vz * s) / speed) : 0, wide = TYRE * (0.92 + across * 0.55);
      const end = this.skidEnd(x, z, x - dx, z - dz, wide, was ? dark * (i > 1 ? 0.7 : 1) : 0);
      if (was?.end) this.effects.addSkid(was.end, end);
      this.skid[i] = { x, z, w: wide, end };
      if (slide > 1.5 && i < 2 && i === Math.floor(this.time * 30) % 2) this.effects.emitSmoke(x, v.y + 0.15, z, 1, false, 0.3);
    });
  }

  /** The two edges of a tyre mark at (x, z), square to where the tyre came from. */
  private skidEnd(x: number, z: number, fx: number, fz: number, wide: number, dark: number): SkidEnd {
    const dx = x - fx, dz = z - fz, d = Math.hypot(dx, dz) || 1, nx = (-dz / d) * wide * 0.5, nz = (dx / d) * wide * 0.5;
    return [x + nx, z + nz, x - nx, z - nz, groundY(x, z) + 0.022, dark];
  }

  /* ================================================================ */
  /*  City life                                                        */
  /* ================================================================ */

  /** Write the player's progress out: cash, armour, guns and ammunition. */
  private saveProgress(): void {
    try {
      const data: SaveData = {
        cash: Math.max(0, Math.floor(this.cash)),
        armour: Math.max(0, Math.min(100, Math.round(this.armour))),
        owned: [...this.owned],
        mags: Object.fromEntries(SLOTS.map((id) => [id, { mag: this.mags[id].mag, reserve: this.mags[id].reserve }])),
        car: this.myCar
          ? { m: this.myCar.model, c: this.myCar.color, x: this.myCar.x, z: this.myCar.z, yaw: this.myCar.yaw, hp: this.myCar.health }
          : null,
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      /* storage may be blocked: carry on unsaved */
    }
  }

  /** Read it back. Anything malformed simply leaves the fresh-start defaults in place. */
  private loadProgress(): void {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Partial<SaveData>;
      if (typeof d.cash === "number" && Number.isFinite(d.cash)) this.cash = Math.max(0, Math.floor(d.cash));
      if (typeof d.armour === "number" && Number.isFinite(d.armour)) this.armour = Math.max(0, Math.min(100, d.armour));
      if (Array.isArray(d.owned)) for (const id of d.owned) if (id in WEAPONS) this.owned.add(id);
      if (d.car && typeof d.car === "object" && d.car.m in CAR_SPECS && Number.isFinite(d.car.x) && Number.isFinite(d.car.z)) {
        this.savedCar = {
          m: d.car.m,
          c: typeof d.car.c === "string" ? d.car.c : "#c9ccce",
          x: clamp(d.car.x, -700, 700),
          z: clamp(d.car.z, -700, 700),
          yaw: Number.isFinite(d.car.yaw) ? d.car.yaw : 0,
          hp: Number.isFinite(d.car.hp) ? clamp(d.car.hp, 0, 100) : 100,
        };
      }
      if (d.mags) {
        for (const id of SLOTS) {
          const m = d.mags[id];
          if (m && Number.isFinite(m.mag) && Number.isFinite(m.reserve)) {
            this.mags[id].mag = Math.max(0, Math.floor(m.mag));
            this.mags[id].reserve = Math.max(0, Math.floor(m.reserve));
          }
        }
      }
    } catch {
      /* a corrupt save loads as a fresh start */
    }
  }

  /** Race bests, kept with the rest of the player's progress. */
  private saveRaceBest(): void {
    try {
      localStorage.setItem(RACE_BEST_KEY, JSON.stringify(this.raceBest));
    } catch {
      /* storage may be blocked */
    }
  }

  private loadRaceBest(): void {
    try {
      const raw = localStorage.getItem(RACE_BEST_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, unknown>;
      for (const def of RACES) {
        const v = d[def.id];
        if (typeof v === "number" && Number.isFinite(v) && v > 0) this.raceBest[def.id] = v;
      }
    } catch {
      /* a corrupt record loads as no bests yet */
    }
  }

  /** A race time as m:ss.t. */
  private raceTimeText(t: number): string {
    return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
  }

  private live(dt: number): void {
    this.saveT -= dt;
    if (this.saveT <= 0) {
      this.saveT = 5;
      this.saveProgress();
    }
    // The city thins out after dark: full rush by day, a skeleton service at night.
    const wantCars = Math.round(62 - 36 * this.world.env.dark);
    if (Math.abs(wantCars - this.trafficCountSet) >= 2) {
      this.trafficCountSet = wantCars;
      this.traffic.setTrafficCount(wantCars);
    }
    const v = this.car, x = v ? v.x : this.pos.x, z = v ? v.z : this.pos.z;
    const hitters: Hitter[] = [], cars: Array<{ x: number; z: number; vx: number; vz: number }> = [], still: Box[] = [];
    const rest = (q: Vehicle): void => {
      if (Math.hypot(q.x - x, q.z - z) < 200) still.push({ x: q.x, z: q.z, yaw: q.yaw, hl: q.spec.length / 2, hw: q.spec.width / 2 });
    };
    const hit = (q: Vehicle, player: boolean): void => {
      hitters.push({ x: q.x, z: q.z, yaw: q.yaw, hl: q.spec.length / 2, hw: q.spec.width / 2, vx: q.vx, vz: q.vz, player });
    };
    if (v) hit(v, true);
    if (v && Math.hypot(v.vx, v.vz) < 0.8) rest(v);
    for (const p of this.parked) {
      if (Math.hypot(p.vx, p.vz) > 1.5) hit(p, true);
      else rest(p);
    }
    for (const t of this.traffic.cars) if (t.speed < 0.3) rest(t.vehicle);
    for (const t of this.traffic.cars) cars.push({ x: t.vehicle.x, z: t.vehicle.z, vx: Math.sin(t.yaw) * t.speed, vz: Math.cos(t.yaw) * t.speed });
    if (v) cars.push(v);
    const dir = this.camera.getWorldDirection(this.focus);
    const py = v ? v.y + 0.9 : this.pos.y + 1.05;
    this.npcs.step(dt, { px: x, py, pz: z, wanted: this.wanted, inCar: !!v, speed: v ? Math.hypot(v.vx, v.vz) : Math.hypot(this.walkX, this.walkZ), armed: !v && WEAPONS[this.weapon].kind === "gun", down: this.down, footSpeed: v ? 0 : Math.hypot(this.walkX, this.walkZ), camX: dir.x, camZ: dir.z, hitters, cars, still, hp: this.playerHp, clock: this.time });
    for (const e of this.npcs.events) {
      if (e.type === "vanish") {
        this.effects.emitSmoke(e.x, e.y + 0.3, e.z, 5, false, 0.9);
        continue;
      }
      if (e.type === "shoot") {
        this.policeShot(e, x, py, z);
        continue;
      }
      if (e.type === "melee") {
        this.takePunch(e);
        continue;
      }
      // Officers always drop something; anyone else the player takes out, about half the time.
      // Pockets hold cash. Guns and rounds come from the shops.
      if (e.type === "out" && e.byPlayer && Math.random() < 0.7) this.pickups.drop(e.x, e.z, 15 + Math.floor(Math.random() * 76));
      if (!e.byPlayer) continue;
      this.report(e);
      // Bullets and fists give their own feedback the moment they land.
      if (e.cause !== "car") continue;
      this.commitCrime(e.cop ? 24 : e.type === "out" ? 22 : 9);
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
    if (!v && isRoadAt(x, z)) this.hazards.push({ x, z, radius: 0.55, player: true });
    const box = (q: Vehicle, driven: boolean): void => void this.hazards.push({ x: q.x, z: q.z, radius: 0, hl: q.spec.length / 2, hw: q.spec.width / 2, yaw: q.yaw, speed: Math.hypot(q.vx, q.vz), driven, player: driven });
    for (const p of this.parked) if (isRoadAt(p.x, p.z)) box(p, false);
    if (v) box(v, true);
    // After dark every driver in the city puts their lights on.
    const darkNow = this.world.env.dark;
    const nightHeads = darkNow > 0.45;
    for (const t of this.traffic.cars) t.vehicle.heads = nightHeads || t.pursuer || t.vehicle.shirt % 9 < 2;
    if (this.car && !this.down) {
      if (darkNow > 0.55 && !this.nightLit) {
        this.nightLit = true;
        if (!this.car.heads) this.lights();
      } else if (darkNow < 0.3) this.nightLit = false;
    }
    if (this.rainGain && this.audio) {
      const target = this.paused || this.phase !== "playing" ? 0 : this.world.env.wet * (this.car ? 0.05 : 0.13);
      this.rainGain.gain.setTargetAtTime(target, this.audio.currentTime, 0.4);
    }
    // The pursuit: wanted and driving means cruisers join the hunt behind you,
    // faster the further away they are, and leave when the heat does.
    {
      const pc = this.car;
      const wantP = this.wanted >= 1 && pc && !this.down ? Math.min(4, 1 + Math.ceil(this.wanted / 2)) : 0;
      let pCount = 0;
      this.nearestPursuer = Infinity;
      for (const t of this.traffic.cars) {
        if (!t.pursuer) continue;
        pCount++;
        const dd = Math.hypot(t.vehicle.x - (pc ? pc.x : this.pos.x), t.vehicle.z - (pc ? pc.z : this.pos.z));
        if (dd < this.nearestPursuer) this.nearestPursuer = dd;
        if (t.vehicle.wrecked || t.vehicle.health <= 0) {
          t.wreckT += dt;
          if (t.wreckT > 9) this.traffic.releaseVehicle(this.traffic.retirePursuer(t));
        } else if (pc && t.idle > 16 && dd > 75) {
          this.traffic.releaseVehicle(this.traffic.retirePursuer(t));
        }
        t.huntT = dd > 110 ? t.huntT + dt : 0;
        if (t.huntT > 20) this.traffic.releaseVehicle(this.traffic.retirePursuer(t));
      }
      this.traffic.pursuePoint = pc ? { x: pc.x, z: pc.z } : null;
      const pSpeedNow = pc ? Math.hypot(pc.vx, pc.vz) : 0;
      this.traffic.pursueSpeed = wantP ? Math.min(37, Math.max(11, pSpeedNow + (this.nearestPursuer > 55 ? 7 : 2.5))) : 0;
      this.pursueGrace = wantP ? 6 : Math.max(0, this.pursueGrace - dt);
      this.pursueSpawnT -= dt;
      if (wantP && pc && pCount < wantP && this.pursueSpawnT <= 0) {
        this.pursueSpawnT = 1.2;
        const hx = Math.sin(pc.yaw), hz = Math.cos(pc.yaw);
        const side = (pCount % 2 === 0 ? 1 : -1) * 14;
        const back = 115 - pCount * 20;
        const spawned = this.traffic.spawnPursuer(pc.x - hx * back + hz * side, pc.z - hz * back - hx * side);
        if (spawned) this.fleet.personalise(spawned.vehicle);
      }
      if (!wantP && this.pursueGrace <= 0) {
        for (const t of [...this.traffic.cars]) if (t.pursuer) this.traffic.releaseVehicle(this.traffic.retirePursuer(t));
      }
      if (this.sirenGain && this.sirenOsc && this.audio) {
        const on = !this.paused && this.phase === "playing" && this.nearestPursuer < 240;
        const tt = this.audio.currentTime;
        this.sirenOsc.frequency.setTargetAtTime(Math.floor(this.time * 1.6) % 2 === 0 ? 730 : 990, tt, 0.07);
        this.sirenGain.gain.setTargetAtTime(on ? Math.max(0, 1 - this.nearestPursuer / 240) * 0.045 : 0, tt, 0.25);
      }
    }
    // Cornered and stopped with the law on top of you: that is a bust, not a chase.
    {
      let trapped = false;
      if (this.wanted >= 1 && !this.down) {
        if (this.car) trapped = Math.hypot(this.car.vx, this.car.vz) < 1.2 && this.nearestPursuer < 8;
        else {
          let nd = Infinity;
          for (const a of this.npcs.agents) if (a.cop && a.hp > 0) nd = Math.min(nd, Math.hypot(a.x - x, a.z - z));
          trapped = Math.hypot(this.walkX, this.walkZ) < 1.2 && nd < 4.5;
        }
      }
      this.bustT = trapped ? this.bustT + dt : Math.max(0, this.bustT - dt * 2);
      if (this.bustT > 2.5) {
        this.bustT = 0;
        this.goDown("police");
      }
    }
    this.raceDirector(dt);
    this.sprayUpdate(dt);
    this.jobDirector(dt);
    this.traffic.update(dt, { x, z }, this.hazards);
    // Cruisers strobe their indicators at the city while the own-mesh lamps flash red and blue up close.
    {
      const side = Math.floor(this.time * 2.2) % 2 === 0 ? -1 : 1;
      for (const t of this.traffic.cars) if (t.pursuer && !t.vehicle.wrecked) t.vehicle.signal = side as -1 | 1;
    }
    for (const h of this.traffic.honks) {
      if (h.style === "skid") {
        this.carsound.skid(h.x, h.z, this.ear);
        continue;
      }
      this.carsound.honk(h.type, h.style, h.x, h.z, this.ear, h.seed);
      this.npcs.honked(h.x, h.z, h.yaw, h.style !== "tap", Math.hypot(h.x - x, h.z - z) < 30);
    }
    this.traffic.honks.length = 0;
  }

  /* ================================================================ */
  /*  Combat                                                           */
  /* ================================================================ */

  /** The hero squares up to the reticle instead of the way he is walking. */
  private get facing(): boolean {
    return !this.car && (this.aiming || this.faceT > 0 || this.guarding || this.swing !== null);
  }

  /** Bare hands and aim held: block. */
  private get guarding(): boolean {
    return !this.car && !this.down && this.aimHeld && this.weapon === "fists" && !this.swing;
  }

  /** Reload progress 0..1, across all the shells still to go in for a shotgun. */
  private get reloading(): number {
    return this.reloadT > 0 ? clamp(1 - this.reloadT / this.reloadTotal, 0.01, 1) : 0;
  }

  private selectWeapon(id: WeaponId): void {
    if (id === this.weapon || this.down) return;
    if (this.owned.has(id)) this.finishMeal();
    if (!this.owned.has(id)) return this.say(`No ${WEAPONS[id].name} yet · sold at Vela Arms`);
    this.lastGun = this.weapon;
    this.weapon = id;
    this.reloadT = this.pressT = this.faceT = this.touchAimT = 0;
    this.fireCool = this.bloom = 0;
    this.sinceShot = 9;
    this.swing = null;
    this.drawT = WEAPONS[id].draw;
    this.rig.ready = 0;
    this.wakeAudio();
    this.sfx.draw();
  }

  private beginReload(): void {
    if (this.car || this.down || this.reloadT > 0) return;
    const w = WEAPONS[this.weapon], m = this.mags[this.weapon];
    if (w.kind !== "gun" || m.mag >= w.mag || m.reserve <= 0) return;
    // An empty gun also needs its slide or bolt released.
    this.reloadT = this.reloadTotal = w.shells ? w.reload : w.reload * (m.mag === 0 ? 1.22 : 1);
    if (!w.shells) this.sfx.magOut();
  }

  private finishReload(): void {
    this.reloadT = 0;
    const w = WEAPONS[this.weapon], m = this.mags[this.weapon];
    if (w.kind !== "gun") return;
    const take = Math.min(w.shells ? 1 : w.mag - m.mag, m.reserve);
    m.mag += take;
    m.reserve -= take;
    if (!w.shells) return this.sfx.magIn();
    this.sfx.shell();
    // Keep feeding shells until it is full or the trigger is pulled.
    if (m.mag < w.mag && m.reserve > 0) this.reloadT = this.reloadTotal = w.reload;
    else this.sfx.pump(0.1);
  }

  /** Heat rises with every crime; stars follow, and fall once nobody can see the player. */
  private commitCrime(points: number): void {
    if (!POLICE || points <= 0 || this.down) return;
    this.crimeAge = 0;
    this.heat = Math.min(110, this.heat + points);
    this.npcs.report(this.car ? this.car.x : this.pos.x, this.car ? this.car.z : this.pos.z);
    this.syncWanted();
  }

  private syncWanted(): void {
    const w = this.heat <= 0.01 ? 0 : Math.min(5, Math.ceil(this.heat / 20));
    if (w === this.wanted) return;
    this.wanted = w;
    if (w === 0) this.npcs.standDown();
  }

  /** Distance and stereo position of something in the world, as heard from the camera. */
  private hear(x: number, z: number): [number, number] {
    const dx = x - this.camera.position.x, dz = z - this.camera.position.z, d = Math.hypot(dx, dz), r = this.cam.right;
    return [d, d > 0.5 ? ((dx * r.x + dz * r.z) / d) * 0.8 : 0];
  }

  /** Someone shoots at the player. Cars and walls in between really do stop the round. */
  private policeShot(e: NpcEvent, px: number, py: number, pz: number): void {
    const tx = e.tx ?? px, ty = e.ty ?? py, tz = e.tz ?? pz, len = Math.hypot(tx - e.x, ty - e.y, tz - e.z) || 1;
    const org = this.rayOrg.set(e.x, e.y, e.z), dir = this.shotDir.set((tx - e.x) / len, (ty - e.y) / len, (tz - e.z) / len);
    const lands = e.damage > 0, hit = this.traceShot(org, dir, lands ? len : 70, false, this.car);
    const t = hit.t, ex = org.x + dir.x * t, ey = org.y + dir.y * t, ez = org.z + dir.z * t, [d, pan] = this.hear(e.x, e.z);
    this.effects.emitTracer(e.x, e.y, e.z, ex, ey, ez);
    this.effects.emitFlash(e.x, e.y, e.z, e.armed ? 0.34 : 0.42, dir.x, dir.y, dir.z);
    this.sfx.shot(WEAPONS[e.armed ? "smg" : "pistol"], d, pan);
    if (hit.kind !== "none" && (!lands || t < len - 0.7)) {
      if (hit.vehicle) this.bulletCar(hit.vehicle, 2.5, ex, ey, ez, dir, false);
      else this.strikeSurface(hit, ex, ey, ez);
      if (!lands && !this.car && Math.random() < 0.6) this.sfx.whiz(pan);
      return;
    }
    if (!lands) return void (this.car || this.sfx.whiz(pan));
    if (this.car) {
      this.bulletCar(this.car, 3.2, ex, this.car.y + 0.7, ez, dir, false);
      this.shake = Math.max(this.shake, 0.14);
      // Bodywork takes most of it.
      this.hurtPlayer(e.damage * 0.3, e.x, e.z, "police");
    } else {
      this.effects.emitWound(ex, ey, ez, dir.x, dir.y, dir.z, false);
      this.hurtPlayer(e.damage, e.x, e.z, "police");
    }
  }

  /** A local lands a punch, unless the player's guard is up and facing them. */
  private takePunch(e: NpcEvent): void {
    const dx = e.x - this.pos.x, dz = e.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
    if (this.car || this.down || d > 1.95 || this.dodgeT > 0.12) return;
    const front = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / d > 0.35;
    if (this.guarding && front) {
      this.sfx.punch(false, true);
      this.shake = Math.max(this.shake, 0.12);
      return this.hurtPlayer(e.damage * 0.12, e.x, e.z, "fight", true);
    }
    this.sfx.punch(false);
    this.walkX -= (dx / d) * 2.4;
    this.walkZ -= (dz / d) * 2.4;
    this.hurtPlayer(e.damage, e.x, e.z, "fight");
  }

  private hurtPlayer(amount: number, x: number, z: number, by: DownBy, soft = false): void {
    if (this.down || amount <= 0) return;
    if (this.armour > 0) {
      const soaked = Math.min(this.armour, amount * ARMOUR_SOAK);
      this.armour -= soaked;
      amount -= soaked;
    }
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.hurtAt = performance.now();
    if (!soft) {
      this.healthFlash = Math.min(1, 0.45 + amount * 0.04);
      this.flinch = 1;
      this.shake = Math.max(this.shake, 0.16);
      this.sfx.hurt();
      const near = this.wounds.find((w) => Math.hypot(w.x - x, w.z - z) < 2.5);
      if (near) near.life = 1;
      else this.wounds.push({ x, z, life: 1 });
      if (this.wounds.length > 6) this.wounds.shift();
    }
    if (this.playerHp <= 0) this.goDown(by);
  }

  private goDown(by: DownBy): void {
    this.down = true;
    this.downBy = by;
    this.downFine = by === "police" ? Math.min(this.cash, 100 + 75 * this.wanted) : 0;
    this.bustT = 0;
    this.downT = 3.4;
    this.release();
    this.swing = null;
    this.reloadT = this.faceT = this.touchAimT = 0;
    this.hush();
    this.tone([180, 120], 0.55, 0.08);
  }

  private respawn(): void {
    if (this.car) {
      const v = this.car;
      this.park(v);
      v.braking = false;
      v.heads = false;
      v.signal = 0;
      v.transient = true;
      this.car = null;
      this.mode = "foot";
      this.drifting = false;
    }
    this.down = false;
    this.grounded = true;
    this.vy = 0;
    this.playerHp = 100;
    this.heat = 0;
    this.wanted = 0;
    this.crimeAge = 99;
    this.endRace();
    this.raceOfferT = 20;
    this.bustT = 0;
    if (this.downFine > 0) {
      this.cash -= this.downFine;
      this.say(`Fine paid · -$${this.downFine}`);
      this.downFine = 0;
    }
    this.healthFlash = this.flinch = this.bloom = 0;
    this.reloadT = 0;
    this.wounds.length = 0;
    this.meal = null;
    this.fed = this.energy = 0;
    this.npcs.standDown();
    this.pos.set(SPAWN.x, groundY(SPAWN.x, SPAWN.z), SPAWN.z);
    this.yaw = SPAWN.yaw;
    this.walkX = this.walkZ = 0;
    this.rig.root.rotation.set(0, this.yaw, 0, "YXZ");
    this.rig.root.visible = true;
    this.cam.setEnabled(true);
    this.setView(this.yaw + Math.PI, 1.3, FOOT_DIST);
    this.feed.length = 0;
  }

  /** Add to the hit feed; quick hits on the same person run together. */
  private report(e: NpcEvent): void {
    if (e.type !== "hit" && e.type !== "out") return;
    const at = performance.now(), hp = Math.round((e.hp / (e.maxHp ?? 100)) * 100), who = e.who ?? -1;
    const last = this.feed.find((f) => f.who === who && at - f.at < 2600);
    if (last) {
      last.damage += e.damage;
      last.kind = e.type;
      last.hp = hp;
      last.at = at;
      last.head ||= !!e.head;
      return;
    }
    this.feed.push({ id: ++this.feedId, kind: e.type, label: e.label, damage: e.damage, hp, at, who, head: !!e.head });
    if (this.feed.length > 4) this.feed.shift();
  }

  private say(text: string): void {
    this.notice = { text, at: performance.now() };
  }

  /** Per-frame combat housekeeping, aiming and the trigger. */
  private combat(dt: number): void {
    const w = WEAPONS[this.weapon], gun = w.kind === "gun" && !this.car, held = this.fireHeld || this.keyFire;
    this.sinceShot += dt;
    this.fireCool = Math.max(this.fireCool - dt, w.auto && held ? -dt : 0);
    this.drawT = Math.max(0, this.drawT - dt);
    this.faceT = Math.max(0, this.faceT - dt);
    this.touchAimT = Math.max(0, this.touchAimT - dt);
    this.alarmT = Math.max(0, this.alarmT - dt);
    this.comboT = Math.max(0, this.comboT - dt);
    this.bloom = Math.max(0, this.bloom - w.settle * dt);
    this.flinch = Math.max(0, this.flinch - dt * 3.4);
    this.view.hit = Math.max(0, this.view.hit - dt * 3.4);
    this.healthFlash = Math.max(0, this.healthFlash - dt * 2.2);
    for (let i = this.wounds.length - 1; i >= 0; i--) if ((this.wounds[i].life -= dt * 0.75) <= 0) this.wounds.splice(i, 1);
    this.crimeAge += dt;
    if (this.heat > 0 && this.crimeAge > LOSE_SIGHT && this.npcs.unseen > LOSE_SIGHT) {
      this.heat = Math.max(0, this.heat - 5 * dt);
      this.syncWanted();
    }
    this.digest(dt);
    this.pickups.update(dt, this.pos.x, this.pos.z, this.car || this.down ? null : (n) => this.earn(n, "Cash"));
    this.view.over = "none";
    if (this.down) {
      this.aiming = false;
      this.downT -= dt;
      if (this.downT <= 0) this.respawn();
      return;
    }
    if (this.playerHp < 100 && performance.now() - this.hurtAt > (this.fed > 0 ? RECOVER.fedWait : RECOVER.wait) * 1000) this.playerHp = Math.min(100, this.playerHp + (this.fed > 0 ? RECOVER.fedRate : RECOVER.rate) * dt);
    if (this.touchCombat && gun && held) this.touchAimT = 0.9;
    this.aiming = gun && (this.aimHeld || this.touchAimT > 0);
    if (this.car) {
      this.aimHeld = false;
      this.pressT = 0;
      return;
    }
    if (gun) this.gunplay(w, dt, held);
    else this.brawl(dt, held);
    this.pressT = Math.max(0, this.pressT - dt);
  }

  private gunplay(w: WeaponDef, dt: number, held: boolean): void {
    const m = this.mags[this.weapon];
    this.sight(w, dt);
    if (this.facing) this.yaw = dampAngle(this.yaw, this.aimYaw(), 18, dt);

    if (this.reloadT > 0) {
      // A shotgun can be fired with whatever is already in it.
      if (w.shells && this.pressT > 0 && m.mag > 0) {
        this.reloadT = 0;
        this.fireCool = Math.max(this.fireCool, 0.16);
        this.sfx.pump();
      } else if ((this.reloadT -= dt) <= 0) this.finishReload();
      if (this.reloadT > 0) return;
    }
    if (this.drawT > 0) return;
    if (m.mag <= 0) {
      if (this.pressT > 0) {
        this.sfx.dry();
        this.pressT = 0;
        if (m.reserve <= 0) this.say(`${w.name} is empty`);
      }
      if (m.reserve > 0 && this.sinceShot > 0.32) this.beginReload();
      return;
    }
    const pull = w.auto ? held || this.pressT > 0 : this.pressT > 0 || (held && this.sinceShot >= 1 / w.holdRate);
    if (!pull) return;
    // Rate of fire holds even when a frame is longer than the gap between rounds.
    for (let n = 0; n < 4 && this.fireCool <= 0 && m.mag > 0; n++) {
      this.fire(w);
      this.fireCool += 1 / w.rate;
      this.pressT = 0;
      if (!w.auto) break;
    }
  }

  /** Work out what the reticle is on, and whether the gun can actually reach it. */
  private sight(w: WeaponDef, dt: number): void {
    const cam = this.camera.position, dir = this.camera.getWorldDirection(this.rayDir);
    this.chest.set(this.pos.x, this.pos.y + 1.42, this.pos.z);
    // Start level with the hero: nothing between the camera and his back can be hit.
    const lead = Math.max(0, (this.chest.x - cam.x) * dir.x + (this.chest.y - cam.y) * dir.y + (this.chest.z - cam.z) * dir.z + 0.35);
    this.rayOrg.copy(cam).addScaledVector(dir, lead);
    const { hit, blocked } = this.shotPath(dir, w.range);
    this.view.over = blocked ? "blocked" : hit.agent ? (hit.agent.cop || hit.agent.state === "brawl" ? "foe" : "person") : "none";
    if (hit.agent && !blocked && this.aiming && hit.t < 14) this.npcs.threaten(hit.agent, dt, this.pos.x, this.pos.z);
  }

  /**
   * A shot goes where the reticle points, but it leaves from the hero: whatever
   * stands between him and that spot gets hit instead. Leaves the impact in `mark`.
   */
  private shotPath(dir: THREE.Vector3, range: number): { hit: ShotHit; blocked: boolean } {
    const hit = this.traceShot(this.rayOrg, dir, range, true, null);
    this.mark.copy(this.rayOrg).addScaledVector(dir, hit.t);
    const reach = this.fromChest.subVectors(this.mark, this.chest).length();
    if (reach < 0.4) return { hit, blocked: false };
    this.fromChest.divideScalar(reach);
    const near = this.traceShot(this.chest, this.fromChest, reach, true, null);
    if (near.kind === "none" || near.t > reach - 0.45 || (near.agent && near.agent === hit.agent) || (near.vehicle && near.vehicle === hit.vehicle)) return { hit, blocked: false };
    this.mark.copy(this.chest).addScaledVector(this.fromChest, near.t);
    return { hit: near, blocked: true };
  }

  /** Heading from the hero to whatever the reticle is on. */
  private aimYaw(): number {
    const dx = this.mark.x - this.pos.x, dz = this.mark.z - this.pos.z;
    if (Math.hypot(dx, dz) > 3) return Math.atan2(dx, dz);
    const f = this.camera.getWorldDirection(this.focus);
    return Math.atan2(f.x, f.z);
  }

  /** Half-angle of the cone the next round falls in. */
  private cone(w: WeaponDef): number {
    const a = this.aiming, move = Math.min(1, Math.hypot(this.walkX, this.walkZ) / 6.6);
    return (a ? w.adsSpread : w.spread) + w.moveSpread * move * (a ? 0.6 : 1) + (this.grounded ? 0 : 0.035) + this.bloom * (a ? 0.5 : 1);
  }

  private fire(w: WeaponDef): void {
    const gun = this.rig.guns[this.weapon as GunId], cone = this.cone(w);
    this.mags[this.weapon].mag--;
    this.sinceShot = 0;
    this.faceT = 0.75;
    this.yaw = this.aimYaw();
    this.rig.ready = 1;
    this.poseHero(0);

    this.camera.getWorldDirection(this.rayDir);
    this.aimAssist(this.rayOrg, this.rayDir, w.range);
    gun.tip.getWorldPosition(this.muzzlePos);
    this.heroKick = 1;
    const mz = this.muzzlePos;
    this.effects.emitFlash(mz.x, mz.y, mz.z, 0.3 + w.kick * 0.42, this.rayDir.x, this.rayDir.y, this.rayDir.z);
    this.sfx.shot(w);
    const port = gun.port.getWorldPosition(this.focus), side = this.cam.right;
    this.effects.emitCasing(port.x, port.y, port.z, side.x, side.z, groundY(this.pos.x, this.pos.z));
    if (w.shells && this.mags[this.weapon].mag > 0) this.sfx.pump(0.24);

    // Trace every pellet first and add them up, so one blast is one hit per person or car.
    const people = new Map<Agent, { damage: number; stagger: number; head: boolean; legs: boolean; x: number; y: number; z: number }>();
    const cars = new Map<Vehicle, { n: number; x: number; y: number; z: number }>();
    for (let i = 0; i < w.pellets; i++) {
      const dir = this.scatter(this.rayDir, cone), { hit } = this.shotPath(dir, w.range), { x, y, z } = this.mark;
      this.effects.emitTracer(mz.x, mz.y, mz.z, x, y, z);
      if (hit.agent) {
        const far = falloffAt(w, Math.hypot(x - this.chest.x, z - this.chest.z)), head = hit.zone === "head", legs = hit.zone === "legs";
        const p = people.get(hit.agent) ?? { damage: 0, stagger: 0, head: false, legs: false, x, y, z };
        p.damage += w.damage * far * (head ? w.headMul : legs ? w.limbMul : 1);
        p.stagger += w.stagger * far * (legs ? 1.5 : 1);
        p.head ||= head;
        p.legs ||= legs;
        people.set(hit.agent, p);
      } else if (hit.vehicle) {
        const c = cars.get(hit.vehicle) ?? { n: 0, x, y, z };
        c.n++;
        cars.set(hit.vehicle, c);
      } else if (hit.kind !== "none") this.strikeSurface(hit, x, y, z);
    }

    const { x: dx, y: dy, z: dz } = this.rayDir, flat = Math.hypot(dx, dz) || 1;
    for (const [a, p] of people) {
      const cop = a.cop, fighting = a.state === "brawl";
      this.npcs.harm(a, { damage: Math.max(1, Math.round(p.damage)), nx: dx / flat, nz: dz / flat, cause: "gun", head: p.head, legs: p.legs, stagger: p.stagger, push: w.push });
      const dead = a.hp <= 0, [d, pan] = this.hear(a.x, a.z);
      this.effects.emitWound(p.x, p.y, p.z, dx, dy, dz, p.head || dead);
      this.sfx.flesh(d, pan);
      this.confirm(dead ? "kill" : p.head ? "head" : "body");
      if (dead && (p.head || w.shells)) this.hitStop = 0.045;
      // Wounding someone is worth half a star; killing a civilian one, an officer more.
      this.commitCrime(cop ? (dead ? 27 : 7) : fighting ? (dead ? 16 : 4) : dead ? 22 : 8);
    }
    for (const [v, c] of cars) {
      this.bulletCar(v, w.vehicle * c.n, c.x, c.y, c.z, this.rayDir, true);
      this.commitCrime(1.5);
    }

    this.bloom = Math.min(w.bloomMax, this.bloom + w.bloom);
    const steady = this.aiming ? 0.74 : 1;
    this.cam.kick(w.recoil[0] * steady * (0.85 + Math.random() * 0.3), (Math.random() * 2 - 1) * w.recoil[1] * steady);
    this.shake = Math.max(this.shake, w.kick * 0.12);
    if (this.alarmT <= 0) {
      this.alarmT = 0.5;
      this.npcs.gunshot(this.pos.x, this.pos.z);
    }
    this.commitCrime(w.heat);
  }

  /** Tell the player a hit counted. */
  private confirm(kind: "body" | "head" | "kill"): void {
    this.view.hit = 1;
    this.view.hitKind = kind;
    this.sfx.hit(kind);
  }

  /** Bullet into masonry or pavement. */
  private strikeSurface(hit: ShotHit, x: number, y: number, z: number): void {
    this.effects.emitImpact(x, y, z, hit.n.x, hit.n.y, hit.n.z, false, true);
    const [d, pan] = this.hear(x, z);
    if (d < 60) this.sfx.impact(false, d, pan);
  }

  /** Scratch direction inside a cone around `dir`. */
  private scatter(dir: THREE.Vector3, cone: number): THREE.Vector3 {
    const out = this.shotDir, a = Math.random() * Math.PI * 2, r = Math.tan(Math.sqrt(Math.random()) * cone);
    // Perpendicular basis: right = dir × up (fallback for vertical rays), up = right × dir.
    let rx = -dir.z, rz = dir.x;
    const rl = Math.hypot(rx, rz);
    if (rl < 0.05) {
      rx = 1;
      rz = 0;
    } else {
      rx /= rl;
      rz /= rl;
    }
    const ux = -rz * dir.y, uy = rz * dir.x - rx * dir.z, uz = rx * dir.y;
    const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
    return out.set(dir.x + rx * ca + ux * sa, dir.y + uy * sa, dir.z + rz * ca + uz * sa).normalize();
  }

  /** Gentle magnetism toward a person near the reticle: generous on touch screens, none while aiming with a mouse. */
  private aimAssist(origin: THREE.Vector3, dir: THREE.Vector3, range: number): void {
    const cone = this.touchCombat ? 0.17 : this.aiming ? 0 : 0.02;
    // Never pull a shot that already lands on someone: precise aim, headshots included, stays the player's.
    if (cone === 0 || this.traceShot(origin, dir, range, true, null).agent) return;
    let best = cone, hit = false, bx = 0, by = 0, bz = 0;
    for (const a of this.npcs.agents) {
      const st = a.state;
      if (a.hp <= 0 || st === "down" || st === "up" || st === "out") continue;
      const vx = a.x - origin.x, vy = a.y + 1.2 * a.look.height - origin.y, vz = a.z - origin.z, d = Math.hypot(vx, vy, vz);
      if (d < 1.2 || d > range) continue;
      const dot = (vx * dir.x + vy * dir.y + vz * dir.z) / d;
      if (dot < 0.9) continue;
      // Anyone who is a threat pulls harder than a bystander.
      const ang = Math.acos(clamp(dot, -1, 1)) * (a.cop || st === "brawl" ? 0.6 : 1);
      if (ang > best) continue;
      if (this.world.grid.ray(origin, vx / d, vy / d, vz / d, d - 0.7) < d - 0.8) continue;
      best = ang;
      bx = vx / d;
      by = vy / d;
      bz = vz / d;
      hit = true;
    }
    if (hit) dir.set(bx, by, bz);
  }

  /** Nearest thing along a ray: a person, a car, a wall or the ground. */
  private traceShot(org: THREE.Vector3, dir: THREE.Vector3, max: number, people: boolean, skip: Vehicle | null): ShotHit {
    const out: ShotHit = { t: max, kind: "none", agent: null, vehicle: null, zone: "body", n: { x: 0, y: 1, z: 0 } };
    const wall = this.world.grid.ray(org, dir.x, dir.y, dir.z, max);
    if (wall < max) {
      out.t = wall;
      out.kind = "static";
      out.n = { ...this.world.grid.normal };
    }
    const under = (s: number): boolean => org.y + dir.y * s <= groundY(org.x + dir.x * s, org.z + dir.z * s);
    for (let s = 0.6, was = 0; s < out.t; was = s, s += 1 + s * 0.03) {
      if (!under(s)) continue;
      let lo = was, hi = s;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        if (under(mid)) hi = mid;
        else lo = mid;
      }
      out.t = hi;
      out.kind = "ground";
      out.n = { x: 0, y: 1, z: 0 };
      break;
    }
    if (people) for (const a of this.npcs.agents) {
      if (a.hp <= 0 || a.state === "out") continue;
      const h = rayAgent(org, dir, a, out.t);
      if (!h) continue;
      out.t = h.t;
      out.kind = "npc";
      out.agent = a;
      out.zone = h.zone;
    }
    // Tree trunks stop rounds; thin street furniture doesn't.
    for (let s = 0; s < Math.min(out.t, 90); s += 6) {
      this.world.props.near(org.x + dir.x * s, org.z + dir.z * s, 3.2, (p) => {
        if (!p.solid || p.r < 0.15) return;
        const fx = org.x - p.x, fz = org.z - p.z, a = dir.x * dir.x + dir.z * dir.z, b = fx * dir.x + fz * dir.z, q = b * b - a * (fx * fx + fz * fz - p.r * p.r);
        if (a < 1e-6 || q < 0) return;
        const t = (-b - Math.sqrt(q)) / a, y = org.y + dir.y * t;
        if (t <= 0.05 || t >= out.t || y > groundY(p.x, p.z) + 4) return;
        out.t = t;
        out.kind = "static";
        out.agent = null;
        out.n = { x: (fx + dir.x * t) / p.r, y: 0, z: (fz + dir.z * t) / p.r };
      });
    }
    const test = (v: Vehicle): void => {
      if (v === skip || Math.abs(v.x - org.x) > out.t + 4 || Math.abs(v.z - org.z) > out.t + 4) return;
      const s = this.rayVehicle(org, dir, v, out.t);
      if (s <= 0 || s >= out.t) return;
      out.t = s;
      out.kind = "vehicle";
      out.vehicle = v;
      out.agent = null;
    };
    for (const p of this.parked) test(p);
    for (const tc of this.traffic.cars) test(tc.vehicle);
    return out;
  }

  /** Slab test against a car in its own frame: a low body plus a shorter cabin, so shots clear the bonnet. */
  private rayVehicle(o: THREE.Vector3, d: THREE.Vector3, v: Vehicle, max: number): number {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), ox = o.x - v.x, oz = o.z - v.z, H = v.spec.height, W = v.spec.width / 2, L = v.spec.length / 2;
    const p = [ox * c - oz * s, o.y - v.y, ox * s + oz * c], q = [d.x * c - d.z * s, d.y, d.x * s + d.z * c];
    const box = (top: number, long: number, wide: number): number => {
      const lo = [-wide, 0.12, -long], hi = [wide, top, long];
      let t0 = 0, t1 = max;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(q[k]) < 1e-6) {
          if (p[k] < lo[k] || p[k] > hi[k]) return 0;
          continue;
        }
        const a = (lo[k] - p[k]) / q[k], b = (hi[k] - p[k]) / q[k];
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
        if (t0 > t1) return 0;
      }
      return t0;
    };
    if (v.spec.type === "van") return box(H, L, W);
    const body = box(H * 0.64, L, W), cabin = box(H, L * 0.56, W * 0.86);
    return body > 0 && cabin > 0 ? Math.min(body, cabin) : body || cabin;
  }

  /* ---------------- cars under fire ---------------- */

  /** Rounds into bodywork: small dents, sparks, a ping; enough of them and it burns. */
  private bulletCar(v: Vehicle, damage: number, x: number, y: number, z: number, dir: THREE.Vector3, mine: boolean): void {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), rx = x - v.x, rz = z - v.z;
    this.fleet.personalise(v);
    v.dent(rx * c - rz * s, clamp(y - v.y, 0.3, 1.1), rx * s + rz * c, dir.x * c - dir.z * s, dir.x * s + dir.z * c, 0.34, Math.min(0.09, 0.02 + damage * 0.002));
    this.effects.emitImpact(x, y, z, -dir.x, 0.2, -dir.z, true, false);
    const [d, pan] = this.hear(x, z);
    this.sfx.impact(true, d, pan);
    if (v.wrecked) return;
    v.health = Math.max(0, v.health - damage);
    if (mine) v.blamed = true;
    // Drivers don't wait for the fire.
    if (v.role === "traffic" && v.health < 78) this.bail(v);
    if (v.health <= 0 && v.burning <= 0) this.ignite(v, FUSE);
  }

  /** The driver gets out and runs; the car rolls to a stop. */
  private bail(v: Vehicle): void {
    this.loosen(v);
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw), w = v.spec.width / 2 + 0.7;
    this.npcs.eject(v.x + c * w, v.z - s * w, c, -s, ["They're shooting at me!", "Forget the car, run!", "I'm out! I'm out!"]);
  }

  private ignite(v: Vehicle, fuse: number): void {
    if (v.wrecked || v.burning > 0) return;
    if (v.role === "traffic") this.bail(v);
    v.health = 0;
    v.burning = fuse;
    this.sfx.ignite(this.hear(v.x, v.z)[0]);
  }

  /** Burning cars: flames from the engine bay, then the tank goes. */
  private burn(dt: number): void {
    const tend = (v: Vehicle): void => {
      if (v.burning <= 0) return;
      if (Math.floor(v.burning) !== Math.floor(v.burning - dt)) this.npcs.fire(v.x, v.z);
      v.burning -= dt;
      const f = v.spec.length * 0.33, x = v.x + Math.sin(v.yaw) * f, z = v.z + Math.cos(v.yaw) * f;
      if (Math.random() < dt * 34) this.effects.emitFire(x, v.y + 0.85, z, 0.5 + (1 - v.burning / FUSE) * 0.9);
      if (v.burning <= 0) this.explodeCar(v);
    };
    for (const v of [...this.parked]) tend(v);
    if (this.car) tend(this.car);
  }

  private explodeCar(v: Vehicle): void {
    v.burning = 0;
    v.health = 0;
    this.fleet.char(v);
    v.transient = true;
    v.y += 0.8;
    v.yawRate += (Math.random() - 0.5) * 3;
    v.vx += (Math.random() - 0.5) * 2;
    v.vz += (Math.random() - 0.5) * 2;
    if (v === this.car) this.hurtPlayer(999, v.x, v.z, "blast");
    this.blast(v.x, v.y - 0.8, v.z, v, v.blamed);
  }

  /** Fireball: people, cars, street furniture and the player all feel it. */
  private blast(x: number, y: number, z: number, source: Vehicle, mine: boolean): void {
    this.effects.emitExplosion(x, y, z);
    const [d, pan] = this.hear(x, z);
    this.sfx.explosion(d, pan);
    this.shake = Math.max(this.shake, clamp(1.5 - d / 34, 0, 1));
    const reach = (ax: number, az: number): number => clamp(1 - Math.hypot(ax - x, az - z) / BLAST, 0, 1);

    for (const a of [...this.npcs.agents]) {
      const k = reach(a.x, a.z);
      if (k <= 0 || a.hp <= 0) continue;
      const dx = a.x - x, dz = a.z - z, l = Math.hypot(dx, dz) || 1, cop = a.cop;
      this.npcs.harm(a, { damage: Math.round(20 + 150 * k), nx: dx / l, nz: dz / l, cause: "blast", stagger: 200, push: 3 + 7 * k, mine });
      if (mine) this.commitCrime(a.hp > 0 ? 6 : cop ? 24 : 18);
    }
    for (const v of [...this.parked, ...this.traffic.cars.map((t) => t.vehicle), ...(this.car ? [this.car] : [])]) {
      const k = reach(v.x, v.z);
      if (v === source || k <= 0) continue;
      if (v.role === "traffic") this.bail(v);
      const dx = v.x - x, dz = v.z - z, l = Math.hypot(dx, dz) || 1;
      v.vx += (dx / l) * 7 * k;
      v.vz += (dz / l) * 7 * k;
      v.yawRate += (Math.random() - 0.5) * 3 * k;
      if (v.wrecked) continue;
      v.health = Math.max(0, v.health - 105 * k);
      v.blamed ||= mine;
      // Neighbours catch, one after another.
      if (v.health <= 0) this.ignite(v, v === this.car ? FUSE : 0.5 + Math.random() * 1.4);
    }
    this.world.props.near(x, z, 5, (p) => {
      if (!p.solid) this.world.props.knock(p, (p.x - x) * 3, (p.z - z) * 3);
    });
    const px = this.car ? this.car.x : this.pos.x, pz = this.car ? this.car.z : this.pos.z, k = reach(px, pz);
    if (k > 0 && source !== this.car) {
      this.hurtPlayer(130 * k * (this.car ? 0.4 : 1), x, z, "blast");
      if (!this.car) {
        const l = Math.hypot(px - x, pz - z) || 1;
        this.walkX += ((px - x) / l) * 8 * k;
        this.walkZ += ((pz - z) / l) * 8 * k;
        this.vy = 3.4 * k;
        this.grounded = false;
      }
    }
    this.npcs.gunshot(x, z);
    if (mine) this.commitCrime(12);
  }

  /* ---------------- bare hands ---------------- */

  /** Jab, cross, haymaker. Swings step in on whoever is in front. */
  private brawl(dt: number, held: boolean): void {
    if (this.guarding) {
      const f = this.camera.getWorldDirection(this.focus);
      this.yaw = dampAngle(this.yaw, Math.atan2(f.x, f.z), 14, dt);
    }
    const s = this.swing;
    if (s) {
      const def = COMBO[s.step];
      s.t += dt;
      this.yaw = dampAngle(this.yaw, this.meleeYaw, 24, dt);
      if (!s.landed && s.t >= def.hit) {
        s.landed = true;
        this.landPunch(s.step);
      }
      if (s.t < def.len) return;
      this.swing = null;
      this.comboT = 0.45;
      this.comboStep = (s.step + 1) % COMBO.length;
    }
    if ((this.pressT > 0 || held) && !this.guarding && this.drawT <= 0 && this.grounded) this.startSwing(this.comboT > 0 ? this.comboStep : 0);
  }

  private startSwing(step: number): void {
    const def = COMBO[step];
    this.swing = { step, t: 0, landed: false };
    this.pressT = 0;
    this.waving = 0;
    this.sfx.whoosh(step === 2);
    // Lock on to the nearest standing person roughly where the player is looking or facing.
    const f = this.camera.getWorldDirection(this.focus), fl = Math.hypot(f.x, f.z) || 1, hx = Math.sin(this.yaw), hz = Math.cos(this.yaw);
    let best = 3, foe: Agent | null = null;
    for (const a of this.npcs.agents) {
      if (a.hp <= 0 || a.state === "down" || a.state === "up" || a.state === "out") continue;
      const dx = a.x - this.pos.x, dz = a.z - this.pos.z, d = Math.hypot(dx, dz) || 0.01;
      const look = Math.max((dx * f.x + dz * f.z) / (d * fl), (dx * hx + dz * hz) / d);
      const score = d - (a.state === "brawl" || a.cop ? 0.8 : 0);
      if (look < 0.45 || d > 3 || score > best) continue;
      best = score;
      foe = a;
    }
    if (!foe) {
      this.meleeYaw = Math.hypot(this.walkX, this.walkZ) > 1 ? this.yaw : Math.atan2(f.x, f.z);
      return;
    }
    const dx = foe.x - this.pos.x, dz = foe.z - this.pos.z, d = Math.hypot(dx, dz) || 0.01, lunge = clamp((d - 0.95) / def.hit, 0, 9);
    this.meleeYaw = Math.atan2(dx, dz);
    this.walkX = (dx / d) * lunge;
    this.walkZ = (dz / d) * lunge;
  }

  private landPunch(step: number): void {
    const def = COMBO[step], heavy = step === 2, fx = Math.sin(this.meleeYaw), fz = Math.cos(this.meleeYaw);
    this.walkX *= 0.2;
    this.walkZ *= 0.2;
    const hits = this.npcs.agents
      .filter((a) => a.hp > 0 && a.state !== "down" && a.state !== "up" && a.state !== "out")
      .map((a) => ({ a, dx: a.x - this.pos.x, dz: a.z - this.pos.z, d: Math.hypot(a.x - this.pos.x, a.z - this.pos.z) || 0.01 }))
      .filter((h) => h.d < WEAPONS.fists.range && (h.dx * fx + h.dz * fz) / h.d > 0.4)
      .sort((p, q) => p.d - q.d)
      .slice(0, heavy ? 2 : 1);
    for (const { a, dx, dz, d } of hits) {
      const fighting = a.state === "brawl", cop = a.cop;
      this.npcs.harm(a, { damage: def.damage, nx: dx / d, nz: dz / d, cause: "melee", head: heavy, stagger: def.stagger, push: def.push });
      this.effects.emitWound(a.x - (dx / d) * 0.2, a.y + 1.52 * a.look.height, a.z - (dz / d) * 0.2, dx / d, 0.2, dz / d, false);
      this.confirm(a.hp <= 0 ? "kill" : heavy ? "head" : "body");
      this.commitCrime(cop ? 14 : a.hp <= 0 ? 20 : fighting ? 1 : 6);
    }
    if (!hits.length) return;
    this.sfx.punch(heavy);
    this.hitStop = heavy ? 0.085 : 0.035;
    this.shake = Math.max(this.shake, heavy ? 0.34 : 0.16);
  }

  /* ---------------- the hero's body ---------------- */

  /**
   * At the wheel. The car carries the same body that was walking about a moment
   * ago — same face, same jacket — sat down in the driver's seat: the head goes
   * where `SEATS` puts it for this kind of car, and the hips, hands and legs hang
   * off it. Nothing about the character changes on getting in.
   */
  private seatDriver(v: Vehicle, dt: number): void {
    const r = this.rig;
    poseDriving(r, dt, v.steerInput, Math.abs(v.speed), v.spec.height);
    // Car space → world, the same way the fleet places the car itself.
    this.seatQ.setFromEuler(this.seatE.set(v.pitch, v.yaw, v.roll, "YXZ"));
    driverSeat(v, this.seatAt);
    this.seatAt.y -= SEATED_HEAD;
    this.seatAt.applyQuaternion(this.seatQ);
    r.root.position.set(v.x + this.seatAt.x, v.y + this.seatAt.y, v.z + this.seatAt.z);
    r.root.quaternion.copy(this.seatQ);
    r.root.visible = true;
    r.root.updateMatrixWorld(true);
  }

  /** Carry the gun in hand and pose the hero every frame. */
  private poseHero(dt: number): void {
    this.waving = Math.max(0, this.waving - dt);
    this.heroKick = Math.max(0, this.heroKick - dt * 8);
    if (this.car) return void this.seatDriver(this.car, dt);
    const w = WEAPONS[this.weapon], speed = Math.hypot(this.walkX, this.walkZ), s = this.swing, def = s ? COMBO[s.step] : null;
    const gun = w.kind === "gun" && !this.down && !this.meal ? (this.weapon as GunId) : null, t = this.sinceShot;
    // The pump comes back after the shot; a slide snaps, and stays open on an empty magazine.
    const cycle = w.shells ? (t > 0.2 && t < 0.58 ? Math.sin(((t - 0.2) / 0.38) * Math.PI) : 0) : this.mags[this.weapon].mag === 0 && this.reloadT <= 0 && this.weapon === "pistol" ? 1 : Math.max(0, 1 - t / 0.07);
    const heading = speed > 0.4 ? Math.atan2(this.walkX, this.walkZ) - this.yaw : 0;
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.set(this.down ? -1.45 : 0, this.yaw, 0, "YXZ");
    if (this.down) this.rig.root.position.y += 0.26;
    this.rig.root.visible = this.cam.viewMode !== "first";
    animateCharacter(this.rig, dt, {
      speed: this.down ? 0 : speed,
      airborne: !this.grounded,
      vy: this.vy,
      yaw: this.yaw,
      wave: this.waving > 0,
      gun,
      ready: this.aiming || this.faceT > 0,
      pitch: gun ? Math.asin(clamp(this.camera.getWorldDirection(this.focus).y, -1, 1)) : 0,
      kick: this.heroKick * w.kick,
      cycle,
      reload: gun && this.reloadT > 0 ? this.reloading : undefined,
      heading: this.facing ? Math.atan2(Math.sin(heading), Math.cos(heading)) : 0,
      guard: this.comboT > 0 || this.npcs.agents.some((a) => a.state === "brawl" && Math.hypot(a.x - this.pos.x, a.z - this.pos.z) < 7),
      block: this.guarding,
      swing: s && def ? { arm: def.arm, heavy: s.step === 2, t: Math.min(1, s.t / def.len), at: def.hit / def.len } : null,
      flinch: this.flinch,
      eat: this.meal ? { held: this.meal.dish.held, t: (this.meal.t / MEAL) * BITES } : null,
    });
    this.rig.root.updateMatrixWorld(true);
    this.carryMeal();
  }

  /** The food goes where the hands are, always the right way up. */
  private carryMeal(): void {
    const m = this.meal, o = this.plate, b = this.rig.bones;
    o.visible = m !== null;
    if (!m) return;
    // A slice is thin: tip its face up, or it is a line from every angle but above.
    const slice = m.dish.id === "margherita", tilt = slice ? 0.85 : 0.3;
    const held = m.dish.held, done = m.t / MEAL, lift = lifted((m.t / MEAL) * BITES);
    if (held === "plate") b.handL.getWorldPosition(this.grip);
    else b.handR.localToWorld(this.grip.set(-FIST.x, FIST.y, 0));
    this.rig.root.worldToLocal(this.grip);
    if (held === "plate") o.position.set(this.grip.x * 0.4, this.grip.y + 0.045, this.grip.z + 0.12);
    else o.position.set(this.grip.x + 0.02 * lift, this.grip.y - (held === "cup" ? 0.05 : 0.01), this.grip.z + 0.02);
    // Hand food disappears a bite at a time; a cup tips up to drink.
    o.scale.setScalar(held === "hand" ? (1 - 0.55 * done) * (slice ? 1.25 : 1) : held === "plate" ? 0.86 : 1);
    o.rotation.set(held === "cup" ? -0.75 * lift : held === "hand" ? tilt * (1 - 0.8 * lift) : 0, held === "hand" ? Math.PI : 0, held === "hand" ? 0.3 : 0);
    o.updateMatrixWorld(true);
  }

  /** Live crosshair state, read by the overlay on every frame. */
  getCombatView(): CombatView {
    const v = this.view, w = WEAPONS[this.weapon], gun = w.kind === "gun" && !this.car && !this.down;
    v.weapon = this.weapon;
    v.on = gun && this.phase === "playing" && !this.paused && !this.meal && !this.wheel.open;
    v.spread = gun ? (0.5 * Math.tan(this.cone(w))) / Math.tan((this.camera.fov * Math.PI) / 360) : 0;
    v.aim = this.aiming ? 1 : 0;
    v.reload = this.reloading;
    v.empty = gun && this.mags[this.weapon].mag === 0;
    v.hurt.length = 0;
    const f = this.camera.getWorldDirection(this.focus), r = this.cam.right;
    for (const s of this.wounds) {
      const dx = s.x - this.camera.position.x, dz = s.z - this.camera.position.z;
      v.hurt.push({ angle: Math.atan2(dx * r.x + dz * r.z, dx * f.x + dz * f.z), life: s.life });
    }
    return v;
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
    this.route = findRoute(this.traffic.roads.nodes, this.traffic.roads.edges, x, z, this.waypoint.x, this.waypoint.z);
  }

  /* ================= courier jobs ================= */

  private jobDirector(dt: number): void {
    if (this.jobActive) {
      if (this.time > this.jobActive.deadline) this.failJob("Courier job lost · too slow");
      else if (this.car && this.car.health <= 0) this.failJob("Courier job lost · car wrecked");
      return;
    }
    if (this.jobOffer) {
      this.jobOfferT -= dt;
      if (this.jobOfferT <= 0) {
        this.jobOffer = null;
        this.jobRollT = 20;
      }
      return;
    }
    if (!this.car || this.down || this.race || this.phase !== "playing") return;
    this.jobRollT -= dt;
    if (this.jobRollT > 0) return;
    this.jobRollT = 18 + Math.random() * 14;
    this.makeJobOffer();
  }

  private makeJobOffer(): void {
    const pc = this.car;
    if (!pc) return;
    const nodes = this.traffic.roads.nodes;
    let pick: { x: number; z: number; d: number } | null = null;
    for (let k = 0; k < 60 && !pick; k++) {
      const n = nodes[(Math.random() * nodes.length) | 0];
      const d = Math.hypot(n.x - pc.x, n.z - pc.z);
      if (d > 380 && d < 1050) pick = { x: n.x, z: n.z, d };
    }
    if (!pick) return;
    const pay = Math.max(180, Math.round(((140 + pick.d * 0.42) * this.jobMult()) / 5) * 5);
    this.jobOffer = { ...pick, pay };
    this.jobOfferT = 75;
    this.say(`Courier job · $${pay} · ${Math.round(pick.d)} m — press J`);
    this.sfx.pickup();
  }

  toggleJob(): void {
    if (this.phase !== "playing" || this.down || this.photo) return;
    if (this.jobActive) {
      const dest = this.jobActive;
      this.jobActive = null;
      if (this.waypoint && Math.hypot(this.waypoint.x - dest.x, this.waypoint.z - dest.z) < 25) this.clearWaypoint();
      this.jobStreak = 0;
      this.say("Courier job dropped");
      this.jobRollT = 20;
      return;
    }
    if (this.jobOffer && this.car) {
      const o = this.jobOffer;
      this.jobOffer = null;
      this.jobActive = { x: o.x, z: o.z, pay: o.pay, deadline: this.time + (o.d * 1.45) / 11 + 40 };
      this.setWaypoint(o.x, o.z);
      this.say(`Courier job · $${o.pay} · ${Math.round(o.d)} m — go`);
    }
  }

  private jobArrived(): void {
    const j = this.jobActive;
    if (!j || !this.waypoint) return;
    if (Math.hypot(this.waypoint.x - j.x, this.waypoint.z - j.z) > 25) return;
    this.jobActive = null;
    const mult = this.jobMult();
    this.jobStreak++;
    const bonus = Math.round(Math.min(160, Math.max(0, j.deadline - this.time) * 1.2));
    this.earn(j.pay + bonus, `Courier job done${bonus > 25 ? ` +$${bonus} early bonus` : ""}${mult > 1 ? ` · streak ×${mult.toFixed(1)}` : ""}`);
    this.jobRollT = 14;
  }

  private failJob(why: string): void {
    const j = this.jobActive;
    this.jobActive = null;
    this.jobStreak = 0;
    if (j && this.waypoint && Math.hypot(this.waypoint.x - j.x, this.waypoint.z - j.z) < 25) this.clearWaypoint();
    this.say(why);
    this.jobRollT = 16;
  }

  /** Consecutive deliveries banked without a miss: each one pays a little more than the last. */
  private jobMult(): number {
    return Math.min(2.2, 1 + 0.15 * this.jobStreak);
  }

  private jobTelemetry(): { pay: number; distM: number; leftS: number; offer: boolean; mult: number } | null {
    if (this.jobActive) {
      const j = this.jobActive;
      const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
      return { pay: j.pay, distM: Math.hypot(j.x - x, j.z - z), leftS: Math.max(0, j.deadline - this.time), offer: false, mult: this.jobMult() };
    }
    if (this.jobOffer && this.car) return { pay: this.jobOffer.pay, distM: this.jobOffer.d, leftS: this.jobOfferT, offer: true, mult: this.jobMult() };
    return null;
  }

  private navigate(dt: number): void {
    if (!this.waypoint) return;
    const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
    if (Math.hypot(x - this.waypoint.x, z - this.waypoint.z) < 13) {
      this.arrivedAt = performance.now();
      this.tone([523, 659, 784], 0.5, 0.05);
      this.jobArrived();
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
  /* ================= photo mode ================= */

  private photo = false;
  private wantShot = false;
  private readonly phTarget = new THREE.Vector3();
  private phAz = 0;
  private phPol = 1.1;
  private phDist = 8;
  private phFov = 55;

  /** Cycle orbit → first person → hood. */
  cycleCamera(): CamMode {
    const order: CamMode[] = ["third", "first", "hood"];
    const next = order[(order.indexOf(this.cam.viewMode) + 1) % order.length];
    this.setCameraMode(next);
    return next;
  }

  setCameraMode(m: CamMode): void {
    this.cam.setViewMode(m);
    this.say(m === "third" ? "View · third person" : m === "first" ? "View · first person" : "View · hood");
  }

  getCameraMode(): CamMode {
    return this.cam.viewMode;
  }

  togglePhone(): void {
    if (this.phase !== "playing" || this.down) return;
    this.phoneOpen = !this.phoneOpen;
    if (this.phoneOpen) this.release();
    this.wakeAudio();
  }

  closePhone(): void {
    this.phoneOpen = false;
  }

  isPhoneOpen(): boolean {
    return this.phoneOpen;
  }

  /** Skip the world clock ahead (the phone's time button, and Shift+T). */
  skipTime(h: number): void {
    this.world.env.skip(h);
    this.say(`Time skips ahead ${h} hour${h === 1 ? "" : "s"} · ${this.world.env.phase.toLowerCase()}`);
  }

  /** Phone contacts: GPS-marker to a place, and pocket the phone. */
  phoneCall(target: "dealer" | "spray" | "race" | "guns" | "food"): void {
    const x = this.car ? this.car.x : this.pos.x, z = this.car ? this.car.z : this.pos.z;
    const nearVenue = (kind: "guns" | "food" | "cars"): Venue => VENUES.filter((v) => v.kind === kind).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    let px = 0, pz = 0, label = "";
    if (target === "spray") {
      const b = this.world.sprayBooths.map((q) => ({ q, d: Math.hypot(q.x - x, q.z - z) })).sort((a, b2) => a.d - b2.d)[0];
      px = b.q.x; pz = b.q.z; label = "Pay'n Spray";
    } else if (target === "race") {
      const r = RACES.map((q) => ({ q, d: Math.hypot(q.startX - x, q.startZ - z) })).sort((a, b) => a.d - b.d)[0];
      px = r.q.startX; pz = r.q.startZ; label = `${r.q.name} start`;
    } else {
      const v = nearVenue(target === "dealer" ? "cars" : target);
      px = v.x; pz = v.z; label = v.name;
    }
    this.setWaypoint(px, pz);
    this.say(`GPS · ${label} · ${Math.round(Math.hypot(px - x, pz - z))} m`);
    this.phoneOpen = false;
  }

  togglePhoto(): void {
    if (this.phase !== "playing" || this.down || this.wheel.open) return;
    this.photo = !this.photo;
    if (this.photo) {
      this.phTarget.copy(this.target);
      this.phAz = this.cam.azNow;
      this.phPol = this.cam.polNow;
      this.phDist = Math.max(this.cam.distNow, 3);
      this.phFov = this.camera.fov;
      this.wakeAudio();
    }
  }

  private photoFrame(dt: number): void {
    this.phAz = this.cam.azNow;
    this.phPol = clamp(this.cam.polNow, 0.15, 1.52);
    this.phDist = this.cam.distNow;
    const run = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touchRun;
    const sp = this.phDist * 0.9 * (run ? 3 : 1) * dt;
    if (sp > 0) {
      this.camera.getWorldDirection(this.focus).setY(0).normalize();
      const r = this.cam.right;
      const f = (this.keys.has("KeyW") ? 1 : 0) - (this.keys.has("KeyS") ? 1 : 0) + this.stick.y;
      const s = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0) + this.stick.x;
      this.phTarget.x = clamp(this.phTarget.x + this.focus.x * f * sp + r.x * s * sp, -640, 640);
      this.phTarget.z = clamp(this.phTarget.z + this.focus.z * f * sp + r.z * s * sp, -640, 640);
    }
    this.phTarget.y = groundY(this.phTarget.x, this.phTarget.z) + Math.max(1.2, this.phDist * 0.22);
    const fovAdj = (this.keys.has("BracketLeft") ? 1 : 0) - (this.keys.has("BracketRight") ? 1 : 0);
    if (fovAdj !== 0) this.phFov = clamp(this.phFov + fovAdj * 40 * dt, 24, 95);
    this.cam.setView(this.phAz, this.phPol, this.phDist, this.phTarget);
    this.camera.fov = this.phFov;
    this.camera.updateProjectionMatrix();
  }

  private saveShot(): void {
    try {
      const a = document.createElement("a");
      a.href = this.renderer.domElement.toDataURL("image/png");
      a.download = `vela-bay-${Date.now()}.png`;
      a.click();
      this.say("Shot saved");
    } catch { /* screenshots are best-effort */ }
  }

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
      armed: !v && !this.down && WEAPONS[this.weapon].kind === "gun",
      aimFov: WEAPONS[this.weapon].fov,
    });
    const sp = v ? Math.hypot(v.vx, v.vz) : 0;
    this.post.rush = v ? clamp((sp - 17) / 30, 0, 1) * 0.011 : 0;
  }

  /** Draw the frame from the camera the rig just positioned. */
  private present(): void {
    if (!this.renderer.shadowMap.autoUpdate) this.renderer.shadowMap.needsUpdate = this.odd = !this.odd;
    const cam = this.camera;
    this.fleet.sync(cam);
    {
      const ph = Math.floor(this.time * 2.2) % 2 === 0;
      for (const t of this.traffic.cars) {
        if (!t.pursuer || t.vehicle.wrecked) continue;
        if (t.barMats) {
          t.barMats[0].color.setRGB(ph ? 4.2 : 0.16, 0.1, 0.08);
          t.barMats[1].color.setRGB(0.08, 0.12, ph ? 0.16 : 4.0);
        }
        const o = t.vehicle.own;
        if (!o) continue;
        o.turn[0].color.setRGB(ph ? 3.4 : 0.15, 0.12, 0.1);
        o.turn[1].color.setRGB(0.1, 0.14, ph ? 0.15 : 3.2);
      }
    }
    this.npcs.draw(cam, this.time);
    this.post.render(this.time);
  }

  /* ================================================================ */
  /*  Loop                                                             */
  /* ================================================================ */

  private readonly tick = (now: number): void => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    const real = Math.max(0.001, (now - this.last) / 1000);
    this.last = now;
    // A heavy blow holds the frame for an instant; the weapon wheel slows it for as long as it is up.
    this.pace += ((this.wheel.open ? WHEEL_TIME : 1) - this.pace) * (1 - Math.exp(-14 * real));
    const raw = (this.hitStop > 0 ? real * 0.12 : real) * this.pace, dt = Math.min(raw, 0.05);
    this.hitStop = Math.max(0, this.hitStop - real);
    if (this.phase === "playing" && this.paused) return;
    this.cam.setEnabled(this.phase === "playing" && !this.paused);
    const pdt = this.photo && this.phase === "playing" ? 0 : dt;
    this.time += pdt;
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
      if (!wide) this.streetSound(dt);
      animateCharacter(this.rig, dt, { speed: 0, airborne: false, wave: false });
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      this.world.update(this.time, dt, cam, wide ? this.focus.set(-20, 0, 130) : this.focus.copy(this.pos), wide);
      this.fleet.sync(cam);
      this.npcs.draw(cam, this.time);
      this.post.render(this.time);
      return;
    }

    this.watchFrameRate(real);
    // Slow machines still simulate in real time, in short slices.
    for (let left = Math.min(this.photo ? 0 : raw, 0.25); left > 1e-4; left -= 0.05) {
      const h = Math.min(left, 0.05);
      if (!this.down) {
        if (this.car) this.roll(h);
        else this.walk(h);
      }
      this.coast(h);
      this.live(h);
    }
    if (!this.car) this.findCar();
    this.findCounter();
    if (this.down || this.car) this.closeWheel(false);
    this.combat(this.photo ? 0 : Math.min(raw, 0.25));
    this.burn(pdt);
    this.effects.update(pdt);
    this.navigate(pdt);
    if (this.photo) this.photoFrame(Math.min(raw, 0.05));
    else this.updateCamera(real);
    this.streetSound(this.photo ? 0 : Math.min(raw, 0.25));
    this.poseHero(pdt);
    // Centre shadows a little ahead of the view.
    this.camera.getWorldDirection(this.focus).setY(0).normalize().multiplyScalar(38).add(this.target).setY(0);
    this.world.update(this.time, pdt, this.camera, this.focus, false);
    this.present();
    if (this.wantShot) {
      this.wantShot = false;
      this.saveShot();
    }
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
      photo: this.photo,
      headlights: !!v?.heads,
      clock: clockOf(this.world.env.hours),
      wet: this.world.env.wet,
      indicator: v ? v.signal : 0,
      indicatorLit: !!v && v.signal !== 0 && (((now / 1000) * BLINK_HZ + v.signalT) % 1) < BLINK_DUTY,
      brakeLights: !!v?.braking,
      vehicleName: v ? v.name : null,
      vehiclePrice: v ? CAR_SPECS[v.model].price : null,
      location: this.locationAt(x, z),
      street: streetAt(x, z),
      prompt: v ? null : this.counter >= 0 ? `${VENUES[this.counter].kind === "food" ? "Order" : "Shop"} at ${VENUES[this.counter].name}` : this.near ? `Drive the ${this.near.v.name}` : null,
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
      reload: this.reloading,
      armed: WEAPONS[this.weapon].kind === "gun",
      evading: this.wanted > 0 && this.npcs.unseen > 2.5,
      burning: !!v && v.burning > 0,
      downBy: this.downBy,
      cash: this.cash,
      armour: Math.round(this.armour),
      owned: SLOTS.filter((id) => this.owned.has(id)),
      shopping: VENUES[this.shop]?.kind ?? null,
      fed: Math.ceil(this.fed),
      energy: Math.ceil(this.energy),
      eating: this.meal ? { name: this.meal.dish.name, done: Math.min(1, this.meal.t / MEAL), drink: this.meal.dish.kind === "drink" } : null,
      notice: now - this.notice.at < 1800 ? this.notice.text : null,
      healthFlash: this.healthFlash,
      crashCount: this.crashes,
      feed: this.feed.filter((f) => now - f.at < 4200),
      waypoint: this.waypoint ? { ...this.waypoint, distance: this.route ? this.route.length : 0, label: this.locationAt(this.waypoint.x, this.waypoint.z) } : null,
      arrivedAt: this.arrivedAt,
      race: this.raceTelemetry(),
      job: this.jobTelemetry(),
      camMode: this.cam.viewMode,
      phoneOpen: this.phoneOpen,
      dayPhase: this.world.env.phase,
    };
  }

  getMapSnapshot(): MapSnapshot {
    const v = this.car;
    return {
      x: v ? v.x : this.pos.x,
      z: v ? v.z : this.pos.z,
      heading: v ? v.yaw : this.yaw,
      ahead: v ? v.yaw : this.cam.ahead,
      mode: this.mode,
      waypoint: this.waypoint,
      route: this.route ? this.route.points : null,
      routeLength: this.route ? this.route.length : 0,
      waypointLabel: this.waypoint ? this.locationAt(this.waypoint.x, this.waypoint.z) : null,
      traffic: this.traffic.cars.map((t) => [t.vehicle.x, t.vehicle.z]),
      parked: this.parked.map((p) => [p.x, p.z]),
      people: this.npcs.agents.filter((a) => a.hp > 0).map((a) => [a.x, a.z]),
      raceLine: this.raceLinePts(),
      photo: this.photo,
      raceStart: this.raceStartOf(v ? v.x : this.pos.x, v ? v.z : this.pos.z),
      raceStarts: RACES.map((d) => [d.startX, d.startZ] as [number, number]),
      mine: this.myCar && this.car !== this.myCar ? [this.myCar.x, this.myCar.z] : null,
      raceRivals: this.race ? this.race.rivals.filter((r) => !r.racerDone).map((r) => [r.vehicle.x, r.vehicle.z] as [number, number]) : [],
      police: [
        ...this.npcs.agents.filter((a) => a.cop && a.hp > 0).map((a) => [a.x, a.z] as [number, number]),
        ...this.traffic.cars.filter((t) => t.pursuer).map((t) => [t.vehicle.x, t.vehicle.z] as [number, number]),
      ],
      spray: this.world.sprayBooths.map((b) => [b.x, b.z] as [number, number]),
    };
  }

  /** Start line of the next race on the board, while it is within pin range and none is running. */
  private raceStartOf(px: number, pz: number): [number, number] | null {
    if (this.race || this.raceOfferT > 0) return null;
    const def = RACES[this.raceIdx % RACES.length];
    return Math.hypot(def.startX - px, def.startZ - pz) < 700 ? [def.startX, def.startZ] : null;
  }

  locationAt(x: number, z: number): string {
    if (pierSurfaceY(x, z) !== null) return "Pier 21";
    const b = blockNear(x, z);
    if (b && isPark(b.kind) && Math.abs(x - b.cx) < b.hx && Math.abs(z - b.cz) < b.hz) return b.kind === "laurel" ? "Laurel Park" : "Palm Grove";
    return districtAt(x, z);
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
    this.pickups.dispose();
    this.post.dispose();
    document.removeEventListener("visibilitychange", this.onVisible);
    this.carsound.dispose();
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

import * as THREE from "three";
import type { ColliderGrid } from "./collision";
import { Crowd, makeLook, type Look, type Prop } from "./crowd";
import { POSE_SIZE, Pose, cadence, lean, runAt, stride, type Manner } from "./gait";
import { BLOCKS, JUNCTIONS, KERB, LAKE, PARK_PATHS, PIER, SPAWN, TOWN, WALK_IN, blockNear, isPark, isRoadAt, kerbAt, SEATS, SHOP, VENUES, shopAt, venueWorld } from "./layout";
import { EATERIES } from "./food";
import { SAY, Voices, type Role } from "./talk";
import { redTimeLeft, type Axis } from "./signals";
import { WATER_Y, clamp, coastX, groundY, mulberry32 } from "./terrain";
import { dampAngle, type RoadHazard } from "./traffic";
import type { BenchSpot, TowelSpot } from "./world";

/**
 * The people of Vela Bay. They stream in around the player, plan routes over
 * the pavements, wait for the lights, notice danger with human reactions, and
 * have health: hit hard enough and they are out for good.
 */

type State = "walk" | "jog" | "wait" | "phone" | "look" | "chat" | "photo" | "bench" | "sun" | "workout" | "dance" | "watch" | "greet" | "flee" | "down" | "up" | "out" | "chase" | "aim" | "brawl" | "dive" | "clerk" | "dine" | "hands" | "cower" | "gawk" | "tend" | "back";
type Kind = "walk" | "park" | "board" | "pier";

interface Link {
  to: number;
  len: number;
  /** Set when the link crosses a carriageway. */
  road: boolean;
  signal: { ix: number; iz: number; axis: Axis } | null;
}

interface Node {
  x: number;
  z: number;
  kind: Kind;
  inward: number;
  busy: boolean;
  links: Link[];
}

/** What is needed to draw smooth changes: the pose last shown, the one being left, and speed and heading a moment ago. */
interface Motion {
  state: State;
  mix: number;
  readonly last: Float32Array;
  readonly from: Float32Array;
  v: number;
  yaw: number;
  accel: number;
  turn: number;
  readonly manner: Manner;
}

export interface Agent {
  motion: Motion;
  role: Role;
  label: string;
  state: State;
  home: State;
  prop: Prop;
  look: Look;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Preferred and current speed, m/s. */
  pace: number;
  v: number;
  node: number;
  path: number[];
  tx: number;
  tz: number;
  lane: number;
  crossing: boolean;
  timer: number;
  phase: number;
  seed: number;
  talk: number;
  wave: number;
  head: number;
  hp: number;
  /** Seconds the health bar stays visible. */
  hurt: number;
  guard: number;
  /** Delay before a startled person actually moves. */
  react: number;
  noticed: number;
  dx: number;
  dz: number;
  vx: number;
  vz: number;
  vy: number;
  air: number;
  lie: number;
  tip: number;
  anchorYaw: number;
  /** Which shop counter they work behind, or -1. */
  post: number;
  /** Seat in a restaurant (venue × seats + seat), or -1. */
  table: number;
  seat: number;
  towel: number;
  /** Tells people apart in the hit feed. */
  id: number;
  maxHp: number;
  /** Balance: hits wear it down, and at zero they go over. Recovers when left alone. */
  poise: number;
  /** Reeling from a hit, 1 fading to 0; negative side means pushed forwards. */
  flinch: number;
  flinchSide: number;
  /** Seconds left of a leg wound. */
  limp: number;
  /** Would rather swing back than run. */
  brave: boolean;
  /** Fleeing for their life rather than stepping out of the way. */
  rush: boolean;
  /** Seconds a gun has been held on them. */
  threat: number;
  /** On duty police officer. */
  cop: boolean;
  /** Tactical unit: armour and an automatic. */
  swat: boolean;
  /** Seconds until the next burst (police) or swing (brawlers). */
  fire: number;
  /** Rounds left in the current burst, and the wait for the next one. */
  burst: number;
  windup: number;
  /** Recoil pose, 1 fading to 0. */
  recoil: number;
  /** Sidestep direction while shooting, and when to change it. */
  strafe: number;
  strafeT: number;
  /** Which way round an obstacle this officer prefers. */
  side: number;
  /** Combing the area after losing sight of the player. */
  search: boolean;
  /** 0 timid to 1 unshakeable: decides who runs, who freezes and who gets the phone out. */
  nerve: number;
  /** Opinion of the player, -1 terrified to 1 friendly, and how often they have talked. */
  mood: number;
  met: number;
  /** Seconds before they react to the player's presence again. */
  wary: number;
  /** Where the danger is, and until when they are taking it in. */
  fx: number;
  fz: number;
  /** Countdown to the next decision. */
  think: number;
  /** Fear passed on from somebody else rather than seen first hand. */
  second: boolean;
  /** Being shoved: velocity, then the stumble (1 fading to 0) and which way it twists them. */
  sx: number;
  sz: number;
  stumble: number;
  spin: number;
  bumps: number;
  bumpT: number;
  /** Annoyed gesture at whoever bumped them. */
  huff: number;
  /** Where people who stay put belong. */
  hx: number;
  hz: number;
  /** Friends share a number; a companion walks beside their leader. */
  group: number;
  lead: Agent | null;
  /** The last fallen person they dealt with, and the one they are looking after. */
  seenBody: number;
  ward: Agent | null;
  /** Direction they are pointing, while they give directions. */
  point: number | null;
  /** Something that caught their eye. */
  eyeX: number;
  eyeZ: number;
  eye: number;
  /** Smokers: seconds of cigarette left, or (negative) until the next one. 0 = does not smoke. */
  smoke: number;
  /** Seconds left of hurrying because a driver honked. */
  hurry: number;
  /** Progress check, so nobody walks on the spot. */
  markX: number;
  markZ: number;
  mark: number;
}

export interface NpcDialogue {
  speaker: string;
  activity: string;
  text: string;
  tone: "chill" | "hype" | "startled";
}

export interface NpcEvent {
  type: "hit" | "out" | "vanish" | "shoot" | "melee";
  label: string;
  /** Who, and what did it to them. */
  who?: number;
  cause?: Cause;
  head?: boolean;
  /** Full health, for the feed's bar. */
  maxHp?: number;
  /** Was carrying a weapon to drop. */
  armed?: boolean;
  hp: number;
  damage: number;
  x: number;
  y: number;
  z: number;
  byPlayer: boolean;
  /** For shots: where the bullet was aimed. */
  tx?: number;
  ty?: number;
  tz?: number;
  cop?: boolean;
}

export type Cause = "car" | "gun" | "melee" | "blast";

export interface Harm {
  damage: number;
  /** Direction of travel of whatever hit them. */
  nx: number;
  nz: number;
  cause: Cause;
  head?: boolean;
  legs?: boolean;
  /** Balance lost; at 100 they go over. */
  stagger: number;
  /** Shove in m/s if they go over. */
  push: number;
  /** False when the player isn't to blame. */
  mine?: boolean;
}

/** Any vehicle moving fast enough to hurt somebody. */
export interface Hitter {
  x: number;
  z: number;
  yaw: number;
  hl: number;
  hw: number;
  vx: number;
  vz: number;
  player: boolean;
}

export interface StepContext {
  px: number;
  /** Height of the player's torso, what the police aim at. */
  py: number;
  pz: number;
  /** Wanted stars, 0 to 5. */
  wanted: number;
  inCar: boolean;
  /** Player's speed however they travel, for how hard they are to hit. */
  speed: number;
  /** A gun is in the player's hand. */
  armed: boolean;
  /** The player is on the ground: hold fire. */
  down: boolean;
  footSpeed: number;
  camX: number;
  camZ: number;
  hitters: readonly Hitter[];
  /** Moving cars, for crossings without lights. */
  cars: ReadonlyArray<{ x: number; z: number; vx: number; vz: number }>;
  /** Cars standing still: people walk round them. */
  still: ReadonlyArray<Box>;
  hp: number;
  /** Seconds since the game began. */
  clock: number;
}

export interface Box {
  x: number;
  z: number;
  yaw: number;
  hl: number;
  hw: number;
}

/** Thin things to walk round: poles, trees, bins. */
interface Posts {
  near(x: number, z: number, r: number, fn: (p: { x: number; z: number; r: number }) => void): void;
}

const DOWNED: ReadonlySet<State> = new Set(["down", "up", "out"]);
/** Too busy surviving to notice anything else. */
const PANICKED: ReadonlySet<State> = new Set(["flee", "dive", "brawl", "chase", "aim", "hands", "cower", "tend"]);
/** Held in place by furniture, so walking into them stops the player instead. */
const SEATED: ReadonlySet<State> = new Set(["bench", "sun", "dine", "clerk"]);
/** How close two people can get before they touch. */
const TOUCH = 0.62;
const FIXED: ReadonlySet<State> = new Set(["chat", "photo", "bench", "sun", "workout", "dance", "watch", "clerk", "dine"]);
const MAX = 128;
/** Who might be seen with a cigarette. */
const SMOKERS: ReadonlySet<Role> = new Set(["stroller", "commuter", "chatter", "bench"]);
const NEAR_TARGET = 88;
/** Master switch. Off: crimes are never reported, so there are no stars and no officers. */
export const POLICE: boolean = true;
/** A dive for safety: leap, roll, back on their feet. Seconds at which each part ends. */
const DIVE = { leap: 0.34, roll: 0.86, up: 1.2 };
/** Officers on the scene, and how many of them shoot at once, per wanted star. */
const SQUAD = [0, 2, 3, 4, 5, 7];
const SHOOTERS = [0, 1, 1, 2, 2, 3];
/** Seconds out of sight before the police start losing the trail. */
export const LOSE_SIGHT = 5;

/** One pull every seven to eleven seconds: how far the hand is up, and how hard they are breathing out. */
function puff(t: number, seed: number): { up: number; out: number } {
  const len = 7 + (seed % 9) * 0.5, u = (t + seed * 1.37) % len, ease = (k: number): number => k * k * (3 - 2 * k);
  const up = u < 0.7 ? ease(u / 0.7) : u < 1.9 ? 1 : u < 2.6 ? ease((2.6 - u) / 0.7) : 0;
  return { up, out: u > 2.5 && u < 3.9 ? Math.sin(((u - 2.5) / 1.4) * Math.PI) : 0 };
}

function buildGraph(): { nodes: Node[]; parks: Array<{ x: number; z: number }> } {
  const nodes: Node[] = [], parks: Array<{ x: number; z: number }> = [];
  const add = (x: number, z: number, kind: Kind, inward = 0, busy = false): number => nodes.push({ x, z, kind, inward, busy, links: [] }) - 1;
  const link = (a: number, b: number, road = false, signal: Link["signal"] = null): void => {
    const len = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    nodes[a].links.push({ to: b, len, road, signal });
    nodes[b].links.push({ to: a, len, road, signal });
  };
  const known = new Map<string, number>();
  const busy = (x: number, z: number): boolean => ["downtown", "towers", "midrise", "civic"].includes(blockNear(x, z)?.kind ?? "");
  /** One node per place, however many paths meet there. */
  const place = (x: number, z: number, kind: Kind, inward = 0): number => {
    const key = `${Math.round(x)}_${Math.round(z)}`, old = known.get(key);
    if (old !== undefined) return old;
    const id = add(x, z, kind, inward, kind === "walk" && busy(x, z));
    known.set(key, id);
    return id;
  };
  const chain = (list: number[]): void => list.forEach((n, i) => i && list[i - 1] !== n && link(list[i - 1], n));

  // The corners of every junction, and the crossings between them.
  const W = WALK_IN;
  for (const j of JUNCTIONS) {
    const corner = (sx: number, sz: number): number => {
      const x = j.x + sx * (j.hx + W), z = j.z + sz * (j.hz + W);
      return kerbAt(x, z) === KERB ? place(x, z, x < TOWN.minX ? "board" : "walk", x < TOWN.minX ? -Math.PI / 2 : Math.atan2(sx, sz)) : -1;
    };
    const [nw, ne, se, sw] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    if (j.arms < 3) continue;
    const cross = (a: number, b: number, on: boolean, axis: Axis): void => {
      if (on && a >= 0 && b >= 0) link(a, b, true, { ix: j.ix, iz: j.iz, axis });
    };
    cross(nw, ne, j.n, "ns");
    cross(sw, se, j.s, "ns");
    cross(nw, sw, j.w, "ew");
    cross(ne, se, j.e, "ew");
  }

  // Round every block along its kerb, past the gates of its park.
  for (const b of BLOCKS) {
    const { cx, cz } = b, X = b.hx - W, Z = b.hz - W, paths = isPark(b.kind) ? PARK_PATHS[b.id] : null;
    if (paths) {
      for (const x of paths.xs) for (const s of [-1, 1]) place(cx + x, cz + s * Z, "park", s > 0 ? Math.PI : 0);
      for (const z of paths.zs) for (const s of [-1, 1]) place(cx + s * X, cz + z, "park", (-s * Math.PI) / 2);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) place(cx + sx * X, cz + sz * Z, "walk", Math.atan2(-sx, -sz));
    const along = (test: (n: Node) => boolean, by: (n: Node) => number): void => chain(nodes.map((n, i) => ({ n, i })).filter((q) => test(q.n)).sort((p, q) => by(p.n) - by(q.n)).map((q) => q.i));
    for (const s of [-1, 1]) {
      along((n) => Math.abs(n.z - cz - s * Z) < 0.6 && Math.abs(n.x - cx) < X + 0.6, (n) => n.x);
      along((n) => Math.abs(n.x - cx - s * X) < 0.6 && Math.abs(n.z - cz) < Z + 0.6, (n) => n.z);
    }
    if (!paths) continue;
    // Inside the park: a ring round the middle, and the paths that lead to it.
    const ring = [[0, -12.8], [12.8, 0], [0, 12.8], [-12.8, 0]].map(([x, z]) => place(cx + x, cz + z, "park"));
    for (let k = 0; k < 4; k++) link(ring[k], ring[(k + 1) % 4]);
    for (const x of paths.xs) for (const z of paths.zs) if (x || z) place(cx + x, cz + z, "park");
    const inside = (n: Node): boolean => n.kind === "park" && Math.abs(n.x - cx) < X + 0.6 && Math.abs(n.z - cz) < Z + 0.6;
    const split = (list: Array<{ n: Node; i: number }>, by: (n: Node) => number): void => {
      list.sort((p, q) => by(p.n) - by(q.n));
      list.forEach((q, i) => {
        const p = list[i - 1];
        // Not straight through the fountain.
        if (p && !(ring.includes(p.i) && ring.includes(q.i))) link(p.i, q.i);
      });
    };
    const all = nodes.map((n, i) => ({ n, i })).filter((q) => inside(q.n));
    for (const x of paths.xs) split(all.filter((q) => Math.abs(q.n.x - cx - x) < 0.6), (n) => n.z);
    for (const z of paths.zs) split(all.filter((q) => Math.abs(q.n.z - cz - z) < 0.6), (n) => n.x);
    for (const x of paths.xs) parks.push({ x: cx + x, z: cz });
  }

  // Along the promenade and out on the pier.
  const gate = place(TOWN.minX - W, PIER.z, "board", -Math.PI / 2);
  chain(nodes.map((n, i) => ({ n, i })).filter((q) => q.n.kind === "board").sort((p, q) => p.n.z - q.n.z).map((q) => q.i));
  let at = gate;
  for (const x of [-374, -404, -424, -452, -486, -518, -546]) {
    const n = add(x, PIER.z, "pier", -Math.PI / 2);
    link(at, n);
    at = n;
  }
  return { nodes, parks };
}

const _pose = new Pose();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export class NpcSystem {
  readonly agents: Agent[] = [];
  readonly events: NpcEvent[] = [];
  private readonly crowd: Crowd;
  private readonly nodes: Node[];
  private readonly parks: Array<{ x: number; z: number }>;
  private readonly rnd: () => number;
  private readonly voices: Voices;
  /** Places where something terrible just happened. People stay away from them for a while. */
  private readonly danger: Array<{ x: number; z: number; r: number; t: number }> = [];
  private readonly seatTaken = new Set<number>();
  private readonly towelTaken = new Set<number>();
  private line: NpcDialogue | null = null;
  private lineTime = 0;
  private quiet = 5;
  private refill = 0.5;
  /** Seconds until each shop has somebody behind the counter again. */
  private readonly hiring = VENUES.map(() => 0);
  private readonly seating = VENUES.map(() => 0);
  private nextId = 1;
  /** Where the police last saw the player, and how long ago. */
  private readonly seen: { x: number; z: number; ago: number } = { x: SPAWN.x, z: SPAWN.z, ago: 99 };
  private dispatch = 0;
  private shooters = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: { grid: ColliderGrid; benches: BenchSpot[]; towels: TowelSpot[]; props?: Posts },
    seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0,
  ) {
    this.rnd = mulberry32(seed);
    this.voices = new Voices(this.rnd);
    this.crowd = new Crowd(scene);
    const g = buildGraph();
    this.nodes = g.nodes;
    this.parks = g.parks;
    this.danceCrew(-347.4, this.pick([196, 212, 268]), "Boardwalk Dancer");
    const start: StepContext = { px: SPAWN.x, py: 1.2, pz: SPAWN.z, wanted: 0, inCar: false, speed: 0, armed: false, down: false, footSpeed: 0, camX: 0, camZ: 0, hitters: [], cars: [], still: [], hp: 100, clock: 0 };
    for (let k = 0; k < 500 && this.agents.length < 82; k++) this.spawn(start, 14, k % 3 ? 150 : 210);
  }

  /* ================================================================ */
  /*  Spawning                                                         */
  /* ================================================================ */

  private pick<T>(l: readonly T[]): T {
    return l[Math.floor(this.rnd() * l.length)];
  }

  private make(role: Role, label: string, state: State, prop: Prop, x: number, z: number, yaw: number, y = groundY(x, z), cop = false, swat = false): Agent | null {
    if (this.agents.length >= MAX) return null;
    const kind = cop ? "suit" : role === "jogger" || role === "workout" ? "sport" : role === "commuter" ? "suit" : role === "sunbather" ? "swim" : "casual";
    const look = makeLook(this.rnd, kind);
    if (cop) {
      // Vela PD: dark navy.
      look.body = this.rnd() < 0.5 ? "m1" : "m2";
      look.top = swat ? "#14181b" : "#22324f";
      look.bottom = swat ? "#1b2024" : "#182338";
      look.bulk = swat ? 1.16 : 1.04;
      look.height = swat ? 1.02 : 0.99;
    }
    const woman = look.body.startsWith("f");
    const a: Agent = {
      // Everybody walks their own way. No draw from `rnd` here: that would change who comes next.
      motion: { state, mix: 0, last: new Float32Array(POSE_SIZE), from: new Float32Array(POSE_SIZE), v: 0, yaw, accel: 0, turn: 0, manner: { arms: Math.random() * 0.8 - 0.4, hips: (woman ? 0.45 : -0.25) + Math.random() * 0.4, slouch: Math.random() * 1.5 - 0.4 } },
      role, label, state, home: state, prop, look, x, y, z, yaw, pace: 1.1 + this.rnd() * 0.35, v: 0, node: -1, path: [], tx: x, tz: z,
      lane: (this.rnd() - 0.5) * 1.5, crossing: false, timer: 5 + this.rnd() * 14, phase: this.rnd() * 6.28, seed: Math.floor(this.rnd() * 1000),
      talk: 0, wave: 0, head: 0, hp: 100, hurt: 0, guard: 0, react: 0, noticed: 0, dx: 0, dz: 1, vx: 0, vz: 0, vy: 0, air: 0, lie: state === "sun" ? -Math.PI / 2 : 0, tip: 0,
      anchorYaw: yaw, post: -1, table: -1, seat: -1, towel: -1, cop, fire: 0,
      id: this.nextId++, maxHp: 100, poise: 100, flinch: 0, flinchSide: 1, limp: 0, brave: !cop && role !== "sunbather" && role !== "bench" && this.rnd() < (role === "workout" ? 0.75 : 0.34), rush: false, threat: 0,
      swat, burst: 0, windup: 0, recoil: 0, strafe: this.rnd() < 0.5 ? -1 : 1, strafeT: 0, side: this.rnd() < 0.5 ? -1 : 1, search: false,
      nerve: this.rnd(), mood: 0, met: 0, wary: 0, fx: x, fz: z, think: this.rnd() * 0.5, second: false, sx: 0, sz: 0, stumble: 0, spin: 1, bumps: 0, bumpT: 0, huff: 0, hx: x, hz: z,
      group: 0, lead: null, seenBody: 0, ward: null, point: null, eyeX: 0, eyeZ: 0, eye: 0, smoke: 0, hurry: 0, markX: x, markZ: z, mark: 0,
    };
    if (!cop && SMOKERS.has(role) && this.rnd() < (role === "stroller" ? 0.24 : 0.3)) {
      // Some have one lit as they come into view, the rest are between two.
      a.smoke = this.rnd() < 0.7 ? 25 + this.rnd() * 70 : -this.rnd() * 40;
      if (a.smoke > 0 && a.prop !== "bag" && a.prop !== "case") a.prop = "smoke";
    }
    this.agents.push(a);
    return a;
  }

  /** Light up, smoke it down, drop the end, and want another one a while later. */
  private light(a: Agent, dt: number): void {
    if (a.smoke > 0) {
      a.smoke -= dt;
      if (a.prop !== "smoke") a.smoke = -20 - this.rnd() * 40;
      else if (a.smoke <= 0) {
        a.prop = "none";
        a.smoke = -30 - this.rnd() * 60;
      }
      return;
    }
    a.smoke = Math.min(-0.01, a.smoke + dt);
    if (a.smoke > -0.02 && a.prop === "none" && !PANICKED.has(a.state) && !DOWNED.has(a.state) && a.state !== "jog") {
      a.prop = "smoke";
      a.smoke = 60 + this.rnd() * 50;
    }
  }

  private free(x: number, z: number, gap = 1.4): boolean {
    return this.agents.every((a) => Math.abs(a.x - x) > gap || Math.abs(a.z - z) > gap);
  }

  /** Dry, off the road and clear of walls. */
  private open(x: number, z: number): boolean {
    return x > -554 && x < 590 && z > -232 && z < 552 && Math.hypot((x - LAKE.x) / (LAKE.rx + 1), (z - LAKE.z) / (LAKE.rz + 1)) > 1 && !isRoadAt(x, z) && groundY(x, z) > WATER_Y + 0.4 && shopAt(x, z, 1) < 0 && !this.world.grid.blocked(x, z, 0.45);
  }

  private visible(c: StepContext, x: number, z: number): boolean {
    const dx = x - c.px, dz = z - c.pz, d = Math.hypot(dx, dz) || 1;
    return d < 150 && (dx * c.camX + dz * c.camZ) / d > 0.25;
  }

  private danceCrew(x: number, z: number, label: string): boolean {
    if (!this.open(x, z) || !this.free(x, z, 3)) return false;
    const yaw = this.rnd() * 6.28;
    this.make("dancer", label, "dance", "boombox", x, z, yaw);
    for (let k = 0; k < 3; k++) {
      const a = yaw + (k - 1) * 0.85, sx = x + Math.sin(a) * 2.7, sz = z + Math.cos(a) * 2.7;
      if (this.open(sx, sz)) this.make("spectator", "Onlooker", "watch", k === 1 ? "phone" : "none", sx, sz, a + Math.PI);
    }
    return true;
  }

  private chatCircle(x: number, z: number, label: string): boolean {
    const n = this.rnd() < 0.4 ? 3 : 2, a0 = this.rnd() * 6.28;
    if (!this.free(x, z, 2)) return false;
    let made = false;
    const group = this.nextId;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2, px = x + Math.sin(a) * 0.72, pz = z + Math.cos(a) * 0.72;
      if (!this.open(px, pz)) continue;
      const friend = this.make("chatter", label, "chat", k === 0 && this.rnd() < 0.6 ? "coffee" : "none", px, pz, a + Math.PI);
      if (friend) friend.group = group;
      made = true;
    }
    return made;
  }

  /** Keep one person behind the counter of any shop the player is near, and a few customers at the tables. */
  private staff(dt: number, c: StepContext): void {
    VENUES.forEach((v, i) => {
      const away = Math.hypot(v.x - c.px, v.z - c.pz);
      if (away > 130) return;
      const food = EATERIES[v.id];
      if (food) this.seat(dt, c, i, away);
      const a = this.agents.find((q) => q.post === i);
      if (!a) {
        this.hiring[i] -= dt;
        if (this.hiring[i] > 0) return;
        const [x, z] = venueWorld(v, 0, SHOP.clerkZ);
        const n = this.make("clerk", v.kind === "cars" ? "Sol Motors Sales" : food ? `${v.name} Cook` : "Vela Arms Clerk", "clerk", "none", x, z, v.turn ? Math.PI / 2 : 0);
        if (!n) return;
        n.post = i;
        n.timer = 0;
        n.brave = false;
        n.look.body = food ? "f2" : "m1";
        n.look.top = food ? food.uniform : "#d99a34";
        n.look.bottom = food ? "#2a2d30" : "#4a3524";
        this.hiring[i] = 45;
        return;
      }
      this.settle(a, "clerk");
    });
  }

  /** Up again after a knock: back to where they belong, head down for a while. */
  private settle(a: Agent, state: "clerk" | "dine"): void {
    if (a.hp <= 0 || DOWNED.has(a.state) || a.state === state) return;
    a.role = state === "clerk" ? "clerk" : "diner";
    a.state = a.home = state;
    a.timer = 6;
    a.lie = a.air = 0;
    a.node = -1;
  }

  /** Fill the tables while nobody is watching the door. */
  private seat(dt: number, c: StepContext, venue: number, away: number): void {
    const first = venue * SEATS.length, here = this.agents.filter((a) => a.table >= first && a.table < first + SEATS.length);
    for (const a of here) this.settle(a, "dine");
    this.seating[venue] -= dt;
    if (this.seating[venue] > 0 || here.length > 2 || away < 24) return;
    this.seating[venue] = 40;
    const v = VENUES[venue];
    for (let k = 0; k < 12 && here.length < 5; k++) {
      const q = first + Math.floor(this.rnd() * SEATS.length);
      if (here.some((a) => a.table === q)) continue;
      const [lx, lz, yaw] = SEATS[q - first], [x, z] = venueWorld(v, lx, lz);
      if (away < 60 && this.visible(c, x, z)) continue;
      const a = this.make("diner", `${v.name} Regular`, "dine", "none", x, z, yaw + (v.turn ? Math.PI / 2 : 0));
      if (!a) return;
      a.table = q;
      a.timer = 0;
      a.brave = false;
      here.push(a);
    }
  }

  /** Is anybody there to serve? */
  clerkAt(shop: number): "ready" | "hiding" | "gone" {
    const a = this.agents.find((q) => q.post === shop && q.hp > 0);
    return !a || DOWNED.has(a.state) ? "gone" : a.timer > 0 ? "hiding" : "ready";
  }

  /** What the clerk says when somebody walks up, or buys. */
  serve(shop: number, text: string): void {
    const a = this.agents.find((q) => q.post === shop);
    if (a) this.say(a, VENUES[shop].name, text, "chill");
  }

  private spawn(c: StepContext, lo: number, hi: number): boolean {
    const ok = (x: number, z: number): boolean => {
      const d = Math.hypot(x - c.px, z - c.pz);
      return d >= lo && d <= hi && !this.visible(c, x, z);
    };
    const roll = this.rnd();
    if (roll < 0.1) {
      const i = Math.floor(this.rnd() * this.world.benches.length), b = this.world.benches[i];
      if (!b || this.seatTaken.has(i) || !ok(b.x, b.z)) return false;
      const a = this.make("bench", b.x < -338 ? "Boardwalk Regular" : "Bench Philosopher", "bench", this.pick<Prop>(["coffee", "phone", "none"]), b.x, b.z, b.yaw, b.y);
      if (a) {
        a.seat = i;
        this.seatTaken.add(i);
      }
      return !!a;
    }
    if (roll < 0.17) {
      const i = Math.floor(this.rnd() * this.world.towels.length), t = this.world.towels[i];
      if (!t || this.towelTaken.has(i) || !ok(t.x, t.z)) return false;
      const a = this.make("sunbather", "Sunbather", "sun", "none", t.x, t.z, t.yaw, t.y);
      if (a) {
        a.towel = i;
        this.towelTaken.add(i);
      }
      return !!a;
    }
    if (roll < 0.24 && c.px < -180) {
      const z = clamp(c.pz + (this.rnd() - 0.5) * hi * 1.6, -200, 415), x = this.rnd() < 0.5 ? -372 + this.rnd() * 14 : coastX(z) + 22 + this.rnd() * 28;
      if (!ok(x, z) || !this.open(x, z) || !this.free(x, z, 3)) return false;
      return this.rnd() < 0.6 ? !!this.make("workout", "Beach Athlete", "workout", "mat", x, z, this.rnd() * 6.28) : this.chatCircle(x, z, "Beach Friend");
    }
    if (roll < 0.33) {
      const p = this.pick(this.parks), x = p.x + (this.rnd() < 0.5 ? -1 : 1) * (7 + this.rnd() * 30), z = p.z + (this.rnd() < 0.5 ? -1 : 1) * (7 + this.rnd() * 30);
      if (!ok(x, z) || !this.open(x, z) || !this.free(x, z, 3) || Math.hypot(x - p.x, z - p.z) < 14) return false;
      const k = this.rnd();
      return k < 0.4 ? !!this.make("workout", "Park Athlete", "workout", "mat", x, z, this.rnd() * 6.28) : k < 0.8 ? this.chatCircle(x, z, "Picnic Friend") : this.danceCrew(x, z, "Park Performer");
    }
    // Everyone else: any spot at all that is not a road, a wall or the sea.
    for (let t = 0; t < 10; t++) {
      const ang = this.rnd() * Math.PI * 2, d = Math.sqrt(lo * lo + this.rnd() * (hi * hi - lo * lo));
      const x = c.px + Math.cos(ang) * d, z = c.pz + Math.sin(ang) * d;
      if (!this.open(x, z) || !ok(x, z) || !this.free(x, z, 3)) continue;
      // Enclosed yards would swallow people nobody can meet.
      const id = this.nearNode(x, z);
      if (id < 0 && this.rnd() < 0.85) continue;
      return this.rnd() < 0.1 ? this.chatCircle(x, z, x < -352 ? "Beach Friend" : "Neighbour") : this.walker(x, z, id);
    }
    return false;
  }

  /** Can somebody walk straight there without meeting a wall, a road or water? */
  private clearWalk(x0: number, z0: number, x1: number, z1: number): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.1));
    for (let i = 1; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
      if (isRoadAt(x, z) || groundY(x, z) < WATER_Y + 0.2 || this.world.grid.blocked(x, z, 0.4)) return false;
    }
    return true;
  }

  /** The closest point of the footpath network that can be walked to directly, or -1. */
  private nearNode(x: number, z: number): number {
    const near = this.nodes.map((n, i) => ({ i, d: Math.hypot(n.x - x, n.z - z) })).filter((q) => q.d < 75).map((q) => ({ i: q.i, d: q.d + this.risk(this.nodes[q.i].x, this.nodes[q.i].z) * 60 })).sort((p, q) => p.d - q.d).slice(0, 8);
    return near.find((q) => this.clearWalk(x, z, this.nodes[q.i].x, this.nodes[q.i].z))?.i ?? -1;
  }

  /** Someone on foot at (x, z), dressed for the place, heading for the footpaths from there. */
  private walker(x: number, z: number, id: number): boolean {
    const n = id >= 0 ? this.nodes[id] : null, k = this.rnd();
    const kind: Kind = n && Math.hypot(n.x - x, n.z - z) < 40 ? n.kind : x < -338 ? "board" : "walk", busy = n?.busy ?? false;
    let role: Role = "stroller", label = "Vela Bay Local", prop: Prop = "none";
    if (kind === "board") {
      [role, label] = k < 0.34 ? ["jogger", "Beach Jogger"] : k < 0.48 ? ["photographer", "Sunset Photographer"] : ["stroller", "Coastal Stroller"];
    } else if (kind === "pier") [role, label] = k < 0.3 ? ["photographer", "Pier Photographer"] : ["stroller", "Pier Visitor"];
    else if (kind === "park") [role, label] = k < 0.3 ? ["jogger", "Park Runner"] : k < 0.42 ? ["photographer", "Park Photographer"] : ["stroller", "Park Visitor"];
    else if (k < (busy ? 0.42 : 0.2)) [role, label] = ["commuter", "Commuter"];
    else if (k < (busy ? 0.72 : 0.48)) [role, label] = ["shopper", "Shopper"];
    else if (k < 0.8 && k > 0.74) [role, label] = ["jogger", "City Jogger"];
    if (role === "photographer") prop = "camera";
    else if (role === "commuter") prop = this.rnd() < 0.6 ? "case" : "phone";
    else if (role === "shopper") prop = this.rnd() < 0.75 ? "bag" : "coffee";
    else if (role === "stroller") prop = this.pick<Prop>(["none", "none", "coffee", "phone"]);
    const a = this.make(role, label, role === "jogger" ? "jog" : "walk", prop, x, z, this.rnd() * 6.28);
    if (!a) return false;
    if (role === "jogger") a.pace = 2.2 + this.rnd() * 0.45;
    else if (role === "commuter") a.pace = 1.3 + this.rnd() * 0.3;
    this.rejoin(a, id);
    // Couples and friends out together, side by side.
    if ((role === "stroller" || role === "shopper") && this.rnd() < 0.3) {
      const side = this.rnd() < 0.5 ? -1 : 1, mx = x + Math.cos(a.yaw) * side * 0.75, mz = z - Math.sin(a.yaw) * side * 0.75;
      const mate = this.open(mx, mz) ? this.make(role, label, "walk", this.pick<Prop>(["none", "none", "coffee", "bag"]), mx, mz, a.yaw) : null;
      if (mate) {
        mate.lead = a;
        mate.side = side;
        mate.pace = a.pace;
        mate.group = a.group = a.id;
        a.prop = a.prop === "phone" ? "none" : a.prop;
        return true;
      }
    }
    // Some are standing about when they come into view rather than all marching off.
    if (role !== "jogger" && this.rnd() < 0.3) this.pause(a, a.prop !== "smoke" && this.rnd() < 0.5 ? "phone" : "look", 5, a.yaw);
    return true;
  }

  /** Stop walking with somebody and find their own way. */
  private part(a: Agent): void {
    a.lead = null;
    if (a.state === "walk") this.rejoin(a);
  }

  /** Head for the footpaths, or potter about nearby when there is no direct way there. */
  private rejoin(a: Agent, id = this.nearNode(a.x, a.z)): void {
    a.node = -1;
    a.crossing = false;
    a.path = [];
    if (id >= 0) {
      a.node = id;
      a.path = [id];
      a.tx = this.nodes[id].x;
      a.tz = this.nodes[id].z;
      return;
    }
    a.tx = a.x;
    a.tz = a.z;
    for (let k = 0; k < 12; k++) {
      const t = this.rnd() * 6.28, d = 3 + this.rnd() * 14, x = a.x + Math.sin(t) * d, z = a.z + Math.cos(t) * d;
      if (!this.clearWalk(a.x, a.z, x, z)) continue;
      a.tx = x;
      a.tz = z;
      return;
    }
  }

  private drop(i: number): void {
    const gone = this.agents[i];
    this.release(gone);
    this.agents.splice(i, 1);
    for (const b of this.agents) {
      if (b.lead === gone) this.part(b);
      if (b.ward === gone) b.ward = null;
    }
  }

  private release(a: Agent): void {
    if (a.seat >= 0) this.seatTaken.delete(a.seat);
    if (a.towel >= 0) this.towelTaken.delete(a.towel);
    a.seat = a.towel = -1;
  }

  /* ================================================================ */
  /*  Getting around                                                   */
  /* ================================================================ */

  /** 1 at the scene of something recent, 0 well away from all of them. */
  private risk(x: number, z: number): number {
    let k = 0;
    for (const d of this.danger) k = Math.max(k, 1 - Math.hypot(d.x - x, d.z - z) / d.r);
    return k;
  }

  private mark(x: number, z: number, r: number, t: number): void {
    const old = this.danger.find((d) => Math.hypot(d.x - x, d.z - z) < 12);
    if (old) {
      old.r = Math.max(old.r, r);
      old.t = Math.max(old.t, t);
    } else this.danger.push({ x, z, r, t });
    if (this.danger.length > 12) this.danger.shift();
  }

  /** Shortest walk (Dijkstra) to a random destination that suits the person. */
  private plan(a: Agent): void {
    const from = a.node, here = this.nodes[from];
    const far = a.role === "jogger" ? 420 : 260, near = a.role === "jogger" ? 120 : 60;
    let goal = -1;
    for (let k = 0; k < 40 && goal < 0; k++) {
      const i = Math.floor(this.rnd() * this.nodes.length), n = this.nodes[i], d = Math.hypot(n.x - here.x, n.z - here.z);
      if (d < near || d > far || this.risk(n.x, n.z) > 0) continue;
      if (a.role === "jogger" && n.kind === "walk" && this.rnd() < 0.8) continue;
      if ((a.role === "commuter" || a.role === "shopper") && n.kind !== "walk") continue;
      goal = i;
    }
    if (goal < 0) goal = this.pick(here.links).to;
    const n = this.nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    dist[from] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || u === goal) break;
      done[u] = 1;
      for (const l of this.nodes[u].links) {
        const d = dist[u] + l.len * (l.road ? 1.4 : 1) + this.risk(this.nodes[l.to].x, this.nodes[l.to].z) * 400;
        if (d < dist[l.to]) {
          dist[l.to] = d;
          prev[l.to] = u;
        }
      }
    }
    a.path = [];
    for (let c = goal; c >= 0 && c !== from; c = prev[c]) a.path.unshift(c);
  }

  /** Aim at the next corner, or stop and wait if the lights say so. */
  private advance(a: Agent): void {
    if (a.path.length === 0) this.plan(a);
    const l = this.nodes[a.node].links.find((q) => q.to === a.path[0]), n = this.nodes[a.path[0]];
    const dx = n.x - this.nodes[a.node].x, dz = n.z - this.nodes[a.node].z, d = Math.hypot(dx, dz) || 1;
    a.tx = n.x - (dz / d) * a.lane;
    a.tz = n.z + (dx / d) * a.lane;
    a.crossing = l?.road ?? false;
    if (a.crossing && l) {
      a.state = "wait";
      a.timer = 0;
      a.yaw = Math.atan2(dx, dz);
    }
  }

  private mayCross(a: Agent, c: StepContext): boolean {
    const l = this.nodes[a.node].links.find((q) => q.to === a.path[0]);
    if (!l) return true;
    if (l.signal && redTimeLeft(l.signal.ix, l.signal.iz, l.signal.axis) < l.len / 2.2) return false;
    const n = this.nodes[l.to], mx = (n.x + a.x) / 2, mz = (n.z + a.z) / 2;
    return c.cars.every((v) => {
      const dx = mx - v.x, dz = mz - v.z, d = Math.hypot(dx, dz), s = Math.hypot(v.vx, v.vz);
      return s < 1.5 || d > (l.signal ? 14 : 46) || (dx * v.vx + dz * v.vz) / (d * s || 1) < 0.6;
    });
  }

  private arrive(a: Agent): void {
    if (a.node < 0) {
      this.rejoin(a);
      return this.pause(a, "look", 3, a.yaw);
    }
    a.node = a.path.shift() ?? a.node;
    a.crossing = false;
    const n = this.nodes[a.node], sea = n.kind === "board" || n.kind === "pier", k = this.rnd();
    if (a.path.length === 0) {
      if (a.role === "photographer") return this.pause(a, "photo", 6, sea ? -Math.PI / 2 : n.inward);
      if (a.prop === "smoke" && k < 0.7) return this.pause(a, "look", 9, sea ? -Math.PI / 2 : n.inward + Math.PI);
      if (a.role === "shopper" && k < 0.6) return this.pause(a, "look", 4, n.inward);
      if (a.role !== "jogger" && k < 0.5) return this.pause(a, sea ? "look" : "phone", 4, sea ? -Math.PI / 2 : n.inward);
    } else if (a.home === "walk" && k < 0.05) return this.pause(a, a.prop === "smoke" ? "look" : "phone", 3, a.yaw);
    this.advance(a);
  }

  private pause(a: Agent, state: State, t: number, yaw: number): void {
    a.state = state;
    a.timer = t + this.rnd() * t;
    a.anchorYaw = yaw;
  }

  private resume(a: Agent): void {
    a.state = a.home;
    a.lie = a.home === "sun" ? -Math.PI / 2 : 0;
    a.timer = 6 + this.rnd() * 12;
    if (a.home === "walk" || a.home === "jog") {
      if (a.node < 0) {
        if (!isRoadAt(a.x, a.z)) return this.rejoin(a);
        // Caught out on the carriageway: get to the nearest path first.
        let best = Infinity;
        this.nodes.forEach((n, i) => {
          const d = Math.hypot(n.x - a.x, n.z - a.z);
          if (d < best) {
            best = d;
            a.node = i;
          }
        });
        a.path = [a.node];
        a.tx = this.nodes[a.node].x;
        a.tz = this.nodes[a.node].z;
        a.crossing = true;
      } else if (a.path[0] !== a.node) this.advance(a);
    }
  }

  private move(a: Agent, i: number, dt: number, c: StepContext): void {
    if (a.lead) return this.beside(a, a.lead, dt);
    let dx = a.tx - a.x, dz = a.tz - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.45) return this.arrive(a);
    dx /= d;
    dz /= d;
    if (d < 3.6 && c.still.some((b) => this.under(b, a.tx, a.tz))) return this.arrive(a);
    [dx, dz] = this.detour(a, dx, dz, d, c);
    // Give way: see people coming, step to the right early, and ease off behind slower ones.
    let slow = 1, side = 0;
    const avoid = (ox: number, oz: number, ovx: number, ovz: number, solid = 0): void => {
      const rx = ox - a.x, rz = oz - a.z, f = rx * dx + rz * dz, s = rx * dz - rz * dx, oncoming = ovx * dx + ovz * dz < -0.3;
      const reach = oncoming ? 4.2 : 1.8 + solid, wide = 0.72 + solid;
      if (f <= 0 || f > reach || Math.abs(s) > wide) return;
      if (!oncoming && !solid) slow = Math.min(slow, 0.35 + f * 0.35);
      const way = Math.abs(s) < 0.22 ? (oncoming ? -1 : a.side) : s > 0 ? -1 : 1;
      side += way * (oncoming ? 1.1 - f / (reach + 1) : 1);
    };
    for (let j = 0; j < this.agents.length; j++) {
      const b = this.agents[j];
      if (j === i || b.lead === a || Math.abs(b.x - a.x) > 4.2 || Math.abs(b.z - a.z) > 4.2) continue;
      avoid(b.x, b.z, Math.sin(b.yaw) * b.v, Math.cos(b.yaw) * b.v);
      const ex = a.x - b.x, ez = a.z - b.z, e = Math.hypot(ex, ez);
      if (e < 0.6 && e > 0.01 && !DOWNED.has(b.state)) this.budge(a, (ex / e) * (0.6 - e) * Math.min(1, 6 * dt), (ez / e) * (0.6 - e) * Math.min(1, 6 * dt));
    }
    if (!c.inCar) avoid(c.px, c.pz, 0, 0);
    this.world.props?.near(a.x + dx * 0.9, a.z + dz * 0.9, 1.1, (p) => avoid(p.x, p.z, 0, 0, p.r));
    const want = (a.crossing ? Math.max(a.hurry > 0 ? 3.4 : 2.2, a.pace) : a.pace) * slow;
    a.v += clamp(want - a.v, -4 * dt, 2.4 * dt);
    const sx = clamp(side, -1, 1) * 0.6;
    const nx = a.x + (dx * a.v + dz * sx) * dt, nz = a.z + (dz * a.v - dx * sx) * dt;
    if ((a.crossing || sx === 0 || !isRoadAt(nx, nz)) && !this.world.grid.blocked(nx, nz, 0.25)) {
      a.x = nx;
      a.z = nz;
    } else {
      a.x += dx * a.v * dt;
      a.z += dz * a.v * dt;
    }
    a.y = groundY(a.x, a.z);
    a.yaw = dampAngle(a.yaw, Math.atan2(dx * a.v + dz * sx * 0.6, dz * a.v - dx * sx * 0.6), 7, dt);
    a.phase += cadence(a.v / a.look.height) * dt;
    // Getting nowhere: whatever is in the way, go back and take another route.
    a.mark += dt;
    if (a.mark > 3) {
      if (Math.hypot(a.x - a.markX, a.z - a.markZ) < 0.6) this.turnBack(a);
      a.mark = 0;
      a.markX = a.x;
      a.markZ = a.z;
    }
  }

  /** Somebody has parked on this spot. */
  private under(b: Box, x: number, z: number): boolean {
    const dx = x - b.x, dz = z - b.z, s = Math.sin(b.yaw), k = Math.cos(b.yaw);
    return Math.abs(dx * s + dz * k) < b.hl + 0.75 && Math.abs(dx * k - dz * s) < b.hw + 0.75;
  }

  /** Bend the path round a standing car: the shortest way past by its corners. */
  private detour(a: Agent, dx: number, dz: number, d: number, c: StepContext): [number, number] {
    for (const b of c.still) {
      const ox = a.x - b.x, oz = a.z - b.z;
      if (Math.abs(ox) > 6.5 || Math.abs(oz) > 6.5) continue;
      const s = Math.sin(b.yaw), k = Math.cos(b.yaw), hl = b.hl + 0.22, hw = b.hw + 0.22;
      // In the car's own axes: f along it, q across.
      const f = ox * s + oz * k, q = ox * k - oz * s, reach = Math.min(d, 7), gf = f + (dx * s + dz * k) * reach, gq = q + (dx * k - dz * s) * reach;
      const cuts = (f0: number, q0: number, f1: number, q1: number): boolean => {
        let t0 = 0, t1 = 1;
        for (const [p, u, h] of [[f0, f1 - f0, hl], [q0, q1 - q0, hw]] as const) {
          if (Math.abs(u) < 1e-5) {
            if (Math.abs(p) >= h) return false;
            continue;
          }
          t0 = Math.max(t0, Math.min((-h - p) / u, (h - p) / u));
          t1 = Math.min(t1, Math.max((-h - p) / u, (h - p) / u));
        }
        return t1 - t0 > 1e-3;
      };
      if (!cuts(f, q, gf, gq)) continue;
      const cf = [-hl - 0.24, hl + 0.24, hl + 0.24, -hl - 0.24], cq = [-hw - 0.24, -hw - 0.24, hw + 0.24, hw + 0.24];
      let best = Infinity, to = -1;
      for (let i = 0; i < 4; i++) {
        const near = Math.hypot(cf[i] - f, cq[i] - q);
        if (near < 0.2 || cuts(f, q, cf[i], cq[i]) || this.world.grid.blocked(b.x + cf[i] * s + cq[i] * k, b.z + cf[i] * k - cq[i] * s, 0.2)) continue;
        for (const way of [1, 3]) {
          let len = near, u = i;
          for (let n = 0; n < 3 && cuts(cf[u], cq[u], gf, gq); n++) {
            const w = (u + way) % 4;
            len += Math.hypot(cf[w] - cf[u], cq[w] - cq[u]);
            u = w;
          }
          len += Math.hypot(gf - cf[u], gq - cq[u]);
          if (len < best) {
            best = len;
            to = i;
          }
        }
      }
      if (to < 0) continue;
      const ef = cf[to] - f, eq = cq[to] - q, l = Math.hypot(ef, eq);
      return [(ef * s + eq * k) / l, (ef * k - eq * s) / l];
    }
    return [dx, dz];
  }

  /** Keep to a companion's side, drop in behind where it is narrow, and stop when they stop. */
  private beside(a: Agent, b: Agent, dt: number): void {
    if (b.hp <= 0 || DOWNED.has(b.state) || PANICKED.has(b.state)) return this.part(a);
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    let tx = b.x + fz * a.side * 0.74, tz = b.z - fx * a.side * 0.74;
    if ((!b.crossing && isRoadAt(tx, tz)) || this.world.grid.blocked(tx, tz, 0.35)) {
      tx = b.x - fx * 0.95;
      tz = b.z - fz * 0.95;
    }
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
    if (d > 9) return this.part(a);
    const want = b.v < 0.1 && d < 0.22 ? 0 : Math.min(3, b.v + clamp(d * 1.6 - 0.1, -0.4, 2));
    a.v += clamp(want - a.v, -5 * dt, 4 * dt);
    a.crossing = b.crossing && b.state !== "wait";
    a.node = -1;
    if (d > 0.02) {
      const m = Math.min(d, Math.max(a.v, d * 1.5) * dt);
      const nx = a.x + (dx / d) * m, nz = a.z + (dz / d) * m;
      if (!this.world.grid.blocked(nx, nz, 0.25)) {
        a.x = nx;
        a.z = nz;
      }
    }
    a.y = groundY(a.x, a.z);
    const face = a.v < 0.15 ? Math.atan2(b.x - a.x, b.z - a.z) : d > 1.2 ? Math.atan2(dx, dz) : b.yaw;
    a.yaw = dampAngle(a.yaw, face, 6, dt);
    a.phase += cadence(a.v / a.look.height) * dt;
  }

  /** Change their mind about where they were going. */
  private turnBack(a: Agent): void {
    if (a.lead || a.crossing || (a.state !== "walk" && a.state !== "jog")) return;
    if (a.node < 0) return this.rejoin(a);
    if (a.path[0] === a.node) {
      // That way is shut as well: cut across to any other corner they can see.
      const open = this.nodes[a.node].links.filter((l) => !l.road && this.clearWalk(a.x, a.z, this.nodes[l.to].x, this.nodes[l.to].z));
      if (open.length) return this.rejoin(a, this.pick(open).to);
    }
    a.path = [a.node];
    a.tx = this.nodes[a.node].x;
    a.tz = this.nodes[a.node].z;
  }

  /* ================================================================ */
  /*  Danger                                                           */
  /* ================================================================ */

  private say(a: Agent, activity: string, text: string, tone: NpcDialogue["tone"]): void {
    this.line = { speaker: a.label, activity, text, tone };
    this.lineTime = 4.4;
  }

  /** Start running after a human-sized delay. */
  private scare(a: Agent, dx: number, dz: number, delay: number, seconds: number, rush = false): void {
    if (DOWNED.has(a.state) || a.state === "dive") return;
    if (a.post >= 0 || a.table >= 0) {
      // Nowhere to run behind a counter or in a booth: get down.
      if (a.timer <= 0) this.say(a, a.post >= 0 ? "Under the counter" : "Under the table", a.post >= 0 ? "Whoa, whoa! Not in here!" : "I'm just here for lunch!", "startled");
      a.timer = Math.max(a.timer, 4 + this.rnd() * 3);
      return;
    }
    if (a.state === "flee") {
      if (rush) {
        a.rush = true;
        a.timer = Math.max(a.timer, seconds);
      }
      return;
    }
    a.rush = rush;
    if (a.prop === "smoke") a.prop = "none";
    const l = Math.hypot(dx, dz) || 1;
    a.dx = dx / l;
    a.dz = dz / l;
    a.fx = a.x - dx;
    a.fz = a.z - dz;
    a.think = 0;
    a.second = false;
    a.lead = a.ward = a.point = null;
    a.state = "flee";
    a.react = delay;
    a.timer = seconds;
    a.v = 0;
    a.lie = 0;
    a.crossing = false;
    this.release(a);
    if (FIXED.has(a.home)) {
      a.home = "walk";
      a.role = a.role === "photographer" ? a.role : "stroller";
      if (a.prop === "mat" || a.prop === "boombox") a.prop = "none";
    }
    a.node = -1;
  }

  private strike(a: Agent, power: number, h: Hitter, nx: number, nz: number): void {
    const damage = Math.round(clamp((power - 2) * 6.6, 6, 140));
    a.hp = Math.max(0, a.hp - damage);
    a.hurt = 8;
    a.guard = 0.7;
    a.poise = 100;
    a.burst = a.windup = 0;
    this.release(a);
    a.home = "walk";
    a.role = FIXED.has(a.state) ? "stroller" : a.role;
    if (!a.cop || a.hp <= 0) a.prop = "none";
    a.node = -1;
    a.crossing = false;
    a.state = a.hp <= 0 ? "out" : "down";
    a.timer = a.hp <= 0 ? 16 : 2.4 + this.rnd() * 1.4;
    a.vx = h.vx * 0.66 + nx * 1.5;
    a.vz = h.vz * 0.66 + nz * 1.5;
    a.vy = Math.min(4.6, 1 + power * 0.19);
    a.air = 0.03;
    a.tip = nx * Math.sin(a.yaw) + nz * Math.cos(a.yaw) > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.events.push({ type: a.hp <= 0 ? "out" : "hit", label: a.label, who: a.id, cause: "car", maxHp: a.maxHp, armed: a.cop, cop: a.cop, hp: a.hp, damage, x: a.x, y: a.y, z: a.z, byPlayer: h.player });
    if (a.hp > 0) this.say(a, "Knocked down", this.voices.pick(SAY.hurt), "startled");
    this.alarm(a.x, a.z, 17, SAY.witness, a, "crash", h.player);
  }

  private traffic(a: Agent, h: Hitter): void {
    const dx = a.x - h.x, dz = a.z - h.z;
    if (Math.abs(dx) > 34 || Math.abs(dz) > 34) return;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    const f = dx * fx + dz * fz, s = dx * fz - dz * fx; // ahead, to the car's left
    const speed = Math.hypot(h.vx, h.vz);
    const inL = h.hl + 0.3 - Math.abs(f), inW = h.hw + 0.28 - Math.abs(s);
    if (inL > 0 && inW > 0 && a.air < 1.4) {
      const front = inL < inW, sg = Math.sign(front ? f : s) || 1;
      const nx = (front ? fx : fz) * sg, nz = (front ? fz : -fx) * sg;
      const power = Math.max(0, h.vx * nx + h.vz * nz, front ? 0 : speed * 0.3);
      if (a.guard <= 0 && power > 2.8 && a.state !== "out") return this.strike(a, power, h, nx, nz);
      if (!DOWNED.has(a.state)) {
        a.x += nx * Math.min(inL, inW);
        a.z += nz * Math.min(inL, inW);
      }
      return;
    }
    // Spot a car coming straight at them. People need time to notice and to move.
    if (speed < 4.5 || DOWNED.has(a.state) || a.state === "dive") return;
    const ahead = (dx * h.vx + dz * h.vz) / speed, off = (dx * h.vz - dz * h.vx) / speed;
    const left = (ahead - h.hl) / speed, wide = h.hw + 0.7 + Math.min(0.8, speed * 0.03);
    if (ahead < 0 || Math.abs(off) > wide) return;
    // Walls between them and the street: traffic is somebody else's problem.
    if (a.post >= 0 || a.table >= 0) return;
    if (a.state === "flee") {
      // Already running but still in its path: throw themselves clear.
      if (a.react <= 0 && speed > 7 && left < 0.75 && left > 0.1 && a.noticed <= 0) {
        a.noticed = 1;
        if (this.rnd() < 0.75) this.dive(a, h, off, speed, 0.05);
      }
      return;
    }
    if (a.noticed > 0 || left > 1.7) return;
    // The longer it is in view the likelier they are to look up in time.
    const dozy = a.state === "sun" || a.state === "phone" || a.state === "bench" || a.prop === "phone";
    a.noticed = dozy ? 0.55 : 0.42;
    if (this.rnd() > (dozy ? 0.36 : 0.62)) return;
    const delay = (dozy ? 0.36 : 0.25) + this.rnd() * 0.3;
    if (speed > 8 && left - delay < 0.95) this.dive(a, h, off, speed, delay);
    else {
      const sd = off >= 0 ? 1 : -1;
      this.scare(a, (h.vz / speed) * sd, (-h.vx / speed) * sd, delay, 2.2 + this.rnd() * 2, speed > 8);
      a.think = 0.7;
    }
    if (a.talk <= 0) {
      a.talk = 7;
      this.say(a, "Startled", this.voices.pick(SAY.startled), "startled");
    }
  }

  /** Leap sideways out of a car's path and roll. The delay is how long it takes them to go. */
  private dive(a: Agent, h: Hitter, off: number, speed: number, delay: number): void {
    const ux = h.vx / speed, uz = h.vz / speed;
    // Nearest way out, unless there is a wall there.
    let sd = off >= 0 ? 1 : -1;
    const wall = (k: number): boolean => this.world.grid.blocked(a.x + uz * k * 2.4, a.z - ux * k * 2.4, 0.4) || this.world.grid.blocked(a.x + uz * k * 1.1, a.z - ux * k * 1.1, 0.4);
    if (wall(sd) && !wall(-sd)) sd = -sd;
    const dx = uz * sd + ux * 0.22, dz = -ux * sd + uz * 0.22, l = Math.hypot(dx, dz);
    if (a.state !== "flee") this.scare(a, dx, dz, 0, 3, true);
    a.dx = dx / l;
    a.dz = dz / l;
    a.state = "dive";
    a.react = delay;
    a.timer = 9;
    a.windup = 0;
    a.vx = a.vz = a.vy = a.air = a.lie = 0;
    a.noticed = 1.5;
  }

  private diving(a: Agent, dt: number): void {
    if (a.react > 0) {
      // The moment of realising, already turning away.
      a.react -= dt;
      a.yaw = dampAngle(a.yaw, Math.atan2(a.dx, a.dz), 9, dt);
      return;
    }
    if (a.windup === 0) {
      a.vy = 2.7;
      a.vx = a.dx * 6.4;
      a.vz = a.dz * 6.4;
      a.yaw = Math.atan2(a.dx, a.dz);
    }
    a.windup += dt;
    const t = a.windup;
    a.vy -= 15 * dt;
    a.air = Math.max(0, a.air + a.vy * dt);
    const slow = t < DIVE.leap ? 0.6 : t < DIVE.roll ? 5 : 16, v = Math.hypot(a.vx, a.vz), k = v > 0 ? Math.max(0, v - slow * dt) / v : 0;
    a.vx *= k;
    a.vz *= k;
    const nx = a.x + a.vx * dt, nz = a.z + a.vz * dt;
    if (this.world.grid.blocked(nx, nz, 0.4) || groundY(nx, nz) < WATER_Y) a.vx = a.vz = 0;
    else {
      a.x = nx;
      a.z = nz;
    }
    a.y = groundY(a.x, a.z);
    // Flat out in the air, then over the shoulder, and up.
    const ease = (q: number): number => q * q * (3 - 2 * q);
    if (t < DIVE.leap) a.lie = 1.35 * ease(t / DIVE.leap);
    else if (t < DIVE.roll) a.lie = 1.35 + (Math.PI * 2 - 1.75) * ((t - DIVE.leap) / (DIVE.roll - DIVE.leap));
    else if (t < DIVE.up) a.lie = -0.4 * (1 - ease((t - DIVE.roll) / (DIVE.up - DIVE.roll)));
    else {
      a.lie = a.air = a.vy = a.windup = 0;
      a.state = "walk";
      a.node = -1;
      this.scare(a, a.dx, a.dz, 0.1, 1.2 + this.rnd() * 1.6, true);
      a.think = 0.5;
      if (a.talk < 5) {
        a.talk = 8;
        this.say(a, "Rolled clear", this.voices.pick(SAY.dodged), "startled");
      }
    }
  }

  /* ================================================================ */
  /*  Step                                                             */
  /* ================================================================ */

  step(dt: number, c: StepContext): void {
    this.lineTime = Math.max(0, this.lineTime - dt);
    this.quiet = Math.max(0, this.quiet - dt);
    this.refill -= dt;
    this.staff(dt, c);
    if (this.refill <= 0) {
      this.refill = 0.7;
      let near = 0;
      for (let i = this.agents.length - 1; i >= 0; i--) {
        const a = this.agents[i], d = Math.hypot(a.x - c.px, a.z - c.pz);
        if (a.cop && d > 150 && !this.visible(c, a.x, a.z)) this.drop(i);
        else if (d > 400 || (d > 205 && !this.visible(c, a.x, a.z) && this.rnd() < 0.5)) this.drop(i);
        else if (d < 210 && a.state !== "out") near++;
      }
      for (let k = 0; k < 14 && near < NEAR_TARGET; k++) if (this.spawn(c, 45, 175)) near++;
    }
    this.police(dt, c);
    for (let i = this.danger.length - 1; i >= 0; i--) if ((this.danger[i].t -= dt) <= 0) this.danger.splice(i, 1);

    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      a.timer -= dt;
      a.talk = Math.max(0, a.talk - dt);
      a.wave = Math.max(0, a.wave - dt);
      a.hurt = Math.max(0, a.hurt - dt);
      a.guard = Math.max(0, a.guard - dt);
      a.noticed = Math.max(0, a.noticed - dt);
      a.flinch = Math.max(0, a.flinch - dt * 2.8);
      a.recoil = Math.max(0, a.recoil - dt * 8);
      a.limp = Math.max(0, a.limp - dt);
      a.threat = Math.max(0, a.threat - dt * 0.5);
      a.wary = Math.max(0, a.wary - dt);
      a.eye = Math.max(0, a.eye - dt);
      a.huff = Math.max(0, a.huff - dt);
      a.bumpT = Math.max(0, a.bumpT - dt);
      a.hurry = Math.max(0, a.hurry - dt);
      if (a.smoke !== 0) this.light(a, dt);
      a.bumps = Math.max(0, a.bumps - dt * 0.05);
      if (a.hurt < 7.4) a.poise = Math.min(100, a.poise + 38 * dt);
      for (const h of c.hitters) this.traffic(a, h);
      const px = c.px - a.x, pz = c.pz - a.z, pd = Math.hypot(px, pz);
      if (a.cop && a.hp > 0 && !DOWNED.has(a.state) && a.state !== "flee" && a.state !== "dive") this.copThink(a, i, dt, c, pd);

      switch (a.state) {
        case "walk":
        case "jog":
          this.move(a, i, dt, c);
          break;
        case "wait":
          a.v = 0;
          if (a.timer <= 0) {
            a.timer = 0.4;
            if (this.mayCross(a, c)) a.state = a.home;
          }
          break;
        case "flee":
          this.flight(a, dt, c);
          break;
        case "hands":
        case "cower":
        case "gawk":
        case "back":
        case "tend":
          this.onScene(a, dt, c, px, pz, pd);
          break;
        case "dive":
          this.diving(a, dt);
          break;
        case "down":
        case "out": {
          if (a.air > 0 || a.vy > 0) {
            a.vy -= 15 * dt;
            a.air += a.vy * dt;
            if (a.air <= 0) {
              a.air = 0;
              a.vy = a.vy < -2.4 ? -a.vy * 0.26 : 0;
            }
          }
          const s = Math.hypot(a.vx, a.vz), k = s > 0 ? Math.max(0, s - (a.air > 0 ? 0.8 : 7.5) * dt) / s : 0;
          a.vx *= k;
          a.vz *= k;
          const nx = a.x + a.vx * dt, nz = a.z + a.vz * dt;
          if (this.world.grid.blocked(nx, nz, 0.4)) a.vx = a.vz = 0;
          else {
            a.x = nx;
            a.z = nz;
          }
          a.y = groundY(a.x, a.z);
          a.lie += clamp(a.tip - a.lie, -7.5 * dt, 7.5 * dt);
          if (a.timer <= 0 && a.state === "down") {
            a.state = "up";
            a.timer = 1.3;
          } else if (a.timer <= 0) {
            this.events.push({ type: "vanish", label: a.label, hp: 0, damage: 0, x: a.x, y: a.y, z: a.z, byPlayer: false });
            this.drop(i);
          }
          break;
        }
        case "up":
          a.lie = a.tip * clamp(a.timer / 1.3, 0, 1);
          if (a.timer <= 0) {
            a.state = "walk";
            a.lie = 0;
            a.poise = 100;
            if (a.cop && c.wanted > 0) {
              a.state = "chase";
              a.fire = 0.7;
            } else if (a.brave && !a.cop && !c.armed && !c.inCar && a.hp > 40 && Math.hypot(a.x - c.px, a.z - c.pz) < 6) {
              // Knocked down, not out: back up and swinging.
              a.state = "brawl";
              a.timer = 12;
              a.windup = 0;
              a.fire = 0.5;
            } else {
              a.cop = false;
              a.prop = "none";
              this.scare(a, a.x - c.px, a.z - c.pz, 0, 5 + this.rnd() * 3, true);
            }
          }
          break;
        case "greet": {
          // Half turned towards the place they are describing, if there is one.
          const at = Math.atan2(px, pz), off = a.point === null ? 0 : Math.atan2(Math.sin(a.point - at), Math.cos(a.point - at));
          a.v = 0;
          a.yaw = dampAngle(a.yaw, at + clamp(off, -0.7, 0.7), 6, dt);
          if (a.timer <= 0) {
            a.point = null;
            this.resume(a);
          }
          break;
        }
        case "chase":
        case "aim":
          // Movement and gunfire are handled by copThink.
          a.phase += dt * cadence(Math.max(a.v, 0.4) / a.look.height);
          break;
        case "brawl":
          this.brawl(a, dt, c, px, pz, pd);
          break;
        case "clerk": {
          const v = VENUES[a.post], [hx, hz] = venueWorld(v, 0, SHOP.clerkZ), dx = hx - a.x, dz = hz - a.z, d = Math.hypot(dx, dz), face = v.turn ? Math.PI / 2 : 0;
          a.v = 0;
          a.x += dx * Math.min(1, (1.3 * dt) / Math.max(d, 0.01));
          a.z += dz * Math.min(1, (1.3 * dt) / Math.max(d, 0.01));
          a.y = groundY(a.x, a.z);
          a.phase += dt * 1.4;
          const off = Math.atan2(Math.sin(Math.atan2(px, pz) - face), Math.cos(Math.atan2(px, pz) - face));
          a.yaw = dampAngle(a.yaw, face + (pd < 7 && a.timer <= 0 ? clamp(off, -0.9, 0.9) : 0), 5, dt);
          break;
        }
        case "dine": {
          const v = VENUES[Math.floor(a.table / SEATS.length)], [lx, lz, yaw] = SEATS[a.table % SEATS.length], [hx, hz] = venueWorld(v, lx, lz);
          a.v = 0;
          a.x += (hx - a.x) * Math.min(1, 3 * dt);
          a.z += (hz - a.z) * Math.min(1, 3 * dt);
          a.y = groundY(a.x, a.z);
          a.phase += dt;
          a.yaw = dampAngle(a.yaw, yaw + (v.turn ? Math.PI / 2 : 0), 5, dt);
          break;
        }
        case "phone":
        case "look":
        case "photo":
          a.v = 0;
          a.yaw = dampAngle(a.yaw, a.state === "photo" && c.inCar && pd < 13 ? Math.atan2(px, pz) : a.anchorYaw, 4, dt);
          if (a.timer <= 0) this.resume(a);
          break;
        default:
          a.phase += dt * (a.state === "dance" ? 5.4 : a.state === "workout" ? 3.7 : 1.4);
      }
      if (a.stumble <= 0 && (a.state === "chat" || a.state === "dance" || a.state === "watch" || a.state === "workout")) {
        const dx = a.hx - a.x, dz = a.hz - a.z, d = Math.hypot(dx, dz);
        a.v = d > 0.1 && d < 4 ? 0.8 : 0;
        if (a.v > 0) {
          a.x += (dx / d) * Math.min(d, a.v * dt);
          a.z += (dz / d) * Math.min(d, a.v * dt);
          a.y = groundY(a.x, a.z);
          a.phase += cadence(a.v / a.look.height) * dt;
        } else if (a.state === "chat") a.yaw = dampAngle(a.yaw, a.anchorYaw, 3, dt);
      }

      this.stagger(a, dt);
      if (!DOWNED.has(a.state) && !SEATED.has(a.state) && a.state !== "dive") this.clearCars(a, c);
      if (!PANICKED.has(a.state) && !DOWNED.has(a.state) && !a.cop && a.hp > 0 && (a.think -= dt) <= 0) {
        a.think = 0.35 + this.rnd() * 0.3;
        this.notice(a, c, pd);
      }
      if (this.quiet <= 0 && a.talk <= 0 && pd < 5.5 && !DOWNED.has(a.state) && !PANICKED.has(a.state) && a.state !== "back" && a.mood > -0.3) {
        const social = a.role === "dancer" || a.role === "workout" || a.role === "chatter";
        if ((!c.inCar && social) || (c.inCar && a.role === "photographer")) {
          this.quiet = 12;
          a.talk = 20;
          this.say(a, c.inCar ? "Admiring your car" : this.doing(a), c.inCar ? this.voices.pick(SAY.admire) : this.voices.chat(a.role), c.inCar ? "hype" : "chill");
        }
      }
      let turn = 0;
      const mate = a.lead ?? null;
      if (a.eye > 0 && !DOWNED.has(a.state) && a.state !== "dive") {
        turn = Math.atan2(a.eyeX - a.x, a.eyeZ - a.z) - a.yaw;
        turn = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.8, -1.05, 1.05);
      } else if (mate && a.state === "walk") {
        // Companions turn to each other to talk, in turns.
        turn = Math.sin(c.clock * 0.5 + a.seed) > -0.2 ? a.side * -0.75 : 0;
      } else if (pd < 6.5 && a.state !== "flee" && a.state !== "dive" && !DOWNED.has(a.state)) {
        turn = Math.atan2(px, pz) - a.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        turn = Math.abs(turn) < 1.5 ? clamp(turn * 0.8, -0.95, 0.95) : 0;
      } else if (a.state === "wait") turn = Math.sin(a.timer * 3 + a.seed) * 0.9;
      a.head += (turn - a.head) * Math.min(1, dt * 5);
    }
  }

  private doing(a: Agent): string {
    const m: Partial<Record<State, string>> = { jog: "Out for a run", wait: "Waiting to cross", phone: "On the phone", look: "Taking it in", chat: "Chatting", photo: "Taking photos", bench: "Relaxing", sun: "Sunbathing", gawk: "Filming", tend: "Helping out", back: "Backing away", workout: "Working out", dance: "Dancing", watch: "Watching the show", clerk: "Behind the counter", dine: "Having lunch" };
    if (a.prop === "smoke" && (a.state === "look" || a.state === "bench" || a.state === "walk")) return "Having a smoke";
    return m[a.state] ?? (a.prop === "bag" ? "Shopping" : a.prop === "case" ? "Heading home" : "Strolling");
  }

  /* ================================================================ */
  /*  Police                                                           */
  /* ================================================================ */

  /** Keep the right number of officers coming, and keep track of whether anyone can see the player. */
  private police(dt: number, c: StepContext): void {
    this.seen.ago += dt;
    this.dispatch -= dt;
    this.shooters = 0;
    if (c.wanted <= 0) return;
    let cops = 0;
    for (const a of this.agents) {
      if (!a.cop || a.hp <= 0) continue;
      cops++;
      if (a.burst > 0 || a.windup > 0) this.shooters++;
    }
    if (cops >= SQUAD[c.wanted] || this.dispatch > 0) return;
    this.dispatch = this.dispatchCop(c) ? (this.seen.ago > LOSE_SIGHT ? 6 : 3.4 - c.wanted * 0.45) : 0.4;
  }

  /** Someone reported the player here: the police know where to look. */
  report(x: number, z: number): void {
    this.seen.x = x;
    this.seen.z = z;
    this.seen.ago = 0;
  }

  /** Seconds since an officer last had eyes on the player. */
  get unseen(): number {
    return this.seen.ago;
  }

  /** An officer comes running from around the corner, not out of thin air in front of the player. */
  private dispatchCop(c: StepContext): boolean {
    for (let k = 0; k < 40; k++) {
      const ang = this.rnd() * Math.PI * 2, r = 30 + this.rnd() * 32;
      const x = this.seen.x + Math.cos(ang) * r, z = this.seen.z + Math.sin(ang) * r, d = Math.hypot(x - c.px, z - c.pz);
      if (d < 26 || !this.open(x, z) || !this.free(x, z, 1.5) || (k < 30 && this.visible(c, x, z))) continue;
      if (this.agents.length >= MAX) {
        const far = this.agents.findIndex((a) => !a.cop && Math.hypot(a.x - c.px, a.z - c.pz) > 110 && !this.visible(c, a.x, a.z));
        if (far < 0) return false;
        this.drop(far);
      }
      const swat = c.wanted >= 4 && this.rnd() < (c.wanted === 5 ? 0.7 : 0.4);
      const a = this.make("stroller", swat ? "Tactical Officer" : "Police Officer", "chase", swat ? "rifle" : "gun", x, z, Math.atan2(c.px - x, c.pz - z), groundY(x, z), true, swat);
      if (!a) return false;
      a.hp = a.maxHp = swat ? 160 : 100;
      a.pace = (swat ? 4.4 : 4.7) + this.rnd() * 0.5;
      a.fire = 0.5 + this.rnd() * 0.5;
      a.timer = 99;
      return true;
    }
    return false;
  }

  /** Reasonable ground for an officer to run over: anywhere dry outside a wall. */
  private copWalk(x: number, z: number): boolean {
    return x > -554 && x < 596 && z > -226 && z < 526 && groundY(x, z) > WATER_Y + 0.3 && !this.world.grid.blocked(x, z, 0.4);
  }

  /** Step towards a heading, sliding round whatever is in the way. */
  private copStep(a: Agent, ux: number, uz: number, speed: number, dt: number, turn: boolean): boolean {
    for (const off of [0, 0.6, -0.6, 1.15, -1.15, 1.7, -1.7, 2.3]) {
      const t = off * a.side, cs = Math.cos(t), sn = Math.sin(t), dx = ux * cs - uz * sn, dz = ux * sn + uz * cs;
      const nx = a.x + dx * speed * dt, nz = a.z + dz * speed * dt;
      if (!this.copWalk(nx, nz)) {
        // Commit to one way round, so nobody dithers in front of a wall.
        if (off === -0.6) a.side = -a.side;
        continue;
      }
      a.x = nx;
      a.z = nz;
      a.y = groundY(nx, nz);
      if (turn) a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), 9, dt);
      return true;
    }
    return false;
  }

  /**
   * One officer. Close in, stop at a sensible range, sidestep while shooting in
   * short bursts, and take turns: only a few fire at once. Out of sight, they
   * head for where they last saw the player and search around it.
   */
  private copThink(a: Agent, i: number, dt: number, c: StepContext, pd: number): void {
    const px = c.px - a.x, pz = c.pz - a.z, d = pd || 0.01, eye = a.y + 1.5;
    const reach = Math.hypot(d, c.py - eye);
    const sees = d < 75 && this.world.grid.ray({ x: a.x, y: eye, z: a.z }, px / reach, (c.py - eye) / reach, pz / reach, reach) >= reach - 0.6;
    if (sees && !c.down) this.report(c.px, c.pz);
    a.path.length = 0;
    a.node = -1;
    a.crossing = false;
    const reeling = a.flinch > 0.35;

    // Keep apart from the other officers.
    for (let j = 0; j < this.agents.length; j++) {
      const b = this.agents[j];
      if (j === i || !b.cop || DOWNED.has(b.state)) continue;
      const dx = a.x - b.x, dz = a.z - b.z, q = Math.hypot(dx, dz);
      if (q > 2.2 || q < 0.01) continue;
      const nx = a.x + (dx / q) * (2.2 - q) * dt * 1.6, nz = a.z + (dz / q) * (2.2 - q) * dt * 1.6;
      if (this.copWalk(nx, nz)) {
        a.x = nx;
        a.z = nz;
      }
    }

    const engage = (a.swat ? 25 : 20) + Math.min(6, a.seed % 7);
    if (sees && d <= engage) {
      a.search = false;
      if (a.state !== "aim") {
        // Fresh contact: a beat to stop and bring the gun up.
        a.state = "aim";
        a.fire = Math.max(a.fire, 0.45);
        a.v = 0;
      }
      a.yaw = dampAngle(a.yaw, Math.atan2(px, pz), 10, dt);
      a.strafeT -= dt;
      if (a.strafeT <= 0) {
        a.strafeT = 0.9 + this.rnd() * 1.6;
        a.strafe = this.rnd() < 0.3 ? 0 : this.rnd() < 0.5 ? -1 : 1;
      }
      const back = d < 5 ? -1 : d > engage * 0.75 ? 0.6 : 0, shooting = a.windup > 0 || a.burst > 0;
      const mx = (px / d) * back + (pz / d) * a.strafe * 0.8, mz = (pz / d) * back - (px / d) * a.strafe * 0.8, l = Math.hypot(mx, mz);
      const want = reeling || l < 0.1 ? 0 : (a.limp > 0 ? 0.7 : 1.7) * (shooting ? 0.45 : 1);
      a.v += clamp(want - a.v, -9 * dt, 6 * dt);
      if (a.v > 0.05 && l > 0.1 && !this.copStep(a, mx / l, mz / l, a.v, dt, false)) a.strafe = -a.strafe;

      if (reeling || c.down) return;
      if (a.burst > 0) {
        a.windup -= dt;
        if (a.windup > 0) return;
        this.copFire(a, c, d);
        a.burst--;
        a.windup = a.burst > 0 ? (a.swat ? 0.1 : 0.27) : 0;
        if (a.burst === 0) a.fire = (a.swat ? 1.15 : 1.05) + this.rnd() * 0.7 - c.wanted * 0.05;
        return;
      }
      a.fire -= dt;
      if (a.fire <= 0 && this.shooters < SHOOTERS[c.wanted]) {
        this.shooters++;
        a.burst = a.swat ? 3 + Math.floor(this.rnd() * 2) : this.rnd() < 0.35 ? 2 : 1;
        a.windup = 0.26;
      }
      return;
    }

    a.state = "chase";
    a.burst = a.windup = 0;
    let gx = this.seen.x - a.x, gz = this.seen.z - a.z, g = Math.hypot(gx, gz);
    if (this.seen.ago <= 1.2) a.search = false;
    else if (a.search || g < 5) {
      // Lost them: sweep the area around the last sighting, one leg at a time.
      a.strafeT -= dt;
      if (!a.search || a.strafeT <= 0 || Math.hypot(a.tx - a.x, a.tz - a.z) < 1.5) {
        const t = this.rnd() * Math.PI * 2, r = 6 + this.rnd() * 14;
        a.tx = this.seen.x + Math.sin(t) * r;
        a.tz = this.seen.z + Math.cos(t) * r;
        a.search = true;
        a.strafeT = 6;
      }
      gx = a.tx - a.x;
      gz = a.tz - a.z;
      g = Math.hypot(gx, gz);
    }
    const want = reeling ? 0 : a.limp > 0 ? 1.7 : a.search ? 2.2 : a.pace;
    const moved = g > 0.8 && a.v > 0.02 ? this.copStep(a, gx / g, gz / g, a.v, dt, true) : g > 0.8;
    a.v += clamp((moved ? want : 0) - a.v, -12 * dt, 9 * dt);
  }

  /** One round from an officer. The game decides what it actually meets on the way. */
  private copFire(a: Agent, c: StepContext, d: number): void {
    // Standing still in the open gets you shot; keep moving, keep your distance.
    const dodge = c.speed > 12 ? 0.45 : c.speed > 4.6 ? 0.6 : c.speed > 2 ? 0.82 : 1;
    const lands = this.rnd() < clamp((a.swat ? 0.56 : 0.64) - d * 0.016, 0.12, 0.6) * dodge * (0.85 + c.wanted * 0.04);
    const miss = (): number => (this.rnd() < 0.5 ? -1 : 1) * (0.45 + this.rnd() * 0.9);
    a.recoil = 1;
    this.events.push({
      type: "shoot", label: a.label, hp: 0, who: a.id,
      damage: lands ? Math.round((a.swat ? 5 : 7) + this.rnd() * 2.5) : 0,
      x: a.x + Math.sin(a.yaw) * 0.72, y: a.y + 1.44, z: a.z + Math.cos(a.yaw) * 0.72,
      byPlayer: false, cop: true, armed: a.swat,
      tx: c.px + (lands ? 0 : miss()), ty: c.py + (lands ? 0 : miss() * 0.5 + 0.3), tz: c.pz + (lands ? 0 : miss()),
    });
  }

  /** Called when the player is no longer wanted: holster and walk back to the beat. */
  standDown(): void {
    this.seen.ago = 99;
    for (const a of this.agents) {
      if (!a.cop || DOWNED.has(a.state)) continue;
      a.cop = false;
      a.burst = a.windup = 0;
      a.prop = "none";
      a.home = "walk";
      a.pace = 1.3;
      a.node = -1;
      this.resume(a);
    }
  }

  /** Someone who would rather fight: close in, wind up, swing. */
  private brawl(a: Agent, dt: number, c: StepContext, px: number, pz: number, pd: number): void {
    const d = pd || 0.01;
    a.phase += cadence(Math.max(a.v, 0.3) / a.look.height) * dt;
    if (c.inCar || c.down || d > 16 || a.timer <= 0) {
      a.node = -1;
      a.windup = 0;
      return this.resume(a);
    }
    if (c.armed && a.threat > 0.2) return this.surrender(a);
    a.yaw = dampAngle(a.yaw, Math.atan2(px, pz), 9, dt);
    if (a.hp / a.maxHp < 0.28) {
      // Knows when they are beaten.
      a.mood = -1;
      this.say(a, "Giving up", this.voices.pick(SAY.yield), "startled");
      return this.scare(a, -px, -pz, 0.1, 7, true);
    }
    const reeling = a.flinch > 0.3;
    if (reeling) a.windup = 0;
    // Two swing at a time; anyone else circles and waits for an opening. After a punch they step out of reach.
    const ahead = this.agents.filter((b) => b !== a && b.state === "brawl" && Math.hypot(b.x - c.px, b.z - c.pz) < d).length;
    const range = ahead >= 2 ? 2.4 : a.fire > 0.35 ? 1.65 : 1.05, gap = d - range;
    const want = reeling || a.windup > 0 ? 0 : a.limp > 0 ? 1.4 : Math.abs(gap) < 0.12 ? 0 : gap > 0 ? Math.min(3.9, 1.2 + gap * 3) : 1.6;
    a.v += clamp(want - a.v, -14 * dt, 9 * dt);
    if (a.v > 0.05 && Math.abs(gap) > 0.05) this.copStep(a, (px / d) * Math.sign(gap), (pz / d) * Math.sign(gap), Math.min(a.v, Math.abs(gap) / dt), dt, false);
    a.strafeT -= dt;
    if (a.strafeT <= 0) {
      a.strafeT = 0.8 + this.rnd() * 1.4;
      a.strafe = this.rnd() < 0.5 ? -1 : 1;
    }
    if (!reeling && a.windup <= 0 && d < 3.4) this.copStep(a, (-pz / d) * a.strafe, (px / d) * a.strafe, 0.9, dt, false);
    a.fire -= dt;
    if (a.windup > 0) {
      const before = a.windup;
      a.windup -= dt;
      if (before > 0.16 && a.windup <= 0.16 && d < 1.7) {
        this.events.push({ type: "melee", label: a.label, who: a.id, hp: a.hp, damage: 7 + Math.floor(this.rnd() * 5), x: a.x, y: a.y, z: a.z, byPlayer: false });
      }
      if (a.windup <= 0) a.fire = 0.55 + this.rnd() * 0.8;
    } else if (a.fire <= 0 && d < 1.45 && !reeling && ahead < 2) a.windup = 0.52;
  }

  /** Anything the player does to somebody on purpose. */
  harm(a: Agent, h: Harm): void {
    if (a.hp <= 0 || a.state === "out") return;
    const wasCop = a.cop, lying = a.state === "down" || a.state === "up", was = a.state;
    a.hp = Math.max(0, a.hp - h.damage);
    a.hurt = 9;
    a.poise -= h.stagger;
    a.flinch = 1;
    a.flinchSide = h.nx * Math.sin(a.yaw) + h.nz * Math.cos(a.yaw) > 0 ? 1 : -1;
    if (h.legs) a.limp = 7;
    if (h.mine !== false) a.mood = -1;
    a.lead = a.ward = a.point = null;
    this.release(a);
    a.home = "walk";
    if (FIXED.has(was)) a.role = "stroller";
    if (!wasCop || a.hp <= 0) a.prop = "none";
    a.node = -1;
    a.crossing = false;
    const dead = a.hp <= 0, falls = dead || (!lying && a.poise <= 0);
    if (falls && !lying) {
      a.state = dead ? "out" : "down";
      a.timer = dead ? 18 : (wasCop ? 1.1 : 1.8) + this.rnd() * 0.9;
      a.vx = h.nx * h.push;
      a.vz = h.nz * h.push;
      a.vy = Math.min(3.6, 0.5 + h.push * 0.42);
      a.air = 0.02;
      a.tip = a.flinchSide > 0 ? Math.PI / 2 : -Math.PI / 2;
      a.lie = 0;
      a.poise = 100;
      a.burst = a.windup = 0;
    } else if (lying) {
      // Already on the ground: another hit either finishes it or keeps them there.
      a.state = dead ? "out" : "down";
      a.timer = dead ? 18 : Math.max(a.timer, wasCop ? 1.4 : 2.6);
      a.vx += h.nx * h.push * 0.4;
      a.vz += h.nz * h.push * 0.4;
    } else if (wasCop) {
      // Officers take it and keep coming, but a hit spoils their aim.
      a.fire = Math.max(a.fire, 0.4);
      a.burst = a.windup = 0;
    } else if (h.cause === "melee" && (a.brave || was === "brawl")) {
      if (was !== "brawl") this.say(a, "Fighting back", this.voices.pick(SAY.fight), "hype");
      a.state = "brawl";
      a.lie = 0;
      a.timer = 14;
      a.windup = 0;
      a.fire = Math.max(was === "brawl" ? a.fire : 0, 0.4);
    } else {
      if (was === "greet" || was === "flee" || was === "dive" || was === "hands" || was === "cower" || was === "tend") {
        a.state = "walk";
        a.lie = a.air = a.vy = a.windup = 0;
      }
      this.scare(a, h.nx, h.nz, 0.12, 6 + this.rnd() * 3, true);
    }
    this.events.push({
      type: dead ? "out" : "hit", label: a.label, who: a.id, cause: h.cause, head: h.head, maxHp: a.maxHp, armed: wasCop,
      hp: a.hp, damage: h.damage, x: a.x, y: a.y, z: a.z, byPlayer: h.mine !== false, cop: wasCop,
    });
    if (!dead && a.state !== "brawl" && a.talk <= 0) {
      a.talk = 3;
      this.say(a, wasCop ? "Officer hit" : h.cause === "melee" ? "Punched" : "Wounded", wasCop ? this.pick(["Officer hit! Requesting backup!", "Taking fire! Send everyone!"]) : (h.legs ? "Agh, my leg!" : this.voices.pick(SAY.hurt.filter((l) => !l.includes("leg")))), "startled");
    }
    if (h.mine !== false) this.rally(a, h.cause);
    this.alarm(a.x, a.z, h.cause === "melee" ? 13 : 17, SAY.witness, a, h.cause === "melee" ? "fight" : "gun", h.mine !== false);
  }

  /** Friends of whoever was attacked step in, if they have it in them. */
  private rally(a: Agent, cause: Cause): void {
    if (!a.group || cause !== "melee") return;
    for (const b of this.agents) {
      if (b === a || b.group !== a.group || b.hp <= 0 || DOWNED.has(b.state) || PANICKED.has(b.state) || Math.hypot(b.x - a.x, b.z - a.z) > 10) continue;
      b.mood = -1;
      if (!b.brave && b.nerve < 0.62) continue;
      b.lead = null;
      b.node = -1;
      b.home = "walk";
      b.role = "stroller";
      b.prop = "none";
      b.state = "brawl";
      b.timer = 14;
      b.windup = 0;
      b.fire = 0.6 + this.rnd() * 0.6;
      this.say(b, "Standing up for a friend", this.voices.pick(SAY.friend), "hype");
    }
  }

  /** Word of something at (x, z) spreads: each person decides for themselves what to do about it. */
  private alarm(x: number, z: number, r: number, lines: readonly string[], except: Agent | null, kind: "gun" | "fight" | "crash" | "fire", mine = true): void {
    let told = this.lineTime > 2.5;
    if (kind !== "fight") this.mark(x, z, kind === "gun" ? 46 : 26, kind === "gun" ? 40 : 18);
    for (const b of this.agents) {
      if (b === except || b.cop || b.hp <= 0 || DOWNED.has(b.state) || b.state === "brawl" || b.state === "dive") continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d > r) {
        // Too far to be in danger, near enough to hear it: look round, and think again about walking that way.
        if (d < r * 2 && !PANICKED.has(b.state)) {
          this.glance(b, x, z, 1.5 + this.rnd() * 2);
          if (kind === "gun" && (b.tx - b.x) * (x - b.x) + (b.tz - b.z) * (z - b.z) > 0) this.turnBack(b);
        }
        continue;
      }
      const saw = this.sees(b.x, b.y, b.z, x, z), delay = 0.15 + (d / r) * 0.5 + this.rnd() * 0.4 + (saw ? 0 : 0.3);
      if (saw && mine) b.mood = Math.min(b.mood, kind === "gun" ? -0.8 : -0.5);
      if (b.post >= 0 || b.table >= 0) this.scare(b, b.x - x, b.z - z, delay, 5, true);
      else if (kind === "gun") {
        if (PANICKED.has(b.state) && b.state !== "tend" && b.state !== "flee") continue;
        if (saw && d > 21 && b.nerve > 0.72 && b.state !== "flee") this.gawk(b, x, z, delay, 5 + this.rnd() * 5);
        else if (saw && d < 11 && b.nerve < 0.3 && b.state !== "flee") this.cower(b, x, z, delay, 2.6 + this.rnd() * 2.5);
        else this.scare(b, b.x - x, b.z - z, delay, 6 + this.rnd() * 4, true);
      } else if (kind === "fire") this.scare(b, b.x - x, b.z - z, delay, 4 + this.rnd() * 2, true);
      else if (PANICKED.has(b.state)) continue;
      else if (d > (kind === "fight" ? 2.6 : 5) && (b.nerve > 0.4 || SEATED.has(b.state) || d > 9)) this.gawk(b, x, z, delay, 5 + this.rnd() * 6);
      else this.scare(b, b.x - x, b.z - z, delay, 3.5 + this.rnd() * 3, kind === "crash");
      if (!told && saw) {
        told = true;
        this.say(b, "Witness", this.voices.pick(lines), "startled");
      }
    }
  }

  /** A shot rings out: the street empties. */
  gunshot(x: number, z: number): void {
    this.alarm(x, z, 38, SAY.gunfire, null, "gun");
  }

  /** A car is burning and about to go up. */
  fire(x: number, z: number): void {
    this.alarm(x, z, 14, SAY.fire, null, "fire", false);
  }

  /** The player is holding a gun on this person. */
  threaten(a: Agent, dt: number, x: number, z: number): void {
    if (a.cop || a.hp <= 0 || DOWNED.has(a.state) || a.state === "dive") return;
    if (a.state === "flee" && a.rush && Math.hypot(a.x - x, a.z - z) > 6) return;
    a.threat = Math.min(1.6, a.threat + dt * 1.5);
    a.fx = x;
    a.fz = z;
    if (a.state === "hands") {
      a.timer = Math.max(a.timer, 0.9);
      return;
    }
    if (a.threat < 0.45 || a.state === "brawl") return;
    if (a.post >= 0 || a.table >= 0) return this.scare(a, a.x - x, a.z - z, 0.1, 5, true);
    this.surrender(a);
  }

  /** Hands up. They bolt once the gun is off them. */
  private surrender(a: Agent): void {
    this.release(a);
    this.settleHome(a);
    a.state = "hands";
    a.react = 0.18;
    a.timer = 1.2;
    a.v = a.lie = a.windup = 0;
    a.mood = -1;
    a.lead = a.ward = a.point = null;
    if (a.prop === "phone" || a.prop === "coffee" || a.prop === "smoke") a.prop = "none";
    this.say(a, "Held at gunpoint", this.voices.pick(SAY.hands), "startled");
  }

  /** Whatever they were doing here is over: from now on they are just somebody on the street. */
  private settleHome(a: Agent): void {
    if (FIXED.has(a.home)) {
      a.home = "walk";
      a.role = a.role === "photographer" ? a.role : "stroller";
      if (a.prop === "mat" || a.prop === "boombox") a.prop = "none";
    }
    a.node = -1;
    a.crossing = false;
  }

  /* ================================================================ */
  /*  Judgement                                                        */
  /* ================================================================ */

  /** Clear line of sight between two people's heads. */
  private sees(x0: number, y0: number, z0: number, x1: number, z1: number): boolean {
    const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
    return d < 0.6 || this.world.grid.ray({ x: x0, y: y0 + 1.5, z: z0 }, dx / d, 0, dz / d, d) >= d - 0.4;
  }

  private glance(a: Agent, x: number, z: number, seconds: number): void {
    a.eyeX = x;
    a.eyeZ = z;
    a.eye = seconds;
  }

  /** Stop and watch from a safe distance; the bold ones film it. */
  private gawk(a: Agent, x: number, z: number, delay: number, seconds: number): void {
    this.glance(a, x, z, seconds + delay);
    if (SEATED.has(a.state) || a.crossing || a.state === "gawk") return;
    if (a.lead) a.lead = null;
    a.fx = x;
    a.fz = z;
    a.state = "gawk";
    a.react = delay;
    a.timer = seconds;
    a.v = 0;
    if (a.prop === "none" && a.nerve > 0.5) a.prop = "phone";
  }

  /** Too frightened to run: down on the spot with their arms over their head. */
  private cower(a: Agent, x: number, z: number, delay: number, seconds: number): void {
    if (a.state === "cower") {
      a.timer = Math.max(a.timer, seconds);
      return;
    }
    this.release(a);
    this.settleHome(a);
    a.fx = x;
    a.fz = z;
    a.state = "cower";
    a.react = delay;
    a.timer = seconds;
    a.v = a.lie = 0;
    a.lead = null;
  }

  /** Run for it: pick the way that is open, off the road, away from the danger and, best of all, out of its sight. */
  private course(a: Agent, c: StepContext): void {
    let ax = a.x - a.fx, az = a.z - a.fz;
    const l = Math.hypot(ax, az) || 1, onRoad = isRoadAt(a.x, a.z);
    ax /= l;
    az /= l;
    let best = -Infinity, bx = a.dx, bz = a.dz;
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2, dx = Math.sin(t), dz = Math.cos(t);
      if (this.world.grid.blocked(a.x + dx * 0.9, a.z + dz * 0.9, 0.36)) continue;
      const open = this.world.grid.ray({ x: a.x, y: a.y + 0.9, z: a.z }, dx, 0, dz, 10), far = Math.max(1, Math.min(9, open - 0.6)), ex = a.x + dx * far, ez = a.z + dz * far;
      if (groundY(ex, ez) < WATER_Y + 0.2 || groundY(a.x + dx * 2, a.z + dz * 2) < WATER_Y + 0.2) continue;
      let score = (dx * ax + dz * az) * 1.5 + open * 0.09 + (dx * a.dx + dz * a.dz) * 0.35;
      if (!onRoad && isRoadAt(a.x + dx * 2.5, a.z + dz * 2.5)) {
        score -= 0.5;
        // Never into the path of a car that is about to arrive.
        for (const v of c.cars) {
          const rx = ex - v.x, rz = ez - v.z, d = Math.hypot(rx, rz), s = Math.hypot(v.vx, v.vz);
          if (s > 2 && d < 26 && (rx * v.vx + rz * v.vz) / (d * s || 1) > 0.5) {
            score -= 1.6;
            break;
          }
        }
      }
      if (l < 45 && far > 3 && !this.sees(a.fx, a.y, a.fz, ex, ez)) score += 0.75;
      if (score > best) {
        best = score;
        bx = dx;
        bz = dz;
      }
    }
    a.dx = bx;
    a.dz = bz;
  }

  private flight(a: Agent, dt: number, c: StepContext): void {
    if (a.react > 0) {
      // The moment it sinks in: eyes on whatever it is.
      a.react -= dt;
      this.glance(a, a.fx, a.fz, 0.2);
      return;
    }
    const pd = Math.hypot(c.px - a.x, c.pz - a.z);
    a.think -= dt;
    if (a.think <= 0) {
      a.think = 0.3 + this.rnd() * 0.2;
      // Somebody they are afraid of is still coming: run from where he is now, not from where it started.
      if (a.mood <= -0.5 && pd < 16) {
        a.fx = c.px;
        a.fz = c.pz;
        a.timer = Math.max(a.timer, 1.5);
      }
      this.course(a, c);
      if (a.rush && !a.second) this.spread(a);
    }
    a.v = Math.min(a.limp > 0 ? 1.5 : a.rush ? 4.6 : 3, a.v + (a.rush ? 8 : 4) * dt);
    const nx = a.x + a.dx * a.v * dt, nz = a.z + a.dz * a.v * dt;
    if (!this.world.grid.blocked(nx, nz, 0.33) && groundY(nx, nz) > WATER_Y) {
      a.x = nx;
      a.z = nz;
      a.y = groundY(nx, nz);
    } else {
      a.v *= 0.4;
      a.think = Math.min(a.think, 0.05);
    }
    a.yaw = dampAngle(a.yaw, Math.atan2(a.dx, a.dz), 8, dt);
    a.phase += cadence(a.v / a.look.height) * dt;
    const d = Math.hypot(a.x - a.fx, a.z - a.fz);
    if (a.rush && a.timer > 1 && d > 30 && !this.sees(a.x, a.y, a.z, a.fx, a.fz)) a.timer = 1;
    if (a.timer > 0 || (isRoadAt(a.x, a.z) && a.timer > -4)) return;
    // Far enough. Turn round, get their breath back, see whether it is over.
    if (!isRoadAt(a.x, a.z) && a.rush && this.rnd() < 0.7) {
      a.node = -1;
      this.gawk(a, a.fx, a.fz, 0, 2 + this.rnd() * 3);
    } else this.resume(a);
  }

  /** Someone sprinting past in terror is a good reason to look up, and often to follow. */
  private spread(a: Agent): void {
    for (const b of this.agents) {
      if (b === a || b.cop || b.hp <= 0 || PANICKED.has(b.state) || DOWNED.has(b.state) || SEATED.has(b.state) || Math.abs(b.x - a.x) > 5 || Math.abs(b.z - a.z) > 5) continue;
      this.glance(b, a.fx, a.fz, 1.5);
      if (b.wary > 0 && b.nerve > 0.5) continue;
      b.wary = Math.max(b.wary, 4);
      if (this.rnd() > 0.95 - b.nerve * 0.6) continue;
      this.scare(b, b.x - a.fx, b.z - a.fz, 0.35 + this.rnd() * 0.5, 3 + this.rnd() * 2, true);
      b.second = true;
    }
  }

  /** Hands up, cowering, watching, backing off, or helping someone on the ground. */
  private onScene(a: Agent, dt: number, c: StepContext, px: number, pz: number, pd: number): void {
    if (a.react > 0) {
      a.react -= dt;
      if (a.state === "gawk") a.timer += dt;
      return;
    }
    const mean = a.mood <= -0.5 && !c.inCar, face = (x: number, z: number, k = 5): void => {
      a.yaw = dampAngle(a.yaw, Math.atan2(x - a.x, z - a.z), k, dt);
    };
    const backOff = (x: number, z: number, speed: number): void => {
      const dx = a.x - x, dz = a.z - z, l = Math.hypot(dx, dz) || 1, nx = a.x + (dx / l) * speed * dt, nz = a.z + (dz / l) * speed * dt;
      const ok = !this.world.grid.blocked(nx, nz, 0.34) && groundY(nx, nz) > WATER_Y + 0.2 && (isRoadAt(a.x, a.z) || !isRoadAt(nx, nz));
      a.v = ok ? speed : 0;
      if (!ok) return;
      a.x = nx;
      a.z = nz;
      a.y = groundY(nx, nz);
      a.phase += cadence(speed) * dt;
    };
    switch (a.state) {
      case "hands":
        a.v = 0;
        face(a.fx, a.fz, 8);
        // Let off the hook, or the gunman has turned his back: go.
        if (a.timer <= 0) this.scare(a, -px, -pz, 0.1, 7, true);
        return;
      case "cower":
        a.v = 0;
        if (a.timer <= 0) this.scare(a, a.x - a.fx, a.z - a.fz, 0, 5 + this.rnd() * 3, true);
        return;
      case "back":
        face(c.px, c.pz);
        if (pd < 6.5) backOff(c.px, c.pz, 1.2);
        else a.v = 0;
        if (pd < 2.2 && a.v === 0) this.scare(a, -px, -pz, 0, 4, true);
        else if (a.timer <= 0) {
          if (pd < 7) this.scare(a, -px, -pz, 0, 3);
          else this.resume(a);
        }
        return;
      case "gawk": {
        const d = Math.hypot(a.fx - a.x, a.fz - a.z);
        face(a.fx, a.fz);
        if (mean && pd < 5.5) return this.scare(a, -px, -pz, 0.15, 5, true);
        if (d < 4.2) backOff(a.fx, a.fz, 0.9);
        else a.v = 0;
        if (a.timer > 0) return;
        if (a.prop === "phone" && a.home !== "walk") a.prop = "none";
        this.resume(a);
        return;
      }
      default: {
        const b = a.ward;
        if (!b || b.state === "up" || !this.agents.includes(b)) {
          a.ward = null;
          return this.resume(a);
        }
        if (mean && pd < 6) return this.scare(a, -px, -pz, 0.1, 5, true);
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d > 0.95) {
          a.v = Math.min(2.6, a.v + 5 * dt);
          if (!this.copStep(a, dx / d, dz / d, Math.min(a.v, (d - 0.9) / dt), dt, true) || a.timer < -8) this.resume(a);
          else a.phase += cadence(a.v / a.look.height) * dt;
          if (a.timer < 6) a.timer -= dt;
          return;
        }
        if (a.v > 0) {
          a.v = 0;
          a.timer = b.hp > 0 ? 1.4 : 7;
          this.say(a, "Helping out", this.voices.pick(b.hp > 0 ? SAY.help : SAY.body), "startled");
        }
        face(b.x, b.z, 7);
        if (a.timer > 0) return;
        if (b.hp > 0) b.timer = Math.min(b.timer, 0.1);
        a.ward = null;
        this.resume(a);
      }
    }
  }

  /** Twice a second or so: look around, and react to what matters most. */
  private notice(a: Agent, c: StepContext, pd: number): void {
    if (a.post >= 0 || a.table >= 0) return;
    // Someone on the ground.
    for (const b of this.agents) {
      if ((b.state !== "out" && b.state !== "down") || b.id === a.seenBody || Math.abs(b.x - a.x) > 11 || Math.abs(b.z - a.z) > 11 || !this.sees(a.x, a.y, a.z, b.x, b.z)) continue;
      a.seenBody = b.id;
      this.glance(a, b.x, b.z, 3);
      if (SEATED.has(a.state) || a.state === "back") return;
      const risky = !c.inCar && (c.armed || a.mood <= -0.5) && Math.hypot(b.x - c.px, b.z - c.pz) < 9;
      const helper = this.agents.some((q) => q.ward === b), friend = a.group > 0 && a.group === b.group;
      if (!risky && !helper && (friend || a.nerve > 0.35)) {
        this.settleHome(a);
        a.lead = null;
        a.lie = 0;
        a.state = "tend";
        a.react = 0.4;
        a.timer = 7;
        a.ward = b;
        b.timer = Math.max(b.timer, b.hp > 0 ? 3 : 14);
      } else if (a.nerve > 0.2 && !risky) this.gawk(a, b.x, b.z, 0.3, 4 + this.rnd() * 5);
      else this.scare(a, a.x - b.x, a.z - b.z, 0.5, 3);
      return;
    }
    if (c.inCar || pd > 9 || a.wary > 0 || c.down) return;
    const front = (Math.sin(a.yaw) * (c.px - a.x) + Math.cos(a.yaw) * (c.pz - a.z)) / (pd || 1) > -0.1;
    if (!front && pd > 2.5) return;
    if (!this.sees(a.x, a.y, a.z, c.px, c.pz)) return;
    const speak = (what: string, lines: readonly string[], tone: NpcDialogue["tone"]): void => {
      if (this.lineTime < 1.5) this.say(a, what, this.voices.pick(lines), tone);
    };
    if (a.mood <= -0.5) {
      // They remember.
      a.wary = 9;
      speak("Recognises you", SAY.again, "startled");
      if (SEATED.has(a.state)) return;
      this.scare(a, a.x - c.px, a.z - c.pz, 0.3, 4 + this.rnd() * 3, a.nerve < 0.5);
    } else if (c.armed && pd < 7) {
      a.wary = 10;
      this.glance(a, c.px, c.pz, 3);
      if (SEATED.has(a.state)) return;
      speak("Sees the gun", SAY.gun, "startled");
      if (a.nerve < 0.45) this.scare(a, a.x - c.px, a.z - c.pz, 0.4, 3 + this.rnd() * 2);
      else {
        a.lead = null;
        a.state = "back";
        a.react = 0.25;
        a.timer = 3 + this.rnd() * 1.5;
      }
    } else if (a.mood > 0.25 && pd < 6) {
      a.wary = 45;
      a.wave = 1.8;
      speak("Knows you", SAY.hello, "chill");
    }
  }

  /* ================================================================ */
  /*  Bumping into people                                              */
  /* ================================================================ */

  /**
   * The player walks into people: they are nudged aside with a stumble, he
   * loses a little pace. Returns how far to move him back, and what is left of
   * his speed.
   */
  jostle(x: number, y: number, z: number, vx: number, vz: number, armed: boolean): { x: number; z: number; keep: number; hit: number } {
    let bx = 0, bz = 0, keep = 1, hit = 0;
    for (const a of this.agents) {
      const dx = a.x - x, dz = a.z - z;
      if (Math.abs(dx) > TOUCH || Math.abs(dz) > TOUCH || Math.abs(a.y + a.air - y) > 1.2 || DOWNED.has(a.state) || a.state === "dive") continue;
      const d = Math.hypot(dx, dz) || 0.01, over = TOUCH - d;
      if (over <= 0) continue;
      const nx = dx / d, nz = dz / d, into = Math.max(0, vx * nx + vz * nz);
      // Furniture, or a wall behind them: he stops instead.
      const loose = !SEATED.has(a.state) && this.budge(a, nx * over * 0.75, nz * over * 0.75), mine = loose ? 0.25 : 1;
      bx -= nx * over * mine;
      bz -= nz * over * mine;
      if (into < 0.7) continue;
      keep = Math.min(keep, !loose ? 0.2 : into > 5 ? 0.62 : 0.8);
      if (a.stumble > 0.35 || !loose) continue;
      hit = Math.max(hit, into);
      const speed = clamp(0.55 + into * 0.4, 0.8, 3.1), miss = (vx * nz - vz * nx) / (Math.hypot(vx, vz) || 1), across = Math.abs(miss) < 0.35 ? a.side * 0.9 : -miss * 1.6;
      // Mostly straight back, and a bit out of his way.
      const sx = nx + nz * across * 0.5, sz = nz - nx * across * 0.5, l = Math.hypot(sx, sz) || 1;
      a.sx = (sx / l) * speed;
      a.sz = (sz / l) * speed;
      a.stumble = into > 5 ? 1 : 0.8;
      a.spin = (nx * Math.cos(a.yaw) - nz * Math.sin(a.yaw)) * (Math.sin(a.yaw) * nx + Math.cos(a.yaw) * nz) > 0 ? -1 : 1;
      a.v *= 0.3;
      this.glance(a, x, z, 1.8);
      this.resent(a, into, armed);
    }
    return { x: bx, z: bz, keep, hit };
  }

  /** Shift somebody a little, unless there is something solid there. */
  private budge(a: Agent, dx: number, dz: number): boolean {
    const x = a.x + dx, z = a.z + dz;
    if (this.world.grid.blocked(x, z, 0.28) || groundY(x, z) < WATER_Y + 0.1) return false;
    a.x = x;
    a.z = z;
    a.y = groundY(x, z);
    return true;
  }

  /** What they think of being walked into: fine once, less so after that. */
  private resent(a: Agent, into: number, armed: boolean): void {
    if (PANICKED.has(a.state)) return;
    // Leaning on somebody for a while is one bump, not five.
    const fresh = a.bumpT <= 0;
    a.bumpT = 1.6;
    if (!fresh) return;
    a.bumps += into > 5 ? 1.3 : 1;
    const again = a.bumps > 1.8;
    if (a.talk <= 0 || again) {
      a.talk = 5;
      this.say(a, again ? "Losing patience" : "Bumped", this.voices.pick(again ? SAY.bumpedAgain : into > 5 ? SAY.barged : SAY.bumped), "hype");
    }
    if (into > 5 || again) a.huff = 1.3;
    if (a.bumps < 3.2) return;
    a.bumps = 1;
    this.settleHome(a);
    a.lead = null;
    a.mood = Math.min(a.mood, -0.4);
    if (a.brave && !armed) {
      a.state = "brawl";
      a.timer = 12;
      a.windup = 0;
      a.fire = 0.5;
      this.say(a, "Had enough", this.voices.pick(SAY.fight), "hype");
    } else this.scare(a, a.sx, a.sz, 0.2, 3);
  }

  /** Carry out a shove: a few quick steps that die away. */
  private stagger(a: Agent, dt: number): void {
    if (a.stumble <= 0) return;
    a.stumble = Math.max(0, a.stumble - dt * 1.5);
    const v = Math.hypot(a.sx, a.sz), k = v > 0 ? Math.max(0, v - 5.2 * dt) / v : 0;
    a.sx *= k;
    a.sz *= k;
    if (v > 0.02 && !this.budge(a, a.sx * dt, a.sz * dt)) a.sx = a.sz = 0;
    if (v > 0.15) a.phase += cadence(v) * 1.3 * dt;
    if (a.stumble === 0) a.sx = a.sz = 0;
  }

  /** Nobody stands inside a parked car. */
  private clearCars(a: Agent, c: StepContext): void {
    for (const b of c.still) {
      const dx = a.x - b.x, dz = a.z - b.z;
      if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
      const s = Math.sin(b.yaw), k = Math.cos(b.yaw), f = dx * s + dz * k, q = dx * k - dz * s;
      const pf = b.hl + 0.26 - Math.abs(f), pq = b.hw + 0.26 - Math.abs(q);
      if (pf <= 0 || pq <= 0) continue;
      const mf = pf < pq ? Math.sign(f) * pf : 0, mq = pf < pq ? 0 : Math.sign(q) * pq;
      a.x += s * mf + k * mq;
      a.z += k * mf - s * mq;
    }
  }

  /* ================================================================ */
  /*  Used by the game                                                 */
  /* ================================================================ */

  greetTarget(x: number, z: number, reach: number): Agent | null {
    let best: Agent | null = null, bd = reach;
    for (const a of this.agents) {
      const d = Math.hypot(a.x - x, a.z - z);
      if (d < bd && !DOWNED.has(a.state) && !PANICKED.has(a.state)) {
        best = a;
        bd = d;
      }
    }
    return best;
  }

  greet(a: Agent, hp = 100, armed = false): void {
    const said = this.voices.reply(a, { hp, armed }), scared = a.mood < -0.3;
    a.talk = 6;
    a.wary = Math.max(a.wary, 8);
    this.say(a, this.doing(a), said.text, said.tone);
    if (!scared && !armed) {
      a.wave = said.at ? 0 : 2.4;
      a.met++;
      a.mood = Math.min(1, a.mood + 0.3);
    }
    if (a.lead) this.part(a);
    if (a.state === "walk" || a.state === "jog" || a.state === "phone" || a.state === "look" || a.state === "greet" || a.state === "gawk") {
      a.state = scared || armed ? "back" : "greet";
      a.timer = said.at ? 5 : 3.4;
      a.react = 0;
      a.point = said.at ? Math.atan2(said.at.x - a.x, said.at.z - a.z) : null;
    }
  }

  /** The driver of a borrowed car climbs out and gets clear. */
  /** `shirt` is what the driver was wearing at the wheel, so he is the same man out of the car. */
  eject(x: number, z: number, dx: number, dz: number, lines: readonly string[] = ["Hey! That's my car!", "I'm still paying for that!", "Bring it back with fuel in it!"], shirt?: string): void {
    if (this.world.grid.blocked(x, z, 0.4)) return;
    const a = this.make("commuter", "Driver", "walk", "none", x, z, Math.atan2(dx, dz));
    if (!a) return;
    if (shirt) a.look.top = shirt;
    this.scare(a, dx, dz, 0.35, 5, true);
    a.talk = 8;
    this.say(a, "Lost their car", this.pick(lines), "startled");
  }

  horn(x: number, z: number): void {
    const a = this.greetTarget(x, z, 20);
    for (const b of this.agents) {
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < 7 && isRoadAt(b.x, b.z)) this.scare(b, b.x - x, b.z - z, 0.3, 2.5);
      else if (d < 22 && b.eye <= 0) this.glance(b, x, z, 1.2 + this.rnd());
    }
    if (a) this.say(a, "Reacting to the horn", this.voices.pick(SAY.horn), "hype");
  }

  /** A driver honks: people in front of the car get a move on, others look round. */
  honked(x: number, z: number, yaw: number, cross: boolean, heard: boolean): void {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (const a of this.agents) {
      const dx = a.x - x, dz = a.z - z, d = Math.hypot(dx, dz);
      if (d > 16 || DOWNED.has(a.state) || PANICKED.has(a.state)) continue;
      if (a.crossing && a.state === "walk" && dx * s + dz * c > 0 && Math.abs(dx * c - dz * s) < 4) {
        a.hurry = 3;
        this.glance(a, x, z, 1);
        if (cross && heard && a.talk <= 0 && this.rnd() < 0.5) {
          a.talk = 6;
          a.huff = 1.3;
          this.say(a, "Crossing the road", this.voices.pick(SAY.honked), "hype");
        }
      } else if (cross && a.eye <= 0 && this.rnd() < 0.6) this.glance(a, x, z, 0.8 + this.rnd());
    }
  }

  crash(x: number, z: number): void {
    const a = this.greetTarget(x, z, 18);
    if (a && this.quiet <= 0) {
      this.quiet = 7;
      this.glance(a, x, z, 4);
      this.say(a, "Witness", this.voices.pick(SAY.witness), "startled");
    }
  }

  dialogue(): NpcDialogue | null {
    return this.lineTime > 0 ? this.line : null;
  }

  /** People on the carriageway, so traffic stops for them. */
  hazards(out: RoadHazard[]): void {
    for (const a of this.agents) if ((a.crossing && a.state !== "wait") || ((a.state === "flee" || a.state === "dive" || DOWNED.has(a.state)) && isRoadAt(a.x, a.z))) out.push({ x: a.x, z: a.z, radius: 0.55 });
  }

  /* ================================================================ */
  /*  Drawing                                                          */
  /* ================================================================ */

  /** Whatever they are doing, plus the jolt of a hit. */
  private pose(a: Agent, t: number): Pose {
    const p = this.act(a, t), f = a.flinch * a.flinch;
    if (a.stumble > 0 && !DOWNED.has(a.state) && a.state !== "dive") this.reel(a, p);
    else if (a.huff > 0 && !SEATED.has(a.state)) {
      // One hand thrown up at whoever just walked into them.
      const k = Math.min(1, a.huff * 3) * Math.min(1, (1.3 - a.huff) * 6);
      p.arm[1] += (1.25 - p.arm[1]) * k;
      p.elbow[1] += (0.85 + 0.15 * Math.sin(t * 9) - p.elbow[1]) * k;
      p.armOut[1] += (0.5 - p.armOut[1]) * k;
      p.headPitch -= 0.08 * k;
    }
    if (f <= 0 || DOWNED.has(a.state)) return p;
    p.spinePitch += 0.62 * f * a.flinchSide;
    p.headPitch += 0.4 * f * a.flinchSide;
    p.spineYaw += (a.seed % 2 ? 0.45 : -0.45) * f;
    p.spineRoll += (a.seed % 3 ? 0.2 : -0.2) * f;
    p.armOut[0] += 0.5 * f;
    p.armOut[1] += 0.3 * f;
    return p;
  }

  /** Knocked off their stride: the body goes with the shove, the feet hurry to catch up, the arms go out for balance. */
  private reel(a: Agent, p: Pose): void {
    const k = Math.min(1, a.stumble * 1.6), v = Math.hypot(a.sx, a.sz) || 0.01, s = Math.sin(a.yaw), c = Math.cos(a.yaw);
    const push = Math.min(1, 0.35 + v * 0.35) * k, f = ((a.sx * s + a.sz * c) / v) * push, l = ((a.sx * c - a.sz * s) / v) * push;
    if (!SEATED.has(a.state) && v > 0.15) {
      const w = Math.min(1, v / 1.2), back = f < 0 ? -1 : 1;
      for (const q of [0, 1]) {
        const g = a.phase * back + q * Math.PI;
        p.hip[q] = p.hip[q] * (1 - w) + w * 0.4 * Math.cos(g);
        p.knee[q] = p.knee[q] * (1 - w) + w * (0.18 + 0.75 * Math.max(0, -Math.sin(g + 0.4)));
        p.foot[q] = 0;
        p.hipOut[q] = 0.05 + 0.12 * Math.abs(l);
      }
      p.plant();
    }
    p.spinePitch += 0.34 * f;
    p.spineRoll -= 0.32 * l;
    p.hipRoll -= 0.1 * l;
    p.spineYaw += 0.5 * a.spin * k;
    p.headPitch -= 0.2 * f;
    p.armOut[0] += (0.35 + 0.5 * push) * k;
    p.armOut[1] += (0.35 + 0.5 * push) * k;
    p.elbow[0] += 0.4 * k;
    p.elbow[1] += 0.4 * k;
  }

  /** Legs and arms for the speed somebody is going, in their own manner. `full` is the speed at which they are properly under way. */
  private gait(a: Agent, p: Pose, full: number, way = 1): void {
    const v = a.v / a.look.height;
    stride(p, a.phase * way, way < 0 ? 0 : runAt(v), Math.min(1, v / full), Math.max(v, 0.12), a.motion.manner);
  }

  /** The pose to show: changes of action flow into each other, and bodies lean into starts, stops and bends. */
  private eased(a: Agent, t: number, dt: number): Pose {
    const p = this.pose(a, t), m = a.motion, limp = DOWNED.has(a.state) || a.state === "dive";
    if (m.state !== a.state) {
      m.state = a.state;
      m.mix = limp ? 0 : 1;
      m.from.set(m.last);
    }
    if (dt > 0) {
      const k = 1 - Math.exp(-7 * dt), turned = Math.atan2(Math.sin(a.yaw - m.yaw), Math.cos(a.yaw - m.yaw)) / dt;
      m.accel += (clamp((a.v - m.v) / dt, -12, 12) - m.accel) * k;
      m.turn += (clamp(turned, -6, 6) - m.turn) * k;
      m.v = a.v;
      m.yaw = a.yaw;
    }
    if (!limp && a.v > 0.3) lean(p, m.accel * 0.018, clamp(m.turn * a.v * 0.014, -0.2, 0.2));
    if (m.mix > 0) {
      m.mix = Math.max(0, m.mix - dt / 0.3);
      p.blend(m.from, m.mix * m.mix * (3 - 2 * m.mix));
    }
    p.save(m.last);
    return p;
  }

  private act(a: Agent, t: number): Pose {
    const p = _pose.reset(), s = a.seed, sway = Math.sin(t * 1.4 + s);
    const hold = (arm: number, elbow: number, out = 0.05): void => {
      p.arm[1] = arm;
      p.elbow[1] = elbow;
      p.armOut[1] = out;
    };
    const carry = (): void => {
      if (a.prop === "smoke") {
        // Up to the lips, a long pull, down again, and a breath out with the chin raised.
        const { up, out } = puff(t, s), rest = a.state === "bench" ? 0.5 : a.v > 0.2 ? p.arm[1] * 0.35 + 0.12 : 0.2, bent = a.state === "bench" ? 0.8 : a.v > 0.2 ? 0.55 : 1.05;
        p.arm[1] = rest + (1.05 - p.spinePitch - rest) * up;
        p.elbow[1] = bent + (2.35 - bent) * up;
        p.armOut[1] = 0.16;
        p.twist[1] = 0.12 + 0.63 * up;
        p.drag = up;
        p.headPitch += 0.05 * up - 0.16 * out;
        p.headYaw *= 1 - 0.8 * up;
        if (a.v <= 0.2 && a.state === "look") {
          // Weight on one leg, the free hand in a pocket.
          p.hipRoll = 0.05;
          p.arm[0] = -0.1;
          p.elbow[0] = 0.55;
          p.armOut[0] = 0.2;
        }
      } else if (a.prop === "phone") {
        hold(0.55, 1.55);
        p.headPitch += 0.32;
      } else if (a.prop === "coffee") hold(0.35, 1.5, 0.1);
      else if (a.prop === "bag" || a.prop === "case") hold(p.arm[1] * 0.25, 0.12, 0.14);
      else if (a.prop === "camera") hold(0.5, 1.6, -0.1);
    };
    p.headYaw = a.head;
    switch (a.state) {
      case "walk":
        this.gait(a, p, 0.9);
        p.headYaw += a.head;
        carry();
        return p;
      case "jog":
        this.gait(a, p, 1.4);
        p.headYaw += a.head;
        return p;
      case "chase":
        this.gait(a, p, 1.6);
        hold(1.2, 0.32, -0.06);
        p.arm[0] = 1.05;
        p.elbow[0] = 0.7;
        p.armOut[0] = -0.35;
        p.headYaw += a.head;
        return p;
      case "aim": {
        // Planted when still, short steps when sidestepping, gun always on the player.
        const w = Math.min(1, a.v / 0.8), k = a.recoil;
        if (w > 0.05) this.gait(a, p, 0.8);
        else {
          p.knee[0] = 0.24;
          p.knee[1] = 0.28;
          p.hip[0] = 0.26;
          p.hip[1] = -0.04;
          p.hipOut[0] = p.hipOut[1] = 0.12;
        }
        const long = a.swat, low = a.windup > 0 || a.burst > 0 || a.fire < 0.5 ? 0 : 0.35;
        p.spinePitch = 0.08;
        p.spineYaw = long ? 0.4 : 0.1;
        p.headYaw = long ? -0.4 : -0.1;
        p.elbow[1] = (long ? 0.4 : 0.12) + 0.3 * k;
        p.arm[1] = 1.56 - p.elbow[1] - low + 0.34 * k;
        p.armOut[1] = long ? 0.32 : 0.08;
        p.arm[0] = 1.34 - low;
        p.elbow[0] = 0.36 + 0.16 * k;
        p.armOut[0] = long ? -0.34 : -0.66;
        return p.plant();
      }
      case "brawl": {
        const w = Math.min(1, a.v / 1.4), sw = Math.sin(t * 6 + s) * 0.05;
        if (w > 0.05) this.gait(a, p, 1.4);
        else {
          p.hip[0] = 0.32;
          p.knee[0] = 0.36;
          p.hip[1] = -0.18;
          p.knee[1] = 0.32;
        }
        p.arm[0] = 0.95 + sw;
        p.arm[1] = 0.75 - sw;
        p.elbow[0] = p.elbow[1] = 1.85;
        p.armOut[0] = p.armOut[1] = -0.1;
        p.spinePitch = 0.14;
        p.spineYaw = -0.25;
        if (a.windup > 0) {
          // The wind-up is long enough to see coming; the fist lands at 0.16 s to go.
          const q = a.windup > 0.16 ? (0.52 - a.windup) / 0.36 : a.windup / 0.16, back = a.windup > 0.16 ? Math.sin(q * Math.PI) : 0, out = a.windup > 0.16 ? q * q * q * q : q;
          p.arm[1] = 0.75 + 0.75 * out - 1.1 * back;
          p.elbow[1] = 1.85 - 1.7 * out;
          p.armOut[1] = 0.6 * back;
          p.spineYaw = -0.25 - 0.55 * back + 0.85 * out;
        }
        return p.plant();
      }
      case "flee":
        if (a.react > 0) {
          p.arm[0] = p.arm[1] = 1.1;
          p.elbow[0] = p.elbow[1] = 1.7;
          p.spinePitch = -0.12;
          return p.plant();
        }
        this.gait(a, p, 1.4);
        p.armOut[0] = p.armOut[1] = 0.3;
        return p;
      case "dive": {
        const u = a.windup;
        if (a.react > 0) {
          p.knee[0] = p.knee[1] = 0.55;
          p.hip[0] = p.hip[1] = 0.5;
          p.spinePitch = 0.2;
          p.arm[0] = 0.9;
          p.arm[1] = 0.4;
          p.elbow[0] = p.elbow[1] = 1.3;
          return p.plant();
        }
        // Arms out in front in the air, everything tucked in for the roll.
        const tuck = u < DIVE.leap ? 0 : u < DIVE.roll ? Math.sin(((u - DIVE.leap) / (DIVE.roll - DIVE.leap)) * Math.PI) ** 0.5 : 0.5 * (1 - (u - DIVE.roll) / (DIVE.up - DIVE.roll));
        p.arm[0] = p.arm[1] = 2.5 - 1.7 * tuck;
        p.elbow[0] = p.elbow[1] = 0.25 + 1.5 * tuck;
        p.hip[0] = 0.1 + 1.9 * tuck;
        p.hip[1] = -0.2 + 2.1 * tuck;
        p.knee[0] = 0.3 + 1.8 * tuck;
        p.knee[1] = 0.6 + 1.4 * tuck;
        p.spinePitch = 0.75 * tuck;
        p.headPitch = 0.55 * tuck - 0.25 * (1 - tuck);
        return u > DIVE.roll ? p.plant() : p;
      }
      case "hands": {
        // Both hands up, knees soft, a little shake.
        const q = Math.min(1, (a.react > 0 ? 0 : 1) + a.threat * 0.5), j = Math.sin(t * 17 + s) * 0.02;
        p.armOut[0] = p.armOut[1] = 0.35 * q;
        p.arm[0] = 2.15 * q + j;
        p.arm[1] = 2.1 * q - j;
        p.elbow[0] = p.elbow[1] = 0.75;
        p.knee[0] = p.knee[1] = 0.2;
        p.hip[0] = p.hip[1] = 0.1;
        p.spinePitch = -0.06;
        return p.plant();
      }
      case "cower": {
        const q = a.react > 0 ? 0 : Math.min(1, a.timer * 2.2);
        p.hip[0] = 1.6 * q;
        p.hip[1] = 1.45 * q;
        p.knee[0] = 2.1 * q + 0.05;
        p.knee[1] = 2.2 * q + 0.05;
        p.foot[0] = p.foot[1] = 0.45 * q;
        p.spinePitch = 0.75 * q;
        p.headPitch = 0.5 * q;
        p.arm[0] = p.arm[1] = 2.35 * q + 0.1;
        p.elbow[0] = p.elbow[1] = 2 * q + 0.2;
        p.armOut[0] = p.armOut[1] = 0.1;
        p.spineRoll = Math.sin(t * 15 + s) * 0.012 * q;
        return p.plant();
      }
      case "tend": {
        if (a.v > 0.1) {
          this.gait(a, p, 1.4);
          return p;
        }
        // Down on one knee, hands on the person on the ground.
        p.hip[0] = 1.45;
        p.knee[0] = 1.5;
        p.hip[1] = 0.1;
        p.knee[1] = 1.7;
        p.spinePitch = 0.55;
        p.headPitch = 0.25;
        p.arm[0] = 0.85 + 0.12 * Math.sin(t * 2.6);
        p.arm[1] = 0.95 + 0.12 * Math.sin(t * 2.6 + 1.4);
        p.elbow[0] = p.elbow[1] = 0.4;
        return p.plant();
      }
      case "back": {
        if (a.v > 0.1) this.gait(a, p, 1, -1);
        p.arm[0] = 0.95;
        p.arm[1] = 0.9;
        p.elbow[0] = p.elbow[1] = 1.15;
        p.armOut[0] = p.armOut[1] = 0.25;
        p.spinePitch = -0.08;
        p.headYaw = a.head;
        return p.plant();
      }
      case "gawk":
        if (a.v > 0.1) this.gait(a, p, 1, -1);
        if (a.react > 0) break;
        if (a.prop === "phone") {
          // Filming at arm's length.
          p.arm[1] = 1.15;
          p.elbow[1] = 0.7;
          p.armOut[1] = -0.12;
          p.arm[0] = 1.05;
          p.elbow[0] = 0.95;
          p.armOut[0] = -0.3;
        } else {
          // Hands to the face.
          p.arm[0] = 1.2;
          p.elbow[0] = 2.2;
          p.armOut[0] = -0.15;
          p.arm[1] = a.seed % 2 ? 1.2 : 0.2;
          p.elbow[1] = a.seed % 2 ? 2.2 : 0.4;
        }
        p.headYaw = a.head;
        return p.plant();
      case "photo":
        p.arm[0] = p.arm[1] = 1.0;
        p.elbow[0] = p.elbow[1] = 1.55;
        p.armOut[0] = p.armOut[1] = -0.22;
        p.headYaw = 0;
        return p.plant();
      case "chat":
      case "greet":
        if (a.state === "greet" && a.point !== null) {
          // An arm out towards the place, looking back at the player now and then.
          const off = Math.atan2(Math.sin(a.point - a.yaw), Math.cos(a.point - a.yaw)), arm = off >= 0 ? 0 : 1, wide = Math.min(1.5, Math.abs(off));
          p.arm[arm] = 1.5 * Math.cos(wide) + 0.1;
          p.armOut[arm] = 0.1 + 1.4 * Math.sin(wide);
          p.elbow[arm] = 0.12 + 0.06 * Math.sin(t * 5);
          p.spineYaw = clamp(off, -0.4, 0.4) * 0.6;
          p.headYaw = Math.sin(t * 1.7) > -0.1 ? a.head : clamp(off, -0.9, 0.9);
          return p.plant();
        }
        p.arm[0] = 0.45 + 0.35 * Math.sin(t * 2.3 + s);
        p.elbow[0] = 1.15 + 0.4 * Math.sin(t * 3.1 + s * 2);
        p.spineYaw = 0.08 * sway;
        p.hipRoll = 0.04;
        p.headPitch = 0.05 * Math.sin(t * 2.7 + s);
        carry();
        break;
      case "bench":
        p.hip[0] = p.hip[1] = 1.5;
        p.knee[0] = 1.48;
        p.knee[1] = 1.42;
        p.hipOut[0] = p.hipOut[1] = 0.12;
        p.spinePitch = -0.13 + 0.01 * sway;
        p.arm[0] = p.arm[1] = 0.42;
        p.elbow[0] = p.elbow[1] = 0.75;
        carry();
        p.hipY = 0.56 / a.look.height;
        return p;
      case "sun":
        p.hip[0] = 0.55;
        p.knee[0] = 1.05;
        p.arm[1] = -0.1;
        p.armOut[0] = 2.6;
        p.elbow[0] = 1.7;
        p.armOut[1] = 0.35;
        return p;
      case "workout": {
        const k = Math.sin(a.phase) * 0.5 + 0.5;
        if (s % 2) {
          p.armOut[0] = p.armOut[1] = 0.15 + k * 2.6;
          p.hipOut[0] = p.hipOut[1] = 0.03 + k * 0.36;
          return p.plant(0.1 * Math.sin(k * Math.PI));
        }
        p.hip[0] = p.hip[1] = k * 1.45;
        p.knee[0] = p.knee[1] = 0.05 + k * 1.75;
        p.foot[0] = p.foot[1] = p.hip[0] - p.knee[0];
        p.hipOut[0] = p.hipOut[1] = 0.18;
        p.spinePitch = k * 0.5;
        p.arm[0] = p.arm[1] = k * 1.75;
        return p.plant();
      }
      case "dance": {
        const b = Math.sin(a.phase), h = Math.sin(a.phase * 0.5), k = Math.abs(b);
        p.knee[0] = 0.25 + 0.5 * k + 0.4 * Math.max(0, h);
        p.knee[1] = 0.25 + 0.5 * k + 0.4 * Math.max(0, -h);
        p.hip[0] = p.knee[0] * 0.55;
        p.hip[1] = p.knee[1] * 0.55;
        p.foot[0] = p.hip[0] - p.knee[0];
        p.foot[1] = p.hip[1] - p.knee[1];
        p.hipOut[0] = p.hipOut[1] = 0.2;
        p.hipRoll = 0.16 * h;
        p.spineRoll = -0.22 * h;
        p.spineYaw = 0.35 * b;
        p.arm[0] = 0.9 + 0.8 * b;
        p.arm[1] = 0.9 - 0.8 * b;
        p.armOut[0] = 0.5 + 0.5 * Math.max(0, h);
        p.armOut[1] = 0.5 + 0.5 * Math.max(0, -h);
        p.elbow[0] = p.elbow[1] = 1.3;
        return p.plant();
      }
      case "dine": {
        p.hip[0] = p.hip[1] = 1.52;
        p.knee[0] = p.knee[1] = 1.5;
        p.hipOut[0] = p.hipOut[1] = 0.08;
        p.hipY = 0.58 / a.look.height;
        if (a.timer > 0) {
          // Face down on the table, arms over the head.
          p.spinePitch = 0.95;
          p.headPitch = 0.5;
          p.arm[0] = p.arm[1] = 2.2;
          p.elbow[0] = p.elbow[1] = 1.9;
          return p;
        }
        // A forkful every few seconds, then a pause to chew.
        const bite = Math.max(0, Math.sin(a.phase * 1.5 + s)) ** 2;
        p.arm[1] = 0.62 + 0.1 * bite;
        p.elbow[1] = 1.0 + 1.25 * bite;
        p.armOut[1] = -0.12 - 0.2 * bite;
        p.arm[0] = 0.62;
        p.elbow[0] = 1.05;
        p.armOut[0] = -0.1;
        p.spinePitch = 0.12;
        p.headPitch = 0.22 - 0.16 * bite;
        return p;
      }
      case "clerk":
        if (a.timer > 0) {
          p.hip[0] = p.hip[1] = 1.75;
          p.knee[0] = p.knee[1] = 2.2;
          p.spinePitch = 0.7;
          p.headPitch = 0.4;
          p.arm[0] = p.arm[1] = 2.3;
          p.elbow[0] = p.elbow[1] = 2;
          return p.plant();
        }
        // Hands resting on the counter.
        p.arm[0] = p.arm[1] = 0.62;
        p.armOut[0] = p.armOut[1] = 0.2;
        p.elbow[0] = p.elbow[1] = 0.55 + Math.sin(t * 0.9 + s) * 0.05;
        p.spinePitch = 0.1;
        break;
      case "watch":
        if (a.prop === "phone") hold(1.15, 0.9);
        else {
          const k = Math.abs(Math.sin(t * 5 + s));
          p.arm[0] = p.arm[1] = 0.75;
          p.elbow[0] = p.elbow[1] = 1.35;
          p.armOut[0] = p.armOut[1] = -0.32 + 0.26 * k;
        }
        break;
      case "down":
      case "up":
      case "out": {
        const k = a.state === "up" ? clamp(a.timer / 1.3, 0, 1) : 1;
        p.armOut[0] = 0.15 + k * 1.05;
        p.armOut[1] = 0.15 + k * (0.7 + (s % 3) * 0.25);
        p.elbow[0] = 0.3 + k * 0.7;
        p.elbow[1] = 0.3 + k * 0.4;
        p.hip[0] = k * 0.5;
        p.knee[0] = k * 0.95;
        p.hipOut[0] = p.hipOut[1] = k * 0.16;
        p.headYaw = k * (s % 2 ? 0.7 : -0.6);
        return p;
      }
      default:
        p.hipRoll = 0.035;
        p.hipOut[0] = 0.07;
        p.spinePitch = 0.012 * sway;
        if (a.state === "phone") {
          hold(0.55, 1.6);
          p.headPitch = 0.34;
        } else carry();
    }
    if (a.wave > 0) {
      p.arm[0] = 0.4;
      p.armOut[0] = 2.3 + 0.12 * Math.sin(t * 11);
      p.elbow[0] = 0.8 + 0.4 * Math.sin(t * 11);
    }
    return p.plant();
  }

  /** Called for each wisp of tobacco smoke: where from, which way, and whether it is breathed out. */
  onSmoke: ((at: THREE.Vector3, way: THREE.Vector3, breath: boolean) => void) | null = null;
  private drawn = 0;

  draw(camera: THREE.PerspectiveCamera, time: number): void {
    const c = this.crowd, dt = clamp(time - this.drawn, 0, 0.1);
    this.drawn = time;
    c.begin(camera);
    for (const a of this.agents) {
      const shown = c.draw(a.look, a.x, a.y, a.z, a.yaw, this.eased(a, time, dt), a.prop, a.lie, a.air, a.seed);
      if (!shown) continue;
      if (a.prop === "smoke" && this.onSmoke && Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 32) {
        const { up, out } = puff(time, a.seed);
        if (Math.random() < dt * (up > 0.5 ? 14 : 8)) this.onSmoke(c.ember, c.face, false);
        if (out > 0.05 && Math.random() < dt * 34 * out) this.onSmoke(c.mouth, c.face, true);
      }
      if (a.hurt > 0 && (a.hp > 0 || a.hurt > 5.5)) c.health(a.hp / a.maxHp);
      if (a.prop === "boombox" && a.state === "dance") {
        const k = a.anchorYaw + 2.2;
        c.prop("boombox", _v.set(a.x + Math.sin(k) * 1.2, a.y + 0.16, a.z + Math.cos(k) * 1.2), _q.setFromAxisAngle(UP, a.anchorYaw), a.seed);
      } else if (a.prop === "mat" && a.state === "workout") c.prop("mat", _v.set(a.x, a.y + 0.015, a.z), _q.setFromAxisAngle(UP, a.anchorYaw), a.seed);
    }
    c.end();
  }
}

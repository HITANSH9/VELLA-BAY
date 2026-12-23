import * as THREE from "three";
import type { ColliderGrid } from "./collision";
import { Crowd, capTone, makeLook, type Look, type Prop } from "./crowd";
import { Pose, cadence, stride } from "./gait";
import { BLOCK_KINDS, CITY, PIER, RING, RING_JUNCTIONS, SPAWN, WALK_OFF, isPark, isRoadAt } from "./layout";
import { redTimeLeft, type Axis } from "./signals";
import { WATER_Y, clamp, coastX, groundY, mulberry32 } from "./terrain";
import { dampAngle, type RoadHazard } from "./traffic";
import type { BenchSpot, TowelSpot } from "./world";

/**
 * The people of Vela Bay. They stream in around the player, plan routes over
 * the pavements, wait for the lights, notice danger with human reactions, and
 * have health: hit hard enough and they are out for good.
 */

type State = "walk" | "jog" | "wait" | "phone" | "look" | "chat" | "photo" | "bench" | "sun" | "workout" | "dance" | "watch" | "greet" | "flee" | "down" | "up" | "out" | "chase" | "aim";
type Role = "stroller" | "shopper" | "commuter" | "jogger" | "photographer" | "chatter" | "bench" | "sunbather" | "workout" | "dancer" | "spectator";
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

export interface Agent {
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
  seat: number;
  towel: number;
  /** On duty police officer. */
  cop: boolean;
  /** Seconds until the officer may fire again. */
  fire: number;
}

export interface NpcDialogue {
  speaker: string;
  activity: string;
  text: string;
  tone: "chill" | "hype" | "startled";
}

export interface NpcEvent {
  type: "hit" | "out" | "vanish" | "shoot";
  label: string;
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
  footSpeed: number;
  camX: number;
  camZ: number;
  hitters: readonly Hitter[];
  /** Moving cars, for crossings without lights. */
  cars: ReadonlyArray<{ x: number; z: number; vx: number; vz: number }>;
}

const LINES: Record<Role, readonly string[]> = {
  stroller: ["This light never gets old.", "Taking the long way to the water tonight.", "Mind the crossing by the ring road, drivers fly through there.", "You from around here? Nice jacket."],
  shopper: ["Vela Records had a whole crate of new vinyl.", "I came out for bread. I have four bags.", "Casa Luna is doing half price till seven."],
  commuter: ["Thirty-second floor, no lift today. Don't ask.", "If my boss calls, you never saw me.", "I walk because the traffic is worse than my job."],
  jogger: ["Can't stop, I'll seize up!", "Six down, four to go!", "Sea air makes it nearly fun!"],
  photographer: ["Hold still, the light is perfect.", "The wheel lines up with the sun from right here.", "One more roll, then I'm done. Probably."],
  chatter: ["We're deciding between tacos and more tacos.", "Everyone ends up at Pier 21 eventually.", "Pull up a bit of pavement, join us."],
  bench: ["Best seat in the city and it's free.", "I've been watching that gull steal chips for an hour.", "Sit down, the view's doing all the work."],
  sunbather: ["Five more minutes. I said that an hour ago.", "You're blocking my sun, friend.", "Wake me if the tide gets here."],
  workout: ["Forty-nine... fifty! Who's next?", "No ceiling, no mirrors, no excuses!", "Drop in, we're only on round two!"],
  dancer: ["Feel that bass in the boards?", "Stick around, the next track is the good one!", "Loosen up, nobody's judging!"],
  spectator: ["They're out here every evening.", "I can't do that. I've tried."],
};
const STARTLED = ["Hey! Pavement's for people!", "Whoa, whoa, whoa!", "Eyes up, maniac!", "Is that thing out of control?!", "Use the road!"];
const HURT = ["Agh, my leg!", "You hit me!", "Somebody get that number plate!", "I need to sit down... I am sitting down."];
const WITNESS = ["Did you see that?!", "Somebody call an ambulance!", "Get off the street!", "That driver's lost it!"];
const HORN = ["Alright, I heard you!", "It's a horn, not a magic wand.", "Yes, yes, lovely car."];
const ADMIRE = ["Now that is a paint job.", "Slow down, let me get a picture of that!", "Somebody's having a good year."];
const BUMPED = ["Easy, big guy.", "Excuse you!", "Plenty of pavement, you know."];

const BOARD_X = -342.2;
const DOWNED: ReadonlySet<State> = new Set(["down", "up", "out"]);
const FIXED: ReadonlySet<State> = new Set(["chat", "photo", "bench", "sun", "workout", "dance", "watch"]);
const MAX = 128;
const NEAR_TARGET = 88;

function buildGraph(): { nodes: Node[]; parks: Array<{ x: number; z: number }> } {
  const nodes: Node[] = [], parks: Array<{ x: number; z: number }> = [];
  const add = (x: number, z: number, kind: Kind, inward = 0, busy = false): number => nodes.push({ x, z, kind, inward, busy, links: [] }) - 1;
  const link = (a: number, b: number, road = false, signal: Link["signal"] = null): void => {
    const len = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    nodes[a].links.push({ to: b, len, road, signal });
    nodes[b].links.push({ to: a, len, road, signal });
  };
  const O = WALK_OFF, R = CITY.blockCZ.length, C = CITY.blockCX.length;
  const corner: number[][][] = [];
  for (let r = 0; r < R; r++) {
    corner.push([]);
    for (let c = 0; c < C; c++) {
      const cx = CITY.blockCX[c], cz = CITY.blockCZ[r], kind = BLOCK_KINDS[r][c], busy = kind === "downtown" || kind === "towers" || kind === "midrise";
      const mk = (sx: number, sz: number): number => add(cx + sx * O, cz + sz * O, "walk", Math.atan2(-sx, -sz), busy);
      const q = [mk(-1, -1), mk(1, -1), mk(1, 1), mk(-1, 1)];
      corner[r].push(q);
      if (isPark(kind)) {
        parks.push({ x: cx, z: cz });
        const gate = [add(cx, cz - O, "park", 0), add(cx + O, cz, "park", -Math.PI / 2), add(cx, cz + O, "park", Math.PI), add(cx - O, cz, "park", Math.PI / 2)];
        const ring = [[0, -12.8], [12.8, 0], [0, 12.8], [-12.8, 0]].map(([x, z]) => add(cx + x, cz + z, "park"));
        for (let k = 0; k < 4; k++) {
          link(q[k], gate[k]);
          link(gate[k], q[(k + 1) % 4]);
          link(gate[k], ring[k]);
          link(ring[k], ring[(k + 1) % 4]);
        }
      } else for (let k = 0; k < 4; k++) link(q[k], q[(k + 1) % 4]);
    }
  }
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (c < C - 1) {
      link(corner[r][c][1], corner[r][c + 1][0], true, { ix: c + 1, iz: r, axis: "ns" });
      link(corner[r][c][2], corner[r][c + 1][3], true, { ix: c + 1, iz: r + 1, axis: "ns" });
    }
    if (r < R - 1) {
      link(corner[r][c][3], corner[r + 1][c][0], true, { ix: c, iz: r + 1, axis: "ew" });
      link(corner[r][c][2], corner[r + 1][c][1], true, { ix: c + 1, iz: r + 1, axis: "ew" });
    }
  }
  let prev = -1, pierGate = -1;
  for (let r = 0; r < R; r++) {
    const cz = CITY.blockCZ[r];
    const stops = [cz - O, ...(Math.abs(PIER.z - cz) < O ? [PIER.z] : []), cz + O];
    stops.forEach((z, k) => {
      const n = add(BOARD_X, z, "board", -Math.PI / 2);
      if (prev >= 0) {
        const jz = CITY.zs[r], cut = k === 0 && (RING_JUNCTIONS.west as readonly number[]).includes(jz);
        link(prev, n, cut, cut ? { ix: 0, iz: r, axis: "ew" } : null);
      }
      if (z === PIER.z) pierGate = n;
      else link(n, corner[r][0][k === 0 ? 0 : 3], true, { ix: 0, iz: k === 0 ? r : r + 1, axis: "ns" });
      prev = n;
    });
  }
  let at = pierGate;
  for (const x of [-374, -404, -424, -452, -486, -518, -546]) {
    const n = add(x, PIER.z, "pier", -Math.PI / 2);
    link(at, n, nodes[at].x > RING.xMin && x < RING.xMin);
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
  private readonly seatTaken = new Set<number>();
  private readonly towelTaken = new Set<number>();
  private line: NpcDialogue | null = null;
  private lineTime = 0;
  private quiet = 5;
  private refill = 0.5;

  constructor(
    scene: THREE.Scene,
    private readonly world: { grid: ColliderGrid; benches: BenchSpot[]; towels: TowelSpot[] },
    seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0,
  ) {
    this.rnd = mulberry32(seed);
    this.crowd = new Crowd(scene);
    const g = buildGraph();
    this.nodes = g.nodes;
    this.parks = g.parks;
    this.danceCrew(-347.4, this.pick([178, 214, 226]), "Boardwalk Dancer");
    const start: StepContext = { px: SPAWN.x, py: 1.2, pz: SPAWN.z, wanted: 0, inCar: false, footSpeed: 0, camX: 0, camZ: 0, hitters: [], cars: [] };
    for (let k = 0; k < 500 && this.agents.length < 82; k++) this.spawn(start, 14, k % 3 ? 230 : 330);
  }

  /* ================================================================ */
  /*  Spawning                                                         */
  /* ================================================================ */

  private pick<T>(l: readonly T[]): T {
    return l[Math.floor(this.rnd() * l.length)];
  }

  private make(role: Role, label: string, state: State, prop: Prop, x: number, z: number, yaw: number, y = groundY(x, z), cop = false): Agent | null {
    if (this.agents.length >= MAX) return null;
    const kind = cop ? "suit" : role === "jogger" || role === "workout" ? "sport" : role === "commuter" ? "suit" : role === "sunbather" ? "swim" : "casual";
    const look = makeLook(this.rnd, kind);
    if (cop) {
      // Vela PD: dark navy jacket, service cap.
      look.top = "#22324f"; look.bottom = "#182338"; look.sleeves = true; look.hair = "cap"; look.hairTone = "#182640"; look.shoe = "#121416";
      look.bare = false; look.skirt = false; look.slim = false; look.bulk = 1.04; look.height = 0.99; look.skin = this.pick(["#e2b08a", "#c98f66", "#a9714a", "#7f5236"]);
    } else if (look.hair === "cap") look.hairTone = capTone(this.rnd);
    const a: Agent = {
      role, label, state, home: state, prop, look, x, y, z, yaw, pace: 1.1 + this.rnd() * 0.35, v: 0, node: -1, path: [], tx: x, tz: z,
      lane: (this.rnd() - 0.5) * 1.5, crossing: false, timer: 5 + this.rnd() * 14, phase: this.rnd() * 6.28, seed: Math.floor(this.rnd() * 1000),
      talk: 0, wave: 0, head: 0, hp: 100, hurt: 0, guard: 0, react: 0, noticed: 0, dx: 0, dz: 1, vx: 0, vz: 0, vy: 0, air: 0, lie: state === "sun" ? -Math.PI / 2 : 0, tip: 0,
      anchorYaw: yaw, seat: -1, towel: -1, cop, fire: 0,
    };
    this.agents.push(a);
    return a;
  }

  private free(x: number, z: number, gap = 1.4): boolean {
    return this.agents.every((a) => Math.abs(a.x - x) > gap || Math.abs(a.z - z) > gap);
  }

  /** Dry, off the road and clear of walls. */
  private open(x: number, z: number): boolean {
    return x > -554 && x < 596 && z > -226 && z < 526 && !isRoadAt(x, z) && groundY(x, z) > WATER_Y + 0.4 && !this.world.grid.blocked(x, z, 0.45);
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
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2, px = x + Math.sin(a) * 0.72, pz = z + Math.cos(a) * 0.72;
      if (!this.open(px, pz)) continue;
      this.make("chatter", label, "chat", k === 0 && this.rnd() < 0.6 ? "coffee" : "none", px, pz, a + Math.PI);
      made = true;
    }
    return made;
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
      const z = clamp(c.pz + (this.rnd() - 0.5) * hi * 1.6, -160, 480), x = this.rnd() < 0.5 ? -372 + this.rnd() * 14 : coastX(z) + 22 + this.rnd() * 28;
      if (!ok(x, z) || !this.open(x, z) || !this.free(x, z, 3)) return false;
      return this.rnd() < 0.6 ? !!this.make("workout", "Beach Athlete", "workout", "mat", x, z, this.rnd() * 6.28) : this.chatCircle(x, z, "Beach Friend");
    }
    if (roll < 0.33) {
      const p = this.pick(this.parks), x = p.x + (this.rnd() < 0.5 ? -1 : 1) * (7 + this.rnd() * 30), z = p.z + (this.rnd() < 0.5 ? -1 : 1) * (7 + this.rnd() * 30);
      if (!ok(x, z) || !this.open(x, z) || !this.free(x, z, 3) || Math.hypot(x - p.x, z - p.z) < 14) return false;
      const k = this.rnd();
      return k < 0.4 ? !!this.make("workout", "Park Athlete", "workout", "mat", x, z, this.rnd() * 6.28) : k < 0.8 ? this.chatCircle(x, z, "Picnic Friend") : this.danceCrew(x, z, "Park Performer");
    }
    const id = Math.floor(this.rnd() * this.nodes.length), n = this.nodes[id];
    if (!ok(n.x, n.z) || !this.free(n.x, n.z, 2)) return false;
    if (n.kind === "walk" && this.rnd() < 0.16) return this.chatCircle(n.x + Math.sin(n.inward) * 2, n.z + Math.cos(n.inward) * 2, n.busy ? "Office Friend" : "Neighbour");
    return this.walker(id);
  }

  private walker(id: number): boolean {
    const n = this.nodes[id], k = this.rnd();
    let role: Role = "stroller", label = "Vela Bay Local", prop: Prop = "none";
    if (n.kind === "board") {
      [role, label] = k < 0.34 ? ["jogger", "Beach Jogger"] : k < 0.48 ? ["photographer", "Sunset Photographer"] : ["stroller", "Coastal Stroller"];
    } else if (n.kind === "pier") [role, label] = k < 0.3 ? ["photographer", "Pier Photographer"] : ["stroller", "Pier Visitor"];
    else if (n.kind === "park") [role, label] = k < 0.3 ? ["jogger", "Park Runner"] : k < 0.42 ? ["photographer", "Park Photographer"] : ["stroller", "Park Visitor"];
    else if (k < (n.busy ? 0.42 : 0.2)) [role, label] = ["commuter", "Commuter"];
    else if (k < (n.busy ? 0.72 : 0.48)) [role, label] = ["shopper", "Shopper"];
    else if (k < 0.8 && k > 0.74) [role, label] = ["jogger", "City Jogger"];
    if (role === "photographer") prop = "camera";
    else if (role === "commuter") prop = this.rnd() < 0.6 ? "case" : "phone";
    else if (role === "shopper") prop = this.rnd() < 0.75 ? "bag" : "coffee";
    else if (role === "stroller") prop = this.pick<Prop>(["none", "none", "coffee", "phone"]);
    const a = this.make(role, label, role === "jogger" ? "jog" : "walk", prop, n.x, n.z, 0);
    if (!a) return false;
    if (role === "jogger") a.pace = 2.2 + this.rnd() * 0.45;
    else if (role === "commuter") a.pace = 1.3 + this.rnd() * 0.3;
    a.node = id;
    this.plan(a);
    this.advance(a);
    return true;
  }

  private drop(i: number): void {
    this.release(this.agents[i]);
    this.agents.splice(i, 1);
  }

  private release(a: Agent): void {
    if (a.seat >= 0) this.seatTaken.delete(a.seat);
    if (a.towel >= 0) this.towelTaken.delete(a.towel);
    a.seat = a.towel = -1;
  }

  /* ================================================================ */
  /*  Getting around                                                   */
  /* ================================================================ */

  /** Shortest walk (Dijkstra) to a random destination that suits the person. */
  private plan(a: Agent): void {
    const from = a.node, here = this.nodes[from];
    const far = a.role === "jogger" ? 420 : 260, near = a.role === "jogger" ? 120 : 60;
    let goal = -1;
    for (let k = 0; k < 40 && goal < 0; k++) {
      const i = Math.floor(this.rnd() * this.nodes.length), n = this.nodes[i], d = Math.hypot(n.x - here.x, n.z - here.z);
      if (d < near || d > far) continue;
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
        const d = dist[u] + l.len * (l.road ? 1.4 : 1);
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
    a.node = a.path.shift() ?? a.node;
    a.crossing = false;
    const n = this.nodes[a.node], sea = n.kind === "board" || n.kind === "pier", k = this.rnd();
    if (a.path.length === 0) {
      if (a.role === "photographer") return this.pause(a, "photo", 6, sea ? -Math.PI / 2 : n.inward);
      if (a.role === "shopper" && k < 0.6) return this.pause(a, "look", 4, n.inward);
      if (a.role !== "jogger" && k < 0.5) return this.pause(a, sea ? "look" : "phone", 4, sea ? -Math.PI / 2 : n.inward);
    } else if (a.home === "walk" && k < 0.05) return this.pause(a, "phone", 3, a.yaw);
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
        let best = Infinity;
        this.nodes.forEach((n, i) => {
          const d = Math.hypot(n.x - a.x, n.z - a.z);
          if (d < best) {
            best = d;
            a.node = i;
          }
        });
        // Walk back to the network before picking a new route.
        a.path = [a.node];
        a.tx = this.nodes[a.node].x;
        a.tz = this.nodes[a.node].z;
        a.crossing = isRoadAt(a.x, a.z);
      } else this.advance(a);
    }
  }

  private move(a: Agent, i: number, dt: number, c: StepContext): void {
    let dx = a.tx - a.x, dz = a.tz - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.45) return this.arrive(a);
    dx /= d;
    dz /= d;
    // Give way: ease off behind people and drift around them.
    let slow = 1, side = 0;
    const avoid = (ox: number, oz: number): void => {
      const rx = ox - a.x, rz = oz - a.z, f = rx * dx + rz * dz, s = rx * dz - rz * dx;
      if (f > 0 && f < 1.7 && Math.abs(s) < 0.7) {
        slow = Math.min(slow, 0.35 + f * 0.35);
        side += s > 0 ? -1 : 1;
      }
    };
    for (let j = 0; j < this.agents.length; j++) if (j !== i && Math.abs(this.agents[j].x - a.x) < 1.8 && Math.abs(this.agents[j].z - a.z) < 1.8) avoid(this.agents[j].x, this.agents[j].z);
    if (!c.inCar) avoid(c.px, c.pz);
    const want = (a.crossing ? Math.max(2.2, a.pace) : a.pace) * slow;
    a.v += clamp(want - a.v, -4 * dt, 2.4 * dt);
    const sx = clamp(side, -1, 1) * 0.5;
    const nx = a.x + (dx * a.v + dz * sx) * dt, nz = a.z + (dz * a.v - dx * sx) * dt;
    if (a.crossing || sx === 0 || !isRoadAt(nx, nz)) {
      a.x = nx;
      a.z = nz;
    } else {
      a.x += dx * a.v * dt;
      a.z += dz * a.v * dt;
    }
    a.y = groundY(a.x, a.z);
    a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), 7, dt);
    a.phase += cadence(a.v) * dt;
  }

  /* ================================================================ */
  /*  Danger                                                           */
  /* ================================================================ */

  private say(a: Agent, activity: string, text: string, tone: NpcDialogue["tone"]): void {
    this.line = { speaker: a.label, activity, text, tone };
    this.lineTime = 4.4;
  }

  /** Start running after a human-sized delay. */
  private scare(a: Agent, dx: number, dz: number, delay: number, seconds: number): void {
    if (DOWNED.has(a.state) || a.state === "flee") return;
    const l = Math.hypot(dx, dz) || 1;
    a.dx = dx / l;
    a.dz = dz / l;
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
    this.release(a);
    a.home = "walk";
    a.role = FIXED.has(a.state) ? "stroller" : a.role;
    if (a.prop !== "none") a.prop = "none";
    a.node = -1;
    a.crossing = false;
    a.state = a.hp <= 0 ? "out" : "down";
    a.timer = a.hp <= 0 ? 16 : 2.4 + this.rnd() * 1.4;
    a.vx = h.vx * 0.66 + nx * 1.5;
    a.vz = h.vz * 0.66 + nz * 1.5;
    a.vy = Math.min(4.6, 1 + power * 0.19);
    a.air = 0.03;
    a.tip = nx * Math.sin(a.yaw) + nz * Math.cos(a.yaw) > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.events.push({ type: a.hp <= 0 ? "out" : "hit", label: a.label, hp: a.hp, damage, x: a.x, y: a.y, z: a.z, byPlayer: h.player });
    if (a.hp > 0) this.say(a, "Knocked down", this.pick(HURT), "startled");
    let told = a.hp > 0;
    for (const b of this.agents) {
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (b === a || d > 15) continue;
      this.scare(b, b.x - a.x, b.z - a.z, 0.35 + this.rnd() * 0.8, 4 + this.rnd() * 3);
      if (!told && b.state === "flee") {
        told = true;
        this.say(b, "Witness", this.pick(WITNESS), "startled");
      }
    }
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
    if (a.noticed > 0 || speed < 4.5 || DOWNED.has(a.state) || a.state === "flee") return;
    const ahead = (dx * h.vx + dz * h.vz) / speed, off = (dx * h.vz - dz * h.vx) / speed;
    if (ahead < 0 || ahead / speed > 1.05 || Math.abs(off) > h.hw + 0.9) return;
    a.noticed = 1.6;
    if (this.rnd() < (a.state === "sun" || a.state === "phone" ? 0.35 : 0.72)) {
      const sd = off >= 0 ? 1 : -1;
      this.scare(a, (h.vz / speed) * sd, (-h.vx / speed) * sd, 0.4 + this.rnd() * 0.45, 2.6 + this.rnd() * 2);
      if (a.talk <= 0) {
        a.talk = 7;
        this.say(a, "Startled", this.pick(STARTLED), "startled");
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
    if (this.refill <= 0) {
      this.refill = 0.7;
      let near = 0;
      for (let i = this.agents.length - 1; i >= 0; i--) {
        const a = this.agents[i], d = Math.hypot(a.x - c.px, a.z - c.pz);
        if (d > 400 || (d > 270 && !this.visible(c, a.x, a.z) && this.rnd() < 0.5)) this.drop(i);
        else if (d < 280 && a.state !== "out") near++;
      }
      for (let k = 0; k < 14 && near < NEAR_TARGET; k++) if (this.spawn(c, 45, 250)) near++;
    }
    // Police response scales with the wanted level.
    if (c.wanted > 0) {
      let cops = 0;
      for (const a of this.agents) if (a.cop && a.hp > 0 && !DOWNED.has(a.state) && a.state !== "flee") cops++;
      if (cops < Math.min(8, c.wanted + 1)) this.dispatchCop(c);
    }

    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      a.timer -= dt;
      a.talk = Math.max(0, a.talk - dt);
      a.wave = Math.max(0, a.wave - dt);
      a.hurt = Math.max(0, a.hurt - dt);
      a.guard = Math.max(0, a.guard - dt);
      a.noticed = Math.max(0, a.noticed - dt);
      for (const h of c.hitters) this.traffic(a, h);
      const px = c.px - a.x, pz = c.pz - a.z, pd = Math.hypot(px, pz);
      if (a.cop && a.hp > 0 && !DOWNED.has(a.state) && a.state !== "flee") this.copThink(a, dt, c, px, pz, pd);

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
        case "flee": {
          if (a.react > 0) {
            a.react -= dt;
            break;
          }
          a.v = Math.min(2.9, a.v + 3.4 * dt);
          const nx = a.x + a.dx * a.v * dt, nz = a.z + a.dz * a.v * dt;
          const onRoad = isRoadAt(a.x, a.z), y = groundY(nx, nz);
          if (!this.world.grid.blocked(nx, nz, 0.35) && (onRoad || !isRoadAt(nx, nz)) && y > WATER_Y) {
            a.x = nx;
            a.z = nz;
            a.y = y;
          } else {
            const t = (this.rnd() < 0.5 ? 1 : -1) * (0.9 + this.rnd() * 0.8), s = Math.sin(t), k = Math.cos(t);
            [a.dx, a.dz] = [a.dx * k + a.dz * s, a.dz * k - a.dx * s];
          }
          a.yaw = dampAngle(a.yaw, Math.atan2(a.dx, a.dz), 8, dt);
          a.phase += cadence(a.v) * dt;
          if (a.timer <= 0) this.resume(a);
          break;
        }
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
            this.scare(a, a.x - c.px, a.z - c.pz, 0, 4 + this.rnd() * 2);
          }
          break;
        case "greet":
          a.yaw = dampAngle(a.yaw, Math.atan2(px, pz), 6, dt);
          if (a.timer <= 0) this.resume(a);
          break;
        case "chase":
        case "aim":
          // Movement and gunfire are handled by copThink.
          a.phase += dt * (a.state === "aim" ? 2.2 : cadence(Math.max(a.v, 0.8)));
          break;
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

      if (!c.inCar && pd < 0.75 && c.footSpeed > 1 && !DOWNED.has(a.state) && a.state !== "bench" && a.state !== "sun") {
        a.x -= (px / (pd || 1)) * (0.75 - pd);
        a.z -= (pz / (pd || 1)) * (0.75 - pd);
        if (a.talk <= 0) {
          a.talk = 8;
          this.say(a, "Bumped", this.pick(BUMPED), "hype");
        }
      }
      if (this.quiet <= 0 && a.talk <= 0 && pd < 5.5 && !DOWNED.has(a.state) && a.state !== "flee") {
        const social = a.role === "dancer" || a.role === "workout" || a.role === "chatter";
        if ((!c.inCar && social) || (c.inCar && a.role === "photographer")) {
          this.quiet = 12;
          a.talk = 20;
          this.say(a, c.inCar ? "Admiring your car" : this.doing(a), this.pick(c.inCar ? ADMIRE : LINES[a.role]), c.inCar ? "hype" : "chill");
        }
      }
      let turn = 0;
      if (pd < 6.5 && a.state !== "flee" && !DOWNED.has(a.state)) {
        turn = Math.atan2(px, pz) - a.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        turn = Math.abs(turn) < 1.5 ? clamp(turn * 0.8, -0.95, 0.95) : 0;
      } else if (a.state === "wait") turn = Math.sin(a.timer * 3 + a.seed) * 0.9;
      a.head += (turn - a.head) * Math.min(1, dt * 5);
    }
  }

  private doing(a: Agent): string {
    const m: Partial<Record<State, string>> = { jog: "Out for a run", wait: "Waiting to cross", phone: "On the phone", look: "Taking it in", chat: "Chatting", photo: "Taking photos", bench: "Relaxing", sun: "Sunbathing", workout: "Working out", dance: "Dancing", watch: "Watching the show" };
    return m[a.state] ?? (a.prop === "bag" ? "Shopping" : a.prop === "case" ? "Heading home" : "Strolling");
  }

  /* ================================================================ */
  /*  Police                                                           */
  /* ================================================================ */

  private dispatchCop(c: StepContext): boolean {
    for (let k = 0; k < 14; k++) {
      const ang = this.rnd() * Math.PI * 2, r = 24 + this.rnd() * 24;
      const x = c.px + Math.cos(ang) * r, z = c.pz + Math.sin(ang) * r;
      if (!this.open(x, z) || this.free(x, z, 1.5)) continue;
      const a = this.make("stroller", "Police Officer", "chase", "gun", x, z, Math.atan2(c.px - x, c.pz - z), groundY(x, z), true);
      if (!a) return false;
      a.hp = 120;
      a.pace = 2.7;
      a.fire = 0.8 + this.rnd() * 0.6;
      a.timer = 99;
      return true;
    }
    return false;
  }

  /** Reasonable ground for an officer to run over: anywhere dry outside a wall. */
  private copWalk(x: number, z: number): boolean {
    return x > -554 && x < 596 && z > -226 && z < 526 && groundY(x, z) > WATER_Y + 0.3 && !this.world.grid.blocked(x, z, 0.4);
  }

  private copThink(a: Agent, dt: number, c: StepContext, px: number, pz: number, pd: number): void {
    a.fire = Math.max(0, a.fire - dt);
    const d = pd || 0.01;
    const eyeY = a.y + 1.5, tx = c.px, ty = c.py, tz = c.pz;
    const blocked = this.world.grid.ray({ x: a.x, y: eyeY, z: a.z }, (tx - a.x) / d, (ty - eyeY) / d, (tz - a.z) / d, d);
    const sees = blocked >= d - 0.6;
    const engage = 15 + c.wanted * 1.6;
    if (d <= engage && sees) {
      a.state = "aim";
      a.v = 0;
      a.yaw = dampAngle(a.yaw, Math.atan2(px, pz), 9, dt);
      if (a.fire <= 0) {
        a.fire = Math.max(0.42, 1.4 - c.wanted * 0.11) + this.rnd() * 0.35;
        this.copFire(a, c, d, ty);
      }
      return;
    }
    a.state = "chase";
    if (d <= 5.5) {
      a.v = 0;
      a.yaw = dampAngle(a.yaw, Math.atan2(px, pz), 8, dt);
      return;
    }
    // Run at the player, sliding around corners when a wall is in the way.
    const want = a.pace;
    let moved = false;
    for (const off of [0, 0.6, -0.6, 1.15, -1.15, 1.7, -1.7]) {
      const cs = Math.cos(off), sn = Math.sin(off);
      const ux = (px * cs - pz * sn) / d, uz = (px * sn + pz * cs) / d;
      const nx = a.x + ux * want * dt, nz = a.z + uz * want * dt;
      if (!this.copWalk(nx, nz)) continue;
      a.x = nx;
      a.z = nz;
      a.y = groundY(nx, nz);
      a.yaw = dampAngle(a.yaw, Math.atan2(ux, uz), 9, dt);
      a.node = -1;
      a.path.length = 0;
      a.crossing = false;
      moved = true;
      break;
    }
    a.v += clamp((moved ? want : 0) - a.v, -10 * dt, 8 * dt);
  }

  /** One shot from an officer: a trail and, if it lands, damage for the game to apply. */
  private copFire(a: Agent, c: StepContext, d: number, ty: number): void {
    const w = c.wanted;
    const lands = this.rnd() < clamp(0.7 - d * 0.024, 0.16, 0.72) + w * 0.015;
    const jitter = lands ? 0 : 1.6;
    this.events.push({
      type: "shoot",
      label: a.label,
      hp: 0,
      damage: lands ? Math.round(4 + w * 1.05 + this.rnd() * 2.5) : 0,
      x: a.x + Math.sin(a.yaw) * 0.5,
      y: a.y + 1.42,
      z: a.z + Math.cos(a.yaw) * 0.5,
      byPlayer: false,
      cop: true,
      tx: c.px + (this.rnd() - 0.5) * jitter,
      ty: ty + (lands ? 0 : (this.rnd() - 0.3) * 1.1),
      tz: c.pz + (this.rnd() - 0.5) * jitter,
    });
    a.talk = 4;
  }

  /** Called when the player is no longer wanted: the officers stand down and walk off. */
  standDown(): void {
    for (const a of this.agents) {
      if (!a.cop || DOWNED.has(a.state) || a.state === "flee") continue;
      a.cop = false;
      const dir = this.rnd() * Math.PI * 2;
      this.scare(a, Math.cos(dir), Math.sin(dir), this.rnd() * 0.5, 5 + this.rnd() * 3);
    }
  }

  /** A bullet from the player. Cops who survive are knocked out of the fight. */
  shoot(a: Agent, damage: number, nx: number, nz: number): void {
    if (a.hp <= 0 || a.state === "out") return;
    const wasCop = a.cop, lying = a.state === "down" || a.state === "up";
    a.hp = Math.max(0, a.hp - damage);
    a.hurt = 9;
    this.release(a);
    if (wasCop && a.hp > 0) {
      a.cop = false;
      a.label = "Wounded Officer";
    }
    a.home = "walk";
    if (FIXED.has(a.state)) a.role = "stroller";
    if (a.prop !== "none") a.prop = "none";
    a.node = -1;
    a.crossing = false;
    if (lying) {
      // Already on the ground: another hit either finishes it or keeps them there.
      if (a.hp <= 0) {
        a.state = "out";
        a.timer = 18;
        a.vx += nx * 1.2;
        a.vz += nz * 1.2;
      } else {
        a.state = "down";
        a.timer = Math.max(a.timer, wasCop ? 14 : 3.2);
      }
    } else {
      a.state = a.hp <= 0 ? "out" : "down";
      a.timer = a.hp <= 0 ? 18 : wasCop ? 14 : 2.2 + this.rnd() * 1.3;
      a.vx = nx * 2.4;
      a.vz = nz * 2.4;
      a.vy = wasCop ? 0.4 : 1.3;
      a.air = 0.02;
      a.tip = nx * Math.sin(a.yaw) + nz * Math.cos(a.yaw) > 0 ? Math.PI / 2 : -Math.PI / 2;
      a.lie = 0;
    }
    this.events.push({ type: a.hp <= 0 ? "out" : "hit", label: wasCop ? "Police Officer" : a.label, hp: a.hp, damage, x: a.x, y: a.y, z: a.z, byPlayer: true, cop: wasCop });
    if (a.hp > 0) this.say(a, wasCop ? "Officer hit" : "Shot", wasCop ? this.pick(["Officer down! Requesting backup!", "Shots fired! Man down!"]) : this.pick(HURT), "startled");
    let told = false;
    for (const b of this.agents) {
      if (b === a || b.cop || b.hp <= 0 || DOWNED.has(b.state) || b.state === "flee") continue;
      if (Math.hypot(b.x - a.x, b.z - a.z) > 16) continue;
      this.scare(b, b.x - a.x, b.z - a.z, 0.3 + this.rnd() * 0.8, 4 + this.rnd() * 3);
      if (!told) {
        told = true;
        this.say(b, "Witness", this.pick(WITNESS), "startled");
      }
    }
  }

  /* ================================================================ */
  /*  Used by the game                                                 */
  /* ================================================================ */

  greetTarget(x: number, z: number, reach: number): Agent | null {
    let best: Agent | null = null, bd = reach;
    for (const a of this.agents) {
      const d = Math.hypot(a.x - x, a.z - z);
      if (d < bd && !DOWNED.has(a.state) && a.state !== "flee") {
        best = a;
        bd = d;
      }
    }
    return best;
  }

  greet(a: Agent): void {
    a.wave = 2.4;
    a.talk = 6;
    if (a.state === "walk" || a.state === "jog" || a.state === "phone" || a.state === "look") {
      a.state = "greet";
      a.timer = 3.4;
    }
    this.say(a, this.doing(a), this.pick(LINES[a.role]), "chill");
  }

  /** The driver of a borrowed car climbs out and gets clear. */
  eject(x: number, z: number, dx: number, dz: number): void {
    if (this.world.grid.blocked(x, z, 0.4)) return;
    const a = this.make("commuter", "Driver", "walk", "none", x, z, Math.atan2(dx, dz));
    if (!a) return;
    this.scare(a, dx, dz, 0.5, 4);
    a.talk = 8;
    this.say(a, "Lost their car", this.pick(["Hey! That's my car!", "I'm still paying for that!", "Bring it back with fuel in it!"]), "startled");
  }

  horn(x: number, z: number): void {
    const a = this.greetTarget(x, z, 20);
    for (const b of this.agents) if (Math.hypot(b.x - x, b.z - z) < 7 && isRoadAt(b.x, b.z)) this.scare(b, b.x - x, b.z - z, 0.3, 2.5);
    if (a) this.say(a, "Reacting to the horn", this.pick(HORN), "hype");
  }

  crash(x: number, z: number): void {
    const a = this.greetTarget(x, z, 18);
    if (a && this.quiet <= 0) {
      this.quiet = 7;
      a.anchorYaw = Math.atan2(x - a.x, z - a.z);
      this.say(a, "Witness", this.pick(WITNESS), "startled");
    }
  }

  dialogue(): NpcDialogue | null {
    return this.lineTime > 0 ? this.line : null;
  }

  /** People on the carriageway, so traffic stops for them. */
  hazards(out: RoadHazard[]): void {
    for (const a of this.agents) if ((a.crossing && a.state !== "wait") || ((a.state === "flee" || DOWNED.has(a.state)) && isRoadAt(a.x, a.z))) out.push({ x: a.x, z: a.z, radius: 0.55 });
  }

  /* ================================================================ */
  /*  Drawing                                                          */
  /* ================================================================ */

  private pose(a: Agent, t: number): Pose {
    const p = _pose.reset(), s = a.seed, sway = Math.sin(t * 1.4 + s);
    const hold = (arm: number, elbow: number, out = 0.05): void => {
      p.arm[1] = arm;
      p.elbow[1] = elbow;
      p.armOut[1] = out;
    };
    const carry = (): void => {
      if (a.prop === "phone") {
        hold(0.55, 1.55);
        p.headPitch += 0.32;
      } else if (a.prop === "coffee") hold(0.35, 1.5, 0.1);
      else if (a.prop === "bag" || a.prop === "case") hold(p.arm[1] * 0.25, 0.12, 0.14);
      else if (a.prop === "camera") hold(0.5, 1.6, -0.1);
    };
    p.headYaw = a.head;
    switch (a.state) {
      case "walk":
        stride(p, a.phase, 0.04, Math.min(1, a.v / 0.9));
        p.headYaw += a.head;
        carry();
        return p;
      case "jog":
        stride(p, a.phase, 0.62, Math.min(1, a.v / 1.4));
        p.headYaw += a.head;
        return p;
      case "chase":
        stride(p, a.phase, 0.68, Math.min(1, a.v / 1.6));
        hold(1.2, 0.32, -0.06);
        p.arm[0] = 1.05;
        p.elbow[0] = 0.7;
        p.armOut[0] = -0.35;
        p.headYaw += a.head;
        return p;
      case "aim": {
        const k = clamp(a.fire > 0 ? 0 : Math.sin(t * 6 + s) * 0.5 + 0.5, 0, 1);
        p.arm[0] = p.arm[1] = 1.36 - 0.04 * k;
        p.armOut[0] = -0.28;
        p.armOut[1] = -0.08;
        p.elbow[0] = p.elbow[1] = 0.22 + 0.06 * k;
        p.spineYaw = 0.12;
        p.knee[0] = 0.16;
        p.knee[1] = 0.22;
        p.hip[0] = 0.12;
        p.hip[1] = 0.16;
        p.hipOut[0] = 0.16;
        p.hipOut[1] = 0.12;
        return p.plant();
      }
      case "flee":
        if (a.react > 0) {
          p.arm[0] = p.arm[1] = 1.1;
          p.elbow[0] = p.elbow[1] = 1.7;
          p.spinePitch = -0.12;
          return p.plant();
        }
        stride(p, a.phase, 0.8, Math.min(1, a.v / 1.4));
        p.armOut[0] = p.armOut[1] = 0.3;
        return p;
      case "photo":
        p.arm[0] = p.arm[1] = 1.0;
        p.elbow[0] = p.elbow[1] = 1.55;
        p.armOut[0] = p.armOut[1] = -0.22;
        p.headYaw = 0;
        return p.plant();
      case "chat":
      case "greet":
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

  draw(camera: THREE.PerspectiveCamera, time: number): void {
    const c = this.crowd;
    c.begin(camera);
    for (const a of this.agents) {
      const shown = c.draw(a.look, a.x, a.y, a.z, a.yaw, this.pose(a, time), a.prop, a.lie, a.air, a.seed);
      if (!shown) continue;
      if (a.hurt > 0 && (a.hp > 0 || a.hurt > 5.5)) c.health(a.hp / 100);
      if (a.prop === "boombox" && a.state === "dance") {
        const k = a.anchorYaw + 2.2;
        c.prop("boombox", _v.set(a.x + Math.sin(k) * 1.2, a.y + 0.16, a.z + Math.cos(k) * 1.2), _q.setFromAxisAngle(UP, a.anchorYaw), a.seed);
      } else if (a.prop === "mat" && a.state === "workout") c.prop("mat", _v.set(a.x, a.y + 0.015, a.z), _q.setFromAxisAngle(UP, a.anchorYaw), a.seed);
    }
    c.end();
  }
}

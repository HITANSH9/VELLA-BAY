import { HIGHWAY, HIGHWAY_EXITS, HIGHWAY_LANE, JUNCTIONS, MEDIAN, SEGMENTS, SKYLINE, type Junction, type RoadPath } from "./layout";
import { clamp, mulberry32 } from "./terrain";
import type { RouteEdge, RouteNode } from "./routing";
import { lightFor, type Axis } from "./signals";
import * as THREE from "three";
import { Vehicle, randomCar, type CarType, type Fleet } from "./vehicles";

/**
 * Traffic simulation on a hand-built road graph.
 *
 * - City streets, the highway round town and the roads that join them.
 * - Cars follow the right-hand lane, keep gaps, obey the traffic lights, yield to
 *   people, and share junctions only when their paths cannot cross.
 * - The player can borrow any of these cars; the system tops the density back
 *   up out of sight afterwards.
 */

export type EdgeKind = "city" | "ring" | "connector";

export interface TrafficNode {
  id: number;
  x: number;
  z: number;
  radius: number;
  ring: boolean;
  edges: number[];
  /** Grid position for the traffic lights, −1 when the junction has none. */
  ix: number;
  iz: number;
  /** Cars currently allowed into the junction. */
  users: TrafficCar[];
}

export interface TrafficEdge {
  id: number;
  a: number;
  b: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Direction where it starts and where it ends; the same unless the road bends. */
  dx: number;
  dz: number;
  ex: number;
  ez: number;
  /** A road that bends: where on it this one starts, and which way it runs. */
  path?: RoadPath;
  from: number;
  way: 1 | -1;
  /** Kerb to middle, and how much of that is the planted strip. */
  half: number;
  strip: number;
  len: number;
  lane: number;
  speed: number;
  kind: EdgeKind;
  rev: number;
  sMin: number;
  sMax: number;
  mx: number;
  mz: number;
}

/** Middle of the road `s` metres along an edge, and its direction there. */
export function along(e: TrafficEdge, s: number): { x: number; z: number; dx: number; dz: number } {
  if (!e.path) return { x: e.x0 + e.dx * s, z: e.z0 + e.dz * s, dx: e.dx, dz: e.dz };
  const p = e.path.at(clamp(e.from + e.way * s, 0, e.path.length));
  return { x: p.x, z: p.z, dx: p.dx * e.way, dz: p.dz * e.way };
}
const axisOf = (e: TrafficEdge): Axis => (Math.abs(e.ez) > 0.5 ? "ns" : "ew");

export interface RoadHazard {
  x: number;
  z: number;
  /** Radius of a person; cars give their real outline below instead. */
  radius: number;
  /** Half length, half width and heading, for cars. */
  hl?: number;
  hw?: number;
  yaw?: number;
  /** Metres per second, so a moving car is followed instead of overtaken. */
  speed?: number;
  /** Somebody is at the wheel, so it may just be queueing. */
  driven?: boolean;
  /** The player, on foot or driving. */
  player?: boolean;
}

/** A driver on the horn, or standing on the brakes. */
export interface Honk {
  x: number;
  z: number;
  yaw: number;
  type: CarType;
  style: "tap" | "double" | "long" | "angry" | "skid";
  /** Fixed per car, so each has its own note. */
  seed: number;
}

interface Sighting {
  /** Free road between the front bumper and the obstacle. */
  gap: number;
  h: RoadHazard;
}

interface TurnCurve {
  p0: { x: number; z: number };
  p1: { x: number; z: number };
  p2: { x: number; z: number };
  p3: { x: number; z: number };
  length: number;
  dist: number;
  next: TrafficEdge;
  speedCap: number;
}

/** Loud paint for the cars that race the player. */
const RACER_PAINTS = ["#c22e3e", "#2456c8", "#e08a1e", "#1e9e5a", "#7a3ec9", "#d6336c"];

export class TrafficCar {
  vehicle: Vehicle;
  edge: TrafficEdge;
  s: number;
  speed: number;
  desiredFactor: number;
  state: "edge" | "turn" = "edge";
  reserved = false;
  reserveTimer = 0;
  waitTimer = 0;
  plannedNext: TrafficEdge | null = null;
  turn: TurnCurve | null = null;
  yaw: number;
  /** True while the brake lights should be on. */
  slowing = false;
  /** Sideways shift out of the lane (metres, positive = right) and where it is heading. */
  off = 0;
  offTo = 0;
  /** Seconds spent standing behind something that is in the way. */
  stuck = 0;
  /** Metres still to back up, to make room for pulling out. */
  back = 0;
  think = Math.random() * 0.4;
  /** Seconds without moving, whatever the reason. */
  idle = 0;
  /** A police car working the wanted level, not a commuter. */
  pursuer = false;
  /** Seconds since this pursuer was wrecked, for the tow-away. */
  wreckT = 0;
  /** Seconds spent still far from the chase: something has gone wrong. */
  huntT = 0;
  /** Seconds queued behind somebody, when a pursuer starts looking for a way past. */
  pullT = 0;
  /** Street-race mode: running a course instead of the graph. */
  racer = false;
  racerPath: RoadPath | null = null;
  racerS = 0;
  racerDone = false;
  /** Top speed the race director allows this car, m/s. */
  racerTop = 30;
  /** Sideways offset from the course centre line (right positive), its target, and its grid slot. */
  racerLat = 0;
  racerLatTo = 0;
  racerSlot = 0;
  /** Seconds held up while racing, when the way past opens up a little. */
  racerStuckT = 0;
  /** Latched once held too long: creep past instead of losing the race to a jam. */
  racerCreep = false;
  /** The roof lightbar's two lenses, flashed alternately while hunting. */
  barMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null = null;
  /** Seconds before they notice the light has gone green. NaN until they have stopped at a red one. */
  doze = Number.NaN;
  /** Has come to a halt at the stop sign on this road. */
  halted = false;
  /** The car in front in this lane, and the gap to it. */
  lead: TrafficCar | null = null;
  leadGap = Infinity;
  /** What is in the way right now, if it is not ordinary traffic. */
  block: { h: RoadHazard; gap: number } | null = null;
  /** 0 = saint, 1 = short fuse. */
  readonly temper = Math.random();
  readonly seed = Math.floor(Math.random() * 997);
  /** Seconds held up for no good reason, and until the horn may be used again. */
  irk = 0;
  honkT = 0;
  /** Honks given over the present hold-up. */
  honked = 0;

  constructor(vehicle: Vehicle, edge: TrafficEdge, s: number, desiredFactor: number) {
    this.vehicle = vehicle;
    this.edge = edge;
    this.s = s;
    this.speed = 6 + Math.random() * 5;
    this.desiredFactor = desiredFactor;
    const d = along(edge, s);
    this.yaw = Math.atan2(d.dx, d.dz);
    this.vehicle.role = "traffic";
    // A few drive with their lights on in the daytime. Taken off the car's own number rather
    // than the city's dice, so who is on the road never shifts what gets built afterwards.
    this.vehicle.heads = vehicle.shirt % 9 < 2;
    this.vehicle.place(this.px(), this.pz(), this.yaw, 0);
    this.vehicle.speed = this.speed;
  }

  /** Middle of the car's lane, `ahead` metres further on. */
  lane(ahead = 0): { x: number; z: number; dx: number; dz: number } {
    const p = along(this.edge, this.s + ahead), l = this.edge.lane;
    return { x: p.x - p.dz * l, z: p.z + p.dx * l, dx: p.dx, dz: p.dz };
  }

  px(): number {
    return this.lane().x;
  }

  pz(): number {
    return this.lane().z;
  }
}

/** Free road left in front of a car that is stopped behind another vehicle, or a person. */
const CAR_GAP = 4.4;
const FOOT_GAP = 1.5;
/** Patience before driving round something: an empty car, a car with a driver, a person. */
const PATIENCE = { car: 3, driven: 6.5, person: 4.5 } as const;
/** Sideways metres per metre forward while pulling out, and while drifting back in. */
const PULL_OUT = 0.72;
const PULL_IN = 0.34;
/** Clearance kept beside an obstacle. */
const SIDE_ROOM = 0.42;

/** Distance from the edge of a junction at which a waiting car stands behind the line; and from the middle of the highway. */
const STOP_CITY = 8.9;
const STOP_RING = 16;

interface Network {
  nodes: TrafficNode[];
  edges: TrafficEdge[];
  /** The same roads as short straight pieces, for the route on the map. */
  roads: { nodes: RouteNode[]; edges: RouteEdge[] };
}

function buildNetwork(): Network {
  const nodes: TrafficNode[] = [], edges: TrafficEdge[] = [];
  const ids = new Map<Junction, number>();
  const node = (x: number, z: number, radius: number, ring: boolean, ix = -1, iz = -1): number => nodes.push({ id: nodes.length, x, z, radius, ring, edges: [], ix, iz, users: [] }) - 1;
  for (const j of JUNCTIONS) ids.set(j, node(j.x, j.z, STOP_CITY + Math.max(j.hx, j.hz), false, j.arms > 2 ? j.ix : -1, j.iz));

  /** Both directions of one road. `ra` and `rb` are the distances from the two nodes to the stop lines. */
  const addPair = (a: number, b: number, ra: number, rb: number, half: number, lane: number, speed: number, kind: EdgeKind, bend?: { path: RoadPath; from: number; to: number }): void => {
    const na = nodes[a], nb = nodes[b], len = bend ? bend.to - bend.from : Math.hypot(nb.x - na.x, nb.z - na.z);
    const make = (p: TrafficNode, q: TrafficNode, r0: number, r1: number, way: 1 | -1): TrafficEdge => {
      const e: TrafficEdge = {
        id: edges.length, rev: edges.length + way, a: p.id, b: q.id, x0: p.x, z0: p.z, x1: q.x, z1: q.z,
        dx: (q.x - p.x) / len, dz: (q.z - p.z) / len, ex: 0, ez: 0, from: 0, way, half, strip: half === 10 ? MEDIAN : 0,
        len, lane, speed, kind, sMin: r0, sMax: len - r1, mx: (p.x + q.x) / 2, mz: (p.z + q.z) / 2,
      };
      if (bend) {
        e.path = bend.path;
        e.from = way > 0 ? bend.from : bend.to;
        const m = along(e, len / 2);
        e.mx = m.x;
        e.mz = m.z;
      }
      const s0 = along(e, r0), s1 = along(e, len - r1);
      [e.dx, e.dz, e.ex, e.ez] = [s0.dx, s0.dz, s1.dx, s1.dz];
      return e;
    };
    edges.push(make(na, nb, ra, rb, 1));
    edges.push(make(nb, na, rb, ra, -1));
    na.edges.push(edges.length - 2);
    nb.edges.push(edges.length - 1);
  };

  for (const s of SEGMENTS) {
    const stop = (j: Junction): number => STOP_CITY + (s.ns ? j.hz : j.hx);
    addPair(ids.get(s.a) as number, ids.get(s.b) as number, stop(s.a), stop(s.b), s.half, s.wide ? 3.6 : 2, s.wide ? 15.5 : 13.2, "city");
  }
  // The highway starts and ends on Ocean Drive, and meets eight city streets on the way.
  const first = JUNCTIONS.find((j) => j.ix === 0 && j.iz === 0) as Junction, last = JUNCTIONS.find((j) => j.ix === 0 && j.iz === 7) as Junction;
  const stops = [
    { id: ids.get(first) as number, s: 0, r: STOP_CITY + first.hz },
    ...[...HIGHWAY_EXITS].sort((p, q) => p.s - q.s).map((e) => {
      const id = node(e.x, e.z, STOP_RING, true);
      addPair(ids.get(e.from) as number, id, STOP_CITY + (e.dir === "e" ? e.from.hx : e.from.hz), STOP_RING, e.half, e.half > 8 ? 3.6 : 2, 15, "connector");
      return { id, s: e.s, r: STOP_RING };
    }),
    { id: ids.get(last) as number, s: HIGHWAY.length, r: STOP_CITY + last.hz },
  ];
  for (let i = 1; i < stops.length; i++) addPair(stops[i - 1].id, stops[i].id, stops[i - 1].r, stops[i].r, HIGHWAY.half, HIGHWAY_LANE, 19.5, "ring", { path: HIGHWAY, from: stops[i - 1].s, to: stops[i].s });

  const roads: Network["roads"] = { nodes: nodes.map((n) => ({ x: n.x, z: n.z })), edges: [] };
  const join = (a: number, b: number): void => {
    const p = roads.nodes[a], q = roads.nodes[b], len = Math.hypot(p.x - q.x, p.z - q.z);
    roads.edges.push({ a, b, x0: p.x, z0: p.z, x1: q.x, z1: q.z, len }, { a: b, b: a, x0: q.x, z0: q.z, x1: p.x, z1: p.z, len });
  };
  /** Chops a bending road into straight pieces between two nodes. */
  const chop = (path: RoadPath, from: number, to: number, a: number, b: number): void => {
    const n = Math.max(1, Math.round((to - from) / 24));
    let at = a;
    for (let k = 1; k <= n; k++) {
      const p = path.at(from + ((to - from) * k) / n), id = k === n && b >= 0 ? b : roads.nodes.push({ x: p.x, z: p.z }) - 1;
      join(at, id);
      at = id;
    }
  };
  const turnOff = HIGHWAY.near(SKYLINE.pts[0].x, SKYLINE.pts[0].z)?.s ?? 0;
  for (const e of edges) {
    if (e.way < 0) continue;
    if (!e.path) join(e.a, e.b);
    else if (turnOff > e.from && turnOff < e.from + e.len) {
      const fork = roads.nodes.push({ x: SKYLINE.pts[0].x, z: SKYLINE.pts[0].z }) - 1;
      chop(e.path, e.from, turnOff, e.a, fork);
      chop(e.path, turnOff, e.from + e.len, fork, e.b);
      chop(SKYLINE, 0, SKYLINE.length, fork, -1);
    } else chop(e.path, e.from, e.from + e.len, e.a, e.b);
  }
  return { nodes, edges, roads };
}

const MAX_CARS = 74;

const size = (c: TrafficCar): { hl: number; hw: number } => ({ hl: c.vehicle.spec.length / 2, hw: c.vehicle.spec.width / 2 });
/** Distance between two cars' centres at which their bumpers touch. */
const halves = (a: TrafficCar, b: TrafficCar): number => (a.vehicle.spec.length + b.vehicle.spec.length) / 2;

const PURSUIT_BAR_GEO = new THREE.BoxGeometry(0.62, 0.16, 0.3);

export class TrafficSystem {
  readonly nodes: TrafficNode[];
  readonly edges: TrafficEdge[];
  readonly roads: Network["roads"];
  readonly cars: TrafficCar[] = [];
  /** Retired vehicles waiting for their next spawn (object pooling). */
  private readonly vehiclePool: Vehicle[] = [];

  /** A pooled vehicle of the right model, repainted; fresh only when the pool is dry. */
  private acquireVehicle(model: Vehicle["model"], color: string): Vehicle {
    for (let i = this.vehiclePool.length - 1; i >= 0; i--) {
      if (this.vehiclePool[i].model === model) {
        const v = this.vehiclePool.splice(i, 1)[0];
        v.color = color;
        v.resetForPool();
        return v;
      }
    }
    return new Vehicle(model, color);
  }

  /** Retire a vehicle for good and park it in the pool for the next spawn. */
  releaseVehicle(v: Vehicle): void {
    this.fleet.remove(v);
    v.resetForPool();
    if (this.vehiclePool.length < 140 && !this.vehiclePool.includes(v)) this.vehiclePool.push(v);
  }
  /** Where the chase leads (the player's car), set by the game each frame. */
  pursuePoint: { x: number; z: number } | null = null;
  /** How fast pursuers mean to go, m/s, set by the game each frame. */
  pursueSpeed = 0;
  private rng: () => number;
  private readonly fleet: Fleet;
  private targetCount = 62;
  private topUpTimer = 2.5;
  private readonly cityEdgeIds: number[];
  private spawnAvoid: { x: number; z: number; r: number } | null = null;
  private hazards: readonly RoadHazard[] = [];
  /** Horns and brakes since the last time somebody listened. */
  readonly honks: Honk[] = [];
  /** Drivers rarely honk in the very same instant. */
  private hush = 0;
  private ear = { x: 0, z: 0 };

  constructor(fleet: Fleet, seed = (Date.now() ^ 0x51f3a2) >>> 0) {
    this.fleet = fleet;
    this.rng = mulberry32(seed);
    const net = buildNetwork();
    this.nodes = net.nodes;
    this.edges = net.edges;
    this.roads = net.roads;
    this.cityEdgeIds = this.edges
      .filter((e) => e.kind !== "connector")
      .map((e) => e.id);
  }

  get edgeCount(): number {
    return this.edges.length;
  }

  private isMouthBlocked(next: TrafficEdge, ignore: TrafficCar): boolean {
    for (const other of this.cars) {
      if (other === ignore) continue;
      if (other.state === "edge" && other.edge === next && other.s < next.sMin + 8.5) {
        return true;
      }
      // Someone is on our side of that road, driving round an obstacle.
      if (other.state === "edge" && other.edge.id === next.rev && (other.off < -1 || other.offTo < -1) && next.len - other.s < next.sMin + 34) return true;
    }
    return false;
  }

  private chooseNext(edge: TrafficEdge, requester?: TrafficCar, requireClear = false): TrafficEdge | null {
    const node = this.nodes[edge.b];
    let options = node.edges.filter((id) => id !== edge.rev);
    if (options.length === 0) options = [edge.rev];
    if (requester?.pursuer && this.pursuePoint) {
      let best: TrafficEdge | null = null, bd = Infinity;
      for (const id of options) {
        const n = this.nodes[this.edges[id].b];
        const d = (n.x - this.pursuePoint.x) ** 2 + (n.z - this.pursuePoint.z) ** 2;
        if (d < bd) { bd = d; best = this.edges[id]; }
      }
      if (best) return best;
    }
    if (requireClear && requester) {
      options = options.filter((id) => !this.isMouthBlocked(this.edges[id], requester));
      if (options.length === 0) return null;
    }
    let total = 0;
    const weights = options.map((id) => {
      const ne = this.edges[id];
      const clearBonus = requester && !this.isMouthBlocked(ne, requester) ? 1.0 : 0.25;
      const w = (ne.kind === "ring" ? 1.45 : ne.kind === "connector" ? 0.6 : 1.0) * clearBonus;
      total += w;
      return w;
    });
    let roll = this.rng() * total;
    for (let i = 0; i < options.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return this.edges[options[i]];
    }
    return this.edges[options[options.length - 1]];
  }

  private laneGapFree(edge: TrafficEdge, s: number, spacing = 12): boolean {
    for (const c of this.cars) {
      if (c.edge !== edge) continue;
      if (Math.abs(c.s - s) < spacing) return false;
    }
    return true;
  }

  private spawnOnEdge(edge: TrafficEdge, forcedS?: number): TrafficCar | null {
    if (this.cars.length >= MAX_CARS) return null;
    const usable = edge.sMax - edge.sMin;
    if (usable < 14) return null;
    let s = 0;
    let ok = false;
    if (forcedS !== undefined) {
      const clamped = clamp(forcedS, edge.sMin + 4, edge.sMax - 5);
      if (this.laneGapFree(edge, clamped, 12)) {
        s = clamped;
        ok = true;
      }
    } else {
      for (let attempt = 0; attempt < 6; attempt++) {
        s = edge.sMin + 5 + this.rng() * Math.max(1, usable - 12);
        if (this.laneGapFree(edge, s, 12)) {
          ok = true;
          break;
        }
      }
    }
    if (!ok) return null;

    const mid = along(edge, s), px = mid.x - mid.dz * edge.lane, pz = mid.z + mid.dx * edge.lane;
    if (this.spawnAvoid) {
      const adx = px - this.spawnAvoid.x;
      const adz = pz - this.spawnAvoid.z;
      if (adx * adx + adz * adz < this.spawnAvoid.r * this.spawnAvoid.r) return null;
    }
    for (const c of [...this.cars.map((q) => q.vehicle), ...this.hazards]) {
      const dx = c.x - px;
      const dz = c.z - pz;
      if (dx * dx + dz * dz < 49) return null;
      // Room to stop for whatever lies in the lane ahead, and to pull round it.
      if (dx * dx + dz * dz < 700 && Math.abs(dx * mid.dz - dz * mid.dx) < 3) return null;
    }

    const { model, color } = randomCar(this.rng);
    const vehicle = this.acquireVehicle(model, color);
    vehicle.role = "traffic";
    const car = new TrafficCar(vehicle, edge, s, 0.84 + this.rng() * 0.16);
    car.speed = Math.min(edge.speed * 0.72, 8 + this.rng() * 5);
    vehicle.place(px, pz, car.yaw, 0);
    vehicle.speed = car.speed;
    this.fleet.add(vehicle);
    this.cars.push(car);
    return car;
  }

  /**
   * Seed the map with active traffic, ensuring immediate two-way flow along
   * Ocean Drive and Downtown so cars are cruising past from frame one.
   */
  /** How many cars the city keeps on the road (fewer after dark, set from the light). */
  setTrafficCount(n: number): void {
    this.targetCount = Math.max(16, Math.min(80, Math.round(n)));
  }

  spawnInitial(count = 62, focus?: { x: number; z: number }): void {
    this.targetCount = count;
    // Small safety bubble just around the player's parked car.
    this.spawnAvoid = focus ? { x: focus.x, z: focus.z, r: 11 } : null;

    // Seed visible Ocean Drive & Downtown edges first so the opening scene is lively.
    for (const e of this.edges) {
      if (this.cars.length >= 10) break;
      if (focus && e.kind === "city" && Math.hypot(e.mx - focus.x, e.mz - focus.z) < 170) this.spawnOnEdge(e);
    }

    let guard = 0;
    while (this.cars.length < count && guard < count * 32) {
      guard++;
      let edge: TrafficEdge | null = null;
      if (focus && this.rng() < 0.48) {
        const pools: TrafficEdge[] = [];
        for (const e of this.edges) {
          if (e.kind === "ring") continue;
          if (Math.hypot(e.mx - focus.x, e.mz - focus.z) < 320) pools.push(e);
        }
        if (pools.length > 0) edge = pools[Math.floor(this.rng() * pools.length)];
      }
      if (!edge) {
        for (let tries = 0; tries < 8; tries++) {
          const candidate = this.edges[Math.floor(this.rng() * this.edges.length)];
          if (candidate.sMax - candidate.sMin > 18) {
            edge = candidate;
            break;
          }
        }
      }
      if (!edge) continue;
      this.spawnOnEdge(edge);
    }
    this.spawnAvoid = null;
  }

  private topUp(avoid: { x: number; z: number }): void {
    if (this.cars.length >= this.targetCount) return;
    for (let attempt = 0; attempt < 24; attempt++) {
      const id = this.cityEdgeIds[Math.floor(this.rng() * this.cityEdgeIds.length)];
      const e = this.edges[id];
      const d = Math.hypot(e.mx - avoid.x, e.mz - avoid.z);
      if (d < 175) continue;
      this.spawnOnEdge(e);
      if (this.cars.length >= this.targetCount) break;
    }
  }

  /** Set by the game: can the player see this place? */
  watched: ((x: number, z: number) => boolean) | null = null;
  private moveTimer = 0;

  /** Traffic lives where the player is: a car far away and out of sight turns up a few streets off instead. */
  private follow(at: { x: number; z: number }): void {
    const far = (v: { x: number; z: number }): number => Math.hypot(v.x - at.x, v.z - at.z), unseen = (x: number, z: number, d: number): boolean => d > 520 || !this.watched?.(x, z);
    let close = 0, pick: TrafficCar | null = null, best = 300;
    for (const c of this.cars) {
      const d = far(c.vehicle);
      if (d < 250) close++;
      else if (d > best && c.state === "edge" && !c.reserved && !c.pursuer && !c.racer && unseen(c.vehicle.x, c.vehicle.z, d)) { best = d; pick = c; }
    }
    if (!pick) return;
    // After dark the city runs a skeleton service: surplus cars quietly leave the road.
    if (this.cars.length > this.targetCount) {
      this.releaseVehicle(this.detach(pick));
      return;
    }
    if (close >= 44) return;
    for (let k = 0; k < 12; k++) {
      const e = this.edges[this.cityEdgeIds[Math.floor(this.rng() * this.cityEdgeIds.length)]], d = far({ x: e.mx, z: e.mz });
      if (d < 110 || d > 240 || !unseen(e.mx, e.mz, d) || !unseen(e.mx - e.ex * 30, e.mz - e.ez * 30, d) || !unseen(e.mx + e.ex * 30, e.mz + e.ez * 30, d)) continue;
      // Not more than a queue's worth in one street.
      if (this.cars.filter((c) => c.edge === e).length >= 2) continue;
      if (!this.spawnOnEdge(e)) continue;
      this.releaseVehicle(this.detach(pick));
      return;
    }
  }

  /**
   * A police Crown Vic put on the road nearest a point, already rolling and
   * already looking for the chase. Returns null when the lane is busy there;
   * the game asks again a moment later.
   */
  spawnPursuer(x: number, z: number): TrafficCar | null {
    let bestEdge: TrafficEdge | null = null, bestS = 0, bd = Infinity;
    for (const e of this.edges) {
      if (e.sMax - e.sMin < 16) continue;
      const dx = e.x1 - e.x0, dz = e.z1 - e.z0, l2 = dx * dx + dz * dz || 1;
      const t = Math.min(1, Math.max(0, ((x - e.x0) * dx + (z - e.z0) * dz) / l2));
      const px = e.x0 + dx * t, pz = e.z0 + dz * t;
      const d2 = (px - x) ** 2 + (pz - z) ** 2;
      if (d2 < bd) { bd = d2; bestEdge = e; bestS = e.sMin + t * (e.sMax - e.sMin); }
    }
    if (!bestEdge) return null;
    // Never spawn at the very end of the road: a car there can neither stop
    // short of the junction nor roll into the turn that follows it.
    bestS = Math.min(bestEdge.sMax - 8, Math.max(bestEdge.sMin + 6, bestS));
    if (!this.laneGapFree(bestEdge, bestS, 14)) return null;
    const mid = along(bestEdge, bestS);
    const px = mid.x - mid.dz * bestEdge.lane, pz = mid.z + mid.dx * bestEdge.lane;
    if (this.watched?.(px, pz)) return null;
    const vehicle = this.acquireVehicle("crownvic", "#e9e6df");
    const car = new TrafficCar(vehicle, bestEdge, bestS, 2.2);
    car.pursuer = true;
    // A roof lightbar: two lenses that strobe red and blue while hunting.
    const red = new THREE.MeshBasicMaterial({ toneMapped: false });
    const blue = new THREE.MeshBasicMaterial({ toneMapped: false });
    red.color.setRGB(0.35, 0.05, 0.04);
    blue.color.setRGB(0.04, 0.06, 0.35);
    car.barMats = [red, blue];
    const bar = new THREE.Group();
    const mkLens = (x: number, m: THREE.MeshBasicMaterial): THREE.Mesh => {
      const mesh = new THREE.Mesh(PURSUIT_BAR_GEO, m);
      mesh.position.set(x, vehicle.spec.height + 0.09, 0.1);
      return mesh;
    };
    bar.add(mkLens(-0.34, red), mkLens(0.34, blue));
    vehicle.heads = true;
    car.speed = 13;
    vehicle.speed = 13;
    this.fleet.add(vehicle);
    this.fleet.personalise(vehicle);
    if (vehicle.own) vehicle.own.group.add(bar);
    this.cars.push(car);
    return car;
  }

  /** Tow a pursuer away: out of the simulation, lightbar materials disposed. */
  retirePursuer(car: TrafficCar): Vehicle {
    if (car.barMats) {
      car.barMats[0].dispose();
      car.barMats[1].dispose();
      car.barMats = null;
    }
    return this.detach(car);
  }

  /**
   * A traffic car standing by to race: repainted loud, graph duties released.
   * The caller puts it on the course with `placeOnPath`. Stays out of sight of
   * the player until then, so nobody watches a car change colour.
   */
  spawnRacer(x: number, z: number, awayX: number, awayZ: number): TrafficCar | null {
    let best: TrafficCar | null = null, bd = Infinity;
    for (const c of this.cars) {
      if (c.pursuer || c.racer || c.block || c.state !== "edge" || c.vehicle.wrecked) continue;
      if (Math.hypot(c.vehicle.x - awayX, c.vehicle.z - awayZ) < 90) continue;
      const d = Math.hypot(c.vehicle.x - x, c.vehicle.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    if (!best) return null;
    this.releaseReservation(best);
    best.turn = null;
    best.plannedNext = null;
    best.state = "edge";
    best.doze = Number.NaN;
    best.off = 0;
    best.offTo = 0;
    const paint = RACER_PAINTS[(Math.random() * RACER_PAINTS.length) | 0];
    best.vehicle.color = paint;
    if (best.vehicle.own) (best.vehicle.own.body.material as THREE.MeshStandardMaterial).color.set(paint);
    return best;
  }

  /** Put a car on a race course at `s` metres and `lat` metres right of the centre line, at a standstill. */
  placeOnPath(car: TrafficCar, path: RoadPath, s: number, lat: number): void {
    car.racer = true;
    car.racerPath = path;
    car.racerS = s;
    car.racerDone = false;
    car.racerLat = lat;
    car.racerLatTo = lat;
    car.racerSlot = lat;
    car.speed = 0;
    car.idle = 0;
    car.racerStuckT = 0;
    car.racerCreep = false;
    const at = path.at(Math.min(path.length, s)); // negative s extrapolates behind the line
    const v = car.vehicle;
    v.x = at.x - at.dz * lat;
    v.z = at.z + at.dx * lat;
    v.y = at.y;
    v.yaw = Math.atan2(at.dx, at.dz);
    car.yaw = v.yaw;
    v.pitch = 0;
    v.roll = 0;
    v.speed = 0;
    v.signal = 0;
    v.braking = true;
    this.syncEdge(car);
  }

  /** Hand a racing car back to ordinary traffic duty. */
  endRacer(car: TrafficCar): void {
    car.racer = false;
    car.racerPath = null;
    car.racerDone = false;
    car.racerS = 0;
    car.racerLat = 0;
    car.racerLatTo = 0;
    car.racerSlot = 0;
    car.racerStuckT = 0;
    car.racerCreep = false;
    car.off = 0;
    car.offTo = 0;
    car.doze = Number.NaN;
    car.halted = false;
    car.state = "edge";
    car.turn = null;
    car.plannedNext = null;
    this.releaseReservation(car);
    car.speed = Math.max(car.speed, 4);
    this.syncEdge(car);
  }

  /** Keep a racing car's graph position honest, so ordinary drivers see it coming. */
  private syncEdge(car: TrafficCar): void {
    const v = car.vehicle;
    let best: TrafficEdge | null = null, bd = Infinity, bs = 0;
    for (const e of this.edges) {
      const dx = e.x1 - e.x0, dz = e.z1 - e.z0, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((v.x - e.x0) * dx + (v.z - e.z0) * dz) / l2, 0, 1);
      const px = e.x0 + dx * t - v.x, pz = e.z0 + dz * t - v.z;
      const d2 = px * px + pz * pz;
      if (d2 < bd) { bd = d2; best = e; bs = e.sMin + t * (e.sMax - e.sMin); }
    }
    if (best) {
      car.edge = best;
      car.s = bs;
    }
  }

  /** Remove a car from simulation control but keep its visual group alive. */
  detach(car: TrafficCar): Vehicle {
    this.releaseReservation(car);
    car.state = "edge";
    car.turn = null;
    car.plannedNext = null;
    const idx = this.cars.indexOf(car);
    if (idx >= 0) this.cars.splice(idx, 1);
    return car.vehicle;
  }

  private releaseReservation(car: TrafficCar): void {
    const node = this.nodes[car.edge.b];
    node.users = node.users.filter((u) => u !== car);
    car.reserved = false;
    car.reserveTimer = 0;
    car.plannedNext = null;
  }

  private littered(node: TrafficNode): boolean {
    return this.hazards.some((h) => (h.speed ?? 0) < 0.8 && Math.abs(h.x - node.x) < node.radius + 4 && Math.abs(h.z - node.z) < node.radius + 4);
  }

  /** Green light, and nobody inside whose path we would cut across. */
  private mayEnter(car: TrafficCar, node: TrafficNode, next: TrafficEdge, toLine: number): boolean {
    const e = car.edge, axis = axisOf(e);
    if (node.ix >= 0 && !car.pursuer) {
      const light = lightFor(node.ix, node.iz, axis);
      if (light === "red" || (light === "amber" && toLine > car.speed * 0.8 + 1)) return false;
    }
    // Something is lying in the junction: drivers go through one at a time.
    if (node.users.length > 0 && this.littered(node)) return false;
    const left = (f: TrafficEdge, t: TrafficEdge): boolean => t.dx * f.ez - t.dz * f.ex > 0.5;
    return node.users.every((u) => {
      const to = u.turn ? u.turn.next : u.plannedNext;
      return to !== null && to !== next && Math.abs(u.edge.ex * e.ez - u.edge.ez * e.ex) < 0.3 && !left(e, next) && !left(u.edge, to);
    });
  }

  /** `hazards` holds everything on the road that this system does not drive itself, the player included. */
  update(dt: number, avoid: { x: number; z: number }, hazards: readonly RoadHazard[] = []): void {
    this.hazards = hazards;
    this.topUpTimer -= dt;
    if (this.topUpTimer <= 0) {
      this.topUpTimer = 3.0;
      this.topUp(avoid);
    }
    this.moveTimer -= dt;
    if (this.moveTimer <= 0) {
      this.moveTimer = 0.6;
      this.follow(avoid);
    }

    this.hush -= dt;
    this.ear = avoid;
    for (const car of this.cars) {
      const was = car.speed;
      car.block = null;
      const near = hazards.filter((h) => Math.abs(h.x - car.vehicle.x) < 38 && Math.abs(h.z - car.vehicle.z) < 38);
      if (car.racer) this.updateRacer(car, dt, near);
      else if (car.state === "edge") this.updateOnEdge(car, dt, near);
      else this.updateTurn(car, dt, near);
      const v = car.vehicle;
      v.pitch = v.roll = v.y = 0;
      v.spin += (car.speed / v.spec.wheelR) * dt;
      v.braking = car.slowing;
      v.signal = this.signalFor(car);
      car.idle = car.speed < 0.3 && car.back <= 0 ? car.idle + dt : 0;
      if (Math.abs(v.x - avoid.x) < 150 && Math.abs(v.z - avoid.z) < 150) this.grumble(car, was, dt);
    }
    // A knot of cars that cannot untangle itself is cleared once the player is well away from it.
    const jam = this.cars.find((c) => !c.racer && c.idle > 45 && Math.hypot(c.vehicle.x - avoid.x, c.vehicle.z - avoid.z) > 150);
    if (jam) this.releaseVehicle(this.detach(jam));
  }

  /**
   * Which way this driver is indicating: they signal as soon as they have picked
   * their way through the junction and keep it on until the turn is done, the way
   * anybody does. −1 left, 1 right, 0 not indicating.
   */
  private signalFor(car: TrafficCar): -1 | 0 | 1 {
    const from = car.edge, to = car.state === "turn" && car.turn ? car.turn.next : car.plannedNext;
    if (!to) return 0;
    if (Math.acos(clamp(from.ex * to.dx + from.ez * to.dz, -1, 1)) < 0.62) return 0;
    // Crossing the old heading with the new one: negative is a turn to the right.
    const cross = from.ez * to.dx - from.ex * to.dz;
    return cross < -0.2 ? 1 : cross > 0.2 ? -1 : 0;
  }

  /* ---------------------------------------------------------------- */
  /*  The horn                                                         */
  /* ---------------------------------------------------------------- */

  /** Seconds until each cab next looks for a customer. */
  private readonly fares = new WeakMap<TrafficCar, number>();

  private honk(car: TrafficCar, style: Honk["style"]): void {
    const v = car.vehicle;
    if (Math.hypot(v.x - this.ear.x, v.z - this.ear.z) > 170) return;
    this.honks.push({ x: v.x, z: v.z, yaw: v.yaw, type: v.spec.type, style, seed: car.seed });
  }

  /** Is the light at the end of this road against them? */
  private held(car: TrafficCar): boolean {
    if (car.pursuer) return false; // cruisers on a hunt do not wait for lights
    const e = car.edge, n = this.nodes[e.b];
    return car.state === "edge" && n.ix >= 0 && lightFor(n.ix, n.iz, axisOf(e)) !== "green";
  }

  /**
   * When a driver reaches for the horn: somebody steps or swerves out in front,
   * something keeps them from moving, or the car ahead sleeps through a green
   * light. Never just for queueing at a red one. Patience runs from two seconds
   * to eight, and each honk over the same hold-up is less polite than the last.
   */
  private grumble(car: TrafficCar, was: number, dt: number): void {
    car.honkT -= dt;
    const b = car.block;
    // A fright: braking hard for something that was not there a moment ago.
    if (b && car.honkT <= 0 && was > 4.5 && was - car.speed > 7.5 * dt && b.gap < 2.5 + was * 0.75) {
      car.honkT = 3.5 + car.temper * 2;
      car.honked = 1;
      if (was > 8) this.honk(car, "skid");
      if (car.temper > 0.15) this.honk(car, b.h.player || car.temper > 0.6 ? "long" : "double");
      return;
    }
    // Cabs rolling along the kerb tap the horn for a fare now and then.
    if (car.vehicle.spec.type === "taxi" && car.state === "edge" && car.edge.kind === "city" && car.speed > 5) {
      this.fares.set(car, (this.fares.get(car) ?? 8 + Math.random() * 30) - dt);
      if (this.fares.get(car)! < 0 && this.hush <= 0) {
        this.fares.set(car, 35 + Math.random() * 45);
        this.hush = 1.2;
        this.honk(car, Math.random() < 0.65 ? "tap" : "double");
      }
    }
    if (car.speed > 1.2) {
      car.irk = Math.max(0, car.irk - dt * 2);
      if (car.speed > 4) car.honked = 0;
      return;
    }
    if (this.held(car)) {
      car.irk = 0;
      return;
    }
    // Only the driver with a clear view of the hold-up honks at it; those further back need longer to lose patience.
    const nose = !!car.lead && car.leadGap < 9 && car.lead.idle > 1.2, front = nose && !car.lead!.block && car.lead!.lead === null;
    if (!b && !nose) return;
    car.irk += dt * (b || front ? 1 : 0.3);
    const person = b && b.h.hl === undefined, polite = 1 - car.temper;
    const limit = (person ? 1.3 + polite * 2.6 : front && !b ? 0.7 + polite * 2.4 : 2 + polite * 4.5) + car.honked * (2.6 + polite * 4);
    if (car.irk < limit || car.honkT > 0 || this.hush > 0 || car.honked > 5) return;
    // Nobody shouts at an empty car for long.
    if (b && b.h.hl !== undefined && !b.h.driven && car.honked > 0) return;
    // That wakes up whoever was looking at the radio.
    if (front && car.lead && car.lead.doze > 0.5) car.lead.doze = 0.5;
    this.hush = 0.35 + Math.random() * 0.9;
    car.honkT = 1.8;
    const n = car.honked++ + (car.temper > 0.75 ? 1 : 0);
    this.honk(car, n === 0 ? (Math.random() < 0.6 ? "tap" : "double") : n === 1 ? "double" : n === 2 ? "long" : "angry");
  }

  /** The player has just hit somebody: those who saw it say so. */
  provoke(x: number, z: number): void {
    for (const car of this.cars) {
      const d = Math.hypot(car.vehicle.x - x, car.vehicle.z - z);
      if (d > 32 || car.honkT > 0 || Math.random() < 0.55) continue;
      car.honkT = 3;
      this.honk(car, car.temper > 0.5 ? "long" : "double");
      return;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Obstacles: stop short, wait, then drive round                    */
  /* ---------------------------------------------------------------- */

  /** Point and heading `d` metres further along the car's lane (negative = behind). */
  private route(car: TrafficCar, d: number): { x: number; z: number; dx: number; dz: number } {
    const e = car.edge, t = car.turn;
    if (car.state === "edge" || !t) {
      if (e.path) return car.lane(d);
      return { x: car.px() + e.dx * d, z: car.pz() + e.dz * d, dx: e.dx, dz: e.dz };
    }
    const at = t.dist + d;
    if (at > t.length) return { x: t.p3.x + t.next.dx * (at - t.length), z: t.p3.z + t.next.dz * (at - t.length), dx: t.next.dx, dz: t.next.dz };
    if (at < 0) return { x: t.p0.x + e.ex * at, z: t.p0.z + e.ez * at, dx: e.ex, dz: e.ez };
    const p = bezier(t.p0, t.p1, t.p2, t.p3, at / t.length), g = bezierTangent(t.p0, t.p1, t.p2, t.p3, at / t.length), l = Math.hypot(g.x, g.z) || 1;
    return { x: p.x, z: p.z, dx: g.x / l, dz: g.z / l };
  }

  /** First thing the car would touch while moving to the sideways shift `to`, between two distances ahead. */
  private scan(car: TrafficCar, to: number, from: number, reach: number, hazards: readonly RoadHazard[], room: number, slope: number): Sighting | null {
    const { hl, hw } = size(car);
    for (let d = from; d <= reach; d += 0.75) {
      const p = this.route(car, d), o = slope > 0 && d > 0 ? car.off + clamp(to - car.off, -slope * d, slope * d) : slope > 0 ? car.off : to;
      const x = p.x - p.dz * o, z = p.z + p.dx * o;
      for (const h of hazards) {
        const rx = x - h.x, rz = z - h.z;
        if (h.hl === undefined || h.hw === undefined || h.yaw === undefined) {
          if (Math.hypot(rx, rz) < hw + h.radius + room) return { gap: d - hl, h };
          continue;
        }
        const s = Math.sin(h.yaw), c = Math.cos(h.yaw), f = Math.abs(rx * s + rz * c) - h.hl, q = Math.abs(rx * c - rz * s) - h.hw;
        if (Math.hypot(Math.max(0, f), Math.max(0, q)) < hw + room) return { gap: d - hl, h };
      }
    }
    return null;
  }

  /** Speed that respects whatever is ahead; also decides when to stop waiting and go round it. */
  private obstacles(car: TrafficCar, dt: number, hazards: readonly RoadHazard[], lead: number): number {
    if (car.pursuer && hazards.some((h) => h.player)) hazards = hazards.filter((h) => !h.player);
    if (!hazards.length && car.off === 0 && car.offTo === 0) {
      car.stuck = Math.max(0, car.stuck - dt * 2);
      return Infinity;
    }
    const { hl } = size(car), e = car.edge, onEdge = car.state === "edge";
    // Things inside a junction are left to the turn itself; the straight line is not where the car will go.
    const end = onEdge ? e.sMax - car.s + hl + 1.5 : Infinity;
    const slope = car.offTo === 0 ? PULL_IN : PULL_OUT;
    const hit = this.scan(car, car.offTo, hl * 0.4, Math.min(end, hl + 7 + car.speed * 0.4 + (car.speed * car.speed) / 9), hazards, SIDE_ROOM - 0.12, slope);

    // Back into the lane once it is clear beside, behind and in front.
    car.think -= dt;
    const think = car.think <= 0;
    if (think) car.think = 0.4;
    if (think && car.offTo !== 0 && !hit && !this.scan(car, 0, -hl - 0.6, Math.min(end, hl + 9), hazards, SIDE_ROOM - 0.12, 0) && this.laneClear(car)) car.offTo = 0;

    if (!hit) {
      car.stuck = Math.max(0, car.stuck - dt * 2);
      return car.offTo !== 0 || Math.abs(car.off) > 0.3 ? 6 : Infinity;
    }
    car.block = { h: hit.h, gap: hit.gap };
    const vehicle = hit.h.hl !== undefined, moving = (hit.h.speed ?? 0) > 0.8, passing = Math.abs(car.off) > 0.3 || car.offTo !== 0;
    const keep = passing ? 0.7 : vehicle ? (moving ? 2.4 : CAR_GAP) : FOOT_GAP;
    const free = hit.gap - keep, limit = free > 0.15 ? Math.sqrt(2 * 5 * free) : 0;

    // Queueing at a red light is not being stuck, and neither is waiting for the car in front.
    const red = onEdge && hit.h.driven && this.nodes[e.b].ix >= 0 && e.sMax - car.s < 30 && lightFor(this.nodes[e.b].ix, this.nodes[e.b].iz, axisOf(e)) !== "green";
    if (car.speed < 0.4 && !moving && !red && lead > hit.gap) car.stuck += dt;
    const patience = !vehicle ? PATIENCE.person : hit.h.driven ? PATIENCE.driven : PATIENCE.car;
    if (car.stuck > patience && think && car.back <= 0) this.goRound(car, hit, hazards);
    return Math.min(limit, passing ? 5 : Infinity);
  }

  /** Pick the smallest swerve that clears the obstacle and leaves everyone else room. */
  private goRound(car: TrafficCar, hit: Sighting, hazards: readonly RoadHazard[]): void {
    const { hl, hw } = size(car), e = car.edge, onEdge = car.state === "edge";
    const half = e.half - (e.kind === "ring" ? 1.4 : 0.4);
    const length = Math.max(0, hit.gap) + 2 * (hit.h.hl ?? hit.h.radius) + hl + 5;
    for (let k = 1.2; k < 8; k += 0.4) for (const side of [-1, 1]) {
      const to = side * k, lat = e.lane + to;
      if (onEdge && (Math.abs(lat) + hw > half || (e.strip > 0 && lat - hw < e.strip + 0.25))) continue;
      const block = this.scan(car, to, hl * 0.4, hl + length, hazards, SIDE_ROOM + (onEdge ? -0.08 : 0.05), PULL_OUT);
      if (block) continue;
      if (onEdge && lat - hw < 0.4 && !this.oncomingClear(car, lat, length)) continue;
      if (!onEdge && !this.junctionClear(car, to, length)) continue;
      car.offTo = to;
      car.stuck = 0;
      // A quick beep to say "coming through".
      if (car.honkT <= 0 && this.hush <= 0 && Math.random() < 0.4) {
        car.honkT = 2.5;
        this.honk(car, "tap");
      }
      return;
    }
    // No room to swing out from here: back up a little first, if nobody is right behind.
    if (hit.gap < CAR_GAP + 1.5 && this.roomBehind(car)) {
      car.back = Math.min(2.6, CAR_GAP + 1.8 - Math.max(0, hit.gap));
      car.stuck = 2;
    }
  }

  /** Nobody alongside in the lane we want to move back into. */
  private laneClear(car: TrafficCar): boolean {
    if (car.state !== "edge") return true;
    return this.cars.every((o) => o === car || o.state !== "edge" || o.edge !== car.edge || Math.abs(o.off - car.off) < 0.5 || Math.abs(o.s - car.s) - halves(o, car) > (o.s < car.s ? 1.5 + o.speed * 0.6 : 1));
  }

  private oncomingClear(car: TrafficCar, lat: number, length: number): boolean {
    const e = car.edge, time = length / 5 + 0.8;
    // After a long wait a driver takes a tighter gap; oncoming cars slow down for them.
    const nerve = car.stuck > 12 ? 0.45 : 1;
    return this.cars.every((o) => {
      let at: number;
      if (o.state === "edge" && o.edge.id === e.rev) at = e.len - o.s;
      else if (o.turn && o.turn.next.id === e.rev) at = e.sMax + o.turn.length - o.turn.dist;
      else return true;
      if (Math.abs(lat + o.edge.lane + o.off) > 3 && o.state === "edge") return true;
      const ahead = at - car.s;
      return ahead < -6 || ahead > length + 8 + o.speed * time * nerve;
    });
  }

  private junctionClear(car: TrafficCar, to: number, length: number): boolean {
    const t = car.turn;
    // Swinging out as we join a road: anyone about to arrive on its other side?
    if (t && to < 0 && t.length - t.dist < length) {
      const n = t.next;
      if (this.cars.some((o) => o.state === "edge" && o.edge.id === n.rev && n.len - o.s < n.sMin + length + 8 + o.speed * (length / 5 + 0.8))) return false;
    }
    return this.cars.every((o) => {
      if (o === car || Math.hypot(o.vehicle.x - car.vehicle.x, o.vehicle.z - car.vehicle.z) > 26) return true;
      const v = o.vehicle, box: RoadHazard = { x: v.x, z: v.z, radius: 0, hl: v.spec.length / 2, hw: v.spec.width / 2, yaw: v.yaw };
      return !this.scan(car, to, 1, length, [box], SIDE_ROOM, PULL_OUT);
    });
  }

  /** Stop for another car whose bodywork is in our path. If both are, one goes first. Used in junctions and while out of the lane. */
  private giveWay(car: TrafficCar, dt: number, hazards: readonly RoadHazard[]): number {
    const outline = (c: TrafficCar): RoadHazard => ({ x: c.vehicle.x, z: c.vehicle.z, radius: 0, hl: c.vehicle.spec.length / 2, hw: c.vehicle.spec.width / 2, yaw: c.vehicle.yaw });
    // Whoever is already swinging round something is hardest to stop for, so they go first.
    const rank = (c: TrafficCar): number => (Math.abs(c.off) > 0.8 || c.offTo !== 0 ? 100 : 0) + c.speed;
    const see = 5.5 + (car.speed * car.speed) / 11;
    let top = Infinity;
    for (const o of this.cars) {
      if (o === car || Math.abs(o.vehicle.x - car.vehicle.x) > 9 + see || Math.abs(o.vehicle.z - car.vehicle.z) > 9 + see) continue;
      // Oncoming traffic in its own lane is no threat to a car that keeps to its path.
      const { hl } = size(car), hit = this.scan(car, car.offTo, hl * 0.6, hl + see, [outline(o)], 0.25, PULL_OUT);
      if (!hit) continue;
      const mutual = this.scan(o, o.offTo, size(o).hl * 0.6, size(o).hl + 5.5, [outline(car)], 0.25, PULL_OUT);
      if (mutual && (rank(car) > rank(o) + 0.01 || (Math.abs(rank(car) - rank(o)) <= 0.01 && this.cars.indexOf(car) < this.cars.indexOf(o)))) {
        // Our turn to go, but not through them: if they are too close, find a way round or back off.
        // (A car queueing at its line is not about to move, so it counts as an obstacle from further off.)
        if (hit.gap > (o.state === "edge" && o.speed < 0.3 ? 2 : 1)) {
          // Going first is no reason to charge at them.
          top = Math.min(top, Math.max(1.2, Math.sqrt(2 * 5 * Math.max(0, hit.gap - 1))));
          continue;
        }
        car.stuck += dt;
        if (car.stuck > 1.5 && car.back <= 0) {
          this.goRound(car, hit, [...hazards, outline(o)]);
          car.stuck = Math.min(car.stuck, 1);
        }
      }
      top = Math.min(top, hit.gap > 1 ? Math.sqrt(2 * 6 * (hit.gap - 1)) : 0);
    }
    return top;
  }

  private roomBehind(car: TrafficCar): boolean {
    if (car.state === "edge" && car.s < car.edge.sMin + 9) return false;
    if (car.turn && car.turn.dist < 3) return false;
    const { hl } = size(car);
    const near = (x: number, z: number, r: number): boolean => {
      const dx = x - car.vehicle.x, dz = z - car.vehicle.z, s = Math.sin(car.yaw), c = Math.cos(car.yaw), f = dx * s + dz * c;
      return f < 0 && f > -(hl + r + 3.6) && Math.abs(dx * c - dz * s) < 1.4 + Math.min(r, 1);
    };
    return this.cars.every((o) => o === car || !near(o.vehicle.x, o.vehicle.z, o.vehicle.spec.length / 2)) && this.hazards.every((h) => !near(h.x, h.z, h.hl ?? h.radius));
  }

  /** Back up along the lane. True while doing so. */
  private reverse(car: TrafficCar, dt: number): boolean {
    if (car.back <= 0) return false;
    const step = Math.min(car.back, 1.5 * dt), v = car.vehicle;
    if (!this.roomBehind(car)) {
      car.back = 0;
      return false;
    }
    car.back -= step;
    if (car.turn) car.turn.dist -= step;
    else car.s -= step;
    const p = this.route(car, 0);
    v.x = p.x - p.dz * car.off;
    v.z = p.z + p.dx * car.off;
    v.spin -= (step / v.spec.wheelR) * 1;
    v.speed = car.speed = 0;
    car.slowing = true;
    return true;
  }

  /** Move the sideways shift along with the car and return how far the nose points off the lane. */
  private shift(car: TrafficCar, dt: number): number {
    const slope = car.offTo === 0 ? PULL_IN : PULL_OUT, d = car.offTo - car.off;
    if (Math.abs(d) < 0.01) {
      car.off = car.offTo;
      return 0;
    }
    // Straighten up over the last metre so the car does not snap parallel.
    const rate = Math.sign(d) * Math.min(slope, Math.abs(d) * 0.9 + 0.04);
    car.off += clamp(rate * car.speed * dt, -Math.abs(d), Math.abs(d));
    return car.speed > 0.05 ? Math.atan(rate) : 0;
  }

  /** A car racing a course: flat out, corners braked for, traffic driven around. */
  private updateRacer(car: TrafficCar, dt: number, hazards: readonly RoadHazard[]): void {
    const path = car.racerPath;
    if (!path) { car.racer = false; return; }
    const v = car.vehicle;
    if (car.racerS >= path.length) car.racerDone = true;
    const done = car.racerDone;
    let target = v.wrecked || v.health <= 0 || done ? 0 : car.racerTop;

    // Brake for the bend ahead: compare the road now with where it points a moment on.
    if (!done) {
      const here = path.at(Math.max(0, car.racerS));
      const soon = path.at(Math.min(path.length, car.racerS + 12 + car.speed * 0.85));
      const bend = Math.acos(clamp(here.dx * soon.dx + here.dz * soon.dz, -1, 1));
      if (bend > 0.12) target = Math.min(target, Math.max(11, 33 - bend * 26));
    }

    // Whatever is ahead in the world — cars, people, the player — is treated the same way.
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = -fz, rz = fx;
    const hlC = v.spec.length / 2, hwC = v.spec.width / 2;
    const reach = 15 + car.speed * 0.7;
    const blocks: Array<{ g: number; rel: number; eW: number }> = [];
    const sight = (ox: number, oz: number, halfL: number, halfW: number, oyaw: number): void => {
      const dx = ox - v.x, dz = oz - v.z;
      const fwd = dx * fx + dz * fz, rel = dx * rx + dz * rz;
      const cy = Math.abs(Math.cos(oyaw - v.yaw)), sy = Math.abs(Math.sin(oyaw - v.yaw));
      const eL = halfL * cy + halfW * sy, eW = halfL * sy + halfW * cy;
      if (fwd < -eL - 2 || fwd > reach + eL || Math.abs(rel) > hwC + eW + 0.3) return;
      blocks.push({ g: fwd - eL - hlC, rel, eW });
    };
    for (const o of this.cars) {
      if (o !== car) sight(o.vehicle.x, o.vehicle.z, o.vehicle.spec.length / 2, o.vehicle.spec.width / 2, o.vehicle.yaw);
    }
    for (const h of hazards) {
      if (h.hl !== undefined && h.hw !== undefined) sight(h.x, h.z, h.hl, h.hw, h.yaw ?? v.yaw);
      else sight(h.x, h.z, h.radius, h.radius, v.yaw);
    }
    blocks.sort((a, b) => a.g - b.g);

    let steerLat: number | null = null;
    if (blocks.length) {
      const b = blocks[0];
      if (b.g < 16) target = Math.min(target, b.g > 1.2 ? Math.sqrt(2 * 5 * Math.max(0, b.g - 1.2)) : 0);
      // Steer round the nearest thing actually in the way, keeping to the road.
      if (b.g < 18 && Math.abs(b.rel) < hwC + b.eW + 0.4) {
        const maxLat = car.racerStuckT > 2.5 || car.racerCreep ? 6.6 : 5.2;
        const need = hwC + b.eW + 0.9;
        const opts = [b.rel - need, b.rel + need]
          .map((rel) => car.racerLat + rel)
          .filter((lat) => Math.abs(lat) <= maxLat && blocks.every((o) => o === b || Math.abs(lat - (car.racerLat + o.rel)) > hwC + o.eW + 0.25))
          .sort((a, c) => Math.abs(a - car.racerSlot) - Math.abs(c - car.racerSlot));
        if (opts.length) steerLat = opts[0];
      }
    }

    // Sidle back to the slot when the road ahead is clear.
    car.racerLatTo = clamp(steerLat ?? car.racerSlot, -5.4, 5.4);
    const dLat = car.racerLatTo - car.racerLat;
    const latRate = clamp(dLat * 2.2, -3.4, 3.4) * clamp(car.speed / 5, 0, 1);
    car.racerLat = clamp(car.racerLat + clamp(latRate * dt, -Math.abs(dLat), Math.abs(dLat)), -5.4, 5.4);

    // Held up too long behind something that will not move: creep past it instead
    // of losing the race to it. Latched, so creeping does not reset its own timer.
    if (!car.racerCreep) car.racerStuckT = !done && car.racerTop > 0 && car.speed < 0.6 && target < 0.6 ? car.racerStuckT + dt : 0;
    if (car.racerStuckT > 4) car.racerCreep = true;
    if (car.racerCreep && (done || car.speed > 6)) { car.racerCreep = false; car.racerStuckT = 0; }
    if (car.racerCreep && !v.wrecked && v.health > 0) target = Math.max(target, 3.5);

    car.slowing = target < car.speed - 0.5 || (target === 0 && car.speed > 0.4);
    car.speed += clamp(target - car.speed, -9.5 * dt, 5.5 * dt);
    if (car.speed < 0.02) car.speed = 0;
    car.racerS += car.speed * dt;
    if (car.racerS >= path.length) { car.racerS = path.length; car.racerDone = true; }

    const at = path.at(clamp(car.racerS, 0, path.length));
    const before = v.yaw;
    car.yaw = dampAngle(car.yaw, Math.atan2(at.dx, at.dz), 7, dt);
    v.x = at.x - at.dz * car.racerLat;
    v.z = at.z + at.dx * car.racerLat;
    v.yaw = car.yaw;
    v.speed = car.speed;
    const bendR = car.speed > 0.5 ? Math.atan2(Math.sin(v.yaw - before), Math.cos(v.yaw - before)) / (car.speed * dt) : 0;
    v.steerAngle += (clamp(Math.atan(v.spec.wheelBase * bendR), -0.55, 0.55) - v.steerAngle) * Math.min(1, 7 * dt);
    this.syncEdge(car);
  }

  private updateOnEdge(
    car: TrafficCar,
    dt: number,
    hazards: readonly RoadHazard[],
  ): void {
    const e = car.edge;
    const node = this.nodes[e.b];
    const distToStop = Math.max(0, e.sMax - car.s);
    const distToNode = e.len - car.s;

    // Car following on this lane (including cars just entering the junction ahead).
    let gap = Infinity;
    let isLeadOnEdge = true;
    car.lead = null;
    for (const other of this.cars) {
      if (other === car || other.edge !== e) continue;
      if (other.state === "edge" && other.s > car.s) {
        isLeadOnEdge = false;
        const g = other.s - car.s - halves(car, other);
        if (g < gap) {
          gap = g;
          car.lead = other;
        }
      } else if (other.state === "turn" && other.turn) {
        const virtualS = e.sMax + other.turn.dist;
        const g = virtualS - car.s - halves(car, other);
        if (g < gap) {
          gap = g;
          car.lead = other;
        }
      }
    }
    car.leadGap = gap;

    // Waiting at a red light, one driver in four drifts off and misses the change.
    if (this.held(car)) {
      if (car.speed < 0.3 && Number.isNaN(car.doze)) car.doze = Math.random() < 0.36 ? 2.6 + Math.random() * 3.2 : Math.random() * 0.7;
    } else if (car.doze > 0) car.doze -= dt;
    else car.doze = Number.NaN;

    // A stop sign guards every way onto the ring road: come to a halt at the line first.
    const sign = e.kind === "connector" && node.ring;
    if (!sign) car.halted = false;
    else if (car.speed < 0.4 && distToStop < 2) car.halted = true;

    // Only the lead car near the stop line claims the junction, and only if an exit is open.
    if (!car.reserved && isLeadOnEdge && distToStop < 26 && (!sign || car.halted) && !(car.doze > 0)) {
      const next = this.chooseNext(e, car, true);
      if (next && this.mayEnter(car, node, next, distToStop)) {
        node.users.push(car);
        car.reserved = true;
        car.reserveTimer = 0;
        car.plannedNext = next;
      }
    } else if (car.reserved) {
      car.reserveTimer += dt;
      // Release if held too long without reaching the turn (e.g. blocked mid-link).
      if (!isLeadOnEdge || (car.reserveTimer > 4.5 && distToStop > 1.2)) {
        this.releaseReservation(car);
      }
    }

    let target = e.speed * car.desiredFactor;
    if (car.pursuer) {
      const pd = this.pursuePoint ? Math.hypot(car.vehicle.x - this.pursuePoint.x, car.vehicle.z - this.pursuePoint.z) : 0;
      target = car.vehicle.wrecked || car.vehicle.health <= 0 ? 0 : Math.max(this.pursueSpeed, pd > 95 ? 36 : pd > 55 ? 29 : 0);
    }

    if (!car.reserved) {
      const vAllowed = Math.sqrt(2 * 6.8 * Math.max(0, distToStop - 0.15));
      target = Math.min(target, vAllowed + 0.45);
      if (distToStop < 0.1) target = 0;
    }

    // Slow down smoothly for a real corner.
    if (car.reserved && car.plannedNext) {
      const dot = clamp(e.ex * car.plannedNext.dx + e.ez * car.plannedNext.dz, -1, 1);
      const angle = Math.acos(dot);
      if (angle > 0.48 && distToNode < node.radius + 32) target = Math.min(target, car.pursuer ? 15 : 7.6);
    }

    // A wreck in the junction: arrive slowly enough to deal with it.
    if (distToStop < 40 && this.littered(node)) target = Math.min(target, Math.sqrt(20 + 2 * 4 * distToStop));

    // A cruiser does not sit in a queue behind the car's own roadblock: after
    // a couple of seconds it pulls out and drives round, lights flashing.
    if (car.pursuer && gap < 4.5 && car.speed < 1 && Math.abs(car.off) < 1.2 && car.offTo === 0) {
      car.pullT += dt;
      if (car.pullT > 2) {
        const side = this.oncomingClear(car, -2.1, 16) ? -2.1 : this.oncomingClear(car, 2.1, 16) ? 2.1 : 0;
        if (side) {
          car.offTo = side;
          car.pullT = 0;
        }
      }
    } else car.pullT = 0;

    if (gap < 60) {
      const vAllowed = Math.sqrt(2 * 4.4 * Math.max(0, gap - 2));
      target = Math.min(target, vAllowed);
      if (gap < 2.1 && (!car.pursuer || (car.offTo === 0 && Math.abs(car.off) < 1.2))) target = 0;
    }

    // Someone coming the other way is driving round an obstacle on our side: let them finish.
    for (const other of this.cars) {
      if (other.edge.id !== e.rev || other.state !== "edge" || (other.off > -1 && other.offTo > -1)) continue;
      const g = e.len - other.s - car.s - halves(car, other);
      if (g < -1 || g > 45 || Math.abs(e.lane + car.off + other.edge.lane + Math.min(other.off, other.offTo)) > 2.3) continue;
      target = Math.min(target, g > 11 ? Math.sqrt(2 * 4 * (g - 11)) : 0);
    }

    // Out of the lane ourselves: watch for bodywork ahead, not just the lane.
    if (Math.abs(car.off) > 0.5 || car.offTo !== 0) target = Math.min(target, this.giveWay(car, dt, hazards));

    // Anything else in the way: people, empty cars, wrecks, the player.
    target = Math.min(target, this.obstacles(car, dt, hazards, gap));

    car.slowing = target < car.speed - 0.5 || (car.speed < 0.3 && target < 0.3);
    car.speed += clamp(target - car.speed, car.pursuer ? -10 * dt : -9 * dt, (car.pursuer ? 6.2 : 3.4) * dt);
    if (car.speed < 0.02) car.speed = 0;

    const maxS = e.sMax;
    if (this.reverse(car, dt)) return;
    car.s = Math.min(maxS, car.s + car.speed * dt);
    const before = car.yaw, mid = car.lane();
    car.yaw = dampAngle(car.yaw, Math.atan2(mid.dx, mid.dz) - this.shift(car, dt), 8, dt);

    const v = car.vehicle;
    const bend = car.speed > 0.5 ? Math.atan2(Math.sin(car.yaw - before), Math.cos(car.yaw - before)) / (car.speed * dt) : 0;
    v.steerAngle += (clamp(Math.atan(v.spec.wheelBase * bend), -0.55, 0.55) - v.steerAngle) * Math.min(1, 7 * dt);
    v.x = mid.x - mid.dz * car.off;
    v.z = mid.z + mid.dx * car.off;
    v.yaw = car.yaw;
    v.speed = car.speed;

    const atStopLine = maxS - car.s < 0.1;
    if (atStopLine) {
      if (car.reserved && car.plannedNext) {
        let next: TrafficEdge | null = car.plannedNext;
        if (this.isMouthBlocked(next, car)) {
          car.waitTimer += dt;
          if (car.waitTimer > 0.7) {
            const alt = this.chooseNext(e, car, true);
            if (alt) {
              next = alt;
              car.plannedNext = alt;
            } else if (car.waitTimer > 2.0) {
              this.releaseReservation(car);
              car.waitTimer = 0;
              car.speed = 0;
              return;
            }
          }
        }
        if (next && !this.isMouthBlocked(next, car)) {
          car.waitTimer = 0;
          this.beginTurn(car, e, next);
          return;
        }
        car.speed = 0;
        v.speed = 0;
      } else {
        car.speed = 0;
        car.s = maxS;
        v.speed = 0;
      }
    } else {
      car.waitTimer = 0;
    }
  }

  private beginTurn(car: TrafficCar, from: TrafficEdge, next: TrafficEdge): void {
    const p0 = { x: car.px(), z: car.pz() };
    const laneNext = next.lane;
    const p3 = {
      x: next.x0 + next.dx * next.sMin - next.dz * laneNext,
      z: next.z0 + next.dz * next.sMin + next.dx * laneNext,
    };

    const dot = clamp(from.ex * next.dx + from.ez * next.dz, -1, 1);
    const angle = Math.acos(dot);
    const sharp = angle > 0.48;
    const k = sharp ? Math.max(2.6, this.nodes[from.b].radius * 0.62) : clamp(from.len * 0.08, 2, 9);
    const p1 = { x: p0.x + from.ex * k, z: p0.z + from.ez * k };
    const p2 = { x: p3.x - next.dx * k, z: p3.z - next.dz * k };

    let length = 0;
    let prev = p0;
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const q = bezier(p0, p1, p2, p3, t);
      length += Math.hypot(q.x - prev.x, q.z - prev.z);
      prev = q;
    }

    const speedCap = sharp ? 7.8 : Math.min(next.speed * car.desiredFactor, 22);
    car.speed = Math.max(Math.min(car.speed, speedCap), Math.min(3.2, speedCap));
    car.turn = { p0, p1, p2, p3, length: Math.max(length, 0.5), dist: 0, next, speedCap };
    car.state = "turn";
    car.plannedNext = null;
    car.reserveTimer = 0;
    car.vehicle.x = p0.x - from.ez * car.off;
    car.vehicle.z = p0.z + from.ex * car.off;
    car.vehicle.yaw = car.yaw;
    car.vehicle.speed = car.speed;
  }

  private updateTurn(
    car: TrafficCar,
    dt: number,
    hazards: readonly RoadHazard[],
  ): void {
    car.lead = null;
    const turn = car.turn;
    if (!turn) {
      car.state = "edge";
      return;
    }
    let targetSpeed = turn.speedCap;

    // Don't run into a queue on the road being joined.
    let lead = Infinity;
    for (const o of this.cars) if (o !== car && o.state === "edge" && o.edge === turn.next) lead = Math.min(lead, turn.length - turn.dist + o.s - turn.next.sMin - halves(car, o));
    if (lead < 12) targetSpeed = Math.min(targetSpeed, lead > 2 ? Math.sqrt(2 * 4 * (lead - 2)) : 0);
    targetSpeed = Math.min(targetSpeed, this.giveWay(car, dt, hazards));
    // Yield mid-turn to anyone in the way, and go round what will not move.
    targetSpeed = Math.min(targetSpeed, this.obstacles(car, dt, hazards, lead));

    car.speed += clamp(targetSpeed - car.speed, -10.5 * dt, 4.8 * dt);
    if (car.speed < 0.02) car.speed = 0;
    if (this.reverse(car, dt)) return;
    turn.dist += car.speed * dt;
    const t = clamp(turn.dist / turn.length, 0, 1);
    const p = bezier(turn.p0, turn.p1, turn.p2, turn.p3, t);
    const tan = bezierTangent(turn.p0, turn.p1, turn.p2, turn.p3, t);
    const targetYaw = Math.atan2(tan.x, tan.z) - this.shift(car, dt);
    const v = car.vehicle, before = car.yaw;
    car.yaw = dampAngle(car.yaw, targetYaw, 11, dt);
    // Point the front wheels where the curve goes.
    if (car.speed > 0.3) {
      const bend = Math.atan2(Math.sin(car.yaw - before), Math.cos(car.yaw - before)) / (car.speed * dt);
      v.steerAngle += (clamp(Math.atan(v.spec.wheelBase * bend), -0.55, 0.55) - v.steerAngle) * Math.min(1, 9 * dt);
    }
    car.slowing = targetSpeed < car.speed - 0.5;
    const tl = Math.hypot(tan.x, tan.z) || 1;
    v.x = p.x - (tan.z / tl) * car.off;
    v.z = p.z + (tan.x / tl) * car.off;
    v.yaw = car.yaw;
    v.speed = car.speed;

    if (t >= 1) {
      const fromNode = this.nodes[car.edge.b];
      fromNode.users = fromNode.users.filter((u) => u !== car);
      car.reserved = false;
      car.reserveTimer = 0;
      car.waitTimer = 0;
      car.edge = turn.next;
      car.s = turn.next.sMin;
      car.state = "edge";
      car.turn = null;
      car.plannedNext = null;
      car.speed = Math.min(car.speed, turn.next.speed * car.desiredFactor + 1);
      v.x = car.px() - car.edge.dz * car.off;
      v.z = car.pz() + car.edge.dx * car.off;
      v.yaw = car.yaw;
      v.speed = car.speed;
    }
  }

  dispose(): void {
    for (const car of this.cars) this.fleet.remove(car.vehicle);
    this.cars.length = 0;
  }
}

function bezier(
  p0: { x: number; z: number },
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  p3: { x: number; z: number },
  t: number,
): { x: number; z: number } {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    z: a * p0.z + b * p1.z + c * p2.z + d * p3.z,
  };
}

function bezierTangent(
  p0: { x: number; z: number },
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  p3: { x: number; z: number },
  t: number,
): { x: number; z: number } {
  const u = 1 - t;
  const x = 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
  const z = 3 * u * u * (p1.z - p0.z) + 6 * u * t * (p2.z - p1.z) + 3 * t * t * (p3.z - p2.z);
  const len = Math.hypot(x, z) || 1;
  return { x: x / len, z: z / len };
}

export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}


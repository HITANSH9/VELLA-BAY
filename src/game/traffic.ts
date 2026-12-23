import { CITY, RING, RING_JUNCTIONS } from "./layout";
import { clamp, mulberry32 } from "./terrain";
import { lightFor, type Axis } from "./signals";
import { Vehicle, randomCar, type Fleet } from "./vehicles";

/**
 * Traffic simulation on a hand-built road graph.
 *
 * - City grid + ring road + ten connectors.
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
  dx: number;
  dz: number;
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

export interface RoadHazard {
  x: number;
  z: number;
  radius: number;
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

  constructor(vehicle: Vehicle, edge: TrafficEdge, s: number, desiredFactor: number) {
    this.vehicle = vehicle;
    this.edge = edge;
    this.s = s;
    this.speed = 6 + Math.random() * 5;
    this.desiredFactor = desiredFactor;
    this.yaw = Math.atan2(edge.dx, edge.dz);
    this.vehicle.role = "traffic";
    this.vehicle.place(this.px(), this.pz(), this.yaw, 0);
    this.vehicle.speed = this.speed;
  }

  px(): number {
    return this.edge.x0 + this.edge.dx * this.s - this.edge.dz * this.edge.lane;
  }

  pz(): number {
    return this.edge.z0 + this.edge.dz * this.s + this.edge.dx * this.edge.lane;
  }
}

/** Distance from a junction centre at which a waiting car stands behind the line. */
const STOP_CITY = 16.9;
const STOP_RING = 16;

interface Network {
  nodes: TrafficNode[];
  edges: TrafficEdge[];
  cityNodes: number[][]; // [iz][ix]
}

function buildNetwork(): Network {
  const nodes: TrafficNode[] = [];
  const edges: TrafficEdge[] = [];
  const keyToId = new Map<string, number>();

  const getNode = (x: number, z: number, radius: number, ring: boolean): number => {
    const key = `${Math.round(x * 10)}_${Math.round(z * 10)}`;
    const existing = keyToId.get(key);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    const ix = (CITY.xs as readonly number[]).indexOf(x), iz = (CITY.zs as readonly number[]).indexOf(z);
    nodes.push({ id, x, z, radius, ring, edges: [], ix: ring ? -1 : ix, iz: ring ? -1 : iz, users: [] });
    keyToId.set(key, id);
    return id;
  };

  const addPair = (a: number, b: number, lane: number, speed: number, kind: EdgeKind): void => {
    const na = nodes[a];
    const nb = nodes[b];
    const dx = nb.x - na.x;
    const dz = nb.z - na.z;
    const len = Math.hypot(dx, dz);
    const ndx = dx / len;
    const ndz = dz / len;
    const forwardId = edges.length;
    const reverseId = forwardId + 1;
    const base = {
      a,
      b,
      x0: na.x,
      z0: na.z,
      x1: nb.x,
      z1: nb.z,
      dx: ndx,
      dz: ndz,
      len,
      lane,
      speed,
      kind,
      sMin: na.radius,
      sMax: len - nb.radius,
      mx: (na.x + nb.x) / 2,
      mz: (na.z + nb.z) / 2,
    };
    edges.push({ ...base, id: forwardId, rev: reverseId });
    edges.push({
      ...base,
      id: reverseId,
      rev: forwardId,
      a: b,
      b: a,
      x0: nb.x,
      z0: nb.z,
      x1: na.x,
      z1: na.z,
      dx: -ndx,
      dz: -ndz,
      sMin: nb.radius,
      sMax: len - na.radius,
    });
    na.edges.push(forwardId);
    nb.edges.push(reverseId);
  };

  /* ---------- city grid ---------- */
  const cityNodes: number[][] = [];
  for (let iz = 0; iz < CITY.zs.length; iz++) {
    const row: number[] = [];
    for (let ix = 0; ix < CITY.xs.length; ix++) {
      row.push(getNode(CITY.xs[ix], CITY.zs[iz], STOP_CITY, false));
    }
    cityNodes.push(row);
  }

  // East-west streets.
  for (let iz = 0; iz < CITY.zs.length; iz++) {
    const speed = iz === 2 ? 14.5 : 13.0;
    for (let ix = 0; ix < CITY.xs.length - 1; ix++) {
      addPair(cityNodes[iz][ix], cityNodes[iz][ix + 1], 2.0, speed, "city");
    }
  }
  // North-south avenues.
  for (let ix = 0; ix < CITY.xs.length; ix++) {
    const speed = ix === 3 ? 15.5 : 13.4;
    for (let iz = 0; iz < CITY.zs.length - 1; iz++) {
      addPair(cityNodes[iz][ix], cityNodes[iz + 1][ix], 2.0, speed, "city");
    }
  }

  /* ---------- ring road ---------- */
  const ringNode = (x: number, z: number): number => getNode(x, z, STOP_RING, true);
  const ringSpeed = RING.speed;
  const ringLane = RING.lane;

  const north = [RING.xMin, ...RING_JUNCTIONS.north, RING.xMax].map((x) => ringNode(x, RING.zMin));
  const south = [RING.xMin, ...RING_JUNCTIONS.south, RING.xMax].map((x) => ringNode(x, RING.zMax));
  const east = [RING.zMin, ...RING_JUNCTIONS.east, RING.zMax].map((z) => ringNode(RING.xMax, z));
  const west = [RING.zMin, ...RING_JUNCTIONS.west, RING.zMax].map((z) => ringNode(RING.xMin, z));

  for (let i = 0; i < north.length - 1; i++) addPair(north[i], north[i + 1], ringLane, ringSpeed, "ring");
  for (let i = 0; i < south.length - 1; i++) addPair(south[i], south[i + 1], ringLane, ringSpeed, "ring");
  for (let i = 0; i < east.length - 1; i++) addPair(east[i], east[i + 1], ringLane, ringSpeed, "ring");
  for (let i = 0; i < west.length - 1; i++) addPair(west[i], west[i + 1], ringLane, ringSpeed, "ring");

  /* ---------- connectors ---------- */
  const xIndex: Record<number, number> = {};
  CITY.xs.forEach((x, i) => (xIndex[x] = i));
  const zIndex: Record<number, number> = {};
  CITY.zs.forEach((z, i) => (zIndex[z] = i));

  for (const x of RING_JUNCTIONS.north) {
    const c = cityNodes[0][xIndex[x]];
    const r = ringNode(x, RING.zMin);
    addPair(c, r, 2.0, 16.5, "connector");
  }
  for (const x of RING_JUNCTIONS.south) {
    const c = cityNodes[CITY.zs.length - 1][xIndex[x]];
    const r = ringNode(x, RING.zMax);
    addPair(c, r, 2.0, 16.5, "connector");
  }
  for (const z of RING_JUNCTIONS.east) {
    const c = cityNodes[zIndex[z]][CITY.xs.length - 1];
    const r = ringNode(RING.xMax, z);
    addPair(c, r, 2.0, 16.5, "connector");
  }
  for (const z of RING_JUNCTIONS.west) {
    const c = cityNodes[zIndex[z]][0];
    const r = ringNode(RING.xMin, z);
    addPair(c, r, 2.0, 16.5, "connector");
  }

  return { nodes, edges, cityNodes };
}

const MAX_CARS = 74;

export class TrafficSystem {
  readonly nodes: TrafficNode[];
  readonly edges: TrafficEdge[];
  readonly cars: TrafficCar[] = [];
  private rng: () => number;
  private readonly fleet: Fleet;
  private targetCount = 62;
  private topUpTimer = 2.5;
  private readonly cityEdgeIds: number[];
  private spawnAvoid: { x: number; z: number; r: number } | null = null;

  constructor(fleet: Fleet, seed = (Date.now() ^ 0x51f3a2) >>> 0) {
    this.fleet = fleet;
    this.rng = mulberry32(seed);
    const net = buildNetwork();
    this.nodes = net.nodes;
    this.edges = net.edges;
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
    }
    return false;
  }

  private chooseNext(edge: TrafficEdge, requester?: TrafficCar, requireClear = false): TrafficEdge | null {
    const node = this.nodes[edge.b];
    let options = node.edges.filter((id) => id !== edge.rev);
    if (options.length === 0) options = [edge.rev];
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

    const lane = edge.lane;
    const px = edge.x0 + edge.dx * s - edge.dz * lane;
    const pz = edge.z0 + edge.dz * s + edge.dx * lane;
    if (this.spawnAvoid) {
      const adx = px - this.spawnAvoid.x;
      const adz = pz - this.spawnAvoid.z;
      if (adx * adx + adz * adz < this.spawnAvoid.r * this.spawnAvoid.r) return null;
    }
    for (const c of this.cars) {
      const dx = c.vehicle.x - px;
      const dz = c.vehicle.z - pz;
      if (dx * dx + dz * dz < 49) return null;
    }

    const { type, color } = randomCar(this.rng);
    const vehicle = new Vehicle(type, color);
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
   * Ocean Avenue and Downtown so cars are cruising past from frame one.
   */
  spawnInitial(count = 62, focus?: { x: number; z: number }): void {
    this.targetCount = count;
    // Small safety bubble just around the player's parked Kestrel GT.
    this.spawnAvoid = focus ? { x: focus.x, z: focus.z, r: 11 } : null;

    // Seed visible Ocean Avenue & Downtown edges first so the opening scene is lively.
    for (const e of this.edges) {
      if (this.cars.length >= 10) break;
      const onOceanAve = Math.abs(e.x0 - -330) < 1 && Math.abs(e.x1 - -330) < 1 && e.mz > -20 && e.mz < 240;
      const onNearCross = Math.abs(e.z0 - 150) < 1 && Math.abs(e.z1 - 150) < 1 && e.mx < -100;
      if (onOceanAve || onNearCross) {
        this.spawnOnEdge(e);
      }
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

  /** Green light, and nobody inside whose path we would cut across. */
  private mayEnter(car: TrafficCar, node: TrafficNode, next: TrafficEdge, toLine: number): boolean {
    const e = car.edge, axis: Axis = Math.abs(e.dz) > 0.5 ? "ns" : "ew";
    if (node.ix >= 0) {
      const light = lightFor(node.ix, node.iz, axis);
      if (light === "red" || (light === "amber" && toLine > car.speed * 0.8 + 1)) return false;
    }
    const left = (f: TrafficEdge, t: TrafficEdge): boolean => t.dx * f.dz - t.dz * f.dx > 0.5;
    return node.users.every((u) => {
      const to = u.turn ? u.turn.next : u.plannedNext;
      return to !== null && to !== next && Math.abs(u.edge.dx * e.dz - u.edge.dz * e.dx) < 0.3 && !left(e, next) && !left(u.edge, to);
    });
  }

  update(
    dt: number,
    playerCar: Vehicle | null,
    avoid: { x: number; z: number },
    hazards: readonly RoadHazard[] = [],
  ): void {
    this.topUpTimer -= dt;
    if (this.topUpTimer <= 0) {
      this.topUpTimer = 3.0;
      this.topUp(avoid);
    }

    for (const car of this.cars) {
      if (car.state === "edge") this.updateOnEdge(car, dt, playerCar, hazards);
      else this.updateTurn(car, dt, playerCar, hazards);
      const v = car.vehicle;
      v.pitch = v.roll = v.y = 0;
      v.spin += (car.speed / v.spec.wheelR) * dt;
      v.braking = car.slowing;
    }
  }

  private updateOnEdge(
    car: TrafficCar,
    dt: number,
    playerCar: Vehicle | null,
    hazards: readonly RoadHazard[],
  ): void {
    const e = car.edge;
    const node = this.nodes[e.b];
    const distToStop = Math.max(0, e.sMax - car.s);
    const distToNode = e.len - car.s;

    // Car following on this lane (including cars just entering the junction ahead).
    let gap = Infinity;
    let isLeadOnEdge = true;
    for (const other of this.cars) {
      if (other === car || other.edge !== e) continue;
      if (other.state === "edge" && other.s > car.s) {
        isLeadOnEdge = false;
        const g = other.s - car.s - 5.1;
        if (g < gap) gap = g;
      } else if (other.state === "turn" && other.turn) {
        const virtualS = e.sMax + other.turn.dist;
        const g = virtualS - car.s - 5.1;
        if (g < gap) gap = g;
      }
    }

    // Only the lead car near the stop line claims the junction, and only if an exit is open.
    if (!car.reserved && isLeadOnEdge && distToStop < 26) {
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

    if (!car.reserved) {
      const vAllowed = Math.sqrt(2 * 6.8 * Math.max(0, distToStop - 0.15));
      target = Math.min(target, vAllowed + 0.45);
      if (distToStop < 0.1) target = 0;
    }

    // Slow down smoothly for a real corner.
    if (car.reserved && car.plannedNext) {
      const dot = clamp(e.dx * car.plannedNext.dx + e.dz * car.plannedNext.dz, -1, 1);
      const angle = Math.acos(dot);
      if (angle > 0.48 && distToNode < node.radius + 32) target = Math.min(target, 7.6);
    }

    if (gap < 17) {
      const vAllowed = Math.sqrt(2 * 3.8 * Math.max(0, gap - 1.5));
      target = Math.min(target, vAllowed);
      if (gap < 1.6) target = 0;
    }

    const cx = car.px();
    const cz = car.pz();

    // Yield behind the player's car when it sits in our path.
    if (playerCar) {
      const rx = playerCar.x - cx;
      const rz = playerCar.z - cz;
      const ahead = rx * e.dx + rz * e.dz;
      const lateral = rx * -e.dz + rz * e.dx;
      if (ahead > 0 && ahead < 18 && Math.abs(lateral) < 2.7) {
        const g = ahead - 5.0;
        target = Math.min(target, g > 0.5 ? Math.sqrt(2 * 4.8 * g) : 0);
      }
    }

    // Yield for people on foot and pedestrians crossing in front of the bumper.
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      const rx = h.x - cx;
      const rz = h.z - cz;
      const ahead = rx * e.dx + rz * e.dz;
      if (ahead <= 0.4 || ahead >= 24) continue;
      const lateral = Math.abs(rx * -e.dz + rz * e.dx);
      if (lateral < 1.55 + h.radius) {
        const g = ahead - (2.9 + h.radius);
        target = Math.min(target, g > 0.4 ? Math.sqrt(2 * 5.2 * g) : 0);
      }
    }

    car.slowing = target < car.speed - 0.5 || (car.speed < 0.3 && target < 0.3);
    car.speed += clamp(target - car.speed, -9 * dt, 3.4 * dt);
    if (car.speed < 0.02) car.speed = 0;

    const maxS = e.sMax;
    car.s = Math.min(maxS, car.s + car.speed * dt);
    car.yaw = Math.atan2(e.dx, e.dz);

    const v = car.vehicle;
    v.steerAngle *= Math.max(0, 1 - 6 * dt);
    v.x = car.px();
    v.z = car.pz();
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

    const dot = clamp(from.dx * next.dx + from.dz * next.dz, -1, 1);
    const angle = Math.acos(dot);
    const sharp = angle > 0.48;
    const k = sharp ? Math.max(2.6, this.nodes[from.b].radius * 0.62) : Math.max(2.0, from.len * 0.08);
    const p1 = { x: p0.x + from.dx * k, z: p0.z + from.dz * k };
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
    car.vehicle.x = p0.x;
    car.vehicle.z = p0.z;
    car.vehicle.yaw = car.yaw;
    car.vehicle.speed = car.speed;
  }

  private updateTurn(
    car: TrafficCar,
    dt: number,
    playerCar: Vehicle | null,
    hazards: readonly RoadHazard[],
  ): void {
    const turn = car.turn;
    if (!turn) {
      car.state = "edge";
      return;
    }
    let targetSpeed = turn.speedCap;

    // Yield mid-turn if anyone steps right in front of the car.
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    if (playerCar) {
      const rx = playerCar.x - car.vehicle.x;
      const rz = playerCar.z - car.vehicle.z;
      const ahead = rx * fx + rz * fz;
      const lat = Math.abs(rx * -fz + rz * fx);
      if (ahead > 0 && ahead < 10 && lat < 2.4) targetSpeed = Math.min(targetSpeed, ahead > 4.4 ? 3.5 : 0);
    }
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      const rx = h.x - car.vehicle.x;
      const rz = h.z - car.vehicle.z;
      const ahead = rx * fx + rz * fz;
      if (ahead <= 0.3 || ahead >= 9) continue;
      const lat = Math.abs(rx * -fz + rz * fx);
      if (lat < 1.5 + h.radius) targetSpeed = Math.min(targetSpeed, ahead > 2.8 + h.radius ? 2.5 : 0);
    }

    car.speed += clamp(targetSpeed - car.speed, -10.5 * dt, 4.8 * dt);
    if (car.speed < 0.02) car.speed = 0;
    turn.dist += car.speed * dt;
    const t = clamp(turn.dist / turn.length, 0, 1);
    const p = bezier(turn.p0, turn.p1, turn.p2, turn.p3, t);
    const tan = bezierTangent(turn.p0, turn.p1, turn.p2, turn.p3, t);
    const targetYaw = Math.atan2(tan.x, tan.z);
    const v = car.vehicle, before = car.yaw;
    car.yaw = dampAngle(car.yaw, targetYaw, 11, dt);
    // Point the front wheels where the curve goes.
    if (car.speed > 0.3) {
      const bend = Math.atan2(Math.sin(car.yaw - before), Math.cos(car.yaw - before)) / (car.speed * dt);
      v.steerAngle += (clamp(Math.atan(v.spec.wheelBase * bend), -0.55, 0.55) - v.steerAngle) * Math.min(1, 9 * dt);
    }
    car.slowing = targetSpeed < car.speed - 0.5;
    v.x = p.x;
    v.z = p.z;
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
      car.yaw = Math.atan2(turn.next.dx, turn.next.dz);
      v.x = car.px();
      v.z = car.pz();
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


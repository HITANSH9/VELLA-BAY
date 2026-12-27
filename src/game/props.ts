import * as THREE from "three";
import { GeoBucket, rgb, type RGB } from "./geo";
import { BLOCKS, BOARDWALK, HIGHWAY, HIGHWAY_EXITS, JUNCTIONS, KERB, PIER, SKYLINE, VENUES, inCanal, isRoadAt, venueLocal } from "./layout";
import { groundY, terrainHeight } from "./terrain";
import { InstancePool, type PoolItem, type PoolPart } from "./pools";
import { lightFor, type Axis } from "./signals";
import { buildSigns } from "./signs";
import type { ArtLibrary } from "./textures";

/** Street furniture, traffic lights and everything a car can knock over. */

interface Prop {
  x: number;
  z: number;
  r: number;
  /** Trees and signals' neighbours stop a car dead; the rest topples. */
  solid: boolean;
  pool: InstancePool | null;
  i: number;
  down: boolean;
  /** Where it stood, how long it is, and how long it has been lying there. */
  y: number;
  tall: number;
  age: number;
}

/** Seconds before the city puts something back up, and the limit when the player is watching. */
const REPAIR = 45;
const REPAIR_SEEN = 90;

interface Falling {
  p: Prop;
  dx: number;
  dz: number;
  ang: number;
  w: number;
  v: number;
  base: THREE.Quaternion;
}

const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class PropField {
  private readonly cells = new Map<number, Prop[]>();
  private readonly falling: Falling[] = [];
  private readonly broken: Prop[] = [];
  private check = 0;
  /** Set by the game: is anybody or any car standing in this circle? */
  occupied: (x: number, z: number, r: number) => boolean = () => false;
  /** Set by the game: can the player see this spot right now? */
  watched: (x: number, z: number) => boolean = () => false;

  /** True while something is still toppling. */
  get moving(): boolean {
    return this.falling.length > 0;
  }

  private key(x: number, z: number): number {
    return Math.floor((x + 2000) / 12) * 4096 + Math.floor((z + 2000) / 12);
  }

  add(x: number, z: number, r: number, solid: boolean, pool: InstancePool | null = null, i = 0, tall = 1): void {
    const k = this.key(x, z);
    const p: Prop = { x, z, r, solid, pool, i, down: false, y: pool ? pool.items[i].y : 0, tall, age: 0 };
    // Large rocks reach into the squares around them.
    const wide = r > 1.5 ? r : 0;
    const keys = wide ? new Set([k, this.key(x - r, z - r), this.key(x + r, z - r), this.key(x - r, z + r), this.key(x + r, z + r)]) : [k];
    for (const c of keys) {
      const list = this.cells.get(c);
      if (list) list.push(p);
      else this.cells.set(c, [p]);
    }
  }

  near(x: number, z: number, r: number, fn: (p: Prop) => void): void {
    for (let a = Math.floor((x - r + 2000) / 12); a <= Math.floor((x + r + 2000) / 12); a++) {
      for (let b = Math.floor((z - r + 2000) / 12); b <= Math.floor((z + r + 2000) / 12); b++) {
        for (const p of this.cells.get(a * 4096 + b) ?? []) {
          if (!p.down && Math.abs(p.x - x) < r + p.r && Math.abs(p.z - z) < r + p.r) fn(p);
        }
      }
    }
  }

  /** Topple a prop in the direction it was hit. */
  knock(p: Prop, vx: number, vz: number): void {
    const s = Math.hypot(vx, vz) || 1;
    p.down = true;
    p.age = 0;
    if (!p.pool) return;
    this.broken.push(p);
    const it = p.pool.items[p.i];
    this.falling.push({ p, dx: vx / s, dz: vz / s, ang: 0.12, w: 0.8 + s * 0.09, v: Math.min(9, s * 0.4), base: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.rot) });
  }

  update(dt: number): void {
    for (let k = this.falling.length - 1; k >= 0; k--) {
      const f = this.falling[k];
      const it = (f.p.pool as InstancePool).items[f.p.i];
      f.w += Math.sin(f.ang) * 7 * dt;
      f.ang += f.w * dt;
      if (f.ang > 1.5) {
        f.ang = 1.5;
        f.w = f.w > 1.2 ? -f.w * 0.22 : 0;
      }
      f.v = Math.max(0, f.v - 9 * dt);
      it.x += f.dx * f.v * dt;
      it.z += f.dz * f.v * dt;
      it.q = _q.setFromAxisAngle(_axis.set(f.dz, 0, -f.dx), f.ang).multiply(f.base).clone();
      (f.p.pool as InstancePool).touch(f.p.i);
      if (f.w === 0 && f.v === 0) this.falling.splice(k, 1);
    }
    for (const p of this.broken) p.age += dt;
    this.check -= dt;
    if (this.check > 0) return;
    this.check = 0.5;
    for (let k = this.broken.length - 1; k >= 0; k--) if (this.repair(this.broken[k])) this.broken.splice(k, 1);
  }

  /** Stand a broken prop back up, once the spot it belongs in is empty. */
  private repair(p: Prop): boolean {
    if (p.age < REPAIR || (p.age < REPAIR_SEEN && this.watched(p.x, p.z))) return false;
    if (this.occupied(p.x, p.z, p.r + 0.25) || this.broken.some((o) => o !== p && this.covers(o, p.x, p.z, p.r + 0.2))) return false;
    const pool = p.pool as InstancePool, it = pool.items[p.i], f = this.falling.findIndex((q) => q.p === p);
    if (f >= 0) this.falling.splice(f, 1);
    it.x = p.x;
    it.y = p.y;
    it.z = p.z;
    it.q = undefined;
    p.down = false;
    pool.touch(p.i);
    return true;
  }

  /** Does the fallen prop `o` lie across this spot? */
  private covers(o: Prop, x: number, z: number, r: number): boolean {
    const it = (o.pool as InstancePool).items[o.i];
    if (!it.q) return false;
    const d = _axis.set(0, o.tall * it.s, 0).applyQuaternion(it.q), l = d.x * d.x + d.z * d.z || 1;
    const t = Math.max(0, Math.min(1, ((x - it.x) * d.x + (z - it.z) * d.z) / l));
    return Math.hypot(it.x + d.x * t - x, it.z + d.z * t - z) < r + 0.1;
  }
}

/* ------------------------------------------------------------------ */
/*  Shapes                                                             */
/* ------------------------------------------------------------------ */

function shape(fn: (g: GeoBucket) => void): THREE.BufferGeometry {
  const g = new GeoBucket();
  fn(g);
  return g.build();
}

const STEEL = rgb("#4b5457");
const DARK = rgb("#202629");
const LENS: RGB = [2.6, 2.35, 1.8];

/** Soft round falloff, white-hot in the middle: the pool a lamp throws on the road. */
const glowTex = (): THREE.Texture => {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - 31.5, y - 31.5) / 31.5;
    const a = Math.max(0, 1 - d);
    const i = (y * n + x) * 4;
    data[i] = 255; data[i + 1] = 214; data[i + 2] = 150; data[i + 3] = Math.round(a * a * 255);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.needsUpdate = true;
  return t;
};

const lampGeo = (): THREE.BufferGeometry => shape((g) => {
  g.cyl(0, 0, 0, 0.2, 0.17, 0.55, 8, DARK);
  g.cyl(0, 0.55, 0, 0.1, 0.065, 7, 8, STEEL);
  g.box(0, 7.42, 0.55, 0.08, 0.08, 1.2, STEEL, { bottom: true });
  g.box(0, 7.56, 1.55, 0.07, 0.07, 1.1, STEEL, { bottom: true });
  g.box(0, 7.5, 2.35, 0.32, 0.14, 0.8, DARK, { bottom: true });
  g.box(0, 7.46, 2.35, 0.22, 0.05, 0.58, LENS, { bottom: true });
});

/** Signal faces +Z; the mast arm reaches out over the lane towards −X. */
const signalGeo = (): THREE.BufferGeometry => shape((g) => {
  g.cyl(0, 0, 0, 0.2, 0.18, 0.4, 8, DARK);
  g.cyl(0, 0.4, 0, 0.12, 0.09, 5.5, 8, STEEL);
  g.box(-3.1, 5.5, 0, 6.3, 0.12, 0.12, STEEL, { bottom: true });
  for (const [x, y] of [[-6, 4.62], [-0.32, 2.9]] as const) {
    g.box(x, y, 0, 0.42, 1.18, 0.05, rgb("#a87c22"), { bottom: true });
    g.box(x, y + 0.06, 0.12, 0.3, 1.06, 0.22, DARK, { bottom: true });
    for (let k = 0; k < 3; k++) g.box(x, y + 0.36 + k * 0.35, 0.3, 0.27, 0.03, 0.16, DARK, { bottom: true });
  }
});

const hydrantGeo = (): THREE.BufferGeometry => shape((g) => {
  const c = rgb("#b5362a");
  g.cyl(0, 0, 0, 0.17, 0.17, 0.08, 10, DARK);
  g.cyl(0, 0.08, 0, 0.12, 0.12, 0.5, 10, c);
  g.cyl(0, 0.58, 0, 0.145, 0.03, 0.17, 10, c);
  g.box(0, 0.36, 0, 0.44, 0.13, 0.13, rgb("#d9d2c2"), { bottom: true });
  g.box(0, 0.36, 0.1, 0.13, 0.13, 0.2, rgb("#d9d2c2"), { bottom: true });
});

const binGeo = (): THREE.BufferGeometry => shape((g) => {
  g.cyl(0, 0, 0, 0.27, 0.32, 0.86, 12, rgb("#2f4d3f"));
  g.cyl(0, 0.86, 0, 0.35, 0.33, 0.06, 12, DARK);
  g.cyl(0, 0.92, 0, 0.2, 0.2, 0.012, 12, rgb("#0c0f0e"));
});

const mailGeo = (): THREE.BufferGeometry => shape((g) => {
  const c = rgb("#2a4a78");
  for (const x of [-0.2, 0.2]) for (const z of [-0.18, 0.18]) g.box(x, 0, z, 0.06, 0.2, 0.06, DARK);
  g.box(0, 0.2, 0, 0.52, 0.8, 0.5, c, { bottom: true });
  g.box(0, 1, 0, 0.46, 0.13, 0.42, c);
  g.box(0, 0.86, 0.255, 0.36, 0.05, 0.02, DARK);
});

const meterGeo = (): THREE.BufferGeometry => shape((g) => {
  g.cyl(0, 0, 0, 0.04, 0.035, 1.12, 6, STEEL);
  g.box(0, 1.12, 0, 0.17, 0.3, 0.12, rgb("#77807f"));
  g.box(0, 1.27, 0.062, 0.1, 0.08, 0.01, rgb("#bcd0c0"));
});

const newsGeo = (): THREE.BufferGeometry => shape((g) => {
  for (const [x, c] of [[-0.31, "#c8462f"], [0.31, "#d9a432"]] as const) {
    g.box(x, 0, 0, 0.5, 0.18, 0.4, DARK);
    g.box(x, 0.18, 0, 0.54, 0.82, 0.46, rgb(c));
    g.box(x, 0.58, 0.232, 0.42, 0.32, 0.012, rgb("#e8e2d2"));
  }
});

const benchGeo = (): THREE.BufferGeometry => shape((g) => {
  const wood = rgb("#8c6238");
  for (const x of [-0.95, 0.95]) {
    g.box(x, 0, 0.02, 0.06, 0.44, 0.44, DARK);
    g.box(x, 0.44, -0.22, 0.06, 0.48, 0.06, DARK);
  }
  for (const z of [-0.14, 0.02, 0.18]) g.box(0, 0.44, z, 2.2, 0.05, 0.13, wood, { bottom: true });
  for (const y of [0.6, 0.78]) g.box(0, y, -0.25, 2.2, 0.12, 0.045, wood, { bottom: true });
});

const shelterGeo = (): THREE.BufferGeometry => shape((g) => {
  for (const x of [-1.75, 1.75]) for (const z of [-0.6, 0.55]) g.box(x, 0, z, 0.08, 2.5, 0.08, DARK);
  g.box(0, 2.5, 0, 3.8, 0.12, 1.5, DARK, { bottom: true });
  g.box(0, 0.3, -0.62, 3.4, 2.1, 0.03, rgb("#7fa3ac"));
  g.box(-1.76, 0.3, 0, 0.03, 2.1, 1.05, rgb("#e0793a"));
  g.box(0, 0.46, -0.32, 2.6, 0.06, 0.36, rgb("#8c6238"), { bottom: true });
});

const barrierGeo = (): THREE.BufferGeometry => shape((g) => {
  const c = rgb("#a9b0b0");
  for (const z of [-1.3, 1.3]) g.box(0, -0.3, z, 0.1, 1, 0.12, STEEL);
  for (const [y, x] of [[0.42, 0.09], [0.6, 0.09], [0.51, 0.06]]) g.box(x, y, 0, 0.05, 0.12, 4.02, c, { bottom: true });
});

const escapeGeo = (): THREE.BufferGeometry => shape((g) => {
  const c = rgb("#23282a");
  g.box(0, 0, 0.55, 3, 0.05, 1.05, c, { bottom: true });
  for (const y of [0.5, 1]) {
    g.box(0, y, 1.06, 3, 0.04, 0.04, c, { bottom: true });
    for (const x of [-1.48, 1.48]) g.box(x, y, 0.55, 0.04, 0.04, 1.05, c, { bottom: true });
  }
  for (let k = 0; k < 7; k++) g.box(-1.48 + k * 0.493, 0, 1.06, 0.03, 1, 0.03, c);
  // Ladder up to the next landing.
  for (let k = 0; k < 9; k++) g.box(-0.95 + k * 0.2, 0.2 + k * 0.36, 0.42, 0.26, 0.04, 0.5, c, { bottom: true });
});

const tankGeo = (): THREE.BufferGeometry => shape((g) => {
  const wood = rgb("#7a5a3e");
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.box(x, 0, z, 0.16, 2.8, 0.16, DARK);
  g.box(0, 1.5, 1, 2.1, 0.1, 0.1, DARK);
  g.box(0, 1.5, -1, 2.1, 0.1, 0.1, DARK);
  g.box(0, 2.8, 0, 2.8, 0.14, 2.8, DARK, { bottom: true });
  g.cyl(0, 2.94, 0, 1.5, 1.42, 2.9, 14, wood, false);
  for (const y of [3.4, 4.3, 5.2]) g.cyl(0, y, 0, 1.52, 1.52, 0.07, 14, DARK, false);
  g.cyl(0, 5.84, 0, 1.66, 0.06, 1.05, 14, rgb("#4d4a44"));
});

const unitGeo = (): THREE.BufferGeometry => shape((g) => {
  const c = rgb("#9ba19f");
  g.box(0, 0.12, 0, 1.5, 0.95, 1.1, c);
  g.cyl(0, 1.07, 0, 0.42, 0.42, 0.07, 12, DARK);
  for (let k = 0; k < 5; k++) g.box(0, 0.26 + k * 0.15, 0.56, 1.3, 0.04, 0.02, rgb("#5b6263"));
  g.box(0.95, 0.05, 0.2, 0.5, 0.22, 0.22, c);
});

const antennaGeo = (): THREE.BufferGeometry => shape((g) => {
  const c = rgb("#394046");
  g.box(0, 0, 0, 0.85, 0.3, 0.85, c);
  g.cyl(0, 0.28, 0, 0.1, 0.045, 5.4, 6, c, false);
  for (const [y, len] of [[3.5, 1.9], [4.25, 1.5], [4.9, 1.05]] as const) {
    g.box(0, y, 0, len, 0.05, 0.05, c, { bottom: true });
    g.box(0, y, 0, 0.05, 0.05, len, c, { bottom: true });
  }
  for (const [x, z] of [[0.55, 0.4], [-0.5, 0.45]] as const) g.cyl(x, 0.25, z, 0.035, 0.02, 2.1, 5, c, false);
  g.box(0, 5.68, 0, 0.3, 0.22, 0.3, rgb("#7d858a"));
});

const containerGeo = (): THREE.BufferGeometry => shape((g) => {
  g.box(0, 0, 0, 2.44, 2.6, 6.1, [1, 1, 1]);
  for (const s of [-1, 1]) for (let k = 0; k < 14; k++) g.box(s * 1.235, 0.15, -2.8 + k * 0.43, 0.05, 2.3, 0.16, [0.72, 0.72, 0.72]);
  g.box(0, 0.1, 3.07, 2.2, 2.4, 0.05, [0.8, 0.8, 0.8]);
});

/* ------------------------------------------------------------------ */
/*  Traffic lights                                                     */
/* ------------------------------------------------------------------ */

interface SignalSpot extends PoolItem {
  ix: number;
  iz: number;
  axis: Axis;
}

const LIGHTS = { red: [2, new THREE.Color(3.2, 0.16, 0.08)], amber: [1, new THREE.Color(3.2, 1.5, 0.12)], green: [0, new THREE.Color(0.12, 2.6, 0.9)] } as const;

class SignalLamps {
  readonly mesh: THREE.InstancedMesh;
  private t = 0;
  private readonly d = new THREE.Object3D();
  private readonly c = new THREE.Color();

  constructor(private readonly spots: readonly SignalSpot[]) {
    this.mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.125, 14), new THREE.MeshBasicMaterial({ toneMapped: false }), spots.length * 2);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  update(dt: number, x: number, z: number, moving: boolean): void {
    this.t -= dt;
    if (this.t > 0 && !moving) return;
    this.t = 0.2;
    let n = 0;
    for (const s of this.spots) {
      if (Math.abs(s.x - x) > 260 || Math.abs(s.z - z) > 260) continue;
      const [slot, color] = LIGHTS[lightFor(s.ix, s.iz, s.axis)];
      const c = Math.cos(s.rot), w = Math.sin(s.rot);
      // Knocked over: the lamps go down with the pole, flicker as the cable tears, then stay dark.
      const live = !s.q || (_axis.set(0, 1, 0).applyQuaternion(s.q).y > 0.35 && Math.random() < 0.55);
      this.c.copy(color).multiplyScalar(live ? 1 : 0.035);
      for (const [lx, ly] of [[-6, 4.62], [-0.32, 2.9]] as const) {
        const lz = 0.235;
        if (s.q) {
          this.d.quaternion.copy(s.q);
          this.d.position.set(lx, ly + 0.24 + slot * 0.35, lz).applyQuaternion(s.q);
          this.d.position.x += s.x;
          this.d.position.y += s.y;
          this.d.position.z += s.z;
        } else {
          this.d.position.set(s.x + lx * c + lz * w, s.y + ly + 0.24 + slot * 0.35, s.z - lx * w + lz * c);
          this.d.rotation.set(0, s.rot, 0);
        }
        this.d.updateMatrix();
        this.mesh.setMatrixAt(n, this.d.matrix);
        this.mesh.setColorAt(n, this.c);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/*  Placement                                                          */
/* ------------------------------------------------------------------ */

export interface StreetSet {
  pools: InstancePool[];
  trees: Array<{ x: number; z: number }>;
  benches: Array<{ x: number; y: number; z: number; yaw: number }>;
  update(dt: number, x: number, z: number): void;
  /** Lamp lenses and their pools on the tarmac: nightfall (d) and rain (wet). */
  setDark(d: number, wet?: number): void;
}

export interface PropInput {
  escapes: PoolItem[];
  tanks: PoolItem[];
  units: PoolItem[];
  antennas: PoolItem[];
  containers: PoolItem[];
  /** Extra benches placed by parks. */
  parkBenches: PoolItem[];
}

export function buildProps(parent: THREE.Object3D, art: ArtLibrary, field: PropField, input: PropInput, rnd: () => number): StreetSet {
  const lamps: PoolItem[] = [], signals: SignalSpot[] = [], hydrants: PoolItem[] = [], bins: PoolItem[] = [], mail: PoolItem[] = [];
  const meters: PoolItem[] = [], news: PoolItem[] = [], barriers: PoolItem[] = [], benches: PoolItem[] = [...input.parkBenches], shelters: PoolItem[] = [];
  const trees: Array<{ x: number; z: number }> = [];
  const it = (x: number, z: number, rot: number, s = 1): PoolItem => ({ x, y: KERB, z, rot, s });

  // Nothing stands between a shop's door and the kerb.
  const doorway = (x: number, z: number, wide = 3.4): boolean => VENUES.some((v) => {
    const [lx, lz] = venueLocal(v, x, z);
    return Math.abs(lx) < wide && lz > 0 && lz < 14;
  });
  for (const { cx, cz, hx, hz, kind } of BLOCKS) {
    const leafy = kind === "industrial" || kind === "yard" ? 0.25 : kind === "downtown" ? 0.6 : 0.82;
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const rot = Math.atan2(nx, nz), depth = nx ? hx : hz, side = nx ? hz : hx;
      // One set of street furniture for roughly every ninety metres of kerb.
      const sets = Math.max(1, Math.round(side / 47)), k = side / sets / 47;
      for (let q = 0; q < sets; q++) {
        const from = -side + ((q * 2 + 1) * side) / sets;
        const p = (t: number, back = 1.1): [number, number] => [cx + nx * (depth - back) + nz * (from + t * k), cz + nz * (depth - back) - nx * (from + t * k)];
        const put = (list: PoolItem[], t: number, chance: number, back?: number, turn = 0): void => {
          if (rnd() < chance) {
            const [x, z] = p(t, back);
            if (!doorway(x, z)) list.push(it(x, z, rot + turn));
          }
        };
        put(lamps, -20, 1);
        put(lamps, 20, 1);
        for (const t of [-30, -9.5, 9.5, 30]) if (rnd() < leafy) {
          const [x, z] = p(t + (rnd() - 0.5) * 2, 1.6);
          if (!doorway(x, z, 11)) trees.push({ x, z });
        }
        put(bins, -34, 0.55);
        put(bins, 25.5, 0.4);
        put(mail, -25, 0.22);
        put(news, 34, 0.24);
        put(hydrants, -14.5, 0.4);
        put(meters, 14.5, 0.6);
        put(meters, -4.6, 0.4);
        const mid = rnd();
        if (kind === "canal" && nz) put(benches, 1.5, 0.8, 4.9);
        else if (mid < 0.14) put(shelters, 1.5, 1, 1.9);
        else if (mid < 0.44) put(benches, 1.5, 1, 1.5, Math.PI);
      }
    }
  }

  // Promenade: benches face the sea, lamps lean over Ocean Drive.
  const clear = (z: number, m: number): boolean => Math.abs(z - PIER.z) > 7 + m && JUNCTIONS.every((j) => j.ix > 0 || Math.abs(z - j.z) > j.hz + m) && !inCanal(BOARDWALK.x0 - 2, z, m);
  for (let z = BOARDWALK.z0 + 14; z < BOARDWALK.z1; z += 24) if (clear(z, 3) && Math.hypot(z - 158.5, 0) > 7) lamps.push(it(-339.2, z, Math.PI / 2));
  for (let z = BOARDWALK.z0 + 22; z < BOARDWALK.z1; z += 28) if (clear(z, 1) && !doorway(-350.2, z, 9)) benches.push(it(-350.2, z, -Math.PI / 2));
  for (let z = BOARDWALK.z0 + 36; z < BOARDWALK.z1; z += 56) if (clear(z, 1) && !doorway(-350.2, z)) bins.push(it(-350.2, z, 0));
  // Highway lighting on the outer shoulder, away from the city.
  for (let s = 40; s < HIGHWAY.length - 30; s += 50) {
    const p = HIGHWAY.at(s), off = HIGHWAY.half + 1.2, x = p.x + p.dz * off, z = p.z - p.dx * off;
    if (!isRoadAt(x, z)) lamps.push({ x, y: groundY(x, z) - 0.15, z, rot: Math.atan2(-p.dz, p.dx), s: 1.1 });
  }
  // Steel barriers: on the outside of the mountain road, and wherever the highway bends towards a drop.
  const rail = (path: typeof HIGHWAY, from: number, to: number, side: 1 | -1): void => {
    for (let s = from; s < to; s += 4) {
      const p = path.at(s + 2), off = (path.half + 0.9) * side, x = p.x - p.dz * off, z = p.z + p.dx * off;
      if (HIGHWAY_EXITS.some((e) => Math.hypot(e.x - x, e.z - z) < 24) || (path === HIGHWAY && isRoadAt(x - p.dz * side * 3, z + p.dx * side * 3))) continue;
      barriers.push({ x, y: p.y - 0.12, z, rot: Math.atan2(p.dx, p.dz), s: 1 });
      for (const d of [-1.4, 0, 1.4]) field.add(x + p.dx * d, z + p.dz * d, 0.5, true);
    }
  };
  for (let s = 26; s < SKYLINE.length - 24; s += 4) for (const side of [1, -1] as const) {
    const p = SKYLINE.at(s), x = p.x - p.dz * side * 22, z = p.z + p.dx * side * 22;
    if (p.y - terrainHeight(x, z) > 2.5) rail(SKYLINE, s, s + 3, side);
  }

  const signs = buildSigns(art.city.metal, doorway);
  for (const j of JUNCTIONS) {
    if (j.arms < 3) continue;
    // Each entry: the way a driver is heading, and whether that road exists.
    for (const [fx, fz, on] of [[0, 1, j.n], [0, -1, j.s], [1, 0, j.w], [-1, 0, j.e]] as const) {
      if (!on) continue;
      // Far right-hand corner as seen by the approaching driver.
      const sx = fx - fz, sz = fz + fx, x = j.x + sx * (j.hx + 2.2), z = j.z + sz * (j.hz + 2.2);
      signals.push({ x, y: groundY(x, z), z, rot: Math.atan2(-fx, -fz), s: 1, ix: j.ix, iz: j.iz, axis: fz !== 0 ? "ns" : "ew", cell: fz !== 0 ? signs.street(j.iz) : signs.avenue(j.ix) });
    }
  }

  const metal = art.city.metal, trim = art.city.trim;
  const pools: InstancePool[] = [];
  const pool = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, items: PoolItem[], radius: number, hit: number, cast = true, tinted = false, tall = 1, more: PoolPart[] = []): InstancePool => {
    const p = new InstancePool(name, [{ geo, mat, cast, tinted }, ...more], items, radius);
    if (hit > 0) items.forEach((q, i) => field.add(q.x, q.z, hit, false, p, i, tall));
    parent.add(p.group);
    pools.push(p);
    return p;
  };
  const lampLens = new THREE.MeshBasicMaterial({ toneMapped: false });
  lampLens.color.setRGB(0.045, 0.055, 0.065);
  const lampPool = new THREE.MeshBasicMaterial({
    map: glowTex(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
    color: new THREE.Color(1, 0.72, 0.42),
  });
  const lensGeo = new THREE.BoxGeometry(0.26, 0.07, 0.64);
  lensGeo.translate(0, 7.46, 2.35);
  const poolGeo = new THREE.CircleGeometry(4.4, 24).rotateX(-Math.PI / 2);
  poolGeo.translate(0, 0.08, 2.35);
  pool("lamps", lampGeo(), metal, lamps, 380, 0.14, true, false, 7.5, [
    { geo: lensGeo, mat: lampLens, cast: false },
    { geo: poolGeo, mat: lampPool, cast: false },
  ]);
  pool("signals", signalGeo(), metal, signals, 330, 0.16, true, false, 5.9, [signs.hanger(signals.length)]);
  for (const s of signs.sets) pool(s.name, s.parts[0].geo, s.parts[0].mat, s.items, s.radius, s.hit, true, false, s.tall, s.parts.slice(1));
  pool("hydrants", hydrantGeo(), trim, hydrants, 130, 0.2);
  pool("bins", binGeo(), trim, bins, 130, 0.32);
  pool("mail", mailGeo(), trim, mail, 140, 0.34);
  pool("meters", meterGeo(), metal, meters, 110, 0.08);
  pool("news", newsGeo(), trim, news, 130, 0.42);
  pool("benches", benchGeo(), trim, benches, 170, 0.5);
  pool("shelters", shelterGeo(), metal, shelters, 230, 0.9, true, false, 2.6);
  pool("barriers", barrierGeo(), metal, barriers, 420, 0);
  pool("escapes", escapeGeo(), metal, input.escapes, 210, 0);
  pool("tanks", tankGeo(), trim, input.tanks, 900, 0);
  pool("units", unitGeo(), metal, input.units, 420, 0, false);
  pool("antennas", antennaGeo(), metal, input.antennas, 900, 0, false);
  pool("containers", containerGeo(), trim, input.containers, 420, 0, true, true);

  // Soil pits belong to street trees only.
  pool("pits", shape((g) => g.floor(-0.7, -0.7, 0.7, 0.7, 0.012, 3, rgb("#54442f"))), trim, trees.map((t) => it(t.x, t.z, 0)), 200, 0, false);

  const lights = new SignalLamps(signals);
  parent.add(lights.mesh);

  const seats: StreetSet["benches"] = [];
  for (const b of benches) {
    for (const o of [-0.55, 0.55]) {
      const c = Math.cos(b.rot), s = Math.sin(b.rot);
      seats.push({ x: b.x + o * c + 0.06 * s, y: b.y, z: b.z - o * s + 0.06 * c, yaw: b.rot });
    }
  }
  return {
    pools, trees, benches: seats,
    update: (dt, x, z) => lights.update(dt, x, z, field.moving),
    setDark: (d: number, wet = 0): void => {
      lampLens.color.setRGB(0.045 + 4.4 * d + 0.8 * wet, 0.055 + 2.9 * d + 0.5 * wet, 0.065 + 1.4 * d + 0.24 * wet);
      lampPool.opacity = Math.min(0.62, 0.4 * d + 0.2 * wet);
    },
  };
}

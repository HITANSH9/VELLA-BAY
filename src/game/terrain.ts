import { Color } from "three";
import { BEACH_PAD_Y, HELIPADS, HIGHWAY, LINKS, PIER, SKYLINE, SUMMIT, inCanal, kerbAt } from "./layout";

/**
 * Vela Bay — terrain, coastline, biome colours and seeded randomness.
 * Pure math (apart from THREE.Color) so it can be reused by the minimap renderer.
 */

export const WATER_Y = -1.25;
export const SEA_FLOOR = -7.4;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Hermite smoothstep with explicit edges. */
export function sstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/* ------------------------------------------------------------------ */
/*  Noise                                                              */
/* ------------------------------------------------------------------ */

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise in [0,1]. */
export function vnoise(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Fractal value noise in about [-1,1]. */
export function fbm(x: number, z: number, octaves = 4, lacunarity = 2.02, gain = 0.5, seed = 7): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += (vnoise(x * freq, z * freq, seed + i * 31) * 2 - 1) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged noise in [0,1] — good for mountain silhouettes. */
export function ridged(x: number, z: number, octaves = 4, lacunarity = 2.05, gain = 0.5, seed = 23): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(vnoise(x * freq, z * freq, seed + i * 17) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/* ------------------------------------------------------------------ */
/*  Coastline + terrain                                                */
/* ------------------------------------------------------------------ */

/** X position of the shoreline curve (west of the city). */
export function coastX(z: number): number {
  return -455 + 22 * Math.sin(z * 0.011 + 0.4) + 9 * Math.sin(z * 0.031 + 1.1);
}

/** Approximate world X at which the sand disappears under the water. */
export function waterlineX(z: number): number {
  return coastX(z) + 10;
}

/* --- mountains: raised as sharp ridges, then worn down by rain --- */

/** The hills are worked out once on a grid; everything else asks the grid. */
export const HILL_GRID = { x0: -1300, z0: -1300, step: 10, n: 261 } as const;
let relief: Float32Array | null = null;

/** Metres outside the loop of the highway and the beach; 0 inside. */
function outside(x: number, z: number, ring: ReadonlyArray<readonly [number, number]>): number {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j], dx = bx - ax, dz = bz - az;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2);
  }
  return inside ? 0 : Math.sqrt(best);
}

/** Gradient noise, about −1 … 1. Its creases run in every direction, unlike those of plain value noise. */
function gnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const g = (i: number, j: number): number => {
    const a = vnoise(ix + i, iz + j, seed) * Math.PI * 14;
    return Math.cos(a) * (fx - i) + Math.sin(a) * (fz - j);
  };
  return lerp(lerp(g(0, 0), g(1, 0), u), lerp(g(0, 1), g(1, 1), u), v) * 1.5;
}

/** Sharp crests that branch: each finer layer is strongest where the coarser one is already high. */
function crests(x: number, z: number, seed: number): number {
  const wx = x + 46 * gnoise(x * 0.006, z * 0.006, seed + 3), wz = z + 46 * gnoise(x * 0.006, z * 0.006, seed + 4);
  let sum = 0, amp = 0.56, f = 0.0031, prev = 1, px = wx, pz = wz;
  for (let i = 0; i < 6; i++) {
    let n = Math.max(0, 1 - Math.abs(gnoise(px * f, pz * f, seed + i * 17)) * 1.25);
    n *= n * prev;
    sum += n * amp;
    prev = Math.min(1, n * 1.9);
    f *= 2.07;
    amp *= 0.5;
    // Turn each layer so they never line up.
    [px, pz] = [px * 0.8 - pz * 0.6, px * 0.6 + pz * 0.8];
  }
  return sum;
}

function buildRelief(): Float32Array {
  const { x0, z0, step, n } = HILL_GRID, h = new Float32Array(n * n), far = new Float32Array(n * n), lift = new Float32Array(n * n), hard = new Float32Array(n * n);
  const ring: Array<readonly [number, number]> = [...HIGHWAY.pts.filter((_, i) => i % 2 === 0 || i === HIGHWAY.pts.length - 1).map((p) => [p.x, p.z] as const), [-640, 430], [-640, -258], [-345, -258]];
  const east = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = x0 + i * step, z = z0 + j * step, d = outside(x, z, ring), k = j * n + i;
    far[k] = d;
    if (d === 0 || x < coastX(z) - 10) {
      far[k] = 0;
      continue;
    }
    // Tall in the north, red tablelands in the east, low hills in the south.
    const north = sstep(160, -330, z), dry = (east[k] = sstep(560, 760, x) * (1 - north)), c = crests(x, z, 23), rise = sstep(0, 260, d);
    lift[k] = (0.25 + rise * lerp(lerp(0.42, 0.62, dry), 1.3, north)) * (0.45 + 1.7 * c);
    // Soft and hard rock in patches: this is what bends the valleys.
    hard[k] = 0.62 + 0.75 * fbm(x * 0.009, z * 0.009, 3, 2, 0.5, 71);
    h[k] = d * 0.05 + 26 * c * rise + 5 * fbm(x * 0.03, z * 0.03, 3, 2, 0.5, 77);
  }
  carve(h, n, far, lift, hard);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = x0 + i * step, z = z0 + j * step, d = far[k];
    if (d === 0) {
      h[k] = 0;
      continue;
    }
    let y = h[k];
    // Harder layers stand out as ledges in the tablelands.
    if (east[k] > 0) {
      const q = y / 21, f = q - Math.floor(q);
      y = lerp(y, (Math.floor(q) + sstep(0.5, 0.95, f)) * 21, east[k] * 0.85);
    }
    // Broken rock on the crests.
    y += sstep(12, 90, y) * 23 * (crests(x * 4.2, z * 4.2, 91) - 0.3);
    // The shoulder of the mountain that Skyline Drive climbs.
    if (x < 120 && z < -340 && z > -760) {
      let sum = 0, all = 0, near = Infinity;
      for (let q = 1; q < SKYLINE.pts.length; q += 3) {
        const p = SKYLINE.pts[q], r = (p.x - x) ** 2 + (p.z - z) ** 2, m = 1 / (r + 500) ** 1.5;
        sum += p.y * m;
        all += m;
        near = Math.min(near, r);
      }
      near = Math.sqrt(near);
      y = lerp(sum / all + (y - 55) * 0.6 * sstep(8, 80, near), y, sstep(50, 200, near));
    }
    h[k] = Math.max(0, y) * sstep(12, 40, d);
  }
  return h;
}

/**
 * Lifts the land and lets rivers cut it at the same time. Water is followed from every cell to the
 * foot of the hills; the more of it collects, the deeper its bed. What is left between are ridges.
 */
function carve(h: Float32Array, n: number, far: Float32Array, lift: Float32Array, hard: Float32Array): void {
  const N = n * n, full = new Float32Array(N), seen = new Uint8Array(N), order = new Int32Array(N), down = new Int32Array(N), area = new Float32Array(N), heap = new Int32Array(N + 1);
  const DX = [-1, 1, 0, 0, -1, 1, -1, 1], DZ = [0, 0, -1, 1, -1, -1, 1, 1];
  const STEPS = 34, STEEP = 19;
  for (let round = 0; round < STEPS; round++) {
    let size = 0, count = 0;
    seen.fill(0);
    const push = (k: number): void => {
      let i = ++size;
      while (i > 1 && full[heap[i >> 1]] > full[k]) {
        heap[i] = heap[i >> 1];
        i >>= 1;
      }
      heap[i] = k;
    };
    for (let k = 0; k < N; k++) {
      const i = k % n, j = (k / n) | 0, edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
      if (far[k] !== 0 && !edge) continue;
      if (edge && far[k] !== 0) h[k] = Math.max(h[k], 70);
      full[k] = h[k];
      down[k] = k;
      seen[k] = 1;
      push(k);
    }
    // Lowest first, so that every cell comes after the one it drains into. Hollows fill up and spill over.
    while (size) {
      const k = heap[1], last = heap[size--];
      let i = 1;
      for (;;) {
        let c = i * 2;
        if (c > size) break;
        if (c < size && full[heap[c + 1]] < full[heap[c]]) c++;
        if (full[heap[c]] >= full[last]) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = last;
      order[count++] = k;
      const x = k % n, z = (k / n) | 0;
      for (let q = 0; q < 8; q++) {
        const a = x + DX[q], b = z + DZ[q];
        if (a < 0 || b < 0 || a >= n || b >= n) continue;
        const o = b * n + a;
        if (seen[o]) continue;
        seen[o] = 1;
        down[o] = k;
        full[o] = Math.max(h[o], full[k] + 0.01);
        push(o);
      }
    }
    // Take the steepest way down among the neighbours already lower.
    area.fill(1);
    for (let q = 0; q < count; q++) {
      const k = order[q], x = k % n, z = (k / n) | 0;
      if (down[k] === k) continue;
      let best = 0;
      for (let d = 0; d < 8; d++) {
        const o = (z + DZ[d]) * n + x + DX[d], g = (full[k] - full[o]) / (d < 4 ? 1 : 1.414);
        if (g > best) {
          best = g;
          down[k] = o;
        }
      }
    }
    for (let q = count - 1; q > 0; q--) if (down[order[q]] !== order[q]) area[down[order[q]]] += area[order[q]];
    for (let q = 0; q < count; q++) {
      const k = order[q], o = down[k];
      if (o === k) continue;
      const l = Math.abs(k - o) === 1 || Math.abs(k - o) === n ? 1 : 1.414, f = (0.34 * Math.sqrt(area[k])) / (l * hard[k]);
      h[k] = Math.min((h[k] + lift[k] * 9.5 + f * h[o]) / (1 + f), h[o] + STEEP * l * hard[k]);
    }
    // Loose soil creeps and rounds things off a little.
    for (let pass = 0; pass < 1; pass++) {
      full.set(h);
      for (let k = n; k < N - n; k++) {
        if (far[k] === 0) continue;
        const i = k % n;
        if (i === 0 || i === n - 1) continue;
        const mean = (full[k - 1] + full[k + 1] + full[k - n] + full[k + n]) / 6 + (full[k - n - 1] + full[k - n + 1] + full[k + n - 1] + full[k + n + 1]) / 12;
        h[k] += (mean - full[k]) * (round === STEPS - 1 ? 0.25 : 0.42);
      }
    }
  }
}

function hillsAt(x: number, z: number): number {
  relief ??= buildRelief();
  const { x0, z0, step, n } = HILL_GRID, u = clamp((x - x0) / step, 0, n - 1.001), v = clamp((z - z0) / step, 0, n - 1.001), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, k = j * n + i;
  const a = relief[k], b = relief[k + 1], c = relief[k + n], d = relief[k + n + 1];
  // The same two triangles the ground is drawn with.
  return fu + fv < 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
}

/** How far the ground beside a country road lies below the tarmac. */
const VERGE = 0.6;

/**
 * The ground without its roads: beside and under the highway and Skyline Drive it dips a little,
 * and they lie on it with sloping shoulders.
 */
export function landHeight(x: number, z: number): number {
  if (inCanal(x, z)) return -4.2;
  let hills = x > -345 && x < 560 && z > -222 && z < 540 ? 0 : hillsAt(x, z);
  const top = Math.hypot(x - SUMMIT.x, z - SUMMIT.z);
  if (top < SUMMIT.r + 34) hills = lerp(SUMMIT.y, hills, sstep(SUMMIT.r, SUMMIT.r + 34, top));
  const up = SKYLINE.near(x, z);
  if (up && up.s > 12) hills = lerp(up.y - VERGE, hills, sstep(SKYLINE.half + 9, SKYLINE.half + 34, up.d));
  const road = HIGHWAY.near(x, z);
  if (road) hills = lerp(-VERGE * sstep(8, 26, Math.min(road.s, HIGHWAY.length - road.s)), hills, sstep(HIGHWAY.half + 9, HIGHWAY.half + 28, road.d));
  // The summit apron is level tarmac in the mesh, so the land under its footprint is level too.
  // The road itself keeps its own profile: only off-road ground is flattened here.
  if (top < SUMMIT.r && !(up && up.d <= SKYLINE.half + 2.5)) hills = lerp(SUMMIT.y, hills, sstep(SUMMIT.r - 10, SUMMIT.r, top));

  // Down into the sea west of the coast: gently where there is sand, as a cliff where there are hills.
  // The link roads are built level with the city (their tarmac sits at y=0), so the ground
  // under them stays level too. Without this the highway verge blend above drags the physics
  // 0.6m under the mesh and cars sink halfway into every exit road.
  for (const l of LINKS) {
    const ex = l.ns ? 8 : HIGHWAY.half + 8, ez = l.ns ? HIGHWAY.half + 8 : 8;
    const dx = Math.min(x - (l.x0 - ex), l.x1 + ex - x), dz = Math.min(z - (l.z0 - ez), l.z1 + ez - z);
    if (Math.min(dx, dz) > -8) hills = lerp(hills, 0, clamp(Math.min(dx, dz) / 8, 0, 1));
  }
  const cx = coastX(z);
  return SEA_FLOOR * (1 - sstep(cx - 58, cx + 24, x)) + hills * (hills > 4 ? sstep(cx - 14, cx + 12, x) : sstep(cx - 58, cx + 24, x));
}

/**
 * Terrain height in metres, country roads included. The city basin is exactly 0
 * so that roads, buildings and gameplay physics share a simple flat plain.
 */
export function terrainHeight(x: number, z: number): number {
  const land = landHeight(x, z);
  let y = land;
  for (const road of [HIGHWAY, SKYLINE]) {
    const q = road.near(x, z);
    if (q && q.d < road.half + 2.5) y = Math.max(y, lerp(q.y, land, clamp((q.d - road.half) / 2.5, 0, 1)));
  }
  return y;
}

/** Finite-difference terrain gradient (dx, dz). */
export function terrainGradient(x: number, z: number, e = 1.2): [number, number] {
  const hx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const hz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  return [hx, hz];
}

export function terrainSteepness(x: number, z: number): number {
  const [gx, gz] = terrainGradient(x, z);
  return Math.hypot(gx, gz);
}

/** Elevation of the pier walking surface, or null when not over the pier. */
export function pierSurfaceY(x: number, z: number): number | null {
  const off = Math.abs(z - PIER.z);
  if (x <= PIER.rampX0 && x >= PIER.rampX1 && off <= PIER.rampHalfW) return lerp(0.16, PIER.deckY, (PIER.rampX0 - x) / (PIER.rampX0 - PIER.rampX1));
  return x < PIER.deckX0 && x >= PIER.deckX1 && off <= PIER.halfW ? PIER.deckY : null;
}

let padTop: number | null = null;
/** Height of the beach helipad's deck: level, clear of the highest sand under it. */
export function padY(): number {
  if (padTop !== null) return padTop;
  const p = HELIPADS.beach;
  let top = -9;
  for (let k = 0; k < 24; k++) top = Math.max(top, terrainHeight(p.x + Math.sin(k) * p.r * ((k % 4) / 3), p.z + Math.cos(k) * p.r * ((k % 4) / 3)));
  return (padTop = top + BEACH_PAD_Y);
}

/** Walkable / driveable surface height: pier, pavement or terrain. */
export function groundY(x: number, z: number): number {
  const pier = pierSurfaceY(x, z);
  if (pier !== null) return pier;
  const k = kerbAt(x, z);
  if (k > 0) return k;
  const pad = HELIPADS.beach, off = Math.hypot(x - pad.x, z - pad.z);
  // The rescue pad is a low plinth with a ramped edge.
  if (off < pad.r + 1.5) return Math.max(terrainHeight(x, z), padY() - Math.max(0, off - pad.r) * 0.25);
  return Math.max(terrainHeight(x, z), WATER_Y - 1.4);
}

/** Kept as an alias: people on foot use the same surface. */
export const footGroundY = groundY;

/* ------------------------------------------------------------------ */
/*  Biome colours                                                      */
/* ------------------------------------------------------------------ */

const PAL = {
  sandDry: new Color("#e6d3ab"),
  sandWarm: new Color("#d6ba89"),
  sandWet: new Color("#a68c66"),
  seabed: new Color("#6f7358"),
  grassA: new Color("#707843"),
  grassB: new Color("#949058"),
  grassDark: new Color("#56633b"),
  dry: new Color("#b8a46c"),
  rockA: new Color("#857b70"),
  rockB: new Color("#a89c8d"),
  rockLight: new Color("#c8bdae"),
  desertA: new Color("#d3ae7e"),
  desertB: new Color("#b98a5b"),
  mesa: new Color("#a4694c"),
};
const _mixA = new Color();

/** Ground colour from position, height and slope. `out` is reused to avoid garbage. */
export function terrainColor(x: number, z: number, h: number, out: Color, slope = 0, land?: [number, number, number]): Color {
  const n = fbm(x * 0.045 + 5, z * 0.045 - 2, 3) * 0.5 + 0.5;
  const n2 = fbm(x * 0.013 - 3, z * 0.013 + 7, 3) * 0.5 + 0.5;
  out.copy(PAL.grassA).lerp(PAL.grassB, n2).lerp(PAL.dry, sstep(0.42, 0.78, n) * 0.75);
  if (h > 26) out.lerp(PAL.grassDark, sstep(26, 90, h) * 0.4);
  const desert = sstep(640, 770, x + (n2 - 0.5) * 70);
  if (desert > 0) {
    _mixA.copy(PAL.desertA).lerp(PAL.desertB, n2).lerp(PAL.mesa, sstep(30, 85, h) * 0.65);
    out.lerp(_mixA, desert);
  }
  const rocky = Math.max(sstep(0.5, 0.92, slope + (n - 0.5) * 0.3), sstep(130, 230, h + (n - 0.5) * 60) * 0.85);
  if (rocky > 0) {
    _mixA.copy(PAL.rockA).lerp(PAL.rockB, n).lerp(PAL.rockLight, sstep(130, 220, h) * 0.7);
    out.lerp(_mixA, rocky * (1 - desert * 0.6));
  }
  const sand = (1 - sstep(104, 142, x + 452 + (n - 0.5) * 24)) * (1 - sstep(3, 11, h));
  if (sand > 0) {
    _mixA.copy(PAL.sandDry).lerp(PAL.sandWarm, n);
    _mixA.lerp(PAL.sandWet, (1 - sstep(0, 11, x - waterlineX(z))) * 0.85);
    if (h < WATER_Y) _mixA.lerp(PAL.seabed, sstep(0, 4, WATER_Y - h) * 0.8);
    out.lerp(_mixA, sand);
  }
  if (land) {
    land[0] = sand;
    land[1] = rocky;
    land[2] = Math.max(desert, sstep(0.55, 0.85, n) * 0.7);
  }
  return out;
}

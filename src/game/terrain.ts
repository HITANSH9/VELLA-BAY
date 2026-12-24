import { Color } from "three";
import {BEACH_PAD_Y, HELIPADS, kerbAt} from "./layout";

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

function rawHills(x: number, z: number): number {
  const n1 = fbm(x * 0.0042 + 3.1, z * 0.0042 - 1.7, 4);
  const n2 = ridged(x * 0.0021 - 4.2, z * 0.0021 + 6.3, 4);
  const n3 = fbm(x * 0.011 + 1.7, z * 0.011 + 8.2, 3);

  let h = 5 + n1 * 10;

  const north = sstep(295, 640, -z);
  h += north * (32 + n2 * 150 + n3 * 22);

  const east = sstep(645, 920, x);
  h += east * (22 + ridged(x * 0.0033 + 1.2, z * 0.0033 - 2.8, 3) * 92 + n3 * 16);

  const south = sstep(570, 920, z);
  h += south * (12 + ridged(x * 0.003 + 9.1, z * 0.003 + 4.4, 3) * 70);

  return Math.max(h, 0.6);
}

/**
 * Terrain height (metres above sea level reference). The city basin is exactly 0
 * so that roads, buildings and gameplay physics share a simple flat plain.
 */
export function terrainHeight(x: number, z: number): number {
  // Distance outside a large rounded-rectangle flat basin.
  const dx = Math.max(-470 - x, 0, x - 650);
  const dz = Math.max(-275 - z, 0, z - 575);
  const dist = Math.hypot(dx, dz);
  const flatness = 1 - sstep(0, 170, dist);
  const hillFactor = 1 - flatness;
  const hills = hillFactor > 0 ? rawHills(x, z) * hillFactor : 0;

  // Drop into the sea west of the coastline.
  const cx = coastX(z);
  const landT = sstep(0, 1, (x - (cx - 58)) / 82);
  return SEA_FLOOR + landT * (hills - SEA_FLOOR);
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
  const zc = 205;
  if (x <= -402 && x >= -420 && Math.abs(z - zc) <= 4.6) {
    const t = clamp((-402 - x) / 18, 0, 1);
    return 1.6 * t;
  }
  if (x < -420 && x >= -556 && Math.abs(z - zc) <= 5.4) {
    return 1.6;
  }
  return null;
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
  const rocky = Math.max(sstep(0.42, 0.95, slope), sstep(115, 200, h) * 0.85);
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

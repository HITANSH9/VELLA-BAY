import { ChunkedGeo, WHITE, rgb, tintTo, type RGB, type V3 } from "./geo";
import { KERB, SIDEWALK, type Block } from "./layout";
import type { PoolItem } from "./pools";
import { FACADES, SHOP, SIGN_NAMES, type FacadeStyle } from "./textures";

/**
 * City architecture. Every footprint is a whole number of window bays and every
 * height a whole number of storeys, so façades always end on a clean edge.
 */

export interface Collider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

type Side = "n" | "e" | "s" | "w";
type Face = "front" | "rear" | "party";
export type Faces = Record<Side, Face>;
const SIDES: readonly Side[] = ["n", "e", "s", "w"];
export const ALL_FRONT: Faces = { n: "front", e: "front", s: "front", w: "front" };

/** Ground-floor height; upper storeys start here. */
export const GROUND_H = 4.6;
const BAY = 3.2;
const PLAIN_BASE = "#c4bdb3";
const TRIM_BASE = "#e6e3dc";

const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const mix = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

export const inset = (r: Rect, d: number): Rect => ({ x0: r.x0 + d, z0: r.z0 + d, x1: r.x1 - d, z1: r.z1 - d });
export const rectAt = (cx: number, cz: number, bx: number, bz: number): Rect => ({
  x0: cx - (bx * BAY) / 2,
  x1: cx + (bx * BAY) / 2,
  z0: cz - (bz * BAY) / 2,
  z1: cz + (bz * BAY) / 2,
});

const MASONRY: readonly FacadeStyle[] = ["brickRed", "brickTan", "brickDark", "brickRed", "stone", "stucco"];
const WASHES: Record<string, readonly string[]> = {
  stucco: ["#ffffff", "#f6d2bd", "#d9e6d6", "#f7e7b8", "#d5e2ea"],
  deco: ["#ffffff", "#f8d5c8", "#d3e8e2", "#fbe8c4"],
  brick: ["#ffffff", "#eadbd2", "#fff1e2", "#d9cfc8"],
};
const TRIMS = ["#e6dcc8", "#d6c8ac", "#6e5a48", "#3f4c46", "#f0ebe0", "#8a4a38"];
const AWNINGS = ["#b23a2c", "#2c6a60", "#d7922f", "#2f4d6b", "#7a3550", "#3d6a3a"];

interface Edge {
  ax: number;
  az: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
  len: number;
}

/** Bottom-left corner, direction and outward normal of one side, seen from the street. */
function edge(r: Rect, side: Side): Edge {
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  if (side === "s") return { ax: r.x0, az: r.z1, dx: 1, dz: 0, nx: 0, nz: 1, len: w };
  if (side === "n") return { ax: r.x1, az: r.z0, dx: -1, dz: 0, nx: 0, nz: -1, len: w };
  if (side === "e") return { ax: r.x1, az: r.z1, dx: 0, dz: -1, nx: 1, nz: 0, len: d };
  return { ax: r.x0, az: r.z0, dx: 0, dz: 1, nx: -1, nz: 0, len: d };
}

const at = (e: Edge, t: number, out: number, y: number): V3 => [e.ax + e.dx * t + e.nx * out, y, e.az + e.dz * t + e.nz * out];

export class Builder {
  readonly colliders: Collider[] = [];
  readonly escapes: PoolItem[] = [];
  readonly tanks: PoolItem[] = [];
  readonly units: PoolItem[] = [];
  /** Procedural rooftop antennas, scattered by the same seeded hand that places tanks. */
  readonly antennas: PoolItem[] = [];

  constructor(private readonly geo: ChunkedGeo, private readonly rnd: () => number) {}

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rnd() * list.length)];
  }

  solid(r: Rect, top: number): void {
    this.colliders.push({ minX: r.x0, maxX: r.x1, minY: 0, maxY: top, minZ: r.z0, maxZ: r.z1 });
  }

  private wall(mat: string, e: Edge, t0: number, t1: number, y0: number, y1: number, uv: readonly [number, number, number, number], lo: RGB, hi: RGB = lo, out = 0): void {
    const a = at(e, t0, out, y0);
    this.geo.at(mat, a[0], a[2]).quad(a, at(e, t1, out, y0), at(e, t1, out, y1), at(e, t0, out, y1), uv[0], uv[1], uv[2], uv[3], lo, hi);
  }

  /** Upper floors. Returns the height of the roof line. */
  storeys(style: FacadeStyle, r: Rect, y0: number, floors: number, tint: RGB, faces: Faces, shade = 0.76): number {
    const f = FACADES[style];
    const y1 = y0 + floors * f.floor;
    const u = Math.floor(this.rnd() * f.cols) / f.cols;
    const v = Math.floor(this.rnd() * f.rows) / f.rows;
    const blank = mix(tintTo(PLAIN_BASE, f.wall), tint);
    for (const side of SIDES) {
      const e = edge(r, side);
      if (faces[side] === "party") {
        this.wall("plain", e, 0, e.len, y0, y1, [0, 0, e.len / 12.8, (y1 - y0) / 13.6], mul(blank, shade), blank);
      } else {
        this.wall(style, e, 0, e.len, y0, y1, [u, v, u + Math.round(e.len / f.bay) / f.cols, v + floors / f.rows], mul(tint, shade), tint);
      }
    }
    return y1;
  }

  /** Projecting band along the street sides, mitred around exposed corners. */
  ledge(r: Rect, faces: Faces, y: number, h: number, out: number, col: RGB, mat = "trim"): void {
    const on = (s: Side): boolean => faces[s] === "front";
    const x0 = r.x0 - (on("w") ? out : 0), x1 = r.x1 + (on("e") ? out : 0);
    const add = (ax: number, az: number, bx: number, bz: number): void =>
      this.geo.at(mat, ax, az).box((ax + bx) / 2, y, (az + bz) / 2, bx - ax, h, bz - az, col, { bottom: true });
    if (on("s")) add(x0, r.z1 - 0.05, x1, r.z1 + out);
    if (on("n")) add(x0, r.z0 - out, x1, r.z0 + 0.05);
    const z0 = r.z0 + (on("n") ? 0.05 : 0), z1 = r.z1 - (on("s") ? 0.05 : 0);
    if (on("e")) add(r.x1 - 0.05, z0, r.x1 + out, z1);
    if (on("w")) add(r.x0 - out, z0, r.x0 + 0.05, z1);
  }

  parapet(r: Rect, y: number, h: number, col: RGB, mat = "plain"): void {
    const t = 0.28, w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const g = this.geo.at(mat, cx, cz);
    g.box(cx, y, r.z0 + t / 2, w, h, t, col, { uv: 12.8 });
    g.box(cx, y, r.z1 - t / 2, w, h, t, col, { uv: 12.8 });
    g.box(r.x0 + t / 2, y, cz, t, h, d - t * 2, col, { uv: 12.8 });
    g.box(r.x1 - t / 2, y, cz, t, h, d - t * 2, col, { uv: 12.8 });
    // Trim sheet: the outward faces wear the stone cornice band (one repeat
    // per bay), laid a shade outside the plain box so nothing z-fights.
    const o = 0.02, y1 = y + h, uw = w / BAY, ud = (d - t * 2) / BAY;
    const s = this.geo.at("trimSheet", cx, cz);
    s.quad([r.x0, y, r.z1 + o], [r.x1, y, r.z1 + o], [r.x1, y1, r.z1 + o], [r.x0, y1, r.z1 + o], 0, 0, uw, 1, col);
    s.quad([r.x1, y, r.z0 - o], [r.x0, y, r.z0 - o], [r.x0, y1, r.z0 - o], [r.x1, y1, r.z0 - o], 0, 0, uw, 1, col);
    s.quad([r.x1 + o, y, r.z1 - t], [r.x1 + o, y, r.z0 + t], [r.x1 + o, y1, r.z0 + t], [r.x1 + o, y1, r.z1 - t], 0, 0, ud, 1, col);
    s.quad([r.x0 - o, y, r.z0 + t], [r.x0 - o, y, r.z1 - t], [r.x0 - o, y1, r.z1 - t], [r.x0 - o, y1, r.z0 + t], 0, 0, ud, 1, col);
  }

  roof(r: Rect, y: number): void {
    const k = 0.62 + this.rnd() * 0.34;
    this.geo.at("roof", (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2).floor(r.x0, r.z0, r.x1, r.z1, y, 6, [k, k * 0.98, k * 0.94]);
  }

  private shopCell(e: Edge, t0: number, t1: number, cell: number, y1: number): void {
    const c = cell % 4, row = Math.floor(cell / 4), i = 0.0008;
    this.wall("shop", e, t0, t1, KERB, y1, [c / 4 + i, 1 - (row + 1) / 2 + i, (c + 1) / 4 - i, 1 - row / 2 - i], WHITE);
  }

  private sign(e: Edge, t0: number, t1: number): void {
    const n = Math.floor(this.rnd() * SIGN_NAMES.length);
    const w = Math.min((t1 - t0) * 0.82, 5), m = (t0 + t1) / 2;
    const u = (n % 2) / 2, v = 1 - (Math.floor(n / 2) + 1) / 16;
    const p = at(e, m, 0.05, 0);
    this.geo.at("metal", p[0], p[2]).box(p[0], KERB + 3.66, p[2], e.dx ? w + 0.1 : 0.12, 0.84, e.dx ? 0.12 : w + 0.1, rgb("#23272a"));
    this.wall("sign", e, m - w / 2, m + w / 2, KERB + 3.7, KERB + 4.46, [u + 0.002, v + 0.001, u + 0.498, v + 0.0615], WHITE, WHITE, 0.125);
  }

  private awning(e: Edge, t0: number, t1: number): void {
    const a = rgb(this.pick(AWNINGS)), b = rgb("#efe6d2");
    const m = 0.35, n = 8, w = (t1 - t0 - m * 2) / n;
    const y0 = KERB + 3.5, y1 = KERB + 2.86, out = 1.3;
    const g = this.geo.at("trim", e.ax, e.az);
    for (let k = 0; k < n; k++) {
      const x0 = t0 + m + k * w, x1 = x0 + w, col = k % 2 ? b : a;
      g.quad(at(e, x0, out, y1), at(e, x1, out, y1), at(e, x1, 0.04, y0), at(e, x0, 0.04, y0), 0, 0, 0.2, 0.4, col);
      g.quad(at(e, x1, out, y1), at(e, x0, out, y1), at(e, x0, 0.04, y0), at(e, x1, 0.04, y0), 0, 0, 0.2, 0.4, mul(col, 0.42));
      g.quad(at(e, x0, out, y1 - 0.24), at(e, x1, out, y1 - 0.24), at(e, x1, out, y1), at(e, x0, out, y1), 0, 0, 0.2, 0.1, col);
      g.quad(at(e, x1, out, y1 - 0.24), at(e, x0, out, y1 - 0.24), at(e, x0, out, y1), at(e, x1, out, y1), 0, 0, 0.2, 0.1, mul(col, 0.42));
    }
  }

  /** Ground floor of one building: shops, a stoop-level home front, a lobby or shutters. */
  streetLevel(r: Rect, faces: Faces, style: FacadeStyle, tint: RGB, kind: "shops" | "home" | "lobby" | "shutters", h = GROUND_H): void {
    const f = FACADES[style];
    const y1 = KERB + h;
    const blank = mix(tintTo(PLAIN_BASE, f.wall), tint);
    for (const side of SIDES) {
      const e = edge(r, side);
      if (faces[side] !== "front") {
        this.wall("plain", e, 0, e.len, KERB, y1, [0, 0, e.len / 12.8, h / 13.6], mul(blank, 0.62), mul(blank, 0.76));
        continue;
      }
      const n = Math.max(1, Math.round(e.len / 6.4)), w = e.len / n, door = Math.floor(n / 2);
      for (let k = 0; k < n; k++) {
        const t0 = k * w, t1 = t0 + w;
        if (kind === "home" && k !== door) {
          const b = Math.round(w / f.bay) / f.cols;
          this.wall(style, e, t0, t1, KERB, y1, [0, 0, b, 1 / f.rows], mul(tint, 0.6), mul(tint, 0.78));
        } else {
          const cell = kind === "home" ? SHOP.home : kind === "lobby" ? SHOP.lobby : kind === "shutters" ? SHOP.shutter : Math.floor(this.rnd() * SHOP.shops);
          // Long lobbies share the pavement with a café or a boutique, and mark their own door with a canopy.
          const shares = kind === "lobby" && n >= 6 && k % 4 === 1 && k !== door;
          this.shopCell(e, t0, t1, shares ? (k + n) % SHOP.shops : cell, y1);
          if (kind === "lobby" && k === door && n >= 3) {
            const c = at(e, (t0 + t1) / 2, 1.5, 0), g = this.geo.at("trim", c[0], c[2]), long = w * 0.9;
            g.box(c[0], KERB + 3.35, c[2], e.dx ? long : 3, 0.26, e.dx ? 3 : long, rgb("#20262a"), { bottom: true });
            const lip = at(e, (t0 + t1) / 2, 3.02, 0);
            g.box(lip[0], KERB + 3.42, lip[2], e.dx ? long : 0.05, 0.12, e.dx ? 0.05 : long, rgb("#ffe2ae"));
          }
          if (kind === "shops") {
            this.sign(e, t0, t1);
            if (this.rnd() < 0.5) this.awning(e, t0, t1);
          }
        }
      }
    }
  }

  /** Bulkhead, plant, tank and the odd hoarding. */
  rooftop(r: Rect, y: number, tall: boolean, faces: Faces): void {
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    if (w < 7 || d < 7) return;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const px = cx + (this.rnd() - 0.5) * (w - 7), pz = cz + (this.rnd() - 0.5) * (d - 7);
    const k = 0.7 + this.rnd() * 0.25;
    this.geo.at("plain", px, pz).box(px, y, pz, 3.2, 2.7, 3.8, [k, k * 0.92, k * 0.84], { uv: 12.8, top: false });
    this.geo.at("roof", px, pz).floor(px - 1.6, pz - 1.9, px + 1.6, pz + 1.9, y + 2.7, 6, [0.6, 0.58, 0.55]);
    this.geo.at("metal", px, pz).box(px, y, pz + 1.92, 1, 2.1, 0.06, rgb("#4a5254"));
    const n = 1 + Math.floor(this.rnd() * (tall ? 4 : 3));
    for (let i = 0; i < n; i++) {
      this.units.push({ x: r.x0 + 1.6 + this.rnd() * (w - 3.2), y, z: r.z0 + 1.6 + this.rnd() * (d - 3.2), rot: Math.floor(this.rnd() * 4) * (Math.PI / 2), s: 0.85 + this.rnd() * 0.5 });
    }
    if (w > 11 && d > 11 && this.rnd() < (tall ? 0.5 : 0.36)) {
      const tx = r.x0 + (this.rnd() < 0.5 ? 3 : w - 3), tz = r.z0 + (this.rnd() < 0.5 ? 3 : d - 3);
      if (Math.hypot(tx - px, tz - pz) > 4.4) this.tanks.push({ x: tx, y, z: tz, rot: this.rnd() * 3, s: 0.95 + this.rnd() * 0.2 });
    }
    if (this.rnd() < (tall ? 0.78 : 0.45)) {
      const ax = r.x0 + (this.rnd() < 0.5 ? 2.2 : w - 2.2), az = r.z0 + (this.rnd() < 0.5 ? 2.2 : d - 2.2);
      if (Math.hypot(ax - px, az - pz) > 4) {
        this.antennas.push({ x: ax, y, z: az, rot: this.rnd() * Math.PI, s: (tall ? 1.1 : 0.85) + this.rnd() * 0.55 });
      }
    }
    const front = SIDES.find((s) => faces[s] === "front" && edge(r, s).len > 12);
    if (front && this.rnd() < 0.13) this.hoarding(edge(r, front), y);
  }

  private hoarding(e: Edge, y: number): void {
    const n = Math.floor(this.rnd() * 8), m = e.len / 2, out = -1.6;
    const u = (n % 2) / 2, v = 1 - (Math.floor(n / 2) + 1) / 4;
    this.wall("ad", e, m - 5, m + 5, y + 1.7, y + 6.7, [u + 0.001, v + 0.001, u + 0.499, v + 0.249], WHITE, WHITE, out);
    const c = at(e, m, out - 0.12, 0), dark = rgb("#33383a");
    const g = this.geo.at("metal", c[0], c[2]);
    g.box(c[0], y + 1.55, c[2], e.dx ? 10.3 : 0.2, 5.3, e.dx ? 0.2 : 10.3, dark);
    for (const t of [m - 3.6, m, m + 3.6]) {
      const p = at(e, t, out - 0.4, 0);
      g.box(p[0], y, p[2], 0.2, 5.4, 0.2, dark);
    }
  }

  /** Brick / stone / stucco walk-up with cornice, brackets and fire escapes. */
  walkup(r: Rect, floors: number, style: FacadeStyle, faces: Faces, ground: "shops" | "home"): void {
    const wash = WASHES[style] ?? WASHES.brick;
    const tint = mul(rgb(this.pick(wash)), 0.9 + this.rnd() * 0.14);
    const f = FACADES[style];
    const trim = tintTo(TRIM_BASE, this.pick(TRIMS));
    this.streetLevel(r, faces, style, tint, ground);
    const y0 = KERB + GROUND_H;
    this.ledge(r, faces, y0 - 0.16, 0.36, 0.24, trim);
    const top = this.storeys(style, r, y0, floors, tint, faces);
    if (floors > 5) this.ledge(r, faces, y0 + 2 * f.floor - 0.14, 0.24, 0.12, trim);
    this.ledge(r, faces, top - 0.62, 0.32, 0.14, trim);
    this.ledge(r, faces, top - 0.16, 0.3, 0.6, trim);
    for (const side of SIDES) {
      if (faces[side] !== "front") continue;
      const e = edge(r, side);
      const n = Math.round(e.len / 1.6);
      const g = this.geo.at("trim", e.ax, e.az);
      for (let k = 0; k < n; k++) {
        const p = at(e, (k + 0.5) * (e.len / n), 0.2, 0);
        g.box(p[0], top - 0.52, p[2], e.dx ? 0.26 : 0.44, 0.36, e.dx ? 0.44 : 0.26, trim, { top: false, bottom: true });
      }
      if (style.startsWith("brick") && floors <= 6 && this.rnd() < 0.62) {
        const bays = Math.round(e.len / BAY), b = (Math.floor(this.rnd() * bays) + 0.5) * BAY;
        for (let k = 0; k < floors; k++) {
          const p = at(e, b, 0, 0);
          this.escapes.push({ x: p[0], y: y0 + k * f.floor + 0.34, z: p[2], rot: Math.atan2(e.nx, e.nz), s: 1, sy: k === floors - 1 ? 1 : 1 });
        }
      }
    }
    const blank = mix(tintTo(PLAIN_BASE, f.wall), tint);
    this.parapet(r, top, 0.85, blank);
    this.roof(r, top + 0.02);
    this.rooftop(r, top + 0.02, false, faces);
    this.solid(r, top + 1);
  }

  /** Glass office tower: stone podium, finned shaft, recessed plant floor, mast. */
  glassTower(r: Rect, floors: number, style: "glassBlue" | "glassBronze"): number {
    const tint = mul(rgb(this.pick(["#ffffff", "#e6f3ee", "#fff4e2", "#dfeaf6"])), 0.94 + this.rnd() * 0.1);
    const stone = tintTo(TRIM_BASE, this.pick(["#cfc4ae", "#8f8a80", "#b9ad98"]));
    this.streetLevel(r, ALL_FRONT, "stone", WHITE, "lobby", 5.6);
    this.ledge(r, ALL_FRONT, KERB + 5.4, 0.5, 0.5, stone);
    let y = this.storeys("stone", r, KERB + 5.6, 1, WHITE, ALL_FRONT);
    this.ledge(r, ALL_FRONT, y - 0.2, 0.4, 0.3, stone);
    this.parapet(r, y, 0.9, stone, "trim");
    this.roof(r, y + 0.02);
    const s = inset(r, 3.2);
    const cut = Math.floor(floors * (0.55 + this.rnd() * 0.2));
    const shaft = (q: Rect, y0: number, n: number): number => {
      const y1 = this.storeys(style, q, y0, n, tint, ALL_FRONT, 0.86);
      const metal = rgb(style === "glassBlue" ? "#aab3b6" : "#3a2d22");
      for (const side of SIDES) {
        const e = edge(q, side), g = this.geo.at("metal", e.ax, e.az);
        const m = Math.round(e.len / 6.4);
        for (let k = 0; k <= m; k++) {
          const p = at(e, (k * e.len) / m, 0.16, 0);
          g.box(p[0], y0, p[2], e.dx ? 0.16 : 0.4, y1 - y0 + 1.2, e.dx ? 0.4 : 0.16, metal);
        }
      }
      return y1;
    };
    y = shaft(s, y, cut);
    this.roof(s, y + 0.02);
    const u = inset(s, 3.2);
    y = shaft(u, y + 0.02, floors - cut);
    this.roof(u, y + 0.02);
    const top = inset(u, 1.8);
    const tw = top.x1 - top.x0, td = top.z1 - top.z0, cx = (top.x0 + top.x1) / 2, cz = (top.z0 + top.z1) / 2;
    const g = this.geo.at("metal", cx, cz);
    g.box(cx, y, cz, tw, 4.6, td, rgb("#596064"));
    for (let k = 0; k < 9; k++) g.box(cx, y + 0.4 + k * 0.46, cz, tw + 0.16, 0.12, td + 0.16, rgb("#7d868a"));
    if (floors > 24) {
      g.cyl(cx, y + 4.6, cz, 0.34, 0.1, 16, 8, rgb("#c9ced0"));
      g.box(cx, y + 9, cz, 2.6, 0.12, 0.12, rgb("#c9ced0"));
    }
    this.solid(r, y + 5);
    return y + 4.6;
  }

  /** Pre-war stone tower that steps back as it rises. */
  setbackTower(r: Rect, tiers: readonly number[], style: FacadeStyle = "stone"): number {
    const tint = mul(rgb(this.pick(["#ffffff", "#f3e8d6", "#e8ded0"])), 0.96);
    const trim = tintTo(TRIM_BASE, "#d9ceb8");
    this.streetLevel(r, ALL_FRONT, style, tint, this.rnd() < 0.5 ? "shops" : "lobby", 5.2);
    let y = KERB + 5.2, q = r;
    this.ledge(r, ALL_FRONT, y - 0.2, 0.5, 0.4, trim);
    tiers.forEach((n, i) => {
      y = this.storeys(style, q, y, n, tint, ALL_FRONT, i === 0 ? 0.76 : 0.9);
      this.ledge(q, ALL_FRONT, y - 0.7, 0.3, 0.18, trim);
      this.ledge(q, ALL_FRONT, y - 0.2, 0.36, 0.5, trim);
      this.parapet(q, y, 1, trim, "trim");
      this.roof(q, y + 0.02);
      if (i < tiers.length - 1) {
        q = inset(q, 3.2);
        y += 0.02;
      }
    });
    const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, w = q.x1 - q.x0;
    const g = this.geo.at("trim", cx, cz);
    g.box(cx, y, cz, w * 0.52, 4.4, w * 0.52, trim);
    g.box(cx, y + 4.4, cz, w * 0.6, 0.5, w * 0.6, trim);
    this.geo.at("metal", cx, cz).cyl(cx, y + 4.9, cz, w * 0.28, 0.12, 6.4, 8, rgb("#5f8f80"));
    this.solid(r, y + 9);
    return y + 11;
  }

  /** Post-war slab with ribbon windows and optional balconies on two sides. `clear` leaves the roof free for a landing pad. */
  slab(r: Rect, floors: number, style: FacadeStyle, balconies: Side[], ground: "shops" | "lobby", clear = false): number {
    const tint = mul(rgb(this.pick(WASHES[style] ?? ["#ffffff", "#ece6da", "#dfe4e4"])), 0.96);
    const trim = tintTo(TRIM_BASE, "#d8d3c8");
    const f = FACADES[style];
    this.streetLevel(r, ALL_FRONT, style, tint, ground);
    const y0 = KERB + GROUND_H;
    this.ledge(r, ALL_FRONT, y0 - 0.2, 0.44, 0.8, trim);
    const top = this.storeys(style, r, y0, floors, tint, ALL_FRONT);
    for (const side of balconies) {
      const e = edge(r, side), n = Math.round(e.len / BAY);
      const g = this.geo.at("trim", e.ax, e.az), m = this.geo.at("metal", e.ax, e.az);
      for (let k = 0; k < n; k++) {
        if (n > 5 && (k === 0 || k === n - 1)) continue;
        for (let j = 0; j < floors; j++) {
          const p = at(e, (k + 0.5) * BAY, 0.62, 0), y = y0 + j * f.floor + 0.1;
          g.box(p[0], y, p[2], e.dx ? 2.8 : 1.3, 0.16, e.dx ? 1.3 : 2.8, trim, { bottom: true });
          const o = at(e, (k + 0.5) * BAY, 1.24, 0);
          m.box(o[0], y + 0.16, o[2], e.dx ? 2.8 : 0.04, 0.95, e.dx ? 0.04 : 2.8, rgb("#5f6f74"));
        }
      }
    }
    this.ledge(r, ALL_FRONT, top - 0.14, 0.3, 0.34, trim);
    this.parapet(r, top, 1, trim, "trim");
    this.roof(r, top + 0.02);
    if (!clear) this.rooftop(r, top + 0.02, true, ALL_FRONT);
    this.solid(r, top + 1);
    return top;
  }

  /** Industrial shed with a saw-tooth roof and loading doors. */
  shed(r: Rect, h: number): void {
    const tint = rgb(this.pick(["#ffffff", "#cfd8d6", "#e2cfae", "#b9cad2"]));
    this.streetLevel(r, ALL_FRONT, "shed", tint, "shutters");
    const y0 = KERB + GROUND_H, y1 = KERB + h;
    for (const side of SIDES) {
      const e = edge(r, side);
      this.wall("shed", e, 0, e.len, y0, y1, [0, 0, e.len / 12.8, (y1 - y0) / 16], mul(tint, 0.8), tint);
    }
    this.ledge(r, ALL_FRONT, y0 - 0.1, 0.24, 0.16, rgb("#6c7472"), "metal");
    this.ledge(r, ALL_FRONT, y1 - 0.2, 0.3, 0.2, rgb("#6c7472"), "metal");
    this.roof(r, y1);
    const n = Math.max(2, Math.floor((r.x1 - r.x0) / 7)), w = (r.x1 - r.x0) / n, d = r.z1 - r.z0;
    for (let k = 0; k < n; k++) {
      const x0 = r.x0 + k * w + 0.3, x1 = x0 + w - 0.6, cz = (r.z0 + r.z1) / 2;
      const zA = cz + d / 2 - 0.6, zB = cz - d / 2 + 0.6, g = this.geo.at("shed", x0, cz), y = y1;
      g.quad([x1, y, zA], [x1, y, zB], [x0, y + 2.6, zB], [x0, y + 2.6, zA], 0, 0, d / 12.8, 0.3, tint);
      this.geo.at("glassBlue", x0, cz).quad([x0, y, zB], [x0, y, zA], [x0, y + 2.6, zA], [x0, y + 2.6, zB], 0, 0, d / 12.8, 0.1, WHITE);
      g.quad([x0, y, zA], [x1, y, zA], [x1, y + 0.001, zA], [x0, y + 2.6, zA], 0, 0, 0.4, 0.2, mul(tint, 0.8));
      g.quad([x1, y, zB], [x0, y, zB], [x0, y + 2.6, zB], [x1, y + 0.001, zB], 0, 0, 0.4, 0.2, mul(tint, 0.8));
    }
    this.solid(r, y1 + 2.6);
  }

  /** Detached house: rendered or timber walls under a tiled hip roof, with a porch facing the street. */
  house(r: Rect, floors: number, street: "n" | "s"): void {
    const style = this.pick(["stucco", "stucco", "deco", "brickTan", "brickRed"] as const), tint = mul(rgb(this.pick(WASHES[style] ?? WASHES.brick)), 0.92 + this.rnd() * 0.1);
    const trim = tintTo(TRIM_BASE, this.pick(["#f0ebe0", "#f4f0e6", "#d6c8ac"])), h = 3.6;
    this.streetLevel(r, ALL_FRONT, style, tint, "home", h);
    const top = floors > 1 ? this.storeys(style, r, KERB + h, 1, tint, ALL_FRONT) : KERB + h;
    if (floors > 1) this.ledge(r, ALL_FRONT, KERB + h - 0.1, 0.2, 0.1, trim);
    // Hip roof: four planes over a soffit that sticks out all round.
    const o = 0.7, x0 = r.x0 - o, x1 = r.x1 + o, z0 = r.z0 - o, z1 = r.z1 + o, w = x1 - x0, d = z1 - z0, k = Math.min(w, d) / 2, up = k * 0.62, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const tile = rgb(this.pick(["#a85a3c", "#8f4a34", "#5d5a55", "#6f4a38", "#b56a45"])), dark = mul(tile, 0.8), g = this.geo.at("trim", cx, cz), y = top + 0.12;
    g.box(cx, top - 0.06, cz, w, 0.18, d, trim, { bottom: true });
    const a: V3 = w > d ? [x0 + k, y + up, cz] : [cx, y + up, z0 + k], b: V3 = w > d ? [x1 - k, y + up, cz] : [cx, y + up, z1 - k];
    const A: V3 = [x0, y, z0], B: V3 = [x1, y, z0], C: V3 = [x1, y, z1], E: V3 = [x0, y, z1];
    if (w > d) {
      g.quad(E, C, b, a, 0, 0, w / 3, 2, dark, tile);
      g.quad(B, A, a, b, 0, 0, w / 3, 2, dark, tile);
      g.quad(A, E, a, a, 0, 0, d / 3, 2, dark, tile);
      g.quad(C, B, b, b, 0, 0, d / 3, 2, dark, tile);
    } else {
      g.quad(A, E, b, a, 0, 0, d / 3, 2, dark, tile);
      g.quad(C, B, a, b, 0, 0, d / 3, 2, dark, tile);
      g.quad(E, C, b, b, 0, 0, w / 3, 2, dark, tile);
      g.quad(B, A, a, a, 0, 0, w / 3, 2, dark, tile);
    }
    // Rows of tiles catch the light.
    const px = cx + (this.rnd() - 0.5) * w * 0.3;
    this.geo.at("plain", px, cz).box(px, y + up * 0.4, cz, 0.8, up * 0.6 + 1, 0.7, mul(rgb("#b7a48f"), 0.9), { uv: 12.8 });
    const s = street === "s" ? 1 : -1, pz = (street === "s" ? r.z1 : r.z0) + s * 1;
    g.box(cx, KERB + 2.75, pz, 3.4, 0.14, 2, trim, { bottom: true });
    for (const q of [-1.5, 1.5]) g.box(cx + q, KERB, pz + s * 0.8, 0.16, 2.75, 0.16, trim);
    this.solid(r, y + up * 0.6);
  }

  garage(r: Rect, street: "n" | "s"): void {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, w = r.x1 - r.x0, d = r.z1 - r.z0, s = street === "s" ? 1 : -1, c = rgb(this.pick(["#efe8da", "#e3d6c0", "#d9dfe0"]));
    this.geo.at("plain", cx, cz).box(cx, KERB, cz, w, 2.7, d, c, { uv: 12.8, top: false });
    const g = this.geo.at("trim", cx, cz), z = cz + (s * d) / 2;
    g.box(cx, KERB + 2.7, cz, w + 0.4, 0.16, d + 0.4, rgb("#6a5a4c"), { bottom: true });
    for (let k = 0; k < 5; k++) g.box(cx, KERB + 0.04 + k * 0.44, z, w - 0.8, 0.41, 0.07, rgb("#f4f1ea"));
    this.solid(r, KERB + 2.8);
  }

  /** Random split of a frontage into lots, measured in bays. */
  private split(total: number, min: number, max: number): number[] {
    const out: number[] = [];
    let left = total;
    while (left > 0) {
      let n = min + Math.floor(this.rnd() * (max - min + 1));
      if (left - n < min) n = left;
      out.push(n);
      left -= n;
    }
    return out;
  }

  /**
   * A classic perimeter block: continuous street frontage of individual
   * buildings around a courtyard, sometimes broken by an alley.
   */
  perimeter({ cx, cz, hx, hz }: Block, o: { floors: [number, number]; lots: [number, number]; styles?: readonly FacadeStyle[]; shops: number }): Rect[] {
    const D = 16, styles = o.styles ?? MASONRY, wide = Math.floor(((hx - SIDEWALK) * 2) / BAY + 0.02), deep = Math.floor(((hz - SIDEWALK) * 2 - D * 2) / BAY + 0.02);
    const X = (wide * BAY) / 2, Z = (deep * BAY) / 2 + D;
    const gaps: Rect[] = [];
    const make = (r: Rect, faces: Faces): void => {
      const n = o.floors[0] + Math.floor(this.rnd() * (o.floors[1] - o.floors[0] + 1));
      this.walkup(r, n, this.pick(styles), faces, this.rnd() < o.shops ? "shops" : "home");
    };
    for (const row of ["n", "s"] as const) {
      const lots = this.split(wide, o.lots[0], o.lots[1]);
      const gap = this.rnd() < 0.55 && lots.length > 3 ? 1 + Math.floor(this.rnd() * (lots.length - 2)) : -1;
      const z0 = row === "n" ? cz - Z : cz + Z - D;
      let x = cx - X;
      lots.forEach((n, i) => {
        const r: Rect = { x0: x, x1: x + n * BAY, z0, z1: z0 + D };
        x += n * BAY;
        if (i === gap) {
          // Alley: only part of the lot is built, leaving a drivable passage.
          const keep = n - 2;
          gaps.push({ ...r, x0: r.x0 + keep * BAY });
          if (keep < 2) {
            gaps[gaps.length - 1] = r;
            return;
          }
          r.x1 = r.x0 + keep * BAY;
        }
        const faces: Faces = {
          n: row === "n" ? "front" : "rear",
          s: row === "s" ? "front" : "rear",
          w: i === 0 ? "front" : "party",
          e: i === lots.length - 1 ? "front" : i === gap ? "rear" : "party",
        };
        make(r, faces);
      });
    }
    for (const col of ["w", "e"] as const) {
      const x0 = col === "w" ? cx - X : cx + X - D;
      let z = cz - Z + D;
      for (const n of this.split(deep, o.lots[0], o.lots[1])) {
        make({ x0, x1: x0 + D, z0: z, z1: z + n * BAY }, { n: "party", s: "party", w: col === "w" ? "front" : "rear", e: col === "e" ? "front" : "rear" });
        z += n * BAY;
      }
    }
    return gaps;
  }
}

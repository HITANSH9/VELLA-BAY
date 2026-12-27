import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildHelipad } from "./helipads";
import { buildShops } from "./armory";
import { buildEateries } from "./eatery";
import { buildAttractions } from "./attractions";
import { Builder, rectAt, type Rect } from "./buildings";
import { ColliderGrid } from "./collision";
import { buildEnvironment, type Environment } from "./environment";
import { ChunkedGeo, OcclusionCuller, WHITE, rgb, type RGB } from "./geo";
import { buildPavements, buildStreets, buildTerrain } from "./ground";
import { BLOCKS, BOARDWALK, CANAL, HIGHWAY, HIGHWAY_EXITS, KERB, LAKE, OUTER, PARK_PATHS, PIER, SEGMENTS, SIDEWALK, SPAWN, TOWN, blockNear, canalCut, inCanal, isRoadAt, kerbAt, HELIPADS, VENUES, shopAt, type Block } from "./layout";
import type { InstancePool, PoolItem } from "./pools";
import { PropField, buildProps } from "./props";
import { buildRaceMarks } from "./races";
import { advanceSignals } from "./signals";
import { coastX, groundY, mulberry32, terrainHeight, padY } from "./terrain";
import { buildArtLibrary, makeSignMaterial, poolTime, signGlow, SIGN_GLOW_DAY, type SignOptions } from "./textures";
import { buildVegetation } from "./vegetation";

export interface ParkingSpot {
  x: number;
  z: number;
  yaw: number;
}

export interface BenchSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
export type TowelSpot = BenchSpot;

export interface WorldBuild {
  group: THREE.Group;
  env: Environment;
  grid: ColliderGrid;
  props: PropField;
  parkingSpots: ParkingSpot[];
  /** Pay'n spray booths: sit inside one a moment and the car comes out resprayed, heat gone. */
  sprayBooths: Array<{ x: number; z: number; yaw: number }>;
  benches: BenchSpot[];
  towels: TowelSpot[];
  update(time: number, dt: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3, wide: boolean): void;
}

export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer, low: boolean): WorldBuild {
  const group = new THREE.Group();
  group.name = "vela-bay";
  scene.add(group);

  const env = buildEnvironment(scene, renderer, low);
  const art = buildArtLibrary(renderer, low);
  // Wet ground shines: every city surface drops its roughness as rain comes in.
  const wetMats: Array<[THREE.MeshStandardMaterial, number]> = [];
  for (const m of [art.terrain, ...Object.values(art.city)]) {
    if (!wetMats.some(([q]) => q === m)) wetMats.push([m, m.roughness]);
  }
  let lastWet = -1;
  const rnd = mulberry32(20261);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const geo = new ChunkedGeo();
    const harvestMerged = (root: THREE.Object3D, parent: THREE.Object3D): void => {
      root.updateMatrixWorld(true);
      const byMat = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; recv: boolean; order: number }>();
      const found: THREE.Mesh[] = [];
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        found.push(o);
        const mat = o.material as THREE.Material;
        const e = byMat.get(mat) ?? { geos: [], cast: false, recv: false, order: 0 };
        e.geos.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
        e.cast = e.cast || o.castShadow;
        e.recv = e.recv || o.receiveShadow;
        e.order = Math.max(e.order, o.renderOrder);
        byMat.set(mat, e);
      });
      for (const [mat, e] of byMat) {
        const merged = mergeGeometries(e.geos.map((g) => (g.index ? g.toNonIndexed() : g)));
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = e.cast;
        mesh.receiveShadow = e.recv;
        mesh.renderOrder = e.order;
        parent.add(mesh);
      }
      for (const m of found) m.removeFromParent();
    };
  const city = new Builder(geo, rnd);
  const field = new PropField();
  const spots: ParkingSpot[] = [], towels: TowelSpot[] = [];
  const parkBenches: PoolItem[] = [], containers: PoolItem[] = [];
  const trees: Array<{ x: number; y: number; z: number }> = [], palms: Array<{ x: number; y: number; z: number; s?: number }> = [], bushes: Array<{ x: number; y: number; z: number }> = [];

  group.add(buildTerrain(art.terrain, low));
  buildStreets(geo);
  buildPavements(geo);
  group.add(buildRaceMarks());

  const letters = (text: string, x: number, y: number, z: number, w: number, h: number, rot: number, o: SignOptions = {}): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), makeSignMaterial(text, { w: 1024, h: Math.round((1024 * h) / w), ...o }));
    m.position.set(x, y, z);
    m.rotation.y = rot;
    group.add(m);
  };
  const water = (x: number, z: number, y: number, shape: THREE.BufferGeometry): void => {
    const m = new THREE.Mesh(shape, art.pool);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
  };

  /* ================================================================ */
  /*  Block recipes                                                    */
  /* ================================================================ */

  /** Lift head and stairs for a roof that is otherwise kept clear for helicopters. */
  const roofAccess = (x: number, z: number, y: number): void => {
    geo.at("plain", x, z).box(x, y, z, 3.2, 2.5, 3.4, [0.8, 0.75, 0.68], { uv: 12.8 });
    geo.at("metal", x, z).box(x, y, z + 1.72, 1.1, 2.1, 0.06, rgb("#4a5254"));
  };

  const BAY = 3.2;
  /** Whole window bays that fit into `m` metres, `most` at the outside. */
  const bays_ = (m: number, most: number): number => Math.max(3, Math.min(most, Math.floor(m / BAY)));

  const downtown = ({ id, cx, cz, hx, hz }: Block): void => {
    const W = hx - SIDEWALK, D = hz - SIDEWALK, nx = Math.max(1, Math.round((W * 2) / 43)), nz = Math.max(1, Math.round((D * 2) / 41));
    let first = true;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const w = (W * 2) / nx, d = (D * 2) / nz, x = cx - W + (i + 0.5) * w, z = cz - D + (j + 0.5) * d;
      if (id === "vela" && first) {
        // The tallest building in town, stepped and gilded at the top.
        first = false;
        const y = city.glassTower(rectAt(x, z, 11, 11), 46, "glassBlue");
        const g = geo.at("trim", x, z), gold = rgb("#d7b67a");
        for (let k = 0; k < 4; k++) g.box(x, y + k * 3.4, z, 16 - k * 3.6, 3.4, 16 - k * 3.6, gold);
        geo.at("metal", x, z).cyl(x, y + 13.6, z, 0.7, 0.08, 30, 10, rgb("#d9dde0"));
        for (const [dx, dz, rot] of [[0, 11.6, 0], [0, -11.6, Math.PI], [11.6, 0, Math.PI / 2], [-11.6, 0, -Math.PI / 2]]) {
          letters("VELA", x + dx, y - 9, z + dz, 15, 4.6, rot, { transparent: true, fg: "#fff0cf" });
        }
        for (const s of [-1, 1]) for (let k = 0; k < 3; k++) trees.push({ x: x + s * 24, y: KERB, z: z - 11 + k * 11 });
        continue;
      }
      if (id === "trade" && first) {
        first = false;
        const p = HELIPADS.tower, y = city.slab(rectAt(p.x, p.z, 11, 11), 19, "deco", [], "lobby", true);
        buildHelipad(group, geo, p, y + 1.15, [p.x + 9, p.z - 9], { plinth: 1.1 });
        roofAccess(p.x - 13, p.z + 13, y);
        for (const [dz, rot] of [[17.9, 0], [-17.9, Math.PI]]) letters("BAYLINE", p.x, y - 3, p.z + dz, 17, 3.6, rot, { transparent: true, fg: "#fff0cf" });
        continue;
      }
      const r = rectAt(x, z, bays_(w - 3, 13), bays_(d - 3, 13)), k = rnd(), tall = Math.min(r.x1 - r.x0, r.z1 - r.z0) > 30;
      if (k < 0.46) city.glassTower(r, 16 + Math.floor(rnd() * (tall ? 22 : 12)), rnd() < 0.6 ? "glassBlue" : "glassBronze");
      else if (k < 0.8) city.setbackTower(r, [8 + Math.floor(rnd() * 6), 5 + Math.floor(rnd() * 4), 3 + Math.floor(rnd() * 3)], rnd() < 0.7 ? "stone" : "brickTan");
      else city.slab(r, 11 + Math.floor(rnd() * 9), "concrete", [], "lobby");
    }
  };

  /** Flats in slabs behind a row of shops. */
  const towers = ({ cx, cz, hx, hz }: Block): void => {
    const W = hx - SIDEWALK, D = hz - SIDEWALK, z0 = cz - D, depth = D * 2 - 16 - 7, wa = bays_(W - 5, 9), wb = bays_(W - 3, 11), da = bays_(depth, 15), db = bays_(depth * 0.72, 10);
    const slabAt = (x0: number, w: number, d: number, floors: number, sides: Array<"n" | "e" | "s" | "w">, style: "stucco" | "concrete" | "deco"): void => {
      city.slab({ x0, x1: x0 + w * BAY, z0, z1: z0 + d * BAY }, floors, style, sides, "lobby");
    };
    slabAt(cx - W, wa, da, 13 + Math.floor(rnd() * 9), ["e", "w"], pick(["stucco", "concrete", "deco"] as const));
    slabAt(cx + W - wb * BAY, wb, db, 17 + Math.floor(rnd() * 12), ["n", "s"], pick(["concrete", "deco"] as const));
    const all = Math.floor((W * 2) / BAY), lots = [Math.floor(all / 3), Math.floor(all / 3), all - 2 * Math.floor(all / 3)];
    lots.reduce((x, n, i) => {
      city.walkup({ x0: x, x1: x + n * BAY, z0: cz + D - 16, z1: cz + D }, 3 + Math.floor(rnd() * 3), pick(["brickRed", "brickTan", "stucco"] as const), { n: "rear", s: "front", w: i ? "party" : "front", e: i === 2 ? "front" : "party" }, "shops");
      return x + n * BAY;
    }, cx - W);
    for (let k = 0; k < 4; k++) trees.push({ x: cx + 4 + rnd() * (W - 6), y: KERB, z: cz + D - 19 - rnd() * 4 });
  };

  const HOTELS: Record<string, [string, "deco" | "stucco", number]> = { vesper: ["THE VESPER", "deco", 15], solana: ["HOTEL SOLANA", "deco", 12], dunes: ["DUNES INN", "stucco", 9] };
  const hotel = ({ id, cx, cz, hz }: Block): void => {
    const [name, style, floors] = HOTELS[id], D = hz - SIDEWALK, deep = bays_(D * 2 - 3, 22);
    const top = city.slab(rectAt(cx - 22, cz, 10, deep), floors, style, ["e", "w"], "lobby", id === "solana");
    if (id === "solana") {
      const p = HELIPADS.hotel;
      buildHelipad(group, geo, p, top + 1.15, [p.x + 9, p.z + 10], { plinth: 1.1 });
      roofAccess(p.x, p.z - 34, top);
    }
    city.slab(rectAt(cx + 17.6, cz - D + 12.8, 12, 8), 4, style, ["s"], "shops");
    letters(name, cx - 39.2, top + 3.4, cz, 26, 5, -Math.PI / 2, { transparent: true, fg: "#fff2da" });
    letters(name, cx - 39.6, 5.9, cz, 10, 1.5, -Math.PI / 2, { bg: "#14211e", fg: "#f7e7c6" });
    geo.at("metal", cx - 22, cz).box(cx - 38.6, top + 0.8, cz, 0.2, 0.3, 26, rgb("#4b5457"));
    const px = cx + 16, pz = cz + 15, g = geo.at("trim", px, pz), rim = rgb("#efe7d6");
    for (const s of [-1, 1]) {
      g.box(px + s * 9, KERB, pz, 0.9, 0.18, 12.9, rim);
      g.box(px, KERB, pz + s * 6, 17.1, 0.18, 0.9, rim);
    }
    water(px, pz, KERB + 0.1, new THREE.PlaneGeometry(17.2, 11.2).rotateX(-Math.PI / 2));
    for (const [dx, dz] of [[-12, -8], [-12, 9], [12, -8], [12, 9], [0, 10.5]]) palms.push({ x: px + dx, y: KERB, z: pz + dz });
    for (let k = 0; k < 6; k++) g.box(px - 7 + k * 2.8, KERB + 0.24, pz + 8.6, 0.7, 0.1, 1.9, k % 2 ? rgb("#e0793a") : rgb("#f3ead6"), { bottom: true });
  };

  const hospital = ({ cx, cz }: Block): void => {
    const r = rectAt(cx, cz - 12.8, 23, 13), top = city.slab(r, 7, "concrete", [], "lobby", true);
    city.slab(rectAt(cx + 22.4, cz + 25.6, 9, 7), 2, "concrete", [], "lobby");
    letters("SANTA VELA HOSPITAL", cx, top + 0.9, cz + 8.4, 27, 2.8, 0, { bg: "#f3efe6", fg: "#8e2a22" });
    const g = geo.at("trim", cx, cz), red = rgb("#c23a2c");
    g.box(cx - 30, top - 5.4, cz + 8.2, 1.2, 4.2, 0.4, red);
    g.box(cx - 30, top - 3.9, cz + 8.21, 4.2, 1.2, 0.4, red);
    buildHelipad(group, geo, HELIPADS.hospital, top + 1.15, [cx + 24, cz - 22], { cross: true, plinth: 1.1 });
    roofAccess(cx + 1, cz - 14, top);
    for (const dx of [-28, -20]) geo.at("metal", cx, cz).box(cx + dx, top + 0.02, cz - 14, 3.4, 1.5, 5, rgb("#a7acab"));
    for (let k = 0; k < 6; k++) trees.push({ x: cx - 34 + k * 7.6, y: KERB, z: cz + 20 + (k % 2) * 9 });
  };

  /** Town hall: a columned front under a dome, on a square with trees and a fountain. */
  const civic = ({ cx, cz, hz }: Block): void => {
    const z0 = cz - hz + SIDEWALK + 2, r = { x0: cx - 32, x1: cx + 32, z0, z1: z0 + 25.6 }, top = city.slab(r, 3, "stone", [], "lobby", true), front = r.z1;
    const g = geo.at("trim", cx, cz), stone = rgb("#e9e2d2"), shade = rgb("#cfc6b2");
    for (let k = 0; k < 5; k++) g.box(cx, KERB, front + 6.4 - k * 0.55, 26 - k * 0.2, 0.17 * (k + 1), 4.2, k % 2 ? stone : shade);
    for (let k = 0; k < 8; k++) {
      const x = cx - 10.5 + k * 3;
      g.cyl(x, KERB, front + 3.4, 0.62, 0.5, top - 1.2, 14, stone);
      g.box(x, top - 1.1, front + 3.4, 1.5, 0.45, 1.5, stone);
      field.add(x, front + 3.4, 0.7, true);
    }
    g.box(cx, top - 0.7, front + 2.2, 25, 1.7, 5.4, stone, { bottom: true });
    const peak = top + 5, a = front + 5.1, b = front - 0.4;
    g.quad([cx - 13, top + 1, a], [cx + 13, top + 1, a], [cx, peak, a], [cx, peak, a], 0, 0, 4, 1, shade, stone);
    g.quad([cx, peak, a], [cx + 13.4, top + 0.9, a], [cx + 13.4, top + 0.9, b], [cx, peak, b], 0, 0, 4, 1, shade);
    g.quad([cx - 13.4, top + 0.9, a], [cx, peak, a], [cx, peak, b], [cx - 13.4, top + 0.9, b], 0, 0, 4, 1, shade);
    const mz = (r.z0 + r.z1) / 2, copper = rgb("#6f9c8c");
    g.box(cx, top, mz, 17, 3, 17, stone);
    g.cyl(cx, top + 3, mz, 7.4, 7.2, 5, 28, stone, false);
    for (let k = 0; k < 14; k++) {
      const t = (k / 14) * Math.PI * 2;
      g.cyl(cx + Math.sin(t) * 7.7, top + 3, mz + Math.cos(t) * 7.7, 0.34, 0.3, 5, 8, shade);
    }
    g.cyl(cx, top + 8, mz, 8.5, 8.5, 0.6, 28, stone);
    let q = 7.8, y = top + 8.6;
    for (let k = 1; k <= 7; k++) {
      const t = (k / 7) * (Math.PI / 2 - 0.16), n = 7.8 * Math.cos(t), up = top + 8.6 + 8 * Math.sin(t);
      g.cyl(cx, y, mz, q, n, up - y, 28, copper, false);
      [q, y] = [n, up];
    }
    g.cyl(cx, y, mz, 1.4, 1.2, 2.6, 12, stone);
    g.cyl(cx, y + 2.6, mz, 1.5, 0.05, 2, 12, rgb("#d7b67a"));
    letters("VELA BAY CITY HALL", cx, top + 0.15, a + 0.08, 17, 1.05, 0, { transparent: true, fg: "#5a4a30" });
    const fz = cz + 22;
    g.cyl(cx, KERB, fz, 6.2, 6, 0.6, 32, stone, false);
    water(cx, fz, KERB + 0.45, new THREE.CircleGeometry(5.8, 32).rotateX(-Math.PI / 2));
    g.cyl(cx, KERB, fz, 1, 0.5, 2.4, 14, stone);
    g.cyl(cx, KERB + 2.4, fz, 0.5, 2.2, 0.45, 20, stone);
    water(cx, fz, KERB + 2.87, new THREE.CircleGeometry(2.05, 20).rotateX(-Math.PI / 2));
    city.solid({ x0: cx - 4.8, x1: cx + 4.8, z0: fz - 4.8, z1: fz + 4.8 }, 3);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) trees.push({ x: cx + s * (14 + k * 8), y: KERB, z: fz - 8 }, { x: cx + s * (14 + k * 8), y: KERB, z: fz + 9 });
      geo.at("metal", cx, fz).cyl(cx + s * 15.5, KERB, front + 5, 0.09, 0.05, 11, 8, rgb("#d9dde0"));
      geo.at("trim", cx, fz).box(cx + s * 15.5 + 1.15, 9.4, front + 5, 2.2, 1.4, 0.03, rgb(s < 0 ? "#2c6a80" : "#d7922f"), { bottom: true });
    }
  };

  /** Painted bays on a paved or asphalt surface, plus the cars that use them. */
  const bays = (x0: number, z: number, n: number, yaw: number, fill: number): void => {
    const g = geo.at("trim", x0, z);
    for (let k = 0; k <= n; k++) g.box(x0 + k * 3, KERB, z, 0.12, 0.012, 5.2, [0.92, 0.91, 0.88]);
    for (let k = 0; k < n; k++) if (rnd() < fill) spots.push({ x: x0 + 1.5 + k * 3, z, yaw });
  };

  const mall = ({ cx, cz, hx, hz }: Block): void => {
    const n = bays_(hx * 2 - 16, 62), z = cz - hz + SIDEWALK + 12.8, top = city.slab(rectAt(cx, z, n, 8), 2, "deco", [], "shops"), front = z + 12.8;
    letters("MERCADO VELA", cx, top + 2.4, front + 0.3, 30, 5, 0, { bg: "#1d3a3a", fg: "#ffe3b0" });
    // Glass roof over the arcade.
    for (let k = -2; k <= 2; k++) {
      const x = cx + k * 34, g = geo.at("glassBlue", x, z);
      g.box(x, top + 0.02, z, 26, 4, 12, WHITE, { uv: 12.8, top: false });
      g.quad([x - 13, top + 4, z + 6], [x + 13, top + 4, z + 6], [x + 13, top + 7, z], [x - 13, top + 7, z], 0, 0, 2, 0.4);
      g.quad([x + 13, top + 4, z - 6], [x - 13, top + 4, z - 6], [x - 13, top + 7, z], [x + 13, top + 7, z], 0, 0, 2, 0.4);
    }
    const count = Math.floor((hx * 2 - 24) / 3);
    bays(cx - (count * 3) / 2, front + 8.6, count, Math.PI, 0.3);
    bays(cx - (count * 3) / 2, front + 22, count, 0, 0.24);
  };

  /** Open car park in rows; the southern edge is left for shops. */
  const parking = ({ cx, cz, hx, hz }: Block): void => {
    const count = Math.floor((hx * 2 - 24) / 3), x0 = cx - (count * 3) / 2;
    let yaw = 0;
    for (let z = cz - hz + 13; z < cz + hz - 24; z += yaw ? 13 : 5.6) {
      bays(x0, z, count, yaw ? Math.PI : 0, 0.3);
      yaw = yaw ? 0 : 1;
      if (yaw) for (const s of [-1, 1]) trees.push({ x: cx + s * (hx - 9), y: KERB, z: z + 2.8 });
    }
  };

  const arena = ({ cx: mid, cz, hx }: Block): void => {
    const R = 29, n = 40, y0 = KERB, cx = mid + hx - 42, glass = geo.at("glassBronze", cx, cz), trim = geo.at("trim", cx, cz), metal = geo.at("metal", cx, cz);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
      const P = (t: number, r: number, y: number): [number, number, number] => [cx + Math.sin(t) * r, y, cz + Math.cos(t) * r];
      glass.quad(P(a, R, y0), P(b, R, y0), P(b, R, 9), P(a, R, 9), 0, 0, 0.375, 0.28);
      trim.quad(P(a, R, 9), P(b, R, 9), P(b, R + 5, 20), P(a, R + 5, 20), 0, 0, 1.5, 3.6, rgb("#d9d3c6"), rgb("#f3eee2"));
      trim.quad(P(a, R + 5, 20), P(b, R + 5, 20), P(b, R + 1, 23), P(a, R + 1, 23), 0, 0, 1.5, 1.4, rgb("#c98f4a"));
      trim.quad(P(a, R + 1, 23), P(b, R + 1, 23), P(b, 0.01, 28), P(a, 0.01, 28), 0, 0, 1, 6, rgb("#a9adab"));
      metal.box(cx + Math.sin(a) * (R + 0.4), y0, cz + Math.cos(a) * (R + 0.4), 0.3, 9, 1.1, rgb("#3b3f40"), { rot: a });
    }
    letters("VELA ARENA", cx, 14.6, cz + R + 4, 21, 5, 0, { bg: "#141d22", fg: "#ffd894" });
    letters("VELA ARENA", cx - R - 4, 14.6, cz, 21, 5, -Math.PI / 2, { bg: "#141d22", fg: "#ffd894" });
    city.colliders.push({ minX: cx - 25, maxX: cx + 25, minY: 0, maxY: 24, minZ: cz - 25, maxZ: cz + 25 });
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      field.add(cx + Math.sin(a) * 27.4, cz + Math.cos(a) * 27.4, 1.9, true);
    }
    // Forecourt with trees in rows, then the car park.
    for (let i = 0; i < 2; i++) for (let j = 0; j < 7; j++) trees.push({ x: cx - R - 13 - i * 9, y: KERB, z: cz - 33 + j * 11 });
    const count = Math.floor((hx * 2 - 116) / 3), x0 = mid - hx + 10;
    for (const [dz, yaw] of [[-30, 0], [-13, Math.PI], [-7.4, 0], [10, Math.PI], [15.6, 0], [32, Math.PI]]) bays(x0, cz + dz, count, yaw, 0.3);
  };

  const TONES = [0xb5482e, 0x2f6a78, 0xc99a3a, 0x5b6b3f, 0x7c8488];
  const stack = (x: number, z: number, most: number): void => {
    for (let h = 0; h < 1 + Math.floor(rnd() * most); h++) containers.push({ x, y: KERB + h * 2.6, z, rot: 0, s: 1, tint: pick(TONES) });
    city.solid({ x0: x - 1.22, x1: x + 1.22, z0: z - 3.05, z1: z + 3.05 }, 5);
  };
  const industrial = ({ cx, cz, hx, hz }: Block): void => {
    const W = hx - 8, D = hz - 8, half = D - 5, wide = bays_(W - 5, 14), deep = bays_(half, 12);
    city.shed(rectAt(cx - W + (wide * BAY) / 2, cz - D + (deep * BAY) / 2, wide, deep), 9);
    city.shed(rectAt(cx + W - ((wide - 1) * BAY) / 2, cz - D + ((deep - 1) * BAY) / 2, wide - 1, deep - 1), 11);
    city.shed(rectAt(cx - W + (wide * BAY) / 2, cz + D - ((deep - 1) * BAY) / 2, wide, deep - 1), 8);
    // The last quarter is a yard of containers, unless a shop has taken it.
    for (let k = 0; k * 5 < W - 14; k++) if (shopAt(cx + 12 + k * 5, cz + D - 8, 5) < 0) stack(cx + 12 + k * 5, cz + D - 8, 3);
  };

  /** Freight yard: rows of containers under a gantry crane, two sheds and a helipad. */
  const yard = ({ cx, cz, hx }: Block): void => {
    city.shed(rectAt(cx - hx + 32, cz - 16, 13, 13), 10);
    city.shed(rectAt(cx - hx + 32, cz + 24, 13, 7), 8);
    for (let i = 0; i < 17; i++) for (const dz of [-26, -18.6, 6, 13.4]) if (rnd() < 0.82) stack(cx - 34 + i * 5.4, cz + dz, 4);
    const g = geo.at("metal", cx, cz), paint = rgb("#d58a2a"), x = cx + 4;
    for (const dz of [-34, 26]) for (const dx of [-6, 6]) {
      g.box(x + dx, KERB, cz + dz, 0.9, 19, 0.9, paint);
      field.add(x + dx, cz + dz, 0.8, true);
    }
    for (const dx of [-6, 6]) g.box(x + dx, 19, cz - 4, 1.2, 1.8, 66, paint, { bottom: true });
    for (const dz of [-34, 26, -14]) g.box(x, 19.2, cz + dz, 13, 1.2, 1.4, paint, { bottom: true });
    g.box(x, 17, cz - 12, 3, 2, 3, rgb("#3b4143"), { bottom: true });
    for (const d of [-1, 1]) g.box(x + d, 9, cz - 12, 0.06, 8, 0.06, rgb("#20262a"));
  };

  /** Detached houses with drives, hedges and the odd pool, in two rows back to back. */
  const suburb = ({ cx, cz, hx, hz }: Block): void => {
    const n = Math.max(3, Math.round((hx * 2 - 10) / 19)), w = (hx * 2 - 10) / n;
    for (const row of [-1, 1]) for (let i = 0; i < n; i++) {
      const x = cx - hx + 5 + (i + 0.5) * w, front = cz + row * (hz - SIDEWALK - 5.5), left = rnd() < 0.5 ? -1 : 1;
      const bw = 3 + Math.floor(rnd() * 1.6), bd = 3 + Math.floor(rnd() * 1.4), hxw = (bw * BAY) / 2, z = front - row * ((bd * BAY) / 2);
      const px = x + left * (w / 2 - hxw - 1.2);
      city.house(rectAt(px, z, bw, bd), rnd() < 0.62 ? 2 : 1, row > 0 ? "s" : "n");
      // Garage and drive on the other side.
      const gx = px - left * (hxw + 2.1), kerbZ = cz + row * (hz - SIDEWALK + 0.4), gz = front - row * 3.4;
      city.garage({ x0: gx - 1.9, x1: gx + 1.9, z0: gz - 2.8, z1: gz + 2.8 }, row > 0 ? "s" : "n");
      const d0 = gz + row * 2.8, g = geo.at("paving", x, z), lo = Math.min(d0, kerbZ), hi = Math.max(d0, kerbZ);
      g.floor(gx - 1.7, lo, gx + 1.7, hi, KERB + 0.012, 6, [0.9, 0.88, 0.84]);
      g.floor(px - 0.7, Math.min(front, kerbZ), px + 0.7, Math.max(front, kerbZ), KERB + 0.012, 6, [1.02, 0.96, 0.86]);
      if (rnd() < 0.3) spots.push({ x: gx, z: (lo + hi) / 2 + row * 0.3, yaw: row > 0 ? 0 : Math.PI });
      for (let k = 0; k < 3; k++) bushes.push({ x: px + (k - 1) * (hxw - 0.7) + (k === 1 ? 1.9 : 0), y: KERB, z: front + row * 1 });
      for (let k = 0; k * 1.5 < hz - 12; k++) if (i) bushes.push({ x: x - w / 2, y: KERB, z: cz + row * (2 + k * 1.5) });
      const back = cz + row * (hz - SIDEWALK - 5.5 - bd * BAY) * 0.45, garden = hz - SIDEWALK - 5.5 - bd * BAY;
      if (garden > 9 && rnd() < 0.42) {
        const pw = 7, pd = 4, t = geo.at("trim", x, back), rim = rgb("#e9e2d2");
        for (const s of [-1, 1]) {
          t.box(x + s * (pw / 2 + 0.3), KERB, back, 0.6, 0.1, pd + 1.2, rim);
          t.box(x, KERB, back + s * (pd / 2 + 0.3), pw, 0.1, 0.6, rim);
        }
        water(x, back, KERB + 0.06, new THREE.PlaneGeometry(pw, pd).rotateX(-Math.PI / 2));
      } else trees.push({ x: x + (rnd() - 0.5) * w * 0.5, y: KERB, z: back });
      if (rnd() < 0.55) (rnd() < 0.3 ? palms : trees).push({ x: px + left * -1.4, y: KERB, z: front + row * 3.6 });
    }
  };

  /** Quays on both sides of the canal: rails, trees and moored boats. */
  const canal = (b: Block): void => {
    const c = canalCut(b), iron = rgb("#39423f");
    const fence = (x0: number, z0: number, x1: number, z1: number): void => {
      const len = Math.hypot(x1 - x0, z1 - z0), ns = x0 === x1, m = geo.at("metal", (x0 + x1) / 2, (z0 + z1) / 2);
      for (const y of [0.55, 1.02]) m.box((x0 + x1) / 2, KERB + y, (z0 + z1) / 2, ns ? 0.07 : len, 0.07, ns ? len : 0.07, iron, { bottom: true });
      const n = Math.round(len / 2.2);
      for (let k = 0; k <= n; k++) m.box(x0 + ((x1 - x0) * k) / n, KERB, z0 + ((z1 - z0) * k) / n, 0.08, 1.06, 0.08, iron);
      city.colliders.push({ minX: Math.min(x0, x1) - 0.1, maxX: Math.max(x0, x1) + 0.1, minY: 0, maxY: 1.25, minZ: Math.min(z0, z1) - 0.1, maxZ: Math.max(z0, z1) + 0.1 });
    };
    const e = 0.3;
    fence(c.x0 - e, c.z0 - e, c.x1 + e, c.z0 - e);
    fence(c.x0 - e, c.z1 + e, c.x1 + e, c.z1 + e);
    fence(c.x0 - e, c.z0 - e, c.x0 - e, c.z1 + e);
    fence(c.x1 + e, c.z0 - e, c.x1 + e, c.z1 + e);
    const n = Math.floor((c.x1 - c.x0) / 19);
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      if (rnd() < 0.45) continue;
      const x = c.x0 + 9 + k * 19 + rnd() * 4, z = b.cz + s * 13.4, t = geo.at("trim", x, z), hull = rgb(pick(["#f1ece0", "#2f5f74", "#8f3b2e", "#e8e2d2", "#355244"])), L = 3 + rnd() * 1.6, y = -1.5;
      const P = (l: number, w: number, h: number): [number, number, number] => [x + l, y + h, z + w];
      for (const q of [-1, 1]) {
        const side = [P(-L, q * 1.15, 1), P(L * 0.45, q * 1.15, 1), P(L * 0.4, q * 0.85, 0), P(-L, q * 0.85, 0)] as const, bow = [P(L * 0.45, q * 1.15, 1), P(L * 1.25, 0, 1.25), P(L, 0, 0), P(L * 0.4, q * 0.85, 0)] as const;
        for (const f of [side, bow]) q > 0 ? t.quad(f[3], f[2], f[1], f[0], 0, 0, 2, 0.4, hull) : t.quad(f[2], f[3], f[0], f[1], 0, 0, 2, 0.4, hull);
      }
      t.quad(P(-L, -0.85, 0), P(-L, 0.85, 0), P(-L, 1.15, 1), P(-L, -1.15, 1), 0, 0, 1, 0.4, hull);
      t.quad(P(-L, 1.1, 0.72), P(L * 0.45, 1.1, 0.72), P(L * 0.45, -1.1, 0.72), P(-L, -1.1, 0.72), 0, 0, 2, 1, rgb("#a27a4c"));
      t.floorTri(P(L * 0.45, 1.1, 0.72), P(L * 1.2, 0, 1), P(L * 0.45, -1.1, 0.72), 3, rgb("#a27a4c"));
      if (rnd() < 0.7) {
        t.box(x - L * 0.2, y + 0.72, z, L * 0.7, 1.3, 1.6, rgb("#efe8d8"));
        geo.at("glassBlue", x, z).box(x - L * 0.2, y + 1.35, z, L * 0.72, 0.42, 1.62, WHITE, { uv: 12.8 });
        t.box(x - L * 0.2, y + 2.02, z, L * 0.84, 0.09, 1.9, hull, { bottom: true });
      }
    }
  };

  const park = ({ id, cx, cz, hx, hz }: Block): void => {
    const fountain = id === "laurel", name = fountain ? "LAUREL PARK" : "PALM GROVE", paths = PARK_PATHS[id];
    const g = geo.at("trim", cx, cz), stone = rgb("#d6cbb6");
    g.cyl(cx, KERB, cz, 9.6, 9.6, 0.04, 36, rgb("#cdbfa6"), true, 2);
    if (fountain) {
      g.cyl(cx, KERB + 0.04, cz, 5.7, 5.5, 0.62, 32, stone, false);
      for (let k = 0; k < 32; k++) {
        const a = ((k + 0.5) / 32) * Math.PI * 2;
        g.box(cx + Math.sin(a) * 5.35, KERB + 0.6, cz + Math.cos(a) * 5.35, 1.08, 0.1, 0.44, stone, { rot: a });
      }
      water(cx, cz, KERB + 0.5, new THREE.CircleGeometry(5.3, 32).rotateX(-Math.PI / 2));
      g.cyl(cx, KERB, cz, 0.9, 0.4, 2.1, 12, stone);
      g.cyl(cx, KERB + 2.1, cz, 0.5, 2, 0.4, 20, stone);
      water(cx, cz, KERB + 2.52, new THREE.CircleGeometry(1.85, 20).rotateX(-Math.PI / 2));
      g.cyl(cx, KERB + 2.5, cz, 0.24, 0.1, 1, 8, stone);
    } else {
      g.cyl(cx, KERB + 0.04, cz, 5.2, 5, 0.5, 8, stone);
      for (let k = 0; k < 8; k++) {
        const a = ((k + 0.5) / 8) * Math.PI * 2;
        g.cyl(cx + Math.sin(a) * 4.3, KERB + 0.54, cz + Math.cos(a) * 4.3, 0.15, 0.12, 3.1, 8, rgb("#f2ede0"));
      }
      g.cyl(cx, KERB + 3.6, cz, 5, 5, 0.26, 8, rgb("#f2ede0"));
      g.cyl(cx, KERB + 3.86, cz, 5.5, 0.4, 2.1, 8, rgb("#4f7f76"), false);
      g.cyl(cx, KERB + 5.9, cz, 0.42, 0.06, 1.2, 8, rgb("#d7b67a"));
    }
    city.solid({ x0: cx - 4.4, x1: cx + 4.4, z0: cz - 4.4, z1: cz + 4.4 }, 3);
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + Math.PI / 4;
      parkBenches.push({ x: cx + Math.sin(a) * 11.4, y: KERB, z: cz + Math.cos(a) * 11.4, rot: a + Math.PI, s: 1 });
    }
    const X = hx - 10, Z = hz - 10, onPath = (x: number, z: number, m: number): boolean => paths.xs.some((p) => Math.abs(x - cx - p) < m) || paths.zs.some((p) => Math.abs(z - cz - p) < m);
    const inLake = (x: number, z: number, m: number): boolean => fountain && Math.hypot((x - LAKE.x) / (LAKE.rx + m), (z - LAKE.z) / (LAKE.rz + m)) < 1;
    for (let k = 0; k < (fountain ? 210 : 60); k++) {
      const x = cx + (rnd() - 0.5) * X * 2, z = cz + (rnd() - 0.5) * Z * 2;
      if (onPath(x, z, 5) || Math.hypot(x - cx, z - cz) < 15 || inLake(x, z, 4) || shopAt(x, z, 6) >= 0) continue;
      // Leave a few meadows open.
      if (fountain && Math.hypot(x - cx - 30, z - cz + 42) < 21) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 6) || palms.some((t) => Math.hypot(t.x - x, t.z - z) < 4)) continue;
      if (fountain || k % 3 === 0) trees.push({ x, y: KERB, z });
      else palms.push({ x, y: KERB, z });
    }
    for (let k = 0; k < (fountain ? 80 : 30); k++) {
      const s = rnd() < 0.5 ? -1 : 1;
      if (k % 2) {
        const z = cz + (rnd() - 0.5) * Z * 2, x = cx + pick(paths.xs) + s * 3.4;
        if (!onPath(x, z, 3.2) && Math.hypot(x - cx, z - cz) > 14) bushes.push({ x, y: KERB, z });
      } else {
        const x = cx + (rnd() - 0.5) * X * 2, z = cz + pick(paths.zs) + s * 3.4;
        if (!onPath(x, z, 3.2) && Math.hypot(x - cx, z - cz) > 14) bushes.push({ x, y: KERB, z });
      }
    }
    if (fountain) {
      const shape = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2).scale(LAKE.rx, 1, LAKE.rz);
      water(LAKE.x, LAKE.z, KERB + 0.07, shape);
      for (let k = 0; k < 46; k++) {
        const a = (k / 46) * Math.PI * 2, x = LAKE.x + Math.cos(a) * (LAKE.rx + 0.3), z = LAKE.z + Math.sin(a) * (LAKE.rz + 0.3), s = 0.75 + rnd() * 0.6;
        geo.at("trim", x, z).cyl(x, KERB - 0.05, z, s, s * 0.7, 0.3 + rnd() * 0.25, 7, rgb(pick(["#a49a86", "#8f8878", "#b8ae99"])));
        if (k % 6 === 0) parkBenches.push({ x: LAKE.x + Math.cos(a) * (LAKE.rx + 3.4), y: KERB, z: LAKE.z + Math.sin(a) * (LAKE.rz + 3.4), rot: Math.atan2(-Math.cos(a), -Math.sin(a)), s: 1 });
      }
    }
    letters(name, cx + 9, KERB + 1.2, cz + hz - 6.8, 5.4, 1.1, 0, { bg: "#22382a", fg: "#f3e4bf", border: "#d7b67a" });
    for (const dx of [6.8, 11.2]) g.box(cx + dx, KERB, cz + hz - 6.9, 0.14, 1.9, 0.1, rgb("#4a3a2a"));
  };

  for (const b of BLOCKS) {
    switch (b.kind) {
      case "downtown": downtown(b); break;
      case "towers": towers(b); break;
      case "hotel": hotel(b); break;
      case "hospital": hospital(b); break;
      case "civic": civic(b); break;
      case "mall": mall(b); break;
      case "arena": arena(b); break;
      case "parking": parking(b); break;
      case "industrial": industrial(b); break;
      case "yard": yard(b); break;
      case "suburb": suburb(b); break;
      case "canal": canal(b); break;
      case "laurel":
      case "palm": park(b); break;
      case "midrise": city.perimeter(b, { floors: [5, 8], lots: [5, 8], styles: ["brickRed", "brickTan", "stone", "brickDark", "stone"], shops: 0.78 }); break;
      default: city.perimeter(b, { floors: [2, 5], lots: [3, 6], styles: b.district === "Vesper Beach" ? ["stucco", "deco", "stucco", "brickTan"] : undefined, shops: 0.6 });
    }
    // Courtyard greenery behind the perimeter blocks.
    if (b.kind === "midrise" || b.kind === "lowrise") for (let k = 0; k < 4; k++) trees.push({ x: b.cx + (rnd() - 0.5) * (b.hx * 2 - 54), y: KERB, z: b.cz + (rnd() - 0.5) * Math.max(4, b.hz * 2 - 54) });
  }
  // Trees down the middle of the boulevards.
  for (const s of SEGMENTS) {
    if (!s.wide) continue;
    const [lo, hi] = s.ns ? [s.a.z + s.a.hz + 14, s.b.z - s.b.hz - 14] : [s.a.x + s.a.hx + 14, s.b.x - s.b.hx - 14], n = Math.max(1, Math.round((hi - lo) / 11));
    for (let k = 0; k <= n; k++) {
      const t = lo + ((hi - lo) * k) / n, x = s.ns ? s.a.x : t, z = s.ns ? t : s.a.z;
      palms.push({ x, y: KERB, z, s: 0.95 });
      if (k < n) for (const d of [3.7, 7.3]) bushes.push({ x: s.ns ? x : x + d, y: KERB, z: s.ns ? z + d : z });
    }
  }

  /* ================================================================ */
  /*  Kerbside parking, beach and outskirts                            */
  /* ================================================================ */

  const kerbCar = (x: number, z: number, yaw: number): void => {
    if (rnd() < 0.27 && Math.hypot(x - SPAWN.carX, z - SPAWN.carZ) > 13) spots.push({ x, z, yaw });
  };
  for (const s of SEGMENTS) {
    const from = s.ns ? s.a.z + s.a.hz : s.a.x + s.a.hx, to = s.ns ? s.b.z - s.b.hz : s.b.x - s.b.hx, off = s.half - 1.4;
    for (let t = from + 13; t < to - 11; t += 6.4) {
      if (s.ns) {
        // Not on the bridges.
        if (t > CANAL.z0 - 7 && t < CANAL.z1 + 7) continue;
        kerbCar(s.a.x - off, t, 0);
        kerbCar(s.a.x + off, t, Math.PI);
      } else {
        kerbCar(t, s.a.z + off, Math.PI / 2);
        kerbCar(t, s.a.z - off, -Math.PI / 2);
      }
    }
  }

  const onPad = (x: number, z: number): boolean => Math.hypot(x - HELIPADS.beach.x, z - HELIPADS.beach.z) < 13 || (Math.abs(x - HELIPADS.beach.x) < 7 && Math.abs(z - HELIPADS.beach.z - 13.4) < 5);
  const sandy = (x: number, z: number, m: number): boolean => {
    for (const dx of [-m, m]) for (const dz of [-m, m]) if (isRoadAt(x + dx, z + dz)) return false;
    return x > coastX(z) + 17 && Math.abs(z - PIER.z) > 13 && !inCanal(x, z, m + 2);
  };
  for (let z = BOARDWALK.z0 + 8; z < BOARDWALK.z1; z += 15) if (Math.abs(z - PIER.z) > 9 && !onPad(-355, z) && !inCanal(-353.6, z, 2)) palms.push({ x: -353.6, y: 0, z, s: 1.05 });
  for (let k = 0; k < 190; k++) {
    const z = -240 + rnd() * 670, x = rnd() < 0.45 ? -374 + rnd() * 15 : coastX(z) + 20 + rnd() * 42;
    if (x > -358 || onPad(x, z) || !sandy(x, z, 2.6) || palms.some((p) => Math.hypot(p.x - x, p.z - z) < 6.5)) continue;
    if (k % 3 === 0) palms.push({ x, y: terrainHeight(x, z), z, s: 0.85 + rnd() * 0.35 });
    else if (k % 3 === 1) bushes.push({ x, y: terrainHeight(x, z), z });
  }
  const parasol = (x: number, z: number, y: number, c: RGB): void => {
    const g = geo.at("trim", x, z), cream = rgb("#f4ecda"), n = 10;
    g.cyl(x, y, z, 0.035, 0.035, 2.3, 6, rgb("#e8e2d4"));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, col = k % 2 ? cream : c;
      const P = (t: number): [number, number, number] => [x + Math.sin(t) * 1.55, y + 1.85, z + Math.cos(t) * 1.55];
      const tip: [number, number, number] = [x, y + 2.42, z];
      g.quad(P(a), P(b), tip, tip, 0, 0, 0.3, 0.4, col);
      g.quad(P(b), P(a), tip, tip, 0, 0, 0.3, 0.4, [col[0] * 0.5, col[1] * 0.5, col[2] * 0.5]);
    }
  };
  const beach = ["#d9532f", "#2c8b8a", "#e0a43a", "#4b7fb0", "#cf6f7c"];
  for (let k = 0; k < 70 && towels.length < 30; k++) {
    const z = -215 + rnd() * 620, x = coastX(z) + 24 + rnd() * 34;
    if (!sandy(x, z, 3) || towels.some((t) => Math.hypot(t.x - x, t.z - z) < 8) || palms.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) continue;
    const y = terrainHeight(x, z), yaw = rnd() * 0.8 - 0.4 + (rnd() < 0.5 ? Math.PI : 0), c = rgb(pick(beach));
    parasol(x, z, y, c);
    geo.at("trim", x, z).box(x + 1.8, y + 0.01, z + 0.4, 1, 0.03, 2.1, rgb(pick(beach)), { rot: yaw });
    towels.push({ x: x + 1.8, y: y + 0.05, z: z + 0.4, yaw });
  }
  for (const z of [-150, -10, 322, 398]) {
    const x = -409, y = terrainHeight(x, z), g = geo.at("trim", x, z), teal = rgb("#4d9a96"), cream = rgb("#f2ead8");
    for (const dx of [-1.3, 1.3]) for (const dz of [-1.3, 1.3]) g.box(x + dx, y - 0.4, z + dz, 0.16, 2.8, 0.16, cream);
    g.box(x, y + 2.3, z, 3.6, 0.14, 3.6, cream, { bottom: true });
    g.box(x + 0.3, y + 2.44, z, 2.2, 1.9, 2.4, teal);
    g.box(x, y + 4.34, z, 3.3, 0.14, 3.2, rgb("#e0793a"), { bottom: true });
    for (const dz of [-1.75, 1.75]) g.box(x, y + 3.2, z + dz, 3.6, 0.07, 0.07, cream);
    for (let k = 0; k < 7; k++) g.box(x - 1.9 - k * 0.32, y + 2.1 - k * 0.32, z, 0.34, 0.07, 1.1, cream, { bottom: true });
    city.solid({ x0: x - 1.4, x1: x + 1.4, z0: z - 1.4, z1: z + 1.4 }, 5);
  }

  // Open ground between the town and the highway.
  for (let k = 0; k < 900; k++) {
    const x = -330 + rnd() * 1010, z = -345 + rnd() * 975;
    if (Math.abs(terrainHeight(x, z)) > 0.01 || (x > TOWN.minX && x < TOWN.maxX && z > TOWN.minZ && z < TOWN.maxZ&& blockNear(x, z) !== null) || (HIGHWAY.near(x, z)?.d ?? 99) < HIGHWAY.half + 6) continue;
    if ([[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dz]) => isRoadAt(x + dx, z + dz) || kerbAt(x + dx, z + dz) > 0)) continue;
    if (k % 3) trees.push({ x, y: 0, z });
    else bushes.push({ x, y: 0, z });
  }
  // Hoardings beside the highway, facing the traffic.
  HIGHWAY_EXITS.slice(0, 7).map((e, i): [number, number, number, number] => {
    const p = HIGHWAY.at(e.s + 95), off = 19 + (i % 2) * 2;
    return [p.x - p.dz * off, p.z + p.dx * off, Math.atan2(p.dz, -p.dx) + 0.5, i];
  }).filter(([x, z]) => !isRoadAt(x, z) && kerbAt(x, z) === 0).forEach(([x, z, rot, n]) => {
    const c = Math.cos(rot), s = Math.sin(rot), u = (n % 2) / 2, v = 1 - (Math.floor(n / 2) + 1) / 4;
    const P = (lx: number, y: number, lz: number): [number, number, number] => [x + lx * c + lz * s, y, z - lx * s + lz * c];
    geo.at("ad", x, z).quad(P(-7, 5.4, 0.2), P(7, 5.4, 0.2), P(7, 12.4, 0.2), P(-7, 12.4, 0.2), u + 0.001, v + 0.001, u + 0.499, v + 0.249);
    const g = geo.at("metal", x, z), dark = rgb("#3b4143");
    g.box(x, 5.2, z, 14.4, 7.4, 0.3, dark, { rot, bottom: true });
    for (const lx of [-4.6, 4.6]) {
      const p = P(lx, 0, 0);
      g.box(p[0], 0, p[2], 0.45, 5.4, 0.45, dark, { rot });
      field.add(p[0], p[2], 0.4, true);
    }
  });

  // Bay Rescue: a pad on the sand, a hut beside it and boards to the promenade.
  {
    const p = HELIPADS.beach, y = padY(), hut = geo.at("trim", p.x, p.z), white = rgb("#f2ead8"), red = rgb("#c8372a");
    buildHelipad(group, geo, p, y, [p.x + 7.6, p.z - 6.4], { plinth: 0.9 });
    const hx = p.x + 1, hz = p.z + 13.4, hy = terrainHeight(hx, hz) - 0.1;
    hut.box(hx, hy, hz, 5, 2.9, 3.4, white);
    hut.box(hx, hy + 1.1, hz, 5.04, 0.5, 3.44, red);
    hut.box(hx, hy + 2.9, hz, 5.6, 0.16, 4, red, { bottom: true });
    hut.box(hx - 1.2, hy, hz - 1.72, 1, 2.1, 0.06, rgb("#2d4a52"));
    geo.at("glassBlue", hx, hz).box(hx + 1.1, hy + 1.72, hz - 1.72, 1.7, 0.85, 0.05, WHITE);
    letters("BAY RESCUE", hx, hy + 3.5, hz - 2.02, 4.8, 0.82, Math.PI, { bg: "#c8372a", fg: "#fff4e0" });
    city.solid({ x0: hx - 2.5, x1: hx + 2.5, z0: hz - 1.7, z1: hz + 1.7 }, 3.2);
  }
  // Freight pad beside the container stacks.
  {
    const p = HELIPADS.freight, y = KERB + 0.05, g = geo.at("trim", p.x, p.z);
    buildHelipad(group, geo, p, y, [p.x - 11.4, p.z - 10.5], { plinth: 0.05 });
    for (const [dx, dz] of [[-11.6, 6.5], [-11.6, 8.2]]) {
      g.box(p.x + dx, KERB, p.z + dz, 1.3, 0.14, 1.3, rgb("#a27a4c"));
      g.box(p.x + dx, KERB + 0.14, p.z + dz, 1.15, 1, 1.15, rgb("#c0935c"));
      city.solid({ x0: p.x + dx - 0.6, x1: p.x + dx + 0.6, z0: p.z + dz - 0.6, z1: p.z + dz + 0.6 }, 1.3);
    }
  }
  // Outer pavements get a hedge where nothing else stands.
  for (const o of OUTER) if (o.x1 - o.x0 > 20) for (let x = o.x0 + 1; x < o.x1; x += 1.7) if (rnd() < 0.7) bushes.push({ x, y: 0, z: o.z0 < 0 ? o.z0 - 0.8 : o.z1 + 0.8 });
  const post = (x: number, z: number, r: number): void => void field.add(x, z, r, true);
  const shops = buildShops(group, city, post);
  const eateries = buildEateries(group, city, (x0, z0, x1, z1) => {
    geo.at("plank", x0, z0).floor(x0, z0, x1, z1, KERB, 4);
    geo.at("trim", x0, z0).box((x0 + x1) / 2, -0.1, (z0 + z1) / 2, x1 - x0, KERB + 0.1, z1 - z0, rgb("#6b4c33"), { top: false });
  }, post);

  geo.flush(group, art.city, new Set(["street", "streetEnd", "streetStop", "ring", "asphalt", "paving", "lawn", "plank", "sign"]));

  const street = buildProps(group, art, field, { escapes: city.escapes, tanks: city.tanks, units: city.units, antennas: city.antennas, containers, parkBenches }, rnd);
  for (const t of street.trees) trees.push({ x: t.x, y: KERB, z: t.z });
  const inside = new ColliderGrid(city.colliders);
  // Nothing green grows through the Sol Motors showroom floor.
  const dv0 = VENUES.find((v) => v.kind === "cars");
  const clearOfShowroom = (x: number, z: number): boolean => !dv0 || !(x > dv0.x - 16 && x < dv0.x + 16 && z > dv0.z - 28 && z < dv0.z + 4);
  const greenery = buildVegetation(group, art, field, {
    trees: trees.filter((t) => clearOfShowroom(t.x, t.z) && !inside.blocked(t.x, t.z, 1.2) && shopAt(t.x, t.z, 2.4) < 0),
    palms: palms.filter((t) => clearOfShowroom(t.x, t.z) && !inside.blocked(t.x, t.z, 0.8) && shopAt(t.x, t.z, 2.4) < 0),
    bushes: bushes.filter((t) => clearOfShowroom(t.x, t.z) && shopAt(t.x, t.z, 1.4) < 0),
  });
  const attractions = buildAttractions(group, art, (r, top) => city.solid(r, top));
  const pools: InstancePool[] = [...street.pools, ...greenery.pools];

  // Pay'n spray booths: a canopy over two out-of-the-way parking spots, taken out of the parked-car pool.
  const sprayBooths: Array<{ x: number; z: number; yaw: number }> = [];
  {
    const farFrom = (x: number, z: number) => (a: ParkingSpot, b: ParkingSpot): number =>
      Math.hypot(b.x - x, b.z - z) - Math.hypot(a.x - x, a.z - z);
    const first = [...spots].sort(farFrom(SPAWN.x, SPAWN.z))[0];
    const second = [...spots].sort(farFrom(first.x, first.z))[0];
    // Spray-booth dressing and the showroom shell are static: build them from
    // meshes, then merge each material's parts into one city mesh (draw-call batching).
    const boothPadMat = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.9 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x8f1f2f, roughness: 0.55, metalness: 0.35 });
    const boothRoofMat = new THREE.MeshStandardMaterial({ color: 0xb02334, roughness: 0.5 });
    const boothCeilMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.8 });
    const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    lampMat.color.setRGB(2.2, 1.85, 1.25);
    const archMat = new THREE.MeshStandardMaterial({ color: 0x8f1f2f, roughness: 0.5, metalness: 0.35 });
    const boothSkirtMat = new THREE.MeshStandardMaterial({ color: 0x394047, roughness: 0.6, metalness: 0.4 });
    const edgeMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    edgeMat.color.setRGB(1.5, 1.1, 0.22);
    for (const spot of [first, second]) {
      const i = spots.indexOf(spot);
      if (i >= 0) spots.splice(i, 1);
      sprayBooths.push({ x: spot.x, z: spot.z, yaw: spot.yaw });
      const gy = groundY(spot.x, spot.z);
      const booth = new THREE.Group();
      booth.position.set(spot.x, gy, spot.z);
      booth.rotation.y = spot.yaw;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.06, 7.4), boothPadMat);
      pad.position.y = 0.03;
      pad.receiveShadow = true;
      booth.add(pad);
      const postGeo = new THREE.BoxGeometry(0.28, 3.4, 0.28);
      for (const [px, pz] of [[-2.2, -3.4], [2.2, -3.4], [-2.2, 3.4], [2.2, 3.4]] as const) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(px, 1.7, pz);
        post.castShadow = true;
        booth.add(post);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 8.4), boothRoofMat);
      roof.position.y = 3.5;
      roof.castShadow = true;
      booth.add(roof);
      // Workshop dressing: pale ceiling, hanging work lamps, entry arches with light strips,
      // hazard edging on the pad and low side skirts — every solid thing gets a collider.
      const ceil = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.07, 8.1), boothCeilMat);
      ceil.position.y = 3.36;
      booth.add(ceil);
      for (const lx of [-1.6, 0, 1.6]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.09, 0.34), lampMat);
        lamp.position.set(lx, 3.28, 0);
        booth.add(lamp);
        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), postMat);
        stem.position.set(lx, 3.42, 0);
        booth.add(stem);
      }
      for (const az of [-3.4, 3.4]) {
        const arch = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.34, 0.3), archMat);
        arch.position.set(0, 3.05, az);
        arch.castShadow = true;
        booth.add(arch);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.1, 0.1), lampMat);
        strip.position.set(0, 2.86, az);
        booth.add(strip);
      }
      for (const s of [-1, 1]) {
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 7.2), boothSkirtMat);
        skirt.position.set(s * 2.28, 0.48, 0);
        skirt.castShadow = skirt.receiveShadow = true;
        booth.add(skirt);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 7.4), edgeMat);
        edge.position.set(s * 2.28, 1.0, 0);
        booth.add(edge);
      }
      for (const s of [-1, 1]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 7.5), edgeMat);
        stripe.position.set(s * 2.05, 0.075, 0);
        booth.add(stripe);
      }
      harvestMerged(booth, group);
      { // colliders, in world space: posts and skirts (booth yaw is 0 or PI for these spots)
        const cs = Math.cos(spot.yaw), sn = Math.sin(spot.yaw);
        const at = (lx: number, lz: number): [number, number] => [spot.x + lx * cs + lz * sn, spot.z - lx * sn + lz * cs];
        for (const [px, pz] of [[-2.2, -3.4], [2.2, -3.4], [-2.2, 3.4], [2.2, 3.4]] as const) {
          const [wx, wz] = at(px, pz);
          city.colliders.push({ minX: wx - 0.3, maxX: wx + 0.3, minY: 0, maxY: 3.4, minZ: wz - 0.3, maxZ: wz + 0.3 });
        }
        for (const s of [-1, 1]) for (let lz = -3.2; lz <= 3.2; lz += 1.6) {
          const [wx, wz] = at(s * 2.28, lz);
          city.colliders.push({ minX: wx - 0.85, maxX: wx + 0.85, minY: 0, maxY: 1.05, minZ: wz - 0.85, maxZ: wz + 0.85 });
        }
      }
      const fx = Math.sin(spot.yaw), fz = Math.cos(spot.yaw);
      letters("PAY N SPRAY $200", spot.x + fx * 4.35, gy + 3.12, spot.z + fz * 4.35, 5.6, 0.95, spot.yaw + Math.PI, { bg: "#8f1f2f", fg: "#fff3da", border: "#e8b93a" });
    }
  }

  // Sol Motors: a proper showroom — a tall glass front, a lit floor, five cars on
  // platforms inside, and a counter by the door. Walls, glass, columns, counter and
  // platform cars are all solid; the door (3.6 m, on the street side) is the way in.
  // The lot runs from the Eastgate kerb (x222) to the Vela Arms wall (x245), so the
  // room is 18 m wide and deep instead: grand without standing in the road.
  {
    const dv = VENUES.find((v) => v.kind === "cars");
    if (dv) {
      const gy = groundY(dv.x, dv.z), SX = dv.x, SZ0 = dv.z - 26, SZ1 = dv.z + 2, SCZ = (SZ0 + SZ1) / 2, HW = 9.2;
      const room = new THREE.Group();
      room.position.set(SX, gy, SCZ);
      const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material): THREE.Mesh => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.castShadow = m.receiveShadow = true;
        room.add(m);
        return m;
      };
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xdcd5c6, roughness: 0.65, emissive: 0x2b2620, emissiveIntensity: 0.35 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x22313a, roughness: 0.5, metalness: 0.35 });
      const goldMat = new THREE.MeshBasicMaterial({ toneMapped: false });
      goldMat.color.setRGB(1.7, 1.2, 0.35);
      const stripMat = new THREE.MeshBasicMaterial({ toneMapped: false });
      stripMat.color.setRGB(1.9, 1.6, 1.1);
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xa9ccd8, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.18, depthWrite: false });
      // Polished floor, lit from above by three warm points so the cars read inside.
      box(HW * 2, 0.1, 28.4, 0, 0.02, 0, new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.28, metalness: 0.2, emissive: 0x141311, emissiveIntensity: 0.5 }));
      for (const lz of [-8, 0, 8]) {
        const pt = new THREE.PointLight(0xffe2b0, 55, 24, 1.6);
        pt.position.set(0, 5.9, lz);
        room.add(pt);
      }
      const platformMat = new THREE.MeshStandardMaterial({ color: 0x42484f, roughness: 0.4, metalness: 0.25 });
      for (const dx of [-8, -4, 0, 4, 8]) {
        box(3.4, 0.18, 6.6, dx, 0.09, -3, platformMat);
        const edge = box(3.4, 0.06, 0.16, dx, 0.2, 0.34, goldMat);
        edge.castShadow = false;
      }
      // Back and side walls.
      box(HW * 2 + 0.8, 6.4, 0.45, 0, 3.2, -14.2, wallMat);
      for (const sd of [-1, 1]) box(0.45, 6.4, 28.8, sd * HW, 3.2, 0, wallMat);
      // Street front: low sill, glass above, a real opening for the door.
      const segW = HW - 1.8, segC = 1.8 + segW / 2;
      for (const sd of [-1, 1]) {
        box(segW, 1.0, 0.45, sd * segC, 0.5, 14.2, darkMat);
        const pane = box(segW, 3.9, 0.08, sd * segC, 3.05, 14.2, glassMat);
        pane.castShadow = false;
        pane.renderOrder = 2;
        box(segW, 0.14, 0.3, sd * segC, 1.06, 14.2, goldMat).castShadow = false;
      }
      for (const sd of [-1, 1]) box(0.3, 4.6, 0.55, sd * 1.8, 2.3, 14.2, darkMat);
      box(4.2, 0.35, 0.55, 0, 4.75, 14.2, darkMat);
      box(HW * 2 + 0.8, 1.7, 0.5, 0, 5.85, 14.2, darkMat); // fascia band
      box(HW * 2 + 0.8, 0.14, 0.18, 0, 5.0, 14.45, stripMat).castShadow = false;
      // Roof, parapet trim and the ceiling light strips inside.
      box(HW * 2 + 1.2, 0.35, 29.4, 0, 6.85, 0, darkMat);
      box(HW * 2 + 1.2, 0.16, 0.2, 0, 6.62, 14.6, goldMat).castShadow = false;
      for (const lz of [-10, -4, 2, 8]) {
        const strip = box(15, 0.08, 0.5, 0, 6.55, lz, stripMat);
        strip.castShadow = false;
      }
      // Interior columns.
      for (const [cx2, cz2] of [[-6, -7.5], [6, -7.5], [-6, 7.5], [6, 7.5]] as const) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 6.6, 14), darkMat);
        col.position.set(cx2, 3.3, cz2);
        col.castShadow = col.receiveShadow = true;
        room.add(col);
      }
      // The counter by the door, where the clerk stands behind it (venue-local z -2.6).
      box(7, 1.12, 0.95, 0, 0.56, 10.2, new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.55 }));
      box(7.4, 0.08, 1.2, 0, 1.16, 10.2, new THREE.MeshStandardMaterial({ color: 0x6d4c2a, roughness: 0.4 }));
      const screen = box(7, 0.65, 0.05, 0, 1.55, 10.45, glassMat);
      screen.castShadow = false;
      screen.renderOrder = 2;
      // Door mat outside the opening.
      box(3.8, 0.05, 1.8, 0, 0.03, 15.2, new THREE.MeshStandardMaterial({ color: 0x3a332a, roughness: 0.9 }));
      harvestMerged(room, group);
      group.add(room);
      letters("SOL MOTORS", SX, gy + 5.9, SZ1 + 0.52, 15, 1.9, 0, { bg: "#16242c", fg: "#ffd98a", border: "#d8a83c" });
      // Everything solid: walls, glass lines, roof, columns, counter, platforms and their cars.
      const solid = (x0: number, x1: number, z0: number, z1: number, y1: number, y0 = 0): void => {
        city.colliders.push({ minX: SX + x0, maxX: SX + x1, minY: y0, maxY: y1, minZ: SCZ + z0, maxZ: SCZ + z1 });
      };
      solid(-HW - 0.25, HW + 0.25, -14.45, -13.95, 6.4);
      solid(-HW - 0.25, -HW + 0.2, -14.4, 14.4, 6.4);
      solid(HW - 0.2, HW + 0.25, -14.4, 14.4, 6.4);
      solid(-HW - 0.25, -1.8, 13.95, 14.45, 6.4);
      solid(1.8, HW + 0.25, 13.95, 14.45, 6.4);
      solid(-HW - 0.25, HW + 0.25, -14.4, 14.4, 7.05, 6.65); // roof (rays only)
      solid(-3.7, 3.7, 9.65, 10.75, 1.75); // counter and its screen
      for (const [cx2, cz2] of [[-6, -7.5], [6, -7.5], [-6, 7.5], [6, 7.5]] as const) solid(cx2 - 0.42, cx2 + 0.42, cz2 - 0.42, cz2 + 0.42, 6.6);
      for (const dx of [-8, -4, 0, 4, 8]) solid(dx - 1.55, dx + 1.55, -6.4, 0.4, 1.9); // platform + car
      // No parked traffic car may spawn inside the showroom or its forecourt.
      for (let i = spots.length - 1; i >= 0; i--) {
        const s = spots[i];
        if (s.x > SX - 12 && s.x < SX + 12 && s.z > SZ0 - 2 && s.z < SZ1 + 3) spots.splice(i, 1);
      }
    }
  }

  // Cars may not use the pier; people can.
  const grid = new ColliderGrid(city.colliders);
  // Occlusion culling: static city chunks fully behind tall buildings hide until visible again.
  const occluder = new OcclusionCuller(geo.meshes, city.colliders);
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }

  return {
    group,
    env,
    grid,
    props: field,
    parkingSpots: spots,
    sprayBooths,
    benches: street.benches,
    towels,
    update(time, dt, camera, focus, wide) {
      advanceSignals(dt);
      env.update(time, camera, focus, wide);
      // Nightfall: lamps wake, windows light, signs come up.
      const dk = env.dark;
      const wt = env.wet;
      street.setDark(dk, wt);
      if (wt !== lastWet) {
        lastWet = wt;
        const k = 1 - 0.45 * wt;
        for (const [m, b] of wetMats) m.roughness = Math.max(0.1, b * k);
      }
      const boost = 0.12 + 4.4 * dk;
      for (const m of art.lit) m.emissiveIntensity = boost;
      for (const m of signGlow) m.emissiveIntensity = SIGN_GLOW_DAY * (1 + 6 * dk);
      attractions.update(time, dt);
      greenery.update(time);
      field.update(dt);
      street.update(dt, focus.x, focus.z);
      shops.update(focus.x, focus.z);
      eateries.update(focus.x, focus.z);
      poolTime.value = time;
      for (const p of pools) p.refresh(focus.x, focus.z, wide ? 2.2 : 1);
      occluder.update(camera.position, dt, wide);
    },
  };
}

export type { Rect };

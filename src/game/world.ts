import * as THREE from "three";
import { buildHelipad } from "./helipads";
import { buildShops } from "./armory";
import { buildEateries } from "./eatery";
import { buildAttractions } from "./attractions";
import { Builder, rectAt, type Rect } from "./buildings";
import { ColliderGrid } from "./collision";
import { buildEnvironment } from "./environment";
import { ChunkedGeo, WHITE, rgb, type RGB } from "./geo";
import { buildPavements, buildStreets, buildTerrain } from "./ground";
import { BLOCK_KINDS, CITY, KERB, RING, RING_JUNCTIONS, SPAWN, isRoadAt, HELIPADS, shopAt } from "./layout";
import type { InstancePool, PoolItem } from "./pools";
import { PropField, buildProps } from "./props";
import { advanceSignals } from "./signals";
import { coastX, mulberry32, terrainHeight, padY } from "./terrain";
import { buildArtLibrary, makeSignMaterial, poolTime, type SignOptions } from "./textures";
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
  grid: ColliderGrid;
  props: PropField;
  parkingSpots: ParkingSpot[];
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
  const rnd = mulberry32(424242);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const geo = new ChunkedGeo();
  const city = new Builder(geo, rnd);
  const field = new PropField();
  const spots: ParkingSpot[] = [], towels: TowelSpot[] = [];
  const parkBenches: PoolItem[] = [], containers: PoolItem[] = [];
  const trees: Array<{ x: number; y: number; z: number }> = [], palms: Array<{ x: number; y: number; z: number; s?: number }> = [], bushes: Array<{ x: number; y: number; z: number }> = [];

  group.add(buildTerrain(art.terrain, low));
  buildStreets(geo);
  buildPavements(geo);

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

  const downtown = (cx: number, cz: number, flagship: boolean, bayline = false): void => {
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], i) => {
      const r = rectAt(cx + sx * 21.6, cz + sz * 21.6, 11, 11);
      if (flagship && i === 0) {
        const y = city.glassTower(r, 43, "glassBlue"), x = cx - 21.6, z = cz - 21.6;
        const g = geo.at("trim", x, z), gold = rgb("#d7b67a");
        for (let k = 0; k < 4; k++) g.box(x, y + k * 3.4, z, 16 - k * 3.6, 3.4, 16 - k * 3.6, gold);
        geo.at("metal", x, z).cyl(x, y + 13.6, z, 0.7, 0.08, 30, 10, rgb("#d9dde0"));
        for (const [dx, dz, rot] of [[0, 11.6, 0], [0, -11.6, Math.PI], [11.6, 0, Math.PI / 2], [-11.6, 0, -Math.PI / 2]]) {
          letters("VELA", x + dx, y - 9, z + dz, 15, 4.6, rot, { transparent: true, fg: "#fff0cf" });
        }
        return;
      }
      if (bayline && i === 0) {
        const p = HELIPADS.tower, y = city.slab(r, 17, "deco", [], "lobby", true);
        buildHelipad(group, geo, p, y + 1.15, [p.x + 9, p.z - 9], { plinth: 1.1 });
        roofAccess(p.x - 13, p.z + 13, y);
        for (const [dz, rot] of [[17.9, 0], [-17.9, Math.PI]]) letters("BAYLINE", p.x, y - 3, p.z + dz, 17, 3.6, rot, { transparent: true, fg: "#fff0cf" });
        return;
      }
      const k = rnd();
      if (k < 0.44) city.glassTower(r, 16 + Math.floor(rnd() * 20), rnd() < 0.6 ? "glassBlue" : "glassBronze");
      else if (k < 0.8) city.setbackTower(r, [8 + Math.floor(rnd() * 6), 5 + Math.floor(rnd() * 4), 3 + Math.floor(rnd() * 3)], rnd() < 0.7 ? "stone" : "brickTan");
      else city.slab(r, 11 + Math.floor(rnd() * 9), "concrete", [], "lobby");
    });
  };

  const towers = (cx: number, cz: number): void => {
    city.slab(rectAt(cx - 22.4, cz - 12, 9, 15), 13 + Math.floor(rnd() * 8), pick(["stucco", "concrete", "deco"] as const), ["e", "w"], "lobby");
    city.slab(rectAt(cx + 20.8, cz - 20.8, 11, 10), 15 + Math.floor(rnd() * 11), pick(["concrete", "deco"] as const), ["n", "s"], "lobby");
    [8, 7, 8].reduce((x, n, i) => {
      city.walkup({ x0: x, x1: x + n * 3.2, z0: cz + 22.4, z1: cz + 38.4 }, 3 + Math.floor(rnd() * 3), pick(["brickRed", "brickTan", "stucco"] as const), { n: "rear", s: "front", w: i ? "party" : "front", e: i === 2 ? "front" : "party" }, "shops");
      return x + n * 3.2;
    }, cx - 36.8);
    for (let k = 0; k < 5; k++) trees.push({ x: cx + 6 + rnd() * 30, y: KERB, z: cz + 2 + rnd() * 14 });
  };

  const HOTELS: Record<number, [string, "deco" | "stucco"]> = { 1: ["THE VESPER", "deco"], 3: ["HOTEL SOLANA", "deco"], 5: ["DUNES INN", "stucco"] };
  const hotel = (cx: number, cz: number, row: number): void => {
    const [name, style] = HOTELS[row];
    const top = city.slab(rectAt(cx - 24, cz, 10, 22), row === 5 ? 9 : 13, style, ["e", "w"], "lobby", row === 3);
    if (row === 3) {
      const p = HELIPADS.hotel;
      buildHelipad(group, geo, p, top + 1.15, [p.x + 9, p.z + 10], { plinth: 1.1 });
      roofAccess(p.x, p.z - 34, top);
    }
    city.slab(rectAt(cx + 17.6, cz - 25.6, 13, 8), 4, style, ["s"], "shops");
    letters(name, cx - 41.2, top + 3.4, cz, 26, 5, -Math.PI / 2, { transparent: true, fg: "#fff2da" });
    letters(name, cx - 41.6, 5.9, cz, 10, 1.5, -Math.PI / 2, { bg: "#14211e", fg: "#f7e7c6" });
    geo.at("metal", cx - 24, cz).box(cx - 40.6, top + 0.8, cz, 0.2, 0.3, 26, rgb("#4b5457"));
    const px = cx + 16, pz = cz + 14, g = geo.at("trim", px, pz), rim = rgb("#efe7d6");
    for (const s of [-1, 1]) {
      g.box(px + s * 9, KERB, pz, 0.9, 0.18, 12.9, rim);
      g.box(px, KERB, pz + s * 6, 17.1, 0.18, 0.9, rim);
    }
    water(px, pz, KERB + 0.1, new THREE.PlaneGeometry(17.2, 11.2).rotateX(-Math.PI / 2));
    for (const [dx, dz] of [[-12, -8], [-12, 9], [12, -8], [12, 9], [0, 10.5]]) palms.push({ x: px + dx, y: KERB, z: pz + dz });
    for (let k = 0; k < 6; k++) g.box(px - 7 + k * 2.8, KERB + 0.24, pz + 8.6, 0.7, 0.1, 1.9, k % 2 ? rgb("#e0793a") : rgb("#f3ead6"), { bottom: true });
  };

  const hospital = (cx: number, cz: number): void => {
    const r = rectAt(cx, cz - 12.8, 23, 13), top = city.slab(r, 6, "concrete", [], "lobby", true);
    city.slab(rectAt(cx + 22.4, cz + 25.6, 9, 7), 2, "concrete", [], "lobby");
    letters("SANTA VELA HOSPITAL", cx, top + 0.9, cz + 8.4, 27, 2.8, 0, { bg: "#f3efe6", fg: "#8e2a22" });
    const g = geo.at("trim", cx, cz), red = rgb("#c23a2c");
    g.box(cx - 30, top - 5.4, cz + 8.2, 1.2, 4.2, 0.4, red);
    g.box(cx - 30, top - 3.9, cz + 8.21, 4.2, 1.2, 0.4, red);
    buildHelipad(group, geo, HELIPADS.hospital, top + 1.15, [cx + 24, cz - 22], { cross: true, plinth: 1.1 });
    roofAccess(cx + 1, cz - 14, top);
    for (const dx of [-28, -20]) geo.at("metal", cx, cz).box(cx + dx, top + 0.02, cz - 14, 3.4, 1.5, 5, rgb("#a7acab"));
    for (let k = 0; k < 6; k++) trees.push({ x: cx - 36 + k * 8, y: KERB, z: cz + 22 + (k % 2) * 9 });
  };

  /** Painted bays on a paved or asphalt surface, plus the cars that use them. */
  const bays = (x0: number, z: number, n: number, yaw: number, fill: number): void => {
    const g = geo.at("trim", x0, z);
    for (let k = 0; k <= n; k++) g.box(x0 + k * 3, KERB, z, 0.12, 0.012, 5.2, [0.92, 0.91, 0.88]);
    for (let k = 0; k < n; k++) if (rnd() < fill) spots.push({ x: x0 + 1.5 + k * 3, z, yaw });
  };

  const mall = (cx: number, cz: number): void => {
    const top = city.slab(rectAt(cx, cz - 16, 25, 15), 2, "deco", [], "shops");
    letters("MERCADO VELA", cx, top + 2.4, cz + 8.5, 30, 5, 0, { bg: "#1d3a3a", fg: "#ffe3b0" });
    const g = geo.at("glassBlue", cx, cz);
    g.box(cx, top + 0.02, cz - 16, 26, 4, 12, WHITE, { uv: 12.8, top: false });
    g.quad([cx - 13, top + 4, cz - 10], [cx + 13, top + 4, cz - 10], [cx + 13, top + 7, cz - 16], [cx - 13, top + 7, cz - 16], 0, 0, 2, 0.4);
    g.quad([cx + 13, top + 4, cz - 22], [cx - 13, top + 4, cz - 22], [cx - 13, top + 7, cz - 16], [cx + 13, top + 7, cz - 16], 0, 0, 2, 0.4);
    bays(cx - 34.5, cz + 19, 23, Math.PI, 0.45);
    bays(cx - 34.5, cz + 34, 23, 0, 0.35);
  };

  const parking = (cx: number, cz: number): void => {
    for (const [dz, yaw] of [[-31, 0], [-13, Math.PI], [5, 0], [23, Math.PI]]) bays(cx - 34.5, cz + dz, 23, yaw, 0.22);
    city.slab(rectAt(cx + 28.8, cz + 35.2, 3, 2), 1, "concrete", [], "shops");
    for (const dx of [-37.5, 37.5]) for (const dz of [-24, 0]) trees.push({ x: cx + dx, y: KERB, z: cz + dz });
  };

  const arena = (cx: number, cz: number): void => {
    const R = 28, n = 40, y0 = KERB, glass = geo.at("glassBronze", cx, cz), trim = geo.at("trim", cx, cz), metal = geo.at("metal", cx, cz);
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
    city.colliders.push({ minX: cx - 24, maxX: cx + 24, minY: 0, maxY: 24, minZ: cz - 24, maxZ: cz + 24 });
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      field.add(cx + Math.sin(a) * 26.4, cz + Math.cos(a) * 26.4, 1.9, true);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const d of [32, 39]) trees.push({ x: cx + sx * d, y: KERB, z: cz + sz * 36 });
  };

  const industrial = (cx: number, cz: number, pad: boolean): void => {
    city.shed(rectAt(cx - 20.8, cz - 20.8, 12, 12), 9);
    city.shed(rectAt(cx + 22.4, cz - 17.6, 11, 14), 11);
    city.shed(rectAt(cx - 16, cz + 24, 15, 10), 8);
    const tones = [0xb5482e, 0x2f6a78, 0xc99a3a, 0x5b6b3f, 0x7c8488];
    // One yard gives up its container stacks for the freight helipad.
    if (pad) return;
    for (let k = 0; k < 5; k++) {
      const x = cx + 14.5 + k * 5, z = cz + 23;
      for (let h = 0; h < 1 + Math.floor(rnd() * 3); h++) containers.push({ x, y: KERB + h * 2.6, z, rot: 0, s: 1, tint: pick(tones) });
      city.solid({ x0: x - 1.22, x1: x + 1.22, z0: z - 3.05, z1: z + 3.05 }, 5);
    }
  };

  const park = (cx: number, cz: number, name: string, fountain: boolean): void => {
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
    for (let k = 0; k < 30; k++) {
      const x = cx + (rnd() - 0.5) * 74, z = cz + (rnd() - 0.5) * 74;
      if (Math.abs(x - cx) < 5 || Math.abs(z - cz) < 5 || Math.hypot(x - cx, z - cz) < 15) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
      if (name === "LAUREL PARK" || k % 3) trees.push({ x, y: KERB, z });
      else palms.push({ x, y: KERB, z });
    }
    for (let k = 0; k < 26; k++) {
      const s = rnd() < 0.5 ? -1 : 1, along = (rnd() - 0.5) * 72;
      if (Math.abs(along) > 13) bushes.push(k % 2 ? { x: cx + s * 3.4, y: KERB, z: cz + along } : { x: cx + along, y: KERB, z: cz + s * 3.4 });
    }
    letters(name, cx + 9, KERB + 1.2, cz + 40.2, 5.4, 1.1, 0, { bg: "#22382a", fg: "#f3e4bf", border: "#d7b67a" });
    for (const dx of [6.8, 11.2]) g.box(cx + dx, KERB, cz + 40.1, 0.14, 1.9, 0.1, rgb("#4a3a2a"));
  };

  for (let r = 0; r < CITY.blockCZ.length; r++) {
    for (let c = 0; c < CITY.blockCX.length; c++) {
      const cx = CITY.blockCX[c], cz = CITY.blockCZ[r];
      switch (BLOCK_KINDS[r][c]) {
        case "downtown": downtown(cx, cz, c === 2 && r === 1, c === 3 && r === 1); break;
        case "towers": towers(cx, cz); break;
        case "hotel": hotel(cx, cz, r); break;
        case "hospital": hospital(cx, cz); break;
        case "mall": mall(cx, cz); break;
        case "arena": arena(cx, cz); break;
        case "parking": parking(cx, cz); break;
        case "industrial": industrial(cx, cz, r === 5 && c === 7); break;
        case "parkLaurel": park(cx, cz, "LAUREL PARK", true); break;
        case "parkPalm": park(cx, cz, "PALM GROVE", false); break;
        case "parkMarina": park(cx, cz, "MARINA GREEN", false); break;
        case "midrise": city.perimeter(cx, cz, { floors: [5, 8], lots: [5, 8], styles: ["brickRed", "brickTan", "stone", "brickDark", "stone"], shops: 0.78 }); break;
        default: city.perimeter(cx, cz, { floors: [2, 5], lots: [3, 6], styles: c === 0 ? ["stucco", "deco", "stucco", "brickTan"] : undefined, shops: 0.55 });
      }
    }
  }
  // Courtyard greenery behind the perimeter blocks.
  for (let r = 0; r < CITY.blockCZ.length; r++) {
    for (let c = 0; c < CITY.blockCX.length; c++) {
      if (BLOCK_KINDS[r][c] !== "midrise" && BLOCK_KINDS[r][c] !== "lowrise") continue;
      for (let k = 0; k < 4; k++) trees.push({ x: CITY.blockCX[c] + (rnd() - 0.5) * 36, y: KERB, z: CITY.blockCZ[r] + (rnd() - 0.5) * 36 });
    }
  }

  /* ================================================================ */
  /*  Kerbside parking, beach and outskirts                            */
  /* ================================================================ */

  const kerbCar = (x: number, z: number, yaw: number): void => {
    if (rnd() < 0.27 && Math.hypot(x - SPAWN.carX, z - SPAWN.carZ) > 13) spots.push({ x, z, yaw });
  };
  for (const x of CITY.xs) for (let i = 0; i < CITY.zs.length - 1; i++) for (let s = 21; s < 90; s += 6.4) {
    kerbCar(x - 6.6, CITY.zs[i] + 8 + s, 0);
    kerbCar(x + 6.6, CITY.zs[i] + 8 + s, Math.PI);
  }
  for (const z of CITY.zs) for (let i = 0; i < CITY.xs.length - 1; i++) for (let s = 21; s < 90; s += 6.4) {
    kerbCar(CITY.xs[i] + 8 + s, z + 6.6, Math.PI / 2);
    kerbCar(CITY.xs[i] + 8 + s, z - 6.6, -Math.PI / 2);
  }

  const onPad = (x: number, z: number): boolean => Math.hypot(x - HELIPADS.beach.x, z - HELIPADS.beach.z) < 13 || (Math.abs(x - HELIPADS.beach.x) < 7 && Math.abs(z - HELIPADS.beach.z - 13.4) < 5);
  const sandy = (x: number, z: number, m: number): boolean => {
    for (const dx of [-m, m]) for (const dz of [-m, m]) if (isRoadAt(x + dx, z + dz)) return false;
    return x > coastX(z) + 17 && Math.abs(z - 205) > 13;
  };
  for (let z = -184; z < 488; z += 15) if (RING_JUNCTIONS.west.every((j) => Math.abs(z - j) > 11) && Math.abs(z - 205) > 9 && !onPad(-355, z)) palms.push({ x: -353.6, y: 0, z, s: 1.05 });
  for (let k = 0; k < 190; k++) {
    const z = -230 + rnd() * 770, x = rnd() < 0.45 ? -374 + rnd() * 15 : coastX(z) + 20 + rnd() * 42;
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
    const z = -170 + rnd() * 660, x = coastX(z) + 24 + rnd() * 34;
    if (!sandy(x, z, 3) || towels.some((t) => Math.hypot(t.x - x, t.z - z) < 8) || palms.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) continue;
    const y = terrainHeight(x, z), yaw = rnd() * 0.8 - 0.4 + (rnd() < 0.5 ? Math.PI : 0), c = rgb(pick(beach));
    parasol(x, z, y, c);
    geo.at("trim", x, z).box(x + 1.8, y + 0.01, z + 0.4, 1, 0.03, 2.1, rgb(pick(beach)), { rot: yaw });
    towels.push({ x: x + 1.8, y: y + 0.05, z: z + 0.4, yaw });
  }
  for (const z of [-90, 92, 300, 440]) {
    const x = -409, y = terrainHeight(x, z), g = geo.at("trim", x, z), teal = rgb("#4d9a96"), cream = rgb("#f2ead8");
    for (const dx of [-1.3, 1.3]) for (const dz of [-1.3, 1.3]) g.box(x + dx, y - 0.4, z + dz, 0.16, 2.8, 0.16, cream);
    g.box(x, y + 2.3, z, 3.6, 0.14, 3.6, cream, { bottom: true });
    g.box(x + 0.3, y + 2.44, z, 2.2, 1.9, 2.4, teal);
    g.box(x, y + 4.34, z, 3.3, 0.14, 3.2, rgb("#e0793a"), { bottom: true });
    for (const dz of [-1.75, 1.75]) g.box(x, y + 3.2, z + dz, 3.6, 0.07, 0.07, cream);
    for (let k = 0; k < 7; k++) g.box(x - 1.9 - k * 0.32, y + 2.1 - k * 0.32, z, 0.34, 0.07, 1.1, cream, { bottom: true });
    city.solid({ x0: x - 1.4, x1: x + 1.4, z0: z - 1.4, z1: z + 1.4 }, 5);
  }

  // Verge between the grid and the ring road.
  for (let k = 0; k < 420; k++) {
    const x = -372 + rnd() * 966, z = -226 + rnd() * 752;
    const inCity = x > -354 && x < 564 && z > -194 && z < 494;
    if (inCity || x < -350 || isRoadAt(x, z) || isRoadAt(x - 3, z) || isRoadAt(x + 3, z) || isRoadAt(x, z - 3) || isRoadAt(x, z + 3)) continue;
    if (k % 3) trees.push({ x, y: terrainHeight(x, z), z });
    else bushes.push({ x, y: terrainHeight(x, z), z });
  }
  // Roadside hoardings facing the ring road.
  [[110, RING.zMin + 17, Math.PI, 0], [330, RING.zMin + 17, Math.PI, 4], [110, RING.zMax - 17, 0, 2], [RING.xMax - 17, 40, Math.PI / 2, 5], [RING.xMax - 17, 260, Math.PI / 2, 6]].forEach(([x, z, rot, n]) => {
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
  const post = (x: number, z: number, r: number): void => void field.add(x, z, r, true);
  const shops = buildShops(group, city, post);
  const eateries = buildEateries(group, city, (x0, z0, x1, z1) => {
    geo.at("plank", x0, z0).floor(x0, z0, x1, z1, KERB, 4);
    geo.at("trim", x0, z0).box((x0 + x1) / 2, -0.1, (z0 + z1) / 2, x1 - x0, KERB + 0.1, z1 - z0, rgb("#6b4c33"), { top: false });
  }, post);

  geo.flush(group, art.city, new Set(["street", "streetEnd", "streetStop", "ring", "asphalt", "paving", "lawn", "plank", "sign"]));

  const street = buildProps(group, art, field, { escapes: city.escapes, tanks: city.tanks, units: city.units, containers, parkBenches }, rnd);
  for (const t of street.trees) trees.push({ x: t.x, y: KERB, z: t.z });
  const inside = new ColliderGrid(city.colliders);
  const greenery = buildVegetation(group, art, field, {
    trees: trees.filter((t) => !inside.blocked(t.x, t.z, 1.2) && shopAt(t.x, t.z, 2.4) < 0),
    palms: palms.filter((t) => !inside.blocked(t.x, t.z, 0.8) && shopAt(t.x, t.z, 2.4) < 0),
    bushes: bushes.filter((t) => shopAt(t.x, t.z, 1.4) < 0),
  });
  const attractions = buildAttractions(group, art);
  const pools: InstancePool[] = [...street.pools, ...greenery.pools];

  // Cars may not use the pier; people can.
  const grid = new ColliderGrid(city.colliders);
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }

  return {
    group,
    grid,
    props: field,
    parkingSpots: spots,
    benches: street.benches,
    towels,
    update(time, dt, camera, focus, wide) {
      advanceSignals(dt);
      env.update(time, camera, focus, wide);
      attractions.update(time, dt);
      greenery.update(time);
      field.update(dt);
      street.update(dt, focus.x, focus.z);
      shops.update(focus.x, focus.z);
      eateries.update(focus.x, focus.z);
      poolTime.value = time;
      for (const p of pools) p.refresh(focus.x, focus.z, wide ? 2.2 : 1);
    },
  };
}

export type { Rect };

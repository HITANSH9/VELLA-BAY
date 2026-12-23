/**
 * Vela Bay — shared layout constants.
 * The city is an original, procedurally built world (no external map or game assets).
 * Units are metres. +X is east, +Z is south, +Y is up.
 *
 * Grid: 9 avenues × 7 streets → 8 × 6 = 48 city blocks, wrapped by a ring road.
 */

export const CITY = {
  xs: [-330, -220, -110, 0, 110, 220, 330, 440, 550],
  zs: [-180, -70, 40, 150, 260, 370, 480],
  roadW: 16,
  halfRoad: 8,
  blockHalf: 47,
  lotHalf: 42,
  sidewalk: 5,
  blockCX: [-275, -165, -55, 55, 165, 275, 385, 495],
  blockCZ: [-125, -15, 95, 205, 315, 425],
  minX: -338,
  maxX: 558,
  minZ: -188,
  maxZ: 488,
} as const;

export const RING = {
  xMin: -390,
  xMax: 610,
  zMin: -240,
  zMax: 540,
  roadW: 22,
  halfW: 11,
  lane: 2.8,
  speed: 21,
} as const;

/** Coordinates along the ring road where city connectors meet it. */
export const RING_JUNCTIONS = {
  north: [-220, 0, 220, 440],
  south: [-220, 0, 220, 440],
  east: [-70, 150, 370],
  west: [40, 150, 370],
} as const;

/** Height of the pavement above the carriageway. */
export const KERB = 0.16;
/** Corner radius of every block's pavement. */
export const CORNER_R = 5;
/** Pavement that wraps the grid on its north, east and south sides. */
export const OUTER_W = 3.5;
/** Timber promenade between Ocean Avenue and the sand (x range). */
export const BOARDWALK = { x0: -352, x1: -338 } as const;
/** Pedestrian lane measured from a block's centre; crosswalks line up with it. */
export const WALK_OFF = 43.3;

export const PIER = {
  z: 205,
  rampX0: -402,
  rampX1: -420,
  deckX0: -420,
  deckX1: -556,
  deckY: 1.6,
  halfW: 5.4,
  rampHalfW: 4.6,
  wheelX: -534,
  wheelRadius: 14,
  wheelHubY: 21,
} as const;

export const SPAWN = {
  x: -340.3,
  z: 191.5,
  yaw: Math.PI / 2,
  carX: -336.6,
  carZ: 194.4,
  carYaw: 0,
} as const;

export const WORLD_BOUNDS = {
  minX: -610,
  maxX: 960,
  minZ: -700,
  maxZ: 920,
} as const;

/** Gun shops. (x, z) is the middle of the building; the door faces south, onto the street. */
export const SHOP = { w: 14, d: 12, h: 4.5, counterZ: -2.6, clerkZ: -4.1 } as const;
export interface ShopSite {
  name: string;
  area: string;
  x: number;
  z: number;
}
export const SHOPS: readonly ShopSite[] = [
  { name: "Vela Arms", area: "Civic Quarter", x: -181, z: 240 },
  { name: "Vela Arms", area: "Eastside North", x: 299, z: -90 },
  { name: "Vela Arms", area: "Eastgate", x: 519, z: 20 },
  { name: "Vela Arms", area: "Marina District", x: 369, z: 460 },
];

/** Inside a shop's walls, give or take `m` metres. */
export function shopAt(x: number, z: number, m = 0): number {
  return SHOPS.findIndex((s) => Math.abs(x - s.x) < SHOP.w / 2 + m && Math.abs(z - s.z) < SHOP.d / 2 + m);
}

/** Landing pads and what each is there for. Roof pads take their height from the building. */
export interface HelipadSite {
  name: string;
  why: string;
  x: number;
  z: number;
  r: number;
  roof: boolean;
}
export const HELIPADS = {
  hospital: { name: "Hospital helipad", why: "Emergency patients, straight to the trauma ward", x: 397, z: -139, r: 7.4, roof: true },
  tower: { name: "Bayline Tower helipad", why: "Executive transfers for the business district", x: 33.4, z: -36.6, r: 8, roof: true },
  hotel: { name: "Hotel Solana helipad", why: "Resort guests from the airport", x: -299, z: 220, r: 7.6, roof: true },
  beach: { name: "Bay Rescue helipad", why: "Lifeguard and sea rescue flights", x: -366.6, z: 285, r: 8, roof: false },
  freight: { name: "Eastgate freight helipad", why: "Urgent cargo for the industrial yards", x: 520.5, z: 449, r: 9, roof: false },
} as const satisfies Record<string, HelipadSite>;
/** Top of the beach pad's concrete, above the sand. */
export const BEACH_PAD_Y = 0.3;

/** Half-extent (metres) of the square world map. */
export const MAP_EXTENT = 960;

export type BlockKind =
  | "downtown"
  | "towers"
  | "midrise"
  | "lowrise"
  | "hotel"
  | "hospital"
  | "mall"
  | "arena"
  | "parkLaurel"
  | "parkPalm"
  | "parkMarina"
  | "parking"
  | "industrial";

/** Row index is north→south (0..5), column index is west→east (0..7). */
export const BLOCK_KINDS: BlockKind[][] = [
  ["midrise", "towers", "downtown", "downtown", "lowrise", "industrial", "hospital", "lowrise"],
  ["hotel", "towers", "downtown", "downtown", "lowrise", "lowrise", "midrise", "industrial"],
  ["lowrise", "parkLaurel", "downtown", "downtown", "arena", "lowrise", "mall", "lowrise"],
  ["hotel", "parking", "midrise", "midrise", "parkPalm", "lowrise", "lowrise", "towers"],
  ["lowrise", "midrise", "towers", "downtown", "lowrise", "parkMarina", "midrise", "lowrise"],
  ["hotel", "lowrise", "lowrise", "midrise", "industrial", "lowrise", "parking", "industrial"],
];

export function isPark(kind: BlockKind): boolean {
  return kind === "parkLaurel" || kind === "parkPalm" || kind === "parkMarina";
}

/** True when the point lies on any driveable road surface (grid, ring, connectors). */
export function isRoadAt(x: number, z: number): boolean {
  for (const cx of CITY.xs) {
    if (Math.abs(x - cx) <= CITY.halfRoad && z >= CITY.minZ && z <= CITY.maxZ) return true;
  }
  for (const cz of CITY.zs) {
    if (Math.abs(z - cz) <= CITY.halfRoad && x >= CITY.minX && x <= CITY.maxX) return true;
  }
  if (Math.abs(z - RING.zMin) <= RING.halfW && x >= RING.xMin - RING.halfW && x <= RING.xMax + RING.halfW) return true;
  if (Math.abs(z - RING.zMax) <= RING.halfW && x >= RING.xMin - RING.halfW && x <= RING.xMax + RING.halfW) return true;
  if (Math.abs(x - RING.xMin) <= RING.halfW && z >= RING.zMin && z <= RING.zMax) return true;
  if (Math.abs(x - RING.xMax) <= RING.halfW && z >= RING.zMin && z <= RING.zMax) return true;
  for (const cx of RING_JUNCTIONS.north) {
    if (Math.abs(x - cx) <= CITY.halfRoad && z <= CITY.zs[0] && z >= RING.zMin) return true;
  }
  for (const cx of RING_JUNCTIONS.south) {
    if (Math.abs(x - cx) <= CITY.halfRoad && z >= CITY.zs[CITY.zs.length - 1] && z <= RING.zMax) return true;
  }
  for (const cz of RING_JUNCTIONS.east) {
    if (Math.abs(z - cz) <= CITY.halfRoad && x >= CITY.xs[CITY.xs.length - 1] && x <= RING.xMax) return true;
  }
  for (const cz of RING_JUNCTIONS.west) {
    if (Math.abs(z - cz) <= CITY.halfRoad && x >= RING.xMin && x <= CITY.xs[0]) return true;
  }
  return false;
}

/** Pavement height at a point: KERB on blocks, promenade and outer pavement, 0 on tarmac. */
export function kerbAt(x: number, z: number): number {
  const c = Math.floor((x + 330) / 110);
  const r = Math.floor((z + 180) / 110);
  if (c >= 0 && r >= 0 && c < CITY.blockCX.length && r < CITY.blockCZ.length) {
    const ax = Math.abs(x - CITY.blockCX[c]);
    const az = Math.abs(z - CITY.blockCZ[r]);
    if (ax <= CITY.blockHalf && az <= CITY.blockHalf) {
      const ex = ax - (CITY.blockHalf - CORNER_R);
      const ez = az - (CITY.blockHalf - CORNER_R);
      return ex > 0 && ez > 0 && ex * ex + ez * ez > CORNER_R * CORNER_R ? 0 : KERB;
    }
  }
  const near = (list: readonly number[], v: number): boolean => list.some((j) => Math.abs(v - j) < CITY.halfRoad);
  const inZ = z >= CITY.minZ - OUTER_W && z <= CITY.maxZ + OUTER_W;
  if (x >= BOARDWALK.x0 && x < BOARDWALK.x1 && inZ) return near(RING_JUNCTIONS.west, z) ? 0 : KERB;
  if (x >= CITY.minX && x <= CITY.maxX + OUTER_W && inZ) {
    if (z < CITY.minZ) return near(RING_JUNCTIONS.north, x) ? 0 : KERB;
    if (z > CITY.maxZ) return near(RING_JUNCTIONS.south, x) ? 0 : KERB;
    if (x > CITY.maxX) return near(RING_JUNCTIONS.east, z) ? 0 : KERB;
  }
  return 0;
}

/** True on tarmac or paving, where tyres have full grip. */
export function isFirmAt(x: number, z: number): boolean {
  if (isRoadAt(x, z)) return true;
  const c = Math.floor((x + 330) / 110);
  const r = Math.floor((z + 180) / 110);
  if (c >= 0 && r >= 0 && c < CITY.blockCX.length && r < CITY.blockCZ.length) {
    if (!isPark(BLOCK_KINDS[r][c])) return true;
    return Math.abs(x - CITY.blockCX[c]) > 40.5 || Math.abs(z - CITY.blockCZ[r]) > 40.5;
  }
  return kerbAt(x, z) > 0;
}

/** The lead: an original character, night-shift courier turned driver. */
export const HERO = { name: "Dario Sol", first: "Dario" } as const;

export const NAMES = {
  city: "Vela Bay",
  character: HERO.name,
  districts: [
    "Vesper Beach",
    "Laurel Heights",
    "Downtown Vela",
    "Civic Quarter",
    "Eastside",
    "Eastgate",
    "Southbank",
    "Marina District",
    "Mesa Verde",
  ],
};

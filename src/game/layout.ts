/**
 * Vela Bay — the city plan. Everything that needs to know where a street, a block or
 * the coast road is reads it from here.
 * Units are metres. +X is east, +Z is south, +Y is up.
 */

/* ------------------------------------------------------------------ */
/*  Streets and blocks                                                 */
/* ------------------------------------------------------------------ */

/** Centre lines of the avenues (north to south) and streets (west to east). None are evenly spaced. */
export const XS: readonly number[] = [-330, -228, -112, 14, 128, 214, 316, 430, 560];
export const ZS: readonly number[] = [-222, -128, -20, 62, 122, 226, 312, 414, 532];
/** Half the width of each, kerb to kerb. The two wide ones are boulevards with a planted strip down the middle. */
export const XHALF: readonly number[] = [8, 8, 8, 10, 8, 8, 8, 8, 8];
export const ZHALF: readonly number[] = [8, 8, 8, 8, 8, 10, 8, 8, 8];
export const AVENUES = ["Ocean Drive", "Palm Ave", "Laurel Ave", "Grand Ave", "Harbor Ave", "Orchard Ave", "Mason Ave", "Eastgate Ave", "Quarry Ave"];
export const STREETS = ["Crest St", "Garden St", "Park St", "North Canal St", "South Canal St", "Mission Blvd", "Union St", "Market St", "Flats St"];
/** Half the width of a boulevard's middle strip. */
export const MEDIAN = 1.2;

export type BlockKind = "downtown" | "towers" | "midrise" | "lowrise" | "suburb" | "hotel" | "hospital" | "mall" | "arena" | "civic" | "laurel" | "palm" | "parking" | "industrial" | "yard" | "canal";

export interface Block {
  id: string;
  kind: BlockKind;
  district: string;
  cx: number;
  cz: number;
  /** Half its size, from the middle to the kerb. */
  hx: number;
  hz: number;
}

/** One name per cell between two avenues and two streets, north at the top. Cells with the same name make one large block; a dot is open country. */
const CELLS = `
  vesper  crest1  crest2  crest3  gate    .       .       .
  shore1  laurel  laurel  trade   spire   hospit  works1  .
  shore2  laurel  laurel  bank    glass   east1   east2   works2
  canal0  canal1  canal1  canal2  canal3  canal4  canal4  canal5
  solana  mission market  civic   vela    arena   arena   works3
  shore3  garage  union   court   heights orchard mall    mall
  dunes   south1  palm    south2  south3  south4  yard    yard
  .       flats1  flats2  flats3  flats4  lot     works4  .`
  .trim().split("\n").map((r) => r.trim().split(/\s+/));

const ABOUT: Record<string, readonly [BlockKind, string]> = {
  vesper: ["hotel", "Vesper Beach"], shore1: ["lowrise", "Vesper Beach"], shore2: ["lowrise", "Vesper Beach"], solana: ["hotel", "Vesper Beach"], shore3: ["lowrise", "Vesper Beach"], dunes: ["hotel", "Vesper Beach"],
  crest1: ["suburb", "Laurel Heights"], crest2: ["suburb", "Laurel Heights"], crest3: ["suburb", "Laurel Heights"], gate: ["midrise", "Laurel Heights"], laurel: ["laurel", "Laurel Park"],
  trade: ["downtown", "Downtown"], spire: ["towers", "Downtown"], bank: ["downtown", "Downtown"], glass: ["downtown", "Downtown"],
  hospit: ["hospital", "Eastgate"], works1: ["industrial", "Eastgate"], east1: ["midrise", "Eastgate"], east2: ["lowrise", "Eastgate"], works2: ["industrial", "Eastgate"],
  canal0: ["canal", "Canal Row"], canal1: ["canal", "Canal Row"], canal2: ["canal", "Canal Row"], canal3: ["canal", "Canal Row"], canal4: ["canal", "Canal Row"], canal5: ["canal", "Canal Row"],
  mission: ["midrise", "Mission"], market: ["lowrise", "Mission"], garage: ["parking", "Mission"], union: ["midrise", "Mission"],
  civic: ["civic", "Civic Center"], vela: ["downtown", "Civic Center"], court: ["downtown", "Civic Center"], heights: ["towers", "Civic Center"],
  arena: ["arena", "Arena District"], works3: ["industrial", "Arena District"], orchard: ["lowrise", "Arena District"], mall: ["mall", "Mercado"],
  south1: ["lowrise", "Southbank"], palm: ["palm", "Southbank"], south2: ["midrise", "Southbank"], south3: ["lowrise", "Southbank"], south4: ["towers", "Southbank"],
  flats1: ["suburb", "Sunset Flats"], flats2: ["suburb", "Sunset Flats"], flats3: ["lowrise", "Sunset Flats"], flats4: ["midrise", "Sunset Flats"], lot: ["parking", "Sunset Flats"],
  yard: ["yard", "Quarry Yards"], works4: ["industrial", "Quarry Yards"],
};

const COLS = XS.length - 1, ROWS = ZS.length - 1;
const cellId = (c: number, r: number): string => (c < 0 || r < 0 || c >= COLS || r >= ROWS ? "." : CELLS[r][c]);

export const BLOCKS: readonly Block[] = Object.keys(ABOUT).map((id) => {
  let c0 = 99, c1 = -1, r0 = 99, r1 = -1;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (CELLS[r][c] === id) {
    c0 = Math.min(c0, c);
    c1 = Math.max(c1, c);
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
  }
  const x0 = XS[c0] + XHALF[c0], x1 = XS[c1 + 1] - XHALF[c1 + 1], z0 = ZS[r0] + ZHALF[r0], z1 = ZS[r1 + 1] - ZHALF[r1 + 1];
  return { id, kind: ABOUT[id][0], district: ABOUT[id][1], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
});
const BY_ID = new Map(BLOCKS.map((b) => [b.id, b]));
export const block = (id: string): Block => BY_ID.get(id) as Block;

/** Index of the gap between two lines that `v` falls in, −1 outside. */
function slot(list: readonly number[], v: number): number {
  if (v < list[0] || v >= list[list.length - 1]) return -1;
  let i = 0;
  while (v >= list[i + 1]) i++;
  return i;
}

/** The block a point lies in, measured to the middle of the streets around it. */
export function blockNear(x: number, z: number): Block | null {
  const c = slot(XS, x), r = slot(ZS, z);
  return c < 0 || r < 0 ? null : (BY_ID.get(CELLS[r][c]) ?? null);
}

export function isPark(kind: BlockKind): boolean {
  return kind === "laurel" || kind === "palm";
}

export interface Junction {
  x: number;
  z: number;
  ix: number;
  iz: number;
  /** Half the width of the avenue and of the street that meet here. */
  hx: number;
  hz: number;
  n: boolean;
  e: boolean;
  s: boolean;
  w: boolean;
  /** How many roads leave it. Three or more get traffic lights. */
  arms: number;
}

/** Stretch of street between two junctions. */
export interface Street {
  a: Junction;
  b: Junction;
  /** Runs north to south. */
  ns: boolean;
  half: number;
  /** Which line it lies on. */
  line: number;
  wide: boolean;
}

/** Is there a street along the line between two cells? */
const between = (a: string, b: string): boolean => a !== b;

/** City streets that carry on to the highway: which junction, and which way. */
const EXITS: ReadonlyArray<readonly [ix: number, iz: number, dir: "n" | "e" | "s", name: string]> = [
  [2, 0, "n", "Laurel Heights"], [3, 0, "n", "Downtown"], [6, 1, "n", "Eastgate"],
  [8, 2, "e", "Eastgate"], [8, 5, "e", "Arena District"], [8, 7, "e", "Quarry Yards"],
  [6, 8, "s", "Quarry Yards"], [3, 8, "s", "Southbank"],
];
/** Where the highway takes over from Ocean Drive, at the top and at the bottom. */
const HIGHWAY_ENDS: ReadonlyArray<readonly [number, number, "n" | "s"]> = [[0, 0, "n"], [0, 7, "s"]];

const grid: Array<Array<Junction | null>> = ZS.map((z, iz) => XS.map((x, ix) => {
  const nw = cellId(ix - 1, iz - 1), ne = cellId(ix, iz - 1), sw = cellId(ix - 1, iz), se = cellId(ix, iz);
  const j: Junction = { x, z, ix, iz, hx: XHALF[ix], hz: ZHALF[iz], n: between(nw, ne), e: between(ne, se), s: between(sw, se), w: between(nw, sw), arms: 0 };
  for (const [a, b, d] of EXITS) if (a === ix && b === iz) j[d] = true;
  for (const [a, b, d] of HIGHWAY_ENDS) if (a === ix && b === iz) j[d] = true;
  j.arms = [j.n, j.e, j.s, j.w].filter(Boolean).length;
  // Nothing meets here: the street runs straight past, or there is none.
  return j.arms < 2 || (j.arms === 2 && j.n === j.s) ? null : j;
}));
export const JUNCTIONS: readonly Junction[] = grid.flat().filter((j): j is Junction => j !== null);
export const junctionAt = (ix: number, iz: number): Junction | null => grid[iz]?.[ix] ?? null;

export const SEGMENTS: readonly Street[] = (() => {
  const out: Street[] = [];
  for (const j of JUNCTIONS) {
    if (j.e) for (let k = j.ix + 1; k < XS.length; k++) {
      const o = grid[j.iz][k];
      if (o) {
        if (o.w) out.push({ a: j, b: o, ns: false, half: j.hz, line: j.iz, wide: j.hz > 8 });
        break;
      }
    }
    if (j.s) for (let k = j.iz + 1; k < ZS.length; k++) {
      const o = grid[k][j.ix];
      if (o) {
        if (o.n) out.push({ a: j, b: o, ns: true, half: j.hx, line: j.ix, wide: j.hx > 8 });
        break;
      }
    }
  }
  return out;
})();

/** Outline of the built-up area. */
export const TOWN = { minX: XS[0] - 8, maxX: XS[COLS] + 8, minZ: ZS[0] - 8, maxZ: ZS[ROWS] + 8 } as const;

/** Height of the pavement above the carriageway. */
export const KERB = 0.16;
/** Corner radius of every block's pavement. */
export const CORNER_R = 5;
/** Pavement along streets that have open country on one side. */
export const OUTER_W = 3.5;
/** People walk this far in from the kerb; crosswalks line up with it. */
export const WALK_IN = 3.7;
/** Pavement between the kerb and the plots. */
export const SIDEWALK = 5;

/* ------------------------------------------------------------------ */
/*  Canal                                                              */
/* ------------------------------------------------------------------ */

/** The canal runs from the east side of town, under every avenue, across the beach and into the bay. */
export const CANAL = { z0: ZS[3] + 14, z1: ZS[4] - 14, x0: -520, x1: XS[8] - 14 } as const;
/** Solid ground above the canal: the avenues and the promenade cross it on bridges. */
const BRIDGES: ReadonlyArray<readonly [number, number]> = [[-352, -316.5], ...SEGMENTS.filter((s) => s.ns && s.a.iz === 3 && s.line > 0).map((s) => [s.a.x - s.half - 5.5, s.a.x + s.half + 5.5] as const)];
export const CANAL_BRIDGES = BRIDGES;
/** Open water of the canal (not under a bridge), give or take `m` metres. */
export function inCanal(x: number, z: number, m = 0): boolean {
  return z > CANAL.z0 - m && z < CANAL.z1 + m && x < CANAL.x1 + m && x > -352 && BRIDGES.every(([a, b]) => x < a + m || x > b - m) || (x <= -352 + m && x > CANAL.x0 && z > CANAL.z0 - m && z < CANAL.z1 + m);
}

/** The part of a canal block that is water. */
export function canalCut(b: Block): Rect4 {
  return { x0: b.cx - b.hx + 5.5, x1: Math.min(CANAL.x1, b.cx + b.hx - 5.5), z0: CANAL.z0, z1: CANAL.z1 };
}

/** Paths through the parks, in metres from the middle of the block. */
export const PARK_PATHS: Record<string, { xs: readonly number[]; zs: readonly number[] }> = {
  laurel: { xs: [-58, 0, 58], zs: [0] },
  palm: { xs: [0], zs: [0] },
};
/** The lake in Laurel Park: an oval. */
export const LAKE = { x: block("laurel").cx - 85, z: block("laurel").cz + 40, rx: 17, rz: 28 } as const;

/* ------------------------------------------------------------------ */
/*  Roads outside the grid                                             */
/* ------------------------------------------------------------------ */

export interface PathPoint {
  x: number;
  z: number;
  /** Metres from the start, and height. */
  s: number;
  y: number;
}

/** A road that bends: a line with its corners rounded off, that can say how far away it is. */
export class RoadPath {
  readonly pts: PathPoint[] = [];
  readonly length: number;
  private readonly cells = new Map<number, number[]>();

  constructor(corners: ReadonlyArray<readonly [x: number, z: number, r?: number]>, readonly half: number, rise: (s: number, len: number) => number = () => 0) {
    const raw: Array<[number, number]> = [];
    corners.forEach(([x, z, r = 0], i) => {
      const p = corners[i - 1], n = corners[i + 1];
      if (!p || !n || !r) return void raw.push([x, z]);
      const ax = p[0] - x, az = p[1] - z, bx = n[0] - x, bz = n[1] - z, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb))));
      const t = Math.min(r * Math.tan(turn / 2), la * 0.49, lb * 0.49), k = Math.max(2, Math.ceil((r * turn) / 7));
      for (let q = 0; q <= k; q++) {
        const u = q / k, a = (1 - u) * (1 - u), b = u * u;
        raw.push([x + (ax / la) * t * a + (bx / lb) * t * b, z + (az / la) * t * a + (bz / lb) * t * b]);
      }
    });
    let s = 0;
    for (let i = 0; i < raw.length; i++) {
      const [x, z] = raw[i], last = raw[i - 1];
      if (last) {
        const d = Math.hypot(x - last[0], z - last[1]), n = Math.max(1, Math.round(d / 9));
        if (d < 0.05) continue;
        for (let k = 1; k <= n; k++) this.pts.push({ x: last[0] + ((x - last[0]) * k) / n, z: last[1] + ((z - last[1]) * k) / n, s: s + (d * k) / n, y: 0 });
        s += d;
      } else this.pts.push({ x, z, s: 0, y: 0 });
    }
    this.length = s;
    this.pts.forEach((p, i) => {
      p.y = rise(p.s, s);
      if (!i) return;
      const o = this.pts[i - 1], R = 44;
      for (let a = Math.floor((Math.min(o.x, p.x) - R) / 32); a <= Math.floor((Math.max(o.x, p.x) + R) / 32); a++) for (let b = Math.floor((Math.min(o.z, p.z) - R) / 32); b <= Math.floor((Math.max(o.z, p.z) + R) / 32); b++) {
        const key = (a + 500) * 1000 + b + 500, l = this.cells.get(key);
        if (l) l.push(i);
        else this.cells.set(key, [i]);
      }
    });
  }

  /** Nearest point of the road within about forty metres: distance, metres along it and its height there. */
  near(x: number, z: number): { d: number; s: number; y: number } | null {
    const list = this.cells.get((Math.floor(x / 32) + 500) * 1000 + Math.floor(z / 32) + 500);
    if (!list) return null;
    let best = Infinity, s = 0, y = 0;
    for (const i of list) {
      const a = this.pts[i - 1], b = this.pts[i], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
      if (d >= best) continue;
      best = d;
      s = a.s + (b.s - a.s) * t;
      y = a.y + (b.y - a.y) * t;
    }
    return best < 44 ? { d: best, s, y } : null;
  }

  /** Position and direction `s` metres along. */
  at(s: number): { x: number; z: number; y: number; dx: number; dz: number } {
    let lo = 1, hi = this.pts.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.pts[m].s < s) lo = m + 1;
      else hi = m;
    }
    const a = this.pts[lo - 1], b = this.pts[lo], l = b.s - a.s, t = (s - a.s) / l;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
  }
}

/** Coast Highway: leaves Ocean Drive at the top of the beach, loops round the city along the hills, and comes back at the bottom. */
export const HIGHWAY = new RoadPath([
  [-330, -222], [-330, -300, 70], [-245, -352, 80], [100, -352, 110], [250, -268, 110], [400, -268, 110], [600, -170, 120], [672, -70, 80], [672, 40, 120], [640, 130, 120],
  [640, 290, 120], [676, 370, 120], [676, 470, 80], [560, 610, 90], [400, 634, 120], [230, 634, 120], [110, 600, 120], [-70, 600, 120], [-230, 640, 110], [-330, 560, 70], [-330, 414],
], 11);
export const HIGHWAY_LANE = 2.8;

/** Winds up from the highway to the observatory. */
export const SKYLINE = new RoadPath([
  [-180, -352], [-180, -396, 30], [-96, -424, 34], [-40, -486, 40], [-104, -560, 40], [-196, -520, 34], [-262, -560, 34], [-330, -548, 30], [-352, -528],
], 4.4, (s, len) => {
  const t = Math.max(0, Math.min(1, (s - 14) / (len - 40)));
  let y = 92 * (t * t * (3 - 2 * t) * 0.35 + t * 0.65);
  // Ease into the level summit plateau instead of meeting it at full grade.
  const u = Math.max(0, Math.min(1, (s - (len - 84)) / 64));
  y += (92 - y) * (u * u * (3 - 2 * u));
  return y;
});
/** Level ground at the top of the road. */
export const SUMMIT = { x: -368, z: -520, y: 92, r: 30 } as const;

/** Where a city street reaches the highway. */
export interface Exit {
  from: Junction;
  x: number;
  z: number;
  /** Metres along the highway. */
  s: number;
  half: number;
  dir: "n" | "e" | "s";
  name: string;
}
export const HIGHWAY_EXITS: readonly Exit[] = EXITS.map(([ix, iz, dir, name]) => {
  const from = grid[iz][ix] as Junction, dx = dir === "e" ? 1 : 0, dz = dir === "n" ? -1 : dir === "s" ? 1 : 0;
  let best: Exit | null = null;
  for (let t = 20; t < 200; t += 0.5) {
    const x = from.x + dx * t, z = from.z + dz * t, q = HIGHWAY.near(x, z);
    if (q && q.d < 0.6 && (!best || q.d < Math.hypot(best.x - x, best.z - z))) {
      best = { from, x, z, s: q.s, half: dir === "e" ? from.hz : from.hx, dir, name };
      if (q.d < 0.3) break;
    }
  }
  return best as Exit;
});

export interface Rect4 {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Straight road from the last junction to the edge of the highway. */
export const LINKS: ReadonlyArray<Rect4 & { exit: Exit; ns: boolean }> = HIGHWAY_EXITS.map((e) => {
  const { from: j, half: h } = e;
  if (e.dir === "n") return { exit: e, ns: true, x0: j.x - h, x1: j.x + h, z0: e.z + HIGHWAY.half, z1: j.z - j.hz };
  if (e.dir === "s") return { exit: e, ns: true, x0: j.x - h, x1: j.x + h, z0: j.z + j.hz, z1: e.z - HIGHWAY.half };
  return { exit: e, ns: false, x0: j.x + j.hx, x1: e.x - HIGHWAY.half, z0: j.z - h, z1: j.z + h };
});

/* ------------------------------------------------------------------ */
/*  Promenade, pier, outer pavement                                    */
/* ------------------------------------------------------------------ */

/** Timber promenade between Ocean Drive and the sand. */
export const BOARDWALK = { x0: -352, x1: -338, z0: ZS[0] - 8, z1: ZS[7] + 8 } as const;

/** Pavement strips along the edge of town. */
export const OUTER: readonly Rect4[] = (() => {
  const out: Rect4[] = [], W = OUTER_W, open = (c: number, r: number): boolean => cellId(c, r) === ".";
  const inside = (x: number, z: number): boolean => LINKS.some((l) => x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) || (HIGHWAY.near(x, z)?.d ?? 99) < 16 || x < TOWN.minX;
  // Cut the edge into short pieces between every line that matters, and keep those next to a street but not on one.
  const xs = [...new Set(XS.flatMap((x, i) => [x - XHALF[i] - W, x - XHALF[i], x + XHALF[i], x + XHALF[i] + W]))].sort((a, b) => a - b), zs = [...new Set(ZS.flatMap((z, i) => [z - ZHALF[i] - W, z - ZHALF[i], z + ZHALF[i], z + ZHALF[i] + W]))].sort((a, b) => a - b);
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2;
    const c = slot([-9e3, ...XS, 9e3], x) - 1, r = slot([-9e3, ...ZS, 9e3], z) - 1;
    if (!open(c, r) || isStreet(x, z) || inside(x, z)) continue;
    if (![[W, 0], [-W, 0], [0, W], [0, -W], [W, W], [W, -W], [-W, W], [-W, -W]].some(([dx, dz]) => isStreet(x + dx, z + dz))) continue;
    const last = out[out.length - 1];
    if (last && last.x1 === xs[i] && last.z0 === zs[j] && last.z1 === zs[j + 1]) last.x1 = xs[i + 1];
    else out.push({ x0: xs[i], z0: zs[j], x1: xs[i + 1], z1: zs[j + 1] });
  }
  return out;
})();

/** On the carriageway of a city street, junctions included. */
function isStreet(x: number, z: number): boolean {
  for (const j of JUNCTIONS) if (Math.abs(x - j.x) <= j.hx && Math.abs(z - j.z) <= j.hz) return true;
  for (const s of SEGMENTS) {
    if (s.ns ? Math.abs(x - s.a.x) <= s.half && z > s.a.z && z < s.b.z : Math.abs(z - s.a.z) <= s.half && x > s.a.x && x < s.b.x) return true;
  }
  return false;
}

export const PIER = {
  z: 176,
  rampX0: -352,
  rampX1: -368,
  deckX0: -368,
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
  z: 158.5,
  yaw: Math.PI / 2,
  carX: -336.6,
  carZ: 161.4,
  carYaw: 0,
} as const;

export const WORLD_BOUNDS = {
  minX: -610,
  maxX: 960,
  minZ: -760,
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
/** Places at the southern edge of a block, `dx` metres from its middle. */
const front = (id: string, dx: number): { x: number; z: number; area: string } => {
  const b = block(id);
  return { x: b.cx + dx, z: b.cz + b.hz - 12, area: b.district };
};
export const SHOPS: readonly ShopSite[] = [
  { name: "Vela Arms", ...front("garage", -16) },
  { name: "Vela Arms", ...front("works1", 24) },
  { name: "Vela Arms", ...front("works3", 30) },
  { name: "Vela Arms", ...front("lot", -13) },
];

/** Restaurants. Same counter and clerk positions as the gun shops, in a wider room. */
export const EATERY = { w: 16, d: 12, h: 4.4 } as const;
/** Places to sit, in the room's own axes: x, z and the way the sitter faces. */
export const SEATS: ReadonlyArray<readonly [number, number, number]> = [-6.62, 6.62].flatMap((x) => [0.3, 3.25].flatMap((z) => [[x, z - 0.8, 0], [x, z + 0.8, Math.PI]] as const));

export type VenueId = "arms1" | "arms2" | "arms3" | "arms4" | "pier" | "tandoor" | "luna" | "koi" | "dealer";
/** Anywhere with a counter to buy things at. `turn` 1 faces the door east instead of south. */
export interface Venue extends ShopSite {
  id: VenueId;
  kind: "guns" | "food" | "cars";
  turn: 0 | 1;
  w: number;
  d: number;
}
const eatery = (id: VenueId, name: string, at: { x: number; z: number; area: string }, turn: 0 | 1 = 0): Venue => ({ id, kind: "food", name, ...at, turn, w: EATERY.w, d: EATERY.d });
export const VENUES: readonly Venue[] = [
  ...SHOPS.map((s, i): Venue => ({ ...s, id: (["arms1", "arms2", "arms3", "arms4"] as const)[i], kind: "guns", turn: 0, w: SHOP.w, d: SHOP.d })),
  eatery("pier", "Pier Grill", { area: "Vesper Beach", x: -359.5, z: 240 }, 1),
  eatery("tandoor", "Tandoor House", front("garage", 10)),
  eatery("luna", "Casa Luna", front("palm", 24)),
  eatery("koi", "Koi Noodle Bar", front("lot", 12)),
  { id: "dealer", kind: "cars", name: "Sol Motors", ...front("lot", -32), turn: 0, w: 14, d: 12 },
];

/** World position to the venue's own axes (door towards +z), and back. */
export function venueLocal(v: Venue, x: number, z: number): [number, number] {
  return v.turn ? [v.z - z, x - v.x] : [x - v.x, z - v.z];
}
export function venueWorld(v: Venue, lx: number, lz: number): [number, number] {
  return v.turn ? [v.x + lz, v.z - lx] : [v.x + lx, v.z + lz];
}

/** Which venue's walls hold this spot, give or take `m` metres, or -1. */
export function shopAt(x: number, z: number, m = 0): number {
  return VENUES.findIndex((v) => {
    const [lx, lz] = venueLocal(v, x, z);
    return Math.abs(lx) < v.w / 2 + m && Math.abs(lz) < v.d / 2 + m;
  });
}

/** Timber deck the beach restaurant stands on, joined to the promenade. */
export const DECK = { x0: -367, x1: BOARDWALK.x0, z0: 230.5, z1: 249.5 } as const;

/** Landing pads and what each is there for. Roof pads take their height from the building. */
export interface HelipadSite {
  name: string;
  why: string;
  x: number;
  z: number;
  r: number;
  roof: boolean;
}
const B = block;
export const HELIPADS = {
  hospital: { name: "Hospital helipad", why: "Emergency patients, straight to the trauma ward", x: B("hospit").cx + 12, z: B("hospit").cz - 14, r: 7.4, roof: true },
  tower: { name: "Bayline Tower helipad", why: "Executive transfers for the business district", x: B("trade").cx - 21, z: B("trade").cz - 20, r: 8, roof: true },
  hotel: { name: "Hotel Solana helipad", why: "Resort guests from the airport", x: B("solana").cx - 22, z: B("solana").cz + 15, r: 7.6, roof: true },
  beach: { name: "Bay Rescue helipad", why: "Lifeguard and sea rescue flights", x: -366.6, z: 285, r: 8, roof: false },
  freight: { name: "Quarry Yards helipad", why: "Urgent cargo for the freight yards", x: B("yard").cx + 92, z: B("yard").cz + 14, r: 9, roof: false },
} as const satisfies Record<string, HelipadSite>;
/** Top of the beach pad's concrete, above the sand. */
export const BEACH_PAD_Y = 0.3;

/** Half-extent (metres) of the square world map. */
export const MAP_EXTENT = 960;

/** True when the point lies on any driveable road surface. */
export function isRoadAt(x: number, z: number): boolean {
  if (x > TOWN.minX && x < TOWN.maxX && z > TOWN.minZ && z < TOWN.maxZ && isStreet(x, z)) return true;
  for (const l of LINKS) if (x >= l.x0 && x <= l.x1 && z >= l.z0 && z <= l.z1) return true;
  if ((HIGHWAY.near(x, z)?.d ?? 99) <= HIGHWAY.half) return true;
  return (SKYLINE.near(x, z)?.d ?? 99) <= SKYLINE.half;
}

/** On the raised strip down the middle of a boulevard. */
export function medianAt(x: number, z: number): boolean {
  if (Math.abs(x - XS[3]) >= MEDIAN && Math.abs(z - ZS[5]) >= MEDIAN) return false;
  return SEGMENTS.some((s) => s.wide && (s.ns ? Math.abs(x - s.a.x) < MEDIAN && z > s.a.z + s.a.hz + 9 && z < s.b.z - s.b.hz - 9 : Math.abs(z - s.a.z) < MEDIAN && x > s.a.x + s.a.hx + 9 && x < s.b.x - s.b.hx - 9));
}

/** Pavement height at a point: KERB on blocks, promenade and outer pavement, 0 on tarmac. */
export function kerbAt(x: number, z: number): number {
  const b = blockNear(x, z);
  if (b) {
    const ax = Math.abs(x - b.cx), az = Math.abs(z - b.cz);
    if (ax <= b.hx && az <= b.hz) {
      if (b.kind === "canal" && inCanal(x, z)) return 0;
      const ex = ax - (b.hx - CORNER_R), ez = az - (b.hz - CORNER_R);
      return ex > 0 && ez > 0 && ex * ex + ez * ez > CORNER_R * CORNER_R ? 0 : KERB;
    }
    return medianAt(x, z) ? KERB : 0;
  }
  if (x >= DECK.x0 && x < DECK.x1 && z > DECK.z0 && z < DECK.z1) return KERB;
  if (x >= BOARDWALK.x0 && x < BOARDWALK.x1 && z >= BOARDWALK.z0 && z <= BOARDWALK.z1) return KERB;
  for (const o of OUTER) if (x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1) return KERB;
  return 0;
}

/** True on tarmac or paving, where tyres have full grip. */
export function isFirmAt(x: number, z: number): boolean {
  if (isRoadAt(x, z)) return true;
  const b = blockNear(x, z);
  if (b) return !(isPark(b.kind) || b.kind === "suburb") || Math.abs(x - b.cx) > b.hx - SIDEWALK - 1 || Math.abs(z - b.cz) > b.hz - SIDEWALK - 1;
  return kerbAt(x, z) > 0;
}

/** Name of the road underfoot, or null away from any. */
export function streetAt(x: number, z: number): string | null {
  for (const j of JUNCTIONS) if (Math.abs(x - j.x) < j.hx + 3 && Math.abs(z - j.z) < j.hz + 3) return `${AVENUES[j.ix]} & ${STREETS[j.iz]}`;
  for (const s of SEGMENTS) {
    if (s.ns ? Math.abs(x - s.a.x) < s.half + 4 && z > s.a.z && z < s.b.z : Math.abs(z - s.a.z) < s.half + 4 && x > s.a.x && x < s.b.x) return s.ns ? AVENUES[s.line] : STREETS[s.line];
  }
  for (const l of LINKS) if (x > l.x0 - 4 && x < l.x1 + 4 && z > l.z0 && z < l.z1) return l.ns ? AVENUES[l.exit.from.ix] : STREETS[l.exit.from.iz];
  if ((HIGHWAY.near(x, z)?.d ?? 99) < 14) return "Coast Highway";
  return (SKYLINE.near(x, z)?.d ?? 99) < 8 ? "Skyline Drive" : null;
}

/** What people call the area a point lies in. */
export function districtAt(x: number, z: number): string {
  const b = blockNear(x, z);
  if (b) return b.district;
  if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < 60) return "Vela Observatory";
  if (x < -338) return z > 470 ? "Sunset Flats" : z < -260 ? "Crestline Coast" : "Vesper Beach";
  if (z < -240 || (z < -140 && x < 560)) return "Crestline Hills";
  if (x > 580) return "Mesa Verde";
  return z > 500 ? "Sunset Flats" : "Mesa Verde";
}

/** The lead: an original character, night-shift courier turned driver. */
export const HERO = { name: "Dario Sol", first: "Dario" } as const;

export const NAMES = {
  city: "Vela Bay",
  character: HERO.name,
  districts: [...new Set(BLOCKS.map((b) => b.district)), "Crestline Hills", "Mesa Verde"],
};

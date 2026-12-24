import * as THREE from "three";
import type { ChunkedGeo, RGB } from "./geo";
import { WHITE, rgb } from "./geo";
import { BLOCK_KINDS, BOARDWALK, CITY, CORNER_R, KERB, OUTER_W, RING, RING_JUNCTIONS } from "./layout";
import { terrainColor, terrainHeight } from "./terrain";

/**
 * Everything underfoot. The terrain grid has exact holes where roads, pavements
 * and the promenade go, and road pieces butt up against each other, so no two
 * ground surfaces ever share the same space.
 */

type Hole = readonly [number, number, number, number]; // x0, z0, x1, z1

const HR = CITY.halfRoad;

function gridLines(ranges: ReadonlyArray<readonly [number, number, number]>, fixed: readonly number[]): number[] {
  const must = [...new Set(fixed)];
  const all: number[] = [...must];
  for (const [a, b, step] of ranges) {
    const n = Math.max(1, Math.round((b - a) / step));
    for (let i = 0; i <= n; i++) {
      const v = a + ((b - a) * i) / n;
      if (!must.some((m) => Math.abs(m - v) < step * 0.35)) all.push(v);
    }
  }
  return [...new Set(all)].sort((p, q) => p - q);
}

export function buildTerrain(material: THREE.Material, low: boolean): THREE.Mesh {
  const k = low ? 1.6 : 1;
  const pm = (list: readonly number[]): number[] => list.flatMap((v) => [v - HR, v + HR]);
  const xs = gridLines(
    [[-1300, -560, 30 * k], [-560, BOARDWALK.x0, 5 * k], [BOARDWALK.x0, 621, 15 * k], [621, 1300, 20 * k]],
    [-1300, 1300, -401, -379, BOARDWALK.x0, CITY.minX, CITY.maxX, CITY.maxX + OUTER_W, 599, 621, ...pm(RING_JUNCTIONS.north)],
  );
  const zs = gridLines(
    [[-1300, -251, 20 * k], [-251, 551, 8 * k], [551, 1300, 20 * k]],
    [-1300, 1300, -251, -229, CITY.minZ - OUTER_W, CITY.maxZ + OUTER_W, 529, 551, ...pm(RING_JUNCTIONS.east), ...pm(RING_JUNCTIONS.west)],
  );
  const holes: Hole[] = [
    [BOARDWALK.x0, CITY.minZ - OUTER_W, CITY.maxX + OUTER_W, CITY.maxZ + OUTER_W],
    [-401, -251, -379, 551],
    [599, -251, 621, 551],
    [-401, -251, 621, -229],
    [-401, 529, 621, 551],
    ...RING_JUNCTIONS.north.map((x): Hole => [x - HR, -229, x + HR, CITY.minZ - OUTER_W]),
    ...RING_JUNCTIONS.south.map((x): Hole => [x - HR, CITY.maxZ + OUTER_W, x + HR, 529]),
    ...RING_JUNCTIONS.east.map((z): Hole => [CITY.maxX + OUTER_W, z - HR, 599, z + HR]),
    ...RING_JUNCTIONS.west.map((z): Hole => [-379, z - HR, BOARDWALK.x0, z + HR]),
  ];
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), col = new Float32Array(nx * nz * 3), land = new Float32Array(nx * nz * 3);
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = terrainHeight(xs[i], zs[j]);
  const c = new THREE.Color(), mix: [number, number, number] = [0, 0, 0];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const n = j * nx + i, x = xs[i], z = zs[j];
      const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
      const sx = (h[j * nx + i1] - h[j * nx + i0]) / (xs[i1] - xs[i0]);
      const sz = (h[j1 * nx + i] - h[j0 * nx + i]) / (zs[j1] - zs[j0]);
      pos.set([x, h[n], z], n * 3);
      uv.set([x / 7, -z / 7], n * 2);
      terrainColor(x, z, h[n], c, Math.hypot(sx, sz), mix);
      land.set(mix, n * 3);
      col.set([c.r, c.g, c.b], n * 3);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2, mz = (zs[j] + zs[j + 1]) / 2;
      if (holes.some((q) => mx > q[0] && mx < q[2] && mz > q[1] && mz < q[3])) continue;
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      index.push(a, d, e, a, e, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aLand", new THREE.BufferAttribute(land, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = "terrain";
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

type P2 = readonly [number, number];

export function buildStreets(geo: ChunkedGeo): void {
  /** Strip of road ending at `p`, extending backwards against `fwd`. u = 0 is the driver's right. */
  const road = (mat: string, p: P2, fwd: P2, half: number, len: number, tile: number): void => {
    if (len < 0.05) return;
    const r: P2 = [-fwd[1], fwd[0]];
    const a: P2 = [p[0] + r[0] * half, p[1] + r[1] * half], b: P2 = [p[0] - r[0] * half, p[1] - r[1] * half];
    const c: P2 = [b[0] - fwd[0] * len, b[1] - fwd[1] * len], d: P2 = [a[0] - fwd[0] * len, a[1] - fwd[1] * len];
    geo.at(mat, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2).quad([a[0], 0, a[1]], [b[0], 0, b[1]], [c[0], 0, c[1]], [d[0], 0, d[1]], 0, 0, 1, len / tile);
  };
  /** Full street between two junction faces, with a painted end at each side. */
  const street = (from: P2, to: P2, ends: readonly [string, string]): void => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const f: P2 = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
    const back: P2 = [-f[0], -f[1]];
    road(ends[1], to, f, HR, 7, 7);
    road(ends[0], from, back, HR, 7, 7);
    const m = Math.ceil((len - 14) / 40);
    for (let k = 0; k < m; k++) {
      const s = (len - 14) / m;
      const e = 7 + (k + 1) * s;
      road("street", [from[0] + f[0] * e, from[1] + f[1] * e], f, HR, s, 16);
    }
  };
  const Z = "streetEnd", S = "streetStop";
  for (const x of CITY.xs) for (let i = 0; i < CITY.zs.length - 1; i++) street([x, CITY.zs[i] + HR], [x, CITY.zs[i + 1] - HR], [Z, Z]);
  for (const z of CITY.zs) for (let i = 0; i < CITY.xs.length - 1; i++) street([CITY.xs[i] + HR, z], [CITY.xs[i + 1] - HR, z], [Z, Z]);
  for (const x of CITY.xs) for (const z of CITY.zs) geo.at("asphalt", x, z).floor(x - HR, z - HR, x + HR, z + HR, 0, 16);
  for (const x of RING_JUNCTIONS.north) street([x, -229], [x, CITY.minZ], [S, S]);
  for (const x of RING_JUNCTIONS.south) street([x, CITY.maxZ], [x, 529], [S, S]);
  for (const z of RING_JUNCTIONS.east) street([CITY.maxX, z], [599, z], [S, S]);
  for (const z of RING_JUNCTIONS.west) street([-379, z], [CITY.minX, z], [Z, S]);

  /* ---------------- ring road ---------------- */
  const W = RING.halfW;
  const leg = (fixed: number, lo: number, hi: number, cuts: readonly number[], alongX: boolean): void => {
    const stops = [lo, ...cuts, hi];
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i] + (i === 0 ? W : HR), b = stops[i + 1] - (i === stops.length - 2 ? W : HR);
      const m = Math.ceil((b - a) / 60);
      for (let k = 0; k < m; k++) {
        const e = a + ((k + 1) * (b - a)) / m;
        road("ring", alongX ? [e, fixed] : [fixed, e], alongX ? [1, 0] : [0, 1], W, (b - a) / m, 16);
      }
    }
    for (const c of cuts) {
      if (alongX) geo.at("asphalt", c, fixed).floor(c - HR, fixed - W, c + HR, fixed + W, 0, 16);
      else geo.at("asphalt", fixed, c).floor(fixed - W, c - HR, fixed + W, c + HR, 0, 16);
    }
  };
  leg(RING.zMin, RING.xMin, RING.xMax, RING_JUNCTIONS.north, true);
  leg(RING.zMax, RING.xMin, RING.xMax, RING_JUNCTIONS.south, true);
  leg(RING.xMin, RING.zMin, RING.zMax, RING_JUNCTIONS.west, false);
  leg(RING.xMax, RING.zMin, RING.zMax, RING_JUNCTIONS.east, false);
  for (const x of [RING.xMin, RING.xMax]) for (const z of [RING.zMin, RING.zMax]) geo.at("asphalt", x, z).floor(x - W, z - W, x + W, z + W, 0, 16);
}

const KERBSTONE = rgb("#b9b4a9");

/** Raised block with rounded corners. `inner` leaves a square hole for lawns or car parks. */
function blockSlab(geo: ChunkedGeo, cx: number, cz: number, inner: number, tone: RGB): void {
  const seg = 6, c0 = CITY.blockHalf - CORNER_R;
  const ring = (radius: number): P2[] => {
    const out: P2[] = [];
    for (const [q, sx, sz] of [[0, 1, 1], [1, -1, 1], [2, -1, -1], [3, 1, -1]] as const) {
      for (let k = 0; k <= seg; k++) {
        const a = (q + k / seg) * (Math.PI / 2);
        out.push([cx + sx * c0 + Math.cos(a) * radius, cz + sz * c0 + Math.sin(a) * radius]);
      }
    }
    return out;
  };
  const P = ring(CORNER_R), Q = ring(CORNER_R - 0.22), n = P.length;
  const kerb = geo.at("trim", cx, cz), pave = geo.at("paving", cx, cz), road = geo.at("asphalt", cx, cz);
  const clamp = (v: number, m: number): number => Math.max(m - inner, Math.min(m + inner, v));
  for (let k = 0; k < n; k++) {
    const m = (k + 1) % n, a = P[k], b = P[m], qa = Q[k], qb = Q[m];
    kerb.quad([b[0], 0, b[1]], [a[0], 0, a[1]], [a[0], KERB, a[1]], [b[0], KERB, b[1]], 0, 0, 1, 0.06, rgb("#8f8a80"), KERBSTONE);
    kerb.floorTri([a[0], KERB, a[1]], [b[0], KERB, b[1]], [qb[0], KERB, qb[1]], 3, KERBSTONE);
    kerb.floorTri([a[0], KERB, a[1]], [qb[0], KERB, qb[1]], [qa[0], KERB, qa[1]], 3, KERBSTONE);
    const ia: P2 = [clamp(qa[0], cx), clamp(qa[1], cz)], ib: P2 = [clamp(qb[0], cx), clamp(qb[1], cz)];
    pave.floorTri([qa[0], KERB, qa[1]], [qb[0], KERB, qb[1]], [ib[0], KERB, ib[1]], 6, tone);
    if (inner > 0) pave.floorTri([qa[0], KERB, qa[1]], [ib[0], KERB, ib[1]], [ia[0], KERB, ia[1]], 6, tone);
  }
  // Tarmac outside each rounded corner.
  for (const [q, sx, sz] of [[0, 1, 1], [1, -1, 1], [2, -1, -1], [3, 1, -1]] as const) {
    const corner: P2 = [cx + sx * CITY.blockHalf, cz + sz * CITY.blockHalf];
    for (let k = 0; k < seg; k++) {
      const a = P[q * (seg + 1) + k], b = P[q * (seg + 1) + k + 1];
      road.floorTri([corner[0], 0, corner[1]], [a[0], 0, a[1]], [b[0], 0, b[1]], 16);
    }
  }
}

export function buildPavements(geo: ChunkedGeo): void {
  for (let r = 0; r < CITY.blockCZ.length; r++) {
    for (let c = 0; c < CITY.blockCX.length; c++) {
      const cx = CITY.blockCX[c], cz = CITY.blockCZ[r], kind = BLOCK_KINDS[r][c];
      const park = kind.startsWith("park") && kind !== "parking";
      const inner = park ? 40.5 : kind === "parking" ? 40 : 0;
      blockSlab(geo, cx, cz, inner, kind === "downtown" || kind === "towers" ? [0.9, 0.88, 0.86] : WHITE);
      if (park) {
        const lawn = geo.at("lawn", cx, cz), path = geo.at("paving", cx, cz), w = 2.4, I = 40.5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const x0 = sx < 0 ? cx - I : cx + w, z0 = sz < 0 ? cz - I : cz + w;
            lawn.floor(x0, z0, x0 + I - w, z0 + I - w, KERB, 10);
          }
          path.floor(sx < 0 ? cx - I : cx + w, cz - w, sx < 0 ? cx - w : cx + I, cz + w, KERB, 6, [1.02, 0.96, 0.86]);
        }
        path.floor(cx - w, cz - I, cx + w, cz + I, KERB, 6, [1.02, 0.96, 0.86]);
      } else if (kind === "parking") {
        geo.at("asphalt", cx, cz).floor(cx - 40, cz - 40, cx + 40, cz + 40, KERB, 16);
      }
    }
  }

  /* ---------------- outer pavement + promenade ---------------- */
  const band = (x0: number, z0: number, x1: number, z1: number, mat: string, uv: number, edge: RGB): void => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const n = Math.max(1, Math.round(Math.max(x1 - x0, z1 - z0) / 110));
    for (let k = 0; k < n; k++) {
      const longX = x1 - x0 > z1 - z0;
      const ax = longX ? x0 + ((x1 - x0) * k) / n : x0, bx = longX ? x0 + ((x1 - x0) * (k + 1)) / n : x1;
      const az = longX ? z0 : z0 + ((z1 - z0) * k) / n, bz = longX ? z1 : z0 + ((z1 - z0) * (k + 1)) / n;
      geo.at(mat, (ax + bx) / 2, (az + bz) / 2).floor(ax, az, bx, bz, KERB, uv);
    }
    geo.at("trim", cx, cz).box(cx, 0, cz, x1 - x0, KERB, z1 - z0, edge, { top: false });
  };
  const split = (lo: number, hi: number, cuts: readonly number[]): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    let a = lo;
    for (const c of [...cuts].sort((p, q) => p - q)) {
      out.push([a, c - HR]);
      a = c + HR;
    }
    out.push([a, hi]);
    return out;
  };
  const zN = CITY.minZ - OUTER_W, zS = CITY.maxZ + OUTER_W, xE = CITY.maxX + OUTER_W;
  for (const [a, b] of split(CITY.minX, xE, RING_JUNCTIONS.north)) band(a, zN, b, CITY.minZ, "paving", 6, KERBSTONE);
  for (const [a, b] of split(CITY.minX, xE, RING_JUNCTIONS.south)) band(a, CITY.maxZ, b, zS, "paving", 6, KERBSTONE);
  for (const [a, b] of split(CITY.minZ, CITY.maxZ, RING_JUNCTIONS.east)) band(CITY.maxX, a, xE, b, "paving", 6, KERBSTONE);
  for (const [a, b] of split(zN, zS, RING_JUNCTIONS.west)) band(BOARDWALK.x0, a, BOARDWALK.x1, b, "plank", 4, rgb("#6b4c33"));
}

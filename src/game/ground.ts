import * as THREE from "three";
import type { ChunkedGeo, RGB } from "./geo";
import { WHITE, rgb } from "./geo";
import {
  BLOCKS, BOARDWALK, CANAL, CORNER_R, HIGHWAY, HIGHWAY_EXITS, JUNCTIONS, KERB, LINKS, MEDIAN, OUTER, PARK_PATHS, SEGMENTS, SKYLINE, SUMMIT, XHALF, XS, ZHALF, ZS,
  blockNear, canalCut, isPark, type Block, type Junction, type Rect4, type RoadPath,
} from "./layout";
import { landHeight, terrainColor } from "./terrain";

/**
 * Everything underfoot. The open ground has exact holes where the city lies, and dips below
 * the country roads, so no two ground surfaces ever share the same space.
 */

const BEACH_X = BOARDWALK.x0;

function gridLines(ranges: ReadonlyArray<readonly [number, number, number]>, fixed: readonly number[]): number[] {
  const must = [...new Set(fixed)];
  const all: number[] = [...must];
  for (const [a, b, step] of ranges) for (let v = a; v <= b + 0.01; v += step) if (!must.some((m) => Math.abs(m - v) < 1.2)) all.push(v);
  return [...new Set(all)].sort((p, q) => p - q);
}

/** The first metres of the highway at either end of Ocean Drive lie level with the city. */
const APRONS: readonly Rect4[] = [
  { x0: XS[0] - HIGHWAY.half, x1: XS[0] + HIGHWAY.half, z0: ZS[0] - 32, z1: ZS[0] - 8 },
  { x0: XS[0] - HIGHWAY.half, x1: XS[0] + HIGHWAY.half, z0: ZS[7] + 8, z1: ZS[7] + 32 },
];

/** True where streets, pavements or the canal take the place of open ground. */
function builtOver(x: number, z: number): boolean {
  if (blockNear(x, z)) return true;
  const on = (r: Rect4): boolean => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  if (on(BOARDWALK) || OUTER.some(on) || LINKS.some(on) || APRONS.some(on)) return true;
  return JUNCTIONS.some((j) => Math.abs(x - j.x) < j.hx && Math.abs(z - j.z) < j.hz) || SEGMENTS.some((s) => (s.ns ? Math.abs(x - s.a.x) < s.half && z > s.a.z && z < s.b.z : Math.abs(z - s.a.z) < s.half && x > s.a.x && x < s.b.x));
}

export function buildTerrain(material: THREE.Material, low: boolean): THREE.Group {
  const far = low ? 20 : 10;
  const edges = (list: readonly Rect4[], a: "x0" | "z0", b: "x1" | "z1"): number[] => list.flatMap((r) => [r[a], r[b]]);
  const xs = gridLines(
    [[-1300, -620, 40], [-600, -420, 10], [-415, 10, 5], [20, 800, 10], [800 + far, 1300, far]],
    [-1300, 1300, BOARDWALK.x0, BOARDWALK.x1, CANAL.x0, CANAL.x0 + 0.5, ...XS.flatMap((x, i) => [x - XHALF[i], x + XHALF[i]]), ...edges([...OUTER, ...LINKS, ...APRONS], "x0", "x1")],
  );
  const zs = gridLines(
    [[-1300, -760, far], [-750, -590, 10], [-585, -335, 5], [-330, 760, 10], [760 + far, 1300, far]],
    [-1300, 1300, CANAL.z0, CANAL.z0 + 0.5, CANAL.z1 - 0.5, CANAL.z1, BOARDWALK.z0, BOARDWALK.z1, ...ZS.flatMap((z, i) => [z - ZHALF[i], z + ZHALF[i]]), ...edges([...OUTER, ...LINKS, ...APRONS], "z0", "z1")],
  );
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), col = new Float32Array(nx * nz * 3), land = new Float32Array(nx * nz * 3), nrm = new Float32Array(nx * nz * 3);
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = landHeight(xs[i], zs[j]);
  const c = new THREE.Color(), mix: [number, number, number] = [0, 0, 0];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const n = j * nx + i, x = xs[i], z = zs[j];
      const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
      const sx = (h[j * nx + i1] - h[j * nx + i0]) / (xs[i1] - xs[i0]);
      const sz = (h[j1 * nx + i] - h[j0 * nx + i]) / (zs[j1] - zs[j0]);
      const k = 1 / Math.hypot(sx, 1, sz);
      pos[n * 3] = x;
      pos[n * 3 + 1] = h[n];
      pos[n * 3 + 2] = z;
      nrm[n * 3] = -sx * k;
      nrm[n * 3 + 1] = k;
      nrm[n * 3 + 2] = -sz * k;
      uv[n * 2] = x / 7;
      uv[n * 2 + 1] = -z / 7;
      terrainColor(x, z, h[n], c, Math.hypot(sx, sz), mix);
      land.set(mix, n * 3);
      col[n * 3] = c.r;
      col[n * 3 + 1] = c.g;
      col[n * 3 + 2] = c.b;
    }
  }
  const group = new THREE.Group();
  group.name = "terrain";
  const shared = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nrm, 3), uv: new THREE.BufferAttribute(uv, 2), color: new THREE.BufferAttribute(col, 3), aLand: new THREE.BufferAttribute(land, 3) };
  // In tiles, so that what lies behind the camera need not be drawn.
  const T = 60;
  for (let q = 0; q < nz - 1; q += T) for (let p = 0; p < nx - 1; p += T) {
    const index: number[] = [], box = new THREE.Box3();
    for (let j = q; j < Math.min(q + T, nz - 1); j++) for (let i = p; i < Math.min(p + T, nx - 1); i++) {
      if (builtOver((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2)) continue;
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      index.push(a, d, b, b, d, e);
      for (const k of [a, b, d, e]) box.expandByPoint(c3.set(pos[k * 3], h[k], pos[k * 3 + 2]));
    }
    if (!index.length) continue;
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(shared)) g.setAttribute(name, attr);
    g.setIndex(index);
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}
const c3 = new THREE.Vector3();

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
  const street = (from: P2, to: P2, half: number, ends: readonly [string, string]): void => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const f: P2 = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
    const back: P2 = [-f[0], -f[1]];
    road(ends[1], to, f, half, 7, ends[1] === "street" ? 16 : 7);
    road(ends[0], from, back, half, 7, ends[0] === "street" ? 16 : 7);
    const m = Math.ceil((len - 14) / 40);
    for (let k = 0; k < m; k++) {
      const s = (len - 14) / m;
      const e = 7 + (k + 1) * s;
      road("street", [from[0] + f[0] * e, from[1] + f[1] * e], f, half, s, 16);
    }
  };
  /** Only junctions with lights have crosswalks. */
  const end = (j: Junction): string => (j.arms > 2 ? "streetEnd" : "street");
  for (const { a, b, ns, half } of SEGMENTS) {
    if (ns) street([a.x, a.z + a.hz], [b.x, b.z - b.hz], half, [end(a), end(b)]);
    else street([a.x + a.hx, a.z], [b.x - b.hx, b.z], half, [end(a), end(b)]);
  }
  for (const j of JUNCTIONS) geo.at("asphalt", j.x, j.z).floor(j.x - j.hx, j.z - j.hz, j.x + j.hx, j.z + j.hz, 0, 16);

  /* ---------------- roads to the highway ---------------- */
  const earth = rgb("#7d6f58");
  const skirt = (x0: number, z0: number, x1: number, z1: number): void => {
    const g = geo.at("trim", x0, z0);
    g.quad([x0, -1, z0], [x1, -1, z1], [x1, 0, z1], [x0, 0, z0], 0, 0, 4, 0.2, earth);
    g.quad([x1, -1, z1], [x0, -1, z0], [x0, 0, z0], [x1, 0, z1], 0, 0, 4, 0.2, earth);
  };
  for (const l of LINKS) {
    const j = l.exit.from, d = l.exit.dir;
    const near: P2 = d === "n" ? [j.x, l.z1] : d === "s" ? [j.x, l.z0] : [l.x0, j.z], stop: P2 = d === "n" ? [j.x, l.z0] : d === "s" ? [j.x, l.z1] : [l.x1, j.z];
    street(near, stop, l.exit.half, ["streetEnd", "streetStop"]);
    // A generous apron just under the highway ribbon: where the highway bends away from the
    // link's straight edge it would otherwise leave a bare gore of missing ground at the mouth.
    const ext = HIGHWAY.half + 3;
    if (l.ns) {
      const za = d === "n" ? l.exit.z - ext : l.z0 - 2, zb = d === "s" ? l.exit.z + ext : l.z1 + 2;
      geo.at("asphalt", j.x, l.exit.z).floor(l.x0 - 7, za, l.x1 + 7, zb, -0.03, 16);
      for (const x of [l.x0 - 7, l.x1 + 7]) skirt(x, za, x, zb);
    } else {
      const xa = l.x0 - 2, xb = l.exit.x + ext;
      geo.at("asphalt", l.exit.x, j.z).floor(xa, l.z0 - 7, xb, l.z1 + 7, -0.03, 16);
      for (const z of [l.z0 - 7, l.z1 + 7]) skirt(xa, z, xb, z);
    }
  }

  /* ---------------- highway and mountain road ---------------- */
  const ribbon = (path: RoadPath, from: number, to: number, paint: string, plain: (s: number) => boolean, tile: number): void => {
    // Rows every few metres, not just at the path's own points: on bends and grades the
    // visible surface must hug the exact line the physics samples, or the car rides
    // above/below the tarmac it can see.
    const cut = [from];
    for (let s = Math.ceil(from / 4.5) * 4.5; s < to - 0.5; s += 4.5) cut.push(s);
    cut.push(to);
    for (let i = 1; i < cut.length; i++) {
      const side = (s: number, out: number): readonly [number, number, number] => {
        const a = path.at(Math.max(0, s - 1.5)), b = path.at(Math.min(path.length, s + 1.5)), p = path.at(s), l = Math.hypot(a.dx + b.dx, a.dz + b.dz) || 1;
        return [p.x - ((a.dz + b.dz) / l) * out, p.y, p.z + ((a.dx + b.dx) / l) * out];
      };
      const s0 = cut[i - 1], s1 = cut[i], h = path.half, r1 = side(s1, h), l1 = side(s1, -h), l0 = side(s0, -h), r0 = side(s0, h);
      const m = (s0 + s1) / 2;
      geo.at(plain(m) ? "asphalt" : paint, r1[0], r1[2]).quad(r1, l1, l0, r0, 0, s0 / tile, 1, s1 / tile);
      // Gravel shoulders down to the ground.
      for (const e of [1, -1]) {
        const a = side(s0, h * e), b = side(s1, h * e), c = side(s1, (h + 2.5) * e), d = side(s0, (h + 2.5) * e);
        const lo = (p: readonly [number, number, number]): [number, number, number] => [p[0], Math.min(p[1] - 0.05, landHeight(p[0], p[2]) - 0.05), p[2]];
        if (LINKS.some((l) => { const t = l.exit.half + 1; return Math.abs((a[0] + b[0]) / 2 - l.exit.x) < (l.ns ? t : 14) && Math.abs((a[2] + b[2]) / 2 - l.exit.z) < (l.ns ? 14 : t) && (l.exit.dir === "n" ? a[2] > l.exit.z : l.exit.dir === "s" ? a[2] < l.exit.z : a[0] < l.exit.x); })) continue;
        const g = geo.at("trim", a[0], a[2]);
        if (e > 0) g.quad(lo(c), lo(d) as [number, number, number], [a[0], a[1], a[2]], [b[0], b[1], b[2]], 0, 0, 1, 1, earth, rgb("#9a8c72"));
        else g.quad(lo(d), lo(c), [b[0], b[1], b[2]], [a[0], a[1], a[2]], 0, 0, 1, 1, earth, rgb("#9a8c72"));
      }
    }
  };
  const mouths = [...HIGHWAY_EXITS.map((e) => [e.s, e.half] as const), [(HIGHWAY.near(SKYLINE.pts[0].x, SKYLINE.pts[0].z)?.s ?? 0), SKYLINE.half + 2] as const];
  ribbon(HIGHWAY, 8, HIGHWAY.length - 8, "ring", (s) => mouths.some(([m, w]) => Math.abs(s - m) < w + 2), 16);
  ribbon(SKYLINE, HIGHWAY.half - 1, SKYLINE.length, "street", () => false, 16);
  // Apron where the mountain road leaves the highway: fills the gore between the two ribbons.
  const jm = HIGHWAY.near(SKYLINE.pts[0].x, SKYLINE.pts[0].z);
  if (jm) {
    const c = HIGHWAY.at(jm.s), px = -c.dz, pz = c.dx, A = 24, B = HIGHWAY.half + 9;
    geo.at("asphalt", c.x, c.z).quad(
      [c.x - c.dx * A - px * B, 0.02, c.z - c.dz * A - pz * B],
      [c.x + c.dx * A - px * B, 0.02, c.z + c.dz * A - pz * B],
      [c.x + c.dx * A + px * B, 0.02, c.z + c.dz * A + pz * B],
      [c.x - c.dx * A + px * B, 0.02, c.z - c.dz * A + pz * B],
      0, 0, 4, 4,
    );
  }
  const top = SUMMIT, disc = geo.at("asphalt", top.x, top.z), n = 28;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, y = top.y + 0.02 - 0.6 + 0.6;
    disc.floorTri([top.x, y, top.z], [top.x + Math.cos(a) * 20, y, top.z + Math.sin(a) * 20], [top.x + Math.cos(b) * 20, y, top.z + Math.sin(b) * 20], 16);
  }
}

const KERBSTONE = rgb("#b9b4a9");
const KERB_SHADE = rgb("#8f8a80");

/** Raised block with rounded corners. `hole` leaves out the middle for lawns, car parks or the canal. */
function blockSlab(geo: ChunkedGeo, b: Block, hole: Rect4 | null, tone: RGB): void {
  const seg = 6, { cx, cz } = b, X = b.hx - CORNER_R, Z = b.hz - CORNER_R;
  const inner = hole ?? { x0: cx, x1: cx, z0: cz, z1: cz };
  const ring = (radius: number): P2[] => {
    const out: P2[] = [];
    for (const [q, sx, sz] of [[0, 1, 1], [1, -1, 1], [2, -1, -1], [3, 1, -1]] as const) {
      for (let k = 0; k <= seg; k++) {
        const a = (q + k / seg) * (Math.PI / 2);
        out.push([cx + sx * X + Math.cos(a) * radius, cz + sz * Z + Math.sin(a) * radius]);
      }
    }
    return out;
  };
  const P = ring(CORNER_R), Q = ring(CORNER_R - 0.22), n = P.length;
  const kerb = geo.at("trim", cx, cz), pave = geo.at("paving", cx, cz), road = geo.at("asphalt", cx, cz);
  const pull = (p: P2): P2 => [Math.max(inner.x0, Math.min(inner.x1, p[0])), Math.max(inner.z0, Math.min(inner.z1, p[1]))];
  for (let k = 0; k < n; k++) {
    const m = (k + 1) % n, a = P[k], c = P[m], qa = Q[k], qb = Q[m];
    kerb.quad([c[0], 0, c[1]], [a[0], 0, a[1]], [a[0], KERB, a[1]], [c[0], KERB, c[1]], 0, 0, 1, 0.06, KERB_SHADE, KERBSTONE);
    kerb.floorTri([a[0], KERB, a[1]], [c[0], KERB, c[1]], [qb[0], KERB, qb[1]], 3, KERBSTONE);
    kerb.floorTri([a[0], KERB, a[1]], [qb[0], KERB, qb[1]], [qa[0], KERB, qa[1]], 3, KERBSTONE);
    const ia = pull(qa), ib = pull(qb);
    pave.floorTri([qa[0], KERB, qa[1]], [qb[0], KERB, qb[1]], [ib[0], KERB, ib[1]], 6, tone);
    if (hole) pave.floorTri([qa[0], KERB, qa[1]], [ib[0], KERB, ib[1]], [ia[0], KERB, ia[1]], 6, tone);
  }
  // Tarmac outside each rounded corner.
  for (const [q, sx, sz] of [[0, 1, 1], [1, -1, 1], [2, -1, -1], [3, 1, -1]] as const) {
    const corner: P2 = [cx + sx * b.hx, cz + sz * b.hz];
    for (let k = 0; k < seg; k++) {
      const a = P[q * (seg + 1) + k], c = P[q * (seg + 1) + k + 1];
      road.floorTri([corner[0], 0, corner[1]], [a[0], 0, a[1]], [c[0], 0, c[1]], 16);
    }
  }
}

/** Splits a large floor into pieces of at most sixty metres, so distant ones can be skipped. */
function tiles(r: Rect4, put: (x0: number, z0: number, x1: number, z1: number) => void): void {
  const n = Math.max(1, Math.ceil((r.x1 - r.x0) / 60)), m = Math.max(1, Math.ceil((r.z1 - r.z0) / 60)), w = (r.x1 - r.x0) / n, d = (r.z1 - r.z0) / m;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) put(r.x0 + i * w, r.z0 + j * d, r.x0 + (i + 1) * w, r.z0 + (j + 1) * d);
}

export function buildPavements(geo: ChunkedGeo): void {
  const sand: RGB = [1.02, 0.96, 0.86];
  for (const b of BLOCKS) {
    const { cx, cz, kind } = b, park = isPark(kind);
    const inner = (m: number): Rect4 => ({ x0: cx - b.hx + m, x1: cx + b.hx - m, z0: cz - b.hz + m, z1: cz + b.hz - m });
    if (kind === "canal") {
      blockSlab(geo, b, canalCut(b), [0.96, 0.93, 0.88]);
      continue;
    }
    if (!park && kind !== "parking" && kind !== "suburb" && kind !== "yard" && kind !== "industrial") {
      blockSlab(geo, b, null, kind === "downtown" || kind === "towers" ? [0.9, 0.88, 0.86] : kind === "civic" ? sand : WHITE);
      continue;
    }
    const hole = inner(park ? 6.5 : kind === "suburb" ? 4.6 : 7);
    blockSlab(geo, b, hole, WHITE);
    if (kind === "suburb") tiles(hole, (x0, z0, x1, z1) => geo.at("lawn", (x0 + x1) / 2, (z0 + z1) / 2).floor(x0, z0, x1, z1, KERB, 10));
    else if (!park) tiles(hole, (x0, z0, x1, z1) => geo.at("asphalt", (x0 + x1) / 2, (z0 + z1) / 2).floor(x0, z0, x1, z1, KERB, 16));
    else {
      const p = PARK_PATHS[b.id], w = 2.4, xs = p.xs.map((x) => cx + x), zs = p.zs.map((z) => cz + z);
      const gaps = (lo: number, hi: number, at: readonly number[]): Array<[number, number]> => [lo, ...at.map((v) => v + w)].map((a, i) => [a, i < at.length ? at[i] - w : hi]);
      for (const [x0, x1] of gaps(hole.x0, hole.x1, xs)) {
        for (const [z0, z1] of gaps(hole.z0, hole.z1, zs)) tiles({ x0, x1, z0, z1 }, (a, c, d, e) => geo.at("lawn", (a + d) / 2, (c + e) / 2).floor(a, c, d, e, KERB, 10));
        for (const z of zs) geo.at("paving", x0, z).floor(x0, z - w, x1, z + w, KERB, 6, sand);
      }
      for (const x of xs) geo.at("paving", x, cz).floor(x - w, hole.z0, x + w, hole.z1, KERB, 6, sand);
    }
  }

  /* ---------------- outer pavement + promenade ---------------- */
  const band = (r: Rect4, mat: string, uv: number, edge: RGB): void => {
    tiles(r, (x0, z0, x1, z1) => {
      geo.at(mat, (x0 + x1) / 2, (z0 + z1) / 2).floor(x0, z0, x1, z1, KERB, uv);
    });
    const x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
    geo.at("trim", x, z).box(x, -0.5, z, r.x1 - r.x0, KERB + 0.5, r.z1 - r.z0, edge, { top: false });
  };
  for (const r of OUTER) band(r, "paving", 6, KERBSTONE);
  band(BOARDWALK, "plank", 4, rgb("#6b4c33"));

  /* ---------------- planted strips down the boulevards ---------------- */
  for (const s of SEGMENTS) {
    if (!s.wide) continue;
    const [lo, hi] = s.ns ? [s.a.z + s.a.hz + 9, s.b.z - s.b.hz - 9] : [s.a.x + s.a.hx + 9, s.b.x - s.b.hx - 9];
    const n = Math.max(1, Math.round((hi - lo) / 50)), at = s.ns ? s.a.x : s.a.z;
    for (let k = 0; k < n; k++) {
      const a = lo + ((hi - lo) * k) / n, c = lo + ((hi - lo) * (k + 1)) / n, m = (a + c) / 2, w = MEDIAN - 0.22;
      const x = s.ns ? at : m, z = s.ns ? m : at;
      geo.at("trim", x, z).box(x, 0, z, s.ns ? MEDIAN * 2 : c - a, KERB - 0.004, s.ns ? c - a : MEDIAN * 2, KERBSTONE);
      const e0 = k ? 0 : 0.22, e1 = k < n - 1 ? 0 : 0.22;
      if (s.ns) geo.at("lawn", x, z).floor(at - w, a + e0, at + w, c - e1, KERB + 0.004, 10);
      else geo.at("lawn", x, z).floor(a + e0, at - w, c - e1, at + w, KERB + 0.004, 10);
    }
  }

  /* ---------------- canal ---------------- */
  const wet = rgb("#4c4a40"), stone = rgb("#c9bfab"), bed = -4.4;
  const quay = (x0: number, z0: number, x1: number, z1: number, face: "n" | "s" | "e" | "w"): void => {
    const m = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)) / 48));
    for (let k = 0; k < m; k++) {
      const a: P2 = [x0 + ((x1 - x0) * k) / m, z0 + ((z1 - z0) * k) / m], c: P2 = [x0 + ((x1 - x0) * (k + 1)) / m, z0 + ((z1 - z0) * (k + 1)) / m];
      const [p, q] = face === "s" || face === "w" ? [a, c] : [c, a], len = Math.hypot(a[0] - c[0], a[1] - c[1]);
      geo.at("plain", (a[0] + c[0]) / 2, (a[1] + c[1]) / 2).quad([p[0], bed, p[1]], [q[0], bed, q[1]], [q[0], KERB, q[1]], [p[0], KERB, p[1]], 0, 0, len / 12.8, 0.35, wet, stone);
    }
  };
  const cuts = BLOCKS.filter((b) => b.kind === "canal").map(canalCut);
  for (const r of cuts) {
    quay(r.x0, r.z0, r.x1, r.z0, "s");
    quay(r.x0, r.z1, r.x1, r.z1, "n");
    quay(r.x0, r.z0, r.x0, r.z1, "e");
    quay(r.x1, r.z0, r.x1, r.z1, "w");
  }
  // Under the promenade and Ocean Drive the water runs on; its sides keep going across the sand.
  quay(BEACH_X, CANAL.z0, BEACH_X, CANAL.z1, "w");
  // The harbour arms step down as they run out to sea and finish in wider
  // pier heads with beacon posts, instead of stopping mid-bay at full height.
  for (const [z, o] of [[CANAL.z0, -0.6], [CANAL.z1, 0.6]]) {
    const len = (BEACH_X - CANAL.x0 - 30) / 4;
    for (let k = 0; k < 4; k++) {
      const x = BEACH_X - (k + 0.5) * len;
      const top = 0.7 - k * 0.4;
      geo.at("plain", x, z).box(x, bed, z + o, len + 0.05, top - bed, k === 3 ? 2.8 : 3.6, stone, { uv: 12.8 });
    }
    const hx = BEACH_X - 4 * len + 1.7;
    geo.at("plain", hx, z).box(hx, bed, z + o, 3.6, 0.3 - bed, 5.4, stone, { uv: 12.8 });
    geo.at("plain", hx, z).box(hx, 0.3, z + o, 0.45, 1.6, 0.45, stone, { uv: 12.8 });
    geo.at("plain", hx, z).box(hx, 1.9, z + o, 0.7, 0.18, 0.7, stone, { uv: 12.8 });
  }
}

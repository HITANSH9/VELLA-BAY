import * as THREE from "three";
import { GeoBucket, rgb } from "./geo";
import { AVENUES, BLOCKS, HIGHWAY, HIGHWAY_EXITS, JUNCTIONS, KERB, STREETS, isPark, isRoadAt, kerbAt } from "./layout";
import type { PoolItem, PoolPart } from "./pools";
import { groundY } from "./terrain";

/**
 * Road signs. Every face lives in one painted sheet, and each sign only says
 * which cell of it to show, so the whole city's signs are a handful of draws.
 */

const SHEET = 2048;
/** Cell sizes in pixels: square plates, street-name blades, highway boards. */
const PLATE = 256, BLADE = { w: 512, h: 128 }, BOARD = { w: 292, h: 190 };
const BLADES_Y = PLATE * 2, BOARDS_Y = BLADES_Y + BLADE.h * 5;

export type Plate = "stop" | "limit30" | "limit35" | "limit50" | "noPark" | "crossing" | "parking" | "hospital" | "yield" | "left" | "right" | "noUTurn" | "signals" | "back" | "backRound" | "backDiamond";
const PLATES: readonly Plate[] = ["stop", "limit30", "limit35", "limit50", "noPark", "crossing", "parking", "hospital", "yield", "left", "right", "noUTurn", "signals", "back", "backRound", "backDiamond"];
/** What the reverse looks like: bare metal of the same outline. */
const REAR: Partial<Record<Plate, Plate>> = { stop: "backRound", crossing: "backDiamond", signals: "backDiamond" };

const GREEN = "#0c5a3c", WHITE = "#f6f4ec", INK = "#15181a", RED = "#b8201f", YELLOW = "#f2b81b";

/** Lower left corner of a cell in texture space. */
const plateUV = (p: Plate): [number, number] => {
  const i = PLATES.indexOf(p);
  return [((i % 8) * PLATE) / SHEET, 1 - ((Math.floor(i / 8) + 1) * PLATE) / SHEET];
};
const bladeUV = (i: number): [number, number] => [((i % 4) * BLADE.w) / SHEET, 1 - (BLADES_Y + (Math.floor(i / 4) + 1) * BLADE.h) / SHEET];
const boardUV = (i: number): [number, number] => [((i % 7) * BOARD.w) / SHEET, 1 - (BOARDS_Y + (Math.floor(i / 7) + 1) * BOARD.h) / SHEET];

interface Board {
  ahead: string;
  /** Where the road off to the side leads, and which side that is. */
  side: string;
  street: string;
  left: boolean;
}

/* ------------------------------------------------------------------ */
/*  Painting                                                           */
/* ------------------------------------------------------------------ */

type Ctx = CanvasRenderingContext2D;

function poly(g: Ctx, n: number, r: number, turn: number): void {
  g.beginPath();
  for (let k = 0; k < n; k++) {
    const a = turn + (k / n) * Math.PI * 2;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
}

function slab(g: Ctx, w: number, h: number, r: number, fill: string, edge?: string, inset = 9, line = 5): void {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, r);
  g.fill();
  if (!edge) return;
  g.strokeStyle = edge;
  g.lineWidth = line;
  g.beginPath();
  g.roundRect(-w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, Math.max(2, r - inset * 0.6));
  g.stroke();
}

function words(g: Ctx, t: string, y: number, px: number, color: string, max = 220, x = 0, align: CanvasTextAlign = "center", weight = 800): void {
  g.font = `${weight} ${px}px Manrope, Arial, sans-serif`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(t, x, y, max);
}

/** Someone striding across, for the crossing sign. */
function walker(g: Ctx, s: number): void {
  g.save();
  g.scale(s, s);
  g.strokeStyle = g.fillStyle = INK;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  g.arc(4, -56, 11, 0, 7);
  g.fill();
  const limb = (w: number, ...p: number[]): void => {
    g.lineWidth = w;
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  };
  limb(17, 2, -34, -2, 2);
  limb(10, 4, -36, 22, -18, 34, -14);
  limb(10, 0, -36, -18, -16, -24, 2);
  limb(12, -1, 2, 14, 26, 20, 54);
  limb(12, -3, 2, -14, 28, -30, 48);
  g.restore();
}

/** An arrow pointing up, turned by `a`. */
function arrow(g: Ctx, x: number, y: number, size: number, a: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.scale(size, size);
  g.fillStyle = color;
  g.beginPath();
  for (const [px, py] of [[0, -1], [0.72, -0.18], [0.36, -0.18], [0.36, 0.95], [-0.36, 0.95], [-0.36, -0.18], [-0.72, -0.18]]) g.lineTo(px, py);
  g.closePath();
  g.fill();
  g.restore();
}

function paintPlate(g: Ctx, p: Plate): void {
  const metal = "#8d9496";
  switch (p) {
    case "stop":
      g.fillStyle = WHITE;
      poly(g, 8, 124, Math.PI / 8);
      g.fill();
      g.fillStyle = RED;
      poly(g, 8, 114, Math.PI / 8);
      g.fill();
      return words(g, "STOP", 4, 76, WHITE, 196);
    case "backRound":
      g.fillStyle = metal;
      poly(g, 8, 124, Math.PI / 8);
      return g.fill();
    case "limit30":
    case "limit35":
    case "limit50":
      slab(g, 196, 248, 14, WHITE, INK);
      words(g, "SPEED", -84, 41, INK, 160);
      words(g, "LIMIT", -44, 41, INK, 160);
      return words(g, p.slice(5), 48, 122, INK, 168);
    case "noPark":
      slab(g, 196, 248, 14, WHITE, RED);
      words(g, "P", -34, 112, INK);
      g.strokeStyle = RED;
      g.lineWidth = 15;
      g.beginPath();
      g.arc(0, -36, 63, 0, 7);
      g.moveTo(-45, -81);
      g.lineTo(45, 9);
      g.stroke();
      words(g, "ANY TIME", 72, 32, RED, 160);
      return arrow(g, 0, 99, 13, Math.PI / 2, RED);
    case "crossing":
    case "signals":
    case "backDiamond":
      g.save();
      g.rotate(Math.PI / 4);
      if (p === "backDiamond") slab(g, 172, 172, 16, metal);
      else slab(g, 172, 172, 16, YELLOW, INK, 7, 5);
      g.restore();
      if (p === "crossing") walker(g, 1.05);
      if (p === "signals") {
        slab(g, 52, 122, 14, INK);
        ["#e2342a", "#f0a51c", "#37b26a"].forEach((c, k) => {
          g.fillStyle = c;
          g.beginPath();
          g.arc(0, -38 + k * 38, 15, 0, 7);
          g.fill();
        });
      }
      return;
    case "parking":
      slab(g, 196, 248, 14, "#1d5a9c", WHITE);
      words(g, "P", -30, 158, WHITE);
      return arrow(g, 0, 86, 24, Math.PI / 2, WHITE);
    case "hospital":
      slab(g, 220, 220, 14, "#1d5a9c", WHITE);
      return words(g, "H", 6, 168, WHITE);
    case "yield":
      g.fillStyle = RED;
      poly(g, 3, 138, Math.PI / 2);
      g.translate(0, -26);
      g.fill();
      g.fillStyle = WHITE;
      poly(g, 3, 88, Math.PI / 2);
      g.fill();
      return words(g, "YIELD", -20, 34, RED, 100);
    case "left":
    case "right": {
      slab(g, 196, 248, 10, YELLOW);
      const s = p === "left" ? -1 : 1;
      g.fillStyle = INK;
      g.beginPath();
      for (const [x, y] of [[-70, -112], [-6, -112], [74, 0], [-6, 112], [-70, 112], [10, 0]]) g.lineTo(x * s, y);
      g.closePath();
      return g.fill();
    }
    case "noUTurn":
      slab(g, 220, 220, 14, WHITE, INK);
      g.strokeStyle = INK;
      g.lineWidth = 19;
      g.beginPath();
      g.moveTo(34, 66);
      g.lineTo(34, -14);
      g.arc(0, -14, 34, 0, Math.PI, true);
      g.lineTo(-34, 14);
      g.stroke();
      arrow(g, -34, 30, 34, Math.PI, INK);
      g.strokeStyle = RED;
      g.lineWidth = 16;
      g.beginPath();
      g.arc(0, 0, 84, 0, 7);
      g.moveTo(-59, -59);
      g.lineTo(59, 59);
      return g.stroke();
    case "back":
      return slab(g, 196, 248, 14, metal);
  }
}

function paintSheet(boards: readonly Board[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = SHEET;
  const g = c.getContext("2d") as Ctx;
  const cell = (x: number, y: number, w: number, h: number, fn: () => void): void => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x + w / 2, y + h / 2);
    fn();
    g.restore();
  };
  PLATES.forEach((p, i) => cell((i % 8) * PLATE, Math.floor(i / 8) * PLATE, PLATE, PLATE, () => paintPlate(g, p)));
  [...AVENUES, ...STREETS].forEach((name, i) => cell((i % 4) * BLADE.w, BLADES_Y + Math.floor(i / 4) * BLADE.h, BLADE.w, BLADE.h, () => {
    g.fillStyle = GREEN;
    g.fillRect(-BLADE.w / 2, -BLADE.h / 2, BLADE.w, BLADE.h);
    slab(g, BLADE.w - 6, BLADE.h - 6, 14, GREEN, WHITE, 7, 5);
    words(g, name, 4, 78, WHITE, BLADE.w - 56);
  }));
  boards.forEach((b, i) => cell((i % 7) * BOARD.w, BOARDS_Y + Math.floor(i / 7) * BOARD.h, BOARD.w, BOARD.h, () => {
    const { w, h } = BOARD;
    g.fillStyle = GREEN;
    g.fillRect(-w / 2, -h / 2, w, h);
    slab(g, w - 4, h - 4, 12, GREEN, WHITE, 5, 3);
    const edge = b.left ? -1 : 1, x = (-w / 2 + 62) * (b.left ? 1 : -1), from: CanvasTextAlign = b.left ? "left" : "right";
    // The arrow for the turning sits on the side it turns to.
    arrow(g, edge * (w / 2 - 34), -h / 4 + 1, 19, edge * (Math.PI / 2), WHITE);
    words(g, b.side, -h / 4 - 11, 30, WHITE, w - 88, x, from);
    words(g, b.street, -h / 4 + 19, 20, "#d5e4d8", w - 88, x, from, 700);
    g.fillStyle = WHITE;
    g.fillRect(-w / 2 + 12, 1, w - 24, 2.5);
    arrow(g, edge * (w / 2 - 34), h / 4 + 1, 19, 0, WHITE);
    words(g, b.ahead, h / 4 + 2, 30, WHITE, w - 88, x, from);
  }));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Shifts each face to the cell its sign asks for: `pick` 1 takes the first pair of `aSign`, 2 the second. */
function signMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.42, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.2 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aSign;\nattribute float aPick;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvec2 cell = aPick < 1.5 ? aSign.xy : aSign.zw;\nvMapUv += cell;\nvEmissiveMapUv += cell;");
  };
  return m;
}

/** Collects faces, remembering which cell each one shows. */
class Faces {
  private readonly g = new GeoBucket();
  private readonly pick: number[] = [];

  /** An upright face centred on (x, y, z), turned by `rot` (0 faces +z). */
  face(x: number, y: number, z: number, w: number, h: number, rot: number, u: number, v: number, pick: 1 | 2): this {
    const c = (Math.cos(rot) * w) / 2, s = (Math.sin(rot) * w) / 2;
    this.g.quad([x - c, y - h / 2, z + s], [x + c, y - h / 2, z - s], [x + c, y + h / 2, z - s], [x - c, y + h / 2, z + s], 0, 0, u, v);
    this.pick.push(pick, pick, pick, pick);
    return this;
  }

  build(count: number): THREE.BufferGeometry {
    const g = this.g.build();
    g.setAttribute("aPick", new THREE.Float32BufferAttribute(this.pick, 1));
    g.setAttribute("aSign", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4));
    return g;
  }
}

/* ------------------------------------------------------------------ */
/*  Placement                                                          */
/* ------------------------------------------------------------------ */

export interface SignSet {
  name: string;
  parts: PoolPart[];
  items: PoolItem[];
  radius: number;
  /** Size of the foot for collisions, and height for falling over. */
  hit: number;
  tall: number;
}

export interface Signs {
  sets: SignSet[];
  /** The name plate that hangs from a traffic light, for `n` of them, and the cell for each road. */
  hanger(n: number): PoolPart;
  avenue(ix: number): [number, number];
  street(iz: number): [number, number];
}

/** Boards on the highway, one before each turning in both directions. */
function ringBoards(): Array<{ board: Board; x: number; z: number; rot: number }> {
  const out: Array<{ board: Board; x: number; z: number; rot: number }> = [], exits = [...HIGHWAY_EXITS].sort((a, b) => a.s - b.s);
  exits.forEach((e, i) => {
    for (const dir of [1, -1]) {
      const p = HIGHWAY.at(e.s - dir * 47), fx = p.dx * dir, fz = p.dz * dir, rx = fz, rz = -fx;
      const left = (e.from.x - e.x) * rx + (e.from.z - e.z) * rz < 0;
      let k = i + dir;
      while (exits[k]?.name === e.name) k += dir;
      const board: Board = { ahead: exits[k]?.name ?? "Vesper Beach", side: e.name, street: e.dir === "e" ? STREETS[e.from.iz] : AVENUES[e.from.ix], left };
      const off = HIGHWAY.half + 3.4;
      out.push({ board, x: p.x + rx * off, z: p.z + rz * off, rot: Math.atan2(-fx, -fz) });
    }
  });
  return out;
}

export function buildSigns(metal: THREE.Material, doorway: (x: number, z: number, wide?: number) => boolean): Signs {
  const plates: PoolItem[] = [], names: PoolItem[] = [], chevrons: PoolItem[] = [];
  const plate = (list: PoolItem[], p: Plate, x: number, z: number, fx: number, fz: number, y = KERB): void => {
    if (!doorway(x, z)) list.push({ x, y, z, rot: Math.atan2(-fx, -fz), s: 1, cell: [...plateUV(p), ...plateUV(REAR[p] ?? "back")] });
  };

  /* --- along the kerb of every block, facing the lane beside it --- */
  BLOCKS.forEach(({ cx, cz, hx, hz, kind }, n) => {
    const busy = isPark(kind) || kind === "mall" || kind === "arena" || kind === "hospital" || kind === "hotel" || kind === "civic";
    ([[0, 1], [0, -1], [1, 0], [-1, 0]] as const).forEach(([nx, nz], q) => {
      // Traffic beside this kerb passes from positive t down to negative.
      const depth = (nx ? hx : hz) - 1.1, k = (nx ? hz : hx) / 47;
      const fx = nz, fz = -nx, at = (t: number): [number, number] => [cx + nx * depth + nz * t * k, cz + nz * depth - nx * t * k];
      const dice = (n * 17 + q * 7 + n * q) % 12, [ex, ez] = at(0), fast = isRoadAt(ex + nx * 19, ez + nz * 19);
      if (dice % 3 === 0 || fast) plate(plates, fast ? "limit35" : "limit30", ...at(22.6), fx, fz);
      if (kind === "parking" && q % 2 === 0) plate(plates, "parking", ...at(5.4), fx, fz);
      else if (dice % 4 === 1 && !busy) plate(plates, "noPark", ...at(5.4), fx, fz);
      if (busy && q % 2 === n % 2) plate(plates, "crossing", ...at(-22.4), fx, fz);
      else if (dice === 5 || dice === 10) plate(plates, "signals", ...at(-17.2), fx, fz);
      if (kind === "hospital" && q > 1) plate(plates, "hospital", ...at(12), fx, fz);
      if (dice === 7 || dice === 2) plate(plates, "noUTurn", ...at(-37), fx, fz);
    });
  });

  /* --- street names on a corner of every junction --- */
  for (const j of JUNCTIONS) {
    const spot = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => [j.x + sx * (j.hx + 6.7), j.z + sz * (j.hz + 0.9)]).find(([x, z]) => kerbAt(x, z) > 0 && !doorway(x, z));
    if (spot) names.push({ x: spot[0], y: KERB, z: spot[1], rot: 0, s: 1, cell: [...bladeUV(j.ix), ...bladeUV(AVENUES.length + j.iz)] });
  }

  /* --- where the city's roads meet the highway --- */
  for (const e of HIGHWAY_EXITS) {
    const fx = e.dir === "e" ? 1 : 0, fz = e.dir === "n" ? -1 : e.dir === "s" ? 1 : 0, w = e.half + 1.7;
    const sx = e.x - fx * 16.6 + fz * w, sz = e.z - fz * 16.6 - fx * w;
    plate(plates, "stop", sx, sz, fx, fz, groundY(sx, sz));
  }

  /* --- the highway itself: limits after each junction, arrows round the bends --- */
  const beside = (s: number, dir: number, off: number): [number, number, number, number] => {
    const p = HIGHWAY.at(s);
    // On the driver's right-hand shoulder, facing the traffic that passes it.
    return [p.x + p.dz * dir * off, p.z - p.dx * dir * off, p.dx * dir, p.dz * dir];
  };
  for (const s of [30, ...HIGHWAY_EXITS.map((e) => e.s), HIGHWAY.length - 30]) for (const dir of [1, -1]) {
    const at = s + dir * 38;
    if (at < 20 || at > HIGHWAY.length - 20) continue;
    const [x, z, fx, fz] = beside(at, dir, HIGHWAY.half + 1.7);
    if (!isRoadAt(x, z)) plate(plates, "limit50", x, z, fx, fz, groundY(x, z));
  }
  for (let s = 30; s < HIGHWAY.length - 30; s += 14) {
    const a = HIGHWAY.at(s - 9), b = HIGHWAY.at(s + 9), p = HIGHWAY.at(s);
    // The tangent swing points toward the inside of the bend; the arrows stand on the outside.
    const cx = b.dx - a.dx, cz = b.dz - a.dz, cl = Math.hypot(cx, cz);
    if (cl < 0.15) continue;
    const off = HIGHWAY.half + 1.7, x = p.x - (cx / cl) * off, z = p.z - (cz / cl) * off;
    if (isRoadAt(x, z)) continue;
    // One sign per direction, back to back a hand's breadth apart on the same post line.
    // Each shows the bend the way its own driver meets it.
    for (const dir of [1, -1]) {
      const fx = p.dx * dir, fz = p.dz * dir;
      const bx = x + (dir > 0 ? 0 : p.dx * 0.15), bz = z + (dir > 0 ? 0 : p.dz * 0.15);
      const bendRight = cx * (p.dz * dir) + cz * (-p.dx * dir) > 0;
      plate(chevrons, bendRight ? "right" : "left", bx, bz, fx, fz, groundY(bx, bz));
    }
  }

  const ring = ringBoards();
  const boards: PoolItem[] = ring.map((b, i): PoolItem => ({ x: b.x, y: groundY(b.x, b.z), z: b.z, rot: b.rot, s: 1, cell: [...boardUV(i), ...plateUV("back")] })).filter((b) => !isRoadAt(b.x, b.z));

  /* --- shapes --- */
  const face = signMaterial(paintSheet(ring.map((b) => b.board)));
  const steel = rgb("#79827f"), dark = rgb("#30383a"), P = PLATE / SHEET;
  const post = (fn: (g: GeoBucket) => void): PoolPart => {
    const g = new GeoBucket();
    fn(g);
    return { geo: g.build(), mat: metal, cast: true };
  };
  const pole = (top: number) => (g: GeoBucket): void => {
    g.cyl(0, 0, 0, 0.055, 0.055, 0.08, 6, dark);
    g.cyl(0, 0, 0, 0.032, 0.032, top, 6, steel);
  };
  const single = (size: number, y: number, n: number): PoolPart => ({ geo: new Faces().face(0, y, 0.045, size, size, 0, P, P, 1).face(0, y, -0.04, size, size, Math.PI, P, P, 2).build(n), mat: face, cast: false });
  const bw = BLADE.w / SHEET, bh = BLADE.h / SHEET;
  return {
    sets: [
      { name: "signs", parts: [post(pole(2.95)), single(0.84, 2.55, plates.length)], items: plates, radius: 190, hit: 0.07, tall: 2.9 },
      { name: "chevrons", parts: [post(pole(1.7)), single(1.15, 1.45, chevrons.length)], items: chevrons, radius: 260, hit: 0.07, tall: 2 },
      {
        // The avenue's name runs along the avenue (north to south), the street's across it.
        name: "streetNames", items: names, radius: 170, hit: 0.07, tall: 3.3,
        parts: [post((g) => {
          pole(3.36)(g);
          g.cyl(0, 3.36, 0, 0.05, 0.02, 0.07, 6, dark);
        }), {
          geo: new Faces()
            .face(0.03, 3.2, 0, 1.24, 0.29, Math.PI / 2, bw, bh, 1).face(-0.03, 3.2, 0, 1.24, 0.29, -Math.PI / 2, bw, bh, 1)
            .face(0, 2.88, 0.03, 1.24, 0.29, 0, bw, bh, 2).face(0, 2.88, -0.03, 1.24, 0.29, Math.PI, bw, bh, 2).build(names.length),
          mat: face, cast: false,
        }],
      },
      {
        name: "boards", items: boards, radius: 300, hit: 0.5, tall: 4.6,
        parts: [post((g) => {
          for (const x of [-1.35, 1.35]) {
            g.cyl(x, 0, 0, 0.13, 0.13, 0.14, 8, dark);
            g.cyl(x, 0, 0, 0.075, 0.075, 4.5, 8, steel);
          }
          g.box(0, 2.42, 0.06, 3.68, 2.4, 0.05, steel, { bottom: true });
        }), { geo: new Faces().face(0, 3.62, 0.095, 3.64, 2.37, 0, BOARD.w / SHEET, BOARD.h / SHEET, 1).build(boards.length), mat: face, cast: false }],
      },
    ],
    hanger: (n) => ({ geo: new Faces().face(-3.1, 5.1, 0.075, 2.1, 0.525, 0, bw, bh, 1).face(-3.1, 5.1, -0.075, 2.1, 0.525, Math.PI, bw, bh, 1).build(n), mat: face, cast: false }),
    avenue: bladeUV,
    street: (iz) => bladeUV(AVENUES.length + iz),
  };
}

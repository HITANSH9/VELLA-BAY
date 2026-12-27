import type { Collider } from "./buildings";
import { AVENUES, BLOCKS, BOARDWALK, HIGHWAY, LAKE, LINKS, MAP_EXTENT, OUTER, PARK_PATHS, PIER, SEGMENTS, SKYLINE, STREETS, blockNear, canalCut, isPark } from "./layout";
import { WATER_Y, coastX, terrainHeight } from "./terrain";

/** One painted top-down chart of the city, shared by the minimap and the full map. */

const PX = 2400;
export const MAP_SCALE = PX / (MAP_EXTENT * 2);
const at = (v: number): number => (v + MAP_EXTENT) * MAP_SCALE;

let footprints: readonly Collider[] = [];
let base: HTMLCanvasElement | null = null;

export function setMapFootprints(list: readonly Collider[]): void {
  footprints = list;
  base = null;
}

let reduced: { from: HTMLCanvasElement; canvas: HTMLCanvasElement } | null = null;
/** The chart at the size it will be shown: shrinking the full one every frame is heavy work for a phone. */
export function getMapFor(scale: number): HTMLCanvasElement {
  const full = getBaseMap();
  if (scale * MAP_EXTENT * 2 > PX * 0.4) return full;
  if (reduced?.from !== full) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PX * 0.4;
    const g = canvas.getContext("2d");
    if (!g) return full;
    g.imageSmoothingQuality = "high";
    g.drawImage(full, 0, 0, canvas.width, canvas.height);
    canvas.addEventListener("contextrestored", () => {
      if (reduced?.canvas === canvas) reduced = null;
    });
    reduced = { from: full, canvas };
  }
  return reduced.canvas;
}

export function getBaseMap(): HTMLCanvasElement {
  if (base) return base;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PX;
  // A phone short of memory can throw the picture away. Paint it again the next time it is needed.
  canvas.addEventListener("contextrestored", () => {
    if (base === canvas) base = null;
  });
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;

  paintGround(g);

  const rect = (x0: number, z0: number, x1: number, z1: number, fill: string): void => {
    g.fillStyle = fill;
    g.fillRect(at(x0), at(z0), (x1 - x0) * MAP_SCALE, (z1 - z0) * MAP_SCALE);
  };
  const line = (...p: number[]): void => {
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(at(p[i]), at(p[i + 1]));
  };

  /* ---------- the built-up area ---------- */
  rect(BOARDWALK.x0, BOARDWALK.z0, BOARDWALK.x1, BOARDWALK.z1, INK.timber);
  for (const o of OUTER) rect(o.x0, o.z0, o.x1, o.z1, INK.block);
  for (const b of BLOCKS) {
    const { cx, cz, hx, hz, kind } = b, park = isPark(kind);
    g.fillStyle = park ? INK.park : kind === "suburb" ? INK.lawn : INK.block;
    g.beginPath();
    g.roundRect(at(cx - hx), at(cz - hz), hx * 2 * MAP_SCALE, hz * 2 * MAP_SCALE, 6 * MAP_SCALE);
    g.fill();
    if (kind === "canal") {
      const c = canalCut(b);
      rect(c.x0, c.z0, c.x1, c.z1, INK.water);
    } else if (park) {
      const p = PARK_PATHS[b.id];
      for (const x of p.xs) rect(cx + x - 1.8, cz - hz + 5, cx + x + 1.8, cz + hz - 5, INK.path);
      for (const z of p.zs) rect(cx - hx + 5, cz + z - 1.8, cx + hx - 5, cz + z + 1.8, INK.path);
      g.strokeStyle = INK.path;
      g.lineWidth = 3.4 * MAP_SCALE;
      g.beginPath();
      g.arc(at(cx), at(cz), 12.8 * MAP_SCALE, 0, 7);
      g.stroke();
      if (kind === "laurel") {
        g.fillStyle = INK.water;
        g.beginPath();
        g.ellipse(at(LAKE.x), at(LAKE.z), LAKE.rx * MAP_SCALE, LAKE.rz * MAP_SCALE, 0, 0, 7);
        g.fill();
      }
    } else if (kind === "parking") {
      // Bays, drawn as fine hatching.
      g.strokeStyle = INK.bay;
      g.lineWidth = 1.4;
      for (let k = -hx + 13; k <= hx - 13; k += 5) for (let q = -hz + 16; q < hz - 28; q += 18) {
        line(cx + k, cz + q - 5, cx + k, cz + q + 5);
        g.stroke();
      }
    }
  }

  /* ---------- buildings: a drop of shade under each, taller ones lighter ---------- */
  g.fillStyle = "rgba(0,0,0,0.3)";
  for (const f of footprints) if (f.maxY > 2) g.fillRect(at(f.minX) + 2.4, at(f.minZ) + 2.4, (f.maxX - f.minX) * MAP_SCALE, (f.maxZ - f.minZ) * MAP_SCALE);
  for (const f of footprints) {
    const cx = (f.minX + f.maxX) / 2, cz = (f.minZ + f.maxZ) / 2;
    if (f.maxY < 2) continue;
    const known = LANDMARK[blockNear(cx, cz)?.kind ?? ""], k = Math.min(1, f.maxY / 120);
    rect(f.minX, f.minZ, f.maxX, f.maxZ, known ?? `rgb(${Math.round(120 + k * 50)},${Math.round(121 + k * 50)},${Math.round(119 + k * 50)})`);
  }

  /* ---------- roads on top: a dark edge first, so they stay crisp at every size ---------- */
  const minor: number[][] = [], major: number[][] = [];
  for (const s of SEGMENTS) (s.wide ? major : minor).push([s.a.x, s.a.z, s.b.x, s.b.z]);
  for (const l of LINKS) (l.exit.half > 8 ? major : minor).push([l.exit.from.x, l.exit.from.z, l.exit.x, l.exit.z]);
  const highway = HIGHWAY.pts.flatMap((p) => [p.x, p.z]), climb = SKYLINE.pts.flatMap((p) => [p.x, p.z]);
  g.lineCap = "square";
  g.lineJoin = "round";
  const road = (p: number[], width: number, color: string): void => {
    line(...p);
    g.strokeStyle = color;
    g.lineWidth = width * MAP_SCALE;
    g.stroke();
  };
  for (const p of [...minor, ...major]) road(p, 18.5, INK.edge);
  road(climb, 13, INK.edge);
  road(highway, 21, INK.edge);
  for (const p of minor) road(p, 13.5, INK.road);
  for (const p of major) road(p, 15.5, INK.main);
  road(climb, 8.5, INK.road);
  road(highway, 15.5, INK.ring);

  /* ---------- pier ---------- */
  rect(PIER.deckX1, PIER.z - PIER.halfW, PIER.rampX0, PIER.z + PIER.halfW, INK.timber);
  g.strokeStyle = "#e9dcc0";
  g.lineWidth = 2.4;
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI, c = Math.cos(a) * 12 * MAP_SCALE, q = Math.sin(a) * 12 * MAP_SCALE;
    g.moveTo(at(PIER.wheelX) - c, at(PIER.z) - q);
    g.lineTo(at(PIER.wheelX) + c, at(PIER.z) + q);
  }
  g.moveTo(at(PIER.wheelX) + 12 * MAP_SCALE, at(PIER.z));
  g.arc(at(PIER.wheelX), at(PIER.z), 12 * MAP_SCALE, 0, 7);
  g.stroke();
  base = canvas;
  return canvas;
}

/** The look of a console city map: neutral grey land, slate-blue sea, white roads with black edges. */
export const SEA = "#507288";
const INK = {
  block: "#5c5e5c", park: "#5d7a55", lawn: "#5f6a58", water: "#60839a", path: "#8ea384", bay: "#777a77", timber: "#a48d6c",
  edge: "#17191a", road: "#d4d5d1", main: "#ffffff", ring: "#f0b858",
} as const;
/** Buildings people look for by name. */
const LANDMARK: Record<string, string> = { hospital: "#a8605c", mall: "#a8854f", arena: "#7d6aa3", hotel: "#a87a94" };

/**
 * Land, beach, hills and sea. Heights are sampled on a grid and blended between,
 * then every edge (shore, depth steps, contour lines) is drawn sharp at full size.
 */
function paintGround(g: CanvasRenderingContext2D): void {
  const n = 321, cell = (MAP_EXTENT * 2) / (n - 1), h = new Float32Array(n * n), sand = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -MAP_EXTENT + i * cell, z = -MAP_EXTENT + j * cell;
    h[j * n + i] = terrainHeight(x, z);
    sand[j * n + i] = (x - coastX(z) - 62) / 14;
  }
  const lerp = (a: number, b: number, k: number): number => a + (b - a) * k, clip = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  // Painted in strips, to keep the memory needed at any moment small.
  const strip = 120, px = (MAP_EXTENT * 2) / PX;
  for (let top = 0; top < PX; top += strip) {
    const rows = Math.min(strip, PX - top), img = g.createImageData(PX, rows), d = img.data;
    for (let y = 0; y < rows; y++) {
      const v = ((top + y + 0.5) * px) / cell, j = Math.min(n - 2, Math.floor(v)), fv = v - j;
      for (let x = 0; x < PX; x++) {
        const u = ((x + 0.5) * px) / cell, i = Math.min(n - 2, Math.floor(u)), fu = u - i, o = j * n + i;
        const a = h[o], b = h[o + 1], c = h[o + n], e = h[o + n + 1], t0 = lerp(a, b, fu), t1 = lerp(c, e, fu), H = lerp(t0, t1, fv);
        const gx = lerp(b - a, e - c, fv) / cell, gz = (t1 - t0) / cell, slope = Math.hypot(gx, gz) + 1e-4;
        // Distance in pixels to a given height, for edges that are neither jagged nor blurred.
        const past = (level: number): number => clip(((H - level) / slope) / px + 0.5);
        let r: number, q: number, w: number;
        const depth = WATER_Y - H;
        // Sea: three flat steps of depth.
        const s1 = 1 - past(WATER_Y - 1.6), s2 = 1 - past(WATER_Y - 5);
        r = lerp(lerp(118, 96, s1), 80, s2);
        q = lerp(lerp(152, 131, s1), 114, s2);
        w = lerp(lerp(170, 152, s1), 136, s2);
        const land = past(WATER_Y);
        if (land > 0) {
          const k = clip(H / 90), light = Math.max(-0.5, Math.min(0.6, (gx + gz) * 0.9)) * 30;
          let lr = lerp(74, 104, k) + light, lg = lerp(78, 103, k) + light, lb = lerp(73, 97, k) + light;
          const inland = clip(lerp(lerp(sand[o], sand[o + 1], fu), lerp(sand[o + n], sand[o + n + 1], fu), fv) * 6 + 0.5);
          lr = lerp(156, lr, inland);
          lg = lerp(149, lg, inland);
          lb = lerp(128, lb, inland);
          if (H > 5 && inland > 0.5) {
            // Contour lines every eight metres, each fifth one stronger.
            const f = H / 8, m = Math.round(f), off = (Math.abs(f - m) * 8) / slope / px, on = clip(1.35 - off) * (m % 5 ? 8 : 17) * clip(slope * 9);
            lr += on;
            lg += on;
            lb += on * 0.9;
          }
          r = lerp(r, lr, land);
          q = lerp(q, lg, land);
          w = lerp(w, lb, land);
        }
        // Surf along the shore.
        const surf = depth > -0.5 && depth < 2 ? clip(1.9 - Math.abs(depth / slope) / px) * 0.75 : 0;
        const p = (y * PX + x) * 4;
        d[p] = lerp(r, 206, surf);
        d[p + 1] = lerp(q, 220, surf);
        d[p + 2] = lerp(w, 224, surf);
        d[p + 3] = 255;
      }
    }
    g.putImageData(img, 0, top);
  }
}

/* ------------------------------------------------------------------ */
/*  Overlays                                                           */
/* ------------------------------------------------------------------ */

type Project = (x: number, z: number) => [number, number];

/** [text, x, z, size, smallest zoom at which it appears]. The first group are districts, set wide and quiet. */
const DISTRICTS: ReadonlyArray<readonly [string, number, number, number, number]> = [
  ["DOWNTOWN", 122, -32, 20, 0], ["LAUREL HEIGHTS", -60, -190, 15, 0], ["MISSION", -110, 205, 15, 0], ["CIVIC CENTER", 122, 252, 14, 0], ["EASTGATE", 395, -30, 15, 0], ["ARENA DISTRICT", 420, 204, 13, 0],
  ["SOUTHBANK", 60, 372, 15, 0], ["QUARRY YARDS", 415, 392, 13, 0], ["VESPER BEACH", -385, 20, 14, 0], ["CRESTLINE HILLS", 60, -520, 17, 0], ["MESA VERDE", 810, 120, 17, 0], ["SUNSET FLATS", -40, 500, 15, 0], ["PACIFIC", -760, 330, 17, 0],
];
const PLACES: ReadonlyArray<readonly [string, number, number, number, number]> = [
  ["Pier 21", -486, 160, 12.5, 0], ["Observatory", -368, -548, 12, 0], ["Laurel Park", -70, -62, 12, 0.6], ["Palm Grove", -50, 350, 12, 0.75], ["Vela Arena", 367, 160, 12, 0.75], ["City Hall", 72, 158, 12, 0.9], ["Canal Row", -110, 92, 12, 0.75],
  ["Santa Vela Hospital", 265, -88, 12, 0.75], ["Mercado Vela", 438, 256, 12, 0.75], ["Vela Tower", 171, 154, 11, 1.2], ["The Vesper", -300, -175, 11, 1.2], ["Hotel Solana", -300, 165, 11, 1.2], ["Dunes Inn", -300, 363, 11, 1.2],
];

export type Box = [number, number, number, number];
const meets = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * Names on the full map. `taken` holds the marks already in place; a name that
 * would run into one, or into another name, moves a little or is left out.
 */
export function drawLabels(g: CanvasRenderingContext2D, to: Project, zoom: number, dpr: number, taken: Box[]): void {
  g.save();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const spaced = g as CanvasRenderingContext2D & { letterSpacing?: string };

  const put = (t: string, x: number, z: number, px: number, ink: string, wide: number, weight: number): void => {
    const [X, Y] = to(x, z);
    if ("letterSpacing" in g) spaced.letterSpacing = `${wide * px}px`;
    g.font = `${weight} ${px}px Manrope, Arial, sans-serif`;
    const w = g.measureText(t).width / 2 + 3 * dpr, h = px * 0.62;
    for (const dy of [0, -1.5, 1.5, -2.8, 2.8, 4]) {
      const y = Y + dy * px, box: Box = [X - w, y - h, X + w, y + h];
      if (taken.some((q) => meets(q, box))) continue;
      taken.push(box);
      g.lineWidth = px * 0.34;
      g.strokeStyle = "rgba(14,19,20,0.86)";
      g.strokeText(t, X, y);
      g.fillStyle = ink;
      g.fillText(t, X, y);
      break;
    }
    if ("letterSpacing" in g) spaced.letterSpacing = "0px";
  };
  const k = Math.min(1.4, Math.max(0.72, zoom ** 0.4)) * dpr;
  for (const [t, x, z, s, min] of DISTRICTS) if (zoom >= min) put(t, x, z, s * k, t === "PACIFIC" ? "#dbe9f0" : "#f2ead9", 0.09, 800);
  for (const [t, x, z, s, min] of PLACES) if (zoom >= min) put(t, x, z, s * k, "#cfe0d6", 0, 700);

  // Street names sit inside the roads themselves, like on a printed plan.
  if (zoom > 0.95) {
    const px = Math.min(13, 4.2 + zoom * 5.4) * dpr, every = zoom > 1.7 ? 1 : 2;
    g.font = `800 ${px}px Manrope, Arial, sans-serif`;
    g.fillStyle = "#14191a";
    // A pale rim keeps a name readable where the route runs over it.
    g.strokeStyle = "rgba(214,218,206,0.75)";
    g.lineWidth = px * 0.24;
    const name = (t: string, x: number, y: number, up = false): void => {
      const a = g.measureText(t).width / 2 + 2 * dpr, b = px * 0.55, box: Box = up ? [x - b, y - a, x + b, y + a] : [x - a, y - b, x + a, y + b];
      if (taken.some((q) => meets(q, box))) return;
      g.save();
      g.translate(x, y);
      if (up) g.rotate(-Math.PI / 2);
      g.strokeText(t, 0, px * 0.06);
      g.fillText(t, 0, px * 0.06);
      g.restore();
    };
    SEGMENTS.forEach((s, i) => {
      if ((s.line + (s.ns ? s.a.iz : s.a.ix)) % every && i) return;
      name(s.ns ? AVENUES[s.line] : STREETS[s.line], ...to((s.a.x + s.b.x) / 2, (s.a.z + s.b.z) / 2), s.ns);
    });
    for (const [x, z, up] of [[-90, -352, false], [150, 616, false], [672, 0, true], [640, 260, true]] as const) name("Coast Highway", ...to(x, z), up);
  }
  g.restore();
}

/** Length of the bar and what it stands for, bottom left of the full map. */
export function drawScale(g: CanvasRenderingContext2D, x: number, y: number, zoom: number, dpr: number): void {
  const m = [50, 100, 200, 500, 1000].find((v) => v * zoom > 70) ?? 1000, w = m * zoom * dpr;
  g.save();
  g.strokeStyle = "#f2ead9";
  g.lineWidth = 2 * dpr;
  g.beginPath();
  g.moveTo(x, y - 6 * dpr);
  g.lineTo(x, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y - 6 * dpr);
  g.stroke();
  g.fillStyle = "#f2ead9";
  g.font = `700 ${12 * dpr}px Manrope, Arial, sans-serif`;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillText(m < 1000 ? `${m} m` : "1 km", x + 6 * dpr, y - 6 * dpr);
  g.restore();
}

export function drawRoute(g: CanvasRenderingContext2D, points: ReadonlyArray<readonly [number, number]>, to: Project, width: number): void {
  if (points.length < 2) return;
  g.save();
  g.lineCap = g.lineJoin = "round";
  for (const [col, w] of [["rgba(24,8,48,0.9)", 1.75], ["#b982ff", 1.1], ["#ead9ff", 0.3]] as const) {
    g.beginPath();
    points.forEach(([x, z], i) => (i ? g.lineTo(...to(x, z)) : g.moveTo(...to(x, z))));
    g.strokeStyle = col;
    g.lineWidth = width * w;
    g.stroke();
  }
  g.restore();
}

export function drawPin(g: CanvasRenderingContext2D, x: number, y: number, s: number, time: number): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = "rgba(255,210,122,0.3)";
  g.beginPath();
  g.arc(0, 0, s * (1.5 + Math.sin(time * 4) * 0.2), 0, 7);
  g.fill();
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-s, -s, -s * 0.8, -s * 2.2, 0, -s * 2.2);
  g.bezierCurveTo(s * 0.8, -s * 2.2, s, -s, 0, 0);
  g.fillStyle = "#ffcf6b";
  g.fill();
  g.lineWidth = Math.max(1, s * 0.18);
  g.strokeStyle = "#15120c";
  g.stroke();
  g.fillStyle = "#15120c";
  g.beginPath();
  g.arc(0, -s * 1.4, s * 0.36, 0, 7);
  g.fill();
  g.restore();
}

export function drawArrow(g: CanvasRenderingContext2D, x: number, y: number, heading: number, s: number): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = "rgba(255,255,255,0.22)";
  g.beginPath();
  g.arc(0, 0, s * 2, 0, 7);
  g.fill();
  g.rotate(Math.PI - heading);
  g.beginPath();
  g.moveTo(0, -s * 1.5);
  g.lineTo(s, s);
  g.lineTo(0, s * 0.45);
  g.lineTo(-s, s);
  g.closePath();
  g.fillStyle = "#ffffff";
  g.fill();
  g.lineWidth = Math.max(1, s * 0.24);
  g.strokeStyle = "#101617";
  g.stroke();
  g.restore();
}

/** Compass mark for the turning minimap. */
export function drawNorth(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.beginPath();
  g.arc(x, y, s, 0, 7);
  g.fillStyle = "rgba(15,20,20,0.82)";
  g.fill();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 ${s * 1.35}px Manrope, Arial, sans-serif`;
  g.fillStyle = "#fbf4e4";
  g.fillText("N", x, y + s * 0.08);
}

/** The pistol mark, drawn in a 100 × 70 box from the top left. Also used on both maps. */
export function pistolPath(g: CanvasRenderingContext2D): void {
  g.beginPath();
  g.moveTo(4, 8);
  g.lineTo(9, 8);
  g.lineTo(10, 3);
  g.lineTo(15, 3);
  g.lineTo(16, 8);
  g.lineTo(84, 8);
  g.lineTo(86, 3);
  g.lineTo(92, 3);
  g.lineTo(93, 8);
  g.lineTo(97, 10);
  g.lineTo(97, 20);
  g.lineTo(92, 24);
  g.lineTo(92, 28);
  g.lineTo(98, 34);
  g.lineTo(94, 37);
  g.lineTo(89, 36);
  g.lineTo(96, 64);
  g.lineTo(92, 69);
  g.lineTo(73, 69);
  g.lineTo(70, 66);
  g.lineTo(65, 45);
  g.lineTo(50, 45);
  g.lineTo(44, 40);
  g.lineTo(42, 31);
  g.lineTo(6, 31);
  g.lineTo(4, 28);
  g.closePath();
  // Trigger guard opening.
  g.moveTo(48, 32);
  g.lineTo(50, 39);
  g.lineTo(53, 40);
  g.lineTo(63, 40);
  g.lineTo(61, 32);
  g.closePath();
}

/** Gun shop symbol: gold pistol on a dark badge. `s` is the badge radius. */
export function drawPistol(g: CanvasRenderingContext2D, x: number, y: number, s: number, alpha = 1, label = "", dpr = 1): void {
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, s, 0, 7);
  g.fillStyle = "#14110c";
  g.fill();
  g.lineWidth = Math.max(1.2, s * 0.14);
  g.strokeStyle = "#f3a23c";
  g.stroke();
  const k = (s * 1.36) / 100;
  g.scale(k, k);
  g.translate(-50, -34);
  pistolPath(g);
  g.fillStyle = "#ffc873";
  g.fill("evenodd");
  g.restore();
  if (label) caption(g, label, x, y - s - 8 * dpr, dpr, "#ffd894");
}

/** Fork and knife in a 24 x 24 box: the restaurant mark on both maps and in the legends. */
export const FORK_KNIFE = "M6 2v6.4M8.5 2v6.4M11 2v6.4M6 8.2c0 2.2 1 3 2.5 3s2.5-.8 2.5-3M8.5 11.2V22M17.5 22v-8.5h-2.6C14.6 7.6 15.4 3.6 17.5 2z";

export function drawMeal(g: CanvasRenderingContext2D, x: number, y: number, s: number, alpha = 1, label = "", dpr = 1): void {
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, s, 0, 7);
  g.fillStyle = "#c2412f";
  g.fill();
  g.lineWidth = Math.max(1.2, s * 0.14);
  g.strokeStyle = "#fff1dc";
  g.stroke();
  const k = (s * 1.24) / 24;
  g.scale(k, k);
  g.translate(-12, -12);
  g.lineWidth = 2;
  g.lineCap = g.lineJoin = "round";
  g.stroke(new Path2D(FORK_KNIFE));
  g.restore();
  if (label) caption(g, label, x, y + s + 9 * dpr, dpr, "#ffd9cd");
}

/** Top-down car in a badge: the dealership mark, and your own car on the dial. */
export function drawCar(g: CanvasRenderingContext2D, x: number, y: number, s: number, alpha = 1, label = "", dpr = 1): void {
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, s, 0, 7);
  g.fillStyle = "#1d3a4a";
  g.fill();
  g.lineWidth = Math.max(1.2, s * 0.14);
  g.strokeStyle = "#ffd23e";
  g.stroke();
  const k = (s * 1.3) / 24;
  g.scale(k, k);
  g.translate(-12, -12);
  g.fillStyle = "#ffe9b0";
  g.beginPath();
  g.roundRect(6.5, 2.5, 11, 19, 4);
  g.fill();
  g.fillStyle = "#1d3a4a";
  g.fillRect(8.5, 7, 7, 3.4);
  g.fillRect(8.5, 14, 7, 3);
  g.restore();
  if (label) caption(g, label, x, y + s + 9 * dpr, dpr, "#ffd894");
}

/** Street-race start: a checkered flag on a pole, so it never reads as the waypoint pin. */
export function drawRacePin(g: CanvasRenderingContext2D, x: number, y: number, s: number, time: number, label = "", dpr = 1): void {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, s * (1.25 + Math.sin(time * 3.2) * 0.22), 0, 7);
  g.fillStyle = "rgba(255,176,46,0.30)";
  g.fill();
  g.fillStyle = "#f3ead8";
  g.fillRect(-s * 0.09, -s * 2.7, s * 0.18, s * 2.7);
  const fw = s * 2.3, fh = s * 1.35, cells = 3;
  for (let r = 0; r < 2; r++) for (let c = 0; c < cells; c++) {
    g.fillStyle = (r + c) % 2 ? "#14161a" : "#f5f0e6";
    g.fillRect((fw / cells) * c, -s * 2.7 + (fh / 2) * r, fw / cells, fh / 2);
  }
  g.lineWidth = Math.max(1, s * 0.14);
  g.strokeStyle = "#ffb02e";
  g.strokeRect(0, -s * 2.7, fw, fh);
  g.beginPath();
  g.arc(0, 0, s * 0.42, 0, 7);
  g.fillStyle = "#ffb02e";
  g.fill();
  g.lineWidth = Math.max(1, s * 0.16);
  g.strokeStyle = "#15120c";
  g.stroke();
  g.restore();
  if (label) caption(g, label, x, y + s + 9 * dpr, dpr, "#ffd894");
}

/** Helipad symbol: a ringed H. */
export function drawPad(g: CanvasRenderingContext2D, x: number, y: number, s: number, label = "", dpr = 1): void {
  g.save();
  g.beginPath();
  g.arc(x, y, s, 0, 7);
  g.fillStyle = "#33454d";
  g.fill();
  g.lineWidth = Math.max(1, s * 0.16);
  g.strokeStyle = "#f4ead8";
  g.stroke();
  g.lineWidth = Math.max(1, s * 0.24);
  g.beginPath();
  for (const k of [-1, 1]) {
    g.moveTo(x + k * s * 0.34, y - s * 0.46);
    g.lineTo(x + k * s * 0.34, y + s * 0.46);
  }
  g.moveTo(x - s * 0.34, y);
  g.lineTo(x + s * 0.34, y);
  g.stroke();
  g.restore();
  if (label) caption(g, label, x, y + s + 8 * dpr, dpr, "#e6eef0");
}

function caption(g: CanvasRenderingContext2D, text: string, x: number, y: number, dpr: number, ink: string): void {
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 ${12 * dpr}px Manrope, Arial, sans-serif`;
  g.lineWidth = 3 * dpr;
  g.strokeStyle = "rgba(18,24,24,0.78)";
  g.strokeText(text, x, y);
  g.fillStyle = ink;
  g.fillText(text, x, y);
}

import { Color } from "three";
import type { Collider } from "./buildings";
import { BLOCK_KINDS, BOARDWALK, CITY, MAP_EXTENT, OUTER_W, PIER, RING, RING_JUNCTIONS, isPark } from "./layout";
import { WATER_Y, terrainColor, terrainHeight } from "./terrain";

/** One painted top-down chart of the city, shared by the minimap and the full map. */

const PX = 2400;
export const MAP_SCALE = PX / (MAP_EXTENT * 2);
const at = (v: number): number => (v + MAP_EXTENT) * MAP_SCALE;

export const AVENUES = ["Ocean Ave", "Palm Ave", "Laurel Ave", "Vela Ave", "Harbor Ave", "Orchard Ave", "Eastgate Ave", "Mason Ave", "Quarry Ave"];
export const STREETS = ["Crest St", "Mission St", "Garden St", "Civic St", "Union St", "Canal St", "Flats St"];

/** Name of the road underfoot, or null away from the grid. */
export function streetAt(x: number, z: number): string | null {
  const a = CITY.xs.findIndex((v) => Math.abs(v - x) < 12), s = CITY.zs.findIndex((v) => Math.abs(v - z) < 12);
  const inX = x > CITY.minX - 6 && x < CITY.maxX + 6, inZ = z > CITY.minZ - 6 && z < CITY.maxZ + 6;
  if (inZ && inX && a >= 0 && s >= 0) return `${AVENUES[a]} & ${STREETS[s]}`;
  if (inZ && a >= 0) return AVENUES[a];
  if (inX && s >= 0) return STREETS[s];
  const near = (v: number, w: number): boolean => Math.abs(v - w) < 14;
  return near(x, RING.xMin) || near(x, RING.xMax) || near(z, RING.zMin) || near(z, RING.zMax) ? "Ring Road" : null;
}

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

  /* ---------- land and sea, smoothed up from a small grid ---------- */
  const n = 320, small = document.createElement("canvas");
  small.width = small.height = n;
  const sg = small.getContext("2d") as CanvasRenderingContext2D, img = sg.createImageData(n, n), c = new Color();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -MAP_EXTENT + ((i + 0.5) / n) * MAP_EXTENT * 2, z = -MAP_EXTENT + ((j + 0.5) / n) * MAP_EXTENT * 2, h = terrainHeight(x, z), o = (j * n + i) * 4;
    if (h < WATER_Y) {
      const d = Math.min(1, (WATER_Y - h) / 6);
      img.data.set([74 - d * 38, 150 - d * 62, 166 - d * 52, 255], o);
    } else {
      // Simple hill shading from the north-west.
      const k = 0.92 + Math.max(-0.3, Math.min(0.3, (h - terrainHeight(x + 7, z + 7)) * 0.045));
      terrainColor(x, z, h, c).convertLinearToSRGB();
      img.data.set([Math.min(255, c.r * 255 * k + 18), Math.min(255, c.g * 255 * k + 18), Math.min(255, c.b * 255 * k + 14), 255], o);
    }
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = "high";
  g.drawImage(small, 0, 0, PX, PX);

  const rect = (x0: number, z0: number, x1: number, z1: number, fill: string): void => {
    g.fillStyle = fill;
    g.fillRect(at(x0), at(z0), (x1 - x0) * MAP_SCALE, (z1 - z0) * MAP_SCALE);
  };

  /* ---------- roads first, blocks on top ---------- */
  rect(CITY.minX, CITY.minZ - OUTER_W, CITY.maxX + OUTER_W, CITY.maxZ + OUTER_W, "#d2ccc0");
  rect(BOARDWALK.x0, CITY.minZ - OUTER_W, BOARDWALK.x1, CITY.maxZ + OUTER_W, "#b98f62");
  rect(CITY.minX, CITY.minZ, CITY.maxX, CITY.maxZ, "#5b6166");
  g.strokeStyle = "#5b6166";
  g.lineWidth = RING.roadW * MAP_SCALE;
  g.strokeRect(at(RING.xMin), at(RING.zMin), (RING.xMax - RING.xMin) * MAP_SCALE, (RING.zMax - RING.zMin) * MAP_SCALE);
  for (const x of RING_JUNCTIONS.north) rect(x - 8, RING.zMin, x + 8, CITY.minZ, "#5b6166");
  for (const x of RING_JUNCTIONS.south) rect(x - 8, CITY.maxZ, x + 8, RING.zMax, "#5b6166");
  for (const z of RING_JUNCTIONS.east) rect(CITY.maxX, z - 8, RING.xMax, z + 8, "#5b6166");
  for (const z of RING_JUNCTIONS.west) rect(RING.xMin, z - 8, CITY.minX, z + 8, "#5b6166");
  g.strokeStyle = "rgba(240,196,92,0.75)";
  g.lineWidth = 1;
  const stroke = (x0: number, z0: number, x1: number, z1: number): void => {
    g.beginPath();
    g.moveTo(at(x0), at(z0));
    g.lineTo(at(x1), at(z1));
    g.stroke();
  };
  for (const x of CITY.xs) stroke(x, CITY.minZ, x, CITY.maxZ);
  for (const z of CITY.zs) stroke(CITY.minX, z, CITY.maxX, z);
  g.strokeRect(at(RING.xMin), at(RING.zMin), (RING.xMax - RING.xMin) * MAP_SCALE, (RING.zMax - RING.zMin) * MAP_SCALE);

  CITY.blockCZ.forEach((cz, r) => CITY.blockCX.forEach((cx, i) => {
    const kind = BLOCK_KINDS[r][i], h = CITY.blockHalf;
    g.fillStyle = isPark(kind) ? "#d2ccc0" : kind === "parking" ? "#8b8f92" : "#ddd7cb";
    g.beginPath();
    g.roundRect(at(cx - h), at(cz - h), h * 2 * MAP_SCALE, h * 2 * MAP_SCALE, 5 * MAP_SCALE);
    g.fill();
    if (!isPark(kind)) return;
    rect(cx - 40.5, cz - 40.5, cx + 40.5, cz + 40.5, "#86a55c");
    rect(cx - 2.4, cz - 40.5, cx + 2.4, cz + 40.5, "#d8cfba");
    rect(cx - 40.5, cz - 2.4, cx + 40.5, cz + 2.4, "#d8cfba");
    g.fillStyle = "#d8cfba";
    g.beginPath();
    g.arc(at(cx), at(cz), 9.6 * MAP_SCALE, 0, 7);
    g.fill();
  }));
  for (const f of footprints) {
    const k = Math.min(1, f.maxY / 130), v = Math.round(178 - k * 78);
    rect(f.minX, f.minZ, f.maxX, f.maxZ, `rgb(${v + 6},${v},${v - 10})`);
    g.strokeStyle = "rgba(70,62,52,0.5)";
    g.lineWidth = 0.8;
    g.strokeRect(at(f.minX), at(f.minZ), (f.maxX - f.minX) * MAP_SCALE, (f.maxZ - f.minZ) * MAP_SCALE);
  }

  /* ---------- pier ---------- */
  rect(PIER.deckX1, PIER.z - PIER.halfW, PIER.rampX0, PIER.z + PIER.halfW, "#a67c52");
  g.strokeStyle = "#f4ead8";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(at(PIER.wheelX), at(PIER.z), 11 * MAP_SCALE, 0, 7);
  g.stroke();
  base = canvas;
  return canvas;
}

/* ------------------------------------------------------------------ */
/*  Overlays                                                           */
/* ------------------------------------------------------------------ */

type Project = (x: number, z: number) => [number, number];

/** [text, x, z, size, smallest zoom at which it appears] */
const LABELS: ReadonlyArray<readonly [string, number, number, number, number]> = [
  ["DOWNTOWN", 0, -14, 19, 0], ["LAUREL HEIGHTS", -220, -70, 13, 0], ["CIVIC QUARTER", -220, 192, 13, 0.6], ["EASTSIDE", 220, 0, 14, 0], ["EASTGATE", 440, 20, 14, 0],
  ["SOUTHBANK", -20, 372, 15, 0], ["MARINA DISTRICT", 440, 372, 13, 0], ["VESPER BEACH", -430, 60, 14, 0], ["CRESTLINE HILLS", -120, -520, 15, 0], ["MESA VERDE", 790, 120, 15, 0], ["SUNSET FLATS", 130, 690, 15, 0],
  ["PIER 21", -486, 186, 12, 0], ["LAUREL PARK", -165, 76, 11, 0.9], ["PALM GROVE", 165, 186, 11, 0.9], ["MARINA GREEN", 275, 296, 11, 0.9], ["VELA ARENA", 165, 95, 11, 0.9],
  ["HOSPITAL", 385, -138, 11, 0.9], ["MERCADO", 385, 80, 11, 0.9], ["VELA TOWER", -77, -37, 10, 1.1], ["THE VESPER", -299, -15, 10, 1.1], ["HOTEL SOLANA", -299, 205, 10, 1.1], ["DUNES INN", -299, 425, 10, 1.1],
];

export function drawLabels(g: CanvasRenderingContext2D, to: Project, zoom: number, dpr: number): void {
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const text = (t: string, x: number, y: number, px: number, ink: string): void => {
    g.font = `800 ${px * dpr}px Manrope, Arial, sans-serif`;
    g.lineWidth = px * 0.28 * dpr;
    g.strokeStyle = "rgba(18,24,24,0.72)";
    g.strokeText(t, x, y);
    g.fillStyle = ink;
    g.fillText(t, x, y);
  };
  if (zoom > 1.25) {
    CITY.xs.forEach((x, i) => CITY.blockCZ.forEach((z, r) => {
      if ((i + r) % 2) return;
      const [px, py] = to(x, z);
      g.save();
      g.translate(px, py);
      g.rotate(-Math.PI / 2);
      text(AVENUES[i], 0, 0, 10, "#f3e6c4");
      g.restore();
    }));
    CITY.zs.forEach((z, i) => CITY.blockCX.forEach((x, c) => {
      if ((i + c) % 2) return;
      const [px, py] = to(x, z);
      text(STREETS[i], px, py, 10, "#f3e6c4");
    }));
  }
  const k = Math.min(1.35, Math.max(0.78, zoom ** 0.35));
  for (const [t, x, z, s, min] of LABELS) if (zoom >= min) {
    const [px, py] = to(x, z);
    text(t, px, py, s * k, "#fbf4e4");
  }
}

export function drawRoute(g: CanvasRenderingContext2D, points: ReadonlyArray<readonly [number, number]>, to: Project, width: number): void {
  if (points.length < 2) return;
  g.save();
  g.lineCap = g.lineJoin = "round";
  for (const [col, w] of [["rgba(38,16,74,0.75)", 1.9], ["#b77bff", 1]] as const) {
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
  g.fillStyle = "rgba(255,196,96,0.32)";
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
  g.fillStyle = "#ffb03a";
  g.fill();
  g.lineWidth = Math.max(1, s * 0.24);
  g.strokeStyle = "#16120b";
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
  g.font = `800 ${10.5 * dpr}px Manrope, Arial, sans-serif`;
  g.lineWidth = 3 * dpr;
  g.strokeStyle = "rgba(18,24,24,0.78)";
  g.strokeText(text, x, y);
  g.fillStyle = ink;
  g.fillText(text, x, y);
}

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Builder } from "./buildings";
import { dishGeometry, dishMaterial, plainDish } from "./dishes";
import { EATERIES, type Eatery } from "./food";
import { GeoBucket, rgb, type RGB } from "./geo";
import { DECK, EATERY, KERB, SHOP, VENUES, venueWorld, type Venue } from "./layout";

/**
 * Walk-in restaurants. One floor plan, dressed four ways: counter and kitchen at the back, booths down both
 * sides, and the house speciality on the roof, a few hundred times life size. Rooms are lit by baked light,
 * like the gun shops, so they cost nothing per frame.
 */

const W = EATERY.w / 2, D = EATERY.d / 2, H = EATERY.h, F = KERB + 0.03, TOP = F + H, WALL = 0.3, DOOR = 1.75;
const IW = W - WALL, ID = D - WALL, CZ = SHOP.counterZ;
const INK = rgb("#17191b"), STEEL = rgb("#a9b1b3"), DARKSTEEL = rgb("#5f686b"), CREAM = rgb("#f4ead8"), WOOD = rgb("#8a5b35");
const glow = (hex: string, k: number): RGB => rgb(hex, k);
const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

const LAMPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-6, 2.3, 1.75, 0.85], [6, 2.3, 1.75, 0.85], [-2.6, 4, 2.2, 0.95], [2.6, 4, 2.2, 0.95], [-4.4, 3.6, -2.2, 0.95], [0, 3.6, -2.2, 0.8], [4.4, 3.6, -2.2, 0.95], [-3.4, 2.9, -4.9, 0.55], [3.4, 2.9, -4.9, 0.55],
];

function bake(geo: THREE.BufferGeometry, gain = 1): THREE.BufferGeometry {
  const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let l = 0.36;
    for (const [lx, ly, lz, s] of LAMPS) {
      const dx = lx - x, dy = ly - y, dz = lz - z, d = Math.hypot(dx, dy, dz) || 0.01;
      l += (s * Math.max(0, ((dx * n.getX(i) + dy * n.getY(i) + dz * n.getZ(i)) / d) * 0.76 + 0.24)) / (1 + d * d * 0.1);
    }
    l *= gain * (0.74 + 0.26 * Math.min(1, (y - F) / 0.6));
    c.setXYZ(i, c.getX(i) * l, c.getY(i) * l * 0.9, c.getZ(i) * l * 0.76);
  }
  return geo;
}

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d") as CanvasRenderingContext2D;
}

function lit(g: CanvasRenderingContext2D, power: number): THREE.MeshBasicMaterial {
  const map = new THREE.CanvasTexture(g.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map, color: new THREE.Color(power, power, power) });
}

function sign(v: Venue, e: Eatery): THREE.MeshBasicMaterial {
  const g = canvas(2048, 230);
  g.fillStyle = "#14110f";
  g.fillRect(0, 0, 2048, 230);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "400 142px Anton, Impact, sans-serif";
  g.letterSpacing = "16px";
  // Neon: coloured halo, pale core.
  g.shadowColor = e.accent;
  g.shadowBlur = 38;
  g.fillStyle = e.accent;
  g.fillText(v.name.toUpperCase(), 1032, 96);
  g.fillText(v.name.toUpperCase(), 1032, 96);
  g.shadowBlur = 0;
  g.fillStyle = "#fff6e6";
  g.fillText(v.name.toUpperCase(), 1032, 96);
  g.font = "800 32px Manrope, Arial, sans-serif";
  g.letterSpacing = "13px";
  g.fillStyle = e.accent;
  g.fillText(e.line, 1032, 196);
  g.strokeStyle = e.accent;
  g.lineWidth = 6;
  g.strokeRect(14, 14, 2020, 202);
  return lit(g, 1.3);
}

/** The real menu, prices and all, over the kitchen. */
function board(e: Eatery, half: 0 | 1): THREE.MeshBasicMaterial {
  const g = canvas(1024, 384);
  g.fillStyle = "#191614";
  g.fillRect(0, 0, 1024, 384);
  g.fillStyle = e.accent;
  g.fillRect(0, 0, 1024, 58);
  g.fillStyle = "#191614";
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.font = "400 38px Anton, Impact, sans-serif";
  g.letterSpacing = "4px";
  g.fillText(half ? e.motto : e.cuisine.toUpperCase(), 32, 31, 960);
  g.letterSpacing = "0px";
  e.menu.slice(half * 3, half * 3 + 3).forEach((d, k) => {
    const y = 112 + k * 100;
    g.fillStyle = "#fff3dc";
    g.font = "400 54px Anton, Impact, sans-serif";
    g.fillText(d.name, 32, y, 780);
    g.fillStyle = e.accent;
    g.textAlign = "right";
    g.fillText(`$${d.price}`, 992, y);
    g.textAlign = "left";
    g.fillStyle = "rgba(255,243,220,0.6)";
    g.font = "600 25px Manrope, Arial, sans-serif";
    g.fillText(d.blurb.split(/[.] /)[0].replace(/[.]$/, ""), 32, y + 44, 960);
  });
  return lit(g, 1.02);
}

function poster(v: Venue, e: Eatery, kind: 0 | 1): THREE.MeshBasicMaterial {
  const g = canvas(384, 512), words = (kind ? "EAT IN  TAKE AWAY" : e.motto).split(/\s+/);
  g.fillStyle = kind ? e.wall : e.trim;
  g.fillRect(0, 0, 384, 512);
  // Sunburst behind the words.
  g.save();
  g.translate(192, 512);
  g.fillStyle = "rgba(255,240,214,0.13)";
  for (let k = 0; k < 9; k++) {
    g.rotate(k ? Math.PI / 9 : -Math.PI / 2 - Math.PI / 18);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(720, -58);
    g.lineTo(720, 58);
    g.fill();
  }
  g.restore();
  const dark = new THREE.Color(kind ? e.wall : e.trim), ink = dark.r + dark.g + dark.b > 1.1 ? "#1d1a18" : "#fff1d6";
  g.fillStyle = ink;
  g.textAlign = "center";
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && `${last} ${w}`.length < 9) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  const size = Math.min(104, 390 / lines.length);
  g.font = `400 ${size}px Anton, Impact, sans-serif`;
  lines.forEach((l, k) => g.fillText(l, 192, 60 + size * 0.75 + k * size * 1.06, 336));
  g.font = "800 22px Manrope, Arial, sans-serif";
  g.fillText(v.name.toUpperCase(), 192, 482);
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.strokeRect(16, 16, 352, 480);
  return lit(g, 0.74);
}

function shell(e: Eatery, out: GeoBucket, light: GeoBucket, glass: GeoBucket): void {
  const wall = rgb(e.wall), trim = rgb(e.trim), accent = rgb(e.accent);
  const face = (x: number, z: number, w: number, d: number, y0 = KERB, h = H + 0.8, col: RGB = wall): void => out.box(x, y0, z, w, h, d, col, { uv: 3 });
  face(0, -D + WALL / 2, EATERY.w, WALL);
  face(0, D - WALL / 2, EATERY.w, WALL, KERB + 3.2, H + 0.8 - 3.2);
  for (const s of [-1, 1]) {
    face(s * (W - WALL / 2), 0, WALL, EATERY.d);
    // Tiled skirting round the sides and back.
    out.box(s * (W + 0.03), KERB, 0, 0.08, 1.05, EATERY.d + 0.1, trim);
    out.box(s * (W + 0.05), KERB + 1.05, 0, 0.1, 0.07, EATERY.d + 0.12, CREAM);
    face(s * (W - 0.4), D - WALL / 2, 0.8, WALL, KERB, 3.2);
    face(s * (DOOR + 0.17), D - WALL / 2, 0.34, WALL, KERB, 3.2, trim);
    const a = s * (DOOR + 0.34), b = s * (W - 0.8), x0 = Math.min(a, b), x1 = Math.max(a, b), len = x1 - x0;
    // Tiled dado under big windows.
    for (let k = 0; k < 20; k++) for (let r = 0; r < 3; r++) out.box(x0 + (len * (k + 0.5)) / 20, KERB + r * 0.235, D - WALL / 2, len / 20 - 0.012, 0.223, WALL + 0.02, times(rgb(e.tile), 0.86 + ((k * 7 + r * 3) % 5) * 0.06));
    out.box((x0 + x1) / 2, KERB + 0.71, D - 0.13, len, 0.06, 0.4, CREAM);
    glass.quad([x0, KERB + 0.77, D - 0.12], [x1, KERB + 0.77, D - 0.12], [x1, KERB + 3.2, D - 0.12], [x0, KERB + 3.2, D - 0.12], 0, 0, 1, 1);
    for (let k = 0; k <= 3; k++) out.box(x0 + (len * k) / 3, KERB + 0.77, D - 0.13, 0.07, 2.43, 0.1, trim);
    out.box((x0 + x1) / 2, KERB + 2.6, D - 0.13, len, 0.05, 0.08, trim);
    // A strip of neon down each corner and along the sides.
    light.box(s * (W + 0.02), KERB + 0.2, D + 0.05, 0.07, H + 0.4, 0.07, times(accent, 1.7));
    light.box(s * (W + 0.05), KERB + H + 0.45, 0, 0.06, 0.07, EATERY.d - 0.3, times(accent, 1.6));
    // High windows on the sides, painted dark with a warm glow behind.
    for (const z of [-2.4, 1.4]) {
      out.box(s * (W + 0.01), KERB + 2.1, z, 0.06, 1.1, 2.4, trim);
      light.box(s * (W + 0.03), KERB + 2.18, z, 0.05, 0.94, 2.24, glow("#ffcf8a", 0.85));
      for (const dz of [-0.4, 0.4]) out.box(s * (W + 0.05), KERB + 2.18, z + dz, 0.05, 0.94, 0.06, trim);
    }
    // Planters by the door.
    out.box(s * 2.75, KERB, D + 0.42, 1.3, 0.5, 0.5, trim);
    for (let k = 0; k < 9; k++) out.box(s * 2.75 + ((k % 5) - 2) * 0.24, KERB + 0.44, D + 0.42 + ((k % 3) - 1) * 0.12, 0.2, 0.26 + (k % 4) * 0.07, 0.17, times(rgb("#4d7f3a"), 0.8 + (k % 3) * 0.16), { rot: k });
  }
  // Fascia, then the striped awning under it.
  out.box(0, KERB + 3.5, D + 0.14, EATERY.w + 0.12, 1.72, 0.36, INK, { bottom: true });
  const n = 26, aw = EATERY.w - 0.3;
  for (let k = 0; k < n; k++) {
    const x0 = -aw / 2 + (aw * k) / n, x1 = x0 + aw / n, c = k % 2 ? CREAM : rgb(e.trim), under = times(c, 0.45), yb = KERB + 3.42, yf = KERB + 2.92, zf = D + 1.45;
    out.quad([x0, yf, zf], [x1, yf, zf], [x1, yb, D + 0.05], [x0, yb, D + 0.05], 0, 0, 1, 1, c);
    out.quad([x1, yf - 0.01, zf], [x0, yf - 0.01, zf], [x0, yb - 0.02, D + 0.05], [x1, yb - 0.02, D + 0.05], 0, 0, 1, 1, under);
    // Scalloped edge.
    out.quad([x0 + 0.02, yf - 0.2, zf], [x1 - 0.02, yf - 0.2, zf], [x1, yf, zf], [x0, yf, zf], 0, 0, 1, 1, c);
    out.quad([x1 - 0.02, yf - 0.2, zf - 0.01], [x0 + 0.02, yf - 0.2, zf - 0.01], [x0, yf, zf - 0.01], [x1, yf, zf - 0.01], 0, 0, 1, 1, under);
  }
  // Roof, parapet, extract duct, and the stand for the sign on top.
  out.box(0, TOP + 0.02, 0, EATERY.w - 0.1, 0.16, EATERY.d - 0.1, rgb("#6a655d"));
  for (const s of [-1, 1]) {
    out.box(s * (W - 0.14), KERB + H + 0.8, 0, 0.42, 0.09, EATERY.d + 0.14, trim);
    out.box(0, KERB + H + 0.8, s * (D - 0.14), EATERY.w + 0.14, 0.09, 0.42, trim);
  }
  out.box(-4.6, TOP + 0.18, -3.4, 1.6, 1, 1.4, rgb("#8d9290"));
  out.cyl(-4.6, TOP + 1.18, -3.4, 0.4, 0.4, 1, 14, rgb("#a4aaa8"));
  out.cyl(-4.6, TOP + 2.25, -3.4, 0.62, 0.05, 0.3, 14, rgb("#8d9290"));
  out.box(4.8, TOP + 0.18, -3.4, 2, 0.8, 1.3, rgb("#9aa09c"));
  out.cyl(0, TOP + 0.18, 1.6, 1.7, 1.55, 1.15, 28, trim);
  out.cyl(0, TOP + 1.33, 1.6, 1.95, 1.95, 0.16, 32, CREAM);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    light.box(Math.sin(a) * 1.97, TOP + 1.37, 1.6 + Math.cos(a) * 1.97, 0.1, 0.09, 0.1, glow("#ffe0a0", 2.6), { rot: a });
  }
  // Door mat and bollards.
  out.box(0, KERB, D + 0.8, 2.6, 0.025, 1.3, times(trim, 0.4));
  for (const x of [-1.05, 1.05]) {
    out.cyl(x, KERB, D + 1.95, 0.13, 0.13, 0.85, 12, INK);
    out.cyl(x, KERB + 0.66, D + 1.95, 0.137, 0.137, 0.1, 12, accent, false);
  }
}

/** Everything indoors, in plain colours; `food` collects dishes to be set down in it. */
function room(e: Eatery, b: GeoBucket, light: GeoBucket, glass: GeoBucket, food: Array<{ id: Eatery["menu"][number]["id"]; x: number; y: number; z: number; ry: number; s: number }>): void {
  const wall = rgb(e.room), tile = rgb(e.tile), trim = rgb(e.trim), accent = rgb(e.accent), seat = rgb(e.seat);
  // Chequered floor.
  const nx = 26, nz = 20;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x0 = -IW + (i * 2 * IW) / nx, z0 = -ID + (j * (ID + D)) / nz;
    b.floor(x0, z0, x0 + (2 * IW) / nx - 0.006, z0 + (ID + D) / nz - 0.006, F, 1, times(rgb(e.floor[(i + j) % 2]), 0.8 + ((i * 5 + j * 11) % 4) * 0.035));
  }
  b.floor(-IW, -ID, IW, D, F - 0.012, 1, [0.03, 0.028, 0.025]);
  // Walls: tiles to shoulder height, plaster above, a rail between. Cut small so the lamplight falls off along them.
  const side = (P: (t: number, y: number, o: number) => readonly [number, number, number], len: number, tiled: number): void => {
    const cols = Math.round(len / 0.42), rows = Math.round((tiled - F) / 0.21);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const t0 = (c / cols) * len, t1 = ((c + 1) / cols) * len - 0.012, y0 = F + r * 0.21, y1 = y0 + 0.198;
      b.quad(P(t0, y0, 0.02), P(t1, y0, 0.02), P(t1, y1, 0.02), P(t0, y1, 0.02), 0, 0, 1, 1, times(tile, 0.78 + ((c * 13 + r * 7 + ((c * r) % 5)) % 6) * 0.055));
    }
    const up = 4;
    for (let c = 0; c < cols; c += 2) for (let r = 0; r < up; r++) {
      const t0 = (c / cols) * len, t1 = Math.min(1, (c + 2) / cols) * len, y0 = tiled + ((TOP - tiled) * r) / up, y1 = tiled + ((TOP - tiled) * (r + 1)) / up;
      b.quad(P(t0, y0, 0.012), P(t1, y0, 0.012), P(t1, y1, 0.012), P(t0, y1, 0.012), 0, 0, 1, 1, wall);
    }
    b.quad(P(0, tiled - 0.03, 0.045), P(len, tiled - 0.03, 0.045), P(len, tiled + 0.05, 0.045), P(0, tiled + 0.05, 0.045), 0, 0, 1, 1, trim);
  };
  side((t, y, o) => [-IW + t, y, -ID + o], IW * 2, F + 2.32);
  side((t, y, o) => [-IW + o, y, ID - t], ID * 2, F + 1.28);
  side((t, y, o) => [IW - o, y, -ID + t], ID * 2, F + 1.28);
  for (const s of [-1, 1]) {
    // Inside of the front wall.
    const a = s > 0 ? IW : -W + 0.8, c = s > 0 ? W - 0.8 : -IW;
    b.quad([a, F, ID - 0.02], [c, F, ID - 0.02], [c, TOP, ID - 0.02], [a, TOP, ID - 0.02], 0, 0, 1, 1, wall);
    b.quad([s * (DOOR + 0.17) + 0.17, F, ID - 0.02], [s * (DOOR + 0.17) - 0.17, F, ID - 0.02], [s * (DOOR + 0.17) - 0.17, 3.4, ID - 0.02], [s * (DOOR + 0.17) + 0.17, 3.4, ID - 0.02], 0, 0, 1, 1, trim);
    const x0 = s > 0 ? DOOR + 0.34 : -W + 0.8, x1 = s > 0 ? W - 0.8 : -DOOR - 0.34;
    b.quad([x1, F, ID - 0.02], [x0, F, ID - 0.02], [x0, KERB + 0.75, ID - 0.02], [x1, KERB + 0.75, ID - 0.02], 0, 0, 1, 1, tile);
  }
  b.quad([IW, KERB + 3.2, ID - 0.03], [-IW, KERB + 3.2, ID - 0.03], [-IW, TOP, ID - 0.03], [IW, TOP, ID - 0.03], 0, 0, 1, 1, wall);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 9; j++) {
    const x = -IW + (i * 2 * IW) / 12, z = -ID + (j * 2 * ID) / 9;
    b.quad([x, TOP, z], [x + IW / 6, TOP, z], [x + IW / 6, TOP, z + (2 * ID) / 9], [x, TOP, z + (2 * ID) / 9], 0, 0, 1, 1, times(CREAM, 0.42));
  }
  for (let k = 0; k < 5; k++) b.box(-IW + 1.3 + k * ((2 * IW - 2.6) / 4), TOP - 0.2, 0, 0.16, 0.2, ID * 2, times(WOOD, 0.8), { bottom: true, top: false });

  /* ---------------- counter ---------------- */
  for (let k = 0; k < 36; k++) {
    const w = (IW * 2) / 36, x = -IW + w * (k + 0.5);
    for (let r = 0; r < 4; r++) b.box(x, F + 0.1 + r * 0.225, CZ, w - 0.012, 0.213, 0.92, times(k % 6 === 0 ? CREAM : accent, 0.56 + ((k * 5 + r * 3) % 4) * 0.045), { top: false });
  }
  b.box(0, F, CZ, IW * 2, 0.1, 0.86, INK, { top: false });
  for (let k = 0; k < 14; k++) b.box(-IW + (IW * 2 * (k + 0.5)) / 14, F + 1.0, CZ, (IW * 2) / 14, 0.07, 1.06, times(CREAM, 0.86 + (k % 3) * 0.02), { bottom: true });
  light.box(0, F + 0.965, CZ + 0.5, IW * 2 - 0.1, 0.025, 0.03, glow(e.accent, 1.9), { bottom: true });
  // Glass case of plated food on the left, till and napkins on the right, condiments along the top.
  const top = F + 1.07;
  b.box(-4.5, top, CZ + 0.02, 4.4, 0.04, 0.72, STEEL);
  b.box(-4.5, top + 0.5, CZ - 0.05, 4.4, 0.025, 0.56, STEEL, { bottom: true });
  for (const x of [-6.68, -4.5, -2.32]) b.box(x, top, CZ + 0.02, 0.03, 0.5, 0.7, STEEL);
  light.box(-4.5, top + 0.47, CZ + 0.18, 4.2, 0.02, 0.05, glow("#ffe2ae", 2.4), { bottom: true });
  glass.quad([-6.7, top, CZ + 0.38], [-2.3, top, CZ + 0.38], [-2.3, top + 0.51, CZ + 0.24], [-6.7, top + 0.51, CZ + 0.24], 0, 0, 1, 1);
  e.menu.forEach((d, k) => food.push({ id: d.id, x: -6.32 + k * 0.73, y: top + 0.04, z: CZ + 0.06, ry: 0.4 + k, s: d.held === "cup" ? 1.7 : 1.75 }));
  b.box(2.9, top, CZ - 0.05, 0.46, 0.1, 0.4, INK);
  b.box(2.9, top + 0.1, CZ - 0.2, 0.42, 0.32, 0.04, INK);
  light.box(2.9, top + 0.13, CZ - 0.225, 0.36, 0.25, 0.01, glow(e.accent, 0.9));
  for (const x of [1.6, 4.6]) {
    b.box(x, top, CZ + 0.1, 0.16, 0.13, 0.12, STEEL);
    b.cyl(x + 0.2, top, CZ + 0.1, 0.032, 0.026, 0.17, 10, rgb("#b8321f"));
    b.cyl(x + 0.29, top, CZ + 0.14, 0.032, 0.026, 0.17, 10, rgb("#e6b02a"));
  }
  food.push({ id: e.menu[0].id, x: 0.95, y: top, z: CZ + 0.08, ry: 0.5, s: 1.25 }, { id: e.menu[4].id, x: 5.9, y: top, z: CZ + 0.02, ry: 0, s: 1.2 });

  /* ---------------- kitchen ---------------- */
  const kz = -ID + 0.42;
  for (let k = 0; k < 8; k++) {
    const x = -IW + (IW * 2 * (k + 0.5)) / 8, w = (IW * 2) / 8;
    b.box(x, F, kz, w - 0.02, 0.88, 0.74, k % 2 ? STEEL : times(STEEL, 0.9));
    b.box(x, F + 0.66, kz + 0.38, w * 0.62, 0.025, 0.03, INK);
    b.box(x, F + 0.88, kz, w, 0.04, 0.8, times(STEEL, 1.1));
  }
  // Range with a hot plate, pans, and a hood over it; oven mouth glowing beside it.
  for (const x of [-3.7, -2.9, -2.1]) {
    b.cyl(x, F + 0.92, kz, 0.22, 0.22, 0.03, 18, INK);
    light.box(x, F + 0.945, kz, 0.2, 0.012, 0.2, glow("#ff5a1e", 1.5));
    b.cyl(x, F + 0.96, kz, 0.17, 0.2, x < -3 ? 0.2 : 0.09, 18, DARKSTEEL);
    b.box(x + 0.32, F + 1.0, kz + 0.05, 0.28, 0.025, 0.035, INK);
  }
  b.box(-2.9, F + 1.72, kz + 0.06, 2.9, 0.34, 0.86, times(STEEL, 0.95), { bottom: true });
  b.box(-2.9, F + 2.06, kz - 0.06, 1.1, TOP - F - 2.06, 0.5, times(STEEL, 0.86));
  b.box(3.2, F + 0.92, kz, 1.7, 0.86, 0.76, times(tile, 0.8));
  light.box(3.2, F + 1.04, kz + 0.385, 0.95, 0.44, 0.02, glow("#ff7a24", 1.7));
  b.box(3.2, F + 1.0, kz + 0.39, 1.15, 0.05, 0.05, INK);
  b.box(3.2, F + 1.48, kz + 0.39, 1.15, 0.06, 0.05, INK);
  for (const x of [2.66, 3.74]) b.box(x, F + 1.0, kz + 0.39, 0.07, 0.52, 0.05, INK);
  // Shelves of plates, bowls and jars either side.
  for (const [x, w] of [[-6.1, 2.6], [0.55, 2.7], [6, 2.7]] as const) {
    b.box(x, F + 1.5, -ID + 0.2, w, 0.045, 0.36, WOOD, { bottom: true });
    for (let k = 0; k < 8; k++) {
      const px = x - w / 2 + 0.22 + k * ((w - 0.4) / 7);
      if (k % 3 === 0) for (let q = 0; q < 5; q++) b.cyl(px, F + 1.545 + q * 0.028, -ID + 0.2, 0.09, 0.125, 0.022, 14, q % 2 ? CREAM : times(CREAM, 0.9));
      else b.cyl(px, F + 1.545, -ID + 0.2, 0.065, 0.065, 0.2 + (k % 2) * 0.05, 12, [rgb("#a23a22"), rgb("#c98f2c"), rgb("#4f7a3c"), accent][k % 4]);
    }
  }
  // Menu boards hang in front of the wall: frames here, faces are separate signs.
  for (const s of [-1, 1]) b.box(s * 2.72, F + 2.46, CZ - 0.72, 5.24, 1.62, 0.06, INK, { bottom: true });

  /* ---------------- booths and tables ---------------- */
  for (const s of [-1, 1]) for (const z of [0.3, 3.25]) {
    const x = s * (IW - 0.76);
    b.box(x, F + 0.72, z, 1.46, 0.045, 0.78, times(WOOD, 1.1), { bottom: true });
    b.box(x, F + 0.735, z, 1.48, 0.02, 0.8, trim, { top: false });
    b.cyl(x, F, z, 0.24, 0.05, 0.05, 16, DARKSTEEL);
    b.cyl(x, F, z, 0.045, 0.045, 0.72, 10, DARKSTEEL);
    for (const q of [-1, 1]) {
      const bz = z + q * 0.98;
      b.box(x, F, bz, 1.46, 0.4, 0.5, times(trim, 0.6));
      b.box(x, F + 0.4, bz - q * 0.02, 1.46, 0.1, 0.54, seat);
      // Buttoned back, in channels.
      for (let k = 0; k < 6; k++) b.box(x - 0.61 + k * 0.243, F + 0.5, bz + q * 0.22, 0.232, 0.62, 0.13, times(seat, 0.86 + (k % 2) * 0.12));
      b.box(x, F + 1.12, bz + q * 0.22, 1.48, 0.05, 0.17, trim);
    }
    const pick = (k: number): Eatery["menu"][number] => e.menu[(k * 2 + (s > 0 ? 1 : 0) + (z > 2 ? 1 : 0)) % e.menu.length];
    food.push({ id: pick(0).id, x: x + s * 0.06, y: F + 0.766, z: z - 0.2, ry: 0.4, s: 1.12 }, { id: pick(1).id, x: x + s * 0.06, y: F + 0.766, z: z + 0.2, ry: 2.8, s: 1.12 }, { id: e.menu[5].id, x: x + s * 0.42, y: F + 0.766, z: z - 0.05, ry: 1, s: 1 });
    b.box(x + s * 0.62, F + 0.765, z, 0.1, 0.12, 0.09, STEEL);
    // Pendant over each table.
    b.box(x, F + 2.4, z, 0.02, TOP - F - 2.4, 0.02, INK);
    b.cyl(x, F + 2.05, z, 0.27, 0.07, 0.3, 20, accent, false);
    b.cyl(x, F + 2.35, z, 0.07, 0.03, 0.08, 12, INK);
    light.box(x, F + 2.05, z, 0.2, 0.08, 0.2, glow("#ffdf9e", 3));
  }
  // Stools at both ends of the counter; the middle is left clear for ordering.
  for (const x of [-6.6, -5.4, -4.2, 4.2, 5.4, 6.6]) {
    b.cyl(x, F, CZ + 1.02, 0.2, 0.18, 0.03, 18, DARKSTEEL);
    b.cyl(x, F, CZ + 1.02, 0.035, 0.035, 0.68, 10, STEEL);
    b.cyl(x, F + 0.66, CZ + 1.02, 0.19, 0.2, 0.1, 20, seat);
    b.cyl(x, F + 0.63, CZ + 1.02, 0.205, 0.205, 0.035, 20, STEEL, false);
  }
  // Ceiling lights over the aisle.
  for (const x of [-2.6, 2.6]) for (const z of [-0.4, 2.8]) {
    b.cyl(x, TOP - 0.24, z, 0.34, 0.34, 0.1, 20, INK);
    light.box(x, TOP - 0.27, z, 0.42, 0.04, 0.42, glow("#ffe6b8", 2.5), { bottom: true });
  }
  // A plant in each front corner.
  for (const s of [-1, 1]) {
    b.cyl(s * 2.75, F, ID - 0.42, 0.17, 0.23, 0.42, 14, trim);
    for (let k = 0; k < 12; k++) {
      const a = k * 2.4, l = 0.45 + (k % 4) * 0.13, x = s * 2.75, y = F + 0.42, z = ID - 0.42;
      b.quad([x - Math.cos(a) * 0.05, y, z + Math.sin(a) * 0.05], [x + Math.cos(a) * 0.05, y, z - Math.sin(a) * 0.05], [x + Math.sin(a) * l * 0.42 + Math.cos(a) * 0.09, y + l * 1.25, z + Math.cos(a) * l * 0.42 - Math.sin(a) * 0.09], [x + Math.sin(a) * l * 0.42 - Math.cos(a) * 0.09, y + l * 1.25, z + Math.cos(a) * l * 0.42 + Math.sin(a) * 0.09], 0, 0, 1, 1, times(rgb("#3f7a35"), 0.75 + (k % 3) * 0.2));
    }
  }
}

export interface Eateries {
  /** Hide the furnishings of restaurants nobody is near. */
  update(x: number, z: number): void;
}

export function buildEateries(parent: THREE.Object3D, city: Builder, plank: (x0: number, z0: number, x1: number, z1: number) => void, solidPost: (x: number, z: number, r: number) => void): Eateries {
  const outMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.03, side: THREE.DoubleSide });
  const flat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xc6dada, roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const treat = dishMaterial();
  const wide = new THREE.PlaneGeometry(EATERY.w - 0.06, 1.62), menu = new THREE.PlaneGeometry(5.1, 1.48), sheet = new THREE.PlaneGeometry(1.05, 1.4);
  const rooms: Array<{ x: number; z: number; node: THREE.Object3D; food: THREE.Object3D }> = [];
  plank(DECK.x0, DECK.z0, DECK.x1, DECK.z1);

  for (const v of VENUES) {
    const e = EATERIES[v.id];
    if (!e) continue;
    const out = new GeoBucket(), inside = new GeoBucket(), light = new GeoBucket(), glass = new GeoBucket();
    const dishes: Parameters<typeof room>[4] = [];
    shell(e, out, light, glass);
    room(e, inside, light, glass, dishes);
    const kinds = new Map(e.menu.map((d) => [d.id, plainDish(d.id)]));
    const plates = mergeGeometries(dishes.map((d) => {
      const m = new THREE.Matrix4().makeRotationY(d.ry).scale(new THREE.Vector3(d.s, d.s, d.s)).setPosition(d.x, d.y, d.z);
      return bake((kinds.get(d.id) as THREE.BufferGeometry).clone().applyMatrix4(m), 1.12);
    })) as THREE.BufferGeometry;

    const g = new THREE.Group(), inner = new THREE.Group();
    g.name = v.id;
    g.position.set(v.x, 0, v.z);
    g.rotation.y = v.turn ? Math.PI / 2 : 0;
    const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, ry = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      to.add(m);
      return m;
    };
    const body = add(g, out.build(), outMat);
    body.castShadow = body.receiveShadow = true;
    add(g, light.build(), flat);
    add(g, wide, sign(v, e), 0, KERB + 4.36, D + 0.33);
    // The house speciality, larger than life, on the roof.
    const hero = dishGeometry(e.mascot), box = hero.boundingBox as THREE.Box3, stand = add(g, hero, treat, 0, TOP + 1.47, 1.6, 0.35);
    const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    stand.scale.setScalar(4 / span);
    if (e.mascot === "margherita") {
      // A pizza is no use lying down where nobody can see it.
      stand.rotation.set(1.18, 0, 0, "YXZ");
      stand.position.y += 1.85;
      stand.position.z -= 0.35;
    } else if (box.max.y - box.min.y < span * 0.7) {
      // Low plates are propped up at the back, so the street can see what's on them.
      stand.rotation.set(0.62, 0, 0, "YXZ");
      stand.position.y += 1.25;
    }
    stand.castShadow = true;
    add(inner, bake(inside.build()), flat);
    const food = add(inner, plates, flat);
    add(inner, glass.build(), glassMat).renderOrder = 3;
    for (const k of [0, 1] as const) add(inner, menu, board(e, k), (k ? 1 : -1) * 2.72, F + 3.27, CZ - 0.685);
    const posters = [poster(v, e, 0), poster(v, e, 1)];
    for (const s of [-1, 1]) for (const [k, z] of [[0, 0.3], [1, 3.25]] as const) add(inner, sheet, posters[(k + (s > 0 ? 1 : 0)) % 2], s * (IW - 0.03), F + 2.25, z, -s * (Math.PI / 2));
    g.add(inner);
    g.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    parent.add(g);
    rooms.push({ x: v.x, z: v.z, node: inner, food });

    /* ---------------- what you bump into ---------------- */
    const solid = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void => {
      const [ax, az] = venueWorld(v, x0, z0), [bx, bz] = venueWorld(v, x1, z1);
      city.colliders.push({ minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz), minY: y0, maxY: y1 });
    };
    const high = TOP + 0.8;
    solid(-W, W, -D, -D + WALL, 0, high);
    solid(-W, -W + WALL, -D, D, 0, high);
    solid(W - WALL, W, -D, D, 0, high);
    solid(-W, -DOOR, D - WALL, D, 0, high);
    solid(DOOR, W, D - WALL, D, 0, high);
    solid(-W, W, D - WALL, D, KERB + 3.2, high);
    solid(-W, W, -D, D, TOP, TOP + 0.4);
    solid(-IW, IW, CZ - 0.5, CZ + 0.5, 0, F + 1.08);
    for (const s of [-1, 1]) {
      const a = s * (IW - 1.5), b = s * IW;
      solid(Math.min(a, b), Math.max(a, b), -0.98, 4.54, 0, F + 1.1);
      solid(s * 2.75 - 0.66, s * 2.75 + 0.66, D, D + 0.68, 0, KERB + 0.7);
      for (const x of [4.2, 5.4, 6.6]) solid(s * x - 0.17, s * x + 0.17, CZ + 0.85, CZ + 1.19, 0, F + 0.75);
    }
    for (const x of [-1.05, 1.05]) solidPost(...venueWorld(v, x, D + 1.95), 0.16);
  }

  return {
    update(x, z) {
      for (const r of rooms) {
        const d = Math.max(Math.abs(r.x - x), Math.abs(r.z - z));
        r.node.visible = d < 120;
        r.food.visible = d < 55;
      }
    },
  };
}

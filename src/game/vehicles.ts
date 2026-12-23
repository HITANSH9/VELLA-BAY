import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { rgb, type RGB } from "./geo";

/**
 * Original vehicles. Bodies are sculpted from a side profile with real wheel
 * arches; wheels are separate so the fronts steer and all four roll. Pristine
 * cars are drawn instanced; the player's car and dented ones get their own mesh.
 */

export type CarType = "sedan" | "sports" | "suv" | "hatch" | "pickup" | "taxi" | "van";

export interface CarSpec {
  type: CarType;
  name: string;
  length: number;
  width: number;
  height: number;
  wheelBase: number;
  wheelR: number;
  /** m/s */
  maxSpeed: number;
  /** m/s² */
  accel: number;
  brake: number;
  /** Full lock of the front wheels, radians. */
  steer: number;
  /** Cornering grip multiplier. */
  grip: number;
  /** Relative mass, used in collisions. */
  mass: number;
}

export const CAR_SPECS: Record<CarType, CarSpec> = {
  sedan: { type: "sedan", name: "Marlow 400", length: 4.72, width: 1.86, height: 1.45, wheelBase: 2.82, wheelR: 0.34, maxSpeed: 36, accel: 5.6, brake: 13, steer: 0.61, grip: 1, mass: 1 },
  sports: { type: "sports", name: "Kestrel GT", length: 4.5, width: 1.94, height: 1.24, wheelBase: 2.66, wheelR: 0.35, maxSpeed: 47, accel: 8.4, brake: 16, steer: 0.61, grip: 1.14, mass: 0.95 },
  suv: { type: "suv", name: "Terra Ridge", length: 4.86, width: 1.99, height: 1.8, wheelBase: 2.92, wheelR: 0.4, maxSpeed: 34, accel: 5, brake: 12.5, steer: 0.6, grip: 0.92, mass: 1.35 },
  hatch: { type: "hatch", name: "Harbor 3", length: 4.06, width: 1.79, height: 1.5, wheelBase: 2.56, wheelR: 0.33, maxSpeed: 33, accel: 5.2, brake: 13, steer: 0.64, grip: 1, mass: 0.85 },
  pickup: { type: "pickup", name: "Ramble 4x4", length: 5.42, width: 2.01, height: 1.82, wheelBase: 3.36, wheelR: 0.42, maxSpeed: 34, accel: 4.9, brake: 12, steer: 0.6, grip: 0.9, mass: 1.4 },
  taxi: { type: "taxi", name: "Marlow Cab", length: 4.72, width: 1.86, height: 1.6, wheelBase: 2.82, wheelR: 0.34, maxSpeed: 35, accel: 5.4, brake: 13, steer: 0.62, grip: 1, mass: 1.05 },
  van: { type: "van", name: "Porter Box", length: 5.24, width: 2.02, height: 2.16, wheelBase: 3.24, wheelR: 0.37, maxSpeed: 31, accel: 4.4, brake: 12, steer: 0.62, grip: 0.86, mass: 1.5 },
};

const TRAFFIC: readonly CarType[] = ["sedan", "sedan", "sedan", "suv", "suv", "hatch", "hatch", "pickup", "taxi", "taxi", "van", "sports"];
const PAINTS = ["#e9e6df", "#c9ccce", "#8f969b", "#23272b", "#111416", "#7c1d1d", "#b32a20", "#1c3f63", "#23607a", "#d8a22e", "#55683f", "#5e3550", "#c9b592", "#2f5148", "#d96a2b"];

export function randomCar(rnd: () => number): { type: CarType; color: string } {
  const type = TRAFFIC[Math.floor(rnd() * TRAFFIC.length)];
  const color = type === "taxi" ? "#f0b21f" : type === "van" && rnd() < 0.6 ? "#eceae4" : PAINTS[Math.floor(rnd() * PAINTS.length)];
  return { type, color };
}

/* ------------------------------------------------------------------ */
/*  Body shapes                                                        */
/* ------------------------------------------------------------------ */

/** Key points of the side view: heights in metres, z positions with the nose at +z. */
interface Shell {
  gc: number;
  nose: number;
  hood: number;
  belt: number;
  deck: number;
  cowl: number;
  roofF: number;
  roofR: number;
  cabR: number;
  roof: number;
  beltW: number;
  roofW: number;
}

const SEDAN: Shell = { gc: 0.19, nose: 0.72, hood: 0.94, belt: 0.93, deck: 0.98, cowl: 0.86, roofF: 0.16, roofR: -0.96, cabR: -1.62, roof: 1.44, beltW: 0.88, roofW: 0.7 };
const SHELLS: Record<CarType, Shell> = {
  sedan: SEDAN,
  taxi: SEDAN,
  sports: { gc: 0.13, nose: 0.6, hood: 0.8, belt: 0.81, deck: 0.87, cowl: 0.68, roofF: 0, roofR: -0.68, cabR: -1.68, roof: 1.22, beltW: 0.86, roofW: 0.64 },
  suv: { gc: 0.27, nose: 0.92, hood: 1.1, belt: 1.1, deck: 1.14, cowl: 1, roofF: 0.44, roofR: -1.94, cabR: -2.24, roof: 1.78, beltW: 0.9, roofW: 0.76 },
  hatch: { gc: 0.19, nose: 0.76, hood: 0.96, belt: 0.95, deck: 0.98, cowl: 0.86, roofF: 0.26, roofR: -1.4, cabR: -1.86, roof: 1.48, beltW: 0.88, roofW: 0.72 },
  pickup: { gc: 0.32, nose: 0.98, hood: 1.13, belt: 1.13, deck: 1.13, cowl: 1.06, roofF: 0.54, roofR: -0.36, cabR: -0.56, roof: 1.8, beltW: 0.9, roofW: 0.76 },
  van: { gc: 0.24, nose: 0.98, hood: 1.18, belt: 1.16, deck: 1.18, cowl: 1.84, roofF: 1.2, roofR: -2.46, cabR: -2.56, roof: 2.12, beltW: 0.95, roofW: 0.86 },
};

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function deform(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setX(i, fn(p.getX(i), p.getY(i), p.getZ(i)));
  return g;
}

/** Extrude a (z, y) outline across the car's width, centred on x = 0. */
function across(shape: THREE.Shape, width: number, bevel: number, fine = 0): THREE.BufferGeometry {
  const depth = Math.max(0.005, width - bevel * 2);
  let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 3, curveSegments: 12, steps: 1,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  if (g.index) g = g.toNonIndexed();
  if (fine > 0) g = new TessellateModifier(fine, 5).modify(g);
  g.deleteAttribute("uv");
  return g;
}

interface CarGeo {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  detail: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
}

const DARK = rgb("#121416"), CHROME = rgb("#c3c8ca"), PLATE = rgb("#dedbd0");
const LAMP: RGB = [2.3, 2.25, 2.1];

function buildCar(type: CarType): CarGeo {
  const s = CAR_SPECS[type], b = SHELLS[type];
  const L = s.length, W = s.width, f = L / 2, r = -f, hw = W / 2, ar = s.wheelR + 0.042;
  const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], detail: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [];

  /* ---------- the flank: one smooth surface everything on the side sits on ---------- */
  const axle = s.wheelBase / 2, archEnd = axle + ar;
  const plan = (z: number): number => 1 - 0.1 * smooth(archEnd - 0.05, f, Math.abs(z)) ** 1.5;
  /** Half width of the body at a height and station; never narrower than the tyres beside the wheels. */
  const half = (y: number, z: number): number => {
    const v = y < 0.58 ? (0.58 - y) / 0.4 : (y - 0.58) / Math.max(0.2, b.belt - 0.58);
    return hw * plan(z) * (1 - (y < 0.58 ? 0.022 : 0.05) * Math.min(1.4, v * v));
  };
  const flank = (x: number, y: number, z: number): number => (x * half(y, z)) / hw;
  /** Nose and tail bow outwards in plan instead of ending flat. */
  const bow = (x: number, z: number): number => z - Math.sign(z) * 0.1 * (x / hw) ** 2 * smooth(f - 0.8, f, Math.abs(z));
  const taper = (y: number): number => 1 + (b.roofW / b.beltW - 1) * Math.max(0, Math.min(1.05, (y - b.belt) / (b.roof - b.belt)));
  const cabin = (x: number, y: number, z: number): number => x * taper(y) * (1 - 0.05 * smooth(b.cowl - 0.5, b.cowl, z));

  /* ---------- lower body, lofted along z with real wheel openings ---------- */
  const archTop = s.wheelR + ar;
  const crown = (z: number): number => {
    if (z >= b.cowl) return b.hood - (b.hood - b.nose) * ((z - b.cowl) / (f - b.cowl)) ** 2.2;
    return z <= b.cabR ? b.deck : b.deck + ((b.hood - b.deck) * (z - b.cabR)) / (b.cowl - b.cabR);
  };
  /** Bottom edge of the panel: the arch over a wheel, the sill elsewhere. */
  const sill = (z: number): number => {
    const d = Math.abs(Math.abs(z) - axle);
    return d < ar ? s.wheelR + Math.sqrt(ar * ar - d * d) : b.gc + (z < 0 ? 0.1 : 0.03) * smooth(archEnd, f, Math.abs(z));
  };
  const SIDE = 6, CURVE = 4, TOP = 4, row = SIDE + CURVE + TOP + 1;
  const loft: number[] = [], liner: number[] = [];
  type P3 = [number, number, number];
  const tri = (out: number[], p: P3, q: P3, t: P3): void => void out.push(...p, ...q, ...t);
  /** One cross-section from the sill over the shoulder to the centreline. */
  const section = (z: number, low: number): P3[] => {
    const gap = f - Math.abs(z), q = gap < 0.14 ? 1 - Math.sqrt(Math.max(0, 1 - ((0.14 - gap) / 0.14) ** 2)) : 0;
    const mid = crown(z) - q * 0.1, over = archTop + 0.085 - 0.42 * (Math.abs(z) - axle) ** 2;
    const edge = Math.max(mid - 0.018, Math.min(over, mid + 0.09));
    const rs = 0.075, y0 = Math.min(low + q * 0.05, edge - rs - 0.005), pts: P3[] = [];
    const w = (y: number): number => half(y, z) - q * 0.12;
    for (let i = 0; i <= SIDE; i++) {
      const y = y0 + ((edge - rs - y0) * i) / SIDE;
      pts.push([w(y), y, z]);
    }
    const ws = w(edge - rs);
    for (let i = 1; i <= CURVE; i++) {
      const t = (i / CURVE) * Math.PI * 0.5;
      pts.push([ws - rs * (1 - Math.cos(t)), edge - rs + rs * Math.sin(t), z]);
    }
    const wt = ws - rs;
    for (let i = 1; i <= TOP; i++) {
      const u = 1 - i / TOP;
      pts.push([wt * u, mid + (edge - mid) * u ** 3, z]);
    }
    return pts.map(([x, y, k]) => [x, y, bow(x, k)]);
  };
  const stations: Array<[number, number]> = [];
  const run = (z0: number, z1: number, n: number): void => {
    for (let i = 0; i <= n; i++) {
      const z = z0 + ((z1 - z0) * i) / n;
      stations.push([z, sill(z)]);
    }
  };
  const arch = (c: number): void => {
    const e = b.gc + 0.001;
    stations.push([c - ar, e]);
    for (let i = 0; i <= 14; i++) {
      const t = Math.PI * (1 - i / 14);
      stations.push([c + Math.cos(t) * ar, s.wheelR + Math.sin(t) * ar]);
    }
    stations.push([c + ar, e]);
  };
  const cap = [0, 0.012, 0.045, 0.09, 0.14];
  for (const d of cap) stations.push([r + d, sill(r + d)]);
  run(r + 0.2, -archEnd - 0.01, 3);
  arch(-axle);
  run(-axle + ar + 0.02, axle - ar - 0.02, 12);
  arch(axle);
  run(archEnd + 0.01, f - 0.2, 3);
  for (const d of [...cap].reverse()) stations.push([f - d, sill(f - d)]);
  const rows = stations.map(([z, low]) => section(z, low)), inner = W * 0.26;
  const flip = (p: P3): P3 => [-p[0], p[1], p[2]];
  for (let i = 0; i + 1 < rows.length; i++) {
    const A = rows[i], C = rows[i + 1];
    for (let k = 0; k + 1 < row; k++) {
      tri(loft, A[k], A[k + 1], C[k]);
      tri(loft, A[k + 1], C[k + 1], C[k]);
      tri(loft, flip(A[k]), flip(C[k]), flip(A[k + 1]));
      tri(loft, flip(A[k + 1]), flip(C[k]), flip(C[k + 1]));
    }
    // Dark wheel-well and underside, running in from the panel's edge.
    const a0 = A[0], c0 = C[0], a1: P3 = [inner, a0[1], a0[2]], c1: P3 = [inner, c0[1], c0[2]];
    tri(liner, a0, c0, a1);
    tri(liner, c0, c1, a1);
    tri(liner, flip(a0), flip(a1), flip(c0));
    tri(liner, flip(c0), flip(a1), flip(c1));
    const a2: P3 = [inner, b.gc, a0[2]], c2: P3 = [inner, b.gc, c0[2]];
    tri(liner, a1, c1, a2);
    tri(liner, c1, c2, a2);
    tri(liner, flip(a1), flip(a2), flip(c1));
    tri(liner, flip(c1), flip(a2), flip(c2));
  }
  for (const [end, sign] of [[rows[0], -1], [rows[rows.length - 1], 1]] as const) {
    for (let k = 0; k + 1 < row; k++) {
      const p = end[k], q = end[k + 1], p0: P3 = [0, p[1], bow(0, p[2])], q0: P3 = [0, q[1], bow(0, q[2])];
      const m0 = flip(p), m1 = flip(q);
      if (sign > 0) {
        tri(loft, p, q, p0); tri(loft, q, q0, p0); tri(loft, m0, p0, m1); tri(loft, m1, p0, q0);
      } else {
        tri(loft, p, p0, q); tri(loft, q, p0, q0); tri(loft, m0, m1, p0); tri(loft, m1, q0, p0);
      }
    }
  }
  const mesh = (v: number[]): THREE.BufferGeometry => new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  paint.push(mesh(loft));

  /* ---------- greenhouse ---------- */
  const cw = hw * b.beltW;
  const cab = (grow: number, under = 0): THREE.Shape => {
    const c = new THREE.Shape(), y0 = b.belt - 0.05, top = b.roof - 0.03 + grow - under;
    c.moveTo(b.cowl + grow, y0);
    c.quadraticCurveTo((b.cowl + b.roofF) / 2 + 0.05 + grow, (b.belt + b.roof) / 2 + 0.05, b.roofF + grow * 0.5, top);
    c.quadraticCurveTo((b.roofF + b.roofR) / 2, top + 0.06 - under, b.roofR - grow * 0.5, top);
    c.quadraticCurveTo((b.cabR + b.roofR) / 2 - 0.04 - grow, (b.belt + b.roof) / 2 + 0.05, b.cabR - grow, y0);
    c.closePath();
    return c;
  };
  glass.push(deform(across(cab(0, 0.055), cw * 2 - 0.02, 0.03, 0.6), cabin));

  // Painted side frame with real window openings; the glass shows through.
  const frame = cab(0.012);
  const B = type === "van" ? b.roofF - 0.55 : type === "pickup" ? -0.02 : (b.roofF + b.roofR) / 2 + 0.06;
  const lo = b.belt + 0.04, hi = b.roof - 0.085;
  const hole = (pts: Array<[number, number]>): void => {
    const h = new THREE.Path();
    pts.forEach(([z, y], i) => (i ? h.lineTo(z, y) : h.moveTo(z, y)));
    h.closePath();
    frame.holes.push(h);
  };
  const slope = (b.cowl - b.roofF) / (b.roof - b.belt);
  hole([[b.cowl - 0.16 - slope * 0.06, lo], [B + 0.045, lo], [B + 0.045, hi], [b.cowl - 0.12 - slope * (hi - b.belt), hi]]);
  if (type !== "van") {
    const rs = (b.roofR - b.cabR) / (b.roof - b.belt);
    const c0 = b.cabR + (type === "sports" ? 0.42 : type === "pickup" ? 0.12 : 0.24);
    if (B - 0.045 - (c0 + rs * 0.06) > 0.22) hole([[B - 0.045, lo], [c0 + rs * 0.06, lo], [c0 + rs * (hi - b.belt) - 0.02, hi], [B - 0.045, hi]]);
  }
  for (const side of [-1, 1]) {
    const g = across(frame, 0.04, 0);
    g.translate(side * (cw - 0.004), 0, 0);
    paint.push(deform(g, cabin));
  }
  const lid = new THREE.Shape(), ry = b.roof - 0.03;
  lid.moveTo(b.roofF + 0.05, ry - 0.03);
  lid.quadraticCurveTo((b.roofF + b.roofR) / 2, ry + 0.085, b.roofR - 0.05, ry - 0.03);
  lid.lineTo(b.roofR - 0.03, ry - 0.06);
  lid.quadraticCurveTo((b.roofF + b.roofR) / 2, ry + 0.02, b.roofF + 0.03, ry - 0.06);
  paint.push(across(lid, hw * b.roofW * 2 + 0.03, 0.02));

  /* ---------- details ---------- */
  const add = (list: THREE.BufferGeometry[], g0: THREE.BufferGeometry, col: RGB | null, x: number, y: number, z: number, rx = 0, rz = 0, ryaw = 0, skin = false): void => {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ryaw, rz)), new THREE.Vector3(1, 1, 1)));
    g.deleteAttribute("uv");
    if (skin) deform(g, flank);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, bow(pos.getX(i), pos.getZ(i)));
    if (col) {
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    }
    list.push(g);
  };
  const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
  const soft = (w: number, h: number, d: number, q = 0.03): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 2, Math.min(q, w * 0.45, h * 0.45, d * 0.45));

  const wells = mesh(liner);
  wells.computeVertexNormals();
  add(detail, wells, rgb("#0c0d0e"), 0, 0, 0);
  add(detail, box(W * 0.53, b.nose - 0.1 - b.gc, L * 0.84), DARK, 0, (b.nose - 0.06 + b.gc) / 2, 0);
  const ny = b.nose - 0.14;
  add(detail, soft(W * 0.46, 0.15, 0.06), DARK, 0, ny, f - 0.005);
  for (let k = 0; k < 3; k++) add(detail, box(W * 0.44, 0.014, 0.02), CHROME, 0, ny - 0.05 + k * 0.05, f + 0.028);
  add(detail, soft(W * 0.74, 0.13, 0.12), DARK, 0, b.gc + 0.13, f - 0.035);
  add(detail, soft(W * 0.8, 0.14, 0.12), DARK, 0, b.gc + 0.14, r + 0.04);
  add(detail, box(0.5, 0.115, 0.02), PLATE, 0, b.gc + 0.21, f + 0.02);
  add(detail, box(0.5, 0.115, 0.02), PLATE, 0, type === "pickup" || type === "van" ? 0.56 : b.deck - 0.3, r - 0.008);
  for (const x of [-1, 1]) {
    add(detail, soft(W * 0.19, 0.125, 0.14), DARK, x * W * 0.325, ny - 0.005, f - 0.076, 0, 0, x * 0.12);
    add(detail, soft(W * 0.155, 0.085, 0.14), LAMP, x * W * 0.325, ny - 0.003, f - 0.064, 0, 0, x * 0.12);
    add(detail, soft(0.13, 0.05, 0.05), LAMP, x * W * 0.33, b.gc + 0.17, f - 0.012);
    add(tail, soft(W * 0.2, type === "suv" || type === "van" ? 0.26 : 0.12, 0.09), null, x * W * 0.335, b.deck - (type === "suv" || type === "van" ? 0.22 : 0.17), r + 0.03, 0, 0, x * -0.12);
    // Mirrors, handles, door gaps, sills.
    add(paint, soft(0.2, 0.13, 0.1, 0.04), null, x * (cw + 0.11), b.belt + 0.08, b.cowl - 0.34);
    add(detail, box(0.015, 0.09, 0.14), rgb("#6e7a80"), x * (cw + 0.11), b.belt + 0.08, b.cowl - 0.395, 0, 0, Math.PI / 2);
    const doors = type === "van" ? [b.cowl - 0.42, B - 0.02] : type === "pickup" ? [b.cowl - 0.12, b.cabR + 0.12] : type === "sports" ? [b.cowl - 0.12, B] : [b.cowl - 0.12, B, Math.max(b.cabR + 0.42, B - 0.98)];
    for (const z of doors) for (let k = 0; k < 8; k++) {
      const h = (b.belt - b.gc - 0.16) / 8, y = b.gc + 0.13 + (k + 0.5) * h;
      if (y - h / 2 > sill(z) + 0.03) add(detail, box(0.012, h + 0.004, 0.012), DARK, x * (hw + 0.001), y, z, 0, 0, 0, true);
    }
    for (const z of [B + 0.14, type === "sports" || type === "van" || type === "pickup" ? 99 : B - 0.8]) if (z < 50) add(detail, soft(0.03, 0.028, 0.17, 0.012), CHROME, x * (hw + 0.004), b.belt - 0.13, z, 0, 0, 0, true);
    add(detail, box(0.03, 0.07, s.wheelBase - ar * 2 - 0.06), DARK, x * (hw - 0.004), b.gc + 0.055, 0, 0, 0, 0, true);
  }
  for (const x of type === "sports" ? [-0.52, -0.42, 0.42, 0.52] : [0.52]) add(detail, new THREE.CylinderGeometry(0.038, 0.038, 0.16, 10), CHROME, x, b.gc + 0.07, r + 0.02, Math.PI / 2);

  if (type === "sports") {
    add(paint, soft(W * 0.82, 0.035, 0.3, 0.015), null, 0, b.deck + 0.21, r + 0.22, -0.09);
    for (const x of [-1, 1]) {
      add(detail, box(0.03, 0.2, 0.16), DARK, x * W * 0.3, b.deck + 0.1, r + 0.24);
      add(detail, soft(0.05, 0.16, 0.34), DARK, x * (hw + 0.002), 0.52, -0.62, 0, 0, 0, true);
    }
    add(detail, box(W * 0.84, 0.025, 0.3), DARK, 0, b.gc + 0.03, f - 0.1);
    add(tail, box(W * 0.46, 0.028, 0.03), null, 0, b.deck - 0.15, r + 0.01);
    for (const x of [-0.3, 0.3]) add(detail, box(0.2, 0.014, 0.42), DARK, x, b.hood - 0.012, 1.22, 0.075);
  }
  if (type === "suv") for (const x of [-1, 1]) add(detail, soft(0.05, 0.05, 1.9, 0.02), CHROME, x * hw * b.roofW * 0.88, b.roof + 0.07, (b.roofF + b.roofR) / 2);
  if (type === "pickup") {
    const z0 = r + 0.12, z1 = b.cabR - 0.08;
    add(detail, box(W * 0.76, 0.02, z1 - z0), rgb("#1c1e20"), 0, b.deck + 0.008, (z0 + z1) / 2);
    for (let k = 0; k < 6; k++) add(detail, box(W * 0.74, 0.012, 0.05), rgb("#303436"), 0, b.deck + 0.02, z0 + ((k + 0.5) * (z1 - z0)) / 6);
    for (const x of [-1, 1]) add(paint, soft(0.13, 0.09, z1 - z0 + 0.2, 0.03), null, x * hw * 0.84, b.deck + 0.04, (z0 + z1) / 2);
    add(paint, soft(W * 0.72, 0.09, 0.1, 0.03), null, 0, b.deck + 0.04, z0 - 0.02);
  }
  if (type === "taxi") {
    add(detail, soft(0.62, 0.2, 0.2, 0.05), rgb("#f6efdc"), 0, b.roof + 0.12, -0.36);
    add(detail, box(0.44, 0.09, 0.204), DARK, 0, b.roof + 0.12, -0.36);
    for (const x of [-1, 1]) for (let k = 0; k < 22; k++) for (const q of [0, 1]) if ((k + q) % 2) add(detail, box(0.012, 0.055, 0.098), DARK, x * (hw + 0.002), 0.66 + q * 0.055, 1.02 - k * 0.098, 0, 0, 0, true);
  }
  if (type === "van") {
    for (const x of [-1, 1]) add(detail, box(0.014, 0.03, 2.9), rgb("#8b9194"), x * (hw + 0.002), 0.9, -0.9, 0, 0, 0, true);
    add(detail, box(0.012, 1.5, 0.012), DARK, 0, 1.3, r + 0.005);
  }

  const crease = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const plain = list.map((g) => {
      const q = new THREE.BufferGeometry();
      q.setAttribute("position", g.attributes.position);
      return q;
    });
    return toCreasedNormals(mergeGeometries(plain, false), 0.62);
  };
  const out: CarGeo = { body: crease(paint), glass: crease(glass), detail: mergeGeometries(detail, false), tail: mergeGeometries(tail, false) };
  for (const g of Object.values(out)) (g as THREE.BufferGeometry).computeBoundingSphere();
  return out;
}

/** Unit wheel (radius 1, width 1) on the X axis; both faces carry the rim. */
function buildWheel(fine: boolean): THREE.BufferGeometry {
  const seg = fine ? 28 : 12;
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g0: THREE.BufferGeometry, c: RGB): void => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    g.deleteAttribute("uv");
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set(c, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    parts.push(g);
  };
  const profile = [[0.64, -0.46], [0.88, -0.5], [0.97, -0.4], [1, -0.24], [1, 0.24], [0.97, 0.4], [0.88, 0.5], [0.64, 0.46]].map(([x, y]) => new THREE.Vector2(x, y));
  paint(new THREE.LatheGeometry(profile, seg).rotateZ(Math.PI / 2), rgb("#1b1c1e"));
  paint(new THREE.CylinderGeometry(0.65, 0.65, 0.62, seg).rotateZ(Math.PI / 2), rgb("#2b2f32"));
  if (fine) {
    const alloy = rgb("#c2c7ca");
    for (const side of [-1, 1]) {
      paint(new THREE.TorusGeometry(0.62, 0.045, 6, seg).rotateY(Math.PI / 2).translate(side * 0.42, 0, 0), alloy);
      for (let k = 0; k < 5; k++) {
        const g = new THREE.BoxGeometry(0.08, 0.56, 0.17).translate(0, 0.32, 0).rotateX((k / 5) * Math.PI * 2);
        paint(g.translate(side * 0.38, 0, 0), alloy);
      }
      paint(new THREE.CylinderGeometry(0.14, 0.16, 0.12, 12).rotateZ(Math.PI / 2).translate(side * 0.4, 0, 0), rgb("#8e9498"));
    }
  }
  return mergeGeometries(parts, false);
}

/* ------------------------------------------------------------------ */
/*  Vehicle state                                                      */
/* ------------------------------------------------------------------ */

export class Vehicle {
  readonly spec: CarSpec;
  readonly name: string;
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** World velocity; `speed` is its component along the nose. */
  vx = 0;
  vz = 0;
  speed = 0;
  yawRate = 0;
  /** Smoothed steering-wheel input, −1 left … 1 right. */
  steerInput = 0;
  /** Actual angle of the front wheels in radians, positive = left. This is what turns the car. */
  steerAngle = 0;
  spin = 0;
  braking = false;
  role: "player" | "parked" | "traffic" = "parked";
  health = 100;
  /** Seconds until a burning car goes up; 0 while it is not on fire. */
  burning = 0;
  /** Burnt out: nobody is driving this again. */
  wrecked = false;
  /** Seconds since it burnt out. */
  wreckAge = 0;
  /** The player is to blame for the fire. */
  blamed = false;
  /** Knocked-loose traffic, cleaned up once far away. */
  transient = false;
  /** Own meshes, present once the car is driven or dented. */
  own: { group: THREE.Group; body: THREE.Mesh; tail: THREE.MeshBasicMaterial } | null = null;
  private crushed: Float32Array | null = null;

  constructor(readonly type: CarType, readonly color: string, name?: string) {
    this.spec = CAR_SPECS[type];
    this.name = name ?? this.spec.name;
  }

  place(x: number, z: number, yaw: number, y: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.pitch = this.roll = this.vx = this.vz = this.speed = this.yawRate = this.steerAngle = this.steerInput = 0;
  }

  /**
   * Crumple the bodywork around a local point (x left, y up, z forward).
   * `dx, dz` point into the car.
   */
  dent(lx: number, ly: number, lz: number, dx: number, dz: number, radius: number, depth: number): void {
    if (!this.own) return;
    const body = this.own.body;
    if (!this.crushed) {
      body.geometry = body.geometry.clone();
      this.crushed = new Float32Array(body.geometry.attributes.position.count);
    }
    const pos = body.geometry.attributes.position as THREE.BufferAttribute, nor = body.geometry.attributes.normal as THREE.BufferAttribute;
    const touched = new Set<number>();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const d = Math.hypot(x - lx, (y - ly) * 1.3, z - lz);
      if (d > radius) continue;
      const k = 1 - d / radius;
      // Position-based noise keeps shared corners together while the panel buckles.
      const noise = 0.65 + 0.35 * Math.sin(x * 23.1 + y * 31.7) * Math.cos(z * 19.3 + y * 11.1);
      const push = Math.min(0.42 - this.crushed[i], depth * k * noise);
      if (push <= 0) continue;
      this.crushed[i] += push;
      pos.setXYZ(i, x + dx * push, y - push * 0.16, z + dz * push);
      touched.add(Math.floor(i / 3));
    }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const t of touched) {
      a.fromBufferAttribute(pos, t * 3);
      b.fromBufferAttribute(pos, t * 3 + 1).sub(a);
      c.fromBufferAttribute(pos, t * 3 + 2).sub(a);
      b.cross(c).normalize();
      for (let k = 0; k < 3; k++) nor.setXYZ(t * 3 + k, b.x, b.y, b.z);
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/*  Drawing                                                            */
/* ------------------------------------------------------------------ */

/** Tyre width, and how far its centre sits in from the car's side: tucked just under the wheel arch. */
export const TYRE = 0.23, INSET = 0.17;
const CAP = 110;
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 3.4), _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4();

export class Fleet {
  readonly group = new THREE.Group();
  private readonly all = new Set<Vehicle>();
  private readonly geos = {} as Record<CarType, CarGeo>;
  private readonly batches = {} as Record<CarType, { body: THREE.InstancedMesh; glass: THREE.InstancedMesh; detail: THREE.InstancedMesh; tail: THREE.InstancedMesh; n: number }>;
  private readonly near: THREE.InstancedMesh;
  private readonly far: THREE.InstancedMesh;
  private readonly contact: THREE.InstancedMesh;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  private readonly tailMat = new THREE.MeshBasicMaterial();
  private readonly soot = new THREE.MeshStandardMaterial({ color: 0x141211, roughness: 0.95 });

  constructor(scene: THREE.Scene, low: boolean) {
    this.group.name = "fleet";
    scene.add(this.group);
    this.paint = low
      ? new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.35 })
      : new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 });
    this.glassMat = low
      ? new THREE.MeshStandardMaterial({ color: 0x2c363b, roughness: 0.05, metalness: 0.75 })
      : new THREE.MeshPhysicalMaterial({ color: 0x0a0e10, roughness: 0.03, metalness: 0, ior: 2.1 });
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, n: number, cast: boolean): THREE.InstancedMesh => {
      const i = new THREE.InstancedMesh(g, m, n);
      i.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      i.frustumCulled = false;
      i.castShadow = cast;
      i.receiveShadow = cast;
      i.count = 0;
      this.group.add(i);
      return i;
    };
    for (const t of Object.keys(CAR_SPECS) as CarType[]) {
      const g = t === "taxi" ? { ...buildCar("taxi") } : buildCar(t);
      this.geos[t] = g;
      this.batches[t] = { body: mk(g.body, this.paint, CAP, true), glass: mk(g.glass, this.glassMat, CAP, false), detail: mk(g.detail, this.detailMat, CAP, true), tail: mk(g.tail, this.tailMat, CAP, false), n: 0 };
    }
    const rubber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
    this.near = mk(buildWheel(true), rubber, CAP * 4, true);
    this.far = mk(buildWheel(false), rubber, CAP * 4, false);

    // Soft contact shadow that grounds the car even in shade.
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 128;
    const x = c.getContext("2d") as CanvasRenderingContext2D;
    x.fillStyle = "#000";
    x.fillRect(0, 0, 64, 128);
    x.filter = "blur(9px)";
    x.fillStyle = "#fff";
    x.fillRect(14, 14, 36, 100);
    const alpha = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: alpha, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.contact = mk(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, CAP * 2, false);
    this.contact.renderOrder = 1;
  }

  add(v: Vehicle): void {
    this.all.add(v);
  }

  remove(v: Vehicle): void {
    this.all.delete(v);
    if (v.own) {
      this.group.remove(v.own.group);
      if (v.own.body.geometry !== this.geos[v.type].body) v.own.body.geometry.dispose();
      (v.own.body.material as THREE.Material).dispose();
      v.own = null;
    }
  }

  /** Give a car its own meshes so it can be dented and light its brakes. */
  personalise(v: Vehicle): void {
    if (v.own) return;
    const g = this.geos[v.type], group = new THREE.Group();
    const paint = this.paint.clone();
    paint.color.set(v.color);
    const tail = new THREE.MeshBasicMaterial();
    const body = new THREE.Mesh(g.body, paint);
    const detail = new THREE.Mesh(g.detail, this.detailMat);
    body.castShadow = detail.castShadow = body.receiveShadow = true;
    group.add(body, detail, new THREE.Mesh(g.glass, this.glassMat), new THREE.Mesh(g.tail, tail));
    group.matrixAutoUpdate = false;
    this.group.add(group);
    v.own = { group, body, tail };
  }

  /** Burnt-out shell: scorched paint, no glass, dead lights. */
  char(v: Vehicle): void {
    this.personalise(v);
    if (!v.own) return;
    v.wrecked = true;
    const paint = v.own.body.material as THREE.MeshStandardMaterial;
    paint.color.set("#1b1816");
    paint.roughness = 0.95;
    paint.metalness = 0.1;
    if (paint instanceof THREE.MeshPhysicalMaterial) paint.clearcoat = 0;
    const [, detail, glass] = v.own.group.children as THREE.Mesh[];
    detail.material = this.soot;
    glass.visible = false;
  }

  sync(camera: THREE.PerspectiveCamera): void {
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of Object.values(this.batches)) b.n = 0;
    let near = 0, far = 0, shade = 0;
    for (const v of this.all) {
      const d = Math.hypot(v.x - camera.position.x, v.z - camera.position.z);
      _sphere.center.set(v.x, v.y + 0.8, v.z);
      const seen = d < 55 || (d < 560 && _frustum.intersectsSphere(_sphere));
      if (v.own) v.own.group.visible = seen;
      if (!seen) continue;
      _q.setFromEuler(_e.set(v.pitch, v.yaw, v.roll, "YXZ"));
      _m.compose(_p.set(v.x, v.y, v.z), _q, _one);
      const glow = v.wrecked ? 0.01 : v.braking ? 1.9 : 0.36;
      _c.setRGB(glow, glow * 0.018, glow * 0.012);
      if (v.own) {
        v.own.group.matrix.copy(_m);
        v.own.group.matrixWorldNeedsUpdate = true;
        v.own.tail.color.copy(_c);
      } else {
        const b = this.batches[v.type], n = b.n;
        if (n >= CAP) continue;
        b.n++;
        b.body.setMatrixAt(n, _m);
        b.glass.setMatrixAt(n, _m);
        b.detail.setMatrixAt(n, _m);
        b.tail.setMatrixAt(n, _m);
        b.tail.setColorAt(n, _c);
        b.body.setColorAt(n, _c.set(v.color));
      }
      const R = v.spec.wheelR, wx = v.spec.width / 2 - INSET, wz = v.spec.wheelBase / 2;
      const mesh = d < 75 ? this.near : this.far;
      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        _qw.setFromEuler(_e.set(v.spin, front ? v.steerAngle : 0, 0, "YXZ"));
        _w.compose(_p.set(k % 2 ? wx : -wx, R, front ? wz : -wz), _qw, _s.set(TYRE, R, R)).premultiply(_m);
        mesh.setMatrixAt(mesh === this.near ? near++ : far++, _w);
      }
      if (d < 160) {
        _w.compose(_p.set(0, 0.02, 0), _qw.identity(), _s.set(v.spec.width * 1.45, 1, v.spec.length * 1.2)).premultiply(_m);
        this.contact.setMatrixAt(shade++, _w);
      }
    }
    for (const b of Object.values(this.batches)) {
      for (const m of [b.body, b.glass, b.detail, b.tail]) {
        m.count = b.n;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    for (const [m, n] of [[this.near, near], [this.far, far], [this.contact, shade]] as const) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

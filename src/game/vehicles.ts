import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { binary } from "./assets";

/**
 * Every car in the city. Wheels are separate so the fronts steer and all four
 * roll. Pristine cars are drawn instanced; the player's car and dented ones get
 * their own mesh.
 */

/** What kind of car it is: decides how it sounds and how people treat it. */
export type CarType = "sedan" | "sports" | "suv" | "hatch" | "pickup" | "taxi" | "van" | "muscle";
export type CarModel =
  | "bmw" | "etron" | "corolla" | "taxi" | "crownvic" | "prius" | "ghost" | "phantom"
  | "revuelto" | "laferrari" | "r8" | "amggt" | "supra" | "nissanz" | "skyline" | "rx7" | "gt3rs" | "ae86"
  | "challenger" | "mustang" | "charger"
  | "cayenne" | "gwagon" | "tesla" | "volvo" | "tahoe"
  | "f150" | "sprinter"
  | "swift" | "golf";

export interface CarSpec {
  type: CarType;
  name: string;
  length: number;
  /** Body without the mirrors. */
  width: number;
  height: number;
  wheelBase: number;
  wheelR: number;
  /** From the middle of the car to the middle of a tyre. */
  wheelX: number;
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
  /** What one of these costs, in dollars. Decides how thick on the ground it is. */
  price: number;
  /** Colours it is usually seen in; any colour if left out. */
  paints?: readonly string[];
}

/** Sizes are those of the real cars; measures of the wheels come out of tools/bake-cars.mjs. */
export const CAR_SPECS: Record<CarModel, CarSpec> = {
  bmw: { type: "sedan", name: "BMW M5 CS", length: 4.98, width: 1.9, height: 1.46, wheelBase: 2.96, wheelR: 0.34, wheelX: 0.78, maxSpeed: 50, accel: 8.8, brake: 16, steer: 0.61, grip: 1.12, mass: 1.15, price: 142000, paints: ["#33383b", "#33383b", "#111416", "#e9e6df", "#1d3a5c", "#56603f", "#7c1d1d"] },
  etron: { type: "sedan", name: "Audi RS e-tron GT", length: 4.99, width: 1.96, height: 1.39, wheelBase: 2.9, wheelR: 0.37, wheelX: 0.83, maxSpeed: 48, accel: 9.2, brake: 16, steer: 0.61, grip: 1.12, mass: 1.3, price: 145000, paints: ["#e9e6df", "#8f969b", "#23272b", "#7c1d1d", "#23607a", "#3f4a3c"] },
  corolla: { type: "sedan", name: "Toyota Corolla", length: 4.63, width: 1.79, height: 1.45, wheelBase: 2.69, wheelR: 0.32, wheelX: 0.77, maxSpeed: 34, accel: 5, brake: 13, steer: 0.63, grip: 0.98, mass: 0.9, price: 23000, paints: ["#e9e6df", "#c9ccce", "#8f969b", "#23272b", "#111416", "#1c3f63", "#7c1d1d"] },
  taxi: { type: "taxi", name: "Toyota Corolla Taxi", length: 4.63, width: 1.79, height: 1.6, wheelBase: 2.69, wheelR: 0.32, wheelX: 0.77, maxSpeed: 36, accel: 5.4, brake: 13, steer: 0.62, grip: 1, mass: 0.95, price: 25000, paints: ["#f0a80f"] },
  revuelto: { type: "sports", name: "Lamborghini Revuelto", length: 4.95, width: 2.03, height: 1.23, wheelBase: 2.9, wheelR: 0.37, wheelX: 0.92, maxSpeed: 58, accel: 11, brake: 18, steer: 0.6, grip: 1.26, mass: 1, price: 600000, paints: ["#d8560c", "#e0a800", "#3f7d1e", "#111416", "#e9e6df"] },
  laferrari: { type: "sports", name: "Ferrari LaFerrari", length: 4.7, width: 1.99, height: 1.12, wheelBase: 2.64, wheelR: 0.33, wheelX: 0.83, maxSpeed: 58, accel: 11.2, brake: 18, steer: 0.6, grip: 1.27, mass: 0.92, price: 1400000, paints: ["#a80f0c", "#a80f0c", "#d8a22e", "#111416"] },
  r8: { type: "sports", name: "Audi R8 V10", length: 4.43, width: 1.94, height: 1.24, wheelBase: 2.66, wheelR: 0.35, wheelX: 0.78, maxSpeed: 53, accel: 9.8, brake: 17, steer: 0.6, grip: 1.2, mass: 1, price: 165000, paints: ["#b3150f", "#e9e6df", "#5d6468", "#111416", "#1d4f8f"] },
  amggt: { type: "sports", name: "Mercedes-AMG GT Black Series", length: 4.73, width: 2, height: 1.33, wheelBase: 2.67, wheelR: 0.36, wheelX: 0.82, maxSpeed: 54, accel: 9.8, brake: 17, steer: 0.6, grip: 1.2, mass: 1.02, price: 325000, paints: ["#5d6468", "#d8a22e", "#111416", "#c9ccce", "#8c1512"] },
  supra: { type: "sports", name: "Toyota GR Supra", length: 4.38, width: 1.86, height: 1.27, wheelBase: 2.47, wheelR: 0.33, wheelX: 0.79, maxSpeed: 49, accel: 8.8, brake: 16, steer: 0.61, grip: 1.15, mass: 0.95, price: 55000, paints: ["#b3150f", "#e9e6df", "#111416", "#d8a22e", "#1d4f8f"] },
  nissanz: { type: "sports", name: "Nissan Z", length: 4.38, width: 1.85, height: 1.32, wheelBase: 2.68, wheelR: 0.37, wheelX: 0.81, maxSpeed: 48, accel: 8.4, brake: 16, steer: 0.61, grip: 1.12, mass: 0.98, price: 45000, paints: ["#d9a90c", "#1d4f8f", "#e9e6df", "#8c1512", "#5d6468"] },
  skyline: { type: "sports", name: "Nissan Skyline GT-R R34", length: 4.6, width: 1.79, height: 1.34, wheelBase: 2.66, wheelR: 0.32, wheelX: 0.71, maxSpeed: 48, accel: 8.6, brake: 16, steer: 0.61, grip: 1.16, mass: 0.98, price: 110000, paints: ["#173f8f", "#173f8f", "#c9ccce", "#e9e6df", "#3a2350"] },
  rx7: { type: "sports", name: "Mazda RX-7", length: 4.29, width: 1.76, height: 1.23, wheelBase: 2.44, wheelR: 0.33, wheelX: 0.73, maxSpeed: 46, accel: 8.2, brake: 15.5, steer: 0.61, grip: 1.14, mass: 0.82, price: 45000, paints: ["#d9a90c", "#b3150f", "#e9e6df", "#111416", "#23607a"] },
  challenger: { type: "muscle", name: "Dodge Challenger Hellcat", length: 5.02, width: 1.99, height: 1.47, wheelBase: 2.96, wheelR: 0.36, wheelX: 0.82, maxSpeed: 50, accel: 9, brake: 14.5, steer: 0.6, grip: 1, mass: 1.2, price: 72000, paints: ["#8c1512", "#d05c10", "#111416", "#5d6468", "#1d3a8f", "#3f6b22", "#e9e6df"] },
  mustang: { type: "muscle", name: "Ford Mustang GT", length: 4.78, width: 1.92, height: 1.38, wheelBase: 2.72, wheelR: 0.35, wheelX: 0.78, maxSpeed: 47, accel: 8.4, brake: 14.5, steer: 0.6, grip: 1.02, mass: 1.08, price: 45000, paints: ["#8c1512", "#1d3a8f", "#33383b", "#111416", "#d8a22e", "#e9e6df"] },
  cayenne: { type: "suv", name: "Porsche Cayenne GTS", length: 4.93, width: 1.98, height: 1.67, wheelBase: 2.87, wheelR: 0.4, wheelX: 0.82, maxSpeed: 44, accel: 7.6, brake: 15, steer: 0.6, grip: 1.02, mass: 1.35, price: 90000, paints: ["#1c2f52", "#111416", "#e9e6df", "#8f969b", "#4a1518"] },
  gwagon: { type: "suv", name: "Mercedes-Benz G-Class Brabus", length: 4.87, width: 1.98, height: 2.03, wheelBase: 2.89, wheelR: 0.42, wheelX: 0.85, maxSpeed: 40, accel: 7.4, brake: 13.5, steer: 0.61, grip: 0.9, mass: 1.6, price: 500000, paints: ["#111416", "#3c4433", "#e9e6df", "#5d6468", "#6b1a1a"] },
  tesla: { type: "suv", name: "Tesla Model Y", length: 4.75, width: 1.92, height: 1.62, wheelBase: 2.89, wheelR: 0.4, wheelX: 0.77, maxSpeed: 42, accel: 8, brake: 14.5, steer: 0.61, grip: 1.02, mass: 1.25, price: 45000, paints: ["#e9e6df", "#e9e6df", "#8f969b", "#111416", "#1d3a5c", "#8c1512"] },
  volvo: { type: "suv", name: "Volvo XC60", length: 4.71, width: 1.9, height: 1.66, wheelBase: 2.89, wheelR: 0.38, wheelX: 0.81, maxSpeed: 38, accel: 6, brake: 14, steer: 0.6, grip: 0.98, mass: 1.25, price: 50000, paints: ["#e9e6df", "#8f969b", "#23272b", "#1c3f63", "#4b5a53", "#5b1518"] },
  f150: { type: "pickup", name: "Ford F-150", length: 5.9, width: 2.1, height: 1.83, wheelBase: 3.72, wheelR: 0.38, wheelX: 0.745, maxSpeed: 37, accel: 5.8, brake: 12.5, steer: 0.62, grip: 0.9, mass: 1.5, price: 55000, paints: ["#e9e6df", "#23272b", "#7c1d1d", "#1c3f63", "#8f969b", "#3f4a3c"] },
  swift: { type: "hatch", name: "Suzuki Swift", length: 3.85, width: 1.76, height: 1.6, wheelBase: 2.45, wheelR: 0.33, wheelX: 0.75, maxSpeed: 40, accel: 5.6, brake: 13, steer: 0.64, grip: 1, mass: 0.82, price: 16000, paints: ["#b3150f", "#e9e6df", "#1d4f8f", "#d8a22e", "#23272b", "#2f7d4f"] },
  ae86: { type: "hatch", name: "Toyota AE86 Trueno", length: 4.2, width: 1.66, height: 1.26, wheelBase: 2.38, wheelR: 0.31, wheelX: 0.71, maxSpeed: 42, accel: 5.8, brake: 13.5, steer: 0.65, grip: 1.06, mass: 0.84, price: 18000, paints: ["#e9e6df", "#e9e6df", "#111416", "#b3150f", "#1c3f63"] },
  crownvic: { type: "sedan", name: "Ford Crown Victoria", length: 5.39, width: 2, height: 1.5, wheelBase: 2.97, wheelR: 0.35, wheelX: 0.83, maxSpeed: 45, accel: 5.6, brake: 13, steer: 0.6, grip: 0.92, mass: 1.25, price: 9000, paints: ["#111416", "#e9e6df", "#e9e6df", "#3c4433", "#1c3f63", "#6b5a3c"] },
  prius: { type: "sedan", name: "Toyota Prius", length: 4.54, width: 1.8, height: 1.6, wheelBase: 2.75, wheelR: 0.33, wheelX: 0.76, maxSpeed: 38, accel: 5.2, brake: 13, steer: 0.62, grip: 0.94, mass: 1.05, price: 28000, paints: ["#e9e6df", "#c9ccce", "#8f969b", "#1c3f63", "#23272b", "#3f4a3c"] },
  golf: { type: "hatch", name: "Volkswagen Golf GTI", length: 4.28, width: 1.82, height: 1.44, wheelBase: 2.69, wheelR: 0.38, wheelX: 0.72, maxSpeed: 45, accel: 7.2, brake: 15, steer: 0.62, grip: 1.08, mass: 0.98, price: 27000, paints: ["#b3150f", "#e9e6df", "#23272b", "#1d4f8f", "#5d6468", "#2f7d4f"] },
  tahoe: { type: "suv", name: "Chevrolet Tahoe", length: 5.35, width: 1.94, height: 1.74, wheelBase: 3.18, wheelR: 0.4, wheelX: 0.83, maxSpeed: 44, accel: 6.4, brake: 13.5, steer: 0.6, grip: 0.92, mass: 1.7, price: 58000, paints: ["#111416", "#e9e6df", "#23272b", "#5d6468", "#1c2f52", "#4a1518"] },
  charger: { type: "muscle", name: "Dodge Charger Hellcat", length: 5.1, width: 1.96, height: 1.49, wheelBase: 3.04, wheelR: 0.37, wheelX: 0.85, maxSpeed: 50, accel: 8.8, brake: 15, steer: 0.6, grip: 1.02, mass: 1.28, price: 72000, paints: ["#8c1512", "#111416", "#d05c10", "#5d6468", "#1d3a8f", "#e9e6df"] },
  gt3rs: { type: "sports", name: "Porsche 911 GT3 RS", length: 4.57, width: 1.9, height: 1.35, wheelBase: 2.45, wheelR: 0.39, wheelX: 0.77, maxSpeed: 56, accel: 10.4, brake: 18, steer: 0.6, grip: 1.3, mass: 0.95, price: 240000, paints: ["#b3150f", "#e9e6df", "#c9ccce", "#111416", "#3f7d1e", "#d8a22e"] },
  ghost: { type: "sedan", name: "Rolls-Royce Ghost", length: 5.55, width: 2.02, height: 1.56, wheelBase: 3.34, wheelR: 0.41, wheelX: 0.8, maxSpeed: 54, accel: 8.6, brake: 15.5, steer: 0.59, grip: 1.04, mass: 1.5, price: 350000, paints: ["#111416", "#1c2f52", "#c9ccce", "#e9e6df", "#20302a", "#4a1518"] },
  phantom: { type: "sedan", name: "Rolls-Royce Phantom", length: 5.98, width: 2.02, height: 1.62, wheelBase: 3.75, wheelR: 0.4, wheelX: 0.82, maxSpeed: 52, accel: 8, brake: 15, steer: 0.57, grip: 1, mass: 1.8, price: 460000, paints: ["#111416", "#e9e6df", "#1c2f52", "#c9ccce", "#3a2f2a", "#4a1518"] },
  sprinter: { type: "van", name: "Mercedes-Benz Sprinter", length: 5.7, width: 1.8, height: 2.29, wheelBase: 3.55, wheelR: 0.32, wheelX: 0.87, maxSpeed: 33, accel: 4.6, brake: 12, steer: 0.62, grip: 0.85, mass: 1.55, price: 48000, paints: ["#eceae4", "#eceae4", "#eceae4", "#8f969b", "#1c3f63", "#23272b"] },
};

export const MODELS = Object.keys(CAR_SPECS) as CarModel[];
const PAINTS = ["#e9e6df", "#e9e6df", "#c9ccce", "#8f969b", "#5d6468", "#23272b", "#111416", "#7c1d1d", "#b32a20", "#1c3f63", "#23607a", "#d8a22e", "#55683f", "#5e3550", "#c9b592", "#2f5148", "#d96a2b"];
/**
 * How common each car is, out of a hundred, worked out from what it costs rather than
 * set by hand: the cheaper the car the thicker it lies on the street, so there is a Corolla
 * on every kerb and a Rolls-Royce is an event. The very cheapest are counted as if they
 * cost twenty thousand, or one banger would take over the whole city, and the very dearest
 * are held just high enough to be met now and again rather than never.
 */
const SHARE: Record<CarModel, number> = (() => {
  const weight = (m: CarModel): number => Math.max(0.035, (30000 / Math.max(CAR_SPECS[m].price, 20000)) ** 1.35), all = MODELS.reduce((n, m) => n + weight(m), 0);
  return Object.fromEntries(MODELS.map((m) => [m, (100 * weight(m)) / all])) as Record<CarModel, number>;
})();

/** Draws the same two numbers whatever comes out, so the city that is built afterwards never shifts. */
export function randomCar(rnd: () => number): { model: CarModel; color: string } {
  let k = rnd() * 100;
  const model = MODELS.find((m) => (k -= SHARE[m]) < 0) ?? "corolla", paints = CAR_SPECS[model].paints ?? PAINTS;
  return { model, color: paints[Math.floor(rnd() * paints.length)] };
}

/* ------------------------------------------------------------------ */
/*  Baked models                                                       */
/* ------------------------------------------------------------------ */

type PartName = "body" | "glass" | "detail" | "cabin" | "tail" | "head" | "turn" | "wheel";
/** Corners, indices, and where each packed list sits in the file. */
type Span = readonly [number, number];
interface PartMeta {
  v: number;
  i: number;
  p: Span;
  n: Span;
  c: Span;
  x: Span;
}
/**
 * Each part twice: as seen up close, and from down the road. Cabins only exist up close.
 * `turnSides` is the model's own indicator lamps, split into the car's left (+x) and right (−x).
 */
type CarGeo = Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry | null]> & {
  turnSides: [[THREE.BufferGeometry, THREE.BufferGeometry | null], [THREE.BufferGeometry, THREE.BufferGeometry | null]];
};

function loadCar(type: CarModel): CarGeo {
  const data = binary(`cars/${type}.bin`), head = new DataView(data).getUint32(0, true), base = 4 + head;
  const { parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, head))) as { parts: Record<PartName, Array<PartMeta | null>> };
  const build = (m: PartMeta | null): THREE.BufferGeometry | null => {
    if (!m) return null;
    const open = (s: Span, size: number): ArrayBuffer => {
      const out = new Uint8Array(m.v * size);
      MeshoptDecoder.decodeVertexBuffer(out, m.v, size, new Uint8Array(data, base + s[0], s[1]));
      return out.buffer;
    };
    const g = new THREE.BufferGeometry(), p = new Int16Array(open(m.p, 8)), n = new Int16Array(open(m.n, 8)), c = new Uint8Array(open(m.c, 4)), ix = new Uint8Array(m.i * 4);
    MeshoptDecoder.decodeIndexBuffer(ix, m.i, 4, new Uint8Array(data, base + m.x[0], m.x[1]));
    const pos = new Float32Array(m.v * 3), nor = new Float32Array(m.v * 3), col = new Float32Array(m.v * 3), mat = new Float32Array(m.v * 2);
    for (let k = 0; k < m.v; k++) {
      for (let a = 0; a < 3; a++) {
        pos[k * 3 + a] = p[k * 4 + a] / 9000;
        nor[k * 3 + a] = n[k * 4 + a] / 32764;
        col[k * 3 + a] = (c[k * 4 + a] / 255) ** 2;
      }
      if (Math.hypot(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]) < 0.3) nor[k * 3 + 1] = 1;
      // Nothing on a real car is a perfect mirror: dead-smooth bits turn into sparkling dots of sun.
      mat[k * 2] = Math.max(0.16, c[k * 4 + 3] / 255);
      mat[k * 2 + 1] = Math.min(0.95, Math.max(0, n[k * 4 + 3] / 32764));
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSurface", new THREE.BufferAttribute(mat, 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(new Uint32Array(ix.buffer)), 1));
    return g;
  };
  const geo = Object.fromEntries(Object.entries(parts).map(([k, l]) => [k, l.map(build)])) as unknown as CarGeo;
  // A bake from before a part existed — the headlamp and indicator parts are the newest — has no
  // entry for it at all. A browser serving a cached older file next to newer code used to die here
  // reading `.map` of undefined, taking the whole city down. Fill what is missing with a dummy
  // triangle: the lamp plan then finds no lamps of the model's own and draws its fallback lamps,
  // exactly as it does for a model that never had any.
  const dummy = (): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0.5, 0, 0.001, 0.5, 0, 0, 0.5, 0.001]), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setAttribute("aSurface", new THREE.BufferAttribute(new Float32Array([0.5, 0, 0.5, 0, 0.5, 0]), 2));
    g.setIndex([0, 1, 2]);
    return g;
  };
  for (const k of ["body", "glass", "detail", "cabin", "tail", "head", "turn", "wheel"] as PartName[]) {
    const l = geo[k];
    if (!l) geo[k] = [dummy(), dummy()];
    else {
      if (!l[0]) l[0] = dummy();
      if (l[1] === undefined) l[1] = null;
      if (!l[1] && k !== "cabin") l[1] = dummy();
    }
  }
  geo.turnSides = [0, 1].map((side) => geo.turn.map((g) => (g ? halfOf(g, side) : null))) as CarGeo["turnSides"];
  return geo;
}

/**
 * One side of a set of lamps. A model's indicators come as one part, and each side has to light
 * on its own, so the triangles are dealt out by which side of the car they sit on.
 */
function halfOf(g: THREE.BufferGeometry, side: number): THREE.BufferGeometry {
  const p = g.getAttribute("position").array as Float32Array, src = g.index?.array, count = src ? src.length : p.length / 3;
  const pos = g.getAttribute("position"), nor = g.getAttribute("normal"), col = g.getAttribute("color"), mat = g.getAttribute("aSurface");
  const keep: number[] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const a = src ? src[i] : i, b = src ? src[i + 1] : i + 1, c = src ? src[i + 2] : i + 2;
    const x = (p[a * 3] + p[b * 3] + p[c * 3]) / 3;
    if ((side === 0 ? x >= 0 : x < 0) || (x === 0 && side === 0)) keep.push(a, b, c);
  }
  const out = new THREE.BufferGeometry(), n = keep.length;
  const pp = new Float32Array(n * 3), nn = new Float32Array(n * 3), cc = new Float32Array(n * 3), mm = new Float32Array(n * 2);
  keep.forEach((from, i) => {
    for (let k = 0; k < 3; k++) { pp[i * 3 + k] = pos.array[from * 3 + k]; nn[i * 3 + k] = nor.array[from * 3 + k]; cc[i * 3 + k] = col.array[from * 3 + k]; }
    mm[i * 2] = mat.array[from * 2];
    mm[i * 2 + 1] = mat.array[from * 2 + 1];
  });
  out.setAttribute("position", new THREE.BufferAttribute(pp, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nn, 3));
  out.setAttribute("color", new THREE.BufferAttribute(cc, 3));
  out.setAttribute("aSurface", new THREE.BufferAttribute(mm, 2));
  return out;
}

/** Tinted glass you can see through, except where the sky or the sun shines back off it. */
function windowMaterial(low: boolean): THREE.MeshStandardMaterial {
  const m = low
    ? new THREE.MeshStandardMaterial({ color: 0x0d1214, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.6, depthWrite: false })
    : new THREE.MeshPhysicalMaterial({ color: 0x06090a, roughness: 0.1, metalness: 0, ior: 1.75, transparent: true, opacity: 0.55, depthWrite: false });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", `
      vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
      diffuseColor.a = clamp( diffuseColor.a + max( shine.r, max( shine.g, shine.b ) ) * 0.8, 0.0, 1.0 );
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "car-window";
  return m;
}

/** Somebody at the wheel, as far as you can tell through the glass. */
function driverGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], paint = (g: THREE.BufferGeometry, c: number, cloth: number): void => {
    const f = g.index ? g.toNonIndexed() : g, n = f.getAttribute("position").count, k = new THREE.Color(c), col = new Float32Array(n * 3), w = new Float32Array(n);
    for (let i = 0; i < n; i++) k.toArray(col, i * 3);
    f.setAttribute("color", new THREE.BufferAttribute(col, 3));
    f.setAttribute("aCloth", new THREE.BufferAttribute(w.fill(cloth), 1));
    f.deleteAttribute("uv");
    parts.push(f);
  };
  const SKIN = 0xb98563, limb = (a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry => {
    const d = b.clone().sub(a);
    return new THREE.CapsuleGeometry(r, d.length(), 3, 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  };
  // Measured from the middle of the head.
  paint(new THREE.SphereGeometry(0.1, 14, 10).scale(0.8, 1.15, 0.98), SKIN, 0);
  paint(new THREE.SphereGeometry(0.108, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(-0.42).scale(0.84, 1.12, 1).translate(0, 0.012, -0.012), 0x1b1410, 0);
  paint(new THREE.CylinderGeometry(0.05, 0.056, 0.14, 10).translate(0, -0.15, -0.015), SKIN, 0);
  paint(new THREE.CapsuleGeometry(0.135, 0.3, 4, 14).scale(1.32, 1, 0.78).translate(0, -0.46, -0.05), 0xffffff, 1);
  for (const x of [-1, 1]) {
    const shoulder = new THREE.Vector3(x * 0.185, -0.28, -0.04), elbow = new THREE.Vector3(x * 0.23, -0.5, 0.14), hand = new THREE.Vector3(x * 0.15, -0.4, 0.37);
    paint(limb(shoulder, elbow, 0.052), 0xffffff, 1);
    paint(limb(elbow, hand, 0.04), 0xffffff, 1);
    paint(new THREE.SphereGeometry(0.046, 8, 6).translate(hand.x, hand.y, hand.z + 0.02), SKIN, 0);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["color", 3], ["aCloth", 1]] as const) {
    const all = parts.map((q) => q.getAttribute(name).array as Float32Array), out = new Float32Array(all.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of all) {
      out.set(a, at);
      at += a.length;
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  return g;
}

/**
 * A plain interior for a car whose model has none: floor, seats, dashboard and a
 * parcel shelf, in the car's own measures. Only ever fitted to the car the player
 * is driving, so that the person at the wheel can be seen through the glass.
 */
function cabinGeometry(s: CarSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], w = s.width / 2, l = s.length / 2, h = s.height;
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number): void => {
    parts.push(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z));
  };
  const floor = h * 0.22, cushion = h * 0.32, back = h * 0.72, seatZ = s.wheelBase * 0.1, wide = s.width * 0.36;
  // Floor and the tunnel down the middle of it.
  box(s.width * 0.9, 0.06, s.length * 0.52, 0, floor, 0);
  box(s.width * 0.14, 0.16, s.length * 0.44, 0, floor + 0.08, 0);
  // Dashboard across the front of the cabin, and the shelf under the rear window.
  box(s.width * 0.86, h * 0.2, 0.34, 0, h * 0.6, l - s.length * 0.34);
  box(s.width * 0.82, 0.08, s.length * 0.2, 0, h * 0.52, -l + s.length * 0.14);
  // Two front seats and the bench behind them.
  for (const x of [-1, 1]) {
    box(wide, 0.14, 0.52, x * w * 0.44, cushion, seatZ);
    box(wide, (back - cushion) * 1.05, 0.14, x * w * 0.44, (back + cushion) / 2, seatZ - 0.26);
    box(wide * 0.6, 0.2, 0.12, x * w * 0.44, back + 0.14, seatZ - 0.3);
  }
  box(s.width * 0.8, 0.14, 0.5, 0, cushion, seatZ - 0.95);
  box(s.width * 0.8, (back - cushion) * 0.8, 0.14, 0, (back + cushion) / 2 - 0.06, seatZ - 1.24);
  const g = new THREE.BufferGeometry();
  for (const name of ["position", "normal"] as const) {
    const size = 3, all = parts.map((q) => (q.index ? q.toNonIndexed() : q).getAttribute(name).array as Float32Array), out = new Float32Array(all.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of all) {
      out.set(a, at);
      at += a.length;
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  return g;
}

/** Skin stays skin; only the shirt takes the colour of the instance. */
function driverMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aCloth;").replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = color.rgb * mix( vec3( 1.0 ), instanceColor.rgb, aCloth );");
  };
  m.customProgramCacheKey = () => "car-driver";
  return m;
}

const SHIRTS = ["#2b3442", "#7a2a26", "#d6d2c6", "#3d5240", "#1a1b1e", "#5a6f86", "#8a6d49", "#43324c"];

/** What the driver of this car is wearing, so whoever climbs out of it is dressed the same. */
export function driverShirt(v: Vehicle): string {
  return SHIRTS[Math.floor(Math.abs(v.shirt)) % SHIRTS.length];
}

/** Chrome, rubber, plastic and lamps in one material: how shiny each is comes with the vertices. */
function trimMaterial(double = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: double ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aSurface; varying vec2 vSurface;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvSurface = aSurface;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSurface;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;");
  };
  m.customProgramCacheKey = () => (double ? "car-trim-two-sided" : "car-trim");
  return m;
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
  /** Which shirt the driver wears. */
  readonly shirt = Math.floor(Math.random() * 97);
  braking = false;
  /** Headlights and tail lamps lit. */
  heads = false;
  /** Turn signal: −1 left, 0 off, 1 right. */
  signal: -1 | 0 | 1 = 0;
  /** Its own beat for the indicator flash, so the cars of the city never blink in step. */
  signalT = Math.random();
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
  own: { group: THREE.Group; body: THREE.Mesh; tail: THREE.MeshBasicMaterial; head: THREE.MeshBasicMaterial; turn: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial]; wheels: THREE.Group[] } | null = null;
  private crushed: Float32Array | null = null;

  /** Repaintable: a car borrowed for a street race wears racing colours. */
  color: string;

  constructor(readonly model: CarModel, color: string) {
    this.color = color;
    this.spec = CAR_SPECS[model];
    this.name = this.spec.name;
  }

  place(x: number, z: number, yaw: number, y: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.pitch = this.roll = this.vx = this.vz = this.speed = this.yawRate = this.steerAngle = this.steerInput = 0;
  }

  /** Panel work done: forget the dents (the fleet swaps the bent panels back). */
  restore(): void {
    this.crushed = null;
  }

  /** Back to the pool: panel work undone, fire out, lamps off, motion zeroed. */
  resetForPool(): void {
    this.restore();
    this.health = 100;
    this.burning = 0;
    this.wrecked = false;
    this.wreckAge = 0;
    this.blamed = false;
    this.transient = false;
    this.heads = false;
    this.signal = 0;
    this.braking = false;
    this.spin = 0;
    this.pitch = this.roll = this.vx = this.vz = this.speed = this.yawRate = 0;
    this.steerAngle = this.steerInput = 0;
  }

  /**
   * Crumple the bodywork around a local point (x left, y up, z forward).
   * `dx, dz` point into the car.
   */
  dent(lx: number, ly: number, lz: number, dx: number, dz: number, radius: number, depth: number): void {
    if (!this.own) return;
    const body = this.own.body;
    if (!this.crushed) {
      body.geometry = body.geometry.toNonIndexed();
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
/*  Lamps                                                              */
/* ------------------------------------------------------------------ */

/** Where a car's lamps are, in the car's own space. */
export interface LampPlan {
  /** Headlamps: left (+x) and right. */
  head: readonly [THREE.Vector3, THREE.Vector3];
  /** Tail lamps: left and right. */
  tail: readonly [THREE.Vector3, THREE.Vector3];
  /** Indicators: front left, front right, rear left, rear right. */
  turn: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /** Roughly how wide one lamp is. */
  size: number;
  /** The model brought headlamps of its own, so there is nothing to draw in their place. */
  hasHead: boolean;
  /** The model brought indicators of its own. */
  hasTurn: boolean;
  /** Which corners the model carries its own indicators at: front left, front right, rear left, rear right.
   *  A model may have them at one end only, in which case the other end still needs a lamp drawn. */
  turnOwn: readonly [boolean, boolean, boolean, boolean];
}

const sat = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * Of the corners of `geo` that pass `test`: their middle, and the outermost of
 * them, for the left and the right of the car. The middle says where a lamp is;
 * the outermost corner says where its indicator goes, which matters on the cars
 * that carry a third brake lamp in the middle of the rear window.
 */
function cluster(geo: THREE.BufferGeometry, test: (x: number, y: number, z: number, r: number, g: number, b: number, rough: number) => boolean): Array<{ mid: THREE.Vector3; out: THREE.Vector3 } | null> {
  const p = geo.getAttribute("position").array as Float32Array, c = geo.getAttribute("color").array as Float32Array, m = geo.getAttribute("aSurface").array as Float32Array;
  const side = [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]];
  for (let i = 0, n = p.length / 3; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    if (!test(x, y, z, c[i * 3], c[i * 3 + 1], c[i * 3 + 2], m[i * 2])) continue;
    const s = side[x >= 0 ? 0 : 1];
    s[0] += x;
    s[1] += y;
    s[2] += z;
    s[3]++;
    // The outermost corner itself, height and all: the mean height of a whole tail lamp runs
    // from its high brake strip to its low trim, which puts a rear indicator on the glass above
    // the lamp (or in the diffuser below it) instead of at the lamp's outer end.
    if (Math.abs(x) >= s[4]) { s[4] = Math.abs(x); s[5] = y; s[6] = z; }
  }
  return side.map((s) => (s[3] >= 3 ? { mid: new THREE.Vector3(s[0] / s[3], s[1] / s[3], s[2] / s[3]), out: new THREE.Vector3(s[4] * (s[0] >= 0 ? 1 : -1), s[5], s[6]) } : null));
}

/**
 * Where a model's own indicators are: front left, front right, rear left, rear right. A car carries
 * them at both ends, so the one part the model came with is quartered by which side and which end
 * each corner sits on. A quarter with nothing in it falls back to where an indicator would go.
 */
function quad(geo: THREE.BufferGeometry, W: number, L: number, H: number, headL: THREE.Vector3, headR: THREE.Vector3, tl: { out: THREE.Vector3 } | null, tr: { out: THREE.Vector3 } | null): [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] {
  const p = geo.getAttribute("position").array as Float32Array;
  const q = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (let i = 0, n = p.length / 3; i < n; i++) {
    const k = (p[i * 3] >= 0 ? 0 : 1) + (p[i * 3 + 2] >= 0 ? 0 : 2);
    q[k][0] += p[i * 3]; q[k][1] += p[i * 3 + 1]; q[k][2] += p[i * 3 + 2]; q[k][3]++;
  }
  const out = (pt: THREE.Vector3, by: number): number => Math.sign(pt.x || 1) * Math.min(W * 0.47, Math.abs(pt.x) + by);
  const spare = [
    new THREE.Vector3(out(headL, W * 0.05), headL.y - H * 0.02, headL.z),
    new THREE.Vector3(out(headR, W * 0.05), headR.y - H * 0.02, headR.z),
    tl ? new THREE.Vector3(out(tl.out, W * 0.02), tl.out.y, tl.out.z + 0.04) : new THREE.Vector3(W * 0.4, H * 0.6, -L * 0.4),
    tr ? new THREE.Vector3(out(tr.out, W * 0.02), tr.out.y, tr.out.z + 0.04) : new THREE.Vector3(-W * 0.4, H * 0.6, -L * 0.4),
  ];
  return [0, 1, 2, 3].map((k) => (q[k][3] >= 3 ? new THREE.Vector3(q[k][0] / q[k][3], q[k][1] / q[k][3], q[k][2] / q[k][3]) : spare[k])) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
}

/**
 * Which indicator corners the model actually carries lamps at, by counting the corners of its own
 * indicator part in each quarter of the car. A model with lamps at the front only still needs a
 * drawn lamp at the back, and the other way round.
 */
function turnCorners(geo: THREE.BufferGeometry): [boolean, boolean, boolean, boolean] {
  const p = geo.getAttribute("position").array as Float32Array;
  const n = [0, 0, 0, 0];
  for (let i = 0, c = p.length / 3; i < c; i++) n[(p[i * 3] >= 0 ? 0 : 1) + (p[i * 3 + 2] >= 0 ? 0 : 2)]++;
  return n.map((v) => v >= 12) as [boolean, boolean, boolean, boolean];
}

/**
 * Where the lamps are on one model. The tail lamps are a part of their own, so
 * they are measured. Headlamps are picked out of the trim by their glass — bright,
 * smooth and at the front — and on the models that hide theirs behind a cover the
 * car's own measures say where they go instead: across the cars that do show them
 * they sit within a few centimetres of a third of the way in from each wing, just
 * under half the height up, and four fifths of the way to the nose.
 */
function lampPlan(g: CarGeo, s: CarSpec): LampPlan {
  const L = s.length, H = s.height, W = s.width;
  // A lamp cluster is only believed if it really is where a lamp goes. Some models carry a
  // single stray triangle in the tail lamps, which would otherwise be taken for the lamp itself
  // and put the brake light in the middle of the car; anything not out at the back is thrown
  // over in favour of the car's own measures below.
  const behind = (c: { mid: THREE.Vector3; out: THREE.Vector3 } | null): typeof c => (c && c.mid.z < -L * 0.25 && Math.abs(c.mid.x) > W * 0.15 ? c : null);
  const [tl, tr] = cluster(g.tail[0], () => true).map(behind);
  const fall = (sx: number): THREE.Vector3 => new THREE.Vector3(sx * W * 0.32, H * 0.6, -L * 0.42);
  const tailL = tl?.mid ?? fall(1), tailR = tr?.mid ?? fall(-1);
  const guess = (sx: number): THREE.Vector3 => new THREE.Vector3(sx * W * 0.36, H * 0.47, L * 0.42);
  // The headlamps the modeller built, measured. Where a model has them this is where they really
  // are — not where a car of this shape usually keeps them — so the glow sits on the lamp itself.
  const hasHead = (g.head[0].index?.count ?? 0) >= 90;
  const hasTurn = g.turnSides[0][0].getAttribute("position").count >= 12 && g.turnSides[1][0].getAttribute("position").count >= 12;
  const nose = (c: { mid: THREE.Vector3; out: THREE.Vector3 } | null): typeof c => (c && c.mid.z > L * 0.25 && Math.abs(c.mid.x) > W * 0.12 ? c : null);
  const [bl, br] = hasHead ? cluster(g.head[0], () => true).map(nose) : [null, null];
  // Where a model brought no headlamps of its own, they are still on it — in with the trim,
  // painted into the same boots as everything else. The lamp housings are the bright, smooth
  // bits out at the front corners, so the middle is taken over the outboard band only: averaging
  // every bright vertex at the nose drags the point to the grille and bumper in between them.
  const corner = (sx: number): THREE.Vector3 | null => {
    const gp = g.detail[0].getAttribute("position").array as Float32Array, gc = g.detail[0].getAttribute("color").array as Float32Array, gm = g.detail[0].getAttribute("aSurface").array as Float32Array;
    let x = 0, y = 0, z = 0, n = 0;
    for (let i = 0, c = gp.length / 3; i < c; i++) {
      const px = gp[i * 3], py = gp[i * 3 + 1], pz = gp[i * 3 + 2];
      if (Math.sign(px || sx) !== sx || Math.abs(px) < W * 0.27) continue;
      if (!(pz > L * 0.22 && py > H * 0.26 && py < H * 0.94 && 0.3 * gc[i * 3] + 0.6 * gc[i * 3 + 1] + 0.1 * gc[i * 3 + 2] > 0.5 && gm[i * 2] < 0.45)) continue;
      x += px; y += py; z += pz; n++;
    }
    return n >= 12 ? new THREE.Vector3(x / n, y / n, z / n) : null;
  };
  const headL = (hasHead && bl ? bl.mid : corner(1)) ?? guess(1), headR = (hasHead && br ? br.mid : corner(-1)) ?? guess(-1);
  // Indicators sit outboard of the headlamps, and at the outer end of each tail lamp.
  const out = (p: THREE.Vector3, by: number): number => Math.sign(p.x || 1) * Math.min(W * 0.47, Math.abs(p.x) + by);
  const back = (t: { out: THREE.Vector3 } | null, sx: number): THREE.Vector3 => (t ? new THREE.Vector3(out(t.out, W * 0.02), t.out.y, t.out.z + 0.04) : new THREE.Vector3(sx * W * 0.4, H * 0.6, -L * 0.4));
  return {
    head: [headL, headR],
    tail: [tailL, tailR],
    turn: hasTurn ? quad(g.turn[0], W, L, H, headL, headR, tl, tr) : [
      new THREE.Vector3(out(headL, W * 0.05), headL.y - H * 0.02, headL.z),
      new THREE.Vector3(out(headR, W * 0.05), headR.y - H * 0.02, headR.z),
      back(tl, 1),
      back(tr, -1),
    ],
    size: sat(W * 0.1, 0.11, 0.26),
    // A lamp the modeller built is lit directly; only a car that came without one has a lamp drawn
    // where the lamp would be, so that nothing is left dark for want of a model.
    hasHead,
    hasTurn,
    turnOwn: turnCorners(g.turn[0]),
  };
}

/** Soft round falloff: the glow around a lamp and the pool it throws on the road. */
function glowTexture(): THREE.DataTexture {
  const S = 64, px = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const d = Math.min(1, Math.hypot(((i + 0.5) / S) * 2 - 1, ((j + 0.5) / S) * 2 - 1)), o = (j * S + i) * 4;
    px[o] = px[o + 1] = px[o + 2] = 255;
    px[o + 3] = Math.round(255 * (1 - d) ** 2.4);
  }
  const t = new THREE.DataTexture(px, S, S);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const AMBER_ON = new THREE.Color(5.2, 1.8, 0.08), WHITE_ON = new THREE.Color(4.4, 4.2, 3.7);
/** How fast indicators flash, and how much of each flash the lamp is lit. */
export const BLINK_HZ = 1.55, BLINK_DUTY = 0.46;

/** Tyre width. */
export const TYRE = 0.23;
const CAP = 110;
/** Where the driver's head is: from the middle to the left, down from the roof, forward of the middle. */
const SEATS: Record<CarType, readonly [number, number, number]> = {
  sedan: [0.37, 0.27, 0.02], sports: [0.36, 0.25, -0.12], suv: [0.38, 0.32, 0.08], hatch: [0.36, 0.28, 0.05], pickup: [0.4, 0.32, 0.45], taxi: [0.37, 0.4, 0.02], van: [0.42, 0.68, 1.2], muscle: [0.38, 0.27, -0.2],
};
const _turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
/** Middle of the driver's head in the car's own space, for anybody who has to be put there. */
export function driverSeat(v: Vehicle, out: THREE.Vector3): THREE.Vector3 {
  const seat = SEATS[v.spec.type];
  return out.set(seat[0], v.spec.height - seat[1], seat[2]);
}
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 3.4), _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4();
const _l = new THREE.Vector3(), _eye = new THREE.Quaternion();
const _head = new THREE.Color(), _tl = new THREE.Color(), _tr = new THREE.Color();

export class Fleet {
  readonly group = new THREE.Group();
  private readonly all = new Set<Vehicle>();
  private readonly geos = {} as Record<CarModel, CarGeo>;
  /** One set for close up and one for further off. */
  private readonly batches: Array<{ far: number; body: THREE.InstancedMesh; glass: THREE.InstancedMesh; detail: THREE.InstancedMesh; cabin: THREE.InstancedMesh | null; tail: THREE.InstancedMesh; head: THREE.InstancedMesh; turnL: THREE.InstancedMesh; turnR: THREE.InstancedMesh; wheel: THREE.InstancedMesh; n: number; w: number }> = [];
  /** Models whose windows are too dark to look through. */
  private readonly dark = new Set<CarModel>();
  private readonly drivers: THREE.InstancedMesh;
  private readonly contact: THREE.InstancedMesh;
  /** Lit lamp lenses, and the glow around them and on the road. Only ever drawn alight. */
  private readonly lenses: THREE.InstancedMesh;
  private readonly glow: THREE.InstancedMesh;
  /** Where each model's lamps are. */
  private readonly plans = {} as Record<CarModel, LampPlan>;
  /** How many lamp lenses and glows are drawn this frame. */
  private lampN = 0;
  private glowN = 0;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly clearMat: THREE.MeshStandardMaterial;
  private readonly detailMat = trimMaterial();
  // Through the gaps between the spokes you look at the inside of the barrel and the backs of the spokes: a wheel has to be drawn from both sides or it comes out full of holes.
  private readonly wheelMat = trimMaterial(true);
  private readonly tailMat = new THREE.MeshBasicMaterial();
  // The car's own headlamps and indicators, lit. They keep their own colours — a lens is still a
  // lens when it is off — and the instance colour is what brightens them.
  private readonly headMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private readonly turnMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  /** Interiors knocked up for models that came without one, one per model. */
  private readonly tubs = new Map<CarModel, THREE.BufferGeometry>();
  private readonly tubMat = new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.82, metalness: 0.05 });
  private readonly soot = new THREE.MeshStandardMaterial({ color: 0x141211, roughness: 0.95 });

  constructor(scene: THREE.Scene, low: boolean) {
    this.group.name = "fleet";
    scene.add(this.group);
    this.paint = low
      ? new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.35 })
      : new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.1 });
    this.glassMat = low
      ? new THREE.MeshStandardMaterial({ color: 0x2c363b, roughness: 0.05, metalness: 0.75 })
      : new THREE.MeshPhysicalMaterial({ color: 0x0a0e10, roughness: 0.1, metalness: 0, ior: 2.1 });
    this.clearMat = windowMaterial(low);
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
    for (const t of MODELS) {
      const g = loadCar(t);
      this.geos[t] = g;
      if ((g.cabin[0].index?.count ?? 0) < 4500) this.dark.add(t);
      for (const f of [0, 1]) {
        const clear = f === 0 && !this.dark.has(t), at = (k: PartName): THREE.BufferGeometry => g[k][f] as THREE.BufferGeometry;
        this.batches.push({
          far: f, n: 0, w: 0,
          body: mk(at("body"), this.paint, CAP, true), glass: mk(at("glass"), clear ? this.clearMat : this.glassMat, CAP, false), detail: mk(at("detail"), this.detailMat, CAP, false),
          cabin: clear ? mk(at("cabin"), this.detailMat, CAP, false) : null, tail: mk(at("tail"), this.tailMat, CAP, false),
          head: mk(at("head"), this.headMat, CAP, false),
          turnL: mk(g.turnSides[0][f] as THREE.BufferGeometry, this.turnMat, CAP, false),
          turnR: mk(g.turnSides[1][f] as THREE.BufferGeometry, this.turnMat, CAP, false),
          wheel: mk(at("wheel"), this.wheelMat, CAP * 4, f === 0),
        });
      }
    }
    this.drivers = mk(driverGeometry(), driverMaterial(), CAP, false);
    for (const t of MODELS) this.plans[t] = lampPlan(this.geos[t], CAR_SPECS[t]);

    // Lamps: a bright lens where the lamp itself is lit, and a soft additive glow around it.
    const pane = new THREE.PlaneGeometry(1, 1);
    this.lenses = mk(pane, new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), CAP * 6, false);
    this.lenses.renderOrder = 2;
    this.glow = mk(pane, new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), CAP * 10, false);
    this.glow.renderOrder = 3;

    // Soft contact shadow that grounds the car even in shade.
    const W = 48, H = 96, px = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      // Distance in from the edge of the car's outline, on a sheet 1.45 × 1.2 times its size.
      const x = Math.max(0, Math.abs((i + 0.5) / W - 0.5) - 0.24) / 0.26, y = Math.max(0, Math.abs((j + 0.5) / H - 0.5) - 0.38) / 0.12, d = Math.min(1, Math.hypot(x, y));
      px.fill(Math.round(255 * (1 - d * d * (3 - 2 * d))), (j * W + i) * 4, (j * W + i) * 4 + 4);
    }
    const alpha = new THREE.DataTexture(px, W, H);
    alpha.magFilter = alpha.minFilter = THREE.LinearFilter;
    alpha.needsUpdate = true;
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: alpha, transparent: true, opacity: low ? 0.8 : 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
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
      if (v.own.body.geometry !== this.geos[v.model].body[0]) v.own.body.geometry.dispose();
      (v.own.body.material as THREE.Material).dispose();
      v.own.tail.dispose();
      v.own.head.dispose();
      for (const m of v.own.turn) m.dispose();
      v.own = null;
    }
  }

  /** Give a car its own meshes so it can be dented and light its brakes. */
  personalise(v: Vehicle): void {
    if (v.own) return;
    const g = this.geos[v.model], group = new THREE.Group();
    const paint = this.paint.clone();
    paint.color.set(v.color);
    const tail = new THREE.MeshBasicMaterial(), head = new THREE.MeshBasicMaterial({ vertexColors: true });
    const turn: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] = [new THREE.MeshBasicMaterial({ vertexColors: true }), new THREE.MeshBasicMaterial({ vertexColors: true })];
    const body = new THREE.Mesh(g.body[0], paint);
    const detail = new THREE.Mesh(g.detail[0], this.detailMat);
    body.castShadow = detail.castShadow = body.receiveShadow = true;
    // Three models came without an interior, so their glass is left dark — but the person
    // driving has to be visible, so the player's own car gets a cabin knocked up for it.
    const hollow = this.dark.has(v.model), dark = hollow && v.role !== "player";
    group.add(body, detail, new THREE.Mesh(g.glass[0], dark ? this.glassMat : this.clearMat), new THREE.Mesh(g.tail[0], tail));
    group.add(new THREE.Mesh(g.head[0], head), new THREE.Mesh(g.turnSides[0][0], turn[0]), new THREE.Mesh(g.turnSides[1][0], turn[1]));
    if (!hollow) group.add(new THREE.Mesh(g.cabin[0], this.detailMat));
    else if (!dark) {
      this.tubs.set(v.model, this.tubs.get(v.model) ?? cabinGeometry(v.spec));
      group.add(new THREE.Mesh(this.tubs.get(v.model) as THREE.BufferGeometry, this.tubMat));
    }
    // Tyres belong to the car itself: pivots at each corner, spun and steered in sync().
    const sp = v.spec, wheels: THREE.Group[] = [];
    for (let k = 0; k < 4; k++) {
      const front = k < 2, left = k % 2 === 1;
      const pivot = new THREE.Group();
      pivot.position.set(left ? sp.wheelX : -sp.wheelX, sp.wheelR, front ? sp.wheelBase / 2 : -sp.wheelBase / 2);
      const tyre = new THREE.Mesh(g.wheel[0], this.wheelMat);
      tyre.castShadow = true;
      pivot.add(tyre);
      group.add(pivot);
      wheels.push(pivot);
    }
    group.matrixAutoUpdate = false;
    this.group.add(group);
    v.own = { group, body, tail, head, turn, wheels };
  }

  /** Burnt-out shell: scorched paint, blackened windows, dead lights. */
  char(v: Vehicle): void {
    this.personalise(v);
    if (!v.own) return;
    v.wrecked = true;
    const paint = v.own.body.material as THREE.MeshStandardMaterial;
    paint.color.set("#1b1816");
    paint.roughness = 0.95;
    paint.metalness = 0.1;
    if (paint instanceof THREE.MeshPhysicalMaterial) paint.clearcoat = 0;
    const [, detail, glass, , cabin] = v.own.group.children as THREE.Mesh[];
    detail.material = this.soot;
    if (cabin) cabin.material = this.soot;
    glass.material = this.soot;
    // Fitted interiors are shared between cars, so they keep their own material.
  }

  /** Panel work and a wash: bent panels swapped back, soot off, ready to shine again. */
  repair(v: Vehicle): void {
    if (!v.own) return;
    v.wrecked = false;
    v.restore();
    const body = v.own.body;
    if (body.geometry !== this.geos[v.model].body[0]) {
      body.geometry.dispose();
      body.geometry = this.geos[v.model].body[0];
    }
    const paint = body.material as THREE.MeshStandardMaterial;
    paint.color.set(v.color);
    paint.roughness = 0.42;
    paint.metalness = 0.4;
    if (paint instanceof THREE.MeshPhysicalMaterial) paint.clearcoat = 1;
    const [, detail, glass, , head] = v.own.group.children as THREE.Mesh[];
    detail.material = this.detailMat;
    glass.material = this.dark.has(v.model) && v.role !== "player" ? this.glassMat : this.clearMat;
    head.material = v.own.head;
  }

  /** A lit lamp itself, facing out of the nose (`face` 1) or the tail (−1) of the car. */
  private lens(at: THREE.Vector3, face: number, size: number, tall: number, colour: THREE.Color): void {
    if (this.lampN >= this.lenses.instanceMatrix.count) return;
    _qw.setFromEuler(_e.set(0, face > 0 ? 0 : Math.PI, 0, "XYZ")).premultiply(_q);
    _w.compose(at, _qw, _s.set(size, size * tall, 1));
    this.lenses.setMatrixAt(this.lampN, _w);
    this.lenses.setColorAt(this.lampN++, colour);
  }

  /** The glow around a lit lamp, turned to the eye — or `flat`, the pool it throws on the road. */
  private halo(at: THREE.Vector3, wide: number, tall: number, colour: THREE.Color, flat: boolean, eye: THREE.Quaternion): void {
    if (this.glowN >= this.glow.instanceMatrix.count) return;
    if (flat) _qw.setFromEuler(_e.set(-Math.PI / 2, 0, 0, "XYZ")).premultiply(_q);
    else _qw.copy(eye);
    _w.compose(at, _qw, _s.set(wide, tall, 1));
    this.glow.setMatrixAt(this.glowN, _w);
    this.glow.setColorAt(this.glowN++, colour);
  }

  /**
   * Everything a car lights up: the headlamps and what they throw on the road,
   * the indicators while they flash, and the tail lamps — bright under braking.
   * Nothing at all is drawn for a lamp that is off, so an unlit car looks exactly
   * as it did before.
   */
  private lights(v: Vehicle, eye: THREE.Quaternion, time: number): void {
    if (v.wrecked) return;
    const plan = this.plans[v.model], size = plan.size, sp = v.spec, at = _l;
    const flash = v.signal !== 0 && ((time * BLINK_HZ + v.signalT) % 1) < BLINK_DUTY;
    if (!v.heads && !flash && !v.braking) return;
    const reach = sat(sp.length / 4.7, 0.7, 1.35);
    if (v.heads) {
      for (const p of plan.head) {
        // The lamp itself is the model's own, already lit above; a halo around it is the light it
        // throws, which no model carries.
        at.copy(p);
        // A drawn lamp stands a little proud of the panel: the measured point is the middle of the
        // lamp the modeller built, and a quad buried in that lamp would never be seen.
        if (!plan.hasHead) { at.z += 0.05; this.lens(at.applyMatrix4(_m), 1, size * 1.15, 0.62, WHITE_ON); }
        else at.applyMatrix4(_m);
        this.halo(at, size * 2.7, size * 2.0, _c.setRGB(0.58, 0.55, 0.47), false, eye);
      }
      // Two beams run together into one pool of light on the road ahead.
      this.halo(at.set(0, 0.04, sp.length * 0.5 + 3.1 * reach).applyMatrix4(_m), sp.width * 2.8, 9.6 * reach, _c.setRGB(0.52, 0.49, 0.41), true, eye);
    }
    if (flash) {
      const side = v.signal < 0 ? [0, 2] : [1, 3];
      for (const i of side) {
        const front = i < 2;
        at.copy(plan.turn[i]);
        if (!plan.turnOwn[i]) { at.z += front ? 0.05 : -0.05; this.lens(at.applyMatrix4(_m), front ? 1 : -1, size * 0.92, 0.8, AMBER_ON); }
        else at.applyMatrix4(_m);
        this.halo(at, size * 2.1, size * 2.1, _c.setRGB(0.5, 0.18, 0.01), false, eye);
      }
    }
    if (v.braking) {
      for (const p of plan.tail) this.halo(at.copy(p).applyMatrix4(_m), size * 2.6, size * 1.8, _c.setRGB(0.62, 0.04, 0.016), false, eye);
      // Brake lights are bright enough to redden the road right behind the car.
      this.halo(at.set(0, 0.04, -sp.length * 0.5 - 0.5).applyMatrix4(_m), sp.width * 1.5, 2.4, _c.setRGB(0.3, 0.02, 0.01), true, eye);
    }
  }

  sync(camera: THREE.PerspectiveCamera): void {
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.batches) b.n = b.w = 0;
    this.lampN = this.glowN = 0;
    _eye.setFromRotationMatrix(camera.matrixWorld);
    const time = performance.now() / 1000;
    let shade = 0, heads = 0;
    for (const v of this.all) {
      const d = Math.hypot(v.x - camera.position.x, v.z - camera.position.z);
      _sphere.center.set(v.x, v.y + 0.8, v.z);
      const seen = d < 55 || (d < (v.role === "parked" ? 290 : 560) && _frustum.intersectsSphere(_sphere));
      if (v.own) v.own.group.visible = seen;
      if (!seen) continue;
      _q.setFromEuler(_e.set(v.pitch, v.yaw, v.roll, "YXZ"));
      _m.compose(_p.set(v.x, v.y, v.z), _q, _one);
      const b = this.batches[MODELS.indexOf(v.model) * 2 + (d < 34 ? 0 : 1)];
      // Tail lamps: dimly lit with the sidelights on, bright under braking.
      const glow = v.wrecked ? 0.01 : v.braking ? 4.8 : v.heads ? 1.35 : 0.45;
      _c.setRGB(glow, glow * 0.018, glow * 0.012);
      // The car's own headlamps: a lens like any other lamp until they are switched on.
      const lit = v.heads && !v.wrecked, burn = v.wrecked ? 0.06 : 1;
      _head.setRGB(lit ? 4.6 : burn, lit ? 4.4 : burn, lit ? 4.0 : burn);
      // And its own indicators, each side on its own, brighter while they are flashing.
      const flash = v.signal !== 0 && !v.wrecked && ((time * BLINK_HZ + v.signalT) % 1) < BLINK_DUTY;
      const left = flash && v.signal < 0, right = flash && v.signal > 0;
      _tl.setRGB(left ? 4.2 : burn, left ? 4.2 : burn, left ? 4.2 : burn);
      _tr.setRGB(right ? 4.2 : burn, right ? 4.2 : burn, right ? 4.2 : burn);
      if (v.own) {
        v.own.group.matrix.copy(_m);
        v.own.group.matrixWorldNeedsUpdate = true;
        v.own.tail.color.copy(_c);
        v.own.head.color.copy(_head);
        v.own.turn[0].color.copy(_tl);
        v.own.turn[1].color.copy(_tr);
        for (let k = 0; k < 4; k++) {
          const front = k < 2, left = k % 2 === 1;
          _qw.setFromEuler(_e.set(v.spin, front ? v.steerAngle : 0, 0, "YXZ"));
          if (!left) _qw.multiply(_turn);
          v.own.wheels[k].quaternion.copy(_qw);
        }
      } else {
        const n = b.n;
        if (n >= CAP) continue;
        b.n++;
        b.body.setMatrixAt(n, _m);
        b.glass.setMatrixAt(n, _m);
        b.detail.setMatrixAt(n, _m);
        b.cabin?.setMatrixAt(n, _m);
        b.tail.setMatrixAt(n, _m);
        b.tail.setColorAt(n, _c);
        b.head.setMatrixAt(n, _m);
        b.head.setColorAt(n, _head);
        b.turnL.setMatrixAt(n, _m);
        b.turnL.setColorAt(n, _tl);
        b.turnR.setMatrixAt(n, _m);
        b.turnR.setColorAt(n, _tr);
        b.body.setColorAt(n, _c.set(v.color));
      }
      const R = v.spec.wheelR, wx = v.spec.wheelX, wz = v.spec.wheelBase / 2;
      for (let k = 0; k < 4 && !v.own && b.w < CAP * 4; k++) {
        const front = k < 2, left = k % 2 === 1;
        _qw.setFromEuler(_e.set(v.spin, front ? v.steerAngle : 0, 0, "YXZ"));
        // The far side wears the same wheel turned round, so its face points outwards.
        if (!left) _qw.multiply(_turn);
        _w.compose(_p.set(left ? wx : -wx, R, front ? wz : -wz), _qw, _one).premultiply(_m);
        b.wheel.setMatrixAt(b.w++, _w);
      }
      if (d < 34 && v.role !== "parked" && v.role !== "player" && !v.wrecked && !this.dark.has(v.model) && heads < CAP) {
        const seat = SEATS[v.spec.type];
        _w.makeTranslation(seat[0], v.spec.height - seat[1], seat[2]).premultiply(_m);
        this.drivers.setMatrixAt(heads, _w);
        this.drivers.setColorAt(heads++, _c.set(driverShirt(v)));
      }
      if (d < 160) {
        _w.compose(_p.set(0, 0.02, 0), _qw.identity(), _s.set(v.spec.width * 1.45, 1, v.spec.length * 1.2)).premultiply(_m);
        this.contact.setMatrixAt(shade++, _w);
      }
      if (d < 190) this.lights(v, _eye, time);
    }
    const done = (m: THREE.InstancedMesh, n: number): void => {
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    for (const b of this.batches) {
      for (const m of [b.body, b.glass, b.detail, b.tail, b.head, b.turnL, b.turnR]) done(m, b.n);
      if (b.cabin) done(b.cabin, b.n);
      done(b.wheel, b.w);
    }
    done(this.contact, shade);
    done(this.drivers, heads);
    done(this.lenses, this.lampN);
    done(this.glow, this.glowN);
  }
}

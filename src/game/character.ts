import * as THREE from "three";
import { rgb, type RGB } from "./geo";
import type { GunId } from "./weapons";
import { ANKLE, FOREARM, Pose, THIGH, UPPER_ARM, cadence, stride } from "./gait";

/**
 * Dario Sol: the original lead. One smooth, skinned body built from
 * cross-sections, so knees, elbows and waist bend instead of hinging.
 */

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const BONES = ["hips", "spine", "chest", "neck", "head", "armL", "foreL", "handL", "armR", "foreR", "handR", "thighL", "shinL", "footL", "thighR", "shinR", "footR"] as const;
type BoneName = (typeof BONES)[number];
const B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

export interface Ring {
  x?: number;
  y: number;
  z?: number;
  rx: number;
  rz: number;
  /** Cross-section squareness: 2 is an ellipse, higher is boxier. */
  p?: number;
  c: RGB;
  /** bone, second bone, weight of the second */
  w: readonly [number, number, number];
}

/** Growable skinned surface. */
export class Flesh {
  readonly p: number[] = [];
  readonly c: number[] = [];
  readonly si: number[] = [];
  readonly sw: number[] = [];
  readonly i: number[] = [];

  vert(x: number, y: number, z: number, c: RGB, w: Ring["w"]): number {
    this.p.push(x, y, z);
    this.c.push(c[0], c[1], c[2]);
    this.si.push(w[0], w[1], 0, 0);
    this.sw.push(1 - w[2], w[2], 0, 0);
    return this.p.length / 3 - 1;
  }

  /** Closed tube through rings ordered from low to high y. */
  tube(rings: readonly Ring[], seg = 18): void {
    const rows = rings.map((r) => {
      const k = 2 / (r.p ?? 2.2), row: number[] = [];
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
        row.push(this.vert((r.x ?? 0) + Math.sign(cs) * Math.pow(Math.abs(cs), k) * r.rx, r.y, (r.z ?? 0) + Math.sign(sn) * Math.pow(Math.abs(sn), k) * r.rz, r.c, r.w));
      }
      return row;
    });
    for (let k = 0; k < rows.length - 1; k++) {
      for (let j = 0; j < seg; j++) {
        const n = (j + 1) % seg, a = rows[k][n], b = rows[k][j], c = rows[k + 1][j], d = rows[k + 1][n];
        this.i.push(a, b, c, a, c, d);
      }
    }
    const cap = (r: Ring, row: number[], top: boolean): void => {
      const m = this.vert(r.x ?? 0, r.y + (top ? 1 : -1) * Math.min(r.rx, r.rz) * 0.25, r.z ?? 0, r.c, r.w);
      for (let j = 0; j < seg; j++) {
        const n = (j + 1) % seg;
        if (top) this.i.push(m, row[n], row[j]);
        else this.i.push(m, row[j], row[n]);
      }
    };
    cap(rings[0], rows[0], false);
    cap(rings[rings.length - 1], rows[rows.length - 1], true);
  }

  /** Ellipsoid, optionally reshaped by `fn` on the unit sphere. */
  blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, c: RGB, bone: number, seg = 12, fn?: (d: THREE.Vector3) => RGB | void): void {
    const rowsN = Math.max(6, Math.round(seg * 0.7)), rows: number[][] = [], d = new THREE.Vector3();
    for (let k = 0; k <= rowsN; k++) {
      const v = -Math.PI / 2 + (k / rowsN) * Math.PI, row: number[] = [];
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        d.set(Math.cos(v) * Math.cos(a), Math.sin(v), Math.cos(v) * Math.sin(a));
        const col = fn ? fn(d) ?? c : c;
        row.push(this.vert(x + d.x * rx, y + d.y * ry, z + d.z * rz, col, [bone, bone, 0]));
      }
      rows.push(row);
    }
    for (let k = 0; k < rowsN; k++) for (let j = 0; j < seg; j++) {
      const n = (j + 1) % seg;
      this.i.push(rows[k][n], rows[k][j], rows[k + 1][j], rows[k][n], rows[k + 1][j], rows[k + 1][n]);
    }
  }

  build(skinned: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    if (skinned) {
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.sw, 4));
    }
    g.setIndex(this.i);
    g.computeVertexNormals();
    return g;
  }
}

/** Head with jaw, brow, nose, eyes, ears and mouth. `at` is the head centre. */
export function sculptHead(skin: Flesh, eyes: Flesh, y: number, tone: RGB, bone: number, stubble: number, fine: number): void {
  const dark = (k: number): RGB => [tone[0] * k, tone[1] * k, tone[2] * k];
  skin.blob(0, y, 0, 0.077, 0.118, 0.097, tone, bone, fine, (d) => {
    const { x, y: h, z } = d;
    const jaw = Math.max(0, (-h - 0.12) / 0.88);
    const front = z > 0 ? 1 : 0;
    d.x = x * (1 - 0.36 * jaw * jaw) * (h > 0 ? 1 + 0.04 * (1 - h) : 1);
    d.z = z * (front ? 1 - 0.05 * jaw : 1 - 0.5 * jaw) + front * 0.09 * jaw * z;
    if (!front) d.z *= 1.06;
    // Eye sockets and cheekbones.
    for (const s of [-1, 1]) {
      const e = Math.exp(-((x - s * 0.4) ** 2 + (h - 0.1) ** 2) / 0.03);
      if (z > 0.3) d.z -= e * 0.085;
      const ch = Math.exp(-((x - s * 0.55) ** 2 + (h + 0.2) ** 2) / 0.05);
      if (z > 0.2) d.z += ch * 0.03;
    }
    return h < -0.32 && z > -0.25 && stubble < 1 ? dark(stubble + (1 - stubble) * Math.max(0, 1 - jaw * 2.6)) : tone;
  });
  const w = [bone, bone, 0] as const;
  skin.tube([
    { y: y - 0.026, z: 0.093, rx: 0.0125, rz: 0.012, c: dark(0.92), w },
    { y: y - 0.02, z: 0.101, rx: 0.0155, rz: 0.013, c: tone, w },
    { y: y - 0.008, z: 0.099, rx: 0.011, rz: 0.012, c: tone, w },
    { y: y + 0.018, z: 0.09, rx: 0.0075, rz: 0.009, c: tone, w },
  ], 8);
  skin.blob(0, y - 0.0505, 0.0905, 0.0215, 0.0045, 0.007, [tone[0] * 0.78, tone[1] * 0.56, tone[2] * 0.54], bone, 8);
  skin.blob(0, y - 0.058, 0.0895, 0.0185, 0.0052, 0.007, [tone[0] * 0.84, tone[1] * 0.62, tone[2] * 0.6], bone, 8);
  for (const s of [-1, 1]) {
    skin.blob(s * 0.079, y + 0.002, -0.006, 0.008, 0.027, 0.0165, dark(0.93), bone, 8);
    eyes.blob(s * 0.0305, y + 0.013, 0.0805, 0.0125, 0.0085, 0.009, [0.86, 0.85, 0.82], bone, 8);
    eyes.blob(s * 0.0305, y + 0.013, 0.0875, 0.0056, 0.006, 0.0032, [0.045, 0.026, 0.016], bone, 8);
    skin.blob(s * 0.0305, y + 0.0205, 0.0815, 0.0145, 0.0048, 0.0095, dark(0.86), bone, 8);
  }
}

const J = {
  hips: [0, 0.96, 0], spine: [0, 1.08, 0], chest: [0, 1.26, 0], neck: [0, 1.495, 0], head: [0, 1.55, 0],
  arm: [0.196, 1.43, 0], fore: [0.196, 1.43 - UPPER_ARM, 0], hand: [0.196, 1.43 - UPPER_ARM - FOREARM, 0],
  thigh: [0.092, 0.93, 0], shin: [0.092, 0.93 - THIGH, 0], foot: [0.092, ANKLE, 0],
} as const;

const PARENT: Record<BoneName, BoneName | null> = {
  hips: null, spine: "hips", chest: "spine", neck: "chest", head: "neck",
  armL: "chest", foreL: "armL", handL: "foreL", armR: "chest", foreR: "armR", handR: "foreR",
  thighL: "hips", shinL: "thighL", footL: "shinL", thighR: "hips", shinR: "thighR", footR: "shinR",
};

function restOf(b: BoneName): readonly [number, number, number] {
  const side = b.endsWith("L") ? 1 : b.endsWith("R") ? -1 : 0;
  const key = (side ? b.slice(0, -1) : b) as keyof typeof J;
  const j = J[key];
  return [side ? j[0] * side : j[0], j[1], j[2]];
}

const TEAL = rgb("#1d5557"), TEAL_D = rgb("#164446"), SAND = rgb("#d8c39c"), RIB = rgb("#22272b"), RUST = rgb("#cc5a2a"), TROUSER = rgb("#2d323d"), TEE = rgb("#ebe5d8");
const SKIN = rgb("#a8714c"), SOLE = rgb("#efeae0");

export interface CharacterRig {
  root: THREE.Group;
  guns: Record<GunId, Gun>;
  bones: Record<BoneName, THREE.Bone>;
  pose: Pose;
  phase: number;
  time: number;
  move: number;
  run: number;
  /** 0 = gun held low, 1 = shouldered and pointing where the reticle is. */
  ready: number;
  /** Boxing guard, 0..1. */
  fists: number;
  strafe: number;
}

export interface Gun {
  group: THREE.Group;
  tip: THREE.Object3D;
  /** Where spent cases leave the gun. */
  port: THREE.Object3D;
  /** Pistol slide, bolt or pump, moved by `travel` metres when it cycles. */
  slide: THREE.Mesh;
  mag: THREE.Object3D | null;
  travel: number;
  rest: number;
}

export function createCharacterRig(): CharacterRig {
  const cloth = new Flesh(), skin = new Flesh(), hair = new Flesh(), eyes = new Flesh(), shoes = new Flesh();
  const w = (a: BoneName, b: BoneName = a, k = 0): Ring["w"] => [B[a], B[b], k];

  /* ---------- bomber jacket ---------- */
  cloth.tube([
    { y: 0.905, rx: 0.15, rz: 0.116, p: 2.5, c: RIB, w: w("hips") },
    { y: 0.915, rx: 0.164, rz: 0.127, p: 2.5, c: RIB, w: w("hips") },
    { y: 0.965, rx: 0.163, rz: 0.126, p: 2.5, c: RIB, w: w("hips", "spine", 0.2) },
    { y: 0.966, rx: 0.166, rz: 0.129, p: 2.5, c: TEAL_D, w: w("hips", "spine", 0.2) },
    { y: 1.0, rx: 0.181, rz: 0.142, p: 2.6, c: TEAL, w: w("hips", "spine", 0.5) },
    { y: 1.08, rx: 0.178, rz: 0.138, p: 2.6, c: TEAL, w: w("spine", "chest", 0.15) },
    { y: 1.18, rx: 0.181, rz: 0.135, p: 2.6, c: TEAL, w: w("spine", "chest", 0.55) },
    { y: 1.29, rx: 0.19, rz: 0.138, p: 2.6, c: TEAL, w: w("chest") },
    { y: 1.37, rx: 0.194, rz: 0.135, p: 2.5, c: TEAL, w: w("chest") },
    { y: 1.43, rx: 0.183, rz: 0.12, p: 2.4, c: TEAL, w: w("chest") },
    { y: 1.475, rx: 0.13, rz: 0.098, p: 2.2, c: TEAL_D, w: w("chest") },
    { y: 1.5, rx: 0.088, rz: 0.083, c: TEAL_D, w: w("chest", "neck", 0.3) },
  ], 26);
  cloth.tube([
    { y: 1.482, z: -0.004, rx: 0.082, rz: 0.08, c: RIB, w: w("chest", "neck", 0.3) },
    { y: 1.53, z: -0.01, rx: 0.077, rz: 0.076, c: RIB, w: w("neck", "chest", 0.4) },
    { y: 1.534, z: -0.01, rx: 0.068, rz: 0.067, c: RIB, w: w("neck", "chest", 0.4) },
  ], 20);
  // Zip, chest pocket flashes, tee at the collar.
  const front: Array<[number, number]> = [[0.915, 0.127], [0.965, 0.127], [1, 0.142], [1.08, 0.138], [1.18, 0.135], [1.29, 0.138], [1.37, 0.135], [1.43, 0.12], [1.472, 0.099]];
  cloth.tube(front.map(([y, z]) => ({ y, z, rx: 0.0055, rz: 0.006, c: RUST, w: y < 0.99 ? w("hips", "spine", 0.3) : y < 1.2 ? w("spine", "chest", 0.35) : w("chest") })), 6);
  cloth.blob(0, 1.5, 0.056, 0.03, 0.016, 0.02, TEE, B.chest, 10);
  for (const s of [-1, 1]) cloth.tube([{ x: s * 0.106, y: 1.03, z: 0.128, rx: 0.006, rz: 0.008, c: RIB, w: w("spine") }, { x: s * 0.086, y: 1.13, z: 0.131, rx: 0.006, rz: 0.008, c: RIB, w: w("spine", "chest", 0.4) }], 6);

  for (const [s, arm, fore, hand] of [[1, "armL", "foreL", "handL"], [-1, "armR", "foreR", "handR"]] as const) {
    const x = s * J.arm[0], y = (t: number): number => 1.43 - t;
    const E = UPPER_ARM, F = UPPER_ARM + FOREARM;
    cloth.tube([
      { x, y: y(F - 0.012), rx: 0.034, rz: 0.036, c: RIB, w: w(fore) },
      { x, y: y(F - 0.045), rx: 0.037, rz: 0.039, c: RIB, w: w(fore) },
      { x, y: y(F - 0.046), rx: 0.041, rz: 0.043, c: SAND, w: w(fore) },
      { x, y: y(F - 0.075), rx: 0.049, rz: 0.051, c: SAND, w: w(fore) },
      { x, y: y(E + 0.09), rx: 0.052, rz: 0.054, c: SAND, w: w(fore) },
      { x, y: y(E + 0.03), rx: 0.054, rz: 0.055, c: SAND, w: w(fore, arm, 0.25) },
      { x, y: y(E), z: -0.004, rx: 0.056, rz: 0.057, c: SAND, w: w(arm, fore, 0.5) },
      { x, y: y(E - 0.03), rx: 0.057, rz: 0.057, c: SAND, w: w(arm, fore, 0.2) },
      { x, y: y(0.17), rx: 0.061, rz: 0.062, c: SAND, w: w(arm) },
      { x, y: y(0.135), rx: 0.0625, rz: 0.063, c: RUST, w: w(arm) },
      { x, y: y(0.11), rx: 0.0635, rz: 0.064, c: RUST, w: w(arm) },
      { x, y: y(0.109), rx: 0.064, rz: 0.0645, c: SAND, w: w(arm) },
      { x: x * 0.99, y: y(0.05), rx: 0.068, rz: 0.069, c: SAND, w: w(arm, "chest", 0.12) },
      { x: x * 0.95, y: y(0), rx: 0.066, rz: 0.07, c: TEAL, w: w(arm, "chest", 0.35) },
      { x: x * 0.86, y: y(-0.036), rx: 0.046, rz: 0.054, c: TEAL, w: w("chest", arm, 0.4) },
    ], 16);
    // Hand: palm, thumb and four softly curled fingers.
    const hy = y(F) - 0.05;
    skin.blob(x, hy, 0.004, 0.021, 0.05, 0.04, SKIN, B[hand], 10);
    for (let k = 0; k < 4; k++) skin.blob(x - s * 0.006, hy - 0.066 + Math.abs(k - 1.4) * 0.005, 0.03 - k * 0.0185, 0.009, 0.034, 0.0092, SKIN, B[hand], 6);
    skin.blob(x - s * 0.008, hy - 0.004, 0.043, 0.01, 0.03, 0.011, SKIN, B[hand], 6);
  }

  /* ---------- trousers and trainers ---------- */
  cloth.tube([
    { y: 0.83, rx: 0.12, rz: 0.098, p: 2.5, c: TROUSER, w: w("hips") },
    { y: 0.88, rx: 0.157, rz: 0.118, p: 2.5, c: TROUSER, w: w("hips") },
    { y: 0.95, rx: 0.152, rz: 0.114, p: 2.5, c: TROUSER, w: w("hips") },
  ], 22);
  for (const [s, thigh, shin, foot] of [[1, "thighL", "shinL", "footL"], [-1, "thighR", "shinR", "footR"]] as const) {
    const x = s * J.thigh[0], K = J.shin[1];
    cloth.tube([
      { x, y: 0.105, z: -0.006, rx: 0.046, rz: 0.05, c: TROUSER, w: w(shin) },
      { x, y: 0.14, z: -0.006, rx: 0.052, rz: 0.056, c: TROUSER, w: w(shin) },
      { x, y: 0.26, z: -0.008, rx: 0.056, rz: 0.062, c: TROUSER, w: w(shin) },
      { x, y: 0.37, z: -0.008, rx: 0.061, rz: 0.068, c: TROUSER, w: w(shin) },
      { x, y: K - 0.05, rx: 0.062, rz: 0.066, c: TROUSER, w: w(shin, thigh, 0.22) },
      { x, y: K, z: 0.006, rx: 0.065, rz: 0.069, c: TROUSER, w: w(thigh, shin, 0.5) },
      { x, y: K + 0.05, z: 0.003, rx: 0.069, rz: 0.073, c: TROUSER, w: w(thigh, shin, 0.2) },
      { x, y: 0.68, rx: 0.078, rz: 0.085, c: TROUSER, w: w(thigh) },
      { x: x * 0.98, y: 0.8, rx: 0.086, rz: 0.097, c: TROUSER, w: w(thigh) },
      { x: x * 0.92, y: 0.89, z: -0.004, rx: 0.084, rz: 0.104, c: TROUSER, w: w(thigh, "hips", 0.45) },
      { x: x * 0.85, y: 0.95, z: -0.004, rx: 0.066, rz: 0.09, c: TROUSER, w: w("hips") },
    ], 18);
    const sole: Array<[number, number, number]> = [[-0.075, 0.03, 0.034], [-0.045, 0.041, 0.039], [0.02, 0.041, 0.037], [0.09, 0.049, 0.037], [0.15, 0.045, 0.04], [0.185, 0.026, 0.044]];
    for (let k = 0; k < sole.length - 1; k++) {
      const [z0, a0] = sole[k], [z1, a1] = sole[k + 1];
      const q = [shoes.vert(x - a0, 0, z0, SOLE, w(foot)), shoes.vert(x + a0, 0, z0, SOLE, w(foot)), shoes.vert(x + a1, k === 4 ? 0.012 : 0, z1, SOLE, w(foot)), shoes.vert(x - a1, k === 4 ? 0.012 : 0, z1, SOLE, w(foot))];
      const t = [shoes.vert(x - a0, 0.034, z0, SOLE, w(foot)), shoes.vert(x + a0, 0.034, z0, SOLE, w(foot)), shoes.vert(x + a1, 0.036, z1, SOLE, w(foot)), shoes.vert(x - a1, 0.036, z1, SOLE, w(foot))];
      shoes.i.push(q[0], q[1], q[2], q[0], q[2], q[3], t[0], t[2], t[1], t[0], t[3], t[2], q[1], t[1], t[2], q[1], t[2], q[2], q[0], t[3], t[0], q[0], q[3], t[3]);
      if (k === 0) shoes.i.push(q[0], t[0], t[1], q[0], t[1], q[1]);
      if (k === 4) shoes.i.push(q[3], q[2], t[2], q[3], t[2], t[3]);
    }
    shoes.blob(x, 0.055, -0.022, 0.04, 0.058, 0.053, RUST, B[foot], 14);
    shoes.blob(x, 0.045, 0.085, 0.043, 0.04, 0.098, RUST, B[foot], 14);
    shoes.blob(x, 0.036, 0.15, 0.04, 0.03, 0.036, SOLE, B[foot], 12);
    shoes.blob(x, 0.083, 0.036, 0.026, 0.02, 0.05, TEE, B[foot], 10);
    shoes.tube([{ x, y: 0.075, z: -0.012, rx: 0.041, rz: 0.049, c: RUST, w: w(foot) }, { x, y: 0.122, z: -0.014, rx: 0.04, rz: 0.046, c: TROUSER, w: w(foot, shin, 0.5) }], 12);
  }

  /* ---------- neck, head, curls ---------- */
  skin.tube([
    { y: 1.44, z: -0.008, rx: 0.062, rz: 0.06, c: SKIN, w: w("chest") },
    { y: 1.5, z: -0.006, rx: 0.056, rz: 0.056, c: SKIN, w: w("neck", "chest", 0.4) },
    { y: 1.545, z: 0, rx: 0.054, rz: 0.056, c: SKIN, w: w("neck", "head", 0.4) },
    { y: 1.59, z: 0.004, rx: 0.053, rz: 0.058, c: SKIN, w: w("head") },
  ], 16);
  const Y = 1.662;
  sculptHead(skin, eyes, Y, SKIN, B.head, 0.7, 30);
  const curl = rgb("#2b1a11"), curl2 = rgb("#3d2618");
  hair.blob(0, Y + 0.002, -0.004, 0.08, 0.121, 0.103, curl, B.head, 26, (d) => {
    // Shaved to nothing below the temples, full on top.
    const front = d.z > 0 ? 0.52 + d.z * 0.12 : 0.1 - Math.max(0, -d.z) * 0.42;
    if (d.y < front) d.multiplyScalar(0.9);
  });
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 120; k++) {
    const t = k / 120, a = k * 2.39996, r = Math.sqrt(t) * 1.12;
    const x = Math.sin(a) * r * 0.72, z = Math.cos(a) * r - 0.06;
    const h = Math.sqrt(Math.max(0.05, 1 - x * x - z * z * 0.8));
    if (h < 0.42) continue;
    const s = 0.0135 + rnd() * 0.0095;
    hair.blob(x * 0.081 + (rnd() - 0.5) * 0.008, Y + h * 0.119 + 0.008 + rnd() * 0.012, z * 0.1 + (rnd() - 0.5) * 0.008, s, s * 0.95, s, rnd() < 0.4 ? curl2 : curl, B.head, 7);
  }
  for (const s of [-1, 1]) {
    hair.tube([{ x: s * 0.043, y: Y + 0.0325, z: 0.077, rx: 0.004, rz: 0.004, c: curl, w: w("head") }, { x: s * 0.0305, y: Y + 0.0365, z: 0.0865, rx: 0.0135, rz: 0.0042, c: curl, w: w("head") }, { x: s * 0.0175, y: Y + 0.0375, z: 0.089, rx: 0.0045, rz: 0.004, c: curl, w: w("head") }], 6);
  }

  /* ---------- skeleton ---------- */
  const bones = {} as Record<BoneName, THREE.Bone>;
  for (const b of BONES) {
    const bone = new THREE.Bone(), p = PARENT[b], at = restOf(b), o = p ? restOf(p) : [0, 0, 0];
    bone.name = b;
    bone.position.set(at[0] - o[0], at[1] - o[1], at[2] - o[2]);
    bones[b] = bone;
    if (p) bones[p].add(bone);
  }
  const root = new THREE.Group();
  root.name = "dario";
  root.add(bones.hips);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONES.map((b) => bones[b]));
  const put = (f: Flesh, rough: number, metal = 0): void => {
    const m = new THREE.SkinnedMesh(f.build(true), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal }));
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    root.add(m);
    m.bind(skeleton, new THREE.Matrix4());
  };
  put(cloth, 0.78);
  put(skin, 0.5);
  put(hair, 0.62);
  put(eyes, 0.12);
  put(shoes, 0.46);

  // Sunburst patch, curved to the back of the jacket.
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.translate(128, 150);
  for (let k = 0; k < 13; k++) {
    g.save();
    g.rotate(-Math.PI / 2 + ((k - 6) / 6) * 1.35);
    g.fillStyle = k % 2 ? "#f3b04a" : "#e0632d";
    g.beginPath();
    g.moveTo(52, -9);
    g.lineTo(k % 2 ? 104 : 120, 0);
    g.lineTo(52, 9);
    g.fill();
    g.restore();
  }
  g.fillStyle = "#f6c86a";
  g.beginPath();
  g.arc(0, 0, 44, Math.PI, 0);
  g.fill();
  g.fillStyle = "#e0632d";
  for (const [y, h] of [[8, 9], [24, 7], [38, 5]]) g.fillRect(-70 + y, y, 140 - y * 2, h);
  const patchMap = new THREE.CanvasTexture(c);
  patchMap.colorSpace = THREE.SRGBColorSpace;
  const patch = new THREE.PlaneGeometry(0.21, 0.21, 10, 1);
  const pp = patch.attributes.position as THREE.BufferAttribute;
  for (let k = 0; k < pp.count; k++) {
    const x = pp.getX(k);
    pp.setZ(k, 0.139 * Math.pow(1 - Math.pow(Math.min(0.99, Math.abs(x) / 0.192), 2.6), 1 / 2.6) + 0.003);
  }
  patch.computeVertexNormals();
  const back = new THREE.Mesh(patch, new THREE.MeshStandardMaterial({ map: patchMap, transparent: true, alphaTest: 0.3, roughness: 0.7 }));
  back.rotation.y = Math.PI;
  back.position.set(0, 0.055, 0);
  bones.chest.add(back);

  // Sidearms live in the right hand; only the one in use is shown.
  const steel = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.4, metalness: 0.7 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x3a2b20, roughness: 0.72, metalness: 0.05 });
  const partFor = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx = 0): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    parent.add(m);
  };
  const polymer = new THREE.MeshStandardMaterial({ color: 0x24282b, roughness: 0.62, metalness: 0.2 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xd97b2b, roughness: 0.5, metalness: 0.2 });
  // The barrel runs down −y and the sights face +z, so a raised arm points the gun.
  const buildGun = (id: GunId): Gun => {
    const g = new THREE.Group(), tip = new THREE.Object3D(), port = new THREE.Object3D();
    const slide = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), steel);
    slide.castShadow = true;
    let mag: THREE.Object3D | null = null, travel = 0.03;
    const put = (w: number, h: number, d: number, y: number, z: number): void => {
      slide.scale.set(w, h, d);
      slide.position.set(0, y, z);
    };
    if (id === "pistol") {
      partFor(g, 0.03, 0.165, 0.024, 0, -0.105, 0.0, polymer);
      partFor(g, 0.03, 0.05, 0.115, 0, -0.03, -0.055, polymer, -0.2);
      partFor(g, 0.008, 0.045, 0.006, 0, -0.085, -0.034, steel);
      put(0.031, 0.19, 0.034, -0.11, 0.028);
      partFor(g, 0.006, 0.01, 0.01, 0, -0.195, 0.05, accent);
      mag = new THREE.Group();
      partFor(mag, 0.022, 0.034, 0.1, 0, -0.03, -0.07, steel, -0.2);
      tip.position.set(0, -0.215, 0.028);
      port.position.set(-0.02, -0.1, 0.045);
      travel = 0.035;
    } else if (id === "smg") {
      partFor(g, 0.044, 0.27, 0.064, 0, -0.13, 0.012, polymer);
      partFor(g, 0.036, 0.12, 0.044, 0, -0.32, 0.012, steel);
      partFor(g, 0.02, 0.08, 0.02, 0, -0.41, 0.014, steel);
      partFor(g, 0.03, 0.045, 0.1, 0, -0.015, -0.06, polymer, -0.18);
      partFor(g, 0.03, 0.045, 0.09, 0, -0.27, -0.055, polymer);
      partFor(g, 0.022, 0.19, 0.022, 0, 0.09, 0.03, steel);
      partFor(g, 0.034, 0.022, 0.1, 0, 0.19, 0.005, polymer);
      partFor(g, 0.012, 0.03, 0.026, 0, -0.06, 0.056, steel);
      partFor(g, 0.008, 0.012, 0.03, 0, -0.35, 0.05, accent);
      put(0.05, 0.05, 0.018, -0.14, 0.036);
      mag = new THREE.Group();
      partFor(mag, 0.026, 0.05, 0.17, 0, -0.15, -0.1, steel, 0.08);
      tip.position.set(0, -0.46, 0.014);
      port.position.set(-0.03, -0.14, 0.036);
      travel = 0.04;
    } else {
      partFor(g, 0.044, 0.21, 0.066, 0, -0.12, 0.008, steel);
      partFor(g, 0.026, 0.52, 0.026, 0, -0.47, 0.026, steel);
      partFor(g, 0.024, 0.42, 0.024, 0, -0.42, -0.006, steel);
      partFor(g, 0.034, 0.05, 0.1, 0, 0.0, -0.045, grip, -0.35);
      partFor(g, 0.036, 0.25, 0.058, 0, 0.13, 0.012, grip, 0.06);
      partFor(g, 0.038, 0.018, 0.1, 0, 0.26, 0.004, polymer);
      partFor(g, 0.008, 0.01, 0.016, 0, -0.72, 0.045, accent);
      put(0.046, 0.15, 0.05, -0.43, -0.01);
      slide.material = grip;
      tip.position.set(0, -0.75, 0.026);
      port.position.set(-0.03, -0.12, 0.02);
      travel = 0.13;
    }
    g.add(slide, tip, port);
    if (mag) g.add(mag);
    g.position.set(0, -0.075, 0.012);
    g.visible = false;
    bones.handR.add(g);
    return { group: g, tip, port, slide, mag, travel, rest: slide.position.y };
  };

  return { root, bones, guns: { pistol: buildGun("pistol"), smg: buildGun("smg"), shotgun: buildGun("shotgun") }, pose: new Pose(), phase: 0, time: 0, move: 0, run: 0, ready: 0, fists: 0, strafe: 0 };
}

export function applyPose(rig: CharacterRig): void {
  const { bones: b, pose: p } = rig;
  b.hips.position.y = p.hipY + 0.03;
  b.hips.rotation.set(p.hipPitch, p.hipYaw, p.hipRoll);
  b.spine.rotation.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5);
  b.chest.rotation.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5);
  b.neck.rotation.set(p.headPitch * 0.4, p.headYaw * 0.4, 0);
  b.head.rotation.set(p.headPitch * 0.6, p.headYaw * 0.6, 0);
  ([["armL", "foreL", "thighL", "shinL", "footL", 1], ["armR", "foreR", "thighR", "shinR", "footR", -1]] as const).forEach(([arm, fore, thigh, shin, foot, s], k) => {
    b[arm].rotation.set(-p.arm[k], 0, s * p.armOut[k]);
    b[fore].rotation.set(-p.elbow[k], 0, 0);
    b[thigh].rotation.set(-p.hip[k], 0, s * p.hipOut[k]);
    b[shin].rotation.set(p.knee[k], 0, 0);
    b[foot].rotation.set(p.foot[k], 0, 0);
  });
}

export interface HeroMotion {
  /** Ground speed in m/s. */
  speed: number;
  airborne: boolean;
  wave: boolean;
  gun?: GunId | null;
  /** Gun up and on target, rather than carried low. */
  ready?: boolean;
  /** Reticle elevation in radians, up positive. */
  pitch?: number;
  /** Recoil, 0..1, decaying after each shot. */
  kick?: number;
  /** Slide, bolt or pump position, 0..1. */
  cycle?: number;
  /** Reload progress 0..1; undefined when not reloading. */
  reload?: number;
  /** Direction of travel relative to facing, radians; lets legs strafe and backpedal. */
  heading?: number;
  /** Fists up. */
  guard?: boolean;
  /** Arms crossed in front of the face. */
  block?: boolean;
  /** A punch in progress: which arm, how heavy, and 0..1 through it with the fist landing at `at`. */
  swing?: { arm: 0 | 1; heavy: boolean; t: number; at: number } | null;
  /** Reaction to being hit, 0..1. */
  flinch?: number;
}

export function animateCharacter(rig: CharacterRig, dt: number, m: HeroMotion): void {
  const k = 1 - Math.exp(-10 * dt), p = rig.pose.reset();
  rig.time += dt;
  rig.move += (Math.min(1, m.speed / 1.2) - rig.move) * k;
  rig.run += (Math.max(0, Math.min(1, (m.speed - 2.2) / 3.6)) - rig.run) * k;
  // Facing the target while moving: hips turn towards the travel, and walking backwards runs the gait in reverse.
  const heading = m.heading ?? 0, backwards = Math.abs(heading) > 1.75;
  const twist = backwards ? heading - Math.sign(heading) * Math.PI : heading;
  rig.strafe += (clamp(twist, -1.15, 1.15) * rig.move - rig.strafe) * k;
  rig.phase += cadence(Math.max(m.speed, rig.move * 0.6)) * dt * (backwards ? -1 : 1);
  const t = rig.time, idle = 1 - rig.move;
  if (m.airborne) {
    p.hip[0] = 0.95;
    p.knee[0] = 1.25;
    p.hip[1] = 0.1;
    p.knee[1] = 0.65;
    p.arm[0] = -0.5;
    p.arm[1] = 0.8;
    p.armOut[0] = p.armOut[1] = 0.5;
    p.elbow[0] = p.elbow[1] = 0.8;
    p.spinePitch = 0.12;
  } else {
    stride(p, rig.phase, rig.run, rig.move);
    // Standing: weight on one leg, slow breathing, the odd glance around.
    p.spinePitch += idle * 0.012 * Math.sin(t * 1.5);
    p.hipRoll += idle * 0.03 * Math.sin(t * 0.35);
    p.headYaw += idle * 0.4 * Math.sin(t * 0.31) * Math.max(0, Math.sin(t * 0.17));
    p.hipOut[0] += idle * 0.06;
    p.hipOut[1] += idle * 0.05;
    p.elbow[0] += idle * 0.1;
    p.plant();
  }
  if (m.wave) {
    p.arm[1] = 0.45;
    p.armOut[1] = 2.25 + 0.12 * Math.sin(t * 11);
    p.elbow[1] = 0.75 + 0.35 * Math.sin(t * 11);
    p.headYaw = 0;
  }
  p.hipYaw += rig.strafe;
  p.spineYaw -= rig.strafe;

  const gun = m.gun ?? null, pitch = m.pitch ?? 0, kick = clamp(m.kick ?? 0, 0, 1);
  for (const id of ["pistol", "smg", "shotgun"] as const) rig.guns[id].group.visible = gun === id;
  rig.ready += ((gun && m.ready ? 1 : 0) - rig.ready) * (1 - Math.exp(-(m.ready ? 24 : 7) * dt));
  rig.fists += ((!gun && (m.guard || m.swing || m.block) ? 1 : 0) - rig.fists) * (1 - Math.exp(-14 * dt));
  if (gun) poseGun(rig, gun, pitch, kick, m);
  else if (rig.fists > 0.01) poseFists(rig, m);
  const flinch = m.flinch ?? 0;
  if (flinch > 0) {
    p.spinePitch += 0.24 * flinch;
    p.spineYaw += 0.2 * flinch;
    p.headPitch += 0.2 * flinch;
  }
  applyPose(rig);
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Smooth 0 → 1 → 0 bump over `t` in [a, b]. */
const bump = (t: number, a: number, b: number): number => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

/** Both arms carry the gun: low while moving about, up and tracking the reticle when fighting. */
function poseGun(rig: CharacterRig, id: GunId, pitch: number, kick: number, m: HeroMotion): void {
  const p = rig.pose, r = rig.ready, long = id !== "pistol", g = rig.guns[id];
  const bob = rig.move * 0.035 * Math.sin(rig.phase * 2) * (1 - r * 0.6);
  // Leaning into the aim keeps the arms in line with the shot when looking up or down.
  const lean = clamp(pitch, -0.9, 0.9) * 0.35 * r;
  p.spinePitch = mix(p.spinePitch, 0.04, r) - lean;
  const up = Math.PI / 2 + clamp(pitch, -0.95, 0.95) - lean + p.spinePitch;
  p.spineYaw = mix(p.spineYaw, long ? 0.42 - rig.strafe : 0.12 - rig.strafe, r);
  p.headYaw = mix(p.headYaw * 0.4, long ? -0.42 : -0.12, r);
  p.headPitch = mix(p.headPitch, -clamp(pitch, -0.6, 0.6) * 0.5, r);
  if (long) {
    // Stock in the shoulder: elbow bent, support hand out on the fore-end.
    const elbow = mix(1.05, id === "smg" ? 0.5 : 0.34, r) + 0.2 * kick;
    p.elbow[1] = elbow;
    p.arm[1] = mix(0.12, up - elbow + 0.14 * kick, r) + bob;
    p.armOut[1] = mix(0.02, 0.34, r);
    p.arm[0] = mix(0.6, up - 0.36, r) + bob - 0.06 * kick;
    p.elbow[0] = mix(0.95, 0.5, r) + 0.14 * kick;
    p.armOut[0] = mix(-0.42, id === "smg" ? -0.42 : -0.3, r);
  } else {
    p.elbow[1] = mix(0.5, 0.1, r) + 0.3 * kick;
    p.arm[1] = mix(0.28, up - 0.1 + 0.06 * kick, r) + bob;
    p.armOut[1] = mix(0.12, 0.1, r);
    p.arm[0] = mix(p.arm[0], up - 0.22, r);
    p.elbow[0] = mix(p.elbow[0], 0.32 + 0.24 * kick, r);
    p.armOut[0] = mix(p.armOut[0], -0.72, r);
  }

  g.slide.position.y = g.rest + g.travel * clamp(m.cycle ?? 0, 0, 1);
  if (g.mag) g.mag.visible = true;
  if (m.reload !== undefined) {
    const t = m.reload, tilt = bump(t, 0, 1);
    p.headPitch += 0.22 * tilt;
    p.arm[1] = mix(p.arm[1], long ? 0.35 : 0.95, Math.min(1, tilt * 1.5));
    p.elbow[1] = mix(p.elbow[1], long ? 1.1 : 0.75, Math.min(1, tilt * 1.5));
    if (id === "shotgun") {
      // One shell: hand to the belt, then up into the tube.
      const feed = Math.sin(t * Math.PI);
      p.arm[0] = mix(0.05, 0.72, feed);
      p.elbow[0] = mix(0.85, 1.25, feed);
      p.armOut[0] = mix(0.12, -0.4, feed);
    } else {
      const away = bump(t, 0.12, 0.62);
      p.arm[0] = mix(0.7, -0.05, away);
      p.elbow[0] = mix(1.2, 0.7, away);
      p.armOut[0] = mix(-0.42, 0.14, away);
      if (g.mag) g.mag.visible = t < 0.16 || t > 0.52;
      if (t > 0.74) g.slide.position.y = g.rest + g.travel * bump(t, 0.74, 0.98);
    }
  }
  if (!m.airborne) p.plant();
}

/** Boxing stance, straight punches, a full-body haymaker, and a high guard. */
function poseFists(rig: CharacterRig, m: HeroMotion): void {
  const p = rig.pose, f = rig.fists, sway = Math.sin(rig.time * 5) * 0.04;
  for (const k of [0, 1]) {
    p.arm[k] = mix(p.arm[k], (k ? 0.72 : 0.95) + sway * (k ? 1 : -1), f);
    p.elbow[k] = mix(p.elbow[k], 1.85, f);
    p.armOut[k] = mix(p.armOut[k], -0.12, f);
  }
  p.spinePitch = mix(p.spinePitch, 0.14, f);
  p.spineYaw = mix(p.spineYaw, -0.28 - rig.strafe, f);
  p.headYaw = mix(p.headYaw, 0.2, f);
  if (rig.move < 0.4) {
    const s = f * (1 - rig.move);
    p.hip[0] = mix(p.hip[0], 0.34, s);
    p.knee[0] = mix(p.knee[0], 0.38, s);
    p.hip[1] = mix(p.hip[1], -0.2, s);
    p.knee[1] = mix(p.knee[1], 0.34, s);
    p.foot[0] = p.hip[0] - p.knee[0];
    p.foot[1] = p.hip[1] - p.knee[1];
  }
  if (m.block) {
    for (const k of [0, 1]) {
      p.arm[k] = 1.25;
      p.elbow[k] = 2.05;
      p.armOut[k] = -0.42;
    }
    p.spinePitch = 0.26;
    p.headPitch = 0.22;
    p.spineYaw = -rig.strafe;
  }
  const w = m.swing;
  if (w) {
    // Wind up, snap out at the moment of contact, recover.
    const out = w.t < w.at ? Math.pow(w.t / w.at, 2.4) : Math.pow(1 - (w.t - w.at) / (1 - w.at), 1.4);
    const wind = w.t < w.at ? Math.sin((w.t / w.at) * Math.PI) : 0, side = w.arm ? 1 : -1, reach = w.heavy ? 0.62 : 0.4;
    p.arm[w.arm] = mix(p.arm[w.arm], 1.5, out) - wind * (w.heavy ? 0.9 : 0.3);
    p.elbow[w.arm] = mix(p.elbow[w.arm], w.heavy ? 0.55 : 0.06, out);
    p.armOut[w.arm] = mix(p.armOut[w.arm], w.heavy ? 0.1 : -0.16, out) + wind * (w.heavy ? 0.75 : 0.1);
    p.spineYaw = side * (reach * out - (w.heavy ? 0.6 : 0.25) * wind) - rig.strafe;
    p.hipYaw += side * reach * 0.35 * out;
    p.spinePitch = 0.12 + (w.heavy ? 0.3 : 0.14) * out;
    p.headYaw = -p.spineYaw * 0.7;
  }
  if (!m.airborne) p.plant();
}

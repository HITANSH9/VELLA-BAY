import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Builder } from "./buildings";
import { GeoBucket, rgb, type RGB } from "./geo";
import { buildGun } from "./guns";
import { KERB, SHOP, SHOPS } from "./layout";
import type { GunId } from "./weapons";

/**
 * Vela Arms: walk-in gun shops. One building is modelled once and stands in every site.
 * The room is lit by baked light (its own lamps, worked out per vertex), so it stays warm and
 * bright under a roof the sun never reaches, and costs nothing per frame.
 */

const W = SHOP.w / 2, D = SHOP.d / 2, H = SHOP.h, F = KERB + 0.03;
const DOOR = 1.75;

const INK = rgb("#17191b"), CHAR = rgb("#24282a"), BRASS = rgb("#c8923f"), WALNUT = rgb("#6d4526"), OAK = rgb("#9a6a3d"), CREAM = rgb("#efe4cd");
const glow = (hex: string, k: number): RGB => rgb(hex, k);

/** Lamps in the room: x, y, z, strength. Warm white. */
const LAMPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-3.6, 4.1, 2.4, 1.15], [3.6, 4.1, 2.4, 1.15], [-3.6, 4.1, -1.4, 1.2], [3.6, 4.1, -1.4, 1.2], [0, 3.5, -4.6, 0.95], [-4, 2.4, -4.7, 0.6], [4, 2.4, -4.7, 0.6],
];
const WARM = [1, 0.86, 0.68] as const;

function bake(geo: THREE.BufferGeometry, gain = 1): THREE.BufferGeometry {
  const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let l = 0.3;
    for (const [lx, ly, lz, s] of LAMPS) {
      const dx = lx - x, dy = ly - y, dz = lz - z, d = Math.hypot(dx, dy, dz) || 0.01;
      const f = (dx * n.getX(i) + dy * n.getY(i) + dz * n.getZ(i)) / d;
      l += (s * Math.max(0, f * 0.78 + 0.22)) / (1 + d * d * 0.09);
    }
    // Corners gather shade.
    l *= 0.72 + 0.28 * Math.min(1, (y - F) / 0.7) * Math.min(1, (W - Math.abs(x)) / 0.8 + 0.35);
    c.setXYZ(i, c.getX(i) * l * WARM[0] * gain, c.getY(i) * l * WARM[1] * gain, c.getZ(i) * l * WARM[2] * gain);
  }
  return geo;
}

/** Side on to the viewer in front of a wall (sights up), or lying on its side; muzzle to −x either way. */
const HUNG = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
const LAID = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1)));
const UP = new THREE.Vector3(0, 1, 0);

/** A gun as plain coloured triangles with its middle at `at`. */
function gunShape(id: GunId, scale: number, at: THREE.Vector3, turn: THREE.Quaternion, paint: (c: THREE.Color) => RGB): THREE.BufferGeometry {
  const g = buildGun(id).group, parts: THREE.BufferGeometry[] = [];
  g.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(g), mid = box.getCenter(new THREE.Vector3());
  const m = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(scale, scale, scale)).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z));
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const q = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(m, o.matrixWorld));
    const c = paint((o.material as THREE.MeshStandardMaterial).color), n = q.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(c, i * 3);
    q.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(q);
  });
  return mergeGeometries(parts) as THREE.BufferGeometry;
}

/** Guns hang muzzle-left; steel is lifted so it reads against the dark slats. */
const lit = (c: THREE.Color): RGB => [c.r * 6 + 0.075, c.g * 6 + 0.08, c.b * 6 + 0.088];

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d") as CanvasRenderingContext2D;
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

function signMaterial(g: CanvasRenderingContext2D, power: number, transparent = false): THREE.MeshBasicMaterial {
  const map = new THREE.CanvasTexture(g.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map, color: new THREE.Color(power, power, power), transparent, alphaTest: transparent ? 0.1 : 0 });
}

function fascia(): THREE.MeshBasicMaterial {
  const g = canvas(2048, 256);
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, "#1b1d1f");
  bg.addColorStop(1, "#0c0d0e");
  g.fillStyle = bg;
  g.fillRect(0, 0, 2048, 256);
  g.fillStyle = "#c8923f";
  g.fillRect(0, 0, 2048, 7);
  g.fillRect(0, 249, 2048, 7);
  for (const flip of [1, -1]) {
    g.save();
    g.translate(flip > 0 ? 96 : 1952, 52);
    g.scale(2.15 * flip, 2.15);
    pistolPath(g);
    g.fillStyle = "#f3a23c";
    g.shadowColor = "rgba(243,162,60,0.75)";
    g.shadowBlur = 26;
    g.fill("evenodd");
    g.restore();
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "rgba(255,190,96,0.65)";
  g.shadowBlur = 24;
  g.fillStyle = "#ffe6bb";
  g.font = "400 158px Anton, Impact, sans-serif";
  g.letterSpacing = "20px";
  g.fillText("VELA ARMS", 1032, 104);
  g.shadowBlur = 0;
  g.fillStyle = "#d9a75a";
  g.font = "800 35px Manrope, Arial, sans-serif";
  g.letterSpacing = "15px";
  g.fillText("GUNS  ·  AMMUNITION  ·  ARMOUR", 1032, 216);
  return signMaterial(g, 1.25);
}

/** Round lit sign with the pistol mark, for the pole outside and the wall behind the counter. */
function badge(): THREE.MeshBasicMaterial {
  const g = canvas(512, 512);
  g.fillStyle = "#101213";
  g.beginPath();
  g.arc(256, 256, 254, 0, 7);
  g.fill();
  g.strokeStyle = "#f3a23c";
  g.lineWidth = 18;
  g.beginPath();
  g.arc(256, 256, 236, 0, 7);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.arc(256, 256, 214, 0, 7);
  g.stroke();
  g.save();
  g.translate(98, 136);
  g.scale(3.15, 3.15);
  pistolPath(g);
  g.fillStyle = "#ffc873";
  g.fill("evenodd");
  g.restore();
  g.textAlign = "center";
  g.fillStyle = "#ffe6bb";
  g.font = "400 62px Anton, Impact, sans-serif";
  g.fillText("VELA ARMS", 256, 424);
  return signMaterial(g, 1.2, true);
}

function poster(kind: 0 | 1 | 2): THREE.MeshBasicMaterial {
  const g = canvas(384, 512);
  g.textAlign = "center";
  if (kind === 0) {
    g.fillStyle = "#e9dcc0";
    g.fillRect(0, 0, 384, 512);
    for (let k = 6; k > 0; k--) {
      g.fillStyle = k > 3 ? (k % 2 ? "#e9dcc0" : "#1b1d1f") : k % 2 ? "#d2452c" : "#1b1d1f";
      g.beginPath();
      g.arc(192, 220, k * 28, 0, 7);
      g.fill();
    }
    g.fillStyle = "#0c0d0e";
    for (const [x, y] of [[186, 212], [201, 224], [190, 236], [226, 196]]) {
      g.beginPath();
      g.arc(x, y, 6, 0, 7);
      g.fill();
    }
    g.fillStyle = "#1b1d1f";
    g.font = "400 58px Anton, Impact, sans-serif";
    g.fillText("STEADY HANDS", 192, 470, 350);
  } else if (kind === 1) {
    g.fillStyle = "#b63d23";
    g.fillRect(0, 0, 384, 512);
    g.fillStyle = "#ffe6bb";
    g.font = "400 118px Anton, Impact, sans-serif";
    g.fillText("STAY", 192, 190);
    g.fillText("ARMED", 192, 320, 340);
    g.font = "800 24px Manrope, Arial, sans-serif";
    g.fillText("AMMUNITION BY THE BOX", 192, 392);
    g.fillRect(40, 424, 304, 6);
  } else {
    g.fillStyle = "#173b3d";
    g.fillRect(0, 0, 384, 512);
    g.fillStyle = "#e6c07a";
    g.font = "400 74px Anton, Impact, sans-serif";
    g.fillText("BODY", 192, 110);
    g.fillText("ARMOUR", 192, 190);
    g.fillStyle = "#0e1516";
    g.beginPath();
    g.moveTo(112, 236);
    g.lineTo(160, 226);
    g.quadraticCurveTo(192, 262, 224, 226);
    g.lineTo(272, 236);
    g.lineTo(262, 300);
    g.lineTo(276, 426);
    g.lineTo(108, 426);
    g.lineTo(122, 300);
    g.fill();
    g.fillStyle = "#e6c07a";
    g.fillRect(140, 316, 104, 6);
    g.fillRect(140, 352, 104, 6);
    g.fillRect(140, 388, 104, 6);
    g.font = "800 22px Manrope, Arial, sans-serif";
    g.fillText("TAKES THE WORST OF IT", 192, 472);
  }
  return signMaterial(g, 0.72);
}

export interface Shops {
  /** Hide the furnishings of shops nobody is near. */
  update(x: number, z: number): void;
}

export function buildShops(parent: THREE.Object3D, city: Builder, solidPost: (x: number, z: number, r: number) => void): Shops {
  const out = new GeoBucket(), room = new GeoBucket(), light = new GeoBucket(), glass = new GeoBucket();
  const top = F + H, wall = 0.3;

  /* ---------------- shell ---------------- */
  const face = (x: number, z: number, w: number, d: number, y0 = KERB, h = H + 0.9, col: RGB = CHAR): void => out.box(x, y0, z, w, h, d, col, { uv: 3 });
  face(0, -D + wall / 2, SHOP.w, wall);
  for (const s of [-1, 1]) {
    face(s * (W - wall / 2), 0, wall, SHOP.d);
    // Front corners and the piers beside the door.
    face(s * (W - 0.5), D - wall / 2, 1, wall);
    face(s * (DOOR + 0.2), D - wall / 2, 0.4, wall, KERB, 3.25, INK);
    // Low wall under each window, brass cill on top.
    face(s * ((DOOR + 0.4 + W - 1) / 2), D - wall / 2, W - 1 - DOOR - 0.4, wall, KERB, 0.5, INK);
    out.box(s * ((DOOR + 0.4 + W - 1) / 2), KERB + 0.5, D - 0.13, W - 1 - DOOR - 0.4, 0.05, 0.34, BRASS);
    const a = s * (DOOR + 0.4), b = s * (W - 1), x0 = Math.min(a, b), x1 = Math.max(a, b);
    glass.quad([x0, KERB + 0.55, D - 0.12], [x1, KERB + 0.55, D - 0.12], [x1, KERB + 3.25, D - 0.12], [x0, KERB + 3.25, D - 0.12], 0, 0, 1, 1);
    for (let k = 1; k < 3; k++) out.box(x0 + ((x1 - x0) * k) / 3, KERB + 0.55, D - 0.13, 0.07, 2.7, 0.1, BRASS);
    // Ribs along the sides, with a lit line at the foot of the parapet.
    for (let z = -D + 0.6; z < D; z += 1.2) out.box(s * (W + 0.05), KERB, z, 0.12, H + 0.9, 0.18, INK);
    light.box(s * (W + 0.04), KERB + H + 0.55, 0, 0.06, 0.06, SHOP.d - 0.4, glow("#ffb554", 1.5));
    // Wall lamps either side of the door.
    out.box(s * (DOOR + 0.2), KERB + 2.2, D + 0.08, 0.16, 0.5, 0.16, BRASS);
    light.box(s * (DOOR + 0.2), KERB + 2.27, D + 0.09, 0.1, 0.36, 0.18, glow("#ffd59a", 2.2));
  }
  // Lintel and fascia.
  face(0, D - wall / 2, SHOP.w, wall, KERB + 3.25, H + 0.9 - 3.25);
  out.box(0, KERB + 3.3, D + 0.22, SHOP.w + 0.1, 1.75, 0.5, INK, { bottom: true });
  out.box(0, KERB + 3.14, D + 0.75, 5.2, 0.14, 1.5, INK, { bottom: true });
  out.box(0, KERB + 3.13, D + 1.5, 5.3, 0.18, 0.06, BRASS);
  light.box(0, KERB + 3.1, D + 0.75, 4.6, 0.04, 0.1, glow("#ffe2b4", 2.4), { bottom: true });
  // Roof, parapet cap and plant.
  out.box(0, top + 0.02, 0, SHOP.w - 0.1, 0.16, SHOP.d - 0.1, rgb("#55524d"));
  for (const s of [-1, 1]) {
    out.box(s * (W - 0.14), KERB + H + 0.9, 0, 0.42, 0.09, SHOP.d + 0.14, BRASS);
    out.box(0, KERB + H + 0.9, s * (D - 0.14), SHOP.w + 0.14, 0.09, 0.42, BRASS);
  }
  out.box(-3.2, top + 0.18, -2.5, 2.2, 1.1, 1.5, rgb("#8d9290"));
  out.box(-3.2, top + 1.28, -2.5, 1.7, 0.12, 1, INK);
  out.box(2.6, top + 0.18, -3.4, 1.1, 0.7, 1.1, rgb("#a0a4a0"));
  // Pole sign at the street corner of the building.
  const px = W + 1.1, pz = D - 0.9;
  out.cyl(px, KERB, pz, 0.32, 0.26, 0.4, 14, INK);
  out.cyl(px, KERB, pz, 0.13, 0.11, 8.4, 12, CHAR);
  out.box(px, KERB + 7.7, pz, 0.4, 0.24, 0.4, BRASS);
  // Drum behind the two round faces, its axis along z.
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2, b = ((k + 1) / 28) * Math.PI * 2, r = 1.62, y = KERB + 9.2;
    out.quad([px + Math.sin(a) * r, y + Math.cos(a) * r, pz + 0.2], [px + Math.sin(b) * r, y + Math.cos(b) * r, pz + 0.2], [px + Math.sin(b) * r, y + Math.cos(b) * r, pz - 0.2], [px + Math.sin(a) * r, y + Math.cos(a) * r, pz - 0.2], 0, 0, 0.2, 0.2, BRASS);
  }
  // Door mat and bollards, so nobody drives through the front.
  out.box(0, KERB, D + 0.8, 2.6, 0.025, 1.3, rgb("#3a2f26"));
  for (const x of [-1.05, 1.05]) {
    out.cyl(x, KERB, D + 1.75, 0.13, 0.13, 0.85, 12, INK);
    out.cyl(x, KERB + 0.66, D + 1.75, 0.137, 0.137, 0.1, 12, BRASS, false);
  }

  /* ---------------- room: floor, walls, ceiling ---------------- */
  const iw = W - wall, id = D - wall;
  for (let i = 0, x = -iw; x < iw - 0.01; x += 0.4, i++) for (let j = 0, z = -id - (i % 3) * 0.5; z < id; z += 1.5, j++) {
    const k = 0.42 + (((i * 7 + j * 13) % 5) / 5) * 0.16, z0 = Math.max(-id, z), z1 = Math.min(D, z + 1.49);
    if (z1 > z0) room.floor(x + 0.004, z0, Math.min(iw, x + 0.396), z1, F, 1, [OAK[0] * k, OAK[1] * k, OAK[2] * k]);
  }
  room.floor(-iw, -id, iw, D, F - 0.012, 1, [0.01, 0.008, 0.006]);
  // Slatted walls: horizontal boards with a dark gap, cut into short lengths so the light falls off along them.
  const boards = (P: (t: number, y: number) => readonly [number, number, number], len: number, col: RGB): void => {
    const n = Math.ceil(len / 1.1);
    for (let y = F, r = 0; y < top - 0.05; y += 0.3, r++) for (let k = 0; k < n; k++) {
      const t0 = (k / n) * len, t1 = ((k + 1) / n) * len, y1 = Math.min(top, y + 0.27), s = 0.88 + ((r * 5 + k * 3) % 4) * 0.05;
      room.quad(P(t0, y), P(t1, y), P(t1, y1), P(t0, y1), 0, 0, 1, 1, [col[0] * s, col[1] * s, col[2] * s]);
    }
  };
  boards((t, y) => [-iw + t, y, -id + 0.02], iw * 2, rgb("#3d4243"));
  boards((t, y) => [-iw + 0.02, y, id - t], id * 2, rgb("#7d5230"));
  boards((t, y) => [iw - 0.02, y, -id + t], id * 2, rgb("#7d5230"));
  for (const s of [-1, 1]) {
    // Inside faces of the front wall and piers.
    room.quad([s > 0 ? iw : -W + 1, F, id - 0.02], [s > 0 ? W - 1 : -iw, F, id - 0.02], [s > 0 ? W - 1 : -iw, top, id - 0.02], [s > 0 ? iw : -W + 1, top, id - 0.02], 0, 0, 1, 1, CHAR);
    room.quad([s * (DOOR + 0.2) + 0.2, F, id - 0.02], [s * (DOOR + 0.2) - 0.2, F, id - 0.02], [s * (DOOR + 0.2) - 0.2, 3.4, id - 0.02], [s * (DOOR + 0.2) + 0.2, 3.4, id - 0.02], 0, 0, 1, 1, INK);
  }
  room.quad([iw, KERB + 3.25, id - 0.03], [-iw, KERB + 3.25, id - 0.03], [-iw, top, id - 0.03], [iw, top, id - 0.03], 0, 0, 1, 1, CHAR);
  for (let x = -iw; x < iw - 0.01; x += iw / 5) for (let z = -id; z < id - 0.01; z += id / 4) room.quad([x, top, z], [x + iw / 5, top, z], [x + iw / 5, top, z + id / 4], [x, top, z + id / 4], 0, 0, 1, 1, rgb("#2a2623"));
  for (let k = 0; k < 6; k++) room.box(0, top - 0.24, -id + 1 + k * 1.95, iw * 2, 0.22, 0.16, WALNUT, { bottom: true, top: false });
  for (const [x, z] of [[-3.6, 2.4], [3.6, 2.4], [-3.6, -1.4], [3.6, -1.4]]) {
    room.box(x, top - 0.4, z, 2.6, 0.1, 0.26, INK, { bottom: true });
    light.box(x, top - 0.42, z, 2.5, 0.03, 0.16, glow("#ffe9c9", 2.6), { bottom: true });
  }

  /* ---------------- counter ---------------- */
  const cz = SHOP.counterZ, cw = iw * 2;
  for (let x = -iw; x < iw - 0.01; x += cw / 12) {
    room.box(x + cw / 24, F, cz, cw / 12, 0.42, 0.95, WALNUT, { top: false });
    room.box(x + cw / 24, F + 0.42, cz - 0.42, cw / 12, 0.62, 0.08, WALNUT);
    room.floor(x, cz - 0.4, x + cw / 12, cz + 0.42, F + 0.44, 1, rgb("#8d1f16"));
    room.box(x + 0.02, F + 0.42, cz + 0.45, 0.03, 0.62, 0.03, BRASS);
  }
  room.box(0, F + 1.04, cz + 0.44, cw, 0.035, 0.07, BRASS);
  room.box(0, F + 1.04, cz - 0.4, cw, 0.05, 0.16, WALNUT);
  room.box(0, F + 0.06, cz + 0.482, cw, 0.05, 0.012, BRASS);
  light.box(0, F + 0.98, cz + 0.42, cw - 0.1, 0.025, 0.03, glow("#fff0d2", 2.2), { bottom: true });
  light.box(0, F + 0.03, cz + 0.49, cw - 0.1, 0.02, 0.02, glow("#ffae4a", 1.9));
  glass.quad([-iw, F + 1.075, cz + 0.47], [iw, F + 1.075, cz + 0.47], [iw, F + 1.075, cz - 0.4], [-iw, F + 1.075, cz - 0.4], 0, 0, 1, 1);
  glass.quad([-iw, F + 0.42, cz + 0.47], [iw, F + 0.42, cz + 0.47], [iw, F + 1.04, cz + 0.47], [-iw, F + 1.04, cz + 0.47], 0, 0, 1, 1);
  // Till, card reader and a rubber mat to put things down on.
  room.box(3.4, F + 1.08, cz - 0.05, 0.5, 0.12, 0.42, INK);
  room.box(3.4, F + 1.2, cz - 0.2, 0.44, 0.34, 0.05, CHAR);
  light.box(3.4, F + 1.23, cz - 0.17, 0.38, 0.27, 0.01, glow("#8fd6cf", 0.9));
  room.box(-0.1, F + 1.08, cz + 0.04, 1.3, 0.012, 0.6, rgb("#23352c"));

  /* ---------------- guns and stock ---------------- */
  const extra: THREE.BufferGeometry[] = [];
  const hang = (id: GunId, x: number, y: number, z: number, scale: number, ry = 0, flat = false): void => {
    extra.push(gunShape(id, scale, new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, ry).multiply(flat ? LAID : HUNG), lit));
  };
  const shelf = (x: number, y: number, z: number, w: number, d: number): void => {
    room.box(x, y, z, w, 0.05, d, WALNUT, { bottom: true });
    light.box(x, y - 0.03, z + d / 2 - 0.05, w - 0.06, 0.02, 0.03, glow("#ffc070", 2));
  };
  const back = -id + 0.16;
  // Back wall: framed racks of guns over shelves of ammunition.
  const racks: Array<[number, GunId[]]> = [[-4.65, ["shotgun", "shotgun", "smg", "smg"]], [4.65, ["smg", "shotgun", "smg", "shotgun"]]];
  for (const [x, guns] of racks) {
    room.box(x, F + 1.42, -id + 0.03, 3.7, 2.3, 0.05, rgb("#191b1c"));
    for (const s of [-1, 1]) room.box(x + s * 1.88, F + 1.36, -id + 0.08, 0.07, 2.42, 0.16, BRASS);
    room.box(x, F + 3.74, -id + 0.1, 3.84, 0.07, 0.2, BRASS);
    light.box(x, F + 3.7, -id + 0.15, 3.6, 0.03, 0.04, glow("#ffd79c", 2.4), { bottom: true });
    guns.forEach((gun, k) => {
      const y = F + 3.36 - k * 0.53;
      hang(gun, x, y, back, gun === "shotgun" ? 2.2 : 2.5);
      for (const s of [-0.55, 0.55]) room.box(x + s, y - 0.1, -id + 0.1, 0.03, 0.05, 0.12, BRASS);
    });
  }
  room.box(0, F + 1.5, -id + 0.03, 4.4, 2.1, 0.05, INK);
  for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) if (r === 0 || k !== 1) hang("pistol", -1.65 + k * 1.65, F + 1.78 + (1 - r) * 0.34 - r * 0.05, back, 2.3);
  for (const y of [0.18, 0.72]) {
    shelf(0, F + y, -id + 0.24, iw * 2 - 0.1, 0.46);
    // Boxes of rounds, brass-banded, in loose stacks.
    for (let k = 0; k < 46; k++) {
      const x = -iw + 0.35 + k * 0.28, h = (k * 7) % 5, c = [rgb("#a63a22"), rgb("#2d5a4d"), rgb("#c79a45"), rgb("#34506b"), CREAM][(k * 3 + Math.round(y * 9)) % 5];
      if ((k * 11 + Math.round(y * 5)) % 9 === 0) continue;
      for (let q = 0; q < 1 + (h > 2 ? 1 : 0) + (h === 4 ? 1 : 0); q++) {
        room.box(x, F + y + 0.05 + q * 0.125, -id + 0.25, 0.24, 0.12, 0.3, c);
        room.box(x, F + y + 0.085 + q * 0.125, -id + 0.402, 0.24, 0.035, 0.006, CREAM);
      }
    }
  }
  // In the glass counter: pistols on red felt with boxes between.
  for (let k = 0; k < 8; k++) {
    const x = -5.6 + k * 1.6;
    hang(k % 4 === 2 ? "smg" : "pistol", x, F + 0.49, cz + 0.08, 1.5, k % 2 ? 0.25 : -0.2, true);
    for (let q = 0; q < 2; q++) room.box(x + 0.72, F + 0.45 + q * 0.09, cz + 0.05, 0.2, 0.085, 0.14, q ? BRASS : rgb("#34506b"));
  }
  // Side walls: a long case each, with armour on the left and long guns on the right.
  for (const s of [-1, 1]) {
    const x = s * (iw - 0.36);
    for (let k = 0; k < 4; k++) {
      const z = -0.2 + k * 1.15;
      room.box(x, F, z, 0.7, 0.92, 1.13, WALNUT);
      room.box(x - s * 0.36, F + 0.12, z, 0.02, 0.66, 0.95, rgb("#54331b"));
      room.box(x - s * 0.38, F + 0.44, z, 0.02, 0.03, 0.24, BRASS);
    }
    room.box(x, F + 0.92, 1.52, 0.78, 0.05, 4.7, INK);
    light.box(x - s * 0.36, F + 0.04, 1.52, 0.02, 0.02, 4.5, glow("#ffae4a", 1.7));
    // Crates stacked on the case tops.
    for (let k = 0; k < 3; k++) {
      const z = 0.05 + k * 1.45;
      room.box(x, F + 0.97, z, 0.42, 0.26, 0.62, k % 2 ? rgb("#4d5a37") : rgb("#6b6a3f"));
      room.box(x - s * 0.212, F + 1.05, z, 0.01, 0.09, 0.4, CREAM);
    }
  }
  for (let k = 0; k < 2; k++) {
    // Vests on stands.
    const x = -iw + 0.36, z = 0.8 + k * 1.45, y = F + 0.97;
    room.box(x, y, z, 0.05, 0.3, 0.05, BRASS);
    room.box(x, y + 0.24, z, 0.26, 0.5, 0.46, k ? rgb("#2f3a33") : rgb("#262b31"));
    for (const s of [-1, 1]) room.box(x, y + 0.74, z + s * 0.15, 0.24, 0.12, 0.09, k ? rgb("#2f3a33") : rgb("#262b31"));
    for (let q = 0; q < 3; q++) room.box(x + 0.145, y + 0.3 + q * 0.13, z, 0.04, 0.1, 0.38, rgb("#454d42"));
  }
  for (let k = 0; k < 3; k++) hang(k === 1 ? "smg" : "shotgun", iw - 0.14, F + 2.62 - k * 0.5, 1.5, 2.3, -Math.PI / 2);
  room.box(iw - 0.05, F + 1.35, 1.5, 0.05, 1.65, 3.3, rgb("#191b1c"));

  /* ---------------- meshes ---------------- */
  const stock = mergeGeometries([bake(room.build()), ...extra.map((g) => bake(g, 1.15))].map((g) => {
    const plain = g.index ? g.toNonIndexed() : g;
    plain.deleteAttribute("uv");
    return plain;
  })) as THREE.BufferGeometry;
  const shell = out.build(), lights = light.build(), panes = glass.build();
  const outMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.12 });
  const roomMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfd2d2, roughness: 0.06, metalness: 0.4, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false });
  const signMat = fascia(), badgeMat = badge(), posters = [poster(0), poster(1), poster(2)];
  const wide = new THREE.PlaneGeometry(SHOP.w - 0.1, 1.68), round = new THREE.CircleGeometry(1.56, 40), sheet = new THREE.PlaneGeometry(1.05, 1.4);

  const rooms: Array<{ x: number; z: number; node: THREE.Object3D }> = [];
  for (const s of SHOPS) {
    const g = new THREE.Group(), inner = new THREE.Group();
    g.name = "vela-arms";
    g.position.set(s.x, 0, s.z);
    const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, ry = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      to.add(m);
      return m;
    };
    const body = add(g, shell, outMat);
    body.castShadow = body.receiveShadow = true;
    add(g, lights, lightMat);
    add(g, wide, signMat, 0, KERB + 4.17, D + 0.48);
    add(g, round, badgeMat, px, KERB + 9.2, pz + 0.21);
    add(g, round, badgeMat, px, KERB + 9.2, pz - 0.21, Math.PI);
    add(inner, stock, roomMat);
    add(inner, panes, glassMat).renderOrder = 3;
    add(inner, round, badgeMat, 0, F + 3.15, -id + 0.09).scale.setScalar(0.42);
    add(inner, sheet, posters[0], -iw + 0.03, F + 2.75, -1.1, Math.PI / 2);
    add(inner, sheet, posters[2], -iw + 0.03, F + 2.75, 0.9, Math.PI / 2);
    add(inner, sheet, posters[1], -iw + 0.03, F + 2.75, 2.9, Math.PI / 2);
    add(inner, sheet, posters[0], iw - 0.03, F + 2.75, -1.1, -Math.PI / 2);
    add(inner, sheet, posters[1], iw - 0.03, F + 2.75, 4.3, -Math.PI / 2);
    g.add(inner);
    g.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    parent.add(g);
    rooms.push({ x: s.x, z: s.z, node: inner });

    /* ---------------- what you bump into ---------------- */
    const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void => {
      city.colliders.push({ minX: s.x + x0, maxX: s.x + x1, minZ: s.z + z0, maxZ: s.z + z1, minY: y0, maxY: y1 });
    };
    box(-W, W, -D, -D + wall, 0, top + 0.9);
    box(-W, -W + wall, -D, D, 0, top + 0.9);
    box(W - wall, W, -D, D, 0, top + 0.9);
    box(-W, -DOOR, D - wall, D, 0, top + 0.9);
    box(DOOR, W, D - wall, D, 0, top + 0.9);
    box(-W, W, D - wall, D, KERB + 3.25, top + 0.9);
    box(-W, W, -D, D, top, top + 0.4);
    box(-iw, iw, cz - 0.48, cz + 0.48, 0, F + 1.08);
    box(-iw, -iw + 0.74, -0.8, 3.9, 0, F + 1);
    box(iw - 0.74, iw, -0.8, 3.9, 0, F + 1);
    for (const x of [-1.05, 1.05]) solidPost(s.x + x, s.z + D + 1.75, 0.16);
    solidPost(s.x + px, s.z + pz, 0.3);
  }

  return {
    update(x, z) {
      for (const r of rooms) r.node.visible = Math.abs(r.x - x) < 120 && Math.abs(r.z - z) < 120;
    },
  };
}

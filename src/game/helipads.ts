import * as THREE from "three";
import { type ChunkedGeo, rgb, WHITE } from "./geo";
import { HELIPADS, type HelipadSite } from "./layout";

/** One landing pad: deck, touchdown circle, H, edge lights and a windsock, at height `y`. */
export function buildHelipad(group: THREE.Object3D, geo: ChunkedGeo, p: HelipadSite, y: number, sock: readonly [number, number], opts: { cross?: boolean; plinth?: number } = {}): void {
  const g = geo.at("trim", p.x, p.z), metal = geo.at("metal", p.x, p.z), n = 40;
  const deck = rgb("#4d5356"), yellow = rgb("#f0b429"), red = rgb("#c8372a"), drop = opts.plinth ?? 0.12;
  // Roof pads stand on a raised steel deck; ground pads are cast flush.
  g.cyl(p.x, y - drop, p.z, p.r + (p.roof ? 0.35 : 1.4), p.r, drop, n, deck);
  const ring = (r0: number, r1: number, h: number, col: readonly [number, number, number], from = 0, to = n): void => {
    for (let k = from; k < to; k++) {
      const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
      const P = (t: number, r: number): [number, number, number] => [p.x + Math.sin(t) * r, y + h, p.z + Math.cos(t) * r];
      g.quad(P(a, r1), P(b, r1), P(b, r0), P(a, r0), 0, 0, 1, 1, col);
    }
  };
  ring(p.r - 0.5, p.r - 0.12, 0.014, WHITE);
  ring(p.r * 0.56, p.r * 0.56 + 0.36, 0.014, yellow);
  if (opts.cross) {
    // Hospital pads carry a white cross with the H in red.
    g.box(p.x, y + 0.004, p.z, 6.6, 0.012, 2.5, WHITE);
    g.box(p.x, y + 0.003, p.z, 2.5, 0.012, 6.6, WHITE);
  }
  const ink = opts.cross ? red : WHITE, s = opts.cross ? 0.62 : 1;
  for (const k of [-1, 1]) g.box(p.x + k * 1.25 * s, y + 0.014, p.z, 0.62 * s, 0.012, 3.9 * s, ink);
  g.box(p.x, y + 0.014, p.z, 2 * s, 0.012, 0.62 * s, ink);
  // Edge lights, and a safety net round the roof ones.
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, x = p.x + Math.sin(a) * (p.r - 0.02), z = p.z + Math.cos(a) * (p.r - 0.02);
    metal.cyl(x, y, z, 0.09, 0.07, 0.08, 8, rgb("#2b2f31"));
    geo.at("trim", p.x, p.z).cyl(x, y + 0.08, z, 0.06, 0.04, 0.07, 8, k % 4 ? [0.35, 2.4, 0.7] : [2.6, 1.7, 0.4]);
    if (!p.roof) continue;
    const b = ((k + 1) / 16) * Math.PI * 2, R = p.r + 1.25;
    const P = (t: number, r: number, h: number): [number, number, number] => [p.x + Math.sin(t) * r, y + h, p.z + Math.cos(t) * r];
    metal.quad(P(a, R, 0.12), P(b, R, 0.12), P(b, p.r + 0.3, -0.1), P(a, p.r + 0.3, -0.1), 0, 0, 1, 1, rgb("#8f9696"));
  }
  // Windsock: a mast and a striped, tapering sleeve blowing inland.
  const [sx, sz] = sock;
  metal.cyl(sx, y - 0.1, sz, 0.08, 0.05, 4.6, 8, rgb("#d8dadb"));
  const cone = new THREE.CylinderGeometry(0.16, 0.34, 2.3, 12, 5, true).rotateZ(-Math.PI / 2).translate(1.15, 0, 0).toNonIndexed();
  const at = cone.attributes.position, col = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i += 3) {
    const band = Math.floor(((at.getX(i) + at.getX(i + 1) + at.getX(i + 2)) / 3 / 2.3) * 5) % 2;
    for (let k = 0; k < 3; k++) col.set(band ? [0.9, 0.88, 0.82] : [0.85, 0.2, 0.06], (i + k) * 3);
  }
  cone.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(cone, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }));
  m.position.set(sx, y + 4.35, sz);
  m.rotation.set(0, -0.5, -0.16);
  m.castShadow = true;
  group.add(m);
}

export const PADS: ReadonlyArray<HelipadSite> = Object.values(HELIPADS);

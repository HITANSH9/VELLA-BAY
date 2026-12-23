import * as THREE from "three";
import type { GunId } from "./weapons";

/** The three guns, modelled once and shared by the hero, the shop walls and the shop counter. */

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
export function buildGun(id: GunId): Gun {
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
  return { group: g, tip, port, slide, mag, travel, rest: slide.position.y };
}

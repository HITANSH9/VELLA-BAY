import * as THREE from "three";
import { groundY } from "./terrain";

/** Boxes left behind by armed people: ammunition and first aid. */

export type PickupKind = "ammo" | "health";

interface Pickup {
  kind: PickupKind;
  node: THREE.Group;
  life: number;
  age: number;
  y: number;
}

const CAP = 14;
const LIFE = 50;

export class PickupSystem {
  private readonly group = new THREE.Group();
  private readonly items: Pickup[] = [];
  private readonly made: Record<PickupKind, THREE.Group>;

  constructor(scene: THREE.Scene) {
    this.group.name = "pickups";
    scene.add(this.group);
    const box = new THREE.BoxGeometry(1, 1, 1), disc = new THREE.RingGeometry(0.34, 0.42, 28).rotateX(-Math.PI / 2);
    const build = (body: number, trim: number): THREE.Group => {
      const g = new THREE.Group(), lift = new THREE.Group();
      const part = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, glow = 0): void => {
        const m = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color, roughness: 0.55, emissive: color, emissiveIntensity: glow }));
        m.scale.set(w, h, d);
        m.position.set(x, y, z);
        m.castShadow = true;
        lift.add(m);
      };
      part(0.34, 0.2, 0.22, 0, 0, 0, body);
      part(0.36, 0.035, 0.24, 0, 0.085, 0, trim, 0.35);
      if (trim === 0xe2483c) {
        part(0.13, 0.04, 0.225, 0, -0.01, 0, trim, 0.4);
        part(0.04, 0.13, 0.226, 0, -0.01, 0, trim, 0.4);
      } else for (const x of [-0.08, 0, 0.08]) part(0.035, 0.09, 0.226, x, -0.02, 0, trim, 0.35);
      const ring = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: trim, transparent: true, opacity: 0.75, depthWrite: false }));
      ring.position.y = 0.03;
      g.add(lift, ring);
      return g;
    };
    this.made = { ammo: build(0x39452f, 0xf3a23c), health: build(0xece6da, 0xe2483c) };
  }

  drop(x: number, z: number, kind: PickupKind): void {
    if (this.items.length >= CAP) this.group.remove((this.items.shift() as Pickup).node);
    const node = this.made[kind].clone(), y = groundY(x, z);
    node.position.set(x, y, z);
    this.group.add(node);
    this.items.push({ kind, node, life: LIFE, age: 0, y });
  }

  /** Spin and bob; hand over whatever is in reach if `take` accepts it. */
  update(dt: number, x: number, z: number, take: ((kind: PickupKind) => boolean) | null): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const p = this.items[i], lift = p.node.children[0];
      p.age += dt;
      p.life -= dt;
      lift.position.y = 0.42 + Math.sin(p.age * 2.6) * 0.05;
      lift.rotation.y = p.age * 1.6;
      // Blink before it goes.
      p.node.visible = p.life > 6 || p.life % 0.4 > 0.14;
      const near = p.age > 0.5 && Math.hypot(p.node.position.x - x, p.node.position.z - z) < 1.35;
      if (p.life > 0 && !(near && take?.(p.kind))) continue;
      this.group.remove(p.node);
      this.items.splice(i, 1);
    }
  }

  clear(): void {
    this.items.length = 0;
    this.group.clear();
  }

  dispose(): void {
    this.clear();
    for (const g of Object.values(this.made)) g.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.group.parent?.remove(this.group);
  }
}

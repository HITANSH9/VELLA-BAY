import * as THREE from "three";
import { groundY } from "./terrain";

/** Money dropped in the street. Guns and ammunition only come from the shops. */

interface Drop {
  amount: number;
  node: THREE.Group;
  life: number;
  age: number;
}

const CAP = 14;
const LIFE = 50;

export class PickupSystem {
  private readonly group = new THREE.Group();
  private readonly items: Drop[] = [];
  private readonly wad = new THREE.Group();

  constructor(scene: THREE.Scene) {
    this.group.name = "pickups";
    scene.add(this.group);
    const box = new THREE.BoxGeometry(1, 1, 1), lift = new THREE.Group();
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, glow: number, turn = 0): void => {
      const m = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive: color, emissiveIntensity: glow }));
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.rotation.y = turn;
      m.castShadow = true;
      lift.add(m);
    };
    for (let k = 0; k < 3; k++) {
      part(0.3, 0.035, 0.15, 0, k * 0.045, 0, 0x6f9b62, 0.22, k * 0.2 - 0.2);
      part(0.07, 0.037, 0.153, 0, k * 0.045, 0, 0xefe4cd, 0.3, k * 0.2 - 0.2);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.37, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8fdc86, transparent: true, opacity: 0.75, depthWrite: false }));
    ring.position.y = 0.03;
    this.wad.add(lift, ring);
  }

  drop(x: number, z: number, amount: number): void {
    if (this.items.length >= CAP) this.group.remove((this.items.shift() as Drop).node);
    const node = this.wad.clone();
    node.position.set(x, groundY(x, z), z);
    this.group.add(node);
    this.items.push({ amount, node, life: LIFE, age: 0 });
  }

  /** Spin and bob; hand over whatever is in reach. */
  update(dt: number, x: number, z: number, take: ((amount: number) => void) | null): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const p = this.items[i], lift = p.node.children[0];
      p.age += dt;
      p.life -= dt;
      lift.position.y = 0.4 + Math.sin(p.age * 2.6) * 0.05;
      lift.rotation.y = p.age * 1.6;
      // Blink before it goes.
      p.node.visible = p.life > 6 || p.life % 0.4 > 0.14;
      if (p.life > 0) {
        if (!take || p.age <= 0.5 || Math.hypot(p.node.position.x - x, p.node.position.z - z) >= 1.35) continue;
        take(p.amount);
      }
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
    this.wad.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.group.parent?.remove(this.group);
  }
}

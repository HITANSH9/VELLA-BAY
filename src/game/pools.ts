import * as THREE from "three";

/** One placed prop. `q` overrides the upright pose (used when something is knocked over). */
export interface PoolItem {
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
  sy?: number;
  tint?: number;
  q?: THREE.Quaternion;
  /** Signs: which cells of the painted sheet to show (two u, v pairs). */
  cell?: readonly number[];
}

export interface PoolPart {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  cast?: boolean;
  tinted?: boolean;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Instanced props that only keep the items near the viewer in the draw call. */
export class InstancePool {
  readonly group = new THREE.Group();
  private readonly meshes: Array<{ mesh: THREE.InstancedMesh; tinted: boolean }> = [];
  private readonly slotOf: Int32Array;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastR = -1;

  constructor(name: string, parts: PoolPart[], readonly items: PoolItem[], private readonly radius: number) {
    this.group.name = name;
    this.slotOf = new Int32Array(items.length).fill(-1);
    for (const p of parts) {
      const mesh = new THREE.InstancedMesh(p.geo, p.mat, Math.max(1, items.length));
      mesh.count = 0;
      mesh.castShadow = p.cast ?? true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.meshes.push({ mesh, tinted: p.tinted ?? false });
    }
  }

  refresh(x: number, z: number, scale = 1): void {
    const r = this.radius * scale;
    if (r === this.lastR && Math.hypot(x - this.lastX, z - this.lastZ) < 22) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastR = r;
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const dx = it.x - x, dz = it.z - z;
      if (dx * dx + dz * dz > r * r) {
        this.slotOf[i] = -1;
        continue;
      }
      this.slotOf[i] = n;
      this.put(i, n);
      n++;
    }
    for (const { mesh } of this.meshes) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Re-write a single item after its pose changed. */
  touch(i: number): void {
    const slot = this.slotOf[i];
    if (slot < 0) return;
    this.put(i, slot);
    for (const { mesh } of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  private put(i: number, slot: number): void {
    const it = this.items[i];
    _p.set(it.x, it.y, it.z);
    _s.set(it.s, it.sy ?? it.s, it.s);
    _m.compose(_p, it.q ?? _q.setFromAxisAngle(UP, it.rot), _s);
    for (const { mesh, tinted } of this.meshes) {
      mesh.setMatrixAt(slot, _m);
      if (tinted) mesh.setColorAt(slot, _c.setHex(it.tint ?? 0xffffff));
      const sign = it.cell && (mesh.geometry.getAttribute("aSign") as THREE.InstancedBufferAttribute | undefined);
      if (sign && it.cell) {
        sign.setXYZW(slot, it.cell[0], it.cell[1], it.cell[2] ?? 0, it.cell[3] ?? 0);
        sign.needsUpdate = true;
      }
    }
  }
}

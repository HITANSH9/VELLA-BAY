import * as THREE from "three";
import { expandBoxByItem, sectorOf, sectorSizeFor } from "./culling";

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

interface Sector {
  /** World-space bounds of the sector's items (x/z), for the distance gate. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  meshes: Array<{ mesh: THREE.InstancedMesh; tinted: boolean }>;
}

const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Static instanced props, split into SECTOR_SIZE cells. Each cell has its own
 * InstancedMesh per part with a bounding sphere fitted to its items, so the
 * renderer frustum-culls whole cells that are off-screen; `refresh` adds the
 * coarser distance gate (the pool's radius) on top, sector-wide.
 */
export class InstancePool {
  readonly group = new THREE.Group();
  private readonly sectors: Sector[] = [];
  private readonly cellOfItem: Int32Array;
  private readonly slotOfItem: Int32Array;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastR = -1;

  constructor(name: string, parts: PoolPart[], readonly items: PoolItem[], private readonly radius: number) {
    this.group.name = name;
    this.cellOfItem = new Int32Array(items.length).fill(-1);
    this.slotOfItem = new Int32Array(items.length).fill(-1);

    const size = sectorSizeFor(radius);
    const cells = new Map<string, number[]>();
    for (let i = 0; i < items.length; i++) {
      const [sx, sz] = sectorOf(items[i].x, items[i].z, size);
      const key = `${sx}|${sz}`;
      let members = cells.get(key);
      if (!members) cells.set(key, (members = []));
      members.push(i);
    }

    for (const members of cells.values()) {
      const sectorIndex = this.sectors.length;
      const meshes: Sector["meshes"] = parts.map((p) => {
        let geo = p.geo;
        // Sign faces carry a per-instance attribute sized to the whole pool;
        // each sector needs its own copy sized to its members.
        if (geo.getAttribute("aSign")) {
          geo = geo.clone();
          geo.setAttribute("aSign", new THREE.InstancedBufferAttribute(new Float32Array(members.length * 4), 4));
        }
        const mesh = new THREE.InstancedMesh(geo, p.mat, members.length);
        mesh.castShadow = p.cast ?? true;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        return { mesh, tinted: p.tinted ?? false };
      });

      const boxes = parts.map(() => new THREE.Box3());
      members.forEach((itemIdx, slot) => {
        this.cellOfItem[itemIdx] = sectorIndex;
        this.slotOfItem[itemIdx] = slot;
        this.pose(itemIdx, _m);
        parts.forEach((p, k) => {
          expandBoxByItem(boxes[k], p.geo, _m);
        });
        this.put(meshes, itemIdx, slot);
      });
      meshes.forEach(({ mesh }, k) => {
        mesh.boundingSphere = boxes[k].getBoundingSphere(new THREE.Sphere());
        mesh.boundingSphere.radius += 0.3;
      });

      const all = boxes.reduce((b, x) => b.union(x), new THREE.Box3());
      this.sectors.push({ minX: all.min.x, maxX: all.max.x, minZ: all.min.z, maxZ: all.max.z, meshes });
    }
  }

  /** Distance gate, sector-wide: a sector shows when any of it can be within the pool radius. Frustum culling then decides per frame. */
  refresh(x: number, z: number, scale = 1): void {
    const r = this.radius * scale;
    if (r === this.lastR && Math.hypot(x - this.lastX, z - this.lastZ) < 22) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastR = r;
    for (const s of this.sectors) {
      // Distance from the viewer to the nearest point of the sector's bounds.
      const dx = Math.max(s.minX - x, 0, x - s.maxX), dz = Math.max(s.minZ - z, 0, z - s.maxZ);
      const vis = dx * dx + dz * dz <= r * r;
      for (const { mesh } of s.meshes) mesh.visible = vis;
    }
  }

  /** Re-write a single item after its pose changed. */
  touch(i: number): void {
    const sector = this.cellOfItem[i];
    if (sector < 0) return;
    const s = this.sectors[sector];
    this.put(s.meshes, i, this.slotOfItem[i]);
    for (const { mesh } of s.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  private pose(i: number, out: THREE.Matrix4): THREE.Matrix4 {
    const it = this.items[i];
    _p.set(it.x, it.y, it.z);
    _s.set(it.s, it.sy ?? it.s, it.s);
    return out.compose(_p, it.q ?? _q.setFromAxisAngle(UP, it.rot), _s);
  }

  private put(meshes: Sector["meshes"], i: number, slot: number): void {
    const it = this.items[i];
    this.pose(i, _m);
    for (const { mesh, tinted } of meshes) {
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

import * as THREE from "three";
import { expandBoxByItem, sectorOf, sectorSizeFor } from "./culling";
import { quantizedDepthMaterial, quantizeGeometry } from "./geo";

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

export interface PoolOpts {
  /** Far-tier parts (billboard impostors / low geometry) shown for sectors past the near radius. Same items, same transforms. */
  farParts?: PoolPart[];
  /** Distance gate for the far tier; defaults to 2.4x the near radius. */
  farRadius?: number;
}

type MeshSet = Array<{ mesh: THREE.InstancedMesh; tinted: boolean }>;

interface Sector {
  /** World-space bounds of the sector's items (x/z), for the distance gates. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  meshes: MeshSet;
  farMeshes: MeshSet | null;
}

const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Static instanced props, split into spatial cells. Each cell has its own
 * InstancedMesh per part with a bounding sphere fitted to its items, so the
 * renderer frustum-culls whole cells that are off-screen; `refresh` adds the
 * coarser distance gate (the pool's radius) on top, sector-wide. Pools with
 * `farParts` carry a second, cheaper set per cell (impostor cards): a cell
 * shows its near geometry inside the radius and its far geometry beyond it,
 * chosen per cell so nothing is ever drawn twice.
 */
export class InstancePool {
  readonly group = new THREE.Group();
  private readonly sectors: Sector[] = [];
  private readonly cellOfItem: Int32Array;
  private readonly slotOfItem: Int32Array;
  private readonly farRadius: number;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastR = -1;

  constructor(name: string, parts: PoolPart[], readonly items: PoolItem[], private readonly radius: number, opts?: PoolOpts) {
    this.group.name = name;
    this.farRadius = opts?.farRadius ?? radius * 2.4;
    const farParts = opts?.farParts;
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

    const makeSet = (partList: PoolPart[], members: number[]): { set: MeshSet; boxes: THREE.Box3[] } => {
      const set: MeshSet = partList.map((p) => {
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
        if ((p.mat.userData as { quantized?: boolean }).quantized) {
          quantizeGeometry(mesh.geometry);
          mesh.customDepthMaterial = quantizedDepthMaterial();
        }
        this.group.add(mesh);
        return { mesh, tinted: p.tinted ?? false };
      });
      return { set, boxes: partList.map(() => new THREE.Box3()) };
    };

    for (const members of cells.values()) {
      const sectorIndex = this.sectors.length;
      const near = makeSet(parts, members);
      const far = farParts ? makeSet(farParts, members) : null;

      members.forEach((itemIdx, slot) => {
        this.cellOfItem[itemIdx] = sectorIndex;
        this.slotOfItem[itemIdx] = slot;
        this.pose(itemIdx, _m);
        parts.forEach((p, k) => expandBoxByItem(near.boxes[k], p.geo, _m));
        this.put(near.set, itemIdx, slot);
        if (far && farParts) {
          farParts.forEach((p, k) => expandBoxByItem(far.boxes[k], p.geo, _m));
          this.put(far.set, itemIdx, slot);
        }
      });
      const finish = (built: { set: MeshSet; boxes: THREE.Box3[] }): void => {
        built.set.forEach(({ mesh }, k) => {
          mesh.boundingSphere = built.boxes[k].getBoundingSphere(new THREE.Sphere());
          mesh.boundingSphere.radius += 0.3;
        });
      };
      finish(near);
      if (far) finish(far);

      const all = [...near.boxes, ...(far?.boxes ?? [])].reduce((b, x) => b.union(x), new THREE.Box3());
      this.sectors.push({
        minX: all.min.x, maxX: all.max.x, minZ: all.min.z, maxZ: all.max.z,
        cx: (all.min.x + all.max.x) / 2, cz: (all.min.z + all.max.z) / 2,
        meshes: near.set,
        farMeshes: far ? far.set : null,
      });
    }
  }

  /**
   * Distance gates, sector-wide: near geometry shows when the sector's bounds
   * reach inside the pool radius, far geometry when the sector lies beyond it
   * (by centre) but inside the far radius. Frustum culling decides per frame.
   */
  refresh(x: number, z: number, scale = 1): void {
    const r = this.radius * scale;
    if (r === this.lastR && Math.hypot(x - this.lastX, z - this.lastZ) < 22) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastR = r;
    const farR = this.farRadius * scale;
    for (const s of this.sectors) {
      // Distance from the viewer to the nearest point of the sector's bounds.
      const dx = Math.max(s.minX - x, 0, x - s.maxX), dz = Math.max(s.minZ - z, 0, z - s.maxZ);
      const d2 = dx * dx + dz * dz;
      const near = d2 <= r * r;
      for (const { mesh } of s.meshes) mesh.visible = near;
      if (s.farMeshes) {
        const cdx = s.cx - x, cdz = s.cz - z;
        const far = d2 <= farR * farR && cdx * cdx + cdz * cdz > r * r;
        for (const { mesh } of s.farMeshes) mesh.visible = far;
      }
    }
  }

  /** Re-write a single item after its pose changed. */
  touch(i: number): void {
    const sector = this.cellOfItem[i];
    if (sector < 0) return;
    const s = this.sectors[sector];
    this.put(s.meshes, i, this.slotOfItem[i]);
    for (const { mesh } of s.meshes) mesh.instanceMatrix.needsUpdate = true;
    if (s.farMeshes) {
      this.put(s.farMeshes, i, this.slotOfItem[i]);
      for (const { mesh } of s.farMeshes) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private pose(i: number, out: THREE.Matrix4): THREE.Matrix4 {
    const it = this.items[i];
    _p.set(it.x, it.y, it.z);
    _s.set(it.s, it.sy ?? it.s, it.s);
    return out.compose(_p, it.q ?? _q.setFromAxisAngle(UP, it.rot), _s);
  }

  private put(meshes: MeshSet, i: number, slot: number): void {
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

import * as THREE from "three";

/**
 * Frustum-culling helpers shared by the instanced pools and the effects.
 *
 * Static merged geometry already culls per ChunkedGeo sector (three tests
 * each mesh's bounding sphere against the camera frustum). The systems here
 * cover the dynamic leftovers: instanced prop pools split into spatial
 * sectors, and effect buffers that publish a fresh bounding sphere each
 * frame so the whole draw can be skipped when it sits behind the camera.
 */

/** Instanced prop pools are split into cells of this many metres at most. */
export const SECTOR_SIZE = 160;

/**
 * Cell size for a pool of the given draw radius: about a third of it, so the
 * distance gate's overshoot past the radius stays a small fraction, clamped
 * so neither draw calls (tiny cells) nor leaked instances (huge cells) run away.
 */
export function sectorSizeFor(radius: number): number {
  return radius >= 300 ? Math.min(SECTOR_SIZE, Math.max(115, radius / 3)) : SECTOR_SIZE;
}

/** Grid cell of a world point (same origin convention as ChunkedGeo). */
export function sectorOf(x: number, z: number, size = SECTOR_SIZE): [number, number] {
  return [Math.floor((x + 460) / size), Math.floor((z + 300) / size)];
}

/** Running min/max bounds in world space; `sphere()` folds them into a culling sphere. */
export class BoundsTracker {
  readonly min = new THREE.Vector3(Infinity, Infinity, Infinity);
  readonly max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  private n = 0;

  get empty(): boolean {
    return this.n === 0;
  }

  clear(): void {
    this.n = 0;
    this.min.set(Infinity, Infinity, Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
  }

  add(x: number, y: number, z: number): void {
    if (x < this.min.x) this.min.x = x;
    if (y < this.min.y) this.min.y = y;
    if (z < this.min.z) this.min.z = z;
    if (x > this.max.x) this.max.x = x;
    if (y > this.max.y) this.max.y = y;
    if (z > this.max.z) this.max.z = z;
    this.n++;
  }

  addPoint(p: THREE.Vector3): void {
    this.add(p.x, p.y, p.z);
  }

  /** Centre + radius treated as box half-extents (a prop's worst-case reach). */
  addSphere(x: number, y: number, z: number, r: number): void {
    this.add(x - r, y - r, z - r);
    this.add(x + r, y + r, z + r);
  }

  /** Write the bounds as a sphere (centre + half diagonal), inflated by `pad`. Empty bounds park the sphere far below the world with radius 0, so it never intersects. */
  sphere(out: THREE.Sphere, pad = 0): THREE.Sphere {
    if (this.empty) {
      out.center.set(0, -1000, 0);
      out.radius = 0;
      return out;
    }
    out.center.addVectors(this.min, this.max).multiplyScalar(0.5);
    out.radius = this.min.distanceTo(this.max) * 0.5 + pad;
    return out;
  }
}

const _corner = new THREE.Vector3();

/** Expand `box` by `geo` transformed by `m` (the geometry's eight bounding-box corners). */
export function expandBoxByItem(box: THREE.Box3, geo: THREE.BufferGeometry, m: THREE.Matrix4): void {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox as THREE.Box3;
  for (let i = 0; i < 8; i++) {
    _corner.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(m);
    box.expandByPoint(_corner);
  }
}

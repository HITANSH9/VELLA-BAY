import * as THREE from "three";

/** Linear-space colour triple used for vertex colours. */
export type RGB = readonly [number, number, number];
export type V3 = readonly [number, number, number];

const colorCache = new Map<string, RGB>();

/** sRGB hex to linear RGB, optionally scaled. */
export function rgb(hex: string, k = 1): RGB {
  const key = hex + k;
  let hit = colorCache.get(key);
  if (!hit) {
    const c = new THREE.Color(hex);
    hit = [c.r * k, c.g * k, c.b * k];
    colorCache.set(key, hit);
  }
  return hit;
}

export const WHITE: RGB = [1, 1, 1];

/** Multiplier that turns a surface of colour `from` into colour `to`. */
export function tintTo(from: string, to: string, k = 1): RGB {
  const a = rgb(from);
  const b = rgb(to);
  return [(b[0] / a[0]) * k, (b[1] / a[1]) * k, (b[2] / a[2]) * k];
}

export interface BoxOptions {
  top?: boolean;
  bottom?: boolean;
  /** Metres covered by one texture repeat. */
  uv?: number;
  rot?: number;
  colTop?: RGB;
}

/** Growable vertex store: everything static in the city ends up in a few of these. */
export class GeoBucket {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly t: number[] = [];
  private readonly c: number[] = [];
  private readonly i: number[] = [];

  get empty(): boolean {
    return this.i.length === 0;
  }

  private vert(v: V3, nx: number, ny: number, nz: number, u: number, w: number, col: RGB): number {
    this.p.push(v[0], v[1], v[2]);
    this.n.push(nx, ny, nz);
    this.t.push(u, w);
    this.c.push(col[0], col[1], col[2]);
    return this.p.length / 3 - 1;
  }

  /** a, b, c, d = bottom-left, bottom-right, top-right, top-left seen from outside. */
  quad(a: V3, b: V3, c: V3, d: V3, u0: number, v0: number, u1: number, v1: number, col: RGB = WHITE, colTop: RGB = col): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const k = this.vert(a, nx, ny, nz, u0, v0, col);
    this.vert(b, nx, ny, nz, u1, v0, col);
    this.vert(c, nx, ny, nz, u1, v1, colTop);
    this.vert(d, nx, ny, nz, u0, v1, colTop);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  /** Upward-facing triangle with world-scale UVs. */
  floorTri(a: V3, b: V3, c: V3, uv: number, col: RGB = WHITE): void {
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
    const k = this.vert(a, 0, 1, 0, a[0] / uv, -a[2] / uv, col);
    const [q, r] = up ? [b, c] : [c, b];
    this.vert(q, 0, 1, 0, q[0] / uv, -q[2] / uv, col);
    this.vert(r, 0, 1, 0, r[0] / uv, -r[2] / uv, col);
    this.i.push(k, k + 1, k + 2);
  }

  /** Horizontal rectangle with world-scale UVs. */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, uv: number, col: RGB = WHITE): void {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], x0 / uv, -z1 / uv, x1 / uv, -z0 / uv, col);
  }

  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, col: RGB = WHITE, o: BoxOptions = {}): void {
    const hw = w / 2, hd = d / 2, y1 = y0 + h, s = 1 / (o.uv ?? 3);
    const cs = Math.cos(o.rot ?? 0), sn = Math.sin(o.rot ?? 0);
    const P = (x: number, y: number, z: number): V3 => [cx + x * cs + z * sn, y, cz - x * sn + z * cs];
    const t = o.colTop ?? col;
    this.quad(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, hd), P(-hw, y1, hd), 0, 0, w * s, h * s, col, t);
    this.quad(P(hw, y0, -hd), P(-hw, y0, -hd), P(-hw, y1, -hd), P(hw, y1, -hd), 0, 0, w * s, h * s, col, t);
    this.quad(P(hw, y0, hd), P(hw, y0, -hd), P(hw, y1, -hd), P(hw, y1, hd), 0, 0, d * s, h * s, col, t);
    this.quad(P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, hd), P(-hw, y1, -hd), 0, 0, d * s, h * s, col, t);
    if (o.top !== false) this.quad(P(-hw, y1, hd), P(hw, y1, hd), P(hw, y1, -hd), P(-hw, y1, -hd), 0, 0, w * s, d * s, t);
    if (o.bottom) this.quad(P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0, hd), P(-hw, y0, hd), 0, 0, w * s, d * s, col);
  }

  /** Vertical (tapered) cylinder with smooth sides. */
  cyl(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, seg: number, col: RGB = WHITE, cap = true, uv = 3): void {
    const y1 = y0 + h;
    const slope = (r0 - r1) / (h || 1);
    const ring: number[] = [];
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const sx = Math.sin(a), sz = Math.cos(a);
      const l = Math.hypot(1, slope);
      const u = (k / seg) * ((Math.PI * 2 * Math.max(r0, r1)) / uv);
      ring.push(
        this.vert([cx + sx * r0, y0, cz + sz * r0], sx / l, slope / l, sz / l, u, 0, col),
        this.vert([cx + sx * r1, y1, cz + sz * r1], sx / l, slope / l, sz / l, u, h / uv, col),
      );
    }
    for (let k = 0; k < seg; k++) {
      const a = ring[k * 2], b = ring[k * 2 + 2], c = ring[k * 2 + 3], d = ring[k * 2 + 1];
      this.i.push(a, b, c, a, c, d);
    }
    if (cap && r1 > 0.001) {
      const m = this.vert([cx, y1, cz], 0, 1, 0, 0.5, 0.5, col);
      const rim: number[] = [];
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        rim.push(this.vert([cx + Math.sin(a) * r1, y1, cz + Math.cos(a) * r1], 0, 1, 0, Math.sin(a) * r1 / uv, Math.cos(a) * r1 / uv, col));
      }
      for (let k = 0; k < seg; k++) this.i.push(m, rim[k], rim[k + 1]);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.t, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

/** Buckets keyed by material and city sector, so off-screen sectors can be culled. */
/* ------------------------------------------------------------------ */
/*  Mesh quantization + baked vertex AO                                */
/* ------------------------------------------------------------------ */

/** Quantized positions pack into uint16: (value - QUANT_MIN) * QUANT_STEPS_PER_M, covering a 2048 m cube over the whole city at ~3 cm resolution. */
const QUANT_MIN_X = -640, QUANT_MIN_Y = -64, QUANT_MIN_Z = -512;
const QUANT_STEPS = 32;

/** Bake static ground-contact occlusion (and soffit shade) into the vertex colours: walls darken toward the pavement, ground planes are untouched. */
export function bakeVertexAO(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
  const col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!pos || !col) return;
  const p = pos.array as Float32Array, c = col.array as Float32Array;
  const n = (geo.getAttribute("normal") as THREE.BufferAttribute | undefined)?.array as Float32Array | undefined;
  for (let i = 0; i < pos.count; i++) {
    const ny = n ? n[i * 3 + 1] : 1;
    let t = (p[i * 3 + 1] - 0.3) / 5.7;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const heightAO = 0.6 + 0.4 * t * t * (3 - 2 * t);
    let ao = ny < -0.5 ? 0.55 : 1 - (1 - Math.abs(ny)) * (1 - heightAO);
    c[i * 3] *= ao;
    c[i * 3 + 1] *= ao;
    c[i * 3 + 2] *= ao;
  }
}

/**
 * Pack position (uint16) and normal (int8 normalised) attributes in place.
 * The bounding sphere must already be computed from the float data; it stays
 * valid because dequantization lands within a few centimetres of the originals.
 * Materials paired with quantized geometry need `quantizeMaterial` so the
 * vertex shader expands the packed positions back to metres.
 */
export function quantizeGeometry(geo: THREE.BufferGeometry): void {
  if ((geo.userData as { quantized?: boolean }).quantized) return;
  (geo.userData as { quantized?: boolean }).quantized = true;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!pos) return;
  // Bounds come from the float data and stay (dequantization is within centimetres).
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  if (!geo.boundingBox) geo.computeBoundingBox();
  const src = pos.array as Float32Array, count = pos.count;
  const q = new Uint16Array(count * 3);
  const pack = (v: number, min: number): number => {
    const k = Math.round((v - min) * QUANT_STEPS);
    return k < 0 ? 0 : k > 65535 ? 65535 : k;
  };
  for (let i = 0; i < count; i++) {
    q[i * 3] = pack(src[i * 3], QUANT_MIN_X);
    q[i * 3 + 1] = pack(src[i * 3 + 1], QUANT_MIN_Y);
    q[i * 3 + 2] = pack(src[i * 3 + 2], QUANT_MIN_Z);
  }
  geo.setAttribute("position", new THREE.Uint16BufferAttribute(q, 3));
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  if (nor && nor.array instanceof Float32Array) {
    const na = new Int8Array(count * 3), nf = nor.array as Float32Array;
    for (let i = 0; i < nf.length; i++) {
      const v = nf[i] * 127;
      na[i] = v < -127 ? -127 : v > 127 ? 127 : Math.round(v);
    }
    const attr = new THREE.Int8BufferAttribute(na, 3);
    attr.normalized = true;
    geo.setAttribute("normal", attr);
  }
}

/** Mark a material as expecting quantized positions: chains onto its existing onBeforeCompile and rewrites the vertex-position chunks to dequantize. */
export function quantizeMaterial(mat: THREE.Material): void {
  const data = mat.userData as { quantized?: boolean };
  if (data.quantized) return;
  data.quantized = true;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <begin_vertex>", `vec3 transformed = vec3(position) * ${(1 / QUANT_STEPS).toFixed(6)} + vec3(${QUANT_MIN_X.toFixed(1)}, ${QUANT_MIN_Y.toFixed(1)}, ${QUANT_MIN_Z.toFixed(1)});`)
      .split("vec4(position, 1.0)").join("vec4(transformed, 1.0)")
      .split("= position;").join("= transformed;");
  };
  mat.customProgramCacheKey = () => "quantized:" + prev.toString();
}

let depthMat: THREE.MeshDepthMaterial | null = null;
/** Shadow-depth variant of the quantization patch shares one instance across every quantized caster. */
export function quantizedDepthMaterial(): THREE.MeshDepthMaterial {
  if (!depthMat) {
    depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    quantizeMaterial(depthMat);
  }
  return depthMat;
}

export class ChunkedGeo {
  private readonly map = new Map<string, { mat: string; geo: GeoBucket }>();
  /** Every mesh flush() has made, still sectors in the parent — occlusion culling walks this list. */
  readonly meshes: THREE.Mesh[] = [];

  at(mat: string, x: number, z: number): GeoBucket {
    const key = `${mat}|${Math.floor((x + 460) / 230)}|${Math.floor((z + 300) / 230)}`;
    let e = this.map.get(key);
    if (!e) {
      e = { mat, geo: new GeoBucket() };
      this.map.set(key, e);
    }
    return e.geo;
  }

  flush(parent: THREE.Object3D, materials: Record<string, THREE.Material>, noCast: ReadonlySet<string>): void {
    for (const { mat, geo } of this.map.values()) {
      if (geo.empty) continue;
      const built = geo.build();
      bakeVertexAO(built);
      const material = materials[mat];
      const quantized = (material.userData as { quantized?: boolean }).quantized === true;
      if (quantized) quantizeGeometry(built);
      const mesh = new THREE.Mesh(built, material);
      if (quantized) mesh.customDepthMaterial = quantizedDepthMaterial();
      mesh.name = mat;
      mesh.castShadow = !noCast.has(mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      this.meshes.push(mesh);
    }
    this.map.clear();
  }
}

export interface OccBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Occlusion culling for the static city chunks: every flush()ed mesh whose
 * bounding sphere sits fully behind a tall occluder box (a big building
 * collider) from the camera's point of view is hidden until it qualifies
 * again. Conservative by construction: near field and huge ground slabs are
 * never touched, the occluder is shrunk before testing, and the sphere must
 * clear the box by a wide margin, so visible geometry never pops out.
 * The pass is time-sliced (a fifth of the candidates per tick).
 */
export class OcclusionCuller {
  /** Meshes currently hidden by the most recent pass (diagnostics). */
  hidden = 0;
  private readonly items: Array<{ mesh: THREE.Mesh; cx: number; cy: number; cz: number; r: number; pts: Array<[number, number, number]> }> = [];
  private readonly boxes: OccBox[];
  private readonly grid = new Map<string, number[]>();
  private readonly seen: Int32Array;
  private stamp = 0;
  private cursor = 0;
  private timer = 1;

  constructor(meshes: readonly THREE.Mesh[], occluders: readonly OccBox[]) {
    this.boxes = occluders.filter(
      (b) => b.maxY - b.minY >= 12 && b.maxX - b.minX >= 8 && b.maxZ - b.minZ >= 8,
    );
    this.seen = new Int32Array(this.boxes.length);
    const cell = 48;
    this.boxes.forEach((b, i) => {
      for (let gx = Math.floor(b.minX / cell); gx <= Math.floor(b.maxX / cell); gx++) {
        for (let gz = Math.floor(b.minZ / cell); gz <= Math.floor(b.maxZ / cell); gz++) {
          const key = `${gx}|${gz}`;
          const list = this.grid.get(key) ?? [];
          list.push(i);
          this.grid.set(key, list);
        }
      }
    });
    for (const mesh of meshes) {
      const s = mesh.geometry.boundingSphere;
      if (!s || s.radius <= 0.05 || s.radius >= 185 || s.center.y < 2.5) continue;
      const { center: c, radius: r } = s;
      // Big sector chunks are tested at 9 sample points spread over the
      // sphere: hidden only when every sample fails to reach the camera.
      const pts: Array<[number, number, number]> = [[c.x, c.y, c.z]];
      if (r >= 60) {
        const a = r * 0.62;
        const d = r * 0.44;
        pts.push(
          [c.x + a, c.y, c.z], [c.x - a, c.y, c.z], [c.x, c.y, c.z + a], [c.x, c.y, c.z - a],
          [c.x + d, c.y, c.z + d], [c.x - d, c.y, c.z + d], [c.x + d, c.y, c.z - d], [c.x - d, c.y, c.z - d],
        );
      }
      this.items.push({ mesh, cx: c.x, cy: c.y, cz: c.z, r, pts });
    }
  }

  /** Segment from the camera to a sphere centre vs one (shrunk) occluder box. */
  private blockedBy(p: THREE.Vector3, dx: number, dy: number, dz: number, b: OccBox): boolean {
    const shrink = 0.6;
    let t0 = 0;
    let t1 = 1;
    const axes: Array<[number, number, number, number]> = [
      [p.x, dx, b.minX + shrink, b.maxX - shrink],
      [p.y, dy, b.minY + shrink, b.maxY - shrink],
      [p.z, dz, b.minZ + shrink, b.maxZ - shrink],
    ];
    for (const [o, d, lo, hi] of axes) {
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) return false;
      } else {
        let ta = (lo - o) / d;
        let tb = (hi - o) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) return false;
      }
    }
    // The box must sit strictly between camera and sphere (not containing either end).
    return t0 > 0.03 && t0 < 0.97;
  }

  /** One sample point behind any occluder (point must also clear the box itself). */
  private pointBlocked(cam: THREE.Vector3, px: number, py: number, pz: number): boolean {
    const dx = px - cam.x;
    const dy = py - cam.y;
    const dz = pz - cam.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 70 || dist > 560) return false;
    const cell = 48;
    this.stamp++;
    const steps = Math.max(1, Math.ceil(dist / 20));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const key = `${Math.floor((cam.x + dx * t) / cell)}|${Math.floor((cam.z + dz * t) / cell)}`;
      const list = this.grid.get(key);
      if (!list) continue;
      for (const bi of list) {
        if (this.seen[bi] === this.stamp) continue;
        this.seen[bi] = this.stamp;
        const b = this.boxes[bi];
        const qx = Math.max(b.minX, Math.min(b.maxX, px));
        const qy = Math.max(b.minY, Math.min(b.maxY, py));
        const qz = Math.max(b.minZ, Math.min(b.maxZ, pz));
        if (Math.hypot(px - qx, py - qy, pz - qz) <= 3) continue;
        if (this.blockedBy(cam, dx, dy, dz, b)) return true;
      }
    }
    return false;
  }

  private occluded(it: (typeof this.items)[number], cam: THREE.Vector3): boolean {
    if (it.r >= 60) return it.pts.every(([x, y, z]) => this.pointBlocked(cam, x, y, z));
    return this.centreOccluded(it, cam);
  }

  private centreOccluded(it: (typeof this.items)[number], cam: THREE.Vector3): boolean {
    const dx = it.cx - cam.x;
    const dy = it.cy - cam.y;
    const dz = it.cz - cam.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 70 || dist > 520) return false;
    const cell = 48;
    this.stamp++;
    const steps = Math.max(1, Math.ceil(dist / 20));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const key = `${Math.floor((cam.x + dx * t) / cell)}|${Math.floor((cam.z + dz * t) / cell)}`;
      const list = this.grid.get(key);
      if (!list) continue;
      for (const bi of list) {
        if (this.seen[bi] === this.stamp) continue;
        this.seen[bi] = this.stamp;
        const b = this.boxes[bi];
        // Sphere must clear the box generously, or it may peek around an edge.
        const qx = Math.max(b.minX, Math.min(b.maxX, it.cx));
        const qy = Math.max(b.minY, Math.min(b.maxY, it.cy));
        const qz = Math.max(b.minZ, Math.min(b.maxZ, it.cz));
        const clear = Math.hypot(it.cx - qx, it.cy - qy, it.cz - qz);
        if (clear < it.r * 1.35 + 2) continue;
        if (this.blockedBy(cam, dx, dy, dz, b)) return true;
      }
    }
    return false;
  }

  update(cam: THREE.Vector3, dt: number, wide: boolean): void {
    this.timer += dt;
    if (wide) {
      if (this.hidden > 0) {
        for (const it of this.items) it.mesh.visible = true;
        this.hidden = 0;
      }
      this.timer = 0;
      return;
    }
    if (this.timer < 0.08) return;
    this.timer = 0;
    const n = this.items.length;
    if (n === 0) return;
    const batch = Math.max(48, Math.ceil(n / 5));
    for (let k = 0; k < batch; k++) {
      const it = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % n;
      const occ = this.occluded(it, cam);
      if (occ !== !it.mesh.visible) it.mesh.visible = !occ;
    }
    let hidden = 0;
    for (const it of this.items) if (!it.mesh.visible) hidden++;
    this.hidden = hidden;
  }
}

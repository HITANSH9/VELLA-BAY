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
export class ChunkedGeo {
  private readonly map = new Map<string, { mat: string; geo: GeoBucket }>();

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
      const mesh = new THREE.Mesh(geo.build(), materials[mat]);
      mesh.name = mat;
      mesh.castShadow = !noCast.has(mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.map.clear();
  }
}

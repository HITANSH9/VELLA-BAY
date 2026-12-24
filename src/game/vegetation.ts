import * as THREE from "three";
import { GeoBucket, rgb } from "./geo";
import { InstancePool, type PoolItem } from "./pools";
import type { PropField } from "./props";
import { mulberry32, terrainHeight, terrainSteepness } from "./terrain";
import { HIGHWAY, SKYLINE, SUMMIT } from "./layout";
import type { ArtLibrary } from "./textures";

/** Trees built from real leaf cut-outs with rounded lighting and a light breeze. */

type Rng = () => number;

class Cards {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly t: number[] = [];
  readonly c: number[] = [];
  readonly i: number[] = [];

  /** Quad a→b (bottom) d→c (top) with one shared, artist-chosen normal per corner. */
  add(v: THREE.Vector3[], n: THREE.Vector3, shade: number, uv = [0, 0, 1, 1]): void {
    const k = this.p.length / 3;
    const t = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    v.forEach((q, j) => {
      this.p.push(q.x, q.y, q.z);
      this.n.push(n.x, n.y, n.z);
      this.t.push(t[j][0], t[j][1]);
      this.c.push(shade, shade, shade);
    });
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.t, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

function cloud(cards: Cards, rnd: Rng, n: number, c: THREE.Vector3, r: THREE.Vector3, size: number): void {
  for (let k = 0; k < n; k++) {
    const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, q = Math.sqrt(1 - y * y);
    const d = new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q);
    const m = 0.5 + Math.sqrt(rnd()) * 0.5;
    const o = c.clone().add(d.clone().multiply(r).multiplyScalar(m));
    const w = d.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).multiplyScalar(1.3)).normalize();
    const u = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(w).normalize();
    const v = w.clone().cross(u);
    const s = size * (0.75 + rnd() * 0.5);
    const corner = (i: number, j: number): THREE.Vector3 => o.clone().addScaledVector(u, i * s).addScaledVector(v, j * s);
    const normal = d.clone().add(new THREE.Vector3(0, 0.45, 0)).normalize();
    cards.add([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], normal, (0.5 + 0.5 * m) * (0.72 + 0.28 * (y * 0.5 + 0.5)) * (0.86 + rnd() * 0.24));
  }
}

function broadleaf(rnd: Rng): THREE.BufferGeometry {
  const c = new Cards();
  cloud(c, rnd, 64, new THREE.Vector3(0, 5, 0), new THREE.Vector3(1.95, 1.5, 1.95), 0.78);
  cloud(c, rnd, 18, new THREE.Vector3(0.9, 4.1, 0.5), new THREE.Vector3(1.15, 0.8, 1.15), 0.66);
  cloud(c, rnd, 18, new THREE.Vector3(-0.8, 4.3, -0.7), new THREE.Vector3(1.15, 0.9, 1.15), 0.66);
  return c.build();
}

function trunk(): THREE.BufferGeometry {
  const g = new GeoBucket(), bark = rgb("#6b563f");
  g.cyl(0, 0, 0, 0.2, 0.13, 2.7, 8, bark, false);
  g.cyl(0, 2.6, 0, 0.13, 0.05, 2, 6, bark, false);
  for (const [x, z] of [[0.42, 0.25], [-0.36, -0.36], [0.1, -0.44]]) {
    const n = 4;
    for (let k = 0; k < n; k++) g.cyl((x * (k + 0.5)) / n * 1.7, 2.4 + k * 0.4, (z * (k + 0.5)) / n * 1.7, 0.075 - k * 0.012, 0.062 - k * 0.012, 0.44, 5, bark, false);
  }
  return g.build();
}

function palmFronds(rnd: Rng): THREE.BufferGeometry {
  const c = new Cards(), H = 7.4, seg = 6, up = new THREE.Vector3(0, 1, 0);
  for (let f = 0; f < 26; f++) {
    const az = f * 2.399 + rnd() * 0.3, tier = f / 26;
    const el = 1.15 - tier * 1.75, L = 2.9 + rnd() * 0.7;
    const dir = new THREE.Vector3(Math.sin(az), 0, Math.cos(az)), side = dir.clone().cross(up);
    const pt = (t: number): THREE.Vector3 => {
      const r = L * t * Math.max(0.35, Math.cos(el * (1 - t * 0.35)));
      return dir.clone().multiplyScalar(0.12 + r).setY(H + L * t * Math.sin(el) - (1.15 + tier * 0.5) * t * t);
    };
    for (let k = 0; k < seg; k++) {
      const t0 = k / seg, t1 = (k + 1) / seg, a = pt(t0), b = pt(t1);
      const n = b.clone().sub(a).cross(side).normalize();
      if (n.y < 0) n.negate();
      n.addScaledVector(up, 0.6).normalize();
      const shade = tier > 0.86 ? 0.55 : 0.86 + (1 - tier) * 0.2;
      for (const s of [-1, 1]) {
        // Two leaflet planes folded down from the midrib.
        const off = side.clone().multiplyScalar(s * 0.52).addScaledVector(up, -0.2);
        const q = s < 0 ? [a.clone().add(off), a, b, b.clone().add(off)] : [a, a.clone().add(off), b.clone().add(off), b];
        c.add(q, n, shade, s < 0 ? [0, t0, 0.5, t1] : [0.5, t0, 1, t1]);
      }
    }
  }
  return c.build();
}

function palmTrunk(): THREE.BufferGeometry {
  const g = new GeoBucket(), n = 15;
  for (let k = 0; k < n; k++) {
    const y = (k / n) * 7.4, r = 0.24 - (k / n) * 0.1 + (k === 0 ? 0.07 : 0);
    g.cyl(0, y, 0, r, r * 0.9 + 0.012, 7.4 / n + 0.02, 9, rgb(k % 2 ? "#8c7355" : "#7a6348"), false);
  }
  g.cyl(0, 7.1, 0, 0.2, 0.26, 0.45, 9, rgb("#6d6a3a"));
  return g.build();
}

function conifer(rnd: Rng): THREE.BufferGeometry {
  const c = new Cards();
  const tiers = 13;
  for (let t = 0; t < tiers; t++) {
    const k0 = t / tiers, y = 0.9 + k0 * 6.7, L = 2.05 * (1 - k0) ** 0.85 + 0.22, n = 9 - Math.floor(k0 * 4);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + t * 0.9 + rnd() * 0.4, l = L * (0.82 + rnd() * 0.3), roll = (rnd() - 0.5) * 0.7;
      const d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), s = new THREE.Vector3(d.z, roll, -d.x).multiplyScalar(l * 0.42);
      const base = new THREE.Vector3(0, y + 0.3, 0), tip = d.clone().multiplyScalar(l).setY(y - l * (0.18 + rnd() * 0.24));
      c.add([base.clone().sub(s), base.clone().add(s), tip.clone().add(s), tip.clone().sub(s)], d.clone().setY(0.9).normalize(), 0.5 + k0 * 0.42 + rnd() * 0.16);
    }
  }
  return c.build();
}

/** Leaf material: no back-face normal flip (cards share rounded normals) plus wind. */
function foliage(map: THREE.Texture, time: { value: number }, height: number, amp: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide, vertexColors: true, roughness: 0.78, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWind = time;
    s.vertexShader = `uniform float uWind;\n${s.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float wp = uWind * 1.1 + instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17;
        float wh = max(position.y - ${height.toFixed(1)}, 0.0) * ${amp.toFixed(3)};
        transformed.x += (sin(wp) + 0.5 * sin(wp * 2.7 + position.z)) * wh;
        transformed.z += (cos(wp * 0.8) + 0.5 * sin(wp * 3.1 + position.x)) * wh;
      #endif`,
    );
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("normal *= faceDirection;", ""));
  };
  m.customProgramCacheKey = () => `leaf${height}|${amp}`;
  return m;
}

export interface Greenery {
  pools: InstancePool[];
  update(time: number): void;
}

export interface GreeneryInput {
  trees: Array<{ x: number; y: number; z: number }>;
  palms: Array<{ x: number; y: number; z: number; s?: number }>;
  bushes: Array<{ x: number; y: number; z: number }>;
}

export function buildVegetation(parent: THREE.Object3D, art: ArtLibrary, field: PropField, input: GreeneryInput): Greenery {
  const rnd = mulberry32(5150), time = { value: 0 };
  const tints = [0xffffff, 0xf2ffe0, 0xe6f0c8, 0xfff2c8, 0xdcecd0];
  const pools: InstancePool[] = [];
  const leaf = foliage(art.leaf, time, 2.4, 0.02);
  const wood = art.bark;

  const half = (k: number): PoolItem[] => input.trees.filter((_, i) => i % 2 === k).map((t) => ({ ...t, rot: rnd() * 6.28, s: 0.86 + rnd() * 0.4, sy: 0.9 + rnd() * 0.4, tint: tints[Math.floor(rnd() * tints.length)] }));
  const bark = trunk();
  for (const k of [0, 1]) {
    pools.push(new InstancePool(`trees${k}`, [{ geo: bark, mat: wood }, { geo: broadleaf(rnd), mat: leaf, tinted: true }], half(k), 360));
  }
  for (const t of input.trees) field.add(t.x, t.z, 0.22, true);

  const palms: PoolItem[] = input.palms.map((p) => ({ x: p.x, y: p.y, z: p.z, rot: rnd() * 6.28, s: (p.s ?? 1) * (0.92 + rnd() * 0.24), sy: (p.s ?? 1) * (0.88 + rnd() * 0.44), tint: tints[Math.floor(rnd() * 3)] }));
  pools.push(new InstancePool("palms", [{ geo: palmTrunk(), mat: wood }, { geo: palmFronds(rnd), mat: foliage(art.frond, time, 6, 0.035), tinted: true }], palms, 460));
  for (const p of input.palms) field.add(p.x, p.z, 0.26, true);

  const bush = new Cards();
  cloud(bush, rnd, 16, new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(0.62, 0.36, 0.62), 0.42);
  const bushes: PoolItem[] = input.bushes.map((b) => ({ ...b, rot: rnd() * 6.28, s: 0.8 + rnd() * 0.9, tint: tints[Math.floor(rnd() * tints.length)] }));

  // Hillside forest and scrub.
  const pines: PoolItem[] = [];
  for (let k = 0; k < 11000 && pines.length < 3000; k++) {
    const x = -1050 + rnd() * 2250, z = -1000 + rnd() * 2150;
    // Off the roads, and back from the edge so that branches do not hang over them.
    if ((HIGHWAY.near(x, z)?.d ?? 99) < HIGHWAY.half + 7 || (SKYLINE.near(x, z)?.d ?? 99) < SKYLINE.half + 5 || Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < 27) continue;
    const h = terrainHeight(x, z);
    if (h < 1.6 || h > 165 || (x < -330 && h < 6) || terrainSteepness(x, z) > 0.95) continue;
    if (x > 640) {
      if (rnd() < 0.1) bushes.push({ x, y: h, z, rot: rnd() * 6.28, s: 1.1 + rnd() * 1.4, tint: 0xe8d6a0 });
      continue;
    }
    if (rnd() < 0.24) bushes.push({ x, y: h, z, rot: rnd() * 6.28, s: 1.2 + rnd() * 1.6, tint: tints[Math.floor(rnd() * 5)] });
    else pines.push({ x, y: h - 0.1, z, rot: rnd() * 6.28, s: 0.95 + rnd() * 0.95, sy: 1.05 + rnd() * 1.1, tint: tints[Math.floor(rnd() * 3)] });
  }
  const pineTrunk = new GeoBucket();
  pineTrunk.cyl(0, 0, 0, 0.2, 0.05, 7.4, 6, rgb("#5b4734"), false);
  pools.push(new InstancePool("bushes", [{ geo: bush.build(), mat: foliage(art.leaf, time, 0.2, 0.02), cast: false, tinted: true }], bushes, 420));
  pools.push(new InstancePool("pines", [{ geo: pineTrunk.build(), mat: wood, cast: false }, { geo: conifer(rnd), mat: foliage(art.bough, time, 1.5, 0.008), cast: false, tinted: true }], pines, 900));
  for (const p of pools) parent.add(p.group);
  return { pools, update: (t) => { time.value = t; } };
}

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { DishId } from "./food";

/**
 * Every dish on the menus, built from simple solids in real-world metres and standing on y = 0.
 * One geometry each, coloured per vertex, shared by the menu screen, the counters, the hero's hands and the roof signs.
 */

type P3 = readonly [number, number, number];

class Pass {
  private readonly parts: THREE.BufferGeometry[] = [];
  private seed: number;
  /** `detail` 1 for close-ups; lower keeps the shapes but rounds them with fewer faces. */
  constructor(seed: number, private readonly detail = 1) {
    this.seed = seed;
  }

  private cut(n: number, least: number): number {
    return Math.max(least, Math.round(n * this.detail));
  }

  rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Between a and b. */
  in(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  add(geo: THREE.BufferGeometry, hex: string, at: P3 = [0, 0, 0], turn: P3 = [0, 0, 0], size: P3 = [1, 1, 1], vary = 0.05): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute("uv");
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size)));
    const c = new THREE.Color(hex).multiplyScalar(1 + (this.rnd() - 0.5) * 2 * vary), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
    return this;
  }

  ball(r: number, hex: string, at: P3, size: P3 = [1, 1, 1], turn: P3 = [0, 0, 0], seg = 14): this {
    return this.add(new THREE.SphereGeometry(r, this.cut(seg, 6), this.cut(Math.max(6, seg * 0.7), 4)), hex, at, turn, size);
  }

  box(w: number, h: number, d: number, hex: string, at: P3, turn: P3 = [0, 0, 0]): this {
    return this.add(new THREE.BoxGeometry(w, h, d), hex, at, turn);
  }

  cyl(top: number, bottom: number, h: number, hex: string, at: P3, turn: P3 = [0, 0, 0], seg = 24): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, this.cut(seg, 6)), hex, at, turn);
  }

  ring(r: number, t: number, hex: string, at: P3, turn: P3 = [Math.PI / 2, 0, 0], seg = 32): this {
    return this.add(new THREE.TorusGeometry(r, t, this.cut(8, 4), this.cut(seg, 10)), hex, at, turn);
  }

  /** Surface of revolution from [radius, height] pairs. */
  spun(profile: ReadonlyArray<readonly [number, number]>, hex: string, at: P3 = [0, 0, 0], seg = 36): this {
    return this.add(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), this.cut(seg, 12)), hex, at, [0, 0, 0], [1, 1, 1], 0.01);
  }

  tube(points: readonly P3[], r: number, hex: string, seg = 20): this {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), this.cut(seg, 5), r, this.cut(6, 3), false), hex);
  }

  /** Shallow plate; food goes on at y ≈ 0.014. */
  plate(r = 0.135, hex = "#f6f1e6", rim = "#e4dccb"): this {
    this.spun([[0, 0.004], [r * 0.6, 0.002], [r * 0.95, 0.017], [r, 0.02], [r * 0.985, 0.023], [r * 0.68, 0.012], [0, 0.011]], hex);
    return this.ring(r * 0.985, 0.0022, rim, [0, 0.0215, 0]);
  }

  /** Bowl filled to `fill`; returns the pass. */
  bowl(r: number, h: number, hex: string, soup: string, fill = 0.82): this {
    this.spun([[0, 0.002], [r * 0.45, 0], [r * 0.5, 0.008], [r * 0.82, h * 0.45], [r, h], [r * 0.955, h], [r * 0.78, h * 0.48], [r * 0.4, 0.014], [0, 0.012]], hex);
    return this.cyl(r * (0.8 + fill * 0.16), r * 0.7, 0.004, soup, [0, h * fill, 0]);
  }

  /** Straight glass with a drink in it, a rim and a base. */
  glass(r0: number, r1: number, h: number, liquid: string, fill = 0.88, tint = "#cfe3e2"): this {
    this.spun([[0, 0.008], [r0 * 0.94, 0.009], [r0 + (r1 - r0) * fill - 0.001, h * fill], [0, h * fill]], liquid);
    this.cyl(r0, r0 * 0.96, 0.009, tint, [0, 0.0045, 0]);
    this.ring(r1, 0.0018, tint, [0, h, 0]);
    // The empty part of the glass above the drink.
    return this.add(new THREE.CylinderGeometry(r1, r0 + (r1 - r0) * fill, h * (1 - fill), 28, 1, true), tint, [0, h * (1 - (1 - fill) / 2), 0]);
  }

  straw(hex: string, x: number, z: number, h: number, lean = 0.2): this {
    return this.cyl(0.0032, 0.0032, h, hex, [x + Math.sin(lean) * h * 0.2, h / 2 + 0.01, z], [0, 0, -lean], 8);
  }

  leaf(hex: string, at: P3, turn = 0, s = 1): this {
    return this.ball(0.013 * s, hex, at, [1, 0.18, 0.55], [0.15, turn, 0.2], 10);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts) as THREE.BufferGeometry;
    g.computeBoundingBox();
    return g;
  }
}

function chips(p: Pass, n: number, spot: () => { at: P3; turn: P3 }): void {
  for (let k = 0; k < n; k++) {
    const { at, turn } = spot();
    p.box(0.0085, p.in(0.055, 0.082), 0.0085, k % 4 ? "#efbf5a" : "#dba03f", at, turn);
  }
}

const MAKE: Record<DishId, (p: Pass) => void> = {
  /* ---------------- Pier Grill ---------------- */
  burger(p) {
    p.spun([[0, 0], [0.05, 0], [0.058, 0.007], [0.058, 0.017], [0.052, 0.022], [0, 0.022]], "#d89a4c");
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * 6.283;
      p.ball(0.02, "#7fae3d", [Math.sin(a) * 0.05, 0.026 + (k % 2) * 0.003, Math.cos(a) * 0.05], [1, 0.22, 0.8], [0.3 * Math.cos(a), a, 0]);
    }
    for (const y of [0.037, 0.062]) {
      p.spun([[0, -0.009], [0.05, -0.009], [0.057, -0.003], [0.057, 0.004], [0.05, 0.009], [0, 0.009]], "#5d3421", [0, y, 0]);
      // Cheese: a square slice with its corners hanging over the side.
      p.box(0.088, 0.003, 0.088, "#ffb52b", [0, y + 0.0105, 0], [0, 0.4, 0]);
      for (let k = 0; k < 4; k++) {
        const a = 0.4 + Math.PI / 4 + (k * Math.PI) / 2;
        p.box(0.03, 0.003, 0.03, "#ffab1f", [Math.sin(a) * 0.057, y + 0.003, Math.cos(a) * 0.057], [0.9 * Math.cos(a), Math.PI / 4 + 0.4, -0.9 * Math.sin(a)]);
      }
    }
    for (const [x, z] of [[0.024, 0.016], [-0.022, 0.02], [0.002, -0.027]]) p.cyl(0.021, 0.021, 0.005, "#d8402c", [x, 0.077, z]);
    p.spun([[0.056, 0], [0.061, 0.006], [0.058, 0.02], [0.044, 0.035], [0.022, 0.043], [0, 0.045]], "#c97f35", [0, 0.08, 0]);
    p.spun([[0, 0], [0.056, 0]], "#eccb8d", [0, 0.0805, 0]);
    for (let k = 0; k < 34; k++) {
      const t = Math.sqrt(p.rnd()) * 0.046, a = p.in(0, 6.283), y = 0.08 + 0.0455 * Math.sqrt(Math.max(0, 1 - (t / 0.063) ** 2));
      p.ball(0.0028, "#f7e6bd", [Math.sin(a) * t, y, Math.cos(a) * t], [0.7, 0.55, 1.3], [0, p.in(0, 3), 0], 6);
    }
  },
  hotdog(p) {
    p.box(0.23, 0.006, 0.105, "#f3ead6", [0, 0.003, 0]);
    for (const s of [-1, 1]) p.add(new THREE.CapsuleGeometry(0.0255, 0.135, 6, 16), "#d89b50", [0, 0.03, s * 0.021], [0, 0, Math.PI / 2]);
    p.add(new THREE.CapsuleGeometry(0.0175, 0.158, 6, 16), "#a8432a", [0, 0.05, 0], [0, 0, Math.PI / 2]);
    p.tube(Array.from({ length: 17 }, (_, k): P3 => [-0.082 + k * 0.01025, 0.0685, k % 2 ? 0.009 : -0.009]), 0.0032, "#ffc928", 70);
    for (let k = 0; k < 26; k++) p.box(p.in(0.007, 0.014), 0.003, 0.0035, k % 3 ? "#c98f45" : "#8a5426", [p.in(-0.08, 0.08), 0.066 + p.in(0, 0.004), p.in(-0.013, 0.013)], [p.in(-0.4, 0.4), p.in(0, 3), p.in(-0.4, 0.4)]);
  },
  fishchips(p) {
    p.plate(0.15, "#f6f1e6", "#2b7f8c");
    chips(p, 34, () => ({ at: [p.in(-0.09, 0.02), 0.022 + p.rnd() * 0.03, p.in(-0.075, 0.03)], turn: [Math.PI / 2 + p.in(-0.3, 0.3), 0, p.in(0, 3.1)] }));
    p.ball(0.06, "#d68f35", [0.02, 0.054, 0.022], [1.75, 0.36, 0.62], [0, 0.3, 0.12], 18);
    p.ball(0.045, "#e2a045", [0.05, 0.063, 0.01], [1.3, 0.34, 0.66], [0, 0.5, 0.1], 16);
    for (let k = 0; k < 26; k++) p.ball(p.in(0.005, 0.011), k % 2 ? "#e6ab52" : "#c9822e", [0.02 + p.in(-0.085, 0.09), 0.062 + p.in(-0.006, 0.013), 0.02 + p.in(-0.028, 0.028)], [1.3, 0.6, 1], [0, p.in(0, 3), 0], 7);
    p.cyl(0.028, 0.024, 0.026, "#f3efe4", [0.085, 0.029, -0.062]).cyl(0.025, 0.025, 0.004, "#86ad4a", [0.085, 0.042, -0.062]);
    p.add(new THREE.CylinderGeometry(0.03, 0.03, 0.013, 20, 1, false, 0, Math.PI), "#ffd83a", [-0.055, 0.045, 0.082], [Math.PI / 2 - 0.3, 0, 0.2]);
    p.leaf("#4f8d3a", [0.075, 0.08, 0.02], 0.6, 1.2);
  },
  fries(p) {
    p.add(new THREE.CylinderGeometry(0.05, 0.036, 0.085, 4, 1, false), "#d8432f", [0, 0.0425, 0], [0, Math.PI / 4, 0], [1.15, 1, 0.72]);
    p.box(0.05, 0.03, 0.002, "#f8ead2", [0, 0.045, 0.0232], [-0.12, 0, 0]);
    chips(p, 46, () => {
      const x = p.in(-0.034, 0.034), z = p.in(-0.017, 0.017);
      return { at: [x, 0.092 + p.in(-0.008, 0.02), z], turn: [z * 8, p.in(0, 1.5), -x * 6 + p.in(-0.08, 0.08)] };
    });
  },
  shake(p) {
    p.spun([[0.036, 0], [0.037, 0.004], [0.012, 0.011], [0.01, 0.022], [0.026, 0.036], [0.034, 0.08], [0.042, 0.142], [0, 0.142]], "#f29bb0");
    p.spun([[0.0365, 0], [0.0375, 0.004], [0.0125, 0.0115], [0.0105, 0.022]], "#d5e6e4").ring(0.043, 0.002, "#d5e6e4", [0, 0.145, 0]);
    for (let k = 0; k < 5; k++) p.ring(0.031 - k * 0.0062, 0.0098 - k * 0.0007, "#fffaf0", [0, 0.15 + k * 0.0092, 0]);
    p.ball(0.01, "#fffaf0", [0, 0.198, 0]).ball(0.0105, "#c81f2f", [0.001, 0.207, 0]).tube([[0, 0.215, 0], [0.006, 0.228, 0.002], [0.016, 0.236, 0.004]], 0.001, "#5b7a35", 8);
    for (let k = 0; k < 14; k++) p.box(0.006, 0.0018, 0.0018, ["#ff7a5c", "#ffd23f", "#4fb0c6", "#b4233a"][k % 4], [p.in(-0.026, 0.026), 0.166 + p.in(0, 0.008), p.in(-0.026, 0.026)], [0, p.in(0, 3), 0.3]);
    p.straw("#d8432f", 0.018, -0.012, 0.235, 0.12);
  },
  cola(p) {
    p.glass(0.029, 0.037, 0.145, "#3a1710", 0.86);
    for (let k = 0; k < 5; k++) p.box(0.019, 0.019, 0.019, "#d9ecef", [p.in(-0.018, 0.018), 0.124 + p.in(0, 0.01), p.in(-0.018, 0.018)], [p.in(0, 1), p.in(0, 2), p.in(0, 1)]);
    p.straw("#f4ead8", -0.006, 0.004, 0.2, -0.16);
    p.cyl(0.02, 0.02, 0.004, "#ffd83a", [0.036, 0.146, 0], [0, 0, 1.45]);
  },

  /* ---------------- Tandoor House ---------------- */
  butterchicken(p) {
    p.plate(0.16, "#c9954a", "#e6be78");
    p.add(new THREE.CylinderGeometry(0.062, 0.045, 0.052, 32), "#b9713a", [-0.05, 0.04, 0.01]).ring(0.062, 0.003, "#e2a566", [-0.05, 0.066, 0.01]);
    p.cyl(0.058, 0.058, 0.004, "#e4702a", [-0.05, 0.065, 0.01]);
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4, r = 0.012 + (k % 4) * 0.009;
      p.ball(0.0145, k % 2 ? "#d05d20" : "#b94a18", [-0.05 + Math.sin(a) * r, 0.0675, 0.01 + Math.cos(a) * r], [1.2, 0.65, 0.9], [0, a, 0], 9);
    }
    p.tube([[-0.082, 0.0735, 0.0], [-0.055, 0.078, 0.022], [-0.032, 0.0765, 0.0], [-0.055, 0.0775, -0.016], [-0.066, 0.076, 0.004]], 0.0021, "#fff4e0", 30);
    for (const [x, z] of [[-0.046, 0.004], [-0.056, 0.012]]) p.leaf("#3f8a34", [x, 0.08, z], x * 40, 0.8);
    for (const [y, r] of [[0.021, 0.35], [0.031, -0.25]]) {
      p.ball(0.062, "#edc98c", [0.068, y, 0.012], [0.86, 0.09, 1.22], [0.04, r, 0.05], 20);
      for (let k = 0; k < 11; k++) p.ball(p.in(0.005, 0.011), k % 3 ? "#b9793a" : "#7d4a20", [0.068 + p.in(-0.034, 0.034), y + 0.0045, 0.012 + p.in(-0.05, 0.05)], [1, 0.16, 1], [0, 0, 0], 8);
    }
  },
  biryani(p) {
    p.bowl(0.1, 0.055, "#b06a35", "#d99a35", 0.8);
    for (let k = 0; k < 330; k++) {
      const r = Math.sqrt(p.rnd()) * 0.084, a = p.in(0, 6.283), y = 0.046 + 0.045 * (1 - (r / 0.088) ** 2);
      p.box(0.0135, 0.0032, 0.0032, ["#fbf1d8", "#f7d983", "#f3b23c", "#fbf1d8", "#e8902d"][k % 5], [Math.sin(a) * r, y + p.in(-0.003, 0.004), Math.cos(a) * r], [p.in(-0.5, 0.5), p.in(0, 3.1), p.in(-0.5, 0.5)]);
    }
    for (const [x, z, t] of [[-0.03, 0.02, 0.4], [0.035, 0.024, 1.4], [0.008, -0.036, 2.4]]) p.ball(0.022, "#a5521f", [x, 0.084, z], [1.35, 0.7, 0.85], [0, t, 0.2]);
    p.ball(0.019, "#fbf6ea", [0.0, 0.094, 0.012], [1.2, 0.5, 0.9]).ball(0.0095, "#ffb01f", [0.0, 0.1, 0.012], [1, 0.45, 1]);
    for (let k = 0; k < 5; k++) p.leaf("#3e8a3a", [p.in(-0.045, 0.045), 0.092, p.in(-0.045, 0.045)], k * 1.3);
    for (let k = 0; k < 18; k++) p.box(0.013, 0.002, 0.002, "#6e3513", [p.in(-0.05, 0.05), 0.093 + p.in(-0.006, 0.003), p.in(-0.05, 0.05)], [0, p.in(0, 3), p.in(-0.4, 0.4)]);
  },
  chole(p) {
    p.plate(0.16, "#c9954a", "#e6be78");
    p.add(new THREE.CylinderGeometry(0.056, 0.042, 0.044, 30), "#d9dcda", [-0.07, 0.036, 0.03]).ring(0.056, 0.0026, "#f2f4f2", [-0.07, 0.058, 0.03]);
    p.cyl(0.052, 0.052, 0.004, "#6b3014", [-0.07, 0.056, 0.03]);
    for (let k = 0; k < 40; k++) {
      const r = Math.sqrt(p.rnd()) * 0.043, a = p.in(0, 6.283);
      p.ball(0.0075, k % 3 ? "#b8762f" : "#8f4f1d", [-0.07 + Math.sin(a) * r, 0.06 + p.in(0, 0.006), 0.03 + Math.cos(a) * r], [1, 0.9, 1], [0, 0, 0], 7);
    }
    p.ball(0.052, "#e3a144", [0.055, 0.048, -0.03], [1.12, 0.68, 1.05], [0, 0, 0.12], 20).ball(0.05, "#edb35a", [0.06, 0.047, 0.055], [1.08, 0.66, 0.98], [0.1, 0, -0.1], 20);
    for (let k = 0; k < 14; k++) p.ball(0.009, "#c57c2b", [0.057 + p.in(-0.036, 0.036), 0.079 + p.in(-0.004, 0), (k % 2 ? 0.055 : -0.03) + p.in(-0.03, 0.03)], [1, 0.25, 1], [0, 0, 0], 7);
    for (let k = 0; k < 3; k++) p.ring(0.016 - k * 0.003, 0.0022, "#c7477a", [-0.035 + k * 0.012, 0.018 + k * 0.003, -0.085]);
    p.cyl(0.004, 0.0065, 0.05, "#4f9a3a", [-0.075, 0.021, -0.075], [Math.PI / 2, 0, 1.1], 8);
    p.leaf("#3f8a34", [-0.068, 0.068, 0.03], 0.5);
  },
  samosa(p) {
    p.plate(0.135, "#f3e6cf", "#c2571f");
    const one = (x: number, z: number, t: number, lean = 0): void => {
      p.add(new THREE.ConeGeometry(0.052, 0.074, 3), "#d28a35", [x, 0.05, z], [lean, t, 0], [1, 1, 0.8], 0.04);
      for (let q = 0; q < 3; q++) {
        const a = t + (q * Math.PI * 2) / 3;
        for (let k = 0; k < 6; k++) p.ball(0.0055, k % 2 ? "#e5a64e" : "#b9712a", [x + Math.sin(a) * 0.05 * (1 - k * 0.16), 0.018 + k * 0.0115, z + Math.cos(a) * 0.05 * 0.82 * (1 - k * 0.16)], [1, 1.2, 1], [0, 0, 0], 7);
      }
    };
    one(-0.045, 0.018, 0.2);
    one(0.043, 0.03, 1.1);
    one(0.0, -0.047, 0.7);
    for (const [x, z, c] of [[0.082, -0.048, "#4c8d3a"], [-0.083, -0.045, "#7a2a15"]] as const) p.cyl(0.027, 0.022, 0.024, "#f8f3e8", [x, 0.026, z]).cyl(0.0235, 0.0235, 0.003, c, [x, 0.0375, z]);
    for (let k = 0; k < 4; k++) p.leaf("#3f8a34", [p.in(-0.02, 0.02), 0.02, 0.085 + p.in(-0.01, 0.01)], k * 1.4);
  },
  lassi(p) {
    p.glass(0.03, 0.038, 0.155, "#ffb62e", 0.93);
    p.ball(0.037, "#ffd98a", [0, 0.146, 0], [1, 0.3, 1], [0, 0, 0], 20);
    for (let k = 0; k < 26; k++) p.box(0.004, 0.002, 0.003, k % 2 ? "#6f9a3a" : "#e8842a", [p.in(-0.02, 0.02), 0.1575, p.in(-0.02, 0.02)], [0, p.in(0, 3), 0]);
    p.straw("#c2571f", 0.012, 0.006, 0.21, 0.14).leaf("#3f8a34", [-0.012, 0.163, 0.006], 0.8, 1.2);
  },
  chai(p) {
    p.cyl(0.052, 0.048, 0.004, "#b9713a", [0, 0.002, 0]);
    p.glass(0.025, 0.031, 0.088, "#b9733a", 0.88, "#e2efea");
    for (let k = 0; k < 8; k++) p.box(0.0045, 0.082, 0.0015, "#d99a62", [Math.sin((k / 8) * 6.283) * 0.0285, 0.045, Math.cos((k / 8) * 6.283) * 0.0285], [0, (k / 8) * 6.283, 0]);
    p.cyl(0.026, 0.026, 0.003, "#d6a06a", [0, 0.079, 0]);
    p.box(0.055, 0.007, 0.028, "#e0b26a", [0.03, 0.008, 0.046], [0, 0.5, 0]).cyl(0.003, 0.003, 0.055, "#6a3a1c", [0.006, 0.09, 0.002], [0, 0, 0.75], 7);
  },

  /* ---------------- Casa Luna ---------------- */
  margherita(p) {
    p.cyl(0.17, 0.17, 0.008, "#a9743f", [0, 0.004, 0], [0, 0, 0], 40);
    p.cyl(0.15, 0.15, 0.007, "#e2ae62", [0, 0.0115, 0], [0, 0, 0], 40).cyl(0.136, 0.136, 0.004, "#cf3d22", [0, 0.0165, 0], [0, 0, 0], 40);
    for (let k = 0; k < 34; k++) {
      const a = (k / 34) * 6.283;
      p.ball(0.0145, k % 5 === 0 ? "#8a5426" : k % 2 ? "#dca055" : "#e9b970", [Math.sin(a) * 0.144, 0.019, Math.cos(a) * 0.144], [1.15, 0.85, 1], [0, a, 0], 9);
    }
    for (let k = 0; k < 13; k++) {
      const a = k * 2.4, r = 0.026 + 0.026 * Math.sqrt(k) * 1.02;
      p.ball(0.02, "#fdf6e4", [Math.sin(a) * r, 0.0185, Math.cos(a) * r], [p.in(0.9, 1.35), 0.2, p.in(0.8, 1.1)], [0, a, 0], 12);
    }
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4 + 1, r = 0.02 + 0.03 * Math.sqrt(k);
      p.leaf("#3b8a35", [Math.sin(a) * r, 0.0245, Math.cos(a) * r], a, 1.45);
    }
  },
  spaghetti(p) {
    p.plate(0.15);
    for (let k = 0; k < 26; k++) {
      const r = p.in(0.02, 0.072), y = 0.02 + (1 - r / 0.08) * 0.042, tilt = p.in(-0.22, 0.22);
      p.ring(r, 0.0032, k % 3 ? "#f0c869" : "#e2b04f", [p.in(-0.008, 0.008), y, p.in(-0.008, 0.008)], [Math.PI / 2 + tilt, p.in(-0.2, 0.2), 0], 26);
    }
    p.ball(0.046, "#c8371f", [0, 0.052, 0], [1.1, 0.42, 1.05], [0, 0, 0], 18);
    for (let k = 0; k < 14; k++) p.ball(0.008, "#d94c2c", [p.in(-0.045, 0.045), 0.062 + p.in(-0.01, 0.004), p.in(-0.045, 0.045)], [1.2, 0.7, 1], [0, 0, 0], 8);
    p.ball(0.021, "#6b3219", [-0.02, 0.078, 0.006]).ball(0.0205, "#7a3b1d", [0.022, 0.077, -0.008]);
    for (let k = 0; k < 22; k++) p.box(0.008, 0.0014, 0.003, "#fff5da", [p.in(-0.04, 0.04), 0.078 + p.in(-0.008, 0.012), p.in(-0.035, 0.035)], [p.in(-0.5, 0.5), p.in(0, 3), 0.2]);
    p.leaf("#3b8a35", [0.002, 0.096, 0.012], 0.4, 1.5).leaf("#46983e", [0.008, 0.094, -0.004], 2, 1.3);
  },
  caprese(p) {
    p.plate(0.145);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283, tom = k % 2 === 0;
      p.add(new THREE.CylinderGeometry(0.036, 0.036, 0.0105, 24), tom ? "#d23b28" : "#fbf5e6", [Math.sin(a) * 0.075, 0.029, Math.cos(a) * 0.075], [0, a, 0.42]);
      if (tom) p.leaf("#3b8a35", [Math.sin(a + 0.24) * 0.078, 0.045, Math.cos(a + 0.24) * 0.078], a, 1.5);
    }
    p.ball(0.02, "#2b1410", [0, 0.014, 0], [1.1, 0.12, 1.1]);
    for (let k = 0; k < 5; k++) p.leaf(k % 2 ? "#3b8a35" : "#4da243", [Math.sin(k * 1.26) * 0.014, 0.022 + k * 0.002, Math.cos(k * 1.26) * 0.014], k * 1.26, 1.7);
    p.tube(Array.from({ length: 16 }, (_, k): P3 => [Math.sin(k * 0.42) * 0.112, 0.0215, Math.cos(k * 0.42) * 0.112]), 0.0017, "#2b1410", 60);
  },
  tiramisu(p) {
    p.plate(0.12);
    for (const [y, h, c] of [[0.012, 0.014, "#a8713c"], [0.026, 0.013, "#fbf0d8"], [0.039, 0.013, "#9a6432"], [0.052, 0.014, "#fdf4e0"]] as const) p.box(0.1, h, 0.075, c, [0, y + h / 2, 0], [0, 0.35, 0]);
    p.box(0.1, 0.003, 0.075, "#4a2817", [0, 0.0675, 0], [0, 0.35, 0]);
    for (let k = 0; k < 3; k++) p.ball(0.011, "#fff8ea", [-0.03 + k * 0.026, 0.074, 0.008 - k * 0.009], [1, 0.9, 1]);
    for (let k = 0; k < 5; k++) p.ball(0.0055, "#2f1810", [0.055 + p.in(-0.01, 0.015), 0.017, 0.06 + p.in(-0.012, 0.012)], [1.3, 0.8, 1], [0, p.in(0, 3), 0], 8);
    p.leaf("#3b8a35", [0.022, 0.082, -0.012], 0.6, 1.3);
  },
  espresso(p) {
    p.spun([[0, 0.003], [0.03, 0.002], [0.058, 0.011], [0.06, 0.014], [0.03, 0.007], [0, 0.007]], "#fbf6ea");
    p.spun([[0, 0.007], [0.018, 0.008], [0.029, 0.03], [0.032, 0.056], [0.0295, 0.056], [0.027, 0.034], [0, 0.03]], "#fbf6ea");
    p.cyl(0.028, 0.026, 0.003, "#6b3517", [0, 0.049, 0]).ring(0.017, 0.004, "#a86a34", [0, 0.0495, 0]);
    p.ring(0.0125, 0.0034, "#fbf6ea", [0.041, 0.035, 0], [0, 0, 0]);
    p.box(0.022, 0.006, 0.014, "#d6a45f", [-0.042, 0.018, 0.018], [0, 0.6, 0]).tube([[0.0, 0.017, 0.046], [0.03, 0.019, 0.044], [0.052, 0.02, 0.034]], 0.0018, "#c7ccca", 8).ball(0.007, "#c7ccca", [-0.004, 0.017, 0.046], [1.4, 0.4, 1], [0, 0, 0], 8);
  },
  limonata(p) {
    p.glass(0.031, 0.037, 0.15, "#f7ea9a", 0.88);
    for (let k = 0; k < 4; k++) p.box(0.019, 0.019, 0.019, "#e9f5f0", [p.in(-0.018, 0.018), 0.131 + p.in(0, 0.008), p.in(-0.018, 0.018)], [p.in(0, 1), p.in(0, 2), p.in(0, 1)]);
    p.cyl(0.023, 0.023, 0.005, "#ffd83a", [0.037, 0.15, 0], [0, 0, 1.4]).cyl(0.019, 0.019, 0.0056, "#fff3a8", [0.037, 0.15, 0], [0, 0, 1.4]);
    p.straw("#3b8a5a", -0.01, 0.004, 0.21, -0.12);
    for (let k = 0; k < 4; k++) p.leaf("#4da243", [-0.008 + p.in(-0.008, 0.008), 0.152 + k * 0.004, 0.01 + p.in(-0.006, 0.006)], k * 1.5, 1.3);
  },

  /* ---------------- Koi Noodle Bar ---------------- */
  ramen(p) {
    p.bowl(0.115, 0.078, "#23272b", "#e3b36b", 0.84).ring(0.114, 0.0026, "#c0392f", [0, 0.0785, 0]);
    for (let k = 0; k < 20; k++) {
      const x = p.in(-0.055, 0.03), z = p.in(-0.03, 0.055);
      p.ring(p.in(0.014, 0.034), 0.0028, k % 2 ? "#f6dc93" : "#eccb78", [x * 0.7, 0.068 + p.in(0, 0.004), z * 0.7], [Math.PI / 2 + p.in(-0.14, 0.14), 0, 0], 22);
    }
    for (const [x, z, t] of [[-0.052, -0.034, 0.5], [-0.018, -0.058, 0.1]]) {
      p.cyl(0.031, 0.031, 0.008, "#b9744a", [x, 0.0745, z], [0.18, t, 0.1]).ring(0.021, 0.0042, "#ecc3a0", [x, 0.0785, z + 0.001], [Math.PI / 2 + 0.18, 0, 0]).cyl(0.012, 0.012, 0.009, "#96532f", [x, 0.0748, z], [0.18, t, 0.1]);
    }
    for (const [x, z] of [[0.052, -0.026], [0.062, 0.018]]) p.ball(0.021, "#fbf6ea", [x, 0.073, z], [1, 0.62, 1.25]).ball(0.0115, "#f79a1e", [x, 0.0815, z], [1, 0.45, 1.05]);
    p.box(0.055, 0.075, 0.0025, "#1d3527", [0.02, 0.1, -0.09], [-0.2, 0.15, 0.06]).box(0.05, 0.07, 0.0025, "#254330", [-0.02, 0.095, -0.094], [-0.22, -0.1, -0.1]);
    for (let k = 0; k < 24; k++) p.ring(0.0042, 0.0014, k % 2 ? "#6fb04a" : "#a5cf6a", [p.in(-0.03, 0.035), 0.078 + p.in(0, 0.003), p.in(0.0, 0.05)], [Math.PI / 2 + p.in(-0.3, 0.3), 0, 0], 8);
    p.cyl(0.017, 0.017, 0.005, "#fdf7ee", [0.022, 0.078, 0.062], [0, 0, 0], 12).ring(0.0075, 0.0018, "#e8638a", [0.022, 0.081, 0.062]);
    for (const s of [0, 1]) p.cyl(0.003, 0.002, 0.24, "#7a2a20", [0.045 + s * 0.012, 0.088, 0.03 - s * 0.004], [Math.PI / 2, 0, 0.35], 7);
  },
  sushi(p) {
    p.box(0.27, 0.012, 0.13, "#5d3a22", [0, 0.018, 0]);
    for (const x of [-0.1, 0.1]) p.box(0.02, 0.012, 0.11, "#4a2d1a", [x, 0.006, 0]);
    [["#f58a4b", "#fbd3b4"], ["#c22c3a", "#d9525c"], ["#f7b199", "#ef7f5e"], ["#f58a4b", "#fbd3b4"]].forEach(([c, d], k) => {
      const x = -0.095 + k * 0.045;
      p.add(new THREE.CapsuleGeometry(0.0125, 0.035, 5, 12), "#fdfaf1", [x, 0.0365, -0.024], [Math.PI / 2, 0, 0], [1, 1, 0.92]);
      p.add(new THREE.CapsuleGeometry(0.0145, 0.042, 5, 12), c, [x, 0.0465, -0.024], [Math.PI / 2, 0, 0], [1, 1, 0.5]);
      for (let q = 0; q < 3; q++) p.box(0.022, 0.0014, 0.0026, d, [x, 0.0536, -0.04 + q * 0.014], [0, 0.4, 0]);
    });
    for (let k = 0; k < 6; k++) {
      const x = -0.1 + (k % 3) * 0.034, z = 0.02 + Math.floor(k / 3) * 0.033;
      p.cyl(0.0148, 0.0148, 0.022, "#1c2b22", [x, 0.035, z], [0, 0, 0], 18).cyl(0.0128, 0.0128, 0.0232, "#fdfaf1", [x, 0.035, z], [0, 0, 0], 16).cyl(0.0052, 0.0052, 0.024, k % 2 ? "#7fbf5a" : "#f58a4b", [x, 0.035, z], [0, 0, 0], 10);
    }
    p.ball(0.012, "#8fc065", [0.045, 0.031, 0.036], [1, 0.8, 1]);
    for (let k = 0; k < 6; k++) p.ball(0.013, "#f6b7ad", [0.078 + p.in(-0.008, 0.008), 0.028 + k * 0.002, 0.036 + p.in(-0.008, 0.008)], [1.1, 0.16, 0.8], [p.in(-0.4, 0.4), k, 0.2], 9);
    p.cyl(0.023, 0.018, 0.016, "#2a2f33", [0.105, 0.032, -0.03]).cyl(0.02, 0.02, 0.003, "#2b120c", [0.105, 0.039, -0.03]);
  },
  gyoza(p) {
    p.plate(0.14, "#2f363b", "#59656c");
    for (let k = 0; k < 6; k++) {
      const x = -0.075 + k * 0.03;
      p.ball(0.031, "#f0ddb4", [x, 0.03, -0.012], [0.46, 0.62, 1.12], [0, 0.12, 0], 16);
      p.ball(0.03, "#c07e34", [x, 0.0175, -0.012], [0.46, 0.28, 1.08], [0, 0.12, 0], 14);
      for (let q = 0; q < 6; q++) p.ball(0.006, "#f8ebca", [x + 0.002, 0.0475 - Math.abs(q - 2.5) * 0.0035, -0.036 + q * 0.0098], [0.55, 1, 0.8], [0, 0, 0], 7);
    }
    p.cyl(0.028, 0.023, 0.02, "#f3efe4", [0.075, 0.026, 0.074]).cyl(0.0245, 0.0245, 0.003, "#3a1a10", [0.075, 0.0355, 0.074]);
    for (let k = 0; k < 20; k++) p.ring(0.0042, 0.0014, k % 2 ? "#6fb04a" : "#a5cf6a", [p.in(-0.075, 0.075), 0.05 + p.in(-0.004, 0.002), p.in(-0.03, 0.012)], [Math.PI / 2 + p.in(-0.4, 0.4), 0, 0], 8);
  },
  mochi(p) {
    p.plate(0.115, "#2f363b", "#59656c");
    for (const [x, z, c, d] of [[-0.036, 0.016, "#f6b9c6", "#e58da0"], [0.036, 0.02, "#a9c97c", "#83a856"], [0.0, -0.038, "#8c8a8c", "#5f5d61"]] as const) {
      p.ball(0.0335, c, [x, 0.038, z], [1, 0.78, 1], [0, 0, 0], 20);
      for (let k = 0; k < 16; k++) p.ball(0.0022, d, [x + p.in(-0.02, 0.02), 0.061 + p.in(-0.003, 0.0), z + p.in(-0.02, 0.02)], [1, 0.6, 1], [0, 0, 0], 6);
    }
    p.leaf("#3b8a35", [0.03, 0.02, -0.055], 0.8, 1.6);
  },
  matcha(p) {
    p.glass(0.031, 0.037, 0.145, "#f6f2e2", 0.88);
    p.spun([[0, 0.066], [0.0338, 0.064], [0.0366, 0.1255], [0, 0.128]], "#7fae4a").spun([[0.0328, 0.05], [0.0339, 0.066]], "#bcd08c");
    for (let k = 0; k < 4; k++) p.box(0.019, 0.019, 0.019, "#dcebc4", [p.in(-0.017, 0.017), 0.126 + p.in(0, 0.008), p.in(-0.017, 0.017)], [p.in(0, 1), p.in(0, 2), p.in(0, 1)]);
    p.straw("#2a2f33", 0.006, 0.006, 0.205, 0.14);
  },
  yuzu(p) {
    p.glass(0.03, 0.036, 0.15, "#fbe07a", 0.87);
    for (let k = 0; k < 4; k++) p.box(0.019, 0.019, 0.019, "#f4f6e2", [p.in(-0.017, 0.017), 0.13 + p.in(0, 0.008), p.in(-0.017, 0.017)], [p.in(0, 1), p.in(0, 2), p.in(0, 1)]);
    for (let k = 0; k < 3; k++) p.cyl(0.021, 0.021, 0.004, "#ffc02e", [(k - 1) * 0.006, 0.05 + k * 0.03, 0.0238], [Math.PI / 2 - 0.05, 0, 0], 18);
    p.cyl(0.022, 0.022, 0.005, "#ffc02e", [-0.036, 0.15, 0], [0, 0, 1.75]).cyl(0.018, 0.018, 0.0056, "#fff0a0", [-0.036, 0.15, 0], [0, 0, 1.75]).straw("#ff5d6c", 0.008, 0.002, 0.21, 0.14);
  },
};

const made = new Map<DishId, THREE.BufferGeometry>();

/** The dish as one coloured geometry. Shared: clone it before changing it. */
export function dishGeometry(id: DishId): THREE.BufferGeometry {
  let g = made.get(id);
  if (!g) {
    g = new THREE.BufferGeometry();
    const p = new Pass(7919 + id.length * 131 + id.charCodeAt(0) * 17);
    MAKE[id](p);
    g = p.build();
    made.set(id, g);
  }
  return g;
}

export const dishMaterial = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.02, side: THREE.DoubleSide });

/** A plainer copy, about a quarter of the size, for the dozens standing about on tables and counters. */
export function plainDish(id: DishId): THREE.BufferGeometry {
  const p = new Pass(7919 + id.length * 131 + id.charCodeAt(0) * 17, 0.42);
  MAKE[id](p);
  return p.build();
}

/** One wedge of pizza, for eating by hand. */
export function sliceGeometry(): THREE.BufferGeometry {
  const p = new Pass(4242), arc = 0.72;
  const wedge = (r: number, y: number, h: number, hex: string): void => {
    p.add(new THREE.CylinderGeometry(r, r, h, 12, 1, false, -arc / 2, arc), hex, [0, y, 0]);
  };
  wedge(0.15, 0.004, 0.007, "#e2ae62");
  wedge(0.136, 0.009, 0.004, "#cf3d22");
  for (let k = 0; k < 6; k++) p.ball(0.0145, k % 2 ? "#dca055" : "#c98d44", [Math.sin((k / 5 - 0.5) * arc) * 0.145, 0.011, Math.cos((k / 5 - 0.5) * arc) * 0.145], [1.1, 0.9, 1], [0, 0, 0], 9);
  for (const [x, z] of [[0, 0.06], [0.022, 0.1], [-0.022, 0.105]]) p.ball(0.018, "#fdf6e4", [x, 0.0115, z], [1.1, 0.2, 1], [0, 0, 0], 10);
  p.leaf("#3b8a35", [0.004, 0.017, 0.085], 0.5, 1.5);
  // Held by the crust: the point leads.
  return p.build().rotateY(Math.PI).translate(0, 0, 0.12);
}

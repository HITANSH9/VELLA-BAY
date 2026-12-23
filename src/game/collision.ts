import type { Collider } from "./buildings";

/** Uniform grid over the static boxes so every query only looks next door. */
export class ColliderGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly stamp: Uint32Array;
  private tick = 0;
  /** Outward face of the box the last `ray` stopped at. */
  readonly normal = { x: 0, y: 1, z: 0 };

  constructor(readonly all: readonly Collider[], private readonly size = 34) {
    this.stamp = new Uint32Array(all.length);
    all.forEach((c, i) => {
      for (let a = this.cell(c.minX); a <= this.cell(c.maxX); a++) {
        for (let b = this.cell(c.minZ); b <= this.cell(c.maxZ); b++) {
          const k = a * 4096 + b;
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      }
    });
  }

  private cell(v: number): number {
    return Math.floor((v + 2000) / this.size);
  }

  /** Boxes that start above head height (ceilings) only matter to rays. */
  near(x: number, z: number, r: number, fn: (c: Collider) => void, overhead = false): void {
    this.tick++;
    for (let a = this.cell(x - r); a <= this.cell(x + r); a++) {
      for (let b = this.cell(z - r); b <= this.cell(z + r); b++) {
        const list = this.cells.get(a * 4096 + b);
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === this.tick) continue;
          this.stamp[i] = this.tick;
          const c = this.all[i];
          if (!overhead && c.minY > 2.6) continue;
          if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) fn(c);
        }
      }
    }
  }

  blocked(x: number, z: number, r: number): boolean {
    let hit = false;
    this.near(x, z, r, () => {
      hit = true;
    });
    return hit;
  }

  /** Distance along a short ray to the first box, or `max`. The face it met is left in `normal`. */
  ray(o: { x: number; y: number; z: number }, dx: number, dy: number, dz: number, max: number): number {
    let best = max;
    this.near(o.x + (dx * max) / 2, o.z + (dz * max) / 2, max / 2 + 1, (c) => {
      let t0 = 0, t1 = best, axis = 0;
      for (const [p, d, lo, hi, n] of [[o.x, dx, c.minX, c.maxX, 1], [o.y, dy, c.minY, c.maxY, 2], [o.z, dz, c.minZ, c.maxZ, 3]] as const) {
        if (Math.abs(d) < 1e-7) {
          if (p < lo || p > hi) return;
          continue;
        }
        const a = (lo - p) / d, b = (hi - p) / d;
        const enter = Math.min(a, b);
        if (enter > t0) {
          t0 = enter;
          axis = d > 0 ? -n : n;
        }
        t1 = Math.min(t1, Math.max(a, b));
        if (t0 > t1) return;
      }
      if (t0 > 1e-3 && t0 < best) {
        best = t0;
        this.normal.x = Math.abs(axis) === 1 ? Math.sign(axis) : 0;
        this.normal.y = Math.abs(axis) === 2 ? Math.sign(axis) : 0;
        this.normal.z = Math.abs(axis) === 3 ? Math.sign(axis) : 0;
      }
    }, true);
    return best;
  }
}

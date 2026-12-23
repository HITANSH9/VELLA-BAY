import type { Agent } from "./npcs";

/** Pure hit tests: where a bullet meets a person, and which part of them. */

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export type Zone = "head" | "body" | "legs";

export interface BodyHit {
  t: number;
  zone: Zone;
}

/** Distance along a unit ray to a sphere, or -1. */
export function raySphere(o: V3, d: V3, x: number, y: number, z: number, r: number): number {
  const ox = o.x - x, oy = o.y - y, oz = o.z - z;
  const b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r, q = b * b - c;
  if (c < 0) return 0;
  return b < 0 && q >= 0 ? -b - Math.sqrt(q) : -1;
}

/** Distance along a unit ray to an upright capsule whose axis runs from y0 to y1, or -1. */
export function rayCapsule(o: V3, d: V3, x: number, z: number, y0: number, y1: number, r: number): number {
  const ox = o.x - x, oz = o.z - z, a = d.x * d.x + d.z * d.z;
  let best = -1;
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - r * r, q = b * b - a * c;
    if (q < 0) return -1;
    const t = (-b - Math.sqrt(q)) / a, y = o.y + d.y * t;
    if (t >= 0 && y >= y0 && y <= y1) best = t;
  }
  for (const y of [y0, y1]) {
    const t = raySphere(o, d, x, y, z, r);
    if (t >= 0 && (best < 0 || t < best)) best = t;
  }
  return best;
}

/** First contact with a person within `max`, or null. Anyone lying down is one low target. */
export function rayAgent(o: V3, d: V3, a: Agent, max: number): BodyHit | null {
  const dx = a.x - o.x, dz = a.z - o.z, along = dx * d.x + dz * d.z;
  if (along < -1 || Math.abs(dx) > max + 1.2 || Math.abs(dz) > max + 1.2) return null;
  const st = a.state;
  if (st === "down" || st === "up" || st === "sun") {
    const t = raySphere(o, d, a.x, a.y + a.air + 0.3, a.z, 0.5);
    return t >= 0 && t < max ? { t, zone: "body" } : null;
  }
  const h = a.look.height, w = a.look.bulk, y = a.y - (st === "bench" ? 0.37 * h : 0);
  let hit: BodyHit | null = null;
  const take = (t: number, zone: Zone): void => {
    if (t >= 0 && t < max && (!hit || t < hit.t)) hit = { t, zone };
  };
  take(raySphere(o, d, a.x, y + 1.645 * h, a.z, 0.15), "head");
  take(rayCapsule(o, d, a.x, a.z, y + 1.02 * h, y + 1.36 * h, 0.225 * w), "body");
  take(rayCapsule(o, d, a.x, a.z, Math.max(a.y + 0.15, y + 0.2), y + 0.86 * h, 0.175 * w), "legs");
  return hit;
}

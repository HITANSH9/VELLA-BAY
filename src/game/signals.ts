/**
 * Traffic-light timing shared by cars, pedestrians and the lamp heads.
 * Every city junction runs the same 26 s cycle with its own offset.
 */
export type Axis = "ns" | "ew";
export type Light = "green" | "amber" | "red";

export const CYCLE = 26;
let clock = 0;

export function advanceSignals(dt: number): void {
  clock += dt;
}

function local(ix: number, iz: number): number {
  return (clock + ix * 4 + iz * 8) % CYCLE;
}

export function lightFor(ix: number, iz: number, axis: Axis): Light {
  const t = local(ix, iz);
  const s = axis === "ns" ? t : (t + CYCLE - 13) % CYCLE;
  return s < 10 ? "green" : s < 12 ? "amber" : "red";
}

/** Seconds until cars on `axis` get a green again (0 while they may still move). */
export function redTimeLeft(ix: number, iz: number, axis: Axis): number {
  const t = local(ix, iz);
  const s = axis === "ns" ? t : (t + CYCLE - 13) % CYCLE;
  return s < 12 ? 0 : CYCLE - s;
}

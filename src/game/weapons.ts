/** Weapons. All original designs; damage is per projectile, before range falloff. */
export type WeaponId = "fists" | "pistol" | "smg" | "shotgun";

export interface WeaponDef {
  id: WeaponId;
  slot: number;
  name: string;
  kind: "melee" | "gun";
  /** True for two-handed weapons (hero holds them with both hands). */
  long: boolean;
  /** Shots per second. */
  rate: number;
  damage: number;
  pellets: number;
  headMul: number;
  /** Cone half-angle in radians at rest. */
  spread: number;
  range: number;
  mag: number;
  reserve: number;
  reload: number;
  /** Extra crosshair bloom per shot (0..1). */
  bloom: number;
  kick: number;
  /** Damage to bodywork from one hit. */
  vehicle: number;
  /** Heat added per shot fired in public. */
  heat: number;
  sound: { level: number; bright: number; len: number; rate: number; thump: number };
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: { id: "fists", slot: 1, name: "Fists", kind: "melee", long: false, rate: 2.3, damage: 18, pellets: 1, headMul: 1, spread: 0, range: 2.0, mag: 0, reserve: 0, reload: 0, bloom: 0, kick: 0.5, vehicle: 0, heat: 0, sound: { level: 0, bright: 0, len: 0, rate: 1, thump: 0 } },
  pistol: { id: "pistol", slot: 2, name: "Vela 9", kind: "gun", long: false, rate: 3.4, damage: 30, pellets: 1, headMul: 1.9, spread: 0.011, range: 110, mag: 12, reserve: 48, reload: 1.35, bloom: 0.2, kick: 0.7, vehicle: 6, heat: 1.6, sound: { level: 0.5, bright: 5200, len: 0.16, rate: 1.1, thump: 0.34 } },
  smg: { id: "smg", slot: 3, name: "Harbor SMG", kind: "gun", long: true, rate: 11, damage: 17, pellets: 1, headMul: 1.6, spread: 0.022, range: 80, mag: 28, reserve: 112, reload: 1.9, bloom: 0.075, kick: 0.32, vehicle: 4, heat: 1.1, sound: { level: 0.38, bright: 4200, len: 0.1, rate: 1.35, thump: 0.2 } },
  shotgun: { id: "shotgun", slot: 4, name: "Bay Broom", kind: "gun", long: true, rate: 1.15, damage: 15, pellets: 8, headMul: 1.25, spread: 0.055, range: 32, mag: 6, reserve: 30, reload: 2.5, bloom: 1, kick: 1, vehicle: 11, heat: 2.4, sound: { level: 0.8, bright: 2800, len: 0.32, rate: 0.8, thump: 0.62 } },
};

export const SLOTS: readonly WeaponId[] = ["fists", "pistol", "smg", "shotgun"];

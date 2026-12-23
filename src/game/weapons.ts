/** Weapons. All original designs; damage is per projectile, before range falloff. */
export type WeaponId = "fists" | "pistol" | "smg" | "shotgun";
export type GunId = Exclude<WeaponId, "fists">;

export interface GunSound {
  level: number;
  /** Cut-off of the crack in Hz: higher is sharper. */
  bright: number;
  len: number;
  /** Low-end punch. */
  thump: number;
  /** Echo off the buildings. */
  tail: number;
}

export interface WeaponDef {
  id: WeaponId;
  slot: number;
  name: string;
  kind: "melee" | "gun";
  /** Keeps firing while held. Semi-automatics fire per click, or slowly (`holdRate`) while held. */
  auto: boolean;
  /** Shots per second. */
  rate: number;
  holdRate: number;
  damage: number;
  pellets: number;
  headMul: number;
  limbMul: number;
  /** Cone half-angle in radians: from the hip, aimed, and added at a full run. */
  spread: number;
  adsSpread: number;
  moveSpread: number;
  /** Extra cone per shot, its ceiling, and how fast it settles (rad/s). */
  bloom: number;
  bloomMax: number;
  settle: number;
  range: number;
  /** Full damage up to the first distance, easing to `[2]` of it at the second. */
  falloff: readonly [number, number, number];
  mag: number;
  reserve: number;
  maxReserve: number;
  /** Seconds for a magazine, or for one shell when `shells` is set. */
  reload: number;
  shells: boolean;
  /** Seconds to bring it up after switching. */
  draw: number;
  /** Camera climb and sideways wander per shot, radians. */
  recoil: readonly [number, number];
  /** Visual recoil of the arms and the muzzle flash, 0..1. */
  kick: number;
  /** Field of view while aiming. */
  fov: number;
  /** Balance taken from a person per projectile; at 100 they go over. */
  stagger: number;
  /** Shove in m/s when someone goes over. */
  push: number;
  /** Damage to a car per projectile. */
  vehicle: number;
  /** Heat added per shot fired in public. */
  heat: number;
  /** Rounds in a box of ammunition from the shop. */
  pickup: number;
  /** Shop prices: the gun itself, and one box of its ammunition. */
  price: number;
  ammoPrice: number;
  blurb: string;
  sound: GunSound;
}

const NONE: GunSound = { level: 0, bright: 0, len: 0, thump: 0, tail: 0 };

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: {
    id: "fists", slot: 1, name: "Fists", kind: "melee", auto: true, rate: 3, holdRate: 3, damage: 14, pellets: 1, headMul: 1, limbMul: 1,
    spread: 0, adsSpread: 0, moveSpread: 0, bloom: 0, bloomMax: 0, settle: 1, range: 1.75, falloff: [2, 3, 1], mag: 0, reserve: 0, maxReserve: 0, reload: 0, shells: false,
    draw: 0.12, recoil: [0, 0], kick: 0, fov: 55, stagger: 34, push: 1.4, vehicle: 0, heat: 0, pickup: 0, price: 0, ammoPrice: 0, blurb: "", sound: NONE,
  },
  pistol: {
    id: "pistol", slot: 2, name: "Vela 9", kind: "gun", auto: false, rate: 6.5, holdRate: 3.2, damage: 34, pellets: 1, headMul: 3, limbMul: 0.7,
    spread: 0.016, adsSpread: 0.0025, moveSpread: 0.02, bloom: 0.012, bloomMax: 0.05, settle: 0.09, range: 120, falloff: [22, 65, 0.55], mag: 12, reserve: 48, maxReserve: 96, reload: 1.25, shells: false,
    draw: 0.26, recoil: [0.021, 0.006], kick: 0.62, fov: 42, stagger: 42, push: 2.2, vehicle: 7, heat: 1.6, pickup: 18, price: 350, ammoPrice: 40, blurb: "Light, quick and dead accurate. Three times the damage to the head.",
    sound: { level: 0.5, bright: 6200, len: 0.13, thump: 0.36, tail: 0.1 },
  },
  smg: {
    id: "smg", slot: 3, name: "Harbor SMG", kind: "gun", auto: true, rate: 12.5, holdRate: 12.5, damage: 18, pellets: 1, headMul: 2, limbMul: 0.7,
    spread: 0.024, adsSpread: 0.006, moveSpread: 0.024, bloom: 0.0055, bloomMax: 0.05, settle: 0.11, range: 95, falloff: [15, 48, 0.45], mag: 30, reserve: 120, maxReserve: 240, reload: 1.75, shells: false,
    draw: 0.36, recoil: [0.0092, 0.0062], kick: 0.34, fov: 44, stagger: 22, push: 1.8, vehicle: 4.5, heat: 1.0, pickup: 40, price: 950, ammoPrice: 90, blurb: "Twelve rounds a second. Keep it short and close, or it walks off target.",
    sound: { level: 0.36, bright: 5200, len: 0.085, thump: 0.22, tail: 0.055 },
  },
  shotgun: {
    id: "shotgun", slot: 4, name: "Bay Broom", kind: "gun", auto: false, rate: 1.25, holdRate: 1.25, damage: 14, pellets: 9, headMul: 1.5, limbMul: 0.8,
    spread: 0.062, adsSpread: 0.042, moveSpread: 0.012, bloom: 0.02, bloomMax: 0.03, settle: 0.05, range: 45, falloff: [7, 26, 0.22], mag: 6, reserve: 24, maxReserve: 48, reload: 0.46, shells: true,
    draw: 0.42, recoil: [0.062, 0.012], kick: 1, fov: 47, stagger: 24, push: 5.2, vehicle: 4.5, heat: 2.4, pickup: 8, price: 700, ammoPrice: 60, blurb: "Nine pellets a shell. Puts people on their backs at arm's length.",
    sound: { level: 0.78, bright: 3400, len: 0.26, thump: 0.66, tail: 0.2 },
  },
};

export const SLOTS: readonly WeaponId[] = ["fists", "pistol", "smg", "shotgun"];

/** Share of full damage left after travelling `d` metres. */
export function falloffAt(w: WeaponDef, d: number): number {
  const [near, far, min] = w.falloff;
  const k = Math.min(1, Math.max(0, (d - near) / (far - near)));
  return 1 - (1 - min) * k;
}

/** Bare-knuckle combo: jab, cross, then a haymaker that puts people on the ground. */
export interface Swing {
  /** Total length and the moment the fist lands, seconds. */
  len: number;
  hit: number;
  damage: number;
  stagger: number;
  push: number;
  /** 0 = left hand, 1 = right hand. */
  arm: 0 | 1;
}

export const COMBO: readonly Swing[] = [
  { len: 0.3, hit: 0.1, damage: 13, stagger: 32, push: 1.2, arm: 0 },
  { len: 0.34, hit: 0.12, damage: 15, stagger: 34, push: 1.4, arm: 1 },
  { len: 0.56, hit: 0.22, damage: 30, stagger: 120, push: 4.2, arm: 1 },
];

export const GUNS: readonly GunId[] = ["pistol", "smg", "shotgun"];
/** Cash in hand at the start, and the other things on the shelf. */
export const START_CASH = 1000;
export const ARMOUR_PRICE = 400;
export const AID_PRICE = 75;
/** Share of each hit that body armour soaks up while it lasts. */
export const ARMOUR_SOAK = 0.65;

import * as THREE from "three";
import { buildGun, type Gun } from "./guns";
import { texture } from "./assets";
import { BONES, body, bodyGeometry, fleshMaterial, restJoint, type BoneName } from "./people";
import type { GunId } from "./weapons";
import { Pose, cadence, stride } from "./gait";

/** Dario Sol: the lead. One baked, skinned body moved by the joint angles in `gait.ts`. */

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const PARENT: Record<BoneName, BoneName | null> = {
  hips: null, spine: "hips", chest: "spine", neck: "chest", head: "neck",
  armL: "chest", foreL: "armL", handL: "foreL", armR: "chest", foreR: "armR", handR: "foreR",
  thighL: "hips", shinL: "thighL", footL: "shinL", thighR: "hips", shinR: "thighR", footR: "shinR",
};

export interface CharacterRig {
  root: THREE.Group;
  guns: Record<GunId, Gun>;
  bones: Record<BoneName, THREE.Bone>;
  pose: Pose;
  phase: number;
  time: number;
  move: number;
  run: number;
  /** 0 = gun held low, 1 = shouldered and pointing where the reticle is. */
  ready: number;
  /** Boxing guard, 0..1. */
  fists: number;
  strafe: number;
}


export function createCharacterRig(): CharacterRig {
  const b = body("hero"), bones = {} as Record<BoneName, THREE.Bone>;
  for (const k of BONES) {
    const bone = new THREE.Bone(), p = PARENT[k], at = restJoint(b, k), o = p ? restJoint(b, p) : [0, 0, 0];
    bone.name = k;
    bone.position.set(at[0] - o[0], at[1] - o[1], at[2] - o[2]);
    bones[k] = bone;
    if (p) bones[p].add(bone);
  }
  const root = new THREE.Group();
  root.name = "dario";
  root.add(bones.hips);
  root.updateMatrixWorld(true);
  const material = fleshMaterial(b);
  material.normalMap = texture("people/hero-normal.webp", { data: true });
  const mesh = new THREE.SkinnedMesh(bodyGeometry(b, 0), material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(BONES.map((k) => bones[k])), new THREE.Matrix4());

  // Sidearms live in the right hand; only the one in use is shown.
  const holster = (id: GunId): Gun => {
    const gun = buildGun(id);
    gun.group.position.set(0, -0.075, 0.012);
    gun.group.visible = false;
    bones.handR.add(gun.group);
    return gun;
  };

  return { root, bones, guns: { pistol: holster("pistol"), smg: holster("smg"), shotgun: holster("shotgun") }, pose: new Pose(), phase: 0, time: 0, move: 0, run: 0, ready: 0, fists: 0, strafe: 0 };
}

export function applyPose(rig: CharacterRig): void {
  const { bones: b, pose: p } = rig;
  b.hips.position.y = p.hipY + 0.03;
  b.hips.rotation.set(p.hipPitch, p.hipYaw, p.hipRoll);
  b.spine.rotation.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5);
  b.chest.rotation.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5);
  b.neck.rotation.set(p.headPitch * 0.4, p.headYaw * 0.4, 0);
  b.head.rotation.set(p.headPitch * 0.6, p.headYaw * 0.6, 0);
  ([["armL", "foreL", "thighL", "shinL", "footL", 1], ["armR", "foreR", "thighR", "shinR", "footR", -1]] as const).forEach(([arm, fore, thigh, shin, foot, s], k) => {
    b[arm].rotation.set(-p.arm[k], 0, s * p.armOut[k]);
    b[fore].rotation.set(-p.elbow[k], 0, 0);
    b[thigh].rotation.set(-p.hip[k], 0, s * p.hipOut[k]);
    b[shin].rotation.set(p.knee[k], 0, 0);
    b[foot].rotation.set(p.foot[k], 0, 0);
  });
}

export interface HeroMotion {
  /** Ground speed in m/s. */
  speed: number;
  airborne: boolean;
  wave: boolean;
  gun?: GunId | null;
  /** Gun up and on target, rather than carried low. */
  ready?: boolean;
  /** Reticle elevation in radians, up positive. */
  pitch?: number;
  /** Recoil, 0..1, decaying after each shot. */
  kick?: number;
  /** Slide, bolt or pump position, 0..1. */
  cycle?: number;
  /** Reload progress 0..1; undefined when not reloading. */
  reload?: number;
  /** Direction of travel relative to facing, radians; lets legs strafe and backpedal. */
  heading?: number;
  /** Fists up. */
  guard?: boolean;
  /** Arms crossed in front of the face. */
  block?: boolean;
  /** A punch in progress: which arm, how heavy, and 0..1 through it with the fist landing at `at`. */
  swing?: { arm: 0 | 1; heavy: boolean; t: number; at: number } | null;
  /** Reaction to being hit, 0..1. */
  flinch?: number;
  /** Eating: how the food is held, and the count of mouthfuls so far (the hand is at the mouth half way through each). */
  eat?: { held: "hand" | "cup" | "plate"; t: number } | null;
}

export function animateCharacter(rig: CharacterRig, dt: number, m: HeroMotion): void {
  const k = 1 - Math.exp(-10 * dt), p = rig.pose.reset();
  rig.time += dt;
  rig.move += (Math.min(1, m.speed / 1.2) - rig.move) * k;
  rig.run += (Math.max(0, Math.min(1, (m.speed - 2.2) / 3.6)) - rig.run) * k;
  // Facing the target while moving: hips turn towards the travel, and walking backwards runs the gait in reverse.
  const heading = m.heading ?? 0, backwards = Math.abs(heading) > 1.75;
  const twist = backwards ? heading - Math.sign(heading) * Math.PI : heading;
  rig.strafe += (clamp(twist, -1.15, 1.15) * rig.move - rig.strafe) * k;
  rig.phase += cadence(Math.max(m.speed, rig.move * 0.6)) * dt * (backwards ? -1 : 1);
  const t = rig.time, idle = 1 - rig.move;
  if (m.airborne) {
    p.hip[0] = 0.95;
    p.knee[0] = 1.25;
    p.hip[1] = 0.1;
    p.knee[1] = 0.65;
    p.arm[0] = -0.5;
    p.arm[1] = 0.8;
    p.armOut[0] = p.armOut[1] = 0.5;
    p.elbow[0] = p.elbow[1] = 0.8;
    p.spinePitch = 0.12;
  } else {
    stride(p, rig.phase, rig.run, rig.move);
    // Standing: weight on one leg, slow breathing, the odd glance around.
    p.spinePitch += idle * 0.012 * Math.sin(t * 1.5);
    p.hipRoll += idle * 0.03 * Math.sin(t * 0.35);
    p.headYaw += idle * 0.4 * Math.sin(t * 0.31) * Math.max(0, Math.sin(t * 0.17));
    p.hipOut[0] += idle * 0.06;
    p.hipOut[1] += idle * 0.05;
    p.elbow[0] += idle * 0.1;
    p.plant();
  }
  if (m.wave) {
    p.arm[1] = 0.45;
    p.armOut[1] = 2.25 + 0.12 * Math.sin(t * 11);
    p.elbow[1] = 0.75 + 0.35 * Math.sin(t * 11);
    p.headYaw = 0;
  }
  p.hipYaw += rig.strafe;
  p.spineYaw -= rig.strafe;

  const gun = m.gun ?? null, pitch = m.pitch ?? 0, kick = clamp(m.kick ?? 0, 0, 1);
  for (const id of ["pistol", "smg", "shotgun"] as const) rig.guns[id].group.visible = gun === id;
  rig.ready += ((gun && m.ready ? 1 : 0) - rig.ready) * (1 - Math.exp(-(m.ready ? 24 : 7) * dt));
  rig.fists += ((!gun && (m.guard || m.swing || m.block) ? 1 : 0) - rig.fists) * (1 - Math.exp(-14 * dt));
  if (gun) poseGun(rig, gun, pitch, kick, m);
  else if (rig.fists > 0.01) poseFists(rig, m);
  if (m.eat) poseMeal(rig, m.eat);
  const flinch = m.flinch ?? 0;
  if (flinch > 0) {
    p.spinePitch += 0.24 * flinch;
    p.spineYaw += 0.2 * flinch;
    p.headPitch += 0.2 * flinch;
  }
  applyPose(rig);
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Smooth 0 → 1 → 0 bump over `t` in [a, b]. */
const bump = (t: number, a: number, b: number): number => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

/** Both arms carry the gun: low while moving about, up and tracking the reticle when fighting. */
function poseGun(rig: CharacterRig, id: GunId, pitch: number, kick: number, m: HeroMotion): void {
  const p = rig.pose, r = rig.ready, long = id !== "pistol", g = rig.guns[id];
  const bob = rig.move * 0.035 * Math.sin(rig.phase * 2) * (1 - r * 0.6);
  // Leaning into the aim keeps the arms in line with the shot when looking up or down.
  const lean = clamp(pitch, -0.9, 0.9) * 0.35 * r;
  p.spinePitch = mix(p.spinePitch, 0.04, r) - lean;
  const up = Math.PI / 2 + clamp(pitch, -0.95, 0.95) - lean + p.spinePitch;
  p.spineYaw = mix(p.spineYaw, long ? 0.42 - rig.strafe : 0.12 - rig.strafe, r);
  p.headYaw = mix(p.headYaw * 0.4, long ? -0.42 : -0.12, r);
  p.headPitch = mix(p.headPitch, -clamp(pitch, -0.6, 0.6) * 0.5, r);
  if (long) {
    // Stock in the shoulder: elbow bent, support hand out on the fore-end.
    const elbow = mix(1.05, id === "smg" ? 0.5 : 0.34, r) + 0.2 * kick;
    p.elbow[1] = elbow;
    p.arm[1] = mix(0.12, up - elbow + 0.14 * kick, r) + bob;
    p.armOut[1] = mix(0.02, 0.34, r);
    p.arm[0] = mix(0.6, up - 0.36, r) + bob - 0.06 * kick;
    p.elbow[0] = mix(0.95, 0.5, r) + 0.14 * kick;
    p.armOut[0] = mix(-0.42, id === "smg" ? -0.42 : -0.3, r);
  } else {
    p.elbow[1] = mix(0.5, 0.1, r) + 0.3 * kick;
    p.arm[1] = mix(0.28, up - 0.1 + 0.06 * kick, r) + bob;
    p.armOut[1] = mix(0.12, 0.1, r);
    p.arm[0] = mix(p.arm[0], up - 0.22, r);
    p.elbow[0] = mix(p.elbow[0], 0.32 + 0.24 * kick, r);
    p.armOut[0] = mix(p.armOut[0], -0.72, r);
  }

  g.slide.position.y = g.rest + g.travel * clamp(m.cycle ?? 0, 0, 1);
  if (g.mag) g.mag.visible = true;
  if (m.reload !== undefined) {
    const t = m.reload, tilt = bump(t, 0, 1);
    p.headPitch += 0.22 * tilt;
    p.arm[1] = mix(p.arm[1], long ? 0.35 : 0.95, Math.min(1, tilt * 1.5));
    p.elbow[1] = mix(p.elbow[1], long ? 1.1 : 0.75, Math.min(1, tilt * 1.5));
    if (id === "shotgun") {
      // One shell: hand to the belt, then up into the tube.
      const feed = Math.sin(t * Math.PI);
      p.arm[0] = mix(0.05, 0.72, feed);
      p.elbow[0] = mix(0.85, 1.25, feed);
      p.armOut[0] = mix(0.12, -0.4, feed);
    } else {
      const away = bump(t, 0.12, 0.62);
      p.arm[0] = mix(0.7, -0.05, away);
      p.elbow[0] = mix(1.2, 0.7, away);
      p.armOut[0] = mix(-0.42, 0.14, away);
      if (g.mag) g.mag.visible = t < 0.16 || t > 0.52;
      if (t > 0.74) g.slide.position.y = g.rest + g.travel * bump(t, 0.74, 0.98);
    }
  }
  if (!m.airborne) p.plant();
}

/** Right hand to the mouth and back; the left holds the plate, if there is one. */
function poseMeal(rig: CharacterRig, eat: NonNullable<HeroMotion["eat"]>): void {
  const p = rig.pose, up = Math.max(0, Math.sin((eat.t - Math.floor(eat.t)) * Math.PI)) ** 2, plate = eat.held === "plate";
  p.arm[1] = mix(plate ? 0.62 : 0.42, 0.92, up);
  p.elbow[1] = mix(plate ? 1.25 : 1.45, 2, up);
  p.armOut[1] = mix(plate ? -0.3 : -0.12, -0.86, up);
  if (plate) {
    p.arm[0] = 0.5;
    p.elbow[0] = 1.2;
    p.armOut[0] = -0.3;
  }
  p.headYaw *= 0.2;
  p.headPitch = mix(plate ? 0.26 : 0.1, eat.held === "cup" ? -0.18 : 0.08, up);
}

/** Boxing stance, straight punches, a full-body haymaker, and a high guard. */
function poseFists(rig: CharacterRig, m: HeroMotion): void {
  const p = rig.pose, f = rig.fists, sway = Math.sin(rig.time * 5) * 0.04;
  for (const k of [0, 1]) {
    p.arm[k] = mix(p.arm[k], (k ? 0.72 : 0.95) + sway * (k ? 1 : -1), f);
    p.elbow[k] = mix(p.elbow[k], 1.85, f);
    p.armOut[k] = mix(p.armOut[k], -0.12, f);
  }
  p.spinePitch = mix(p.spinePitch, 0.14, f);
  p.spineYaw = mix(p.spineYaw, -0.28 - rig.strafe, f);
  p.headYaw = mix(p.headYaw, 0.2, f);
  if (rig.move < 0.4) {
    const s = f * (1 - rig.move);
    p.hip[0] = mix(p.hip[0], 0.34, s);
    p.knee[0] = mix(p.knee[0], 0.38, s);
    p.hip[1] = mix(p.hip[1], -0.2, s);
    p.knee[1] = mix(p.knee[1], 0.34, s);
    p.foot[0] = p.hip[0] - p.knee[0];
    p.foot[1] = p.hip[1] - p.knee[1];
  }
  if (m.block) {
    for (const k of [0, 1]) {
      p.arm[k] = 1.25;
      p.elbow[k] = 2.05;
      p.armOut[k] = -0.42;
    }
    p.spinePitch = 0.26;
    p.headPitch = 0.22;
    p.spineYaw = -rig.strafe;
  }
  const w = m.swing;
  if (w) {
    // Wind up, snap out at the moment of contact, recover.
    const out = w.t < w.at ? Math.pow(w.t / w.at, 2.4) : Math.pow(1 - (w.t - w.at) / (1 - w.at), 1.4);
    const wind = w.t < w.at ? Math.sin((w.t / w.at) * Math.PI) : 0, side = w.arm ? 1 : -1, reach = w.heavy ? 0.62 : 0.4;
    p.arm[w.arm] = mix(p.arm[w.arm], 1.5, out) - wind * (w.heavy ? 0.9 : 0.3);
    p.elbow[w.arm] = mix(p.elbow[w.arm], w.heavy ? 0.55 : 0.06, out);
    p.armOut[w.arm] = mix(p.armOut[w.arm], w.heavy ? 0.1 : -0.16, out) + wind * (w.heavy ? 0.75 : 0.1);
    p.spineYaw = side * (reach * out - (w.heavy ? 0.6 : 0.25) * wind) - rig.strafe;
    p.hipYaw += side * reach * 0.35 * out;
    p.spinePitch = 0.12 + (w.heavy ? 0.3 : 0.14) * out;
    p.headYaw = -p.spineYaw * 0.7;
  }
  if (!m.airborne) p.plant();
}

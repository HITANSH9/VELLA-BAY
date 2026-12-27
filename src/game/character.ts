import * as THREE from "three";
import { buildGun, type Gun } from "./guns";
import { texture } from "./assets";
import { BONES, body, bodyGeometry, fleshMaterial, restJoint, type BoneName } from "./people";
import type { GunId } from "./weapons";
import { FOREARM, POSE_SIZE, Pose, UPPER_ARM, cadence, lean, runAt, stride } from "./gait";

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
  /** In the air, 0..1, for how long, and the knees giving way after coming down. */
  air: number;
  airTime: number;
  land: number;
  fall: number;
  /** Which leg leads a running jump. */
  lead: 0 | 1;
  /** Smoothed acceleration and rate of turn, for leaning. */
  speed: number;
  accel: number;
  turn: number;
  yaw: number;
  readonly saved: Float32Array;
}


/** Middle of the closed fist, from the left wrist (mirrored for the right). */
export const FIST = new THREE.Vector3(-0.026, -0.086, 0), _mirror = new THREE.Vector3(-1, 1, 1);
/** Middle of each gun's grip, and where the other hand takes hold, in the gun's own space (barrel along −y, sights +z). */
const GRIP: Record<GunId, THREE.Vector3> = { pistol: new THREE.Vector3(0, -0.032, -0.052), smg: new THREE.Vector3(0, -0.018, -0.056), shotgun: new THREE.Vector3(0, -0.004, -0.046) };
const HOLD: Record<GunId, THREE.Vector3> = { pistol: new THREE.Vector3(0.012, -0.046, -0.072), smg: new THREE.Vector3(0, -0.29, -0.03), shotgun: new THREE.Vector3(0, -0.375, -0.03) };
/** From the grip origin back to the butt plate. */
const STOCK: Record<GunId, number> = { pistol: 0, smg: 0.2, shotgun: 0.265 };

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
  // Skinned vertices leave the bind-pose bounds behind, so publish a generous root-space sphere and let the renderer cull against it.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 2.6);
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(BONES.map((k) => bones[k])), new THREE.Matrix4());

  // Sidearms live in the right hand; only the one in use is shown.
  const holster = (id: GunId): Gun => {
    const gun = buildGun(id);
    // The grip sits in the closed fingers.
    gun.group.position.copy(FIST).multiply(_mirror).sub(GRIP[id]);
    gun.group.visible = false;
    bones.handR.add(gun.group);
    return gun;
  };

  return { root, bones, guns: { pistol: holster("pistol"), smg: holster("smg"), shotgun: holster("shotgun") }, pose: new Pose(), phase: 0, time: 0, move: 0, run: 0, ready: 0, fists: 0, strafe: 0, air: 0, airTime: 0, land: 0, fall: 0, lead: 0, speed: 0, accel: 0, turn: 0, yaw: 0, saved: new Float32Array(POSE_SIZE) };
}

/**
 * Sitting height of the pelvis above the root, and how far the middle of the head
 * ends up above the root with the body in this pose. A car seat is placed by the
 * head — that is the part you see through the glass — so the rest of the body
 * hangs from here.
 */
export const SEATED_HIP = 0.42;
export const SEATED_HEAD = SEATED_HIP + 0.71;

/**
 * Seated at the wheel: the same body in the same clothes as on foot. Only the
 * joint angles change — pelvis down into the seat, thighs forward, shins hanging,
 * hands out to the rim — so nobody turns into a stranger on getting in. `turn` is
 * the steering wheel, −1 left … 1 right: the eyes go into the corner first, the
 * shoulders follow, and the arms cross over as the wheel does.
 */
export function poseDriving(rig: CharacterRig, dt: number, turn: number, pace: number, room = 1.5): void {
  const p = rig.pose.reset(), k = 1 - Math.exp(-7 * dt), t = (rig.time += dt);
  rig.strafe += (clamp(turn, -1, 1) - rig.strafe) * k;
  const w = rig.strafe, settle = clamp(pace / 30, 0, 1), breath = Math.sin(t * 1.4);
  // How much height there is between the seat and the roof. In a low sports car the
  // legs go out in front of you; up in a van they hang.
  const low = clamp((1.66 - room) / 0.5, 0, 1);
  p.hipY = SEATED_HIP;
  // Settled back into the seat, pressed further by speed; the shoulders come forward again.
  p.hipPitch = -0.26 - 0.04 * settle;
  p.spinePitch = 0.3 + 0.012 * breath;
  p.hipYaw = w * 0.1;
  p.spineYaw = w * 0.14;
  p.spineRoll = -w * 0.06;
  p.headYaw = w * 0.38 + 0.05 * Math.sin(t * 0.31);
  p.headPitch = 0.05;
  // Thighs out along the seat, shins down to the pedals — or, in a low car, legs
  // stretched out under the dashboard.
  p.hip[0] = p.hip[1] = 1.46 + 0.3 * low;
  p.hipOut[0] = p.hipOut[1] = 0.1;
  p.knee[0] = p.knee[1] = 1.52 - 0.78 * low;
  p.foot[0] = p.foot[1] = -0.3 + 0.26 * low;
  // Hands on the rim: as the wheel turns, one arm reaches and the other folds.
  p.arm[0] = 1.06 + 0.26 * w + 0.012 * breath;
  p.arm[1] = 1.06 - 0.26 * w + 0.012 * breath;
  p.armOut[0] = 0.2 - 0.1 * w;
  p.armOut[1] = 0.2 + 0.1 * w;
  p.elbow[0] = 1.12 - 0.16 * w;
  p.elbow[1] = 1.12 + 0.16 * w;
  p.twist[0] = 0.42 + 0.2 * w;
  p.twist[1] = 0.42 - 0.2 * w;
  for (const id of ["pistol", "smg", "shotgun"] as const) rig.guns[id].group.visible = false;
  rig.ready = rig.fists = rig.move = rig.run = rig.air = rig.land = 0;
  applyPose(rig);
}

export function applyPose(rig: CharacterRig): void {
  const { bones: b, pose: p } = rig;
  b.hips.position.y = p.hipY + 0.03;
  b.hips.position.x = p.hipX;
  b.hips.rotation.set(p.hipPitch, p.hipYaw, p.hipRoll);
  b.spine.rotation.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5);
  b.chest.rotation.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5);
  b.neck.rotation.set(p.headPitch * 0.4, p.headYaw * 0.4, 0);
  b.head.rotation.set(p.headPitch * 0.6, p.headYaw * 0.6, 0);
  ([["armL", "foreL", "thighL", "shinL", "footL", 1], ["armR", "foreR", "thighR", "shinR", "footR", -1]] as const).forEach(([arm, fore, thigh, shin, foot, s], k) => {
    b[arm].rotation.set(-p.arm[k], 0, s * p.armOut[k]);
    if (p.twist[k] !== 0) b[arm].rotateY(-s * p.twist[k]);
    b[fore].rotation.set(-p.elbow[k], 0, 0);
    b[thigh].rotation.set(-p.hip[k], 0, s * p.hipOut[k]);
    b[shin].rotation.set(p.knee[k], 0, 0);
    b[foot].rotation.set(p.foot[k], 0, 0);
    b[k ? "handR" : "handL"].rotation.set(0, 0, 0);
  });
}

export interface HeroMotion {
  /** Ground speed in m/s. */
  speed: number;
  airborne: boolean;
  /** Climbing or falling speed, m/s. */
  vy?: number;
  /** Where the body faces, to notice turns. */
  yaw?: number;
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
  const k = 1 - Math.exp(-10 * dt), p = rig.pose.reset(), v = m.speed;
  rig.time += dt;
  rig.move += (Math.min(1, v / 1.2) - rig.move) * k;
  rig.run += (runAt(v) - rig.run) * k;
  // Facing the target while moving: hips turn towards the travel, and walking backwards runs the gait in reverse.
  const heading = m.heading ?? 0, backwards = Math.abs(heading) > 1.75;
  const twist = backwards ? heading - Math.sign(heading) * Math.PI : heading;
  rig.strafe += (clamp(twist, -1.15, 1.15) * rig.move - rig.strafe) * k;
  if (dt > 0) {
    const turned = m.yaw === undefined ? 0 : Math.atan2(Math.sin(m.yaw - rig.yaw), Math.cos(m.yaw - rig.yaw)) / dt, soft = 1 - Math.exp(-9 * dt);
    rig.accel += (clamp((v - rig.speed) / dt, -22, 22) - rig.accel) * soft;
    rig.turn += (clamp(turned, -9, 9) - rig.turn) * soft;
    rig.speed = v;
    rig.yaw = m.yaw ?? rig.yaw;
  }
  const t = rig.time, idle = 1 - rig.move;
  // Turning on the spot takes small steps.
  const shuffle = v < 0.4 && !m.airborne ? clamp(Math.abs(rig.turn) / 2.5 - 0.15, 0, 1) : 0;
  const pace = shuffle > 0 && v < 0.1 ? 0.12 : Math.max(v, rig.move * 0.6);
  rig.phase += Math.max(cadence(pace), shuffle * 9) * dt * (backwards ? -1 : 1);
  stride(p, rig.phase, rig.run, Math.max(rig.move, shuffle * 0.45), Math.max(pace, 0.12));
  // Standing: weight on one leg, slow breathing, the odd glance around.
  const shift = 0.5 + 0.5 * Math.sin(t * 0.35);
  p.spinePitch += idle * 0.012 * Math.sin(t * 1.5);
  p.headYaw += idle * 0.4 * Math.sin(t * 0.31) * Math.max(0, Math.sin(t * 0.17));
  p.hipX += idle * 0.03 * (shift * 2 - 1);
  p.hipRoll += idle * 0.03 * (shift * 2 - 1);
  p.spineRoll -= idle * 0.035 * (shift * 2 - 1);
  p.hipOut[0] += idle * (0.06 - 0.05 * (shift * 2 - 1));
  p.hipOut[1] += idle * (0.05 + 0.05 * (shift * 2 - 1));
  p.elbow[0] += idle * 0.1;
  p.armOut[0] += idle * 0.02 * Math.sin(t * 1.5);
  p.armOut[1] += idle * 0.02 * Math.sin(t * 1.5);
  p.plant();

  if (m.airborne) {
    if (rig.airTime === 0) rig.lead = Math.cos(rig.phase) > 0 ? 0 : 1;
    rig.airTime += dt;
    rig.fall = Math.min(rig.fall, m.vy ?? 0);
  } else {
    if (rig.airTime > 0.12) rig.land = clamp(-rig.fall / 7, 0.25, 1);
    rig.airTime = rig.fall = 0;
  }
  rig.air += ((m.airborne ? 1 : 0) - rig.air) * (1 - Math.exp(-(m.airborne ? 16 : 20) * dt));
  rig.land *= Math.exp(-6.5 * dt);
  if (rig.air > 0.01) {
    p.save(rig.saved);
    poseJump(rig, clamp((m.vy ?? 0) / 5, -1.2, 1));
    p.blend(rig.saved, 1 - rig.air);
  } else if (!m.gun || !m.ready) lean(p, rig.accel * 0.013, clamp(rig.turn * v * 0.012, -0.2, 0.2));
  if (rig.land > 0.02) {
    // Knees and back take up the fall, then push up again.
    const q = rig.land * (1 - rig.air);
    p.crouch(0.2 * q);
    p.spinePitch += 0.32 * q;
    p.headPitch -= 0.2 * q;
    p.armOut[0] += 0.3 * q;
    p.armOut[1] += 0.3 * q;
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
  if (gun) poseGun(rig, gun, pitch, m);
  else if (rig.fists > 0.01) poseFists(rig, m);
  if (m.eat) poseMeal(rig, m.eat);
  const flinch = m.flinch ?? 0;
  if (flinch > 0) {
    p.spinePitch += 0.24 * flinch;
    p.spineYaw += 0.2 * flinch;
    p.headPitch += 0.2 * flinch;
  }
  applyPose(rig);
  if (gun) holdGun(rig, gun, pitch, kick, m.reload);
}

const smooth = (a: number, b: number, x: number): number => {
  const q = clamp((x - a) / (b - a), 0, 1);
  return q * q * (3 - 2 * q);
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** In the air: `rise` runs from 1 at take-off through 0 at the top to −1 coming down. */
function poseJump(rig: CharacterRig, rise: number): void {
  const p = rig.pose, up = smooth(0, 1, rise), top = 1 - smooth(0, 0.75, Math.abs(rise)), down = smooth(0, 1, -rise), going = clamp(rig.move, 0, 1), a = rig.lead, b = a ? 0 : 1;
  p.hipY = 0.93;
  p.fly = 0;
  p.hipPitch = 0.05 + 0.05 * going;
  p.hipYaw = 0;
  // The leading knee drives up, the other leg trails and then swings through to meet the ground.
  p.hip[a] = mix(0.12 * up + 0.75 * top + 0.42 * down, 1.15 * up + 1.0 * top + 0.55 * down, going);
  p.knee[a] = mix(0.12 * up + 1.15 * top + 0.5 * down, 1.35 * up + 1.1 * top + 0.35 * down, going);
  p.hip[b] = mix(0.05 * up + 0.6 * top + 0.36 * down, -0.42 * up - 0.12 * top + 0.12 * down, going);
  p.knee[b] = mix(0.12 * up + 1.05 * top + 0.46 * down, 0.35 * up + 1.0 * top + 0.5 * down, going);
  p.foot[a] = 0.45 * up + 0.25 * top - 0.12 * down;
  p.foot[b] = 0.7 * up + 0.4 * top + 0.05 * down;
  p.hipOut[0] = p.hipOut[1] = 0.05 + 0.05 * down;
  // Arms throw upwards, then spread for balance.
  p.arm[a] = mix(1.5 * up + 0.7 * top + 0.35 * down, -0.7 * up - 0.3 * top + 0.2 * down, going);
  p.arm[b] = mix(1.5 * up + 0.7 * top + 0.35 * down, 1.25 * up + 0.8 * top + 0.45 * down, going);
  p.armOut[0] = p.armOut[1] = 0.2 + 0.3 * top + 0.55 * down;
  p.elbow[0] = p.elbow[1] = 0.9 - 0.25 * down;
  p.twist[0] = p.twist[1] = 0;
  p.spinePitch = 0.04 * up + 0.16 * top + 0.12 * down;
  p.spineYaw = p.spineRoll = p.hipRoll = p.hipX = 0;
  p.headPitch = -0.12 * up + 0.12 * down;
}

/** Smooth 0 → 1 → 0 bump over `t` in [a, b]. */
const bump = (t: number, a: number, b: number): number => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

/** Both arms carry the gun: low while moving about, up and tracking the reticle when fighting. */
function poseGun(rig: CharacterRig, id: GunId, pitch: number, m: HeroMotion): void {
  const p = rig.pose, r = rig.ready, long = id !== "pistol", g = rig.guns[id];
  const bob = rig.move * 0.035 * Math.sin(rig.phase * 2) * (1 - r * 0.6);
  // The body leans a little into shots up or down.
  const lean = clamp(pitch, -0.9, 0.9) * 0.35 * r;
  p.spinePitch = mix(p.spinePitch, 0.04, r) - lean;
  p.spineYaw = mix(p.spineYaw, long ? 0.42 - rig.strafe : 0.12 - rig.strafe, r);
  p.headYaw = mix(p.headYaw * 0.4, long ? -0.42 : -0.12, r);
  p.headPitch = mix(p.headPitch, -clamp(pitch, -0.6, 0.6) * 0.5, r);
  if (!long) {
    // Low, one-handed; `holdGun` brings both hands up from here.
    p.elbow[1] = 0.5;
    p.arm[1] = 0.28 + bob;
    p.twist[1] = 0;
  }
  g.slide.position.y = g.rest + g.travel * clamp(m.cycle ?? 0, 0, 1);
  if (g.mag) g.mag.visible = true;
  if (m.reload !== undefined) {
    const t = m.reload;
    p.headPitch += 0.22 * bump(t, 0, 1);
    if (id !== "shotgun") {
      if (g.mag) g.mag.visible = t < 0.2 || t > 0.52;
      if (t > 0.74) g.slide.position.y = g.rest + g.travel * bump(t, 0.74, 0.98);
    }
  }
  if (!m.airborne) p.plant();
}

const _chest = new THREE.Matrix4(), _basis = new THREE.Matrix4(), _chestQ = new THREE.Quaternion(), _gunQ = new THREE.Quaternion(), _lowQ = new THREE.Quaternion(), _handQ = new THREE.Quaternion();
const _qU = new THREE.Quaternion(), _qF = new THREE.Quaternion(), _qT = new THREE.Quaternion(), _qI = new THREE.Quaternion(), _qN = new THREE.Quaternion(), _eu = new THREE.Euler();
const _gun = new THREE.Vector3(), _low = new THREE.Vector3(), _S = new THREE.Vector3(), _D = new THREE.Vector3(), _P = new THREE.Vector3(), _U = new THREE.Vector3(), _F = new THREE.Vector3(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _T = new THREE.Vector3(), _M = new THREE.Vector3();
/** The supporting hand lies under a long gun, palm up, fingers across; on a pistol it folds over the other fist. */
const UNDER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.7).multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0))));
const OVER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.42);

/** Bend one arm so its wrist arrives at `to` with the hand turned to `hand` (both in the body's own space). */
function reach(rig: CharacterRig, side: 0 | 1, to: THREE.Vector3, hand: THREE.Quaternion, weight: number): void {
  if (weight < 0.002) return;
  const L = side ? "R" : "L", b = rig.bones, arm = b[`arm${L}`], fore = b[`fore${L}`], wrist = b[`hand${L}`];
  _S.copy(arm.position).applyMatrix4(_chest);
  _D.copy(to).sub(_S);
  const d = clamp(_D.length(), 0.14, UPPER_ARM + FOREARM - 0.004);
  _D.normalize();
  const along = (UPPER_ARM ** 2 - FOREARM ** 2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along * along));
  // Elbows drop, and swing outwards a little.
  _P.set(side ? -0.5 : 0.5, -1, -0.1);
  _P.addScaledVector(_D, -_P.dot(_D)).normalize();
  _U.copy(_D).multiplyScalar(along).addScaledVector(_P, out);
  _F.copy(_D).multiplyScalar(d).sub(_U).normalize();
  _U.normalize();
  _X.crossVectors(_F, _U).normalize();
  _qU.setFromRotationMatrix(_basis.makeBasis(_X, _Y.copy(_U).negate(), _Z.crossVectors(_X, _Y)));
  _qF.setFromRotationMatrix(_basis.makeBasis(_X, _Y.copy(_F).negate(), _Z.crossVectors(_X, _Y)));
  // The forearm shares the hand's turn, as real ones do.
  _qT.copy(_qF).invert().multiply(hand);
  const half = _qI.set(0, _qT.y, 0, _qT.w).normalize();
  if (half.w < 0) half.set(0, -half.y, 0, -half.w);
  half.slerp(_qN.identity(), 0.5);
  arm.quaternion.slerp(_qN.copy(_chestQ).invert().multiply(_qU), weight);
  fore.quaternion.slerp(_qN.copy(_qU).invert().multiply(_qF).multiply(half), weight);
  wrist.quaternion.slerp(_qN.copy(half).invert().multiply(_qT), weight);
}

/** Put the gun where it belongs (shoulder, eye line, or low across the body) and both hands on it. */
function holdGun(rig: CharacterRig, id: GunId, pitch: number, kick: number, reload?: number): void {
  const b = rig.bones, long = id !== "pistol", dip = reload === undefined ? 0 : Math.min(1, bump(reload, 0, 1) * 1.6), r = rig.ready * (1 - dip * (long ? 0.7 : 0.45)), aim = clamp(pitch, -0.95, 0.95);
  for (const k of ["hips", "spine", "chest"] as const) b[k].updateMatrix();
  _chest.multiplyMatrices(b.hips.matrix, b.spine.matrix).multiply(b.chest.matrix);
  _chestQ.setFromRotationMatrix(_chest);
  _gunQ.setFromEuler(_eu.set(-(Math.PI / 2 + aim + 0.07 * kick), 0, 0));
  _D.set(0, Math.sin(aim), Math.cos(aim));
  if (long) {
    // Butt in the hollow of the shoulder.
    _gun.copy(b.armR.position).applyMatrix4(_chest).add(_T.set(0.045, -0.005, 0.05)).addScaledVector(_D, STOCK[id] - 0.03 * kick);
    _low.set(-0.13, -0.16, 0.24).applyMatrix4(_chest);
    _low.y += 0.012 * Math.sin(rig.phase * 2) * rig.move;
    _lowQ.setFromEuler(_eu.set(-0.62, 0, 0.62)).premultiply(_chestQ);
    _gun.lerp(_low, 1 - r);
    _gunQ.slerp(_lowQ, 1 - r);
  } else {
    _gun.set(-0.02, 1.47 - 0.96 + b.hips.position.y, 0.06).addScaledVector(_D, 0.44 - 0.05 * kick);
    _gun.y += Math.sin(aim) * -0.02 - dip * 0.12;
  }
  const near = long ? 1 : reload === undefined ? rig.ready : Math.max(rig.ready, dip);
  // `_gun` is the gun's origin; the right wrist sits a fixed step away from it.
  _T.copy(rig.guns[id].group.position).negate().applyQuaternion(_gunQ).add(_gun);
  reach(rig, 1, _T, _gunQ, near);

  _T.copy(HOLD[id]);
  if (reload !== undefined) {
    // The free hand drops to the belt for a fresh magazine or shell and comes back up with it.
    const t = reload, feed = id === "shotgun";
    const port = feed ? 1 : bump(t, 0.02, 0.8) ** 0.5, belt = feed ? 1 - Math.sin(t * Math.PI) : bump(t, 0.16, 0.58);
    _T.lerp(feed ? _M.set(0, -0.2, -0.06) : _M.set(0, id === "pistol" ? -0.045 : -0.15, id === "pistol" ? -0.13 : -0.17), port);
    _T.applyQuaternion(_gunQ).add(_gun).lerp(_M.set(0.2, 0.98, 0.1), belt);
  } else _T.applyQuaternion(_gunQ).add(_gun);
  _handQ.copy(_gunQ).multiply(long ? UNDER : OVER);
  _T.sub(_M.copy(FIST).applyQuaternion(_handQ));
  reach(rig, 0, _T, _handQ, near);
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

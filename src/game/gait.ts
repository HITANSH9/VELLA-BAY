/** Shared body proportions and motion for the lead and every pedestrian. */

export const THIGH = 0.43;
export const SHIN = 0.41;
export const ANKLE = 0.09;
export const UPPER_ARM = 0.285;
export const FOREARM = 0.255;
/** From below the ankle to the ball of the foot and to the back of the heel. */
const BALL = 0.13, HEEL = 0.06;

const FULL = THIGH + SHIN - 0.002, SOFT = 0.812;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const ease = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Height of the ankle over the ground when the foot is tipped by `a` (toes down positive) and rests on its ball or heel. */
const perch = (a: number): number => ANKLE * Math.cos(a) + (a > 0 ? BALL * Math.sin(a) : -HEEL * Math.sin(a));

const SCALARS = ["hipY", "hipX", "hipPitch", "hipYaw", "hipRoll", "spinePitch", "spineYaw", "spineRoll", "headPitch", "headYaw", "fly"] as const;
const PAIRS = ["hip", "hipOut", "knee", "foot", "arm", "armOut", "elbow", "twist"] as const;

/** Joint angles in radians. Flexion is positive, `out` lifts a limb sideways. */
export class Pose {
  hipY = 0.93;
  /** Shift of the pelvis over the leg that carries the weight, in metres towards the left. */
  hipX = 0;
  hipPitch = 0;
  hipYaw = 0;
  hipRoll = 0;
  spinePitch = 0;
  spineYaw = 0;
  spineRoll = 0;
  headPitch = 0;
  headYaw = 0;
  /** How far both feet are off the ground in the middle of a running step. */
  fly = 0;
  /** [left, right] */
  readonly hip = [0, 0];
  readonly hipOut = [0.02, 0.02];
  readonly knee = [0.05, 0.05];
  readonly foot = [0, 0];
  readonly arm = [0, 0];
  readonly armOut = [0.12, 0.12];
  readonly elbow = [0.22, 0.22];
  /** Turn of the upper arm about its own length: positive folds the forearm across the body. */
  readonly twist = [0, 0];
  /** Cigarette: 0 held at the side, 1 between the lips. */
  drag = 0;

  reset(): this {
    this.hipY = 0.93;
    this.drag = this.twist[0] = this.twist[1] = this.hipX = this.fly = 0;
    this.hipPitch = this.hipYaw = this.hipRoll = this.spinePitch = this.spineYaw = this.spineRoll = this.headPitch = this.headYaw = 0;
    for (const k of [0, 1]) {
      this.hip[k] = this.foot[k] = this.arm[k] = 0;
      this.hipOut[k] = 0.02;
      this.knee[k] = 0.05;
      this.armOut[k] = 0.12;
      this.elbow[k] = 0.22;
    }
    return this;
  }

  /** Copy every joint into `out`. */
  save(out: Float32Array): void {
    let i = 0;
    for (const k of SCALARS) out[i++] = this[k];
    for (const k of PAIRS) {
      out[i++] = this[k][0];
      out[i++] = this[k][1];
    }
  }

  /** Mix a saved pose back in: 1 = entirely the saved one. */
  blend(from: Float32Array, w: number): this {
    let i = 0;
    for (const k of SCALARS) this[k] = mix(this[k], from[i++], w);
    for (const k of PAIRS) {
      this[k][0] = mix(this[k][0], from[i++], w);
      this[k][1] = mix(this[k][1], from[i++], w);
    }
    return this;
  }

  /** Lower or raise the pelvis so the supporting foot meets the ground exactly. */
  plant(lift = 0): this {
    const reach = (k: number): number => {
      const thigh = this.hip[k] - this.hipPitch, shin = thigh - this.knee[k];
      return THIGH * Math.cos(thigh) * Math.cos(this.hipOut[k]) + SHIN * Math.cos(shin) + perch(clamp(this.foot[k] - shin, -1.2, 1.4));
    };
    this.hipY = Math.max(reach(0), reach(1)) + this.fly + lift;
    return this;
  }

  /** Bend a leg so that its ankle is `x` ahead of the hip and `y` above the ground, with the foot tipped by `tip`. */
  step(k: number, x: number, y: number, tip: number): void {
    const down = this.hipY - y, far = Math.hypot(x, down);
    // A leg never quite locks: the last centimetres of reach come ever more slowly.
    const d = far < SOFT ? Math.max(0.29, far) : SOFT + (FULL - SOFT) * (1 - Math.exp((SOFT - far) / (FULL - SOFT)));
    const thigh = Math.atan2(x, down) + Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
    this.knee[k] = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
    this.hip[k] = thigh + this.hipPitch;
    this.foot[k] = tip + thigh - this.knee[k];
  }

  /** Sink by `d` metres into bent knees without moving the feet. */
  crouch(d: number): this {
    const at = [0, 1].map((k) => {
      const thigh = this.hip[k] - this.hipPitch, shin = thigh - this.knee[k];
      return [THIGH * Math.sin(thigh) + SHIN * Math.sin(shin), this.hipY - THIGH * Math.cos(thigh) - SHIN * Math.cos(shin), this.foot[k] - shin];
    });
    this.hipY -= d;
    at.forEach(([x, y, tip], k) => this.step(k, x, y, tip));
    return this;
  }
}

/** Numbers needed by `Pose.save`. */
export const POSE_SIZE = SCALARS.length + PAIRS.length * 2;

/** Metres covered by one full cycle, left foot to left foot. People lengthen their steps as they speed up. */
const strideLength = (v: number): number => (v < 1.4 ? 1.462 * Math.sqrt(Math.max(v, 0.03) / 1.4) : 0.86 + 0.43 * v);

/** Radians of gait phase per second so feet don't skate at a given speed. */
export const cadence = (speed: number): number => (Math.PI * 2 * speed) / strideLength(speed);

/** How much of a run belongs to a speed: people break into one at about 2.4 m/s, not gradually. */
export const runAt = (v: number): number => 0.45 * ease(1.9, 2.9, v) + 0.55 * clamp((v - 2.9) / 3.7, 0, 1);

/** How one person walks, all about 0: arm swing, hip sway, how upright. */
export interface Manner {
  arms: number;
  hips: number;
  slouch: number;
}
const PLAIN: Manner = { arms: 0, hips: 0, slouch: 0 };

/** The foot in the air: moment, part of the way forward, height of the ankle, tip of the foot. First and last are filled in per step. */
const WALK_SWING = [[0, 0, 0, 0], [0.24, 0.17, 0.235, 0.78], [0.5, 0.56, 0.142, 0.2], [0.8, 0.97, 0.128, -0.24], [1, 1, 0, 0]];
const RUN_SWING = [[0, 0, 0, 0], [0.26, 0.07, 0.36, 1.45], [0.52, 0.5, 0.35, 0.95], [0.8, 1.04, 0.2, 0.08], [1, 1, 0, 0]];
const _key = WALK_SWING.map(() => [0, 0, 0, 0]);

/** Smooth curve through the keys, in column `c`; `m0` and `m1` are its slopes at both ends. */
function curve(u: number, c: number, m0: number, m1: number): number {
  let i = 0;
  while (i < 3 && u > _key[i + 1][0]) i++;
  const a = _key[i], b = _key[i + 1], h = b[0] - a[0], t = (u - a[0]) / h;
  const slope = (j: number): number => (j === 0 ? m0 : j === 4 ? m1 : (_key[j + 1][c] - _key[j - 1][c]) / (_key[j + 1][0] - _key[j - 1][0]));
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a[c] + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * b[c] + (t3 - t2) * h * slope(i + 1);
}

/**
 * Walk (run = 0) blending into a full sprint (run = 1); `w` fades to standing. The feet lead: one on the
 * ground stays exactly where it is while the body passes over it, rolling from heel to toe, and
 * the knees follow from where hip and foot are.
 */
export function stride(p: Pose, phase: number, run: number, w = 1, speed = 1.35 + run * 5, manner: Manner = PLAIN): Pose {
  const r = clamp(run / 0.35, 0, 1), fast = clamp((run - 0.35) / 0.65, 0, 1);
  const duty = run < 0.35 ? mix(0.59, 0.42, r) : mix(0.42, 0.25, fast), length = strideLength(speed);
  const travel = Math.min(length * duty, 1.06), front = travel * mix(0.39, 0.345, r), feet = Math.min(1, w * 2.5), brisk = Math.min(1, 0.4 + speed * 0.45);

  p.hipPitch = mix(0.015, 0.07 + 0.09 * fast, r) * w;
  // Strike and toe-off, with the ankle ahead of or behind the point the foot rolls over.
  const strike = mix(-0.3 * brisk, -0.08 + 0.16 * fast, r), off = mix(0.92 * brisk, 1.08, r), heelUp = mix(0.46, 0.4, r);
  const roll = (a: number): number => (a > 0 ? BALL * (1 - Math.cos(a)) + ANKLE * Math.sin(a) : ANKLE * Math.sin(a) + HEEL * (Math.cos(a) - 1));
  const tip = (s: number): number => (s < 0.18 ? strike * (1 - ease(0, 0.18, s)) : off * ease(heelUp, 1.12, s) / ease(heelUp, 1.12, 1));
  const x0 = front - travel + roll(off), y0 = perch(off), x1 = front + roll(strike), y1 = perch(strike);

  // The pelvis is highest over a straight leg when walking, and in the air between steps when running.
  const bob = Math.cos(2 * (phase - Math.PI * duty)), walkY = 0.93 - 0.038 * Math.min(1.25, travel / 0.88) + 0.021 * brisk * bob, runY = 0.862 - 0.012 * fast - (0.036 - 0.006 * fast) * bob;
  let hipY = mix(walkY, runY, r);
  const X = [0, 0], Y = [0, 0], T = [0, 0];
  const limit = (x: number, y: number, spare: number): void => {
    const room = y + Math.sqrt(Math.max(0.2, 0.829 ** 2 - x * x)) + spare - hipY, soft = 0.014;
    hipY += room > soft ? 0 : room < -soft ? room : -((soft - room) ** 2) / (4 * soft);
  };
  for (const k of [0, 1]) {
    const f = phase / (Math.PI * 2) + k * 0.5, c = f - Math.floor(f);
    if (c < duty) {
      const s = c / duty, a = tip(s);
      X[k] = front - travel * s + roll(a);
      Y[k] = perch(a);
      T[k] = a;
      // Never stretch further than the leg that stands.
      limit(X[k], Y[k], 0);
    } else {
      const u = (c - duty) / (1 - duty);
      // The pelvis is already on its way down when the foot arrives, and rises freely after it has left.
      limit(x1, y1, 0.09 * (1 - ease(0.55, 1, u)));
      limit(x0, y0, 0.09 * ease(0, 0.35, u));
      const back = (-length * (1 - duty)) / Math.max(0.2, x1 - x0);
      for (let i = 0; i < 5; i++) for (let q = 0; q < 4; q++) _key[i][q] = mix(WALK_SWING[i][q], RUN_SWING[i][q], r);
      for (let i = 1; i < 4; i++) _key[i][2] = ANKLE + (_key[i][2] * (1 + 0.52 * fast) - ANKLE) * brisk;
      _key[0][2] = y0;
      _key[0][3] = off;
      _key[4][2] = y1;
      _key[4][3] = strike;
      X[k] = x0 + (x1 - x0) * curve(u, 1, back * 0.22, back * 0.3);
      Y[k] = Math.max(curve(u, 2, 0.5, mix(-0.12, -0.5, r)), perch(0) - 0.01);
      T[k] = curve(u, 3, 1, 0);
    }
  }
  p.hipY = mix(0.927, hipY, feet);
  let low = Infinity;
  for (const k of [0, 1]) {
    const a = T[k] * feet;
    p.step(k, X[k] * feet, mix(ANKLE, Y[k], feet), a);
    low = Math.min(low, mix(ANKLE, Y[k], feet) - perch(a));
  }
  p.fly = Math.max(0, low);

  // Weight goes over the standing leg; the free side of the pelvis drops a little.
  const side = Math.sin(phase + 0.25), lead = Math.cos(phase), sway = 1 + manner.hips;
  p.hipX = mix(0.021 * sway, 0.012, r) * side * w;
  p.hipRoll = mix(0.052 * sway, 0.045, r) * side * w;
  p.hipYaw = -mix(0.09 * sway, 0.13 + 0.05 * fast, r) * lead * w;
  const narrow = mix(0.02, mix(-0.028, -0.05, r), w), fix = p.hipX / 0.85 + p.hipRoll;
  p.hipOut[0] = narrow - fix;
  p.hipOut[1] = narrow + fix;

  // Shoulders turn against the hips, and the head stays level and looks ahead.
  p.spinePitch = mix(0.015 + manner.slouch * 0.09, 0.07 + 0.08 * fast, r) * w;
  p.spineYaw = (mix(0.17, 0.27 + 0.08 * fast, r) * Math.cos(phase - 0.12)) * w;
  p.spineRoll = -p.hipRoll * 1.25;
  p.headYaw = -(p.hipYaw + p.spineYaw) * 0.92;
  p.headPitch = -(p.hipPitch + p.spinePitch) * 0.75 + (manner.slouch * 0.05 - mix(0.012, 0.03, r) * bob) * w;

  for (const k of [0, 1]) {
    // Each arm swings with the opposite leg; the forearm trails a little behind.
    const f = phase + k * Math.PI, swing = -Math.cos(f - 0.12), late = -Math.cos(f - 0.5);
    p.arm[k] = (mix(0.34 * (1 + manner.arms) * brisk, 0.56 + 0.3 * fast, r) * swing + mix(0.03, -0.12 - 0.02 * fast, r)) * w;
    p.elbow[k] = 0.22 + w * mix(0.1 + 0.17 * Math.max(0, late), 1.22 + 0.12 * fast + (0.2 + 0.22 * fast) * late, r);
    p.armOut[k] = mix(0.12, mix(0.1, 0.17, r), w);
    p.twist[k] = r * w * (0.3 + 0.18 * late);
  }
  return p;
}

/** Bodies tip into the way they are pushed: forward when setting off, back when stopping, inwards on a bend. */
export function lean(p: Pose, forward: number, left: number): Pose {
  const f = clamp(forward, -0.24, 0.22), l = clamp(left, -0.24, 0.24);
  // Legs keep reaching for the ground where they were, so only their angle to the pelvis changes.
  p.hipPitch += f;
  p.hip[0] += f * 0.75;
  p.hip[1] += f * 0.75;
  p.headPitch -= f * 0.7;
  p.hipRoll -= l;
  p.spineRoll += l * 0.3;
  p.hipY *= Math.cos(l);
  return p;
}

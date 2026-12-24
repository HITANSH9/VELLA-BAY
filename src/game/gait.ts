/** Shared body proportions and motion for the lead and every pedestrian. */

export const THIGH = 0.43;
export const SHIN = 0.41;
export const ANKLE = 0.09;
export const UPPER_ARM = 0.285;
export const FOREARM = 0.255;

/** Joint angles in radians. Flexion is positive, `out` lifts a limb sideways. */
export class Pose {
  hipY = 0.93;
  hipPitch = 0;
  hipYaw = 0;
  hipRoll = 0;
  spinePitch = 0;
  spineYaw = 0;
  spineRoll = 0;
  headPitch = 0;
  headYaw = 0;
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
    this.drag = this.twist[0] = this.twist[1] = 0;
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

  /** Lower or raise the pelvis so the supporting foot meets the ground exactly. */
  plant(lift = 0): this {
    const reach = (k: number): number => THIGH * Math.cos(this.hip[k]) * Math.cos(this.hipOut[k]) + SHIN * Math.cos(this.hip[k] - this.knee[k]) + ANKLE;
    this.hipY = Math.max(reach(0), reach(1)) + lift;
    return this;
  }
}

/** Radians of gait phase per second so feet don't skate at a given speed. */
export const cadence = (speed: number): number => (Math.PI * 2 * speed) / (0.86 + 0.43 * speed);

/** Walk (run = 0) blending into a full run (run = 1); `w` fades to standing. */
export function stride(p: Pose, phase: number, run: number, w = 1): Pose {
  const A = (0.42 + 0.36 * run) * w;
  for (const k of [0, 1]) {
    const f = phase + k * Math.PI;
    const swing = Math.max(0, -Math.sin(f + 0.42));
    const stance = Math.max(0, Math.sin(f));
    p.hip[k] = A * Math.cos(f) + (0.07 + 0.2 * run) * w;
    p.knee[k] = 0.06 + w * ((0.1 + 0.22 * run) * stance + (0.98 + 0.75 * run) * Math.pow(swing, 1.15));
    const push = Math.max(0, Math.cos(f - 2.75));
    p.foot[k] = (stance > 0.02 ? (p.hip[k] - p.knee[k]) * Math.min(1, stance * 2.2) : 0) + w * (0.55 * push * push * push - 0.24 * Math.pow(Math.max(0, Math.cos(f)), 4));
    // Each arm mirrors the opposite leg.
    p.arm[k] = -(0.4 + 0.42 * run) * w * Math.cos(f) + 0.05 * run;
    p.elbow[k] = 0.22 + w * (0.12 + 1.15 * run) + 0.16 * w * Math.max(0, -Math.cos(f));
    p.armOut[k] = 0.1 + 0.05 * run;
  }
  p.hipYaw = -0.1 * w * Math.cos(phase);
  p.hipRoll = 0.035 * w * Math.sin(phase);
  p.spineYaw = (0.17 + 0.08 * run) * w * Math.cos(phase);
  p.spinePitch = (0.03 + 0.17 * run) * w;
  p.headYaw = -0.07 * w * Math.cos(phase);
  p.headPitch = -0.1 * run * w;
  return p.plant(run * w * 0.055 * Math.abs(Math.sin(phase + 0.5)));
}

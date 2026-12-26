import type { Vehicle } from "./vehicles";

/**
 * Car handling. The front wheels are the only thing that turns the car: yaw rate
 * is speed × tan(wheel angle) / wheelbase, pivoting around the rear axle. The
 * steering lock tightens with speed so the wheels never ask for more than the
 * tyres can hold; the handbrake frees the rear axle and lets it slide.
 */

export interface DriveInput {
  /** −1 full brake / reverse … 1 full throttle. */
  throttle: number;
  /** −1 left … 1 right. */
  steer: number;
  handbrake: boolean;
}

export interface DriveReport {
  /** Side-slip of the rear axle in m/s and as an angle. */
  slip: number;
  slipAngle: number;
  drifting: boolean;
  /** Tyres are scrubbing hard enough to mark the road. */
  screech: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const approach = (v: number, to: number, step: number): number => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** Cornering the tyres can sustain, m/s². */
const GRIP_ROAD = 13.5;
const GRIP_LOOSE = 7.5;

/** Largest useful front-wheel angle at a given speed. */
export function steeringLock(v: Vehicle, speed: number, firm: boolean): number {
  const g = (firm ? GRIP_ROAD : GRIP_LOOSE) * v.spec.grip;
  return Math.min(v.spec.steer, Math.atan((v.spec.wheelBase * g) / Math.max(1, speed * speed)));
}

export function stepCar(v: Vehicle, input: DriveInput, firm: boolean, slopeAccel: number, dt: number, wet = 0): DriveReport {
  // Rain: less of everything the tyres are asked for — drive, brake and hold the line.
  const engK = 1 - 0.12 * wet, brakeK = 1 - 0.35 * wet, gripK = 1 - 0.45 * wet;
  const s = Math.sin(v.yaw), c = Math.cos(v.yaw), L = v.spec.wheelBase, rear = L * 0.5;
  let vf = v.vx * s + v.vz * c; // forward
  let vl = v.vx * c - v.vz * s; // towards the car's left
  const av = Math.abs(vf);
  const engine = v.health > 0 ? 0.6 + 0.4 * (v.health / 100) : 0;
  const hand = input.handbrake && av > 0.5;

  /* ---- steering wheel ---- */
  const want = clamp(input.steer, -1, 1);
  const rate = want === 0 ? 5.5 : want * v.steerInput < 0 ? 8 : 3.1;
  v.steerInput = approach(v.steerInput, want, rate * dt);
  const lock = hand ? Math.max(steeringLock(v, av, firm), 0.4) : steeringLock(v, av, firm);
  // Slightly progressive: small taps make small corrections.
  const a = Math.abs(v.steerInput);
  v.steerAngle = approach(v.steerAngle, -Math.sign(v.steerInput) * (0.6 * a + 0.4 * a * a) * lock, 3.6 * dt);

  /* ---- throttle and brakes ---- */
  const t = clamp(input.throttle, -1, 1), top = v.spec.maxSpeed * (firm ? 1 : 0.62) * (0.7 + 0.3 * engine);
  let acc = slopeAccel;
  v.braking = false;
  if (t > 0.04 && vf < -0.4) {
    acc += v.spec.brake * brakeK * t;
    v.braking = true;
  } else if (t > 0.04) {
    acc += engine * engK * v.spec.accel * t * Math.max(0, 1 - Math.pow(Math.max(0, vf) / top, 1.6));
  } else if (t < -0.04 && vf > 0.4) {
    acc += v.spec.brake * brakeK * t;
    v.braking = true;
  } else if (t < -0.04) {
    acc += engine * engK * v.spec.accel * 0.6 * t * Math.max(0, 1 - av / (firm ? 9 : 6));
  } else {
    acc -= Math.sign(vf) * Math.min(av / dt, 1.7 + av * 0.055);
  }
  acc -= Math.sign(vf) * (0.0016 * vf * vf + (firm ? 0 : 1.2 + av * 0.09));
  if (hand) {
    acc -= Math.sign(vf) * Math.min(av / dt, v.spec.brake * 0.4 * brakeK);
    v.braking = true;
  }
  const before = vf;
  vf += acc * dt;
  if (Math.abs(t) < 0.04 && before * vf < 0) vf = 0;

  /* ---- what the front wheels ask for ---- */
  const path = (vf * Math.tan(v.steerAngle)) / L;
  const slip = vl - path * rear; // 0 when the rear axle tracks cleanly
  const slipAngle = Math.atan2(slip, Math.max(av, 4));
  const sliding = Math.abs(slipAngle) > 0.2;
  let turn = clamp(path, -2.5, 2.5);
  if (hand && av > 4) turn = clamp(path * 1.25, -1.9, 1.9);
  // A sliding tail pulls the nose back towards the direction of travel.
  if (sliding || hand) turn += slipAngle * (hand ? 0.5 : t > 0.3 ? 1.5 : 3) * Math.sign(vf || 1);
  v.yawRate += (turn - v.yawRate) * (1 - Math.exp(-(hand || sliding ? 7 : 16) * dt));

  /* ---- sideways grip ---- */
  const hold = hand && av > 4 ? (firm ? 5 : 3.6) : sliding ? (firm ? (t > 0.3 ? 11 : 14) : 6.5) : firm ? 24 : 12;
  const force = clamp(vf * v.yawRate - slip * (hand ? 0.9 : 9), -hold * gripK, hold * gripK);
  vl += force * dt;
  vf -= Math.sign(vf) * Math.min(Math.abs(vf), Math.abs(slip) * (hand ? 0.25 : 0.5) * dt);
  if (av < 0.6 && Math.abs(t) < 0.04) vl *= Math.exp(-10 * dt);

  // Velocity stays fixed in the world while the body turns, which is what makes slides feel right.
  v.vx = s * vf + c * vl;
  v.vz = c * vf - s * vl;
  v.yaw += v.yawRate * dt;
  v.speed = vf;
  v.spin += (vf / v.spec.wheelR) * dt * (hand && av > 2 ? 0.15 : 1);
  return { slip, slipAngle, drifting: Math.abs(slipAngle) > 0.24 && av > 5, screech: av > 4 && (Math.abs(slip) > 2.2 || (hand && av > 6)) };
}

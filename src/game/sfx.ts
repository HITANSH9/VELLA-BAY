import type { WeaponDef } from "./weapons";

/** Combat sound, synthesised on the fly and glued together by one compressor. */

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

interface NoiseOpts {
  type: BiquadFilterType;
  from: number;
  to: number;
  len: number;
  level: number;
  q?: number;
  delay?: number;
  attack?: number;
}

export class CombatSfx {
  private bus: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private ctx: AudioContext | null = null;
  private stepSide = 1;

  /** Hook up once the page has an audio context. */
  attach(ctx: AudioContext, noise: AudioBuffer): void {
    this.ctx = ctx;
    this.noise = noise;
    this.bus = ctx.createDynamicsCompressor();
    this.bus.threshold.value = -14;
    this.bus.ratio.value = 6;
    this.bus.attack.value = 0.002;
    this.bus.release.value = 0.14;
    this.bus.connect(ctx.destination);
  }

  /** A stereo-placed output that fades with distance. */
  private out(level: number, pan: number): AudioNode | null {
    if (!this.ctx || !this.bus) return null;
    const g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    g.gain.value = level;
    p.pan.value = clamp(pan, -1, 1);
    g.connect(p).connect(this.bus);
    return g;
  }

  private burst(dst: AudioNode | null, o: NoiseOpts): void {
    const c = this.ctx;
    if (!c || !dst || !this.noise) return;
    const t = c.currentTime + (o.delay ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = o.type;
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.from, t);
    f.frequency.exponentialRampToValueAtTime(o.to, t + o.len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.level), t + (o.attack ?? 0.001));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    s.connect(f).connect(g).connect(dst);
    s.start(t, Math.random() * 0.8);
    s.stop(t + o.len + 0.03);
  }

  private osc(dst: AudioNode | null, type: OscillatorType, from: number, to: number, len: number, level: number, delay = 0): void {
    const c = this.ctx;
    if (!c || !dst) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(dst);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** Crack, body, low punch and the echo down the street. Far shots lose their edge. */
  shot(w: WeaponDef, dist = 0, pan = 0): void {
    const s = w.sound, near = 1 / (1 + dist * 0.045), out = this.out(near, pan), vary = 0.94 + Math.random() * 0.12;
    const bright = s.bright * vary * (0.35 + 0.65 * near);
    this.burst(out, { type: "highpass", from: 2400 * near + 500, to: 900, len: 0.035, level: s.level * 0.7 * near });
    this.burst(out, { type: "lowpass", from: bright, to: 260, len: s.len, level: s.level });
    this.osc(out, "triangle", 150 * vary, 44, 0.09 + s.len * 0.45, s.thump);
    this.burst(out, { type: "lowpass", from: 1500, to: 180, len: 0.35 + s.tail * 2.4, level: s.tail, delay: 0.03, attack: 0.03 });
  }

  click(freq: number, level = 0.12, delay = 0): void {
    const out = this.out(1, 0);
    this.burst(out, { type: "bandpass", from: freq, to: freq * 0.7, len: 0.035, level, q: 2.4, delay });
    this.osc(out, "square", freq * 0.5, freq * 0.3, 0.018, level * 0.16, delay);
  }

  /** Shoulder into somebody: cloth and a dull knock. */
  bump(force: number): void {
    const out = this.out(1, 0), k = clamp(force, 0.15, 1);
    this.burst(out, { type: "lowpass", from: 700, to: 160, len: 0.11, level: 0.16 + 0.26 * k });
    this.osc(out, "sine", 120, 58, 0.1, 0.1 + 0.2 * k);
  }

  dry(): void {
    this.click(2600, 0.14);
  }

  magOut(): void {
    this.click(1500, 0.16);
    this.click(900, 0.12, 0.07);
  }

  magIn(): void {
    this.click(1100, 0.22);
    this.click(2300, 0.16, 0.13);
    this.click(1700, 0.18, 0.2);
  }

  shell(): void {
    this.click(1350 + Math.random() * 200, 0.18);
    this.click(2100, 0.08, 0.05);
  }

  pump(delay = 0): void {
    this.click(950, 0.2, delay);
    this.click(1500, 0.22, delay + 0.13);
  }

  draw(): void {
    this.click(1900, 0.07);
  }

  /** Confirmation in the player's ear, separate from the sound in the world. */
  hit(kind: "body" | "head" | "kill"): void {
    const out = this.out(1, 0);
    if (kind === "body") this.osc(out, "triangle", 1500, 1100, 0.04, 0.07);
    else if (kind === "head") {
      this.osc(out, "triangle", 2300, 1800, 0.07, 0.12);
      this.osc(out, "sine", 3400, 2900, 0.09, 0.05);
    } else {
      this.osc(out, "triangle", 1150, 520, 0.12, 0.13);
      this.osc(out, "triangle", 1700, 780, 0.12, 0.07, 0.05);
    }
  }

  /** One footfall: the surface picks the body of the sound, wet ground splashes. */
  footstep(running: boolean, surface: "road" | "grass" | "sand" | "wood", wet: boolean): void {
    this.stepSide = -this.stepSide;
    const out = this.out(running ? 0.3 : 0.18, this.stepSide * 0.16);
    const k = running ? 1.35 : 1;
    if (surface === "wood") {
      this.burst(out, { type: "bandpass", from: 380 * k, to: 170, len: 0.09, level: 0.5, q: 1.2 });
      this.burst(out, { type: "lowpass", from: 700, to: 180, len: 0.06, level: 0.25 });
    } else if (surface === "sand") {
      this.burst(out, { type: "bandpass", from: 750, to: 320, len: 0.1, level: 0.3 * k, q: 0.8 });
    } else if (surface === "grass") {
      this.burst(out, { type: "lowpass", from: 950, to: 280, len: 0.11, level: 0.22 * k });
      if (wet) this.burst(out, { type: "bandpass", from: 1400, to: 700, len: 0.08, level: 0.16, q: 1 });
    } else {
      this.burst(out, { type: "lowpass", from: 520 * k, to: 130, len: 0.07, level: 0.3 * k });
      if (wet) this.burst(out, { type: "bandpass", from: 1150, to: 600, len: 0.09, level: 0.2, q: 1 });
    }
  }

  /** Thunder: a crack when it is close, then the long roll, arriving `delay` seconds late. */
  thunder(strength: number, delay: number): void {
    const out = this.out(0.9, 0);
    if (!out) return;
    if (strength > 0.5) {
      this.burst(out, { type: "highpass", from: 2600, to: 500, len: 0.14, level: 0.45 * strength, delay });
      this.burst(out, { type: "bandpass", from: 900, to: 180, len: 0.4, level: 0.5 * strength, q: 0.6, delay });
    }
    this.burst(out, { type: "lowpass", from: 170, to: 42, len: 1.8 + 2.2 * strength, level: 0.85 * strength, delay: delay + 0.05 });
    this.burst(out, { type: "lowpass", from: 110, to: 34, len: 2.6 + 2.6 * strength, level: 0.55 * strength, delay: delay + 0.5 + strength });
  }

  flesh(dist: number, pan: number): void {
    const out = this.out(1 / (1 + dist * 0.06), pan);
    this.burst(out, { type: "lowpass", from: 1100, to: 160, len: 0.09, level: 0.34 });
  }

  /** Bullet on masonry or metal. */
  impact(metal: boolean, dist: number, pan: number): void {
    const out = this.out(1 / (1 + dist * 0.09), pan);
    if (metal) {
      const f = 1700 + Math.random() * 1500;
      this.osc(out, "triangle", f, f * 0.72, 0.13, 0.1);
      this.burst(out, { type: "bandpass", from: 3200, to: 1400, len: 0.05, level: 0.3, q: 1.5 });
    } else {
      this.burst(out, { type: "bandpass", from: 1900, to: 500, len: 0.07, level: 0.24, q: 0.8 });
      if (Math.random() < 0.16) this.osc(out, "sine", 2600 + Math.random() * 1200, 900, 0.3, 0.05);
    }
  }

  /** A round going past the player's head. */
  whiz(pan: number): void {
    this.burst(this.out(1, pan), { type: "bandpass", from: 4200, to: 1300, len: 0.13, level: 0.2, q: 5, attack: 0.03 });
  }

  whoosh(heavy: boolean): void {
    this.burst(this.out(1, 0), { type: "bandpass", from: heavy ? 420 : 700, to: heavy ? 1300 : 1700, len: heavy ? 0.2 : 0.12, level: heavy ? 0.2 : 0.13, q: 1.1, attack: 0.05 });
  }

  punch(heavy: boolean, blocked = false): void {
    const out = this.out(1, 0);
    this.burst(out, { type: "lowpass", from: blocked ? 700 : heavy ? 2200 : 1700, to: 140, len: heavy ? 0.15 : 0.1, level: blocked ? 0.2 : heavy ? 0.6 : 0.42 });
    this.osc(out, "sine", heavy ? 120 : 150, 48, heavy ? 0.16 : 0.1, blocked ? 0.16 : heavy ? 0.5 : 0.32);
  }

  hurt(): void {
    const out = this.out(1, 0);
    this.osc(out, "sine", 95, 42, 0.2, 0.42);
    this.burst(out, { type: "lowpass", from: 900, to: 130, len: 0.14, level: 0.3 });
  }

  /** Till drawer and a bell. */
  /** The weapon wheel coming up, and the pointer moving on to another gun. */
  wheel(open: boolean): void {
    this.burst(this.out(1, 0), { type: "bandpass", from: open ? 500 : 1500, to: open ? 1700 : 500, len: 0.12, level: 0.07, q: 1.2, attack: 0.03 });
    this.click(1500, 0.07, 0.02);
  }

  tick(): void {
    this.click(3200, 0.09);
  }

  /** Counter bell. */
  bell(): void {
    const out = this.out(1, 0);
    for (const [f, l] of [[2093, 0.09], [4186, 0.03], [5870, 0.015]]) this.osc(out, "sine", f, f * 0.998, 0.9, l);
  }

  bite(): void {
    const out = this.out(1, 0);
    for (let k = 0; k < 4; k++) this.burst(out, { type: "bandpass", from: 1500 + Math.random() * 1400, to: 700, len: 0.05, level: 0.09 - k * 0.014, q: 1.4, delay: k * (0.055 + Math.random() * 0.03) });
  }

  sip(): void {
    const out = this.out(1, 0);
    this.burst(out, { type: "bandpass", from: 900, to: 2300, len: 0.3, level: 0.045, q: 3, attack: 0.08 });
    this.osc(out, "sine", 210, 120, 0.1, 0.09, 0.36);
  }

  till(): void {
    this.click(900, 0.1);
    this.click(2600, 0.16, 0.05);
    this.click(3900, 0.12, 0.12);
  }

  pickup(): void {
    const out = this.out(1, 0);
    this.osc(out, "triangle", 620, 640, 0.07, 0.09);
    this.osc(out, "triangle", 930, 960, 0.1, 0.09, 0.07);
  }

  ignite(dist: number): void {
    this.burst(this.out(1 / (1 + dist * 0.05), 0), { type: "lowpass", from: 300, to: 1500, len: 0.5, level: 0.35, attack: 0.18 });
  }

  explosion(dist: number, pan: number): void {
    const out = this.out(1 / (1 + dist * 0.018), pan);
    this.burst(out, { type: "highpass", from: 1800, to: 500, len: 0.06, level: 0.5 });
    this.burst(out, { type: "lowpass", from: 2600, to: 70, len: 0.9, level: 0.95 });
    this.burst(out, { type: "lowpass", from: 700, to: 60, len: 2.1, level: 0.4, delay: 0.08, attack: 0.1 });
    this.osc(out, "sine", 92, 24, 0.85, 0.9);
  }
}

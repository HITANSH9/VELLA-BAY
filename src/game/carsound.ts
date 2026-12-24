import type { CarType } from "./vehicles";

/**
 * Everything a car can be heard doing: engine, gears, tyres, wind, horn, door.
 *
 * There are no recordings. Each engine is rendered once from its firing order:
 * every cylinder sends a pressure pulse down an exhaust with its own resonances,
 * and the result is kept as short loops at several engine speeds, pulling and
 * coasting. While driving, the two loops nearest the real engine speed are mixed,
 * so pitch and tone both follow the car. Traffic uses the same loops.
 */

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/* ------------------------------------------------------------------ */
/*  Engines                                                            */
/* ------------------------------------------------------------------ */

type EngineKind = "four" | "six" | "eight" | "sport" | "diesel";

interface EngineSpec {
  /** Firing times as fractions of the two-turn cycle, and how loud each cylinder is. */
  fire: readonly number[];
  loud: readonly number[];
  idle: number;
  red: number;
  /** Engine speeds the loops are made at. */
  bands: readonly number[];
  /** Exhaust echoes: seconds there and back, and how much returns. */
  pipes: ReadonlyArray<readonly [number, number]>;
  /** Resonances: Hz, sharpness, dB. */
  peaks: ReadonlyArray<readonly [number, number, number]>;
  /** Silencer cut-off in Hz. */
  mute: number;
  /** Gas noise in each pulse, and mechanical clatter between them. */
  gas: number;
  clatter: number;
  /** How hard the sound is driven into distortion. */
  drive: number;
  level: number;
  gears: number;
}

const ENGINES: Record<EngineKind, EngineSpec> = {
  four: {
    fire: [0, 0.25, 0.5, 0.75], loud: [1, 0.9, 0.97, 0.86], idle: 820, red: 6300, bands: [850, 1700, 2900, 4600],
    pipes: [[0.0108, 0.42], [0.0043, 0.3]], peaks: [[95, 1.1, 7], [240, 1.4, 4], [620, 1.2, 3]], mute: 1500, gas: 0.3, clatter: 0.05, drive: 1.3, level: 0.86, gears: 4,
  },
  six: {
    fire: [0, 0.165, 0.334, 0.5, 0.668, 0.832], loud: [1, 0.82, 0.96, 0.84, 1, 0.8], idle: 720, red: 6000, bands: [750, 1500, 2700, 4400],
    pipes: [[0.0126, 0.46], [0.0052, 0.32]], peaks: [[78, 1.1, 8], [190, 1.3, 5], [480, 1.2, 3]], mute: 1250, gas: 0.28, clatter: 0.035, drive: 1.4, level: 0.95, gears: 5,
  },
  // Uneven pulses on each side of the V: the burble.
  eight: {
    fire: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875], loud: [1, 0.5, 0.95, 0.86, 0.5, 1, 0.56, 0.9], idle: 640, red: 5600, bands: [680, 1350, 2400, 3900],
    pipes: [[0.0142, 0.5], [0.0061, 0.36]], peaks: [[62, 1, 9], [145, 1.2, 6], [380, 1.1, 4]], mute: 1500, gas: 0.34, clatter: 0.03, drive: 1.9, level: 1, gears: 5,
  },
  sport: {
    fire: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875], loud: [1, 0.72, 0.94, 0.78, 0.98, 0.7, 0.92, 0.8], idle: 900, red: 7800, bands: [950, 1900, 3300, 5000, 6900],
    pipes: [[0.0092, 0.5], [0.0034, 0.42]], peaks: [[110, 1, 6], [330, 1.3, 5], [900, 1.2, 5], [2100, 1.4, 3]], mute: 3200, gas: 0.36, clatter: 0.03, drive: 2.3, level: 1, gears: 6,
  },
  diesel: {
    fire: [0, 0.25, 0.5, 0.75], loud: [1, 0.86, 1, 0.8], idle: 740, red: 4400, bands: [760, 1400, 2300, 3500],
    pipes: [[0.0118, 0.4], [0.0047, 0.34]], peaks: [[72, 1.1, 7], [210, 1.4, 4], [1450, 1.6, 6], [2700, 2, 4]], mute: 1900, gas: 0.42, clatter: 0.16, drive: 1.5, level: 0.95, gears: 4,
  },
};

const UNDER_HOOD: Record<CarType, EngineKind> = { sedan: "four", taxi: "four", hatch: "four", suv: "six", pickup: "eight", van: "diesel", sports: "sport", muscle: "eight" };

/** The two notes of each car's horn. */
const HORNS: Record<CarType, readonly [number, number]> = { sedan: [408, 512], taxi: [392, 494], hatch: [446, 560], suv: [362, 455], pickup: [322, 406], van: [336, 422], sports: [464, 583], muscle: [349, 440] };

interface Loops {
  /** One loop per band, pulling and coasting. */
  pull: AudioBuffer[];
  coast: AudioBuffer[];
}

/** Second-order filter run over a buffer in place. */
function biquad(x: Float32Array, kind: "peak" | "low" | "high", f: number, q: number, db: number, rate: number, passes: number): void {
  const w = (2 * Math.PI * Math.min(f, rate * 0.45)) / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, db / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (kind === "peak") [b0, b1, b2, a0, a1, a2] = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
  else if (kind === "low") [b0, b1, b2, a0, a1, a2] = [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al];
  else [b0, b1, b2, a0, a1, a2] = [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const n = x.length, src = passes > 1 ? x.slice() : x;
  // Going round twice leaves the filter ringing exactly as it will when the loop repeats: no click at the seam.
  for (let p = 0; p < passes; p++) for (let i = 0; i < n; i++) {
    const v = src[i], y = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    if (p === passes - 1) x[i] = y;
  }
}

/** One seamless loop of an engine turning at `rpm`. */
export function renderEngine(e: EngineSpec, rpm: number, pull: boolean, rate: number): Float32Array<ArrayBuffer> {
  const cycle = 120 / rpm, turns = Math.max(4, Math.round((rpm < 1200 ? 1.5 : 1) / cycle)), n = Math.round(turns * cycle * rate), per = n / turns;
  let x = new Float32Array(n);
  let seed = (rpm * 7919 + (pull ? 1 : 0)) | 0;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  const revs = rpm / e.red, force = pull ? 1 : 0.5;
  // The valve opens over a fixed angle, so pulses shorten as the engine speeds up.
  const rise = Math.max(3, per * 0.006), fall = Math.max(10, per * (pull ? 0.034 : 0.024)), gas = e.gas * (pull ? 1 : 0.7);
  for (let t = 0; t < turns; t++) e.fire.forEach((at, c) => {
    const start = (t + at + (rnd() - 0.5) * (pull ? 0.004 : 0.011)) * per, k = e.loud[c] * force * (1 + (rnd() - 0.5) * (pull ? 0.12 : 0.4)), len = Math.ceil(fall * 7);
    let hiss = 0;
    for (let i = 0; i < len; i++) {
      const up = Math.min(1, i / rise), env = up * Math.exp(-i / fall), j = (((Math.floor(start) + i) % n) + n) % n;
      hiss += (rnd() * 2 - 1 - hiss) * 0.55;
      // Push, then the suction wave that follows it.
      x[j] += k * (env - 0.42 * up * Math.exp(-i / (fall * 2.3)) + hiss * env * gas);
    }
  });
  if (e.clatter > 0) {
    // Injectors and valve gear: dry ticks, twice per cylinder.
    const m = e.fire.length * 2;
    for (let t = 0; t < turns * m; t++) {
      const start = ((t + (rnd() - 0.5) * 0.12) / m) * per, k = e.clatter * (0.5 + rnd()) * (pull ? 1 : 0.8), len = Math.round(rate * 0.0022);
      for (let i = 0; i < len; i++) x[((Math.floor(start) + i) % n + n) % n] += k * (rnd() * 2 - 1) * (1 - i / len) * 2.4;
    }
  }
  // The exhaust: sound bouncing back and forth along the pipes, losing its top each time.
  for (const [delay, back] of e.pipes) {
    const y = new Float32Array(n), d = Math.max(1, Math.round(delay * rate));
    let soft = 0;
    for (let p = 0; p < 3; p++) for (let i = 0; i < n; i++) {
      soft += (y[(i - d + n * 4) % n] - soft) * 0.4;
      y[i] = x[i] - back * soft;
    }
    x = y;
  }
  for (const [f, q, db] of e.peaks) biquad(x, "peak", f, q, db, rate, 2);
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(x[i]));
  const drive = e.drive * (pull ? 1 + revs * 0.8 : 0.7) / (top || 1);
  for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * drive * 1.6);
  biquad(x, "low", e.mute * (pull ? 0.8 + revs * 1.5 : 0.55 + revs * 0.7), 0.7, 0, rate, 2);
  biquad(x, "high", 32, 0.7, 0, rate, 2);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += x[i] * x[i];
  const k = 0.2 / (Math.sqrt(sum / n) || 1);
  for (let i = 0; i < n; i++) x[i] = clamp(x[i] * k, -1, 1);
  return x as Float32Array<ArrayBuffer>;
}

/** An automatic gearbox: turns road speed and pedal into engine speed and how hard it is pulling. */
export class Gearbox {
  rpm: number;
  load = 0;
  gear = 0;
  /** Seconds left in the current change; the engine is let off meanwhile. */
  shifting = 0;
  /** True for the one update in which a change starts. */
  changed = false;
  private held = 0;
  private readonly tops: number[];

  constructor(readonly engine: EngineSpec, maxSpeed: number) {
    this.rpm = engine.idle;
    const n = engine.gears;
    // Long legs in top, short gaps in between: each gear runs out at its own road speed.
    this.tops = Array.from({ length: n }, (_, i) => maxSpeed * 1.16 * Math.pow(0.24, 1 - i / (n - 1)));
  }

  private at(gear: number, speed: number): number {
    return (this.engine.red * speed) / this.tops[gear];
  }

  update(dt: number, speed: number, pedal: number, spin = 0): void {
    const e = this.engine, v = Math.abs(speed), gas = clamp(pedal, 0, 1);
    this.changed = false;
    this.held += dt;
    this.shifting = Math.max(0, this.shifting - dt);
    const up = e.red * mix(0.36, 0.9, gas), down = e.red * mix(0.2, 0.46, gas * gas), rpm = this.at(this.gear, v);
    let to = this.gear;
    if (this.held > (gas > 0.8 ? 0.45 : 0.7)) {
      if (rpm > up && this.gear < this.tops.length - 1) to = this.gear + 1;
      // Only drop down if the lower gear would not run straight into the next change up.
      else if (this.gear > 0 && rpm < down && this.at(this.gear - 1, v) < up * 0.92) to = this.gear - 1;
    }
    if (v < 1) to = 0;
    if (to !== this.gear) {
      this.changed = v > 2;
      this.shifting = to > this.gear ? 0.17 : 0.1;
      this.gear = to;
      this.held = 0;
    }
    // Pulling away, the clutch slips and the engine runs ahead of the wheels; spinning wheels let it run further.
    const slip = clamp(1 - v / (this.tops[0] * 0.75), 0, 1), launch = e.idle + (e.red - e.idle) * gas * (0.34 * slip + 0.22 * spin);
    const want = clamp(Math.max(this.at(this.gear, v) * (1 + spin * 0.12), launch, e.idle), e.idle, e.red * 1.01);
    this.rpm += (want - this.rpm) * (1 - Math.exp(-dt * (want > this.rpm ? 13 : 9)));
    const pull = this.shifting > 0 ? 0 : gas;
    this.load += (pull - this.load) * (1 - Math.exp(-dt * (pull > this.load ? 14 : 20)));
  }
}

/* ------------------------------------------------------------------ */
/*  Playing them                                                       */
/* ------------------------------------------------------------------ */

export type HonkStyle = "tap" | "double" | "long" | "angry";

/** One car on the road, as heard from the camera. */
export interface Passing {
  key: object;
  type: CarType;
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
}

export interface Listener {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Unit vector to the listener's right. */
  rx: number;
  rz: number;
}

export interface DriveState {
  type: CarType;
  maxSpeed: number;
  speed: number;
  /** Along the way the car is rolling: 1 = foot down, −1 = braking. */
  pedal: number;
  reverse: boolean;
  /** Tyres: 0 quiet to 1 howling, and whether they spin under power. */
  squeal: number;
  spin: boolean;
  /** 1 on tarmac, 0 on grass or sand. */
  firm: boolean;
  alive: boolean;
}

/** Distance beyond which a passing car cannot be heard, and how many can be at once. */
const EARSHOT = 95;
const VOICES = 8;

interface Track {
  src: AudioBufferSourceNode;
  gain: GainNode;
  rpm: number;
}

interface Voice {
  key: object | null;
  kind: EngineKind;
  box: Gearbox;
  tracks: Track[];
  tone: BiquadFilterNode;
  engine: GainNode;
  road: GainNode;
  roadTone: BiquadFilterNode;
  out: GainNode;
  pan: StereoPannerNode;
  last: number;
  pull: number;
  hidden: number;
  /** Fading out before being given to another car. */
  leaving: number;
}

/** How loud something is at a distance: close things stand out, far ones melt into the city. */
const reach = (d: number, max: number): number => Math.pow(6 / (6 + d), 1.25) * clamp((max - d) / (max * 0.35), 0, 1);

export class CarSound {
  private ctx: AudioContext | OfflineAudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private master: GainNode | null = null;
  private street: GainNode | null = null;
  private readonly loops = new Map<EngineKind, Loops>();
  private queue: Array<() => void> = [];
  private busy = false;
  private dead = false;

  /* the player's car */
  private own: { type: CarType; box: Gearbox; tracks: Array<Track & { pull: boolean }>; tone: BiquadFilterNode; gain: GainNode } | null = null;
  private road: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  private wind: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  private grit: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  private squeals: Array<{ gain: GainNode; tone: BiquadFilterNode }> = [];
  private whine: { osc: OscillatorNode; gain: GainNode } | null = null;
  private wail = 0;
  private lift = 0;
  private popT = 0;
  private horn: { gain: GainNode; osc: OscillatorNode[]; since: number } | null = null;
  private wave: PeriodicWave | null = null;

  /* everyone else */
  private readonly voices: Voice[] = [];
  private pickT = 0;
  private turn = 0;

  attach(ctx: AudioContext | OfflineAudioContext, noise: AudioBuffer): void {
    this.ctx = ctx;
    this.noise = noise;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -16;
    glue.ratio.value = 3;
    glue.attack.value = 0.006;
    glue.release.value = 0.18;
    glue.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(glue);
    // Walls on both sides of the street answer back.
    const echo = ctx.createConvolver(), wet = ctx.createGain(), dry = ctx.createGain();
    echo.buffer = this.walls(ctx);
    wet.gain.value = 0.32;
    dry.gain.value = 1;
    this.street = ctx.createGain();
    this.street.connect(dry).connect(this.master);
    this.street.connect(echo).connect(wet).connect(this.master);

    this.road = this.rush("lowpass", 300, 0.5);
    this.wind = this.rush("bandpass", 700, 0.5);
    this.grit = this.rush("bandpass", 1500, 0.6);
    this.squeals = [this.rush("bandpass", 940, 16), this.rush("bandpass", 1390, 20), this.rush("bandpass", 420, 1.2)];
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = "triangle";
    g.gain.value = 0;
    osc.connect(g).connect(this.master);
    osc.start();
    this.whine = { osc, gain: g };

    // A horn's steel plate: a strong stack of overtones with a bark around 2 kHz.
    const m = 24, re = new Float32Array(m), im = new Float32Array(m);
    for (let k = 1; k < m; k++) im[k] = (1 / Math.pow(k, 0.62)) * (0.55 + 1.3 * Math.exp(-Math.pow((k - 5) / 2.6, 2))) * (k % 2 ? 1 : 0.8);
    this.wave = ctx.createPeriodicWave(re, im);

    for (const kind of Object.keys(ENGINES) as EngineKind[]) this.build(kind);
  }

  /** Render an engine's loops, a piece at a time so the picture never stutters. */
  private build(kind: EngineKind): void {
    const c = this.ctx;
    if (!c) return;
    const e = ENGINES[kind], made: Loops = { pull: [], coast: [] };
    e.bands.forEach((rpm, i) => {
      for (const pull of [true, false]) this.queue.push(() => {
        const d = renderEngine(e, rpm, pull, c.sampleRate), b = c.createBuffer(1, d.length, c.sampleRate);
        b.copyToChannel(d, 0);
        (pull ? made.pull : made.coast)[i] = b;
        if (i === e.bands.length - 1 && !pull) this.loops.set(kind, made);
      });
    });
    if (this.busy) return;
    this.busy = true;
    const next = (): void => {
      const job = this.dead ? undefined : this.queue.shift();
      if (!job) return void (this.busy = false);
      job();
      setTimeout(next, 4);
    };
    setTimeout(next, 0);
  }

  /** Finish the queue at once. Only used to check the sound offline. */
  finish(): void {
    for (let job = this.queue.shift(); job; job = this.queue.shift()) job();
  }

  private walls(c: BaseAudioContext): AudioBuffer {
    const n = Math.round(c.sampleRate * 0.7), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let soft = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate;
        soft += (Math.random() * 2 - 1 - soft) * mix(0.5, 0.08, Math.min(1, t * 2.2));
        d[i] = t < 0.012 ? 0 : soft * Math.exp(-t * 7.5) * 0.5;
      }
      for (const [at, k] of [[0.021, 0.5], [0.034, 0.36], [0.052, 0.3], [0.083, 0.2]]) d[Math.round((at + ch * 0.0037) * c.sampleRate)] += k;
    }
    return b;
  }

  private rush(type: BiquadFilterType, f: number, q: number): { gain: GainNode; tone: BiquadFilterNode } {
    const c = this.ctx!, s = c.createBufferSource(), tone = c.createBiquadFilter(), gain = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = 0.9 + Math.random() * 0.2;
    tone.type = type;
    tone.frequency.value = f;
    tone.Q.value = q;
    gain.gain.value = 0;
    s.connect(tone).connect(gain).connect(this.master!);
    s.start(0, Math.random() * 0.9);
    return { gain, tone };
  }

  private burst(dst: AudioNode, o: { type: BiquadFilterType; from: number; to: number; len: number; level: number; q?: number; delay?: number }): void {
    const c = this.ctx!, t = c.currentTime + (o.delay ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = o.type;
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.from, t);
    f.frequency.exponentialRampToValueAtTime(o.to, t + o.len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    s.connect(f).connect(g).connect(dst);
    s.start(t, Math.random() * 0.8);
    s.stop(t + o.len + 0.03);
  }

  private knock(dst: AudioNode, from: number, to: number, len: number, level: number, delay = 0): void {
    const c = this.ctx!, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(dst);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /* ---------------- the player's car ---------------- */

  /** Door shut, starter motor, and the engine catches. */
  enter(type: CarType): void {
    if (!this.ctx || !this.master) return;
    this.door(0, 0);
    const t = ENGINES[UNDER_HOOD[type]], step = 0.105;
    for (let i = 0; i < 4; i++) {
      this.burst(this.master, { type: "bandpass", from: 520, to: 340, len: 0.09, level: 0.13, q: 2.5, delay: 0.24 + i * step });
      this.knock(this.master, 92, 58, 0.09, 0.09, 0.24 + i * step);
    }
    this.drop();
    this.own = null;
    this.starting = 0.66;
    this.ownType = type;
    // It flares as it fires up.
    this.flare = t.red * 0.36;
  }

  /** Engine off, door shut. */
  leave(): void {
    if (!this.ctx || !this.master) return;
    this.drop();
    this.knock(this.master, 70, 34, 0.28, 0.1);
    this.door(0, 0, 0.22);
    this.hornHeld(false);
  }

  private starting = 0;
  private ownType: CarType | null = null;
  private flare = 0;

  private door(d: number, pan: number, delay = 0): void {
    const out = this.place(d, pan, 1.2);
    if (!out) return;
    this.knock(out, 130, 62, 0.13, 0.32, delay);
    this.burst(out, { type: "lowpass", from: 900, to: 200, len: 0.12, level: 0.32, delay });
    this.burst(out, { type: "bandpass", from: 2600, to: 1900, len: 0.03, level: 0.1, q: 3, delay: delay + 0.015 });
  }

  private place(d: number, pan: number, level: number): GainNode | null {
    if (!this.ctx || !this.street) return null;
    const g = this.ctx.createGain(), p = this.ctx.createStereoPanner(), f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 900 + 11000 * Math.exp(-d / 38);
    g.gain.value = level;
    p.pan.value = clamp(pan, -1, 1);
    g.connect(f).connect(p).connect(this.street);
    return g;
  }

  /** Stop the player's engine loops. */
  private drop(): void {
    const c = this.ctx, o = this.own;
    this.ownType = null;
    this.starting = 0;
    if (!c) return;
    for (const q of [this.road, this.wind, this.grit, ...this.squeals]) q?.gain.gain.setTargetAtTime(0, c.currentTime, 0.06);
    this.whine?.gain.gain.setTargetAtTime(0, c.currentTime, 0.05);
    if (!o) return;
    o.gain.gain.setTargetAtTime(0, c.currentTime, 0.07);
    for (const t of o.tracks) t.src.stop(c.currentTime + 0.5);
    this.own = null;
  }

  private mount(type: CarType, maxSpeed: number): void {
    const c = this.ctx!, kind = UNDER_HOOD[type], set = this.loops.get(kind);
    if (!set) return;
    const e = ENGINES[kind], tone = c.createBiquadFilter(), gain = c.createGain(), air = c.createGain();
    tone.type = "lowpass";
    tone.frequency.value = 900;
    tone.Q.value = 0.6;
    gain.gain.value = 0;
    air.gain.value = 0.16;
    tone.connect(gain).connect(this.master!);
    gain.connect(air).connect(this.street!);
    const tracks = e.bands.flatMap((rpm, i) => [true, false].map((pull) => {
      const src = c.createBufferSource(), g = c.createGain();
      src.buffer = (pull ? set.pull : set.coast)[i];
      src.loop = true;
      src.playbackRate.value = e.idle / rpm;
      g.gain.value = 0;
      src.connect(g).connect(tone);
      src.start();
      return { src, gain: g, rpm, pull };
    }));
    this.own = { type, box: new Gearbox(e, maxSpeed), tracks, tone, gain };
    this.own.box.rpm = this.flare || e.idle;
    this.flare = 0;
  }

  /** Blend the loops either side of the engine speed. */
  private spinTo(tracks: readonly Track[], rpm: number, bend: number, weight: (t: Track) => number, t: number, lag: number): void {
    const bands = [...new Set(tracks.map((q) => q.rpm))];
    let i = bands.findIndex((b) => b > rpm);
    if (i < 0) i = bands.length;
    const lo = bands[Math.max(0, i - 1)], hi = bands[Math.min(bands.length - 1, i)];
    const k = hi === lo ? 0 : clamp(Math.log(rpm / lo) / Math.log(hi / lo), 0, 1);
    for (const q of tracks) {
      const share = q.rpm === lo ? Math.cos((k * Math.PI) / 2) : q.rpm === hi ? Math.sin((k * Math.PI) / 2) : 0;
      q.src.playbackRate.setTargetAtTime((rpm / q.rpm) * bend, t, lag);
      q.gain.gain.setTargetAtTime(share * weight(q), t, lag);
    }
  }

  /** Every step while driving. */
  drive(dt: number, s: DriveState): void {
    const c = this.ctx;
    if (!c || !this.master) return;
    if (this.ownType !== s.type) {
      this.drop();
      this.ownType = s.type;
    }
    const t = c.currentTime, v = Math.abs(s.speed), quick = clamp(v / 40, 0, 1.2);
    this.starting = Math.max(0, this.starting - dt);
    if (!this.own && this.starting <= 0) this.mount(s.type, s.maxSpeed);
    const o = this.own;
    if (o) {
      // Flat out at a steady speed is work, but not the bark of pulling away.
      const e = o.box.engine, gas = s.alive ? Math.max(0, s.pedal) * (1 - 0.42 * clamp((v / s.maxSpeed - 0.45) / 0.5, 0, 1)) : 0;
      o.box.update(dt, v, s.reverse ? gas * 0.6 : gas, s.spin ? 1 : 0);
      const { rpm, load } = o.box, r = clamp((rpm - e.idle) / (e.red - e.idle), 0, 1);
      // Cylinders never fire perfectly evenly; at idle it is easy to hear.
      const waver = 1 + (Math.sin(t * 7.3) + Math.sin(t * 11.9)) * 0.006 * (1 - r);
      this.spinTo(o.tracks, rpm * waver, 1, (q) => ((q as Track & { pull: boolean }).pull ? Math.sqrt(load) : Math.sqrt(1 - load) * 0.8), t, 0.025);
      o.tone.frequency.setTargetAtTime(700 + r * 3600 + load * (1800 + r * 6500), t, 0.04);
      o.gain.gain.setTargetAtTime(s.alive ? e.level * (0.17 + 0.17 * r + 0.2 * load) : 0, t, 0.05);
      if (o.box.changed) {
        this.knock(this.master, 105, 55, 0.07, 0.09);
        this.burst(this.master, { type: "bandpass", from: 1300, to: 700, len: 0.05, level: 0.05, q: 1.6 });
      }
      this.overrun(dt, o, load, r, s);
    }
    this.road?.gain.gain.setTargetAtTime(s.firm ? 0.2 * Math.pow(quick, 1.25) : 0.34 * Math.min(1, v / 12), t, 0.08);
    this.road?.tone.frequency.setTargetAtTime(s.firm ? 170 + quick * 760 : 210 + quick * 260, t, 0.08);
    this.wind?.gain.gain.setTargetAtTime(0.13 * quick * quick, t, 0.12);
    this.wind?.tone.frequency.setTargetAtTime(480 + quick * 900, t, 0.12);
    // Loose stones and grass under the arches.
    this.grit?.gain.gain.setTargetAtTime(s.firm ? 0 : 0.16 * Math.min(1, v / 14) * (0.55 + Math.random() * 0.9), t, 0.03);
    this.whine?.osc.frequency.setTargetAtTime(150 + v * 74, t, 0.04);
    this.whine?.gain.gain.setTargetAtTime(s.reverse ? 0.018 * Math.min(1, v / 2) : 0.004 * quick, t, 0.06);
    this.cry(dt, s.spin ? Math.max(s.squeal, 0.42) : s.squeal, v, t);
  }

  /** Off the throttle at high revs: a sports car spits and crackles. */
  private overrun(dt: number, o: NonNullable<CarSound["own"]>, load: number, r: number, s: DriveState): void {
    const rowdy = o.type === "sports" || o.type === "muscle" ? 1 : o.type === "pickup" ? 0.45 : 0;
    if (s.pedal > 0.6 && r > 0.42) this.lift = 0.75;
    else this.lift = Math.max(0, this.lift - dt);
    if (!rowdy || !this.master || load > 0.3 || this.lift <= 0 || r < 0.3 || (this.popT -= dt) > 0) return;
    this.popT = 0.05 + Math.random() * 0.13;
    const k = rowdy * (0.5 + Math.random() * 0.5) * (0.5 + r);
    this.burst(this.street!, { type: "lowpass", from: 2600, to: 500, len: 0.05 + Math.random() * 0.03, level: 0.3 * k });
    this.knock(this.street!, 170, 70, 0.05, 0.2 * k);
  }

  /** Tyres: two close, wandering whistles over a scrubbing roar. */
  private cry(dt: number, squeal: number, v: number, t: number): void {
    this.wail += dt * (5 + squeal * 9);
    const sway = Math.sin(this.wail) * 0.05 + Math.sin(this.wail * 2.7) * 0.03, pitch = 0.86 + squeal * 0.2 + Math.min(0.12, v / 260) + sway;
    const [a, b, c] = this.squeals;
    if (!a) return;
    a.tone.frequency.setTargetAtTime(940 * pitch, t, 0.03);
    b.tone.frequency.setTargetAtTime(1390 * pitch, t, 0.03);
    a.gain.gain.setTargetAtTime(squeal * squeal * 5, t, 0.05);
    b.gain.gain.setTargetAtTime(squeal * squeal * 3.4, t, 0.05);
    c.gain.gain.setTargetAtTime(squeal * 0.13, t, 0.05);
  }

  /* ---------------- horns ---------------- */

  private blow(type: CarType, dst: AudioNode, tune: number): { gain: GainNode; osc: OscillatorNode[] } {
    const c = this.ctx!, t = c.currentTime, g = c.createGain(), f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 4200;
    g.gain.value = 0;
    f.connect(g).connect(dst);
    const osc = HORNS[type].map((q, i) => {
      const o = c.createOscillator();
      if (this.wave) o.setPeriodicWave(this.wave);
      // The plate takes a moment to get up to pitch.
      o.frequency.setValueAtTime(q * tune * 0.965, t);
      o.frequency.setTargetAtTime(q * tune * (i ? 1.002 : 1), t, 0.018);
      o.connect(f);
      o.start(t);
      return o;
    });
    return { gain: g, osc };
  }

  /** The player's horn sounds for as long as the button is held. */
  hornHeld(on: boolean, type: CarType = "sedan"): void {
    const c = this.ctx;
    if (!c || !this.street) return;
    const t = c.currentTime;
    if (on && !this.horn) {
      const h = this.blow(type, this.street, 1);
      h.gain.gain.setTargetAtTime(0.24, t, 0.009);
      this.horn = { ...h, since: t };
    } else if (!on && this.horn) {
      // Even the quickest tap is a proper beep.
      const end = Math.max(t, this.horn.since + 0.16);
      this.horn.gain.gain.setTargetAtTime(0, end, 0.022);
      for (const o of this.horn.osc) o.stop(end + 0.25);
      this.horn = null;
    }
  }

  /** Somebody else leans on theirs. */
  honk(type: CarType, style: HonkStyle, x: number, z: number, at: Listener, seed: number): void {
    const c = this.ctx, d = Math.hypot(x - at.x, z - at.z), k = reach(d, 170);
    if (!c || k <= 0.002) return;
    const out = this.place(d, d > 0.5 ? (((x - at.x) * at.rx + (z - at.z) * at.rz) / d) * 0.85 : 0, 1);
    if (!out) return;
    const beeps: Array<[number, number]> = style === "tap" ? [[0, 0.13]] : style === "double" ? [[0, 0.12], [0.23, 0.2]] : style === "long" ? [[0, 0.75 + (seed % 5) * 0.12]] : [[0, 0.16], [0.26, 0.16], [0.52, 1.05]];
    const h = this.blow(type, out, 0.965 + (seed % 13) * 0.006), t = c.currentTime;
    for (const [from, len] of beeps) {
      h.gain.gain.setTargetAtTime(0.62 * k, t + from, 0.009);
      h.gain.gain.setTargetAtTime(0, t + from + len, 0.02);
    }
    const [from, len] = beeps[beeps.length - 1];
    for (const o of h.osc) o.stop(t + from + len + 0.2);
  }

  /** Somebody else stands on the brakes. */
  skid(x: number, z: number, at: Listener): void {
    const d = Math.hypot(x - at.x, z - at.z), k = reach(d, 110);
    if (k <= 0.004) return;
    const out = this.place(d, d > 0.5 ? (((x - at.x) * at.rx + (z - at.z) * at.rz) / d) * 0.85 : 0, k);
    if (!out) return;
    this.burst(out, { type: "bandpass", from: 1150, to: 780, len: 0.55, level: 7, q: 15 });
    this.burst(out, { type: "bandpass", from: 1560, to: 1080, len: 0.5, level: 4.5, q: 18 });
  }

  /* ---------------- traffic ---------------- */

  private voice(): Voice {
    const c = this.ctx!, tone = c.createBiquadFilter(), engine = c.createGain(), roadTone = c.createBiquadFilter(), road = c.createGain(), out = c.createGain(), pan = c.createStereoPanner(), hiss = c.createBufferSource();
    tone.type = "lowpass";
    roadTone.type = "bandpass";
    roadTone.Q.value = 0.45;
    hiss.buffer = this.noise;
    hiss.loop = true;
    hiss.playbackRate.value = 0.85 + Math.random() * 0.3;
    out.gain.value = road.gain.value = engine.gain.value = 0;
    tone.connect(engine).connect(out);
    hiss.connect(roadTone).connect(road).connect(out);
    out.connect(pan).connect(this.street!);
    hiss.start(0, Math.random() * 0.9);
    return { key: null, kind: "four", box: new Gearbox(ENGINES.four, 36), tracks: [], tone, engine, road, roadTone, out, pan, last: 0, pull: 0, hidden: 0, leaving: 0 };
  }

  private assign(v: Voice, p: Passing): void {
    const c = this.ctx!, kind = UNDER_HOOD[p.type], set = this.loops.get(kind);
    if (!set) return;
    for (const t of v.tracks) t.src.stop();
    const e = ENGINES[kind];
    v.key = p.key;
    v.kind = kind;
    v.last = p.speed;
    v.pull = 0.3;
    v.leaving = 0;
    v.box = new Gearbox(e, 32);
    // Traffic never revs hard, so the lower loops are enough.
    v.tracks = e.bands.slice(0, 3).map((rpm, i) => {
      const src = c.createBufferSource(), gain = c.createGain();
      src.buffer = set.pull[i];
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain).connect(v.tone);
      src.start(0, Math.random() * set.pull[i].duration);
      return { src, gain, rpm };
    });
  }

  /** The nearest cars, each placed, shaded by distance and bent in pitch as it goes by. */
  traffic(dt: number, cars: readonly Passing[], at: Listener, hidden: (x: number, z: number) => boolean): void {
    const c = this.ctx;
    if (!c || !this.street) return;
    while (this.voices.length < VOICES) this.voices.push(this.voice());
    const t = c.currentTime;
    this.pickT -= dt;
    if (this.pickT <= 0) {
      this.pickT = 0.18;
      // Whoever already has a voice keeps it unless somebody is clearly closer.
      const near = cars.map((p) => ({ p, d: Math.hypot(p.x - at.x, p.z - at.z) * (this.voices.some((v) => v.key === p.key) ? 0.82 : 1) })).filter((q) => q.d < EARSHOT).sort((a, b) => a.d - b.d).slice(0, VOICES).map((q) => q.p);
      for (const v of this.voices) if (v.key && !near.some((p) => p.key === v.key) && v.leaving <= 0) v.leaving = 0.35;
      for (const p of near) {
        if (this.voices.some((v) => v.key === p.key)) continue;
        const free = this.voices.find((v) => !v.key);
        if (free) this.assign(free, p);
      }
    }
    this.turn = (this.turn + 1) % VOICES;
    this.voices.forEach((v, i) => {
      if (!v.key) return;
      const p = cars.find((q) => q.key === v.key);
      if (v.leaving > 0 || !p) {
        if (v.leaving <= 0) v.leaving = 0.35;
        v.out.gain.setTargetAtTime(0, t, 0.09);
        if ((v.leaving -= dt) > 0) return;
        for (const q of v.tracks) q.src.stop();
        v.tracks = [];
        v.key = null;
        v.leaving = 0;
        return;
      }
      const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz), n = Math.max(d, 0.5);
      // Pressing on when it gains speed, a light foot when cruising, none when slowing.
      const gain = dt > 0 ? (p.speed - v.last) / dt : 0;
      v.last = p.speed;
      v.pull += (clamp(p.speed > 0.4 ? 0.26 + gain * 0.22 : 0, 0, 0.85) - v.pull) * (1 - Math.exp(-dt * 6));
      v.box.update(dt, p.speed, v.pull);
      if (i === this.turn) v.hidden += ((hidden(p.x, p.z) ? 1 : 0) - v.hidden) * 0.6;
      const away = (dx * (p.vx - at.vx) + dz * (p.vz - at.vz)) / n, bend = 343 / (343 + clamp(away, -60, 60));
      const e = v.box.engine, r = clamp((v.box.rpm - e.idle) / (e.red - e.idle), 0, 1), fast = clamp(p.speed / 22, 0, 1.2);
      this.spinTo(v.tracks, v.box.rpm, bend, () => 1, t, 0.05);
      v.tone.frequency.setTargetAtTime((420 + v.box.load * 1900 + r * 2200 + 2600 * Math.exp(-d / 14)) * mix(1, 0.34, v.hidden), t, 0.08);
      v.engine.gain.setTargetAtTime(e.level * (0.62 + r * 0.7 + v.box.load * 0.75), t, 0.07);
      v.road.gain.setTargetAtTime(0.75 * Math.pow(fast, 1.4), t, 0.08);
      v.roadTone.frequency.setTargetAtTime((380 + fast * 620) * bend * mix(1, 0.5, v.hidden), t, 0.08);
      v.out.gain.setTargetAtTime(1.15 * reach(d, EARSHOT) * mix(1, 0.5, v.hidden), t, 0.06);
      v.pan.pan.setTargetAtTime(d > 1 ? clamp(((dx * at.rx + dz * at.rz) / n) * 0.85 * Math.min(1, d / 5), -1, 1) : 0, t, 0.05);
    });
  }

  /** How many cars can be heard right now, for testing. */
  get heard(): number {
    return this.voices.filter((v) => v.key !== null).length;
  }

  /** Silence while the game is paused, and back again. */
  mute(on: boolean): void {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.05);
    if (on) this.hornHeld(false);
  }

  /** The player's own car goes quiet at once, as when it blows up. */
  cut(): void {
    this.drop();
    this.hornHeld(false);
  }

  dispose(): void {
    this.dead = true;
    this.queue = [];
  }
}

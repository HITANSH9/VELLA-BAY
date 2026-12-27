import * as THREE from "three";
import { BoundsTracker } from "./culling";

const TRACER_CAP = 72;
/** Tracers are streaks: this fast (m/s), this long (m). */
const TRACER_SPEED = 260;
const TRACER_LEN = 9;
const HOLES = 180;
const CASINGS = 56;

/**
 * Lightweight GPU-friendly effects: impact sparks, tyre/engine smoke and
 * skid marks that wear away, plus gunfire: tracers, bullet holes, spent casings,
 * flames and one shared flash light. Everything uses fixed-size ring buffers,
 * so heavy crashes and firefights never allocate during play.
 */

const PARTICLE_VERT = /* glsl */ `
  uniform float uScale;
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    vSeed = fract(float(gl_VertexID) * 0.6180339);
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // aSize is in metres.
    gl_PointSize = clamp(aSize * uScale / max(0.6, -mv.z), 0.0, 420.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float a = smoothstep(0.5, 0.16, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Billowing smoke: no two puffs alike, torn edges, lit from the sunny side. */
const SMOKE_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  varying float vSeed;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
  float puff(vec2 p) { return n(p) * 0.55 + n(p * 2.1 + 7.0) * 0.3 + n(p * 4.3 + 3.0) * 0.15; }
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float t = vSeed * 6.2832;
    vec2 q = mat2(cos(t), sin(t), -sin(t), cos(t)) * c * 4.2 + vSeed * 53.0;
    float d = length(c) + (puff(q) - 0.5) * 0.34, body = smoothstep(0.42, 0.06, d);
    float a = body * smoothstep(0.5, 0.36, length(c)) * vAlpha * 0.8;
    if (a < 0.006) discard;
    float lit = clamp(0.5 + (puff(q) - puff(q + vec2(0.25, 0.4))) * 1.6 - c.y * 0.7, 0.0, 1.0);
    gl_FragColor = vec4(vColor * mix(0.5, 1.0, lit), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SKID_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSide;
  attribute float aBorn;
  uniform float uNow;
  uniform float uHold;
  uniform float uFade;
  varying float vAlpha;
  varying float vSide;
  varying vec2 vAt;
  varying float vFar;
  void main() {
    float left = 1.0 - smoothstep(uHold, uHold + uFade, uNow - aBorn);
    vAlpha = aAlpha * left;
    vSide = aSide;
    vAt = position.xz;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFar = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

/** Rubber: soft edges, faint tread ribs and a grain where the asphalt shows through. */
const SKID_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vSide;
  varying vec2 vAt;
  varying float vFar;
  void main() {
    float edge = 1.0 - smoothstep(0.62, 1.0, abs(vSide));
    float near = 1.0 - smoothstep(14.0, 45.0, vFar);
    float ribs = 1.0 - 0.22 * near * smoothstep(0.55, 0.95, sin(vSide * 11.0) * 0.5 + 0.5);
    vec2 cell = floor(vAt * 26.0);
    float grain = 1.0 - 0.3 * near * fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    float a = vAlpha * edge * ribs * grain;
    if (a < 0.004) discard;
    gl_FragColor = vec4(0.012, 0.012, 0.014, a);
  }
`;

interface BatchOptions {
  additive: boolean;
  gravity: number;
  grow: number;
  drag: number;
  fadeIn: boolean;
  smoky?: boolean;
}

class ParticleBatch {
  readonly points: THREE.Points;
  private readonly cap: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly baseSize: Float32Array;
  private readonly alpha: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly color: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly opts: BatchOptions;
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(0, -1000, 0), 0);
  private readonly bounds = new BoundsTracker();
  private head = 0;
  private dirty = false;

  constructor(cap: number, opts: BatchOptions) {
    this.cap = cap;
    this.opts = opts;
    this.pos = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.baseSize = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.alpha0 = new Float32Array(cap);
    this.color = new Float32Array(cap * 3);
    for (let i = 0; i < cap; i++) this.pos[i * 3 + 1] = -1000;

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aColor", new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 700 } },
      vertexShader: PARTICLE_VERT,
      fragmentShader: opts.smoky ? SMOKE_FRAG : PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.geo.boundingSphere = this.sphere;
    this.points.renderOrder = opts.additive ? 20 : 19;
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ): void {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.size[i] = this.opts.fadeIn ? size * 0.4 : size;
    this.alpha0[i] = alpha;
    this.alpha[i] = this.opts.fadeIn ? 0 : alpha;
    this.color[i * 3] = r;
    this.color[i * 3 + 1] = g;
    this.color[i * 3 + 2] = b;
    this.dirty = true;
  }

  update(dt: number): void {
    let any = false;
    this.bounds.clear();
    const { gravity, grow, drag, fadeIn } = this.opts;
    const damp = Math.max(0, 1 - drag * dt);
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      this.vel[i * 3 + 1] += gravity * dt;
      this.vel[i * 3] *= damp;
      this.vel[i * 3 + 1] *= damp;
      this.vel[i * 3 + 2] *= damp;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      const age = 1 - t;
      this.alpha[i] = fadeIn ? this.alpha0[i] * Math.min(1, age * 6) * t : this.alpha0[i] * t * t;
      this.size[i] = this.baseSize[i] * (1 + age * grow);
      this.bounds.add(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    }
    this.bounds.sphere(this.sphere, 3);
    if (any || this.dirty) {
      (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      this.dirty = false;
    }
  }

  dispose(): void {
    this.geo.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

const SKID_CAP = 9000; // quads, roughly three kilometres of rubber
const SKID_HOLD = 20; // seconds a mark stays fully dark
const SKID_FADE = 20; // seconds it then takes to wear away
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

/** One end of a tyre mark: [left x, left z, right x, right z, height, darkness]. */
export type SkidEnd = readonly [number, number, number, number, number, number];

export class EffectsSystem {
  readonly group = new THREE.Group();
  private readonly sparks: ParticleBatch;
  private readonly smoke: ParticleBatch;
  private readonly skidGeo: THREE.BufferGeometry;
  private readonly skidPos: Float32Array;
  private readonly skidAlpha: Float32Array;
  private readonly skidSide: Float32Array;
  private readonly skidBorn: Float32Array;
  private readonly skidMesh: THREE.Mesh;
  private readonly skidNow = { value: 0 };
  private skidLast = -Infinity;
  private readonly skidSphere = new THREE.Sphere(new THREE.Vector3(0, -1000, 0), 0);
  private readonly skidBox = new THREE.Box3();
  private skidDirty = false;
  private skidHead = 0;
  private readonly tracerPos: Float32Array;
  private readonly tracerCol: Float32Array;
  /** Per tracer: origin, unit direction, length, distance flown (-1 = idle). */
  private readonly tracer: Float32Array;
  private readonly tracerGeo: THREE.BufferGeometry;
  private tracerHead = 0;
  private readonly tracerSphere = new THREE.Sphere(new THREE.Vector3(0, -1000, 0), 0);
  private readonly tracerBounds = new BoundsTracker();
  private readonly fire: ParticleBatch;
  private readonly holes: THREE.InstancedMesh;
  private holeHead = 0;
  private readonly holeSphere = new THREE.Sphere(new THREE.Vector3(0, -1000, 0), 0);
  private readonly holeBox = new THREE.Box3();
  private readonly casings: THREE.InstancedMesh;
  private readonly brass: Array<{ p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; floor: number; life: number }> = [];
  private casingHead = 0;
  private readonly casingSphere = new THREE.Sphere(new THREE.Vector3(0, -1000, 0), 0);
  private readonly casingBounds = new BoundsTracker();
  private readonly light = new THREE.PointLight(0xffb060, 0, 22, 1.6);
  private lightFade = 20;

  constructor(scene: THREE.Scene) {
    this.group.name = "effects";
    scene.add(this.group);

    this.sparks = new ParticleBatch(600, { additive: true, gravity: -12, grow: 0.2, drag: 0.8, fadeIn: false });
    this.smoke = new ParticleBatch(520, { additive: false, gravity: 0.9, grow: 2.6, drag: 1.6, fadeIn: true, smoky: true });
    this.fire = new ParticleBatch(320, { additive: true, gravity: 2.4, grow: 0.7, drag: 1.4, fadeIn: false });
    this.group.add(this.sparks.points, this.smoke.points, this.fire.points, this.light);

    // Bullet holes: a dark pit with a chipped rim.
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d") as CanvasRenderingContext2D, ring = g.createRadialGradient(16, 16, 1, 16, 16, 15);
    ring.addColorStop(0, "#fff");
    ring.addColorStop(0.34, "#eee");
    ring.addColorStop(0.5, "#555");
    ring.addColorStop(1, "#000");
    g.fillStyle = ring;
    g.fillRect(0, 0, 32, 32);
    this.holes = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x0b0a09, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      HOLES,
    );
    this.casings = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.026, 6), new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.3, metalness: 0.85 }), CASINGS);
    for (const m of [this.holes, this.casings]) {
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
    this.holes.boundingSphere = this.holeSphere;
    this.casings.boundingSphere = this.casingSphere;
    this.holes.renderOrder = 4;
    for (let i = 0; i < CASINGS; i++) this.brass.push({ p: new THREE.Vector3(0, -1000, 0), v: new THREE.Vector3(), q: new THREE.Quaternion(), spin: new THREE.Vector3(), floor: 0, life: 0 });

    this.skidPos = new Float32Array(SKID_CAP * 6 * 3);
    this.skidAlpha = new Float32Array(SKID_CAP * 6);
    this.skidSide = new Float32Array(SKID_CAP * 6);
    this.skidBorn = new Float32Array(SKID_CAP * 6);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute("position", new THREE.BufferAttribute(this.skidPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.skidGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.skidAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.skidGeo.setAttribute("aSide", new THREE.BufferAttribute(this.skidSide, 1).setUsage(THREE.DynamicDrawUsage));
    this.skidGeo.setAttribute("aBorn", new THREE.BufferAttribute(this.skidBorn, 1).setUsage(THREE.DynamicDrawUsage));
    const skidMat = new THREE.ShaderMaterial({
      uniforms: { uNow: this.skidNow, uHold: { value: SKID_HOLD }, uFade: { value: SKID_FADE } },
      vertexShader: SKID_VERT,
      fragmentShader: SKID_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeo, skidMat);
    this.skidGeo.boundingSphere = this.skidSphere;
    this.skidMesh.renderOrder = 5;
    this.skidMesh.visible = false;
    this.group.add(this.skidMesh);

    // Bullet trails: additive line segments whose colour fades out.
    this.tracerPos = new Float32Array(TRACER_CAP * 6);
    this.tracerCol = new Float32Array(TRACER_CAP * 6);
    this.tracer = new Float32Array(TRACER_CAP * 8).fill(-1);
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerGeo.setAttribute("position", new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setAttribute("color", new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    const trail = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    trail.renderOrder = 15;
    this.tracerGeo.boundingSphere = this.tracerSphere;
    this.group.add(trail);
  }

  /** A bullet streaking from muzzle to impact. */
  emitTracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    if (len < 0.6) return;
    const i = this.tracerHead;
    this.tracerHead = (i + 1) % TRACER_CAP;
    this.tracer.set([ax, ay, az, dx / len, dy / len, dz / len, len, 0], i * 8);
  }

  /** Muzzle flash: a hot core, a jet along the barrel, a wisp of smoke and a flicker of light. */
  emitFlash(x: number, y: number, z: number, size: number, dx = 0, dy = 0, dz = 0): void {
    this.fire.emit(x, y, z, 0, 0, 0, 0.05, size, 1, 0.86, 0.6, 1);
    for (let k = 1; k < 5; k++) {
      const f = k * size * 0.24;
      this.fire.emit(x + dx * f, y + dy * f, z + dz * f, dx * 3, dy * 3, dz * 3, 0.04 + Math.random() * 0.025, size * (0.72 - k * 0.13), 1, 0.66, 0.3, 0.9);
    }
    this.smoke.emit(x + dx * 0.2, y + dy * 0.2, z + dz * 0.2, dx * 1.6, 0.35, dz * 1.6, 0.4 + Math.random() * 0.3, size * 0.34, 0.75, 0.74, 0.72, 0.16);
    this.flare(x, y + 0.1, z, 9 + size * 16, 11, 26);
  }

  private flare(x: number, y: number, z: number, power: number, reach: number, fade: number): void {
    if (power < this.light.intensity) return;
    this.light.position.set(x, y, z);
    this.light.intensity = power;
    this.light.distance = reach;
    this.lightFade = fade;
  }

  /** Bullet meets a hard surface: dust or sparks along the normal and, on masonry, a hole. */
  emitImpact(x: number, y: number, z: number, nx: number, ny: number, nz: number, metal: boolean, hole: boolean): void {
    const jet = (s: number): number => (Math.random() - 0.5) * s;
    for (let k = 0; k < (metal ? 7 : 3); k++) {
      const v = 2 + Math.random() * 5;
      this.sparks.emit(x, y, z, nx * v + jet(3.4), ny * v + 1 + jet(3), nz * v + jet(3.4), 0.12 + Math.random() * 0.2, 0.035 + Math.random() * 0.035, 1, 0.7, 0.35, 1);
    }
    if (!metal) for (let k = 0; k < 3; k++) {
      const v = 0.8 + Math.random() * 1.4, t = 0.52 + Math.random() * 0.14;
      this.smoke.emit(x, y, z, nx * v + jet(0.7), ny * v + jet(0.7), nz * v + jet(0.7), 0.35 + Math.random() * 0.35, 0.13 + Math.random() * 0.1, t, t * 0.96, t * 0.88, 0.5);
    }
    if (!hole) return;
    const i = this.holeHead;
    this.holeHead = (i + 1) % HOLES;
    _p.set(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012);
    _q.setFromUnitVectors(_z, _n.set(nx, ny, nz));
    this.holes.setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(0.09 + Math.random() * 0.05)));
    this.holes.count = Math.max(this.holes.count, i + 1);
    this.holes.instanceMatrix.needsUpdate = true;
    this.holeBox.expandByPoint(_p);
    this.holeBox.getBoundingSphere(this.holeSphere);
    this.holeSphere.radius += 0.3;
  }

  /** Someone is hit: a short, dark puff that carries on with the bullet. */
  emitWound(x: number, y: number, z: number, dx: number, dy: number, dz: number, strong: boolean): void {
    for (let k = 0; k < (strong ? 7 : 4); k++) {
      const v = 0.6 + Math.random() * 2.2, t = 0.24 + Math.random() * 0.14;
      this.smoke.emit(x, y, z, dx * v + (Math.random() - 0.5) * 1.3, dy * v + (Math.random() - 0.3) * 1.1, dz * v + (Math.random() - 0.5) * 1.3, 0.22 + Math.random() * 0.24, 0.07 + Math.random() * 0.08, t, t * 0.13, t * 0.1, 0.72);
    }
  }

  /** A spent case thrown out to the right of the gun. */
  emitCasing(x: number, y: number, z: number, rx: number, rz: number, floor: number): void {
    const b = this.brass[this.casingHead];
    this.casingHead = (this.casingHead + 1) % CASINGS;
    const v = 1.5 + Math.random() * 0.9;
    b.p.set(x, y, z);
    b.v.set(rx * v + (Math.random() - 0.5) * 0.5, 1.6 + Math.random() * 0.8, rz * v + (Math.random() - 0.5) * 0.5);
    b.spin.set(Math.random() * 24 - 12, Math.random() * 24 - 12, Math.random() * 24 - 12);
    b.floor = floor + 0.008;
    b.life = 7;
  }

  /** Flames licking off a burning car. */
  emitFire(x: number, y: number, z: number, spread: number): void {
    for (let k = 0; k < 3; k++) {
      const h = Math.random();
      this.fire.emit(x + (Math.random() - 0.5) * spread, y + Math.random() * 0.25, z + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 0.6, 1.1 + Math.random() * 1.6, (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.35, 0.34 + Math.random() * 0.34, 1, 0.42 + h * 0.28, 0.1 + h * 0.08, 0.75);
    }
    if (Math.random() < 0.6) this.emitSmoke(x, y + 0.5, z, 1, true, spread);
    this.flare(x, y + 0.6, z, 10 + Math.random() * 6, 12, 6);
  }

  emitExplosion(x: number, y: number, z: number): void {
    const ball = (): [number, number, number] => {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 1.2 - 0.2, r = Math.sqrt(Math.max(0, 1 - u * u));
      return [Math.cos(a) * r, u, Math.sin(a) * r];
    };
    this.fire.emit(x, y + 0.8, z, 0, 0, 0, 0.16, 9, 1, 0.86, 0.6, 1);
    for (let k = 0; k < 46; k++) {
      const [a, b, c] = ball(), v = 2 + Math.random() * 7, h = Math.random();
      this.fire.emit(x + a * 0.6, y + 0.6 + b * 0.5, z + c * 0.6, a * v, b * v + 1.5, c * v, 0.35 + Math.random() * 0.55, 1.1 + Math.random() * 1.7, 1, 0.38 + h * 0.34, 0.08 + h * 0.14, 0.85);
    }
    for (let k = 0; k < 60; k++) {
      const [a, b, c] = ball(), v = 6 + Math.random() * 14;
      this.sparks.emit(x, y + 0.7, z, a * v, Math.abs(b) * v + 3, c * v, 0.5 + Math.random() * 0.8, 0.07 + Math.random() * 0.09, 1, 0.62, 0.25, 1);
    }
    for (let k = 0; k < 40; k++) {
      const [a, b, c] = ball(), v = 1 + Math.random() * 4.5, t = 0.07 + Math.random() * 0.09;
      this.smoke.emit(x + a, y + 0.8 + b * 0.8, z + c, a * v, 1.4 + Math.random() * 2.6, c * v, 1.4 + Math.random() * 1.8, 1 + Math.random() * 0.9, t, t, t, 0.62);
    }
    this.light.intensity = 0;
    this.flare(x, y + 2, z, 240, 45, 7);
  }

  emitSparks(x: number, y: number, z: number, dirX: number, dirZ: number, count: number): void {
    const n = Math.min(60, Math.round(count));
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - 0.5) * 1.6;
      const sx = dirX * Math.cos(spread) - dirZ * Math.sin(spread);
      const sz = dirX * Math.sin(spread) + dirZ * Math.cos(spread);
      const sp = 3 + Math.random() * 9;
      const warm = Math.random();
      this.sparks.emit(
        x + (Math.random() - 0.5) * 0.4,
        y + Math.random() * 0.4,
        z + (Math.random() - 0.5) * 0.4,
        sx * sp,
        2 + Math.random() * 6,
        sz * sp,
        0.25 + Math.random() * 0.45,
        0.09 + Math.random() * 0.1,
        1.0,
        0.55 + warm * 0.35,
        0.15 + warm * 0.2,
        1.0,
      );
    }
  }

  emitSmoke(x: number, y: number, z: number, count: number, dark: boolean, spread = 0.5): void {
    const n = Math.min(24, Math.round(count));
    for (let i = 0; i < n; i++) {
      const shade = dark ? 0.16 + Math.random() * 0.08 : 0.5 + Math.random() * 0.12;
      this.smoke.emit(
        x + (Math.random() - 0.5) * spread,
        y + Math.random() * 0.25,
        z + (Math.random() - 0.5) * spread,
        (Math.random() - 0.5) * 0.9,
        0.5 + Math.random() * 0.9,
        (Math.random() - 0.5) * 0.9,
        dark ? 1.3 + Math.random() * 1.1 : 0.7 + Math.random() * 0.6,
        dark ? 0.6 + Math.random() * 0.4 : 0.45 + Math.random() * 0.3,
        shade,
        shade,
        shade * (dark ? 1.0 : 0.96),
        dark ? 0.5 : 0.42,
      );
    }
  }

  /** Thin tobacco smoke: a thread off the tip, or a breath of it blown out. */
  emitWisp(x: number, y: number, z: number, dx: number, dy: number, dz: number, breath: boolean): void {
    const j = (k: number): number => (Math.random() - 0.5) * k;
    if (breath) this.smoke.emit(x, y, z, dx * 0.85 + j(0.22), dy * 0.85 + 0.12 + j(0.14), dz * 0.85 + j(0.22), 1 + Math.random() * 0.8, 0.075 + Math.random() * 0.05, 0.86, 0.87, 0.88, 0.2);
    else this.smoke.emit(x, y, z, j(0.07), 0.26 + Math.random() * 0.1, j(0.07), 0.9 + Math.random() * 0.6, 0.022 + Math.random() * 0.014, 0.8, 0.82, 0.85, 0.24);
  }

  /**
   * Lay one stretch of rubber. Each end is [left x, left z, right x, right z, height, darkness],
   * so stretches that share an end join without gaps.
   */
  addSkid(a: SkidEnd, b: SkidEnd): void {
    const base = this.skidHead * 6;
    this.skidHead = (this.skidHead + 1) % SKID_CAP;
    this.skidLast = this.skidNow.value;
    const put = (k: number, e: SkidEnd, right: boolean): void => {
      const i = base + k;
      this.skidPos[i * 3] = e[right ? 2 : 0];
      this.skidPos[i * 3 + 1] = e[4];
      this.skidPos[i * 3 + 2] = e[right ? 3 : 1];
      this.skidBox.expandByPoint(_p.set(this.skidPos[i * 3], this.skidPos[i * 3 + 1], this.skidPos[i * 3 + 2]));
      this.skidDirty = true;
      this.skidAlpha[i] = e[5];
      this.skidSide[i] = right ? 1 : -1;
      this.skidBorn[i] = this.skidLast;
    };
    put(0, a, false);
    put(1, a, true);
    put(2, b, true);
    put(3, a, false);
    put(4, b, true);
    put(5, b, false);
    for (const [name, size] of [["position", 3], ["aAlpha", 1], ["aSide", 1], ["aBorn", 1]] as const) {
      const attr = this.skidGeo.attributes[name] as THREE.BufferAttribute;
      attr.addUpdateRange(base * size, 6 * size);
      attr.needsUpdate = true;
    }
  }

  /** Pixels covered by one metre at one metre distance. */
  setScale(px: number): void {
    for (const b of [this.sparks, this.smoke, this.fire]) (b.points.material as THREE.ShaderMaterial).uniforms.uScale.value = px;
  }

  update(dt: number): void {
    this.sparks.update(dt);
    this.smoke.update(dt);
    this.fire.update(dt);
    this.skidNow.value += dt;
    this.skidMesh.visible = this.skidNow.value - this.skidLast < SKID_HOLD + SKID_FADE;
    if (this.skidDirty) {
      this.skidBox.getBoundingSphere(this.skidSphere);
      this.skidSphere.radius += 0.5;
      this.skidDirty = false;
    }
    this.light.intensity = this.light.intensity < 0.05 ? 0 : this.light.intensity * Math.exp(-this.lightFade * dt);

    let live = false;
    this.tracerBounds.clear();
    for (let i = 0; i < TRACER_CAP; i++) {
      const o = i * 8, t = this.tracer, len = t[o + 6];
      if (t[o + 7] < 0) continue;
      live = true;
      const head = Math.min(len, t[o + 7] + 1.5), tail = Math.min(len, Math.max(0, t[o + 7] - TRACER_LEN));
      for (let k = 0; k < 3; k++) {
        this.tracerPos[i * 6 + k] = t[o + k] + t[o + 3 + k] * tail;
        this.tracerPos[i * 6 + 3 + k] = t[o + k] + t[o + 3 + k] * head;
      }
      this.tracerBounds.add(this.tracerPos[i * 6], this.tracerPos[i * 6 + 1], this.tracerPos[i * 6 + 2]);
      this.tracerBounds.add(this.tracerPos[i * 6 + 3], this.tracerPos[i * 6 + 4], this.tracerPos[i * 6 + 5]);
      this.tracerCol.set([0.35, 0.2, 0.08, 1.5, 1.15, 0.7], i * 6);
      t[o + 7] += TRACER_SPEED * dt;
      if (tail >= len) {
        t[o + 7] = -1;
        this.tracerCol.fill(0, i * 6, i * 6 + 6);
      }
    }
    if (live) {
      (this.tracerGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.tracerGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
      this.tracerBounds.sphere(this.tracerSphere, 1);
    } else this.tracerSphere.radius = 0;
    this.tumble(dt);
  }

  private tumble(dt: number): void {
    let n = 0;
    this.casingBounds.clear();
    for (const b of this.brass) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.v.lengthSq() > 0) {
        b.v.y -= 12 * dt;
        b.p.addScaledVector(b.v, dt);
        b.q.multiply(_q.setFromEuler(_e.set(b.spin.x * dt, b.spin.y * dt, b.spin.z * dt)));
        if (b.p.y < b.floor) {
          b.p.y = b.floor;
          if (b.v.y > -1) {
            b.v.set(0, 0, 0);
            b.q.setFromEuler(_e.set(Math.PI / 2, 0, b.spin.x));
          } else {
            b.v.set(b.v.x * 0.5, -b.v.y * 0.34, b.v.z * 0.5);
            b.spin.multiplyScalar(0.5);
          }
        }
      }
      this.casings.setMatrixAt(n++, _m.compose(b.p, b.q, _s.setScalar(1.35 * Math.min(1, b.life))));
      this.casingBounds.addPoint(b.p);
    }
    this.casingBounds.sphere(this.casingSphere, 0.4);
    if (n === 0 && this.casings.count === 0) return;
    this.casings.count = n;
    this.casings.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.sparks.dispose();
    this.smoke.dispose();
    this.fire.dispose();
    this.skidGeo.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.tracerGeo.dispose();
    this.group.parent?.remove(this.group);
  }
}

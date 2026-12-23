import * as THREE from "three";

const TRACER_CAP = 28;

/**
 * Lightweight GPU-friendly effects: impact sparks, tyre/engine smoke and
 * persistent skid marks. Everything lives in three draw calls with fixed-size
 * ring buffers, so heavy crashes never allocate during play.
 */

const PARTICLE_VERT = /* glsl */ `
  uniform float uScale;
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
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

const SKID_VERT = /* glsl */ `
  attribute float aAlpha;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKID_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.01) discard;
    gl_FragColor = vec4(0.05, 0.05, 0.06, vAlpha);
  }
`;

interface BatchOptions {
  additive: boolean;
  gravity: number;
  grow: number;
  drag: number;
  fadeIn: boolean;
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
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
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
    }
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

const SKID_CAP = 1400; // quads

export class EffectsSystem {
  readonly group = new THREE.Group();
  private readonly sparks: ParticleBatch;
  private readonly smoke: ParticleBatch;
  private readonly skidGeo: THREE.BufferGeometry;
  private readonly skidPos: Float32Array;
  private readonly skidAlpha: Float32Array;
  private readonly skidMesh: THREE.Mesh;
  private skidHead = 0;
  private readonly tracerPos: Float32Array;
  private readonly tracerCol: Float32Array;
  private readonly tracerLife: Float32Array;
  private readonly tracerGeo: THREE.BufferGeometry;
  private tracerHead = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = "effects";
    scene.add(this.group);

    this.sparks = new ParticleBatch(600, { additive: true, gravity: -12, grow: 0.2, drag: 0.8, fadeIn: false });
    this.smoke = new ParticleBatch(520, { additive: false, gravity: 0.9, grow: 2.6, drag: 1.6, fadeIn: true });
    this.group.add(this.sparks.points, this.smoke.points);

    this.skidPos = new Float32Array(SKID_CAP * 6 * 3);
    this.skidAlpha = new Float32Array(SKID_CAP * 6);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute("position", new THREE.BufferAttribute(this.skidPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.skidGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.skidAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    const skidMat = new THREE.ShaderMaterial({
      vertexShader: SKID_VERT,
      fragmentShader: SKID_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeo, skidMat);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 5;
    this.group.add(this.skidMesh);

    // Bullet trails: additive line segments whose colour fades out.
    this.tracerPos = new Float32Array(TRACER_CAP * 6);
    this.tracerCol = new Float32Array(TRACER_CAP * 6);
    this.tracerLife = new Float32Array(TRACER_CAP);
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerGeo.setAttribute("position", new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setAttribute("color", new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    const trail = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    trail.frustumCulled = false;
    trail.renderOrder = 15;
    this.group.add(trail);
  }

  /** A bullet trail from muzzle to impact. */
  emitTracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const i = this.tracerHead;
    this.tracerHead = (i + 1) % TRACER_CAP;
    this.tracerPos.set([ax, ay, az, bx, by, bz], i * 6);
    this.tracerLife[i] = 0.085;
    this.tracerCol.set([1, 0.82, 0.5, 1, 0.55, 0.26], i * 6);
  }

  /** Short muzzle flash: a hot cluster at the end of the barrel. */
  emitFlash(x: number, y: number, z: number, size: number): void {
    for (let k = 0; k < 3; k++) {
      this.sparks.emit(x + (Math.random() - 0.5) * 0.1, y, z + (Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 1.2, Math.random() * 0.8, (Math.random() - 0.5) * 1.2, 0.055 + k * 0.015, size * (1 - k * 0.25), 1, 0.78, 0.42, 1);
    }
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
      const shade = dark ? 0.16 + Math.random() * 0.08 : 0.8 + Math.random() * 0.14;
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

  /** Lay a quad of rubber from (x0,z0) to (x1,z1). */
  addSkid(x0: number, z0: number, x1: number, z1: number, y: number, width: number, alpha: number): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const nx = (-dz / len) * width * 0.5;
    const nz = (dx / len) * width * 0.5;
    const q = this.skidHead;
    this.skidHead = (this.skidHead + 1) % SKID_CAP;
    const base = q * 6;
    const verts = [
      [x0 + nx, z0 + nz],
      [x0 - nx, z0 - nz],
      [x1 - nx, z1 - nz],
      [x0 + nx, z0 + nz],
      [x1 - nx, z1 - nz],
      [x1 + nx, z1 + nz],
    ];
    for (let i = 0; i < 6; i++) {
      this.skidPos[(base + i) * 3] = verts[i][0];
      this.skidPos[(base + i) * 3 + 1] = y;
      this.skidPos[(base + i) * 3 + 2] = verts[i][1];
      this.skidAlpha[base + i] = alpha;
    }
    (this.skidGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.skidGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Pixels covered by one metre at one metre distance. */
  setScale(px: number): void {
    for (const b of [this.sparks, this.smoke]) (b.points.material as THREE.ShaderMaterial).uniforms.uScale.value = px;
  }

  update(dt: number): void {
    this.sparks.update(dt);
    this.smoke.update(dt);
    let live = false;
    for (let i = 0; i < TRACER_CAP; i++) {
      if (this.tracerLife[i] <= 0) continue;
      live = true;
      this.tracerLife[i] -= dt;
      const k = Math.max(0, this.tracerLife[i] / 0.085);
      this.tracerCol[i * 6] = 1 * k;
      this.tracerCol[i * 6 + 1] = 0.82 * k;
      this.tracerCol[i * 6 + 2] = 0.5 * k;
      this.tracerCol[i * 6 + 3] = 1 * k * k;
      this.tracerCol[i * 6 + 4] = 0.55 * k * k;
      this.tracerCol[i * 6 + 5] = 0.26 * k * k;
      if (this.tracerLife[i] <= 0) this.tracerCol.set([0, 0, 0, 0, 0, 0], i * 6);
    }
    if (live) {
      (this.tracerGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.tracerGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.sparks.dispose();
    this.smoke.dispose();
    this.skidGeo.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.tracerGeo.dispose();
    this.group.parent?.remove(this.group);
  }
}

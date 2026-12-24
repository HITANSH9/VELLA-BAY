import * as THREE from "three";
import { binary } from "./assets";

/**
 * Every car in the city. Wheels are separate so the fronts steer and all four
 * roll. Pristine cars are drawn instanced; the player's car and dented ones get
 * their own mesh.
 */

/** What kind of car it is: decides how it sounds and how people treat it. */
export type CarType = "sedan" | "sports" | "suv" | "hatch" | "pickup" | "taxi" | "van" | "muscle";
export type CarModel = "bmw" | "audi" | "volvo" | "porsche" | "ferrari" | "corvette" | "mustang" | "challenger" | "prius" | "golf" | "rover" | "ram" | "cyber" | "sprinter" | "taxi" | "sl300";

export interface CarSpec {
  type: CarType;
  name: string;
  length: number;
  /** Body without the mirrors. */
  width: number;
  height: number;
  wheelBase: number;
  wheelR: number;
  /** From the middle of the car to the middle of a tyre. */
  wheelX: number;
  /** m/s */
  maxSpeed: number;
  /** m/s² */
  accel: number;
  brake: number;
  /** Full lock of the front wheels, radians. */
  steer: number;
  /** Cornering grip multiplier. */
  grip: number;
  /** Relative mass, used in collisions. */
  mass: number;
  /** How many of them there are among a hundred cars. */
  share: number;
  /** Colours it is usually seen in; any colour if left out. */
  paints?: readonly string[];
}

/** Sizes are those of the real cars; measures of the wheels come out of tools/bake-cars.mjs. */
export const CAR_SPECS: Record<CarModel, CarSpec> = {
  bmw: { type: "sedan", name: "BMW M3 (E30)", length: 4.35, width: 1.72, height: 1.35, wheelBase: 2.58, wheelR: 0.31, wheelX: 0.7, maxSpeed: 40, accel: 6.6, brake: 14, steer: 0.62, grip: 1.05, mass: 0.9, share: 9 },
  audi: { type: "sedan", name: "Audi A5 Sportback", length: 4.76, width: 1.85, height: 1.42, wheelBase: 2.79, wheelR: 0.34, wheelX: 0.79, maxSpeed: 40, accel: 6.4, brake: 14.5, steer: 0.61, grip: 1.06, mass: 1.05, share: 12 },
  volvo: { type: "sedan", name: "Volvo V60 Polestar", length: 4.64, width: 1.87, height: 1.48, wheelBase: 2.77, wheelR: 0.32, wheelX: 0.79, maxSpeed: 38, accel: 6, brake: 14, steer: 0.61, grip: 1.02, mass: 1.1, share: 11 },
  porsche: { type: "sports", name: "Porsche 911 Turbo", length: 4.29, width: 1.82, height: 1.31, wheelBase: 2.28, wheelR: 0.32, wheelX: 0.76, maxSpeed: 47, accel: 8.4, brake: 16, steer: 0.61, grip: 1.12, mass: 0.92, share: 2 },
  ferrari: { type: "sports", name: "Ferrari 458 Spider", length: 4.53, width: 1.96, height: 1.24, wheelBase: 2.65, wheelR: 0.36, wheelX: 0.83, maxSpeed: 52, accel: 9.4, brake: 17, steer: 0.6, grip: 1.2, mass: 0.95, share: 2, paints: ["#a80f0c", "#a80f0c", "#d8a22e", "#111416", "#e9e6df"] },
  corvette: { type: "sports", name: "Chevrolet Corvette C7", length: 4.5, width: 1.9, height: 1.24, wheelBase: 2.72, wheelR: 0.36, wheelX: 0.79, maxSpeed: 50, accel: 9, brake: 16.5, steer: 0.6, grip: 1.16, mass: 1, share: 3 },
  mustang: { type: "muscle", name: "Ford Mustang GT500", length: 4.66, width: 1.95, height: 1.36, wheelBase: 2.76, wheelR: 0.33, wheelX: 0.82, maxSpeed: 43, accel: 7.6, brake: 12.5, steer: 0.6, grip: 0.95, mass: 1.05, share: 3, paints: ["#5d6468", "#23272b", "#7c1d1d", "#1c3f63", "#2f5148"] },
  challenger: { type: "muscle", name: "Dodge Challenger SRT", length: 5.02, width: 1.94, height: 1.42, wheelBase: 2.96, wheelR: 0.37, wheelX: 0.75, maxSpeed: 45, accel: 8, brake: 14, steer: 0.6, grip: 0.98, mass: 1.2, share: 5 },
  prius: { type: "hatch", name: "Toyota Prius", length: 4.48, width: 1.76, height: 1.5, wheelBase: 2.71, wheelR: 0.33, wheelX: 0.75, maxSpeed: 32, accel: 4.8, brake: 12.5, steer: 0.64, grip: 0.96, mass: 0.95, share: 12, paints: ["#e9e6df", "#c9ccce", "#8f969b", "#23272b", "#1c3f63", "#7c1d1d", "#55683f"] },
  golf: { type: "hatch", name: "Volkswagen Golf II", length: 3.99, width: 1.68, height: 1.41, wheelBase: 2.46, wheelR: 0.32, wheelX: 0.72, maxSpeed: 34, accel: 5.4, brake: 12.5, steer: 0.65, grip: 0.98, mass: 0.75, share: 9 },
  rover: { type: "suv", name: "Range Rover Sport", length: 4.95, width: 2.03, height: 1.81, wheelBase: 3.02, wheelR: 0.4, wheelX: 0.86, maxSpeed: 38, accel: 5.8, brake: 13, steer: 0.6, grip: 0.94, mass: 1.4, share: 11, paints: ["#e9e6df", "#8f969b", "#23272b", "#111416", "#5b1518", "#2f5148", "#1c3f63"] },
  ram: { type: "pickup", name: "Dodge Ram 1500", length: 5.6, width: 2.04, height: 1.89, wheelBase: 3.61, wheelR: 0.4, wheelX: 0.84, maxSpeed: 34, accel: 4.9, brake: 12, steer: 0.62, grip: 0.9, mass: 1.45, share: 7 },
  cyber: { type: "pickup", name: "Tesla Cybertruck", length: 5.5, width: 1.96, height: 1.83, wheelBase: 3.55, wheelR: 0.46, wheelX: 0.8, maxSpeed: 42, accel: 8.2, brake: 13, steer: 0.62, grip: 0.95, mass: 1.6, share: 2, paints: ["#a3a8ab"] },
  sprinter: { type: "van", name: "Mercedes-Benz Sprinter", length: 5.6, width: 1.93, height: 2.09, wheelBase: 2.97, wheelR: 0.3, wheelX: 0.69, maxSpeed: 31, accel: 4.4, brake: 12, steer: 0.62, grip: 0.86, mass: 1.5, share: 6, paints: ["#eceae4", "#eceae4", "#eceae4", "#8f969b", "#1c3f63", "#d8a22e"] },
  taxi: { type: "taxi", name: "Ford Crown Victoria", length: 5.2, width: 1.95, height: 1.6, wheelBase: 2.85, wheelR: 0.33, wheelX: 0.8, maxSpeed: 36, accel: 5.4, brake: 13, steer: 0.62, grip: 1, mass: 1.15, share: 14, paints: ["#f0b21f"] },
  sl300: { type: "sports", name: "Mercedes-Benz 300 SL", length: 4.52, width: 1.76, height: 1.25, wheelBase: 2.42, wheelR: 0.34, wheelX: 0.7, maxSpeed: 43, accel: 7, brake: 12, steer: 0.6, grip: 0.98, mass: 0.95, share: 1, paints: ["#c9ccce", "#a9adaf", "#7c1d1d", "#111416"] },
};

export const MODELS = Object.keys(CAR_SPECS) as CarModel[];
const PAINTS = ["#e9e6df", "#e9e6df", "#c9ccce", "#8f969b", "#5d6468", "#23272b", "#111416", "#7c1d1d", "#b32a20", "#1c3f63", "#23607a", "#d8a22e", "#55683f", "#5e3550", "#c9b592", "#2f5148", "#d96a2b"];
const SHARES = MODELS.reduce((n, m) => n + CAR_SPECS[m].share, 0);

/** Draws the same two numbers whatever comes out, so the city that is built afterwards never shifts. */
export function randomCar(rnd: () => number): { model: CarModel; color: string } {
  let k = rnd() * SHARES;
  const model = MODELS.find((m) => (k -= CAR_SPECS[m].share) < 0) ?? "audi", paints = CAR_SPECS[model].paints ?? PAINTS;
  return { model, color: paints[Math.floor(rnd() * paints.length)] };
}

/* ------------------------------------------------------------------ */
/*  Baked models                                                       */
/* ------------------------------------------------------------------ */

type PartName = "body" | "glass" | "detail" | "tail" | "wheel";
interface PartMeta {
  v: number;
  i: number;
  p: number;
  n: number;
  c: number;
  x: number;
}
/** Each part twice: as seen up close, and from down the road. */
type CarGeo = Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry]>;

function loadCar(type: CarModel): CarGeo {
  const data = binary(`cars/${type}.bin`), head = new DataView(data).getUint32(0, true), base = 4 + head;
  const { parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, head))) as { parts: Record<PartName, PartMeta[]> };
  const build = (m: PartMeta): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry(), p = new Int16Array(data, base + m.p, m.v * 4), n = new Int8Array(data, base + m.n, m.v * 4), c = new Uint8Array(data, base + m.c, m.v * 4);
    const pos = new Float32Array(m.v * 3), nor = new Float32Array(m.v * 3), col = new Float32Array(m.v * 3), mat = new Float32Array(m.v * 2);
    for (let k = 0; k < m.v; k++) {
      for (let a = 0; a < 3; a++) {
        pos[k * 3 + a] = p[k * 4 + a] / 9000;
        nor[k * 3 + a] = n[k * 4 + a] / 127;
        col[k * 3 + a] = (c[k * 4 + a] / 255) ** 2;
      }
      if (Math.hypot(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]) < 0.3) nor[k * 3 + 1] = 1;
      mat[k * 2] = c[k * 4 + 3] / 255;
      mat[k * 2 + 1] = n[k * 4 + 3] / 127;
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSurface", new THREE.BufferAttribute(mat, 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, base + m.x, m.i), 1));
    return g;
  };
  return Object.fromEntries(Object.entries(parts).map(([k, l]) => [k, l.map(build)])) as CarGeo;
}

/** Chrome, rubber, plastic and lamps in one material: how shiny each is comes with the vertices. */
function trimMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aSurface; varying vec2 vSurface;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvSurface = aSurface;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSurface;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;");
  };
  m.customProgramCacheKey = () => "car-trim";
  return m;
}

/* ------------------------------------------------------------------ */
/*  Vehicle state                                                      */
/* ------------------------------------------------------------------ */

export class Vehicle {
  readonly spec: CarSpec;
  readonly name: string;
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** World velocity; `speed` is its component along the nose. */
  vx = 0;
  vz = 0;
  speed = 0;
  yawRate = 0;
  /** Smoothed steering-wheel input, −1 left … 1 right. */
  steerInput = 0;
  /** Actual angle of the front wheels in radians, positive = left. This is what turns the car. */
  steerAngle = 0;
  spin = 0;
  braking = false;
  role: "player" | "parked" | "traffic" = "parked";
  health = 100;
  /** Seconds until a burning car goes up; 0 while it is not on fire. */
  burning = 0;
  /** Burnt out: nobody is driving this again. */
  wrecked = false;
  /** Seconds since it burnt out. */
  wreckAge = 0;
  /** The player is to blame for the fire. */
  blamed = false;
  /** Knocked-loose traffic, cleaned up once far away. */
  transient = false;
  /** Own meshes, present once the car is driven or dented. */
  own: { group: THREE.Group; body: THREE.Mesh; tail: THREE.MeshBasicMaterial } | null = null;
  private crushed: Float32Array | null = null;

  constructor(readonly model: CarModel, readonly color: string) {
    this.spec = CAR_SPECS[model];
    this.name = this.spec.name;
  }

  place(x: number, z: number, yaw: number, y: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.pitch = this.roll = this.vx = this.vz = this.speed = this.yawRate = this.steerAngle = this.steerInput = 0;
  }

  /**
   * Crumple the bodywork around a local point (x left, y up, z forward).
   * `dx, dz` point into the car.
   */
  dent(lx: number, ly: number, lz: number, dx: number, dz: number, radius: number, depth: number): void {
    if (!this.own) return;
    const body = this.own.body;
    if (!this.crushed) {
      body.geometry = body.geometry.toNonIndexed();
      this.crushed = new Float32Array(body.geometry.attributes.position.count);
    }
    const pos = body.geometry.attributes.position as THREE.BufferAttribute, nor = body.geometry.attributes.normal as THREE.BufferAttribute;
    const touched = new Set<number>();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const d = Math.hypot(x - lx, (y - ly) * 1.3, z - lz);
      if (d > radius) continue;
      const k = 1 - d / radius;
      // Position-based noise keeps shared corners together while the panel buckles.
      const noise = 0.65 + 0.35 * Math.sin(x * 23.1 + y * 31.7) * Math.cos(z * 19.3 + y * 11.1);
      const push = Math.min(0.42 - this.crushed[i], depth * k * noise);
      if (push <= 0) continue;
      this.crushed[i] += push;
      pos.setXYZ(i, x + dx * push, y - push * 0.16, z + dz * push);
      touched.add(Math.floor(i / 3));
    }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const t of touched) {
      a.fromBufferAttribute(pos, t * 3);
      b.fromBufferAttribute(pos, t * 3 + 1).sub(a);
      c.fromBufferAttribute(pos, t * 3 + 2).sub(a);
      b.cross(c).normalize();
      for (let k = 0; k < 3; k++) nor.setXYZ(t * 3 + k, b.x, b.y, b.z);
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/*  Drawing                                                            */
/* ------------------------------------------------------------------ */

/** Tyre width. */
export const TYRE = 0.23;
const CAP = 110;
const _turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 3.4), _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4();

export class Fleet {
  readonly group = new THREE.Group();
  private readonly all = new Set<Vehicle>();
  private readonly geos = {} as Record<CarModel, CarGeo>;
  /** One set for close up and one for further off. */
  private readonly batches: Array<{ far: number; body: THREE.InstancedMesh; glass: THREE.InstancedMesh; detail: THREE.InstancedMesh; tail: THREE.InstancedMesh; wheel: THREE.InstancedMesh; n: number; w: number }> = [];
  private readonly contact: THREE.InstancedMesh;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly detailMat = trimMaterial();
  private readonly tailMat = new THREE.MeshBasicMaterial();
  private readonly soot = new THREE.MeshStandardMaterial({ color: 0x141211, roughness: 0.95 });

  constructor(scene: THREE.Scene, low: boolean) {
    this.group.name = "fleet";
    scene.add(this.group);
    this.paint = low
      ? new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.35 })
      : new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 });
    this.glassMat = low
      ? new THREE.MeshStandardMaterial({ color: 0x2c363b, roughness: 0.05, metalness: 0.75 })
      : new THREE.MeshPhysicalMaterial({ color: 0x0a0e10, roughness: 0.03, metalness: 0, ior: 2.1 });
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, n: number, cast: boolean): THREE.InstancedMesh => {
      const i = new THREE.InstancedMesh(g, m, n);
      i.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      i.frustumCulled = false;
      i.castShadow = cast;
      i.receiveShadow = cast;
      i.count = 0;
      this.group.add(i);
      return i;
    };
    for (const t of MODELS) {
      const g = loadCar(t);
      this.geos[t] = g;
      for (const f of [0, 1]) this.batches.push({
        far: f, n: 0, w: 0,
        body: mk(g.body[f], this.paint, CAP, true), glass: mk(g.glass[f], this.glassMat, CAP, true), detail: mk(g.detail[f], this.detailMat, CAP, false), tail: mk(g.tail[f], this.tailMat, CAP, false), wheel: mk(g.wheel[f], this.detailMat, CAP * 4, f === 0),
      });
    }

    // Soft contact shadow that grounds the car even in shade.
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 128;
    const x = c.getContext("2d") as CanvasRenderingContext2D;
    x.fillStyle = "#000";
    x.fillRect(0, 0, 64, 128);
    x.filter = "blur(9px)";
    x.fillStyle = "#fff";
    x.fillRect(14, 14, 36, 100);
    const alpha = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: alpha, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.contact = mk(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, CAP * 2, false);
    this.contact.renderOrder = 1;
  }

  add(v: Vehicle): void {
    this.all.add(v);
  }

  remove(v: Vehicle): void {
    this.all.delete(v);
    if (v.own) {
      this.group.remove(v.own.group);
      if (v.own.body.geometry !== this.geos[v.model].body[0]) v.own.body.geometry.dispose();
      (v.own.body.material as THREE.Material).dispose();
      v.own = null;
    }
  }

  /** Give a car its own meshes so it can be dented and light its brakes. */
  personalise(v: Vehicle): void {
    if (v.own) return;
    const g = this.geos[v.model], group = new THREE.Group();
    const paint = this.paint.clone();
    paint.color.set(v.color);
    const tail = new THREE.MeshBasicMaterial();
    const body = new THREE.Mesh(g.body[0], paint);
    const detail = new THREE.Mesh(g.detail[0], this.detailMat);
    body.castShadow = detail.castShadow = body.receiveShadow = true;
    group.add(body, detail, new THREE.Mesh(g.glass[0], this.glassMat), new THREE.Mesh(g.tail[0], tail));
    group.matrixAutoUpdate = false;
    this.group.add(group);
    v.own = { group, body, tail };
  }

  /** Burnt-out shell: scorched paint, blackened windows, dead lights. */
  char(v: Vehicle): void {
    this.personalise(v);
    if (!v.own) return;
    v.wrecked = true;
    const paint = v.own.body.material as THREE.MeshStandardMaterial;
    paint.color.set("#1b1816");
    paint.roughness = 0.95;
    paint.metalness = 0.1;
    if (paint instanceof THREE.MeshPhysicalMaterial) paint.clearcoat = 0;
    const [, detail, glass] = v.own.group.children as THREE.Mesh[];
    detail.material = this.soot;
    glass.material = this.soot;
  }

  sync(camera: THREE.PerspectiveCamera): void {
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.batches) b.n = b.w = 0;
    let shade = 0;
    for (const v of this.all) {
      const d = Math.hypot(v.x - camera.position.x, v.z - camera.position.z);
      _sphere.center.set(v.x, v.y + 0.8, v.z);
      const seen = d < 55 || (d < 560 && _frustum.intersectsSphere(_sphere));
      if (v.own) v.own.group.visible = seen;
      if (!seen) continue;
      _q.setFromEuler(_e.set(v.pitch, v.yaw, v.roll, "YXZ"));
      _m.compose(_p.set(v.x, v.y, v.z), _q, _one);
      const b = this.batches[MODELS.indexOf(v.model) * 2 + (d < 38 ? 0 : 1)];
      const glow = v.wrecked ? 0.01 : v.braking ? 1.9 : 0.36;
      _c.setRGB(glow, glow * 0.018, glow * 0.012);
      if (v.own) {
        v.own.group.matrix.copy(_m);
        v.own.group.matrixWorldNeedsUpdate = true;
        v.own.tail.color.copy(_c);
      } else {
        const n = b.n;
        if (n >= CAP) continue;
        b.n++;
        b.body.setMatrixAt(n, _m);
        b.glass.setMatrixAt(n, _m);
        b.detail.setMatrixAt(n, _m);
        b.tail.setMatrixAt(n, _m);
        b.tail.setColorAt(n, _c);
        b.body.setColorAt(n, _c.set(v.color));
      }
      const R = v.spec.wheelR, wx = v.spec.wheelX, wz = v.spec.wheelBase / 2;
      for (let k = 0; k < 4 && b.w < CAP * 4; k++) {
        const front = k < 2, left = k % 2 === 1;
        _qw.setFromEuler(_e.set(v.spin, front ? v.steerAngle : 0, 0, "YXZ"));
        // The far side wears the same wheel turned round, so its face points outwards.
        if (!left) _qw.multiply(_turn);
        _w.compose(_p.set(left ? wx : -wx, R, front ? wz : -wz), _qw, _one).premultiply(_m);
        b.wheel.setMatrixAt(b.w++, _w);
      }
      if (d < 160) {
        _w.compose(_p.set(0, 0.02, 0), _qw.identity(), _s.set(v.spec.width * 1.45, 1, v.spec.length * 1.2)).premultiply(_m);
        this.contact.setMatrixAt(shade++, _w);
      }
    }
    const done = (m: THREE.InstancedMesh, n: number): void => {
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    for (const b of this.batches) {
      for (const m of [b.body, b.glass, b.detail, b.tail]) done(m, b.n);
      done(b.wheel, b.w);
    }
    done(this.contact, shade);
  }
}

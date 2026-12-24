import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { Flesh, sculptHead, type Ring } from "./character";
import { rgb, WHITE, type RGB } from "./geo";
import { FOREARM, Pose, SHIN, THIGH, UPPER_ARM } from "./gait";

/** Instanced bodies for the whole crowd: two-part limbs, faces, hair, outfits, health bars. */

export interface Look {
  skin: string;
  top: string;
  sleeves: boolean;
  bottom: string;
  bare: boolean;
  skirt: boolean;
  hair: "short" | "long" | "cap" | "bald";
  hairTone: string;
  shoe: string;
  height: number;
  bulk: number;
  slim: boolean;
}

export type Prop = "none" | "phone" | "coffee" | "bag" | "case" | "camera" | "boombox" | "mat" | "gun" | "rifle" | "smoke";

const W0 = [0, 0, 0] as const;
const r = (y: number, rx: number, rz: number, x = 0, z = 0, c: RGB = WHITE, p = 2.3): Ring => ({ x, y, z, rx, rz, p, c, w: W0 });
const part = (fn: (f: Flesh) => void): THREE.BufferGeometry => {
  const f = new Flesh();
  fn(f);
  return f.build(false);
};
const D: RGB = [0.72, 0.72, 0.72];

const GEO = {
  pelvis: () => part((f) => f.tube([r(-0.12, 0.1, 0.09), r(-0.07, 0.148, 0.112), r(0.02, 0.146, 0.108), r(0.08, 0.138, 0.1, 0, 0, D)], 14)),
  torso: () => part((f) => f.tube([r(-0.06, 0.148, 0.108, 0, 0, D), r(0.02, 0.151, 0.11), r(0.14, 0.158, 0.113), r(0.27, 0.178, 0.12), r(0.36, 0.182, 0.115), r(0.415, 0.158, 0.1), r(0.455, 0.09, 0.075), r(0.475, 0.06, 0.062, 0, 0, D)], 16)),
  slim: () => part((f) => {
    f.tube([r(-0.06, 0.142, 0.104, 0, 0, D), r(0.02, 0.134, 0.1), r(0.12, 0.122, 0.092), r(0.25, 0.146, 0.106), r(0.36, 0.154, 0.1), r(0.41, 0.136, 0.088), r(0.45, 0.08, 0.068), r(0.472, 0.055, 0.058, 0, 0, D)], 16);
    for (const s of [-1, 1]) f.blob(s * 0.058, 0.26, 0.07, 0.056, 0.055, 0.058, WHITE, 0, 10);
  }),
  skirt: () => part((f) => f.tube([r(-0.4, 0.225, 0.19, 0, 0.01), r(-0.2, 0.19, 0.155), r(-0.04, 0.155, 0.12), r(0.08, 0.134, 0.1, 0, 0, D)], 16)),
  arm: () => part((f) => f.tube([r(-UPPER_ARM - 0.015, 0.041, 0.043), r(-0.16, 0.047, 0.049), r(-0.05, 0.055, 0.056), r(0.01, 0.052, 0.054, -0.0), r(0.04, 0.032, 0.036)], 10)),
  fore: () => part((f) => f.tube([r(-FOREARM, 0.026, 0.029), r(-0.16, 0.036, 0.038), r(-0.06, 0.042, 0.043), r(0.012, 0.04, 0.042)], 10)),
  hand: () => part((f) => {
    f.blob(0, -FOREARM - 0.045, 0.003, 0.02, 0.048, 0.036, WHITE, 0, 8);
    f.blob(0, -FOREARM - 0.105, 0.006, 0.0165, 0.044, 0.032, WHITE, 0, 8);
    f.blob(0, -FOREARM - 0.05, 0.038, 0.009, 0.028, 0.01, WHITE, 0, 6);
  }),
  thigh: () => part((f) => f.tube([r(-THIGH - 0.02, 0.054, 0.058), r(-0.24, 0.066, 0.072), r(-0.08, 0.077, 0.088), r(0.03, 0.07, 0.084)], 12)),
  shin: () => part((f) => f.tube([r(-SHIN - 0.005, 0.036, 0.041), r(-0.28, 0.043, 0.047), r(-0.12, 0.052, 0.057, 0, -0.008), r(0.02, 0.053, 0.057)], 12)),
  shoe: () => part((f) => {
    f.blob(0, -0.042, -0.022, 0.04, 0.05, 0.05, WHITE, 0, 10);
    f.blob(0, -0.055, 0.078, 0.043, 0.034, 0.1, WHITE, 0, 10);
    f.blob(0, -0.079, 0.045, 0.046, 0.013, 0.135, [1.5, 1.5, 1.5], 0, 10);
  }),
  head: () => part((f) => {
    f.tube([r(-0.05, 0.05, 0.051, 0, -0.006), r(0.06, 0.047, 0.05)], 10);
    sculptHead(f, new Flesh(), 0.128, WHITE, 0, 1, 18);
  }),
  eyes: () => part((f) => sculptHead(new Flesh(), f, 0.128, WHITE, 0, 1, 8)),
  short: () => part((f) => f.blob(0, 0.136, -0.004, 0.084, 0.123, 0.107, WHITE, 0, 18, (d) => {
    if (d.y < (d.z > 0 ? 0.5 : 0.02 - Math.max(0, -d.z) * 0.42)) d.multiplyScalar(0.84);
  })),
  long: () => part((f) => {
    f.blob(0, 0.137, -0.006, 0.088, 0.125, 0.111, WHITE, 0, 18, (d) => {
      if (d.z > 0.25 && d.y < 0.52) d.multiplyScalar(0.84);
    });
    f.tube([r(-0.12, 0.05, 0.02, 0, -0.08), r(-0.04, 0.085, 0.036, 0, -0.076), r(0.08, 0.09, 0.05, 0, -0.058), r(0.16, 0.08, 0.05, 0, -0.05)], 12);
  }),
  cap: () => part((f) => {
    f.blob(0, 0.15, -0.004, 0.086, 0.112, 0.108, WHITE, 0, 16, (d) => {
      if (d.y < 0.16) d.multiplyScalar(0.86);
    });
    f.blob(0, 0.168, 0.12, 0.066, 0.007, 0.062, D, 0, 12);
  }),
};
type PartName = keyof typeof GEO;
const PAIRED: ReadonlySet<PartName> = new Set(["arm", "fore", "hand", "thigh", "shin", "shoe"]);

const MAX = 150;
const _q0 = new THREE.Quaternion(), _qh = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _e = new THREE.Euler();
const _h = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();
// Kept apart from the above, which still hold the body while an arm is drawn.
const _way = new THREE.Vector3(), _root = new THREE.Vector3();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 1.4), _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4();

const PROP_SIZE: Record<Prop, readonly [number, number, number]> = {
  none: [0, 0, 0], gun: [0.032, 0.21, 0.07], rifle: [0.045, 0.56, 0.085], phone: [0.018, 0.15, 0.075], coffee: [0.075, 0.12, 0.075], bag: [0.12, 0.32, 0.3], case: [0.1, 0.3, 0.42], camera: [0.15, 0.1, 0.11], boombox: [0.62, 0.32, 0.2], mat: [0.7, 0.025, 1.8], smoke: [0.011, 0.062, 0.011],
};
const PROP_TONE: Record<Prop, readonly string[]> = {
  none: ["#000000"], gun: ["#14171a"], rifle: ["#1b1e20"], phone: ["#15181b"], coffee: ["#efe7d6", "#c98a55"], bag: ["#d9532f", "#e8dcc4", "#2c8b8a", "#d8a33a"], case: ["#3a2a1e", "#23282c"], camera: ["#17191b"], boombox: ["#2a2f33"], mat: ["#2c8b8a", "#d9693f", "#7a5fa0"], smoke: ["#f3efe6"],
};

export class Crowd {
  readonly group = new THREE.Group();
  private readonly parts = {} as Record<PartName, { mesh: THREE.InstancedMesh; n: number }>;
  private readonly props: THREE.InstancedMesh;
  private readonly bars: THREE.InstancedMesh;
  private readonly blobs: THREE.InstancedMesh;
  private nProp = 0;
  private nBar = 0;
  private nBlob = 0;
  private camera: THREE.PerspectiveCamera | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = "crowd";
    scene.add(this.group);
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, n: number, cast = true): THREE.InstancedMesh => {
      const i = new THREE.InstancedMesh(g, m, n);
      i.frustumCulled = false;
      i.castShadow = cast;
      i.receiveShadow = cast;
      i.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      i.count = 0;
      this.group.add(i);
      return i;
    };
    for (const k of Object.keys(GEO) as PartName[]) {
      const isSkin = k === "head" || k === "hand" || k === "eyes";
      this.parts[k] = { mesh: add(GEO[k](), isSkin ? skin : cloth, MAX * (PAIRED.has(k) ? 2 : 1), k !== "eyes"), n: 0 };
    }
    this.props = add(new RoundedBoxGeometry(1, 1, 1, 2, 0.12), new THREE.MeshStandardMaterial({ roughness: 0.5 }), MAX + 60);
    this.bars = add(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false, depthTest: false, transparent: true, fog: false }), 80, false);
    this.bars.renderOrder = 30;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d") as CanvasRenderingContext2D;
    const f = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    f.addColorStop(0, "#fff");
    f.addColorStop(1, "#000");
    g.fillStyle = f;
    g.fillRect(0, 0, 64, 64);
    this.blobs = add(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX, false);
  }

  begin(camera: THREE.PerspectiveCamera): void {
    this.camera = camera;
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const p of Object.values(this.parts)) p.n = 0;
    this.nProp = this.nBar = this.nBlob = 0;
  }

  private put(k: PartName, p: THREE.Vector3, q: THREE.Quaternion, w: number, h: number, tone: string): void {
    const e = this.parts[k];
    if (e.n >= e.mesh.instanceMatrix.count) return;
    e.mesh.setMatrixAt(e.n, _m.compose(p, q, _s.set(w, h, w)));
    e.mesh.setColorAt(e.n++, _c.set(tone));
  }

  /**
   * Draw one person. `lie` tips the whole body about its middle (−π/2 = on
   * their back); `lift` raises it off the ground.
   */
  draw(look: Look, x: number, y: number, z: number, yaw: number, p: Pose, prop: Prop, lie = 0, lift = 0, seed = 0): boolean {
    const cam = this.camera;
    if (!cam) return false;
    const d = Math.hypot(x - cam.position.x, z - cam.position.z);
    _sphere.center.set(x, y + 0.9, z);
    if (d > 300 || (d > 30 && !_frustum.intersectsSphere(_sphere))) return false;
    const S = look.height, B = S * look.bulk;
    _q0.setFromEuler(_e.set(lie, yaw, 0, "YXZ"));
    _h.set(0, (p.hipY + 0.03) * S, 0);
    if (lie !== 0) {
      // Keep the body's centre above (x, z) however far it has tipped.
      const mid = 0.92 * S, up = Math.abs(Math.cos(lie));
      _a.set(0, mid, 0).applyQuaternion(_q0);
      _h.applyQuaternion(_q0).add(_b.set(x - _a.x, y + lift + mid * up + 0.12 * (1 - up) - _a.y, z - _a.z));
    } else _h.applyQuaternion(_q0).add(_b.set(x, y + lift, z));

    _qh.copy(_q0).multiply(_qa.setFromEuler(_e.set(p.hipPitch, p.hipYaw, p.hipRoll, "XYZ")));
    this.put("pelvis", _h, _qh, B, S, look.skirt ? look.top : look.bottom);
    if (look.skirt) this.put("skirt", _h, _qh, B, S, look.bottom);
    _qt.copy(_qh).multiply(_qa.setFromEuler(_e.set(p.spinePitch, p.spineYaw, p.spineRoll, "XYZ")));
    _t.set(0, 0.06 * S, 0).applyQuaternion(_qh).add(_h);
    this.put(look.slim ? "slim" : "torso", _t, _qt, B, S, look.top);

    _a.set(0, 0.485 * S, 0).applyQuaternion(_qt).add(_t);
    _qb.copy(_qt).multiply(_qa.setFromEuler(_e.set(p.headPitch, p.headYaw, 0, "XYZ")));
    this.put("head", _a, _qb, S, S, look.skin);
    if (d < 60) this.put("eyes", _a, _qb, S, S, "#ffffff");
    if (look.hair !== "bald") this.put(look.hair, _a, _qb, S, S, look.hairTone);
    const headY = _a.y + 0.36 * S, hx = _a.x, hz = _a.z;
    if (prop === "smoke") {
      this.mouth.set(-0.012, 0.06, 0.118).multiplyScalar(S).applyQuaternion(_qb).add(_a);
      this.face.set(-0.12, -0.16, 1).normalize().applyQuaternion(_qb);
    }

    for (const k of [0, 1]) {
      const s = k ? -1 : 1;
      _a.set(s * (look.slim ? 0.163 : 0.192) * B, 0.4 * S, 0).applyQuaternion(_qt).add(_t);
      _qa.setFromEuler(_e.set(-p.arm[k], 0, s * p.armOut[k], "XYZ")).premultiply(_qt);
      if (p.twist[k] !== 0) _qa.multiply(_qb.setFromEuler(_e.set(0, -s * p.twist[k], 0, "XYZ")));
      this.put("arm", _a, _qa, B, S, look.top);
      _b.set(0, -UPPER_ARM * S, 0).applyQuaternion(_qa).add(_a);
      _qb.setFromEuler(_e.set(-p.elbow[k], 0, 0, "XYZ")).premultiply(_qa);
      this.put("fore", _b, _qb, B, S, look.sleeves ? look.top : look.skin);
      this.put("hand", _b, _qb, S, S, look.skin);
      if (k === 1 && prop === "smoke") this.cigarette(_b, _qb, S, p.drag, d);
      else if (k === 1 && prop !== "none" && prop !== "boombox" && prop !== "mat") {
        const hang = prop === "bag" || prop === "case" ? 0.27 : 0.1;
        _a.set(0, -(FOREARM + 0.07) * S, 0.02).applyQuaternion(_qb).add(_b);
        if (hang > 0.2) _a.y -= hang * 0.75;
        this.prop(prop, _a, hang > 0.2 ? _q0 : _qb, seed);
      }
      _a.set(s * 0.092 * B, -0.03 * S, 0).applyQuaternion(_qh).add(_h);
      _qa.setFromEuler(_e.set(-p.hip[k], 0, s * p.hipOut[k], "XYZ")).premultiply(_qh);
      this.put("thigh", _a, _qa, B, S, look.skirt ? look.skin : look.bottom);
      _b.set(0, -THIGH * S, 0).applyQuaternion(_qa).add(_a);
      _qb.setFromEuler(_e.set(p.knee[k], 0, 0, "XYZ")).premultiply(_qa);
      this.put("shin", _b, _qb, B, S, look.bare ? look.skin : look.bottom);
      _a.set(0, -SHIN * S, 0).applyQuaternion(_qb).add(_b);
      _qa.setFromEuler(_e.set(p.foot[k], 0, 0, "XYZ")).premultiply(_qb);
      this.put("shoe", _a, _qa, S, S, look.shoe);
    }
    if (d < 90) {
      const w = lie ? 1.1 : 0.8;
      this.blobs.setMatrixAt(this.nBlob++, _m.compose(_a.set(x, y + 0.014, z), _qa.identity(), _s.set(w, 1, w)));
    }
    this.headY = headY;
    this.headX = hx;
    this.headZ = hz;
    return true;
  }

  /** Burning tip, lips and the way they face, of the smoker drawn last. */
  readonly ember = new THREE.Vector3();
  readonly mouth = new THREE.Vector3();
  readonly face = new THREE.Vector3();

  /** Between two fingers, or between the lips while `drag` is 1. */
  private cigarette(elbow: THREE.Vector3, fore: THREE.Quaternion, S: number, drag: number, d: number): void {
    if (d > 60 || this.nProp > MAX + 56) return;
    const way = _way.set(0.25, -0.35, 0.9).normalize().applyQuaternion(fore).lerp(this.face, drag).normalize();
    // Where the filter ends.
    const root = _root.set(0, -(FOREARM + 0.118) * S, 0.004).applyQuaternion(fore).add(elbow).addScaledVector(way, -0.022).lerp(this.mouth, drag * drag * drag);
    const q = _q0.setFromUnitVectors(_s.set(0, 1, 0), way);
    const piece = (from: number, len: number, thick: number, tone: THREE.Color): void => {
      this.props.setMatrixAt(this.nProp, _m.compose(_a.copy(root).addScaledVector(way, from + len / 2), q, _s.set(thick, len, thick)));
      this.props.setColorAt(this.nProp++, tone);
    };
    piece(0, 0.027, 0.0112, _c.set("#c98d4e"));
    piece(0.026, 0.056, 0.0108, _c.set("#f3efe6"));
    // The tip brightens on every pull.
    const glow = 1.1 + 5 * drag;
    piece(0.081, 0.009, 0.0116, _c.setRGB(glow, glow * 0.24, glow * 0.04));
    this.ember.copy(root).addScaledVector(way, 0.09);
  }

  private headX = 0;
  private headY = 0;
  private headZ = 0;

  /** Health bar over the person drawn last. */
  health(k: number): void {
    if (!this.camera || this.nBar > 76) return;
    const w = 0.72, h = 0.085;
    _a.set(this.headX, this.headY + 0.24, this.headZ);
    this.bars.setMatrixAt(this.nBar, _m.compose(_a, this.camera.quaternion, _s.set(w + 0.05, h + 0.05, 1)));
    this.bars.setColorAt(this.nBar++, _c.setRGB(0.02, 0.025, 0.03));
    if (k <= 0) return;
    _b.set(-(w * (1 - k)) / 2, 0, 0.01).applyQuaternion(this.camera.quaternion).add(_a);
    this.bars.setMatrixAt(this.nBar, _m.compose(_b, this.camera.quaternion, _s.set(w * k, h, 1)));
    this.bars.setColorAt(this.nBar++, _c.setHSL(0.36 * k, 0.8, 0.45));
  }

  prop(kind: Prop, at: THREE.Vector3, q: THREE.Quaternion, seed: number): void {
    const [w, h, d] = PROP_SIZE[kind], tones = PROP_TONE[kind];
    if (this.nProp >= MAX + 60) return;
    this.props.setMatrixAt(this.nProp, _m.compose(at, q, _s.set(w, h, d)));
    this.props.setColorAt(this.nProp++, _c.set(tones[seed % tones.length]));
  }

  end(): void {
    const done = (m: THREE.InstancedMesh, n: number): void => {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    for (const p of Object.values(this.parts)) done(p.mesh, p.n);
    done(this.props, this.nProp);
    done(this.bars, this.nBar);
    done(this.blobs, this.nBlob);
  }
}

/* ------------------------------------------------------------------ */
/*  Outfits                                                            */
/* ------------------------------------------------------------------ */

const SKIN = ["#f0c8aa", "#e2b08a", "#c98f66", "#a9714a", "#7f5236", "#5a3824"];
const HAIR = ["#17120f", "#2e2018", "#503523", "#8a5c37", "#c69a58", "#7a2f22", "#b9b4ac"];
const TOPS = ["#e9e2d3", "#c8512f", "#2a6f70", "#3c5878", "#d49a3b", "#b65058", "#66804f", "#51486a", "#8aa2b2", "#262b30", "#d8b9a0"];
const SPORT = ["#ef6a42", "#27a59b", "#f0b034", "#f1eee6", "#3f70ad", "#d94f72", "#1f2428"];
const SUITS = ["#23292f", "#343b44", "#4a4239", "#2b3a40", "#7c7f80"];
const LEGS = ["#2c405a", "#33383d", "#594f43", "#bfae93", "#23272b", "#3d5160", "#74634f"];
const SHOES = ["#e9e4d8", "#202326", "#b9482f", "#caa04a", "#33606a", "#5a3f2c"];

export function makeLook(rnd: () => number, kind: "casual" | "sport" | "suit" | "swim"): Look {
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)];
  const slim = rnd() < 0.5;
  const skirt = kind === "casual" && slim && rnd() < 0.34;
  const shorts = kind === "swim" || (kind === "sport" && rnd() < 0.7) || (kind === "casual" && rnd() < 0.24);
  const skin = pick(SKIN);
  return {
    skin,
    top: kind === "swim" && !slim ? skin : pick(kind === "sport" ? SPORT : kind === "suit" ? SUITS : kind === "swim" ? SPORT : TOPS),
    sleeves: kind === "suit" || (kind === "casual" && rnd() < 0.45),
    bottom: kind === "suit" ? pick(SUITS) : kind === "swim" ? pick(SPORT) : pick(LEGS),
    bare: shorts || skirt,
    skirt,
    hair: slim ? (rnd() < 0.72 ? "long" : rnd() < 0.5 ? "short" : "cap") : rnd() < 0.66 ? "short" : rnd() < 0.6 ? "cap" : "bald",
    hairTone: pick(HAIR),
    shoe: kind === "swim" ? skin : pick(SHOES),
    height: (slim ? 0.93 : 0.985) + (rnd() - 0.5) * 0.09,
    bulk: slim ? 0.94 + rnd() * 0.12 : 0.95 + rnd() * 0.22,
    slim,
  };
}

export const capTone = (rnd: () => number): string => TOPS[Math.floor(rnd() * TOPS.length)];
export { rgb };

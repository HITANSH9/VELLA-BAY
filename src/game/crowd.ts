import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { BONES, body, BodyBatches, restJoint, type Body, type BoneName } from "./people";
import { FOREARM, Pose, SHIN, THIGH, UPPER_ARM } from "./gait";

/** The whole crowd: realistic bodies with dyed clothes, whatever they carry, health bars and contact shadows. */

export interface Look {
  body: string;
  /** Dye for the top and the trousers; null keeps the cloth as it was made. */
  top: string | null;
  bottom: string | null;
  height: number;
  bulk: number;
}

export type Prop = "none" | "phone" | "coffee" | "bag" | "case" | "camera" | "boombox" | "mat" | "gun" | "rifle" | "smoke";

const MAX = 150;
const _q0 = new THREE.Quaternion(), _qh = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _e = new THREE.Euler();
const _h = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();
// Kept apart from the above, which still hold the body while an arm is drawn.
const _rest = new THREE.Matrix4(), _top = new THREE.Color(), _leg = new THREE.Color();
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
  private readonly bodies = new BodyBatches(this.group);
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
    this.bodies.begin();
    this.nProp = this.nBar = this.nBlob = 0;
  }

  /** Put a joint of the current body at `p`, turned by `q`. */
  private joint(b: Body, k: BoneName, p: THREE.Vector3, q: THREE.Quaternion, w: number, h: number): void {
    const [x, y, z] = restJoint(b, k);
    this.bodies.bone(BONES.indexOf(k), _m.compose(p, q, _s.set(w, h, w)).multiply(_rest.makeTranslation(-x, -y, -z)));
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
    _h.set(p.hipX * S, (p.hipY + 0.03) * S, 0);
    if (lie !== 0) {
      // Keep the body's centre above (x, z) however far it has tipped.
      const mid = 0.92 * S, up = Math.abs(Math.cos(lie));
      _a.set(0, mid, 0).applyQuaternion(_q0);
      _h.applyQuaternion(_q0).add(_b.set(x - _a.x, y + lift + mid * up + 0.12 * (1 - up) - _a.y, z - _a.z));
    } else _h.applyQuaternion(_q0).add(_b.set(x, y + lift, z));

    _qh.copy(_q0).multiply(_qa.setFromEuler(_e.set(p.hipPitch, p.hipYaw, p.hipRoll, "XYZ")));
    const b = body(look.body), { armX, armZ, thighX } = b.meta;
    // Nobody can tell a coarse body from a fine one beyond a few metres.
    if (!this.bodies.add(b, d < 11 ? 0 : d < 34 ? 1 : 2, dye(b, 0, look.top, _top), dye(b, 1, look.bottom, _leg))) return false;
    this.joint(b, "hips", _h, _qh, B, S);
    // The bend of the back is shared by waist and chest.
    _qb.setFromEuler(_e.set(p.spinePitch * 0.5, p.spineYaw * 0.5, p.spineRoll * 0.5, "XYZ"));
    _t.set(0, 0.12 * S, 0).applyQuaternion(_qh).add(_h);
    _qt.copy(_qh).multiply(_qb);
    this.joint(b, "spine", _t, _qt, B, S);
    _t.add(_a.set(0, 0.18 * S, 0).applyQuaternion(_qt));
    _qt.multiply(_qb);
    this.joint(b, "chest", _t, _qt, B, S);

    _a.set(0, 0.235 * S, 0).applyQuaternion(_qt).add(_t);
    _qa.setFromEuler(_e.set(p.headPitch * 0.4, p.headYaw * 0.4, 0, "XYZ")).premultiply(_qt);
    this.joint(b, "neck", _a, _qa, S, S);
    _a.add(_b.set(0, 0.055 * S, 0).applyQuaternion(_qa));
    _qb.setFromEuler(_e.set(p.headPitch * 0.6, p.headYaw * 0.6, 0, "XYZ")).premultiply(_qa);
    this.joint(b, "head", _a, _qb, S, S);
    const headY = _a.y + 0.33 * S, hx = _a.x, hz = _a.z;
    if (prop === "smoke") {
      this.mouth.set(-0.012, 0.06, 0.118).multiplyScalar(S).applyQuaternion(_qb).add(_a);
      this.face.set(-0.12, -0.16, 1).normalize().applyQuaternion(_qb);
    }

    for (const k of [0, 1]) {
      const s = k ? -1 : 1;
      const L = k ? "R" : "L";
      _a.set(s * armX * B, 0.17 * S, armZ * B).applyQuaternion(_qt).add(_t);
      _qa.setFromEuler(_e.set(-p.arm[k], 0, s * p.armOut[k], "XYZ")).premultiply(_qt);
      if (p.twist[k] !== 0) _qa.multiply(_qb.setFromEuler(_e.set(0, -s * p.twist[k], 0, "XYZ")));
      this.joint(b, `arm${L}`, _a, _qa, B, S);
      _b.set(0, -UPPER_ARM * S, 0).applyQuaternion(_qa).add(_a);
      _qb.setFromEuler(_e.set(-p.elbow[k], 0, 0, "XYZ")).premultiply(_qa);
      this.joint(b, `fore${L}`, _b, _qb, B, S);
      this.joint(b, `hand${L}`, _a.set(0, -FOREARM * S, 0).applyQuaternion(_qb).add(_b), _qb, S, S);
      if (k === 1 && prop === "smoke") this.cigarette(_b, _qb, S, p.drag, d);
      else if (k === 1 && prop !== "none" && prop !== "boombox" && prop !== "mat") {
        const hang = prop === "bag" || prop === "case" ? 0.27 : 0.1;
        _a.set(0, -(FOREARM + 0.07) * S, 0.02).applyQuaternion(_qb).add(_b);
        if (hang > 0.2) _a.y -= hang * 0.75;
        this.prop(prop, _a, hang > 0.2 ? _q0 : _qb, seed);
      }
      _a.set(s * thighX * B, -0.03 * S, 0).applyQuaternion(_qh).add(_h);
      _qa.setFromEuler(_e.set(-p.hip[k], 0, s * p.hipOut[k], "XYZ")).premultiply(_qh);
      this.joint(b, `thigh${L}`, _a, _qa, B, S);
      _b.set(0, -THIGH * S, 0).applyQuaternion(_qa).add(_a);
      _qb.setFromEuler(_e.set(p.knee[k], 0, 0, "XYZ")).premultiply(_qa);
      this.joint(b, `shin${L}`, _b, _qb, B, S);
      _a.set(0, -SHIN * S, 0).applyQuaternion(_qb).add(_b);
      _qa.setFromEuler(_e.set(p.foot[k], 0, 0, "XYZ")).premultiply(_qb);
      this.joint(b, `foot${L}`, _a, _qa, S, S);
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
    this.bodies.end();
    done(this.props, this.nProp);
    done(this.bars, this.nBar);
    done(this.blobs, this.nBlob);
  }
}

/* ------------------------------------------------------------------ */
/*  Outfits                                                            */
/* ------------------------------------------------------------------ */

/** Baked cloth is stored at half brightness, so a dye may lighten it as well as darken it. */
function dye(b: Body, part: 0 | 1, tone: string | null, out: THREE.Color): THREE.Color {
  const made = b.meta.tints[part];
  if (!made) return out.setRGB(1, 1, 1);
  return tone ? out.set(tone).multiplyScalar(1.9) : out.setRGB(made[0], made[1], made[2]);
}

const TEES = ["#dcd7cc", "#1f2327", "#7c8a92", "#8c3a2c", "#2c4a5e", "#5b6b4a", "#c2a05a", "#3a3f52", "#a8b3b5", "#6e2f3a", "#355f5c"];
const SHIRTS = ["#d9dde0", "#8fa3b8", "#3d4c66", "#5e4636", "#6f7d6a", "#a78c78", "#2b2f36", "#8a5a52"];
const SPORT = ["#22262b", "#d8d6cf", "#b8432e", "#2f6d86", "#4a5160", "#7a8f3e", "#a33f5c"];
const DENIM = ["#4a5f7d", "#2e3a4c", "#6f86a0", "#23272d", "#7d8186"];
const CHINOS = ["#a8977a", "#5c5a4c", "#3a3d44", "#7b6a55", "#c3b99f", "#2f3640"];
const SUITS = ["#23272d", "#2d3546", "#4a4d52", "#5b5145", "#1a1c20", "#6d7277"];
const DRESSES = ["#7a2230", "#1d2024", "#24485a", "#b99a55", "#56415f", "#8c4b3a"];
const SWIM = ["#2a6f86", "#c4503a", "#20304a", "#d0a040", "#3f7a58", "#b04a72"];

interface Wear {
  body: string;
  /** How often this one turns up. */
  n: number;
  top?: readonly string[];
  leg?: readonly string[];
}
const CLOSET: Record<"casual" | "sport" | "suit" | "swim", readonly Wear[]> = {
  casual: [
    { body: "m1", n: 1.2, top: SHIRTS, leg: DENIM }, { body: "m2", n: 1.2, top: TEES, leg: DENIM }, { body: "m3", n: 1, top: TEES, leg: DENIM },
    { body: "m4", n: 0.6, leg: CHINOS }, { body: "m5", n: 0.6, leg: CHINOS }, { body: "m9", n: 0.5, top: TEES, leg: CHINOS }, { body: "m10", n: 0.35 }, { body: "m11", n: 0.9, top: TEES, leg: DENIM },
    { body: "f2", n: 1.1, top: TEES, leg: DENIM }, { body: "f3", n: 1.3, top: TEES, leg: DENIM }, { body: "f4", n: 1, top: SHIRTS, leg: CHINOS }, { body: "f6", n: 0.45, top: DRESSES }, { body: "f8", n: 0.8, top: TEES, leg: DENIM }, { body: "f9", n: 0.6 },
  ],
  sport: [{ body: "f1", n: 1.4, top: SPORT, leg: SPORT }, { body: "m9", n: 1.3, top: SPORT, leg: SPORT }, { body: "m8", n: 0.4, leg: SPORT }, { body: "f8", n: 0.5, top: SPORT, leg: SPORT }],
  suit: [{ body: "m6", n: 1, top: SUITS, leg: SUITS }, { body: "m7", n: 1, top: SUITS, leg: SUITS }, { body: "f5", n: 1.1, top: SUITS, leg: SUITS }, { body: "f4", n: 0.7, top: SHIRTS, leg: SUITS }],
  swim: [{ body: "m8", n: 1, leg: SWIM }, { body: "f7", n: 1.1, top: SWIM, leg: SWIM }],
};

export function makeLook(rnd: () => number, kind: keyof typeof CLOSET): Look {
  const list = CLOSET[kind];
  let k = rnd() * list.reduce((n, w) => n + w.n, 0), w = list[0];
  for (const e of list) {
    w = e;
    k -= e.n;
    if (k <= 0) break;
  }
  const pick = (l?: readonly string[]): string | null => (l && rnd() < 0.8 ? l[Math.floor(rnd() * l.length)] : null);
  const top = pick(w.top), woman = w.body.startsWith("f");
  // A suit or a swimsuit is one cloth; anything else is mixed freely.
  const whole = kind === "swim" || (kind === "suit" && w.top === w.leg);
  return { body: w.body, top, bottom: whole && w.top ? top : pick(w.leg), height: (woman ? 0.93 : 0.99) + (rnd() - 0.5) * 0.08, bulk: 0.95 + rnd() * (woman ? 0.1 : 0.16) };
}

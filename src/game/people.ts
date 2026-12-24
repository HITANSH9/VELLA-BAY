import * as THREE from "three";
import { binary, texture } from "./assets";

/** The baked human bodies: one skeleton for all of them, so `gait.ts` poses move everyone. */

export const BONES = ["hips", "spine", "chest", "neck", "head", "armL", "foreL", "handL", "armR", "foreR", "handR", "thighL", "shinL", "footL", "thighR", "shinR", "footR"] as const;
export type BoneName = (typeof BONES)[number];

interface LodMeta {
  v: number;
  i: number;
  p: number;
  n: number;
  u: number;
  j: number;
  w: number;
  x: number;
}
interface BodyMeta {
  armX: number;
  armZ: number;
  thighX: number;
  tall: number;
  /** Colour of the top and trousers as made, or null when the cloth is printed and cannot be dyed. */
  tints: [number[] | null, number[] | null];
  lods: LodMeta[];
}

export interface Body {
  id: string;
  meta: BodyMeta;
  map: THREE.Texture;
  data: ArrayBuffer;
  base: number;
}

const bodies = new Map<string, Body>();

export function body(id: string): Body {
  const had = bodies.get(id);
  if (had) return had;
  const data = binary(`people/${id}.bin`), n = new DataView(data).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as BodyMeta;
  const b: Body = { id, meta, map: texture(`people/${id}.webp`), data, base: 4 + n };
  bodies.set(id, b);
  return b;
}

/** Vertex data of one level of detail. Positions are packed: metres × 25000, measured from 1 m above the ground. */
export function bodyGeometry(b: Body, lod: number, into: THREE.BufferGeometry = new THREE.BufferGeometry()): THREE.BufferGeometry {
  const l = b.meta.lods[lod], at = (o: number): number => b.base + o;
  const p = new Int16Array(b.data, at(l.p), l.v * 4), n = new Int8Array(b.data, at(l.n), l.v * 4);
  const pos = new Float32Array(l.v * 3), nrm = new Float32Array(l.v * 3), mat = new Uint8Array(l.v * 4);
  for (let k = 0; k < l.v; k++) {
    pos[k * 3] = p[k * 4] / 25000;
    pos[k * 3 + 1] = p[k * 4 + 1] / 25000 + 1;
    pos[k * 3 + 2] = p[k * 4 + 2] / 25000;
    for (let a = 0; a < 3; a++) nrm[k * 3 + a] = n[k * 4 + a] / 127;
    const dye = Math.round(n[k * 4 + 3] / 40);
    mat[k * 4] = dye === 1 ? 255 : 0;
    mat[k * 4 + 1] = dye === 2 ? 255 : 0;
    mat[k * 4 + 2] = Math.round(p[k * 4 + 3] / 128);
  }
  into.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  into.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  into.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array(b.data, at(l.u), l.v * 2), 2, true));
  into.setAttribute("aMat", new THREE.BufferAttribute(mat, 4, true));
  into.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint8Array(b.data, at(l.j), l.v * 4), 4));
  into.setAttribute("skinWeight", new THREE.BufferAttribute(new Uint8Array(b.data, at(l.w), l.v * 4), 4, true));
  into.setIndex(new THREE.BufferAttribute(new Uint16Array(b.data, at(l.x), l.i), 1));
  return into;
}

const HEIGHT: Record<string, number> = { hips: 0.96, spine: 1.08, chest: 1.26, neck: 1.495, head: 1.55, arm: 1.43, fore: 1.145, hand: 0.89, thigh: 0.93, shin: 0.5, foot: 0.09 };

/** Where each joint sits in the rest pose. */
export function restJoint(b: Body, bone: BoneName): [number, number, number] {
  const side = bone.endsWith("L") ? 1 : bone.endsWith("R") ? -1 : 0, m = b.meta, k = side ? bone.slice(0, -1) : bone;
  const arm = k === "arm" || k === "fore" || k === "hand";
  return [side * (arm ? m.armX : m.thighX), HEIGHT[k], arm ? m.armZ : 0];
}

/** Skin, cloth and hair shading shared by the lead and the crowd. `extra` patches the vertex stage. */
export function fleshMaterial(b: Body, extra?: (s: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: b.map, roughness: 1, metalness: 0, alphaTest: 0.42, side: THREE.DoubleSide, envMapIntensity: 0.8 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aMat; varying vec3 vDye; varying float vRough;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvDye = vec3(1.); vRough = aMat.z;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDye; varying float vRough;")
      .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= vDye;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;");
    extra?.(s);
  };
  m.customProgramCacheKey = () => (extra ? "crowd" : "lead");
  return m;
}

/* ------------------------------------------------------------------ */
/*  Drawing many of them at once                                       */
/* ------------------------------------------------------------------ */

const ROWS = 160, WIDE = BONES.length * 3;

const PARS = /* glsl */ `
  attribute vec4 skinIndex, skinWeight;
  attribute float aRow;
  attribute vec3 aTop, aLeg;
  uniform highp sampler2D uBones;
  mat4 boneOf(float b) {
    int x = int(b + 0.5) * 3, y = int(aRow + 0.5);
    vec4 r0 = texelFetch(uBones, ivec2(x, y), 0), r1 = texelFetch(uBones, ivec2(x + 1, y), 0), r2 = texelFetch(uBones, ivec2(x + 2, y), 0);
    return mat4(r0.x, r1.x, r2.x, 0., r0.y, r1.y, r2.y, 0., r0.z, r1.z, r2.z, 0., r0.w, r1.w, r2.w, 1.);
  }
  mat4 bodyMat() {
    return boneOf(skinIndex.x) * skinWeight.x + boneOf(skinIndex.y) * skinWeight.y + boneOf(skinIndex.z) * skinWeight.z + boneOf(skinIndex.w) * skinWeight.w;
  }
`;

interface Batch {
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  row: THREE.InstancedBufferAttribute;
  top: THREE.InstancedBufferAttribute;
  leg: THREE.InstancedBufferAttribute;
  n: number;
}

/** Batches of skinned bodies whose joints are read from one small texture. */
export class BodyBatches {
  private readonly rows = new Float32Array(WIDE * 4 * ROWS);
  private readonly tex = new THREE.DataTexture(this.rows, WIDE, ROWS, THREE.RGBAFormat, THREE.FloatType);
  private readonly batches = new Map<string, Batch>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  private used = 0;

  constructor(private readonly group: THREE.Group) {
    this.depth.onBeforeCompile = this.skin;
    this.depth.customProgramCacheKey = () => "crowd-depth";
  }

  private readonly skin = (s: THREE.WebGLProgramParametersWithUniforms): void => {
    s.uniforms.uBones = { value: this.tex };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${PARS}`)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(mat3(bodyMat()) * normal);")
      .replace("#include <begin_vertex>", "vec3 transformed = (bodyMat() * vec4(position, 1.)).xyz;")
      .replace("vDye = vec3(1.);", "vDye = mix(mix(vec3(1.), aTop, aMat.x), aLeg, aMat.y);");
  };

  private batch(b: Body, lod: number): Batch {
    const key = `${b.id}/${lod}`, had = this.batches.get(key);
    if (had) return had;
    const geo = new THREE.InstancedBufferGeometry();
    bodyGeometry(b, lod, geo);
    const attr = (name: string, n: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(ROWS * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    const row = attr("aRow", 1), top = attr("aTop", 3), leg = attr("aLeg", 3);
    let mat = this.materials.get(b.id);
    if (!mat) this.materials.set(b.id, (mat = fleshMaterial(b, this.skin)));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.customDepthMaterial = this.depth;
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    const e: Batch = { mesh, geo, row, top, leg, n: 0 };
    this.batches.set(key, e);
    return e;
  }

  begin(): void {
    this.used = 0;
    for (const e of this.batches.values()) e.n = 0;
  }

  /** Add one body; place its joints with `bone` afterwards. False when the crowd is full. */
  add(b: Body, lod: number, top: THREE.Color, leg: THREE.Color): boolean {
    if (this.used >= ROWS) return false;
    const e = this.batch(b, Math.min(lod, b.meta.lods.length - 1));
    e.row.array[e.n] = this.used++;
    top.toArray(e.top.array, e.n * 3);
    leg.toArray(e.leg.array, e.n * 3);
    e.n++;
    return true;
  }

  /** Joint `k` of the body added last: `m` takes its rest-pose skin to where it is now. */
  bone(k: number, m: THREE.Matrix4): void {
    const o = ((this.used - 1) * WIDE + k * 3) * 4, r = this.rows, e = m.elements;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) r[o + i * 4 + j] = e[j * 4 + i];
  }

  end(): void {
    if (this.used) this.tex.needsUpdate = true;
    for (const e of this.batches.values()) {
      e.geo.instanceCount = e.n;
      e.mesh.visible = e.n > 0;
      if (e.n) e.row.needsUpdate = e.top.needsUpdate = e.leg.needsUpdate = true;
    }
  }
}

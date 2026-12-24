/**
 * Turns the realistic characters exported by ara3d into small game models.
 *
 *   node tools/bake-people.mjs <folder of .glb files> <output folder>
 *
 * Needs: @gltf-transform/core, meshoptimizer, sharp, three (install them outside this project).
 *
 * Every body is re-posed to the game's own rest pose (arms straight down) and re-proportioned to its limb
 * lengths, so the joint angles in `gait.ts` drive all of them alike. Skins and clothes are packed into one
 * picture per body, clothing is stored as neutral shading so it can be dyed, and three levels of detail are cut.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import * as THREE from "three";

const [, , SRC, OUT] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const BONES = ["hips", "spine", "chest", "neck", "head", "armL", "foreL", "handL", "armR", "foreR", "handR", "thighL", "shinL", "footL", "thighR", "shinR", "footR"];
const UPPER_ARM = 0.285, FOREARM = 0.255, THIGH = 0.43, SHIN = 0.41, ANKLE = 0.09;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** Which clothes can be dyed: outfit pieces by material name. 1 = top, 2 = bottom. */
const TOPS = /tee|tank|blouse|camp shirt|jacket|suit$|shirt$|bikini/i, BOTTOMS = /trousers|jeans|shorts|pants|skirt/i;

const boneOf = (n) => {
  const side = n.startsWith("Left") ? "L" : n.startsWith("Right") ? "R" : "";
  if (!side) return { Hips: "hips", Spine: "spine", Spine1: "spine", Spine2: "chest", Neck: "neck", Head: "head", HeadTop_End: "head" }[n] ?? (/weapon/i.test(n) ? "handR" : "head");
  const r = n.replace(/^(Left|Right)/, "");
  if (r === "Shoulder") return "chest";
  if (r === "Arm") return "arm" + side;
  if (r === "ForeArm") return "fore" + side;
  if (r.startsWith("Hand")) return "hand" + side;
  if (r === "UpLeg") return "thigh" + side;
  if (r === "Leg") return "shin" + side;
  if (r.startsWith("Foot") || r.startsWith("Toe")) return "foot" + side;
  return "chest";
};

/** Straightens a limb: turns `from`→`to` into straight down from `at`, `len` long. */
function limb(from, to, at, len, girth) {
  const d = to.clone().sub(from), l = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(d.clone().normalize(), V(0, -1, 0));
  return new THREE.Matrix4().makeTranslation(at.x, at.y, at.z)
    .multiply(new THREE.Matrix4().makeScale(girth, len / l, girth))
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new THREE.Matrix4().makeTranslation(-from.x, -from.y, -from.z));
}

async function bake(file) {
  const id = path.basename(file, ".glb"), hero = id === "hero", doc = await io.read(file), root = doc.getRoot();
  const skin = root.listSkins()[0], joints = skin.listJoints(), names = joints.map((j) => j.getName());
  const at = {}, ibm = skin.getInverseBindMatrices();
  joints.forEach((_, k) => {
    const m = new THREE.Matrix4().fromArray(ibm.getElement(k, [])).invert();
    at[names[k]] = V(0, 0, 0).setFromMatrixPosition(m);
  });

  /* ---- re-pose ---- */
  const neckY = 1.495, s = (neckY - ANKLE) / (at.Neck.y - at.LeftFoot.y);
  const armX = Math.abs(at.LeftArm.x) * s, thighX = Math.abs(at.LeftUpLeg.x) * s;
  const M = {};
  const seg = (y0, y1, a, b) => new THREE.Matrix4().makeTranslation(0, y0, 0)
    .multiply(new THREE.Matrix4().makeScale(s, (y1 - y0) / (b.y - a.y), s)).multiply(new THREE.Matrix4().makeTranslation(0, -a.y, -a.z));
  M.Hips = new THREE.Matrix4().makeTranslation(0, 0.96, 0).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(0, -(at.LeftUpLeg.y + 0.03 / s), -at.LeftUpLeg.z));
  const shoulderY = at.LeftArm.y, hipY = at.LeftUpLeg.y;
  const trunk = seg(0.93, 1.43, V(0, hipY, at.LeftUpLeg.z), V(0, shoulderY, 0));
  M.Hips = trunk; M.Spine = trunk; M.Spine1 = trunk; M.Spine2 = trunk; M.LeftShoulder = trunk; M.RightShoulder = trunk;
  const top = V(0, 0, 0).copy(at.Neck).applyMatrix4(trunk);
  M.Neck = new THREE.Matrix4().makeTranslation(top.x, top.y, top.z).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-at.Neck.x, -at.Neck.y, -at.Neck.z));
  M.Head = M.Neck;
  for (const [L, sx] of [["Left", 1], ["Right", -1]]) {
    const a = V(0, 0, 0).copy(at[L + "Arm"]).applyMatrix4(trunk);
    const arm = V(sx * armX, 1.43, a.z), elbow = V(arm.x, 1.43 - UPPER_ARM, arm.z), wrist = V(arm.x, elbow.y - FOREARM, arm.z);
    M[L + "Arm"] = limb(at[L + "Arm"], at[L + "ForeArm"], arm, UPPER_ARM, s);
    M[L + "ForeArm"] = limb(at[L + "ForeArm"], at[L + "Hand"], elbow, FOREARM, s);
    const mid = at[L + "HandMiddle1"] ?? at[L + "Hand"].clone().multiplyScalar(2).sub(at[L + "ForeArm"]);
    const hand = limb(at[L + "Hand"], mid, wrist, mid.distanceTo(at[L + "Hand"]) * s, s);
    // Face the palm at the leg: the line across the knuckles runs front to back.
    if (at[L + "HandIndex1"] && at[L + "HandPinky1"]) {
      const i = at[L + "HandIndex1"].clone().applyMatrix4(hand), p = at[L + "HandPinky1"].clone().applyMatrix4(hand);
      const turn = Math.atan2(i.x - p.x, i.z - p.z);
      hand.premultiply(new THREE.Matrix4().makeTranslation(-wrist.x, 0, -wrist.z)).premultiply(new THREE.Matrix4().makeRotationY(-turn + sx * 0.25)).premultiply(new THREE.Matrix4().makeTranslation(wrist.x, 0, wrist.z));
    }
    M[L + "Hand"] = hand;
    // Fingers rest half closed. The lead's are closed round a grip: he is the one who holds guns.
    for (const f of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
      let m = hand;
      for (let k = 1; k <= 4; k++) {
        const n = `${L}Hand${f}${k}`;
        if (!at[n]) continue;
        const bend = f === "Thumb" ? (hero ? 0.3 : 0.12) : { Index: 0.42, Middle: 0.5, Ring: 0.55, Pinky: 0.58 }[f] * (hero ? 1.75 : 0.5) * (k === 1 ? 0.7 : 1);
        const p = at[n].clone().applyMatrix4(m);
        m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationZ(-sx * bend)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)).multiply(m);
        M[n] = m;
      }
    }
    const hip = V(sx * thighX, 0.93, 0), knee = V(hip.x, 0.93 - THIGH, 0), foot = V(hip.x, ANKLE, 0);
    M[L + "UpLeg"] = limb(at[L + "UpLeg"], at[L + "Leg"], hip, THIGH, s);
    M[L + "Leg"] = limb(at[L + "Leg"], at[L + "Foot"], knee, SHIN, s);
    M[L + "Foot"] = new THREE.Matrix4().makeTranslation(foot.x, foot.y, foot.z).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-at[L + "Foot"].x, -at[L + "Foot"].y, -at[L + "Foot"].z));
  }
  const mats = names.map((n) => {
    if (M[n]) return M[n];
    for (const L of ["Left", "Right"]) if (n.startsWith(L)) return n.includes("Hand") ? M[L + "Hand"] : M[L + "Foot"];
    return /weapon/i.test(n) ? M.RightHand : M.Head;
  });
  const boneIdx = names.map((n) => BONES.indexOf(boneOf(n)));

  /* ---- gather the pieces ---- */
  const pieces = [];
  let overlay = null;
  for (const prim of root.listMeshes()[0].listPrimitives()) {
    const mat = prim.getMaterial(), name = mat.getName();
    if (name === "Skin details") { overlay = mat; continue; }
    if (name === "Eyelashes" && !hero) continue;
    pieces.push({ prim, mat, name });
  }
  const P0 = pieces[0].prim, posA = P0.getAttribute("POSITION").getArray(), nrmA = P0.getAttribute("NORMAL"), uvA = P0.getAttribute("TEXCOORD_0"), jA = P0.getAttribute("JOINTS_0"), wA = P0.getAttribute("WEIGHTS_0");
  const n = posA.length / 3, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), headness = new Float32Array(n), skinJ = [], skinW = [];
  const v = V(0, 0, 0), o = V(0, 0, 0), t = V(0, 0, 0), nm = new THREE.Matrix3();
  const normals = mats.map((m) => new THREE.Matrix3().getNormalMatrix(m));
  for (let i = 0; i < n; i++) {
    const js = jA.getElement(i, []), ws = wA.getElement(i, []), nn = nrmA.getElement(i, []);
    o.set(0, 0, 0); t.set(0, 0, 0);
    const acc = new Map();
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += ws[k];
    for (let k = 0; k < 4; k++) {
      const w = ws[k] / (sum || 1);
      if (!w) continue;
      v.fromArray(posA, i * 3).applyMatrix4(mats[js[k]]); o.addScaledVector(v, w);
      v.fromArray(nn).applyMatrix3(normals[js[k]]).normalize(); t.addScaledVector(v, w);
      const b = boneIdx[js[k]];
      acc.set(b, (acc.get(b) ?? 0) + w);
    }
    o.toArray(pos, i * 3); t.normalize().toArray(nrm, i * 3);
    headness[i] = (acc.get(4) ?? 0) + 0.5 * (acc.get(3) ?? 0);
    const l = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
    while (l.length < 4) l.push([0, 0]);
    skinJ.push(l.map((e) => e[0])); skinW.push(l.map((e) => e[1]));
  }
  // Soles on the ground, whatever the shoe.
  let low = 9;
  for (let i = 0; i < n; i++) if (BONES[skinJ[i][0]].startsWith("foot")) low = Math.min(low, pos[i * 3 + 1]);
  for (let i = 0; i < n; i++) if (pos[i * 3 + 1] < ANKLE) pos[i * 3 + 1] = ANKLE - (ANKLE - pos[i * 3 + 1]) * (ANKLE / (ANKLE - low));

  /* ---- split into picture regions ---- */
  const regions = [];
  for (const { prim, mat, name } of pieces) {
    const idx = [...prim.getIndices().getArray()];
    const add = (tris, kind, dye) => tris.length && regions.push({ idx: tris, mat, name, kind, dye });
    if (name === "Skin") {
      const head = [], rest = [];
      for (let k = 0; k < idx.length; k += 3) (headness[idx[k]] + headness[idx[k + 1]] + headness[idx[k + 2]] > 1.5 ? head : rest).push(idx[k], idx[k + 1], idx[k + 2]);
      add(head, "face", 0); add(rest, "skin", 0);
    } else if (name === "Outfit" || TOPS.test(name) || BOTTOMS.test(name)) {
      if (name !== "Outfit" || /^(f6|f9|m10|f5)$/.test(id)) { add(idx, "cloth", name === "Outfit" ? 1 : BOTTOMS.test(name) ? 2 : 1); continue; }
      // One picture for the whole outfit: sort its patches into shirt and trousers by where they sit.
      const up = new Map(), find = (a) => { while (up.has(a) && up.get(a) !== a) a = up.get(a); return a; };
      const key = (i) => { const e = uvA.getElement(i, []); return `${Math.round(posA[i * 3] * 5e3)},${Math.round(posA[i * 3 + 1] * 5e3)},${Math.round(posA[i * 3 + 2] * 5e3)},${Math.round(e[0] * 4e3)},${Math.round(e[1] * 4e3)}`; };
      const ks = new Map(idx.map((i) => [i, key(i)]));
      for (let k = 0; k < idx.length; k += 3) { const a = find(ks.get(idx[k])); for (const j of [1, 2]) { const b = find(ks.get(idx[k + j])); if (a !== b) up.set(b, a); } }
      const isl = new Map();
      for (let k = 0; k < idx.length; k += 3) { const r = find(ks.get(idx[k])); if (!isl.has(r)) isl.set(r, []); isl.get(r).push(idx[k], idx[k + 1], idx[k + 2]); }
      const a = [], b = [];
      for (const l of isl.values()) {
        let legs = 0, all = 0;
        for (const i of l) { let w = 0; skinJ[i].forEach((j, k) => { if (j >= 11) w += skinW[i][k]; }); legs += w; all++; }
        let y = 0; for (const i of l) y += pos[i * 3 + 1];
        ((legs / all > 0.35 || y / all < 0.93) && !l.some((i) => pos[i * 3 + 1] > 1.2) ? b : a).push(...l);
      }
      add(a, "cloth", 1); add(b, "cloth", 2);
    } else add(idx, name === "Eyes" ? "eyes" : /Hair|brows|lashes/i.test(name) ? "hair" : "bits", 0);
  }

  /* ---- pack the picture ---- */
  const SIZE = hero ? 2048 : 1024, PAD = hero ? 6 : 4;
  for (const r of regions) {
    let area = 0; r.box = [9, 9, -9, -9];
    for (let k = 0; k < r.idx.length; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => V(0, 0, 0).fromArray(pos, r.idx[k + j] * 3));
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    for (const i of r.idx) { const e = uvA.getElement(i, []); r.box[0] = Math.min(r.box[0], e[0]); r.box[1] = Math.min(r.box[1], e[1]); r.box[2] = Math.max(r.box[2], e[0]); r.box[3] = Math.max(r.box[3], e[1]); }
    r.flat = !r.mat.getBaseColorTexture();
    // Some trim is mapped to a single point of its picture.
    for (const a of [0, 1]) if (r.box[a + 2] - r.box[a] < 1e-4) { r.box[a] -= 5e-4; r.box[a + 2] += 5e-4; }
    const w = r.box[2] - r.box[0], h = r.box[3] - r.box[1], im = r.flat ? [8, 8] : r.mat.getBaseColorTexture().getSize();
    const want = Math.sqrt(area) * { face: 2.6, eyes: 1.7, hair: 1.1, cloth: 1, skin: 0.8, bits: 0.9 }[r.kind];
    r.ar = r.flat ? 1 : Math.min(4, Math.max(0.25, (w * im[0]) / (h * im[1])));
    r.want = r.flat ? 0 : want; r.im = im;
  }
  let scale = SIZE * 1.2, placed;
  for (;; scale *= 0.96) {
    const list = regions.map((r) => {
      let w = r.flat ? 8 : Math.max(16, Math.round(r.want * scale * Math.sqrt(r.ar))), h = r.flat ? 8 : Math.max(16, Math.round((r.want * scale) / Math.sqrt(r.ar)));
      return { r, w: w + PAD * 2, h: h + PAD * 2 };
    }).sort((a, b) => b.h - a.h);
    // Skyline packing.
    const sky = new Int32Array(SIZE); let ok = true;
    for (const b of list) {
      let best = null;
      if (b.w > SIZE) { ok = false; break; }
      for (let x = 0; x + b.w <= SIZE; x += 4) { let y = 0; for (let k = x; k < x + b.w; k++) if (sky[k] > y) y = sky[k]; if (!best || y < best.y) best = { x, y }; }
      if (best.y + b.h > SIZE) { ok = false; break; }
      b.x = best.x; b.y = best.y; sky.fill(b.y + b.h, b.x, b.x + b.w);
    }
    if (ok) { placed = list; break; }
  }
  const atlas = new Uint8Array(SIZE * SIZE * 4), bump = hero ? new Uint8Array(SIZE * SIZE * 3).fill(128) : null;
  if (bump) for (let k = 2; k < bump.length; k += 3) bump[k] = 255;
  // Plain T-shirts come with plain trousers; `<name>.denim` (also a .glb) lends its jeans, which share the same layout.
  const denim = path.join(SRC, `${id}.denim`), jeans = fs.existsSync(denim) ? (await io.readBinary(fs.readFileSync(denim))).getRoot().listMaterials().find((m) => m.getName() === "Outfit") : null;
  const cache = new Map();
  const picture = async (tex) => {
    if (!cache.has(tex)) { const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); cache.set(tex, { d: data, w: info.width, h: info.height }); }
    return cache.get(tex);
  };
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const area = (img, u, v0, fu, fv, out) => {
    // Average of the source pixels under one packed pixel, wrapping round the edges.
    out[0] = out[1] = out[2] = out[3] = 0;
    const nx = Math.min(8, Math.max(1, Math.round(fu * img.w))), ny = Math.min(8, Math.max(1, Math.round(fv * img.h)));
    let wa = 0;
    for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
      let x = Math.floor((u + ((a + 0.5) / nx - 0.5) * fu) * img.w) % img.w, y = Math.floor((v0 + ((b + 0.5) / ny - 0.5) * fv) * img.h) % img.h;
      if (x < 0) x += img.w; if (y < 0) y += img.h;
      const k = (y * img.w + x) * 4, al = img.d[k + 3] / 255, w = al + 1e-4;
      out[0] += lin(img.d[k] / 255) * w; out[1] += lin(img.d[k + 1] / 255) * w; out[2] += lin(img.d[k + 2] / 255) * w; out[3] += al; wa += w;
    }
    out[0] /= wa; out[1] /= wa; out[2] /= wa; out[3] /= nx * ny;
  };
  const px = [0, 0, 0, 0], ov = [0, 0, 0, 0], tints = { 1: null, 2: null };
  const pixels = [];
  for (const { r, x, y, w, h } of placed) {
    const from = jeans && r.name === "Outfit" && r.dye === 2 ? jeans : r.mat, f = from.getBaseColorFactor(), img = r.flat ? null : await picture(from.getBaseColorTexture()), nt = bump && r.mat.getNormalTexture() ? await picture(r.mat.getNormalTexture()) : null;
    const over = overlay && r.name === "Skin" ? await picture(overlay.getBaseColorTexture()) : null, of = over && overlay.getBaseColorFactor();
    const iw = w - PAD * 2, ih = h - PAD * 2, bw = r.box[2] - r.box[0], bh = r.box[3] - r.box[1];
    r.place = [(x + PAD) / SIZE, (y + PAD) / SIZE, iw / SIZE, ih / SIZE];
    r.lin = new Float32Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = r.box[0] + ((i - PAD + 0.5) / iw) * bw, vv = r.box[1] + ((j - PAD + 0.5) / ih) * bh;
      if (img) area(img, u, vv, bw / iw, bh / ih, px); else px.fill(1);
      for (let c = 0; c < 4; c++) px[c] *= f[c];
      if (over) { area(over, u, vv, bw / iw, bh / ih, ov); const a = ov[3] * of[3]; for (let c = 0; c < 3; c++) px[c] = px[c] * (1 - a) + ov[c] * of[c] * a; }
      if (r.kind !== "hair") px[3] = 1; else px[3] = Math.min(1, px[3] * (r.name === "Hair" ? 1.25 : 1.7));
      r.lin.set(px, (j * w + i) * 4);
      if (bump) { const k = ((y + j) * SIZE + x + i) * 3; if (nt) { area2(nt, u, vv, ov); bump[k] = ov[0]; bump[k + 1] = ov[1]; bump[k + 2] = ov[2]; } }
    }
    pixels.push({ r, x, y, w, h });
  }
  function area2(img, u, v0, out) { let x = Math.floor(u * img.w) % img.w, y = Math.floor(v0 * img.h) % img.h; if (x < 0) x += img.w; if (y < 0) y += img.h; const k = (y * img.w + x) * 4; out[0] = img.d[k]; out[1] = img.d[k + 1]; out[2] = img.d[k + 2]; }
  // Dyeable cloth becomes neutral shading, with its own colour kept aside as the default dye.
  for (const d of [1, 2]) {
    const list = pixels.filter((p) => p.r.dye === d);
    if (!list.length) continue;
    // Average only where the cloth really is: sample at the vertices.
    let R = 0, G = 0, B = 0, N = 0, sat = 0, lum = [];
    for (const { r, w, h } of list) for (const i of r.idx) {
      const e = uvA.getElement(i, []), a = Math.min(w - 1, Math.max(0, Math.floor(PAD + ((e[0] - r.box[0]) / (r.box[2] - r.box[0])) * (w - PAD * 2)))), b = Math.min(h - 1, Math.max(0, Math.floor(PAD + ((e[1] - r.box[1]) / (r.box[3] - r.box[1])) * (h - PAD * 2))));
      const k = (b * w + a) * 4; R += r.lin[k]; G += r.lin[k + 1]; B += r.lin[k + 2]; N++; lum.push([r.lin[k], r.lin[k + 1], r.lin[k + 2]]);
    }
    R /= N; G /= N; B /= N;
    const L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    for (const c of lum) { const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; sat += Math.hypot(c[0] - (R * l) / L, c[1] - (G * l) / L, c[2] - (B * l) / L) / (l + 0.02); }
    sat /= N;
    // Printed cloth and the lead's own clothes keep their colours.
    const print = hero || /^(f9|m10)$/.test(id) || (d === 1 && /^m[45]$/.test(id)) || (sat > 0.42 && L > 0.05);
    tints[d] = print ? null : [R, G, B].map((c) => c / Math.max(1e-4, L));
    if (print) { console.log("  keeps its own colours:", list[0].r.name, d, sat.toFixed(2)); for (const p of list) p.r.dye = 0; continue; }
    const target = 0.5, gain = target / L;
    tints[d] = [R / target, G / target, B / target];
    for (const { r } of list) for (let k = 0; k < r.lin.length; k += 4) {
      const l = Math.min(1, (0.2126 * r.lin[k] + 0.7152 * r.lin[k + 1] + 0.0722 * r.lin[k + 2]) * gain);
      r.lin[k] = r.lin[k + 1] = r.lin[k + 2] = l;
    }
  }
  for (const { r, x, y, w, h } of pixels) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = (j * w + i) * 4, k = ((y + j) * SIZE + x + i) * 4;
    for (let c = 0; c < 3; c++) atlas[k + c] = Math.round(srgb(Math.min(1, r.lin[a + c])) * 255);
    atlas[k + 3] = Math.round(r.lin[a + 3] * 255);
  }

  /* ---- one vertex list ---- */
  const verts = [], seen = new Map(), index = [];
  for (const r of regions) {
    const rough = Math.round(255 * (r.kind === "face" || r.kind === "skin" ? 0.62 : r.mat.getRoughnessFactor()));
    for (const i of r.idx) {
      const e = uvA.getElement(i, []);
      const u = r.place[0] + ((e[0] - r.box[0]) / (r.box[2] - r.box[0] || 1)) * r.place[2], w = r.place[1] + ((e[1] - r.box[1]) / (r.box[3] - r.box[1] || 1)) * r.place[3];
      const k = `${i}/${regions.indexOf(r)}`;
      const kk = seen.get(k);
      if (kk !== undefined) { index.push(kk); continue; }
      seen.set(k, verts.length); index.push(verts.length);
      verts.push({ i, u: r.flat ? r.place[0] + r.place[2] / 2 : u, w: r.flat ? r.place[1] + r.place[3] / 2 : w, dye: r.dye, rough, hair: r.kind === "hair" ? 1 : 0 });
    }
  }
  const N = verts.length, sp = new Float32Array(N * 3), at2 = new Float32Array(N * 5);
  verts.forEach((q, k) => {
    // Faces count double when deciding what to keep; hands a little.
    const h = 1 + 1.4 * headness[q.i];
    sp[k * 3] = pos[q.i * 3] * h; sp[k * 3 + 1] = (pos[q.i * 3 + 1] - 1.55) * h; sp[k * 3 + 2] = pos[q.i * 3 + 2] * h;
    at2.set([nrm[q.i * 3], nrm[q.i * 3 + 1], nrm[q.i * 3 + 2], q.u, q.w], k * 5);
  });
  const lods = [];
  let cur = new Uint32Array(index);
  for (const target of hero ? [22000, 5000] : [6500, 2000, 600]) {
    if (cur.length / 3 > target) {
      const flags = target < 1000 ? [] : ["LockBorder"].slice(1);
      let [res] = MeshoptSimplifier.simplifyWithAttributes(cur, sp, 3, at2, 5, target < 1000 ? [0.05, 0.05, 0.05, 0.1, 0.1] : [0.25, 0.25, 0.25, 1, 1], null, target * 3, 1, flags);
      if (res.length > target * 3 * 1.35) [res] = MeshoptSimplifier.simplifySloppy(res, sp, 3, null, target * 3, 1);
      cur = res;
    }
    lods.push(cur);
  }

  /* ---- write ---- */
  const parts = [], meta = { armX, armZ: V(0, 0, 0).copy(at.LeftArm).applyMatrix4(trunk).z, thighX, tall: 0, tints: [tints[1], tints[2]], lods: [] };
  let off = 0;
  const push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (b.length % 4)) % 4; parts.push(b, Buffer.alloc(pad)); const at0 = off; off += b.length + pad; return at0; };
  for (const l of lods) {
    const map = new Map(), order = [];
    const ix = new Uint16Array(l.length);
    l.forEach((i, k) => { let q = map.get(i); if (q === undefined) { q = order.length; map.set(i, q); order.push(i); } ix[k] = q; });
    const c = order.length, p = new Int16Array(c * 4), nn = new Int8Array(c * 4), uv = new Uint16Array(c * 2), sj = new Uint8Array(c * 4), sw = new Uint8Array(c * 4);
    order.forEach((i, k) => {
      const q = verts[i], g = q.i;
      for (let a = 0; a < 3; a++) { p[k * 4 + a] = Math.max(-32767, Math.min(32767, Math.round((pos[g * 3 + a] - (a === 1 ? 1 : 0)) * 25000))); nn[k * 4 + a] = Math.round(nrm[g * 3 + a] * 127); }
      p[k * 4 + 3] = q.rough * 128; nn[k * 4 + 3] = q.dye * 40;
      meta.tall = Math.max(meta.tall, pos[g * 3 + 1]);
      uv[k * 2] = Math.round(q.u * 65535); uv[k * 2 + 1] = Math.round(q.w * 65535);
      let left = 255;
      skinJ[g].forEach((j, a) => { sj[k * 4 + a] = j; const w = a === 3 ? left : Math.min(left, Math.round(skinW[g][a] * 255)); sw[k * 4 + a] = w; left -= w; });
      sw[k * 4] += sw[k * 4 + 3] && !skinW[g][3] ? sw[k * 4 + 3] : 0; if (!skinW[g][3]) sw[k * 4 + 3] = 0;
    });
    meta.lods.push({ v: c, i: ix.length, p: push(p), n: push(nn), u: push(uv), j: push(sj), w: push(sw), x: push(ix) });
  }
  const head = Buffer.from(JSON.stringify(meta)), hp = Buffer.alloc((4 - (head.length % 4)) % 4, 32), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length + hp.length);
  fs.writeFileSync(path.join(OUT, `${id}.bin`), Buffer.concat([len, head, hp, ...parts]));
  await sharp(Buffer.from(atlas.buffer), { raw: { width: SIZE, height: SIZE, channels: 4 } }).webp({ quality: hero ? 86 : 80, alphaQuality: 70 }).toFile(path.join(OUT, `${id}.webp`));
  if (bump) await sharp(Buffer.from(bump.buffer), { raw: { width: SIZE, height: SIZE, channels: 3 } }).resize(1024).webp({ quality: 80 }).toFile(path.join(OUT, `${id}-normal.webp`));
  console.log(id, "tall", meta.tall.toFixed(2), "arm", armX.toFixed(3), "hip", thighX.toFixed(3), "tris", lods.map((l) => l.length / 3).join("/"), "kB", Math.round(off / 1024), Math.round(fs.statSync(path.join(OUT, `${id}.webp`)).size / 1024));
}

for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith(".glb"))) await bake(path.join(SRC, f));

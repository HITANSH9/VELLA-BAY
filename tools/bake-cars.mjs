/**
 * Turns vehicles exported by ara3d (`--vehicle … --separate-props`) into small game models.
 *
 *   node tools/bake-cars.mjs <folder of .glb files> <output folder>
 *
 * Paint, glass, trim and tail lamps become separate parts so each can be coloured or lit on its own; one
 * wheel is cut out to roll and steer. Cabins are dropped because the glass is dark.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptSimplifier } from "meshoptimizer";

const [, , SRC, OUT] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** Game size of each car: length in metres; the rest follows from the model unless given. */
const CARS = {
  sedan: { from: "saloon", length: 4.72 }, taxi: { from: "saloon", length: 4.72, sign: true }, sports: { from: "sports", length: 4.5 }, muscle: { from: "muscle", length: 4.78 },
  suv: { from: "suv", length: 4.86 }, hatch: { from: "suv", length: 4.12, low: 0.95 }, pickup: { from: "pickup", length: 5.42 }, van: { from: "van", length: 5.24 },
};
const DROP = /upholstery|cabin/i;
const LOOK = { "Vehicle trim": [[0.56, 0.58, 0.6], 0.28, 0.85], "Vehicle headlight": [[1, 0.97, 0.88], 0.12, 0], "Vehicle plate": [[0.8, 0.8, 0.76], 0.5, 0] };
const BUDGET = { body: [7000, 900], glass: [900, 120], detail: [5200, 700], tail: [300, 60], wheel: [1500, 180] };

for (const [id, car] of Object.entries(CARS)) {
  const doc = await io.read(path.join(SRC, `${car.from}.glb`)), root = doc.getRoot(), skin = root.listSkins()[0];
  const joints = skin.listJoints().map((j) => ({ n: j.getName(), t: j.getWorldTranslation() }));
  const wheels = joints.filter((j) => /Wheel_(front|rear)/.test(j.n));
  const cx = wheels.reduce((s, w) => s + w.t[0], 0) / wheels.length;
  const isWheel = joints.map((j) => /Wheel_(front|rear|hub)/.test(j.n));
  const prims = root.listMeshes().flatMap((m) => m.listPrimitives());
  const P = prims[0].getAttribute("POSITION"), N = prims[0].getAttribute("NORMAL"), Jn = prims[0].getAttribute("JOINTS_0"), W = prims[0].getAttribute("WEIGHTS_0"), n = P.getCount();
  const jointOf = new Uint8Array(n), pos = P.getArray(), nrm = N.getArray();
  let z0 = 9, z1 = -9, y1 = 0;
  for (let i = 0; i < n; i++) {
    const js = Jn.getElement(i, []), ws = W.getElement(i, []);
    jointOf[i] = js[ws.indexOf(Math.max(...ws))];
    z0 = Math.min(z0, pos[i * 3 + 2]); z1 = Math.max(z1, pos[i * 3 + 2]); y1 = Math.max(y1, pos[i * 3 + 1]);
  }
  const k = car.length / (z1 - z0), ky = k * (car.low ?? 1);
  const front = wheels.filter((w) => /front/.test(w.n)), rear = wheels.filter((w) => /rear/.test(w.n));
  // The game turns a car about the middle of its axles.
  const cz = (front[0].t[2] + rear[0].t[2]) / 2;
  const model = front.find((w) => w.t[0] > cx) ?? front[0];
  const mine = new Set(joints.flatMap((j, i) => (isWheel[i] && Math.hypot(...j.t.map((e, a) => e - model.t[a])) < 0.05 ? [i] : [])));

  // Lamps look out through narrow slits in the bodywork, which must survive the cutting down.
  const lamps = [];
  for (const p of prims) if (/headlight/.test(p.getMaterial().getName())) for (const i of p.getIndices().getArray()) lamps.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
  const near = (i, d) => lamps.some((l) => Math.abs(l[0] - pos[i * 3]) < d && Math.abs(l[1] - pos[i * 3 + 1]) < d * 0.7 && Math.abs(l[2] - pos[i * 3 + 2]) < d);
  const slit = /saloon|sports|muscle/.test(car.from);

  const parts = { body: [], glass: [], detail: [], tail: [], wheel: [] };
  let R = 0;
  for (const p of prims) {
    const mat = p.getMaterial(), name = mat.getName(), ix = p.getIndices().getArray();
    if (DROP.test(name)) continue;
    const f = LOOK[name] ?? [mat.getBaseColorFactor().slice(0, 3), mat.getRoughnessFactor(), mat.getMetallicFactor()];
    const kind = /paint/.test(name) ? "body" : /glass$/.test(name) ? "glass" : /tail lamps/.test(name) ? "tail" : "detail";
    for (let t = 0; t < ix.length; t += 3) {
      const j = jointOf[ix[t]];
      if (/Steering/.test(joints[j].n)) continue;
      const w = isWheel[j] && [0, 1, 2].every((a) => { const h = joints[j].t, i = ix[t + a]; return Math.hypot(pos[i * 3 + 1] - h[1], pos[i * 3 + 2] - h[2]) * k < 0.5; });
      if (w && !mine.has(j)) continue;
      const to = w ? "wheel" : kind;
      // The source is drawn from both sides, so lamp faces often point inwards: lay those down twice.
      const turned = /headlight/.test(name) || (slit && !w && /chrome/.test(name) && near(ix[t], 0.1));
      for (let a = 0; a < (turned ? 6 : 3); a++) {
        const i = ix[t + (a < 3 ? a : 5 - a)];
        const q = w ? [(pos[i * 3] - model.t[0]) * k, (pos[i * 3 + 1] - model.t[1]) * k, (pos[i * 3 + 2] - model.t[2]) * k] : [(pos[i * 3] - cx) * k, pos[i * 3 + 1] * ky, (pos[i * 3 + 2] - cz) * k];
        const lens = slit && !w && /chrome/.test(name) && near(i, 0.1), at = slit && !w && near(i, 0.13);
        if (w) R = Math.max(R, Math.hypot(q[1], q[2]));
        const up = a < 3 ? 1 : -1;
        parts[to].push([...q, nrm[i * 3] * up, nrm[i * 3 + 1] * up, nrm[i * 3 + 2] * up, ...(lens ? [0.96, 0.95, 0.9] : f[0]), lens ? 0.12 : f[1], lens ? 0.25 : f[2], at || turned || /indicator|plate|tail lamps/i.test(name) ? 1 : 0]);
      }
    }
  }
  {
    const box = (x, y, z, w, h, d, c) => { for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [2, 1], [2, -1]]) { const u = (ax + 1) % 3, v = (ax + 2) % 3, half = [w / 2, h / 2, d / 2], at = [x, y, z]; const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const e = [0, 0, 0]; e[ax] = s; e[u] = a * s; e[v] = b; return at.map((o, m) => o + e[m] * half[m]); }); const nn = [0, 0, 0]; nn[ax] = s; for (const m of [0, 1, 2, 0, 2, 3]) parts.detail.push([...q[m], ...nn, ...c, 0.35, 0, 1]); } };
    // A dark block behind the van's open cab windows; everything else has tinted glass.
    if (id === "van") box(0, 1.5, 1.35, 1.8, 1.4, 1.5, [0.012, 0.013, 0.015]);
    // Lit roof sign.
    if (car.sign) box(0, y1 * ky + 0.02, -0.25, 0.3, 0.05, 0.24, [0.02, 0.02, 0.02]);
    if (car.sign) box(0, y1 * ky + 0.115, -0.25, 0.62, 0.15, 0.2, [1, 0.72, 0.16]);
  }

  const chunks = [], meta = { length: car.length, width: 0, height: y1 * ky, wheelR: R, wheelBase: 0, wheelX: 0, front: 0, rear: 0, parts: {} };
  meta.front = (front[0].t[2] - cz) * k; meta.rear = (rear[0].t[2] - cz) * k; meta.wheelBase = meta.front - meta.rear;
  meta.wheelX = Math.abs(model.t[0] - cx) * k;
  meta.width = 2 * (meta.wheelX + 0.12);
  let off = 0;
  const push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (b.length % 4)) % 4, at = off; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return at; };
  let line = "";
  for (const [kind, tri] of Object.entries(parts)) {
    // Weld, then cut down.
    const map = new Map(), v = [], idx = new Uint32Array(tri.length);
    tri.forEach((q, i) => { const key = q.map((e, a) => (a < 3 ? Math.round(e * 2000) : Math.round(e * 12))).join(); let at = map.get(key); if (at === undefined) { at = v.length; map.set(key, at); v.push(q); } idx[i] = at; });
    const sp = new Float32Array(v.length * 3), sa = new Float32Array(v.length * 5);
    v.forEach((q, i) => { sp.set(q.slice(0, 3), i * 3); sa.set([q[3], q[4], q[5], (q[6] + q[7] + q[8]) / 3, q[10]], i * 5); });
    const lock = Uint8Array.from(v, (q) => q[11]);
    let cur = idx; meta.parts[kind] = [];
    for (const [l, target] of BUDGET[kind].entries()) {
      if (cur.length / 3 > target) {
        let [res] = MeshoptSimplifier.simplifyWithAttributes(cur, sp, 3, sa, 5, l ? [0.05, 0.05, 0.05, 0.1, 0.05] : [0.3, 0.3, 0.3, 0.3, 0.1], l ? null : lock, target * 3, 1, l && kind !== "body" ? ["Prune"] : []);
        if (res.length > target * 3 * 1.4 && l) { const fine = res; for (let g = 1; g < 6; g *= 1.4) { [res] = MeshoptSimplifier.simplifySloppy(fine, sp, 3, null, Math.round(target * g) * 3, 1); if (res.length > target * 1.8) break; } }
        cur = res;
      }
      const re = new Map(), order = [], ix = new Uint16Array(cur.length);
      cur.forEach((i, a) => { let q = re.get(i); if (q === undefined) { q = order.length; re.set(i, q); order.push(i); } ix[a] = q; });
      const c = order.length, p = new Int16Array(c * 4), nn = new Int8Array(c * 4), col = new Uint8Array(c * 4);
      order.forEach((i, a) => {
        const q = v[i];
        for (let e = 0; e < 3; e++) { p[a * 4 + e] = Math.round(q[e] * 9000); nn[a * 4 + e] = Math.round(q[3 + e] * 127); col[a * 4 + e] = Math.round(Math.sqrt(Math.min(1, q[6 + e])) * 255); }
        nn[a * 4 + 3] = Math.round(q[10] * 127); col[a * 4 + 3] = Math.round(q[9] * 255);
      });
      meta.parts[kind].push({ v: c, i: ix.length, p: push(p), n: push(nn), c: push(col), x: push(ix) });
      line += ` ${kind}${l}:${cur.length / 3}`;
    }
  }
  const head = Buffer.from(JSON.stringify(meta)), hp = Buffer.alloc((4 - (head.length % 4)) % 4, 32), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length + hp.length);
  fs.writeFileSync(path.join(OUT, `${id}.bin`), Buffer.concat([len, head, hp, ...chunks]));
  const r = (e) => e.toFixed(2);
  console.log(`${id}: length ${r(meta.length)}, width: ${r(meta.width)}, height: ${r(meta.height)}, wheelBase: ${r(meta.wheelBase)}, wheelR: ${r(R)} | wheelX ${r(meta.wheelX)} front ${r(meta.front)} rear ${r(meta.rear)} | ${Math.round(off / 1024)} kB |${line}`);
}

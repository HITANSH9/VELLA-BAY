/**
 * Turns downloaded real-world car models (glTF) into small game models.
 *
 *   node tools/bake-cars.mjs <folder with one folder per model> <output folder> [car,car…] [preview folder]
 *
 * What cannot be seen from outside is thrown away first, so nearly the whole triangle budget goes into the
 * bodywork. Paint, glass, trim and tail lamps become separate parts, so each can be coloured or lit on its
 * own; one wheel is cut out to roll and steer.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import draco from "draco3dgltf";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const [, , SRC, OUT, ONLY, VIEW] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "draco3d.decoder": await draco.createDecoderModule() });

const min = (l) => l.reduce((a, b) => Math.min(a, b), 1e12), max = (l) => l.reduce((a, b) => Math.max(a, b), -1e12);
const CHROME = [[0.72, 0.73, 0.74], 0.14, 1], BLACK = [[0.012, 0.012, 0.013], 0.45, 0], RUBBER = [[0.014, 0.014, 0.015], 0.9, 0], RIM = [[0.52, 0.53, 0.55], 0.28, 0.9], LAMP = [[0.93, 0.93, 0.9], 0.1, 0.2], AMBER = [[0.85, 0.3, 0.03], 0.25, 0], PLATE = [[0.75, 0.75, 0.7], 0.5, 0];
/**
 * `still` takes the rear wheel, for models posed with the front ones turned. `length` in metres is the real car's. `flip` turns models that face backwards. `rules` say what each
 * material is: a part name, "drop", or a look for the trim. First match wins; the rest is trim as it comes.
 */
const CARS = {
  revuelto: { from: "revu2", length: 4.95, tire: /^Tire$/, rules: [[/Headlight_glass/, "drop"], [/Taillight|Tail_light/, "tail"], [/^Body$/, "body"], [/^Windows$/, "glass"], [/^Tire$/, RUBBER], [/Turning_light/, "turn"], [/Headlight_li|^Light$/, LAMP], [/^mirror$/, CHROME]] },
  laferrari: { from: "laferrari", length: 4.7, tire: /^tread/, rules: [[/head_lights_glasses|Logos|logo|sticker/, "drop"], [/Rear_headlights|break_lights_glasses|red_light/, "tail"], [/^Body$/, "body"], [/^Glasses$/, "glass"], [/^tread/, RUBBER], [/side_mirrors/, CHROME], [/^rim/, RIM], [/headlights|run_lights/, LAMP]] },
  r8: { from: "r8", length: 4.43, tire: /^Metallic_2$/, rules: [[/material_9|Badge/, "drop"], [/R1Mtl|Drl2/, "tail"], [/^Metallic_3$/, "body"], [/^Translucent$/, "glass"], [/^Metallic_2$/, RUBBER], [/Drl1/, LAMP]] },
  amggt: { from: "amggt", length: 4.73, tire: /^Tiresb/, rules: [[/glass_clear|glass_red|tiretext/, "drop"], [/^carpaint/, "body"], [/windowsglass/, "glass"], [/^Tiresb/, RUBBER], [/^Chrome_1$/, RIM], [/^Brake$/, [[0.5, 0.02, 0.015], 0.35, 0.1]], [/^blackfabric/, BLACK], [/frontlight/, LAMP], [/^mirror$/, CHROME]], sort: (t, m) => (red(t.mid) && m[2] < -1.95 && Math.abs(m[0]) > 0.42 ? "tail" : null) },
  supra: { from: "supra", length: 4.38, tire: /_tire/, rules: [[/glass_clear|_chrome|glass_bump|Untitled/, "drop"], [/glass_orange/, AMBER], [/glass_red|glassRed|lightingRed/, "tail"], [/_carpaint/, "body"], [/glass_dark/, "glass"], [/_tire/, RUBBER], [/reflectLed/, LAMP], [/rimB/, RIM]] },
  nissanz: { from: "zproto", length: 4.38, tire: /Material.002/, rules: [[/Material.009/, LAMP], [/4909/, "drop"], [/Material.012/, "tail"], [/Material.001/, "body"], [/Material.005/, "glass"], [/Material.002/, RUBBER], [/Material.010/, CHROME], [/Material.008/, CHROME]] },
  skyline: { from: "r34", length: 4.6, tire: /Material.010/, rules: [[/^Material$|Material.032/, "drop"], [/Material.009|Material.015/, "tail"], [/Material.001/, "body"], [/Material.006/, "glass"], [/Material.010/, RUBBER], [/Material.012/, RIM]] },
  rx7: { from: "rx7", length: 4.29, tire: /Material.011/, sort: (t, m) => (t.name === "Material.009" && m[2] > 1.55 && m[1] < 0.68 ? "body" : null), rules: [[/Material.002/, "glass"], [/Material.008/, "drop"], [/Material.017|Material.019/, "tail"], [/Material.007/, "body"], [/Material.001/, "glass"], [/Material.011/, RUBBER], [/Material.014/, RIM]] },
  challenger: { from: "hellcat", length: 5.02, tire: /_tire/, rules: [[/clearglass/, "drop"], [/orangeglass|_yellow/, AMBER], [/redglass/, "tail"], [/carpaint_001/, "body"], [/windowglass|darkglass/, "glass"], [/_tire/, RUBBER], [/lightglass/, LAMP], [/mirror/, CHROME]] },
  mustang: { from: "must15", flip: true, length: 4.78, tire: /Rubber_Black/, rules: [[/GlassTransparent|Front_Glass/, "drop"], [/RedGlass/, "tail"], [/CARPAINT/, "body"], [/Window_Glass/, "glass"], [/Rubber/, RUBBER], [/^Light$/, LAMP], [/Indicator/, AMBER], [/Chrome|Mirror/, CHROME]] },
  bmw: { from: "m5", length: 4.98, tire: /TEX.038/, sort: (t) => (t.name === "TEX.006" ? "cabin" : null), rules: [[/TEX.014|TEX.016/, "drop"], [/TEX.012|TEX.010/, "tail"], [/TEX.005/, "body"], [/TEX.017/, "glass"], [/TEX.038/, RUBBER], [/TEX.018/, CHROME]] },
  etron: { from: "etron", still: true, skip: /Ground/, length: 4.99, tire: /^rubber/, rules: [[/HeadlightsGlass|NumberPlate/, "drop"], [/3850|BrakeLights2/, "tail"], [/^BodyMain/, "body"], [/Windows/, "glass"], [/^rubber/, RUBBER], [/LedLights/, LAMP]] },
  corolla: { from: "corolla", length: 4.63, tire: /Pneu/, rules: [[/Vermelho/, "tail"], [/Pintura/, "body"], [/Vidros$/, "glass"], [/Pneu/, RUBBER], [/Laranja/, AMBER], [/Espelhos/, CHROME], [/_Roda$/, RIM]] },
  taxi: { from: "corolla", length: 4.63, tire: /Pneu/, extra: roofSign, rules: [[/Vermelho/, "tail"], [/Pintura/, "body"], [/Vidros$/, "glass"], [/Pneu/, RUBBER], [/Laranja/, AMBER], [/Espelhos/, CHROME], [/_Roda$/, RIM]] },
  cayenne: { from: "cayenne", doubled: true, skip: /edge_color|^material$/, length: 4.93, tire: /_Tires/, rules: [[/LightsGlass|Logo|Badges|Defog/, "drop"], [/_Reflectors|RedMain/, "tail"], [/Mahogany/, "body"], [/_Windows/, "glass"], [/_Tires/, RUBBER], [/DRLs/, LAMP], [/Mirrors|Chrome1/, CHROME], [/Rims1/, RIM]] },
  gwagon: { from: "g900", length: 4.87, tire: /plastic5_1[56]/, rules: [[/ExtWindowsGlass$|ExtWindowsGlass_1/, "drop"], [/bodypaint|plastic5_8/, "body"], [/IntWindows|ExtWindowsGlass_0/, "glass"], [/plastic5_1[56]/, RUBBER]], sort: (t, m) => (red(t.mid) && m[2] < -1.9 ? "tail" : null) },
  tesla: { from: "modely", length: 4.75, tire: /TireMtl/, sort: (t, m) => (m[2] > 1.2 && Math.abs(m[0]) > 0.55 && t.mid[0] > 0.2 && t.mid[1] > 0.04 && t.mid[2] < t.mid[0] * 0.62 && t.mid[0] > t.mid[1] * 1.1 ? "body" : null), rules: [[/Taillight/, "tail"], [/Paint1/, "body"], [/^Glass/, "glass"], [/TireMtl/, RUBBER], [/Headlight/, LAMP], [/Chrome/, CHROME], [/RimMtl/, RIM]] },
  volvo: { from: "xc60", length: 4.71, tire: /Pneu/, rules: [[/Vermelho/, "tail"], [/Pintura/, "body"], [/Vidros/, "glass"], [/Pneu/, RUBBER], [/Espelhos/, CHROME], [/_Roda_1/, RIM]] },
  f150: { from: "f150", doubled: true, hubX: 0.78, sort: (t, m) => (t.name === "Color_002" && m[2] < -2.55 && m[1] > 0.9 && m[1] < 1.36 ? "body" : null), skip: /^edge_color/, length: 5.9, tire: /Color_007$/, rules: [[/Red_Glass|0135_DarkGray_2/, "drop"], [/DarkRed|0020_Red|material_42/, "tail"], [/_ford|ford_|Ford_Body/, "body"], [/window_glass|Glass_Blue/, "glass"], [/Color_007$/, RUBBER], [/0131|chrome/, CHROME]] },
  sprinter: { from: "van", doubled: true, lens: 0.3, length: 5.7, tire: /^Tires/, rules: [[/TailLights_Glass|Sprinter_glass|License/, "drop"], [/Color_A07|Color_A06/, "tail"], [/CarPaint|FrontColor/, "body"], [/Windows/, "glass"], [/Tires/, RUBBER], [/Color_B05/, AMBER], [/Color_M02/, CHROME]] },
  swift: { from: "swift", length: 3.85, tire: /TYRE_(SHADOW|WALL)/, brake: /BREAKS|BRAKE/, rules: [[/HEADLIGHT_GLASS|WHITEGLASS|DEFOGER|REARCAM|License/, "drop"], [/WHITE_BULB/, LAMP], [/TAILLIGHT_(CHROME|READGLASS|RED_REFLECTORS|READ_GLASS)|BREAKLIGHT/, "tail"], [/Pearl_Ablaze_Red/, "body"], [/PARTS_GLASS/, "glass"], [/TYRE_(SHADOW|WALL)/, RUBBER], [/WHEEL_(BLACK|CHROME)/, RIM], [/ORRANGE_BULB/, AMBER], [/HEADLIGHT_(HALOGEN|LED|CHROME|GLOSSY)|SHINEYCHROME/, LAMP], [/ORVM|MIRROR|CHROME/, CHROME], [/BLACKPLASTIC|GAPFILL|AIRCROSS/, BLACK]] },
  ae86: { from: "ae86", length: 4.2, tire: /^TireMaterial$/, brake: /BrakeCaliper|Brake_Disc/, rules: [[/LicensePlate|^Trueno$/, "drop"], [/^Primary$/, "body"], [/^Windows$/, "glass"], [/^TireMaterial$/, RUBBER], [/^RimMaterial$/, RIM], [/^Reflector$/, LAMP], [/^Mirror$/, CHROME], [/^Trim1$|^Secondary$|^Shadow$|TailightFrame/, BLACK]], sort: (t, m) => (t.name === "LampCovers" ? (m[2] < -1.5 ? "tail" : LAMP) : red(t.mid) && m[2] < -1.6 ? "tail" : null) },
  crownvic: { from: "crownvic", length: 5.39, tire: /^wheels_and_parts$/, rules: [[/^plate$|taxi_sign/, "drop"], [/^main_frame$/, "body"], [/^glass/, "glass"], [/^wheels_and_parts$/, RUBBER]], sort: (t, m) => (red(t.mid) && m[2] < -2.2 ? "tail" : null) },
  prius: { from: "prius", flip: true, length: 4.54, tire: /^Wheel0021Mtl/, rules: [[/Light_glass|Lightglass|Reverse|Badgeok|Glass0031|guong_trong/, "drop"], [/^Light0041Mtl/, LAMP], [/^Color\.002$/, "body"], [/^Windows/, "glass"], [/^Wheel0021Mtl/, RUBBER], [/^Rims/, RIM], [/^Headlight|^Head_light/, LAMP], [/^Brake\.005$/, [[0.42, 0.04, 0.03], 0.35, 0]], [/^Blinker/, AMBER], [/^Mirror/, CHROME], [/^Wheel1Mtl/, BLACK]] },
  golf: { from: "golf", length: 4.28, tire: /^Index_0_2$/, rules: [[/^Paint_Color$/, "body"], [/^Index_0_3$/, "glass"], [/^Index_0_2$/, RUBBER], [/^metal_white$/, CHROME]], sort: (t, m) => (red(t.mid) && m[2] < -1.6 ? "tail" : null) },
  tahoe: { from: "tahoe", length: 5.35, tire: /^tyre$/, brake: /inter01/, rules: [[/^sticker$/, "drop"], [/^default$/, "body"], [/^Material__7388$/, "glass"], [/^inter01$/, "cabin"], [/^tyre$/, RUBBER], [/^tree$/, "tail"], [/^frlight$/, LAMP], [/^Chrome$/, CHROME], [/^blackplast|^stuf$/, BLACK]] },
  charger: { from: "charger", length: 5.1, tire: /^pzero/, brake: /Brake_Disc|^BRAKE/, rules: [[/EXT_Red|EXT_Redeye/, "drop"], [/^tailred$|red_80_percent_alpha/, "tail"], [/^SKIN_0[01]$/, "body"], [/^Glass$|^EXT_Glass$/, "glass"], [/^pzero/, RUBBER], [/^Wheel_(Front|Rear)_Rims|^Wheel_Rear_Chrome/, RIM], [/^Headlight_Reflector|^light1?$|Headlight/, LAMP], [/^indi$/, AMBER], [/Chrome|^Mirror/, CHROME], [/EXT_Plastic|INTEXT_Plastic|EXT_Rubber|EXT_Black_Glass|^frame$|undercarriage|BRAKE_Plastic|^black$/, BLACK]] },
  gt3rs: { from: "gt3rs", length: 4.57, tire: /^Scene_-_Root/, brake: /caliper|amdb11_brake/, rules: [[/symbols/, "drop"], [/carPaint/, "body"], [/_glass\.|glass_int/, "glass"], [/^Scene_-_Root/, RUBBER], [/wheels_chrome/, RIM], [/headlight|led_lights/, LAMP], [/chrome/, CHROME], [/plastic|rubbertrim|blackGlass|GT3RS_black/, BLACK]], sort: (t, m) => (red(t.mid) && m[2] < -1.8 ? "tail" : null) },
  ghost: { from: "rr_ghost", length: 5.55, tire: /^Scene_-_Root/, brake: /caliper|amdb11_brake/, rules: [[/rrghost_glass/, "glass"], [/rrghost_paint$/, "body"], [/taillight|rrghost_lights_b/, "tail"], [/rrghost_lights/, LAMP], [/^Scene_-_Root/, RUBBER], [/etk_wheel/, RIM], [/rrlogo/, CHROME], [/amdb11_misc_chrome/, CHROME], [/rrghost_main|^rrghost$/, BLACK]], sort: (t, m) => (red(t.mid) && m[2] < -2.4 ? "tail" : null) },
  phantom: { from: "rr_phantom", flip: true, length: 5.98, tire: (n, m) => n === "Material.007" && m[1] < 0.72 && Math.abs(m[0]) > 0.7, rules: [[/^Material\.001$/, "glass"], [/^Material\.002$/, "body"], [/^Material\.007$/, RUBBER], [/^Material\.015$|^Material\.014$|^Material\.004$/, CHROME], [/^Material\.005$|^Material\.008$|^Material\.010$/, LAMP], [/^Material\.006$/, BLACK]], sort: (t, m) => (red(t.mid) && m[2] < -2.4 && Math.abs(m[0]) > 0.45 ? "tail" : null) },
};
/** A lit TAXI box on the roof. */
function roofSign(parts, hi) {
  const w = 0.42, h = 0.15, d = 0.13, y = hi[1] - 0.035, z = -0.1, add = (a, b, c, e, n, col, k) => { for (const q of [a, b, c, a, c, e]) parts.detail.push([...q, ...n, ...col, 0.35, k]); }, L = [0.95, 0.9, 0.72], P = (x, u, v) => [x * w, y + u * h, z + v * d];
  add(P(-1, 0, 1), P(1, 0, 1), P(0.86, 1, 0.5), P(-0.86, 1, 0.5), [0, 0.3, 0.95], L, 0);
  add(P(1, 0, -1), P(-1, 0, -1), P(-0.86, 1, -0.5), P(0.86, 1, -0.5), [0, 0.3, -0.95], L, 0);
  add(P(-0.86, 1, 0.5), P(0.86, 1, 0.5), P(0.86, 1, -0.5), P(-0.86, 1, -0.5), [0, 1, 0], L, 0);
  add(P(1, 0, 1), P(1, 0, -1), P(0.86, 1, -0.5), P(0.86, 1, 0.5), [0.95, 0.3, 0], L, 0);
  add(P(-1, 0, -1), P(-1, 0, 1), P(-0.86, 1, 0.5), P(-0.86, 1, -0.5), [-0.95, 0.3, 0], L, 0);
}
/**
 * Modellers name their lamps outright more often than not — signal_L, lowbeam, highbeam,
 * Blinker, Farol — and those are exactly the ones that are nothing but a bulb hidden in behind
 * the lens, which no amount of looking at the picture would ever find.
 */
const TURN_NAME = /sign[ae]l|signal|blinker|indicat|turn_?light|^indi$|intermit|giro/i;
const PAINT_NAME = /carpaint|car_paint|paint|pintura|^body$|^Body$|BodyMain|carroceria|karosserie|lack/i;
const HEAD_NAME = /headlight|head_light|lowbeam|highbeam|drl|daytime|farol|^faro$|phare|scheinwerfer|frontlight|frlight|backlight|run_?lights|^ledlights/i;
function red(c) { return c[0] > 0.12 && c[1] < c[0] * 0.35 && c[2] < c[0] * 0.4; }
function pale(c) { return Math.min(...c) > 0.35; }
const BUDGET = { body: [14000, 2200], glass: [1100, 260], detail: [11000, 1900], cabin: [3200, 0], tail: [900, 140], head: [1100, 200], turn: [800, 160], wheel: [3400, 420] };

for (const id of ONLY && ONLY !== "all" ? ONLY.split(",") : Object.keys(CARS)) await bake(id, CARS[id]);

/** Every triangle of the model in its own axes, with the colour the texture has there. */
async function read(car) {
  const dir = path.join(SRC, car.from), file = fs.readdirSync(dir).find((f) => /\.(gltf|glb)$/.test(f));
  const root = (await io.read(path.join(dir, file))).getRoot(), pics = new Map(), tris = [];
  const picture = async (t) => {
    if (!pics.has(t)) pics.set(t, await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }).catch(() => null));
    return pics.get(t);
  };
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix(), det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
    for (const p of mesh.listPrimitives()) {
      if (car.skip?.test(p.getMaterial()?.getName() ?? "none")) continue;
      const P = p.getAttribute("POSITION"), N = p.getAttribute("NORMAL"), mat = p.getMaterial(), n = P.getCount(), ix = p.getIndices()?.getArray() ?? Uint32Array.from({ length: n }, (_, i) => i);
      const name = mat?.getName() ?? "none", base = mat?.getBaseColorFactor() ?? [1, 1, 1, 1], tex = mat?.getBaseColorTexture() ? await picture(mat.getBaseColorTexture()) : null, info = mat?.getBaseColorTextureInfo();
      const T = tex && p.getAttribute(`TEXCOORD_${info?.getTexCoord() ?? 0}`), xf = info?.getExtension("KHR_texture_transform"), v = [];
      for (let i = 0; i < n; i++) {
        const q = P.getElement(i, []), m = N ? N.getElement(i, []) : [0, 1, 0], w = [0, 0, 0], u = [0, 0, 0];
        for (let e = 0; e < 3; e++) { w[e] = M[e] * q[0] + M[4 + e] * q[1] + M[8 + e] * q[2] + M[12 + e]; u[e] = M[e] * m[0] + M[4 + e] * m[1] + M[8 + e] * m[2]; }
        const l = Math.hypot(...u) || 1;
        v.push({ p: w, n: u.map((e) => e / l), t: T ? T.getElement(i, []).map((e, a) => e * (xf?.getScale()[a] ?? 1) + (xf?.getOffset()[a] ?? 0)) : null });
      }
      const look = (t) => {
        const c = base.slice(0, 3);
        if (!t) return c;
        const { data, info: { width: W, height: H } } = tex, x = Math.floor((t[0] - Math.floor(t[0])) * W) % W, y = Math.floor((t[1] - Math.floor(t[1])) * H) % H, o = (y * W + x) * 4;
        return c.map((e, a) => e * (data[o + a] / 255) ** 2.2);
      };
      for (let k = 0; k + 2 < ix.length; k += 3) {
        const a = [v[ix[k]], v[ix[k + 1]], v[ix[k + 2]]], mid = tex ? look(a[0].t.map((e, q) => (e + a[1].t[q] + a[2].t[q]) / 3)) : null;
        tris.push({ name, v: det < 0 ? [a[0], a[2], a[1]] : a, c: tex ? a.map((q) => look(q.t).map((e, i) => (e + mid[i] * 2) / 3)) : [base, base, base], mid: mid ?? base, r: mat?.getRoughnessFactor() ?? 0.5, m: mat?.getMetallicFactor() ?? 0 });
      }
    }
  }
  return tris;
}

/** Which triangles does somebody walking round the car ever see? Glass counts as solid. */
function visible(tris, size, vote) {
  const S = 1100, seen = new Uint8Array(tris.length), id = new Int32Array(S * S), z = new Float32Array(S * S), dirs = [];
  for (const [n, y] of [[14, -0.12], [16, 0.1], [14, 0.4], [10, 0.85], [6, 2]]) for (let k = 0; k < n; k++) { const a = ((k + y) / n) * 6.2832; dirs.push([Math.sin(a), y, Math.cos(a)]); }
  dirs.push([0, 1, 0.01]);
  const half = Math.hypot(...size) * 0.52, mid = [0, size[1] / 2, (size[3] + size[4]) / 2];
  for (const d of dirs) raster(tris, d, S, half, mid, id, z, (i, f) => { seen[i] = 1; vote?.(i, f); });
  return seen;
}

function raster(tris, dir, S, half, mid, id, z, each) {
  id.fill(-1); z.fill(-1e9);
  const l = Math.hypot(...dir), f = dir.map((e) => e / l), rl = Math.hypot(f[2], f[0]) || 1, r = [f[2] / rl, 0, -f[0] / rl], u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]], k = S / 2 / half;
  const pr = new Float32Array(9);
  tris.forEach((t, i) => {
    for (let a = 0; a < 3; a++) {
      const q = t.v[a].p, x = q[0] - mid[0], y = q[1] - mid[1], w = q[2] - mid[2];
      pr[a * 3] = (x * r[0] + y * r[1] + w * r[2]) * k + S / 2; pr[a * 3 + 1] = S / 2 - (x * u[0] + y * u[1] + w * u[2]) * k; pr[a * 3 + 2] = x * f[0] + y * f[1] + w * f[2];
    }
    const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = pr, area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) return;
    const ax = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)), bx = Math.min(S - 1, Math.floor(Math.max(x0, x1, x2) - 0.5)), ay = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)), by = Math.min(S - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
      const px = x + 0.5, py = y + 0.5, w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area, w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const d = w0 * z0 + w1 * z1 + w2 * z2, o = y * S + x;
      if (d > z[o]) { z[o] = d; id[o] = i; }
    }
  });
  if (!each) return { f, r, u };
  for (const i of id) if (i >= 0) each(i, f);
  // Triangles smaller than a pixel slip through the grid: ask whether their middle lies on the surface.
  tris.forEach((t, i) => {
    let a = 0, b = 0, c = 0;
    for (const v of t.v) { const x = v.p[0] - mid[0], y = v.p[1] - mid[1], w = v.p[2] - mid[2]; a += (x * r[0] + y * r[1] + w * r[2]) / 3; b += (x * u[0] + y * u[1] + w * u[2]) / 3; c += (x * f[0] + y * f[1] + w * f[2]) / 3; }
    if (c > z[Math.floor(S / 2 - b * k) * S + Math.floor(a * k + S / 2)] - 0.007) each(i, f);
  });
  return { f, r, u };
}

/**
 * Wheels in downloaded models are often wound inside out — the faces look into the wheel, so the tyre is
 * lit from the wrong side and the rim comes out as holes. Whatever is nearest to somebody looking at the
 * wheel has to face them, so turn the rest round.
 */
function faceWheel(list) {
  const n = list.length / 3;
  if (!n) return list;
  let R = 1e-6;
  for (const e of list) R = Math.max(R, Math.hypot(e[1], e[2]));
  const tri = Array.from({ length: n }, (_, i) => ({ v: [0, 1, 2].map((a) => ({ p: list[i * 3 + a] })) }));
  const S = 256, id = new Int32Array(S * S), z = new Float32Array(S * S), votes = new Float32Array(n), mid = [0, 0, 0];
  const face = (i) => { const [a, b, c] = tri[i].v.map((v) => v.p), u = b.map((e, k) => e - a[k]), w = c.map((e, k) => e - a[k]); return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
  const dirs = [[1, 0, 0], [-1, 0, 0]];
  for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832, c = Math.cos(a), s = Math.sin(a); dirs.push([0, c, s], [0.6, c, s], [-0.6, c, s]); }
  for (const d of dirs) raster(tri, d, S, R * 1.03, mid, id, z, (i, f) => { const g = face(i); votes[i] += Math.sign(g[0] * f[0] + g[1] * f[1] + g[2] * f[2]); });
  let flipped = 0;
  for (let i = 0; i < n; i++) {
    if (votes[i] >= 0) continue;
    flipped++;
    const b = list[i * 3 + 1];
    list[i * 3 + 1] = list[i * 3 + 2];
    list[i * 3 + 2] = b;
    for (let k = 0; k < 3; k++) for (let e = 3; e < 6; e++) list[i * 3 + k][e] = -list[i * 3 + k][e];
  }
  if (process.env.V && flipped) console.log(`wheel faces turned round: ${flipped} of ${n}`);
  return list;
}

/** Some models store every face twice, back to back. Keep one, looking outwards, and work its shading out again. */
function single(all) {
  const had = new Set(), tris = all.filter((t) => { const k = t.v.map((v) => v.p.map((e) => Math.round(e * 3000)).join()).sort().join("|"); return had.has(k) ? false : had.add(k); });
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], votes = new Float32Array(tris.length);
  for (const t of tris) for (const v of t.v) for (let e = 0; e < 3; e++) { lo[e] = Math.min(lo[e], v.p[e]); hi[e] = Math.max(hi[e], v.p[e]); }
  const n = tris.map((t) => { const [a, b, c] = t.v.map((v) => v.p), u = b.map((e, i) => e - a[i]), w = c.map((e, i) => e - a[i]); return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; });
  visible(tris, [hi[0] - lo[0], hi[1], hi[2] - lo[2], lo[2], hi[2]], (i, f) => { votes[i] += Math.sign(n[i][0] * f[0] + n[i][1] * f[1] + n[i][2] * f[2]); });
  tris.forEach((t, i) => { if (votes[i] < 0) t.v = [t.v[0], t.v[2], t.v[1]]; });
  soften(tris);
  return tris;
}

/** Soft shading everywhere except across real edges. */
function soften(tris) {
  const at = new Map(), key = (t, v) => t.name + v.p.map((e) => Math.round(e * 1500)).join();
  for (const t of tris) {
    const [a, b, c] = t.v.map((v) => v.p), u = b.map((e, i) => e - a[i]), w = c.map((e, i) => e - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    t.f = n; t.l = l;
    for (const v of t.v) { const k = key(t, v); if (!at.has(k)) at.set(k, []); at.get(k).push(t); }
  }
  for (const t of tris) t.w = t.v.map((v) => {
    const s = [0, 0, 0];
    for (const o of at.get(key(t, v))) if (o.f[0] * t.f[0] + o.f[1] * t.f[1] + o.f[2] * t.f[2] > 0.78 * o.l * t.l) for (let e = 0; e < 3; e++) s[e] += o.f[e];
    const l = Math.hypot(...s) || 1;
    return { p: v.p, t: v.t, n: s.map((e) => e / l) };
  });
  for (const t of tris) t.v = t.w;
}

async function bake(id, car) {
  let tris = await read(car);
  tris = tris.filter((t) => !car.rules.some(([re, to], i) => to === "drop" && re.test(t.name) && !car.rules.slice(0, i).some(([q]) => q.test(t.name))) && !(car.drop && car.drop(t)));
  /* --- stand it on the road, nose towards +z, at its real length --- */
  const lo = [1e12, 1e12, 1e12], hi = [-1e12, -1e12, -1e12], span = (list) => { lo.fill(1e12); hi.fill(-1e12); for (const t of list) for (const v of t.v) for (let e = 0; e < 3; e++) { lo[e] = Math.min(lo[e], v.p[e]); hi[e] = Math.max(hi[e], v.p[e]); } };
  span(tris);
  const long = hi[0] - lo[0] > hi[2] - lo[2], s = car.length / (long ? hi[0] - lo[0] : hi[2] - lo[2]), q = car.flip ? -1 : 1, done = new Set();
  // Where two skins share a place the painted one wins.
  const coat = (t) => car.rules.find(([re]) => re.test(t.name))?.[1] === "body";
  const turn = (p) => (long ? [-p[2] * q, p[1], p[0] * q] : [p[0] * q, p[1], p[2] * q]);
  for (const t of tris) for (const v of t.v) if (!done.has(v)) { done.add(v); v.p = turn(v.p.map((e, a) => (e - (a === 1 ? lo[1] : (lo[a] + hi[a]) / 2)) * s)); v.n = turn(v.n); }
  if (car.doubled) tris = single([...tris.filter((t) => coat(t)), ...tris.filter((t) => !coat(t))]);
  if (car.top) tris = tris.filter((t) => t.v.some((v) => v.p[1] < car.top));
  // How big the car now is, in its own space: half the width, the height, half the length.
  // The lamps the modeller built are found by where they sit within that.
  const ext = [0, 0, 0];
  for (const t of tris) for (const v of t.v) { ext[0] = Math.max(ext[0], Math.abs(v.p[0])); ext[1] = Math.max(ext[1], v.p[1]); ext[2] = Math.max(ext[2], Math.abs(v.p[2])); }
  // What the car is painted. A yellow car has to be told apart from an amber indicator, and the
  // only honest way to do that is to know what colour the paint is and refuse anything that
  // matches it — otherwise a gold Nissan Z turns into one enormous turn signal.
  const paint = [0, 0, 0];
  let paintN = 0;
  for (const t of tris) {
    let to = car.rules.find(([re]) => re.test(t.name))?.[1];
    if (Array.isArray(to)) to = "detail";
    if (car.sort) { const m3 = [0, 1, 2].map((a) => (t.v[0].p[a] + t.v[1].p[a] + t.v[2].p[a]) / 3); const o = car.sort(t, m3); if (Array.isArray(o)) to = "detail"; else if (o) to = o; }
    if (to === "body" || PAINT_NAME.test(t.name)) { paintN++; for (let a = 0; a < 3; a++) paint[a] += t.mid[a]; }
  }
  if (paintN) for (let a = 0; a < 3; a++) paint[a] /= paintN;
  const painted = (c) => paintN > 40 && Math.hypot(c[0] - paint[0], c[1] - paint[1], c[2] - paint[2]) < 0.16;
  /* --- wheels: the four places where rubber meets the road --- */
  const isTyre = (t) => (typeof car.tire === "function" ? car.tire(t.name, [0, 1, 2].map((a) => (t.v[0].p[a] + t.v[1].p[a] + t.v[2].p[a]) / 3)) : car.tire.test(t.name));
  const rubber = tris.filter(isTyre), hubs = [];
  const findHubs = () => {
  hubs.length = 0;
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const mine = rubber.filter((t) => t.v[0].p[0] * sx > 0 && t.v[0].p[2] * sz > 0 && t.v[0].p[1] < 0.95).flatMap((t) => t.v.map((v) => v.p));
    if (!mine.length) continue;
    const low = min(mine.map((p) => p[1])), foot = mine.filter((p) => p[1] < low + 0.02), z = (min(foot.map((p) => p[2])) + max(foot.map((p) => p[2]))) / 2, near = mine.filter((p) => Math.abs(p[2] - z) < 0.42);
    const zs = near.map((p) => p[2]), ys = near.map((p) => p[1]), xs = near.map((p) => p[0]);
    hubs.push({ sx, sz, x0: min(xs), x1: max(xs), z: (min(zs) + max(zs)) / 2, y: (low + max(ys)) / 2, r: Math.max(max(zs) - min(zs), max(ys) - low) / 2, low });
  }
  };
  findHubs();
  // Some models were posed on a slope: stand them level on their four wheels.
  for (let k = 0; k < 2 && hubs.length === 4; k++) {
    const at = (f) => [0, 1, 2].map((e) => { const l = hubs.filter(f); return l.reduce((n, h) => n + [(h.x0 + h.x1) / 2, h.y, h.z][e], 0) / l.length; }), sub = (a, b) => a.map((e, i) => e - b[i]), unit = (a) => { const l = Math.hypot(...a); return a.map((e) => e / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const F = unit(sub(at((h) => h.sz > 0), at((h) => h.sz < 0))), side = unit(sub(at((h) => h.sx > 0), at((h) => h.sx < 0)));
    if (Math.hypot(F[1], side[1]) < 0.012) break;
    const U = unit(cross(F, side)), X = cross(U, F), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const v of new Set(tris.flatMap((t) => t.v))) { v.p = [dot(v.p, X), dot(v.p, U), dot(v.p, F)]; v.n = [dot(v.n, X), dot(v.n, U), dot(v.n, F)]; }
    findHubs();
  }
  console.log(id, "tris", tris.length, "hubs", hubs.map((h) => `${h.sx}${h.sz} x${h.x0.toFixed(2)}..${h.x1.toFixed(2)} z${h.z.toFixed(2)} y${h.y.toFixed(2)} r${h.r.toFixed(3)}`).join(" | "));
  const front = hubs.filter((h) => h.sz > 0), rear = hubs.filter((h) => h.sz < 0), avg = (l, f) => l.reduce((a, h) => a + f(h), 0) / l.length;
  const floor = hubs.length ? avg(hubs, (h) => h.low) : 0, cx = hubs.length ? (Math.max(...hubs.map((h) => h.x1)) + Math.min(...hubs.map((h) => h.x0))) / 2 : 0, cz = hubs.length ? (avg(front, (h) => h.z) + avg(rear, (h) => h.z)) / 2 : 0;
  for (const v of new Set(tris.flatMap((t) => t.v))) v.p = [v.p[0] - cx, v.p[1] - floor, v.p[2] - cz];
  for (const h of hubs) { h.x0 -= cx; h.x1 -= cx; h.z -= cz; h.y -= floor; }
  span(tris);
  const size = [hi[0] - lo[0], hi[1], hi[2] - lo[2], lo[2], hi[2]], middle = (t) => [0, 1, 2].map((a) => (t.v[0].p[a] + t.v[1].p[a] + t.v[2].p[a]) / 3);
  // Covers of lamps are left out so the lamps themselves show; what is seen only through the windows is the cabin.
  const pane = tris.map((t) => car.rules.find(([re]) => re.test(t.name))?.[1] === "glass"), lens = tris.map((t, i) => { const m = middle(t); return pane[i] && m[1] < hi[1] * (car.lens ?? 0.62) && (m[2] > hi[2] - size[2] * 0.15 || m[2] < lo[2] + size[2] * 0.12); });
  tris = tris.filter((t, i) => !lens[i] && car.rules.find(([re]) => re.test(t.name))?.[1] !== "drop");
  const seen = visible(tris, size), open = tris.filter((t) => car.rules.find(([re]) => re.test(t.name))?.[1] !== "glass"), through = visible(open, size), inside = new Set(open.filter((_, i) => through[i]));
  const model = hubs.find((h) => h.sx > 0 && h.sz > 0 === !car.still) ?? hubs[0], parts = { body: [], glass: [], detail: [], cabin: [], tail: [], head: [], turn: [], wheel: [] }, stats = {};
  const outer = model ? model.x1 : 0, hubX = model ? (car.hubX ?? (model.x0 + model.x1) / 2) : 0;
  // What turns: everything inside the tyre that goes all the way round. Brakes and arch linings sit on one side, so they stay with the car.
  const rule = (t) => car.rules.find(([re]) => re.test(t.name))?.[1], hubOf = tris.map((t) => (rule(t) === "body" ? null : hubs.find((q) => t.v.every((v) => Math.hypot(v.p[1] - q.y, v.p[2] - q.z) < q.r * 1.04 && v.p[0] > q.x0 - 0.03 && v.p[0] < q.x1 + 0.04)) ?? null));
  const lean = new Map(), turns = new Uint8Array(tris.length), keep = new Uint8Array(tris.length), lift = {};
  tris.forEach((t, i) => {
    if (!hubOf[i]) return;
    const [a, b, c] = t.v.map((v) => v.p), u = b.map((e, k) => e - a[k]), w = c.map((e, k) => e - a[k]), area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]), m = middle(t), y = m[1] - hubOf[i].y, z = m[2] - hubOf[i].z, l = Math.hypot(y, z) || 1, k = `${t.name}|${hubs.indexOf(hubOf[i])}`;
    if (!lean.has(k)) lean.set(k, [0, 0, 0]);
    const e = lean.get(k); e[0] += area; e[1] += (y / l) * area; e[2] += (z / l) * area;
  });
  if (process.env.V) console.log("lean", [...lean].filter(([k]) => k.endsWith(`|${hubs.indexOf(model)}`)).map(([k, [a, y, z]]) => `${k}=${(Math.hypot(y, z) / a).toFixed(2)}`).join(" "));
  tris.forEach((t, i) => { if (!hubOf[i] || /calip|brembo|plaquette/i.test(t.name) || (car.brake && car.brake.test(t.name))) return; const [a, y, z] = lean.get(`${t.name}|${hubs.indexOf(hubOf[i])}`); turns[i] = Math.hypot(y, z) / a < 0.3 || isTyre(t) ? 1 : 0; });
  // What of a turning wheel shows from some angle or other: kept for the diagnostics below, which is
  // how a wheel that has been wound inside out is told from one that is simply open.
  const round = new Uint8Array(tris.length), mine = tris.map((_, i) => i).filter((i) => turns[i] && hubOf[i] === model);
  for (const a of model ? [0, 2.1, 4.2] : []) {
    const c = Math.cos(a), s = Math.sin(a), R = model.r * 1.05, list = mine.map((i) => ({ v: tris[i].v.map((v) => { const y = v.p[1] - model.y, z = v.p[2] - model.z; return { p: [v.p[0] - hubX, y * c - z * s + R, y * s + z * c] }; }) }));
    visible(list, [0.5, R * 2, R * 2, -R, R]).forEach((e, k) => { if (e) round[mine[k]] = 1; });
  }
  // Does this model keep its alloy apart from its rubber? If it does, nothing it calls a tyre is
  // ever turned into metal.
  const rimOfItsOwn = tris.some((t, i) => turns[i] === 1 && hubOf[i] === model && !isTyre(t) && !/calip|brembo|plaquette|brake|rotor|disc|disco|freno/i.test(t.name) && !(car.brake && car.brake.test(t.name)));
  if (process.env.V) console.log("rim of its own:", rimOfItsOwn);
  tris.forEach((t, i) => {
    const mid = [0, 1, 2].map((a) => (t.v[0].p[a] + t.v[1].p[a] + t.v[2].p[a]) / 3);
    let to = car.rules.find(([re]) => re.test(t.name))?.[1], look = null;
    if (Array.isArray(to)) { look = to; to = "detail"; }
    if (car.sort) { const o = car.sort(t, mid); if (Array.isArray(o)) { look = o; to = "detail"; } else if (o) to = o; }
    to ??= "detail";
    if (to === "drop") return;
    const w = turns[i] === 1;
    if (w && hubOf[i] !== model) return;
    const f0 = look ?? [null, t.r, t.m];
    // The lamps the modeller already built. Every car has them, whether or not it was given a
    // material of its own — a good many keep theirs in with the trim and paint them into one
    // picture — so they are picked out three ways: by the name the modeller gave the material,
    // by the colour the texture has there, and by where they sit. Nothing here is invented. It is
    // the headlight and the indicator that are already on the model, lifted into parts of their
    // own so they can be lit rather than sitting there as painted trim.
    let name = w ? "wheel" : to;
    if (!w && (to === "detail" || (to === "body" && (TURN_NAME.test(t.name) || HEAD_NAME.test(t.name))))) {
      const c = t.mid, lum = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2], rough = f0[1] ?? t.r;
      const fore = mid[2] > ext[2] * 0.55, aft = mid[2] < -ext[2] * 0.55;
      const wing = Math.abs(mid[0]) > ext[0] * 0.4, wingLoose = Math.abs(mid[0]) > ext[0] * 0.3, height = mid[1] > ext[1] * 0.26 && mid[1] < ext[1] * 0.84;
      const amber = c[0] > 0.2 && c[1] > 0.04 && c[2] < c[0] * 0.62 && c[0] > c[1] * 1.1 && !painted(c);
      const saidTurn = TURN_NAME.test(t.name) || look === AMBER, saidHead = HEAD_NAME.test(t.name) || look === LAMP;
      // A name is what the modeller called the lamp, so it settles what a thing is — but only
      // where a lamp can actually be. Half these models keep front and rear lights in one
      // material, and taking that at its word puts headlamps in the boot and indicators half way
      // down the sill.
      // Colour alone never recruits what sits inside a wheel: an orange caliper is outboard, at lamp
      // height and at both ends of the car, and would otherwise be taken for the indicators.
      if (saidTurn && (fore || aft) && height && wingLoose) name = "turn";
      else if (saidHead && fore && height && wingLoose) name = "head";
      else if (amber && wing && (fore || aft) && height && !hubOf[i]) name = "turn";
      else if (!look && lum > 0.4 && rough < 0.5 && fore && wing && height && !painted(c) && !hubOf[i]) name = "head";
    }
    const lamp = name === "head" || name === "turn";
    // A turning wheel keeps everything that goes all the way round — the barrel and the backs of the
    // spokes are what you see through the gaps, so they must not be thrown away as "never visible".
    // A lamp is kept for the same reason: the bulb and its reflector sit behind the lens, where
    // nothing can see them, and throwing them away is why the indicators on these cars could not
    // be made to light up.
    if (!w && !seen[i] && !lamp) {
      if (!inside.has(t) || mid[1] < 0.35) return;
      if (to === "detail") to = "cabin";
    }
    if (w && to !== "detail") to = "detail";
    const f = f0;
    if (!lamp && name === "detail" && to === "cabin") name = "cabin";
    to = name === "wheel" ? to : name;
    (stats[t.name] ??= [0, name])[0]++;
    keep[i] = name === "wheel" ? 1 : 2;
    // A wheel face that comes out near black is a hole in the side of the car, and nothing of the rim can
    // be made out. Where the model gave us nothing that reads as metal, lift what is there to the
    // brightness of an alloy, keeping its own colour.
    const rr = w ? Math.hypot(mid[1] - model.y, mid[2] - model.z) / model.r : 1;
    // The tyre is only the outer band. Some models paint the whole wheel with the rubber material, which
    // leaves the rim black; anything further in than that band is rim, whatever it is called.
    const rubber = w && isTyre(t), stop = /calip|brembo|plaquette|brake|rotor|disc|disco|freno/i.test(t.name) || (car.brake && car.brake.test(t.name));
    // The tyre is only the outer band — unless the model has a rim of its own, in which case
    // everything it calls rubber is rubber all the way in. Without this the inside of the
    // sidewall comes back as bright alloy, which is a whitewall nobody asked for.
    // The outermost band of a wheel is tyre on every car there has ever been, whatever material the
    // modeller happened to leave it in, so settle that last rather than by name.
    const tyre = rubber && (rr > 0.72 || rimOfItsOwn) ? true : w && rr > 0.8 && !stop;
    // Whatever the modeller called it, a wheel is rubber on the outside and alloy within. Both of
    // those are settled here rather than trusted from the model: rims ship painted black and tyres
    // ship as bright metal, and each of those reads as a hole or a hubcap of chrome where the
    // wheel should be. Only the brakes are left as they come.
    const face = w && !tyre && !stop;
    t.v.forEach((v, a) => {
      let col = tyre ? RUBBER[0] : f[0] ?? t.c[a].slice(0, 3), rough = tyre ? RUBBER[1] : f[1], metal = tyre ? RUBBER[2] : f[2];
      if (face) {
        const lum = 0.3 * col[0] + 0.6 * col[1] + 0.1 * col[2];
        if (lum < 0.3) {
          lift[t.name] = (lift[t.name] ?? 0) + 1;
          // Keep the colour where there is one to keep; a good many models store their alloy as plain
          // black, and nothing multiplied by anything will ever brighten that.
          col = lum > 0.02 ? col.map((c) => Math.min(0.95, (c * 0.52) / lum)) : [0.5, 0.51, 0.53];
          rough = 0.3;
          metal = 0.85;
        }
      }
      parts[name].push([...(w ? [v.p[0] - hubX, v.p[1] - model.y, v.p[2] - model.z] : v.p), ...v.n, ...col, rough, metal]);
    });
  });
  // Paint takes the colour of the car, so what is baked into the skin has to be shading and not
  // paint. A good many models ship their paint as plain black, meaning "colour me in later", and
  // multiplying the car's colour by that gives a car that can only ever be black. Lift the whole
  // skin until its average is nearly white, so the car comes out the colour it is painted, while
  // one panel stays lighter or darker than the next exactly as the modeller left it.
  let skin = 0, area = 0;
  for (const e of parts.body) {
    const y = 0.3 * e[6] + 0.6 * e[7] + 0.1 * e[8];
    skin += y;
    area++;
  }
  skin = area ? skin / area : 0;
  const wash = skin < 0.002 ? 0 : Math.min(200, 0.95 / skin);
  // Paint that is black all over, or very nearly, was left that way by a modeller who meant for it
  // to be coloured in later. Brighten only the black and keep whatever shading there is.
  if (skin < 0.05) for (const e of parts.body) for (let k = 6; k < 9; k++) e[k] = e[k] < 0.05 ? 0.95 : Math.min(1, e[k] * wash);
  else if (wash !== 1) for (const e of parts.body) for (let k = 6; k < 9; k++) e[k] = Math.min(1, e[k] * wash);
  if (process.env.V) console.log("skin was", skin.toFixed(3), "washed by", wash.toFixed(2));
  if (process.env.V) console.log(Object.entries(stats).map(([k, [n, to]]) => `${k}:${n}>${to}`).join(" "));
  if (process.env.V) console.log("lifted:", JSON.stringify(lift));
  faceWheel(parts.wheel);
  if (process.env.WDUMP && parts.wheel.length) {
    const diag = {};
    tris.forEach((t, i) => {
      if (hubOf[i] !== model) return;
      const m = middle(t), r = Math.hypot(m[1] - model.y, m[2] - model.z), a = t.v.map((v) => v.p);
      const area = Math.hypot(...[0, 1, 2].map((e) => (a[1][(e + 1) % 3] - a[0][(e + 1) % 3]) * (a[2][(e + 2) % 3] - a[0][(e + 2) % 3]) - (a[1][(e + 2) % 3] - a[0][(e + 2) % 3]) * (a[2][(e + 1) % 3] - a[0][(e + 1) % 3]))) / 2;
      const d = (diag[t.name] ??= { n: 0, wheel: 0, other: 0, turns: 0, rmin: 9, rmax: 0, xmin: 9, xmax: -9, yz: 0, area: 0, seen: 0, inside: 0, round: 0 });
      d.n++; if (keep[i] === 1) d.wheel++; else if (keep[i] === 2) d.other++;
      d.turns += turns[i]; if (seen[i]) d.seen++; if (inside.has(t)) d.inside++; if (round[i]) d.round++;
      d.rmin = Math.min(d.rmin, r); d.rmax = Math.max(d.rmax, r);
      d.xmin = Math.min(d.xmin, m[0] - hubX); d.xmax = Math.max(d.xmax, m[0] - hubX);
      d.yz += area * (m[1] - model.y) / (r || 1); d.area += area;
    });
    fs.writeFileSync(path.join(process.env.WDUMP, `${id}.json`), JSON.stringify({ wheel: parts.wheel, meta: { wheelR: model?.r, hubX }, diag }));
  }
  if (car.extra) car.extra(parts, hi);

  const meta = { length: hi[2] - lo[2], width: hi[0] - lo[0], height: hi[1], wheelR: model?.r ?? 0.33, wheelX: hubX, tread: outer, front: front.length ? avg(front, (h) => h.z) : 1.3, rear: rear.length ? avg(rear, (h) => h.z) : -1.3, parts: {} };
  meta.wheelBase = meta.front - meta.rear;
  const chunks = [], push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (b.length % 4)) % 4, at = off; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return at; };
  let off = 0, line = "";
  const shown = { near: [], far: [] };
  for (const [kind, tri] of Object.entries(parts)) {
    if (!tri.length) tri.push([0, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.5, 0], [0.001, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.5, 0], [0, 0.5, 0.001, 0, 1, 0, 0, 0, 0, 0.5, 0]);
    const map = new Map(), v = [], idx = new Uint32Array(tri.length);
    tri.forEach((e, i) => { const key = e.map((c, a) => (a < 3 ? Math.round(c * 2500) : a < 6 ? Math.round(c * 24) : Math.round(c * 12))).join(); let at = map.get(key); if (at === undefined) { at = v.length; map.set(key, at); v.push(e); } idx[i] = at; });
    const sp = new Float32Array(v.length * 3), sa = new Float32Array(v.length * 5);
    v.forEach((e, i) => { sp.set(e.slice(0, 3), i * 3); sa.set([e[3], e[4], e[5], (e[6] + e[7] + e[8]) / 3, e[10]], i * 5); });
    let cur = idx; meta.parts[kind] = [];
    for (const [l, budget] of BUDGET[kind].entries()) {
      if (!budget) { meta.parts[kind].push(null); continue; }
      const target = Math.round(budget * (l ? 1 : car.fine ?? 1));
      if (cur.length / 3 > target) {
        const w = l ? [0.05, 0.05, 0.05, 0.1, 0.05] : [0.4, 0.4, 0.4, 0.3, 0.1];
        let [res] = MeshoptSimplifier.simplifyWithAttributes(cur, sp, 3, sa, 5, w, null, target * 3, l ? 0.05 : 0.01);
        // Then the smallest loose bits go, a little at a time: asked for all at once it throws away whole windows.
        for (let e = 0.0015; res.length > target * 3.3 && e < 0.05; e *= 1.35) {
          const [next] = MeshoptSimplifier.simplifyWithAttributes(res, sp, 3, sa, 5, w, null, target * 3, e, ["Prune"]);
          if (next.length < target * 1.6) break;
          res = next;
        }
        if (res.length > target * 3 * 1.5) { const fine = res; for (let g = 1; g < 6; g *= 1.35) { [res] = MeshoptSimplifier.simplifySloppy(fine, sp, 3, null, Math.round(target * g) * 3, 1); if (res.length > target * 1.8) break; } }
        cur = res;
      }
      const re = new Map(), order = [];
      let ix = new Uint32Array(cur.length);
      cur.forEach((i, a) => { let e = re.get(i); if (e === undefined) { e = order.length; re.set(i, e); order.push(i); } ix[a] = e; });
      const c = order.length, [remap] = MeshoptEncoder.reorderMesh(ix, true, true), p = new Int16Array(c * 4), nn = new Int16Array(c * 4), col = new Uint8Array(c * 4), g = (e) => Math.round(Math.max(-1, Math.min(1, e)) * 8191) * 4;
      if (c > 65535) throw new Error("too many corners");
      order.forEach((i, from) => {
        const e = v[i], a = remap[from];
        for (let b = 0; b < 3; b++) { p[a * 4 + b] = Math.round(e[b] * 9000); nn[a * 4 + b] = g(e[3 + b]); col[a * 4 + b] = Math.round(Math.sqrt(Math.max(0, Math.min(1, e[6 + b]))) * 255); }
        nn[a * 4 + 3] = g(e[10]); col[a * 4 + 3] = Math.round(e[9] * 255);
      });
      const pack = (arr, size) => { const b = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(arr.buffer), c, size); return [push(b), b.length]; }, xi = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ix.buffer), ix.length, 4);
      meta.parts[kind].push({ v: c, i: ix.length, p: pack(p, 8), n: pack(nn, 8), c: pack(col, 4), x: [push(xi), xi.length] });
      line += ` ${kind}${l}:${cur.length / 3}`;
      const pose = kind === "wheel" ? hubs : [null];
      for (const h of pose) for (let a = 0; a < cur.length; a += 3) shown[l ? "far" : "near"].push({ kind, v: [0, 1, 2].map((b) => { const e = v[cur[a + b]], k = h && h.sx < 0 ? -1 : 1; const sy = e[1] * -0.42 - e[2] * 0.91, sz = e[1] * 0.91 - e[2] * 0.42;
        return { p: h ? [e[0] * k + h.sx * hubX, sy + h.y, sz * k + h.z] : e.slice(0, 3), n: [e[3] * k, e[4], e[5] * k], c: kind === "body" ? [0.42, 0.05, 0.04] : kind === "glass" ? [0.01, 0.014, 0.016] : kind === "tail" ? [0.5, 0.01, 0.01] : e.slice(6, 9) }; }) });
    }
  }
  if (VIEW) await preview(path.join(VIEW, `${id}.png`), shown, [hi[0] - lo[0], hi[1], hi[2] - lo[2], lo[2], hi[2]]);
  const head = Buffer.from(JSON.stringify(meta)), hp = Buffer.alloc((4 - (head.length % 4)) % 4, 32), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length + hp.length);
  fs.writeFileSync(path.join(OUT, `${id}.bin`), Buffer.concat([len, head, hp, ...chunks]));
  const r = (e) => e.toFixed(2);
  console.log(`  length ${r(meta.length)}, width: ${r(meta.width)}, height: ${r(meta.height)}, wheelBase: ${r(meta.wheelBase)}, wheelR: ${r(meta.wheelR)}, wheelX ${r(meta.wheelX)} | ${Math.round(off / 1024)} kB |${line}`);
}

/** Three quick looks at the result, two close and one of the far version, without needing a graphics card. */
async function preview(file, shown, size) {
  const S = 900, W = S / 2, img = Buffer.alloc(W * 3 * W * 3), id = new Int32Array(S * S), z = new Float32Array(S * S), half = 2.75, mid = [0, 0.75, (size[3] + size[4]) / 2];
  [[shown.near, [0.75, 0.32, 0.9]], [shown.near, [-0.8, 0.3, -0.9]], [shown.far, [0.95, 0.22, 0.25]]].forEach(([list, dir], n) => {
    const { f } = raster(list, dir, S, half, mid, id, z, null), L = [0.45, 0.75, 0.48];
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const c = [0, 0, 0];
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = id[(y * 2 + b) * S + x * 2 + a];
        if (i < 0) { for (let e = 0; e < 3; e++) c[e] += 0.36; continue; }
        const t = list[i], m = [0, 1, 2].map((e) => t.v[0].n[e] + t.v[1].n[e] + t.v[2].n[e]), l = Math.hypot(...m) || 1, lit = Math.max(0, (m[0] * L[0] + m[1] * L[1] + m[2] * L[2]) / l), fr = 1 - Math.abs((m[0] * f[0] + m[1] * f[1] + m[2] * f[2]) / l);
        for (let e = 0; e < 3; e++) c[e] += (t.v[0].c[e] + t.v[1].c[e] + t.v[2].c[e]) / 3 * (0.3 + lit * 0.9) + 0.05 * fr * fr + 0.1 * lit ** 12;
      }
      for (let e = 0; e < 3; e++) img[(y * W * 3 + n * W + x) * 3 + e] = Math.min(255, Math.sqrt(c[e] / 4) * 255);
    }
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await sharp(img, { raw: { width: W * 3, height: W, channels: 3 } }).extract({ left: 0, top: 70, width: W * 3, height: 300 }).toFile(file);
}

import * as THREE from "three";
import { picture } from "./assets";
import { mulberry32 } from "./terrain";
import { quantizeMaterial } from "./geo";

/**
 * PBR surfaces. Photographed brick, plaster, tarmac and grass are laid down first; windows, joints, paint and
 * dirt go on top. Each sheet has four layers (colour, height → normal map, roughness/metalness, glow).
 */

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

function ctx2d(w: number, h: number): Ctx {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext("2d");
  if (!g) throw new Error("2D canvas is not available");
  return g;
}

const gray = (v: number): string => {
  const k = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${k},${k},${k})`;
};

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

const pick = <T,>(rnd: Rng, list: readonly T[]): T => list[Math.floor(rnd() * list.length)];

interface Paint {
  a?: string | CanvasGradient;
  h?: number;
  r?: number;
  m?: number;
  e?: string;
}

class Sheet {
  readonly a: Ctx;
  readonly h: Ctx;
  readonly m: Ctx;
  readonly e: Ctx | null;

  constructor(readonly W: number, readonly H: number, q: number, glow = false) {
    const mk = (k: number): Ctx => {
      const g = ctx2d(W * k, H * k);
      g.scale(k, k);
      return g;
    };
    this.a = mk(q);
    this.h = mk(q * 0.5);
    this.m = mk(q * 0.5);
    this.e = glow ? mk(q * 0.5) : null;
    this.rect(0, 0, W, H, { a: "#888888", h: 128, r: 0.9, m: 0, e: "#000000" });
  }

  rect(x: number, y: number, w: number, h: number, s: Paint): void {
    if (s.a !== undefined) {
      this.a.fillStyle = s.a;
      this.a.fillRect(x, y, w, h);
    }
    if (s.h !== undefined) {
      this.h.fillStyle = gray(s.h);
      this.h.fillRect(x, y, w, h);
    }
    if (s.r !== undefined) {
      this.m.fillStyle = `rgb(255,${Math.round(s.r * 255)},${Math.round((s.m ?? 0) * 255)})`;
      this.m.fillRect(x, y, w, h);
    }
    if (s.e !== undefined && this.e) {
      this.e.fillStyle = s.e;
      this.e.fillRect(x, y, w, h);
    }
  }

  /**
   * Cover the sheet with a photographed surface, `across` copies wide, shifted to an average colour so tinted
   * buildings keep their colour. `relief` is how far its bumps swing around `h`.
   */
  photo(name: string, across: number, o: { to: string; contrast?: number; h?: number; relief?: number; r?: number }): void {
    const { to, contrast = 1, h = 130, relief = 40, r = 0.86 } = o, size = this.W / across;
    const lay = (ctx: Ctx, file: string, edit: (d: Uint8ClampedArray) => void): void => {
      const k = ctx.canvas.width / this.W, n = Math.max(8, Math.round(size * k));
      const g = ctx2d(n, n);
      g.imageSmoothingQuality = "high";
      g.drawImage(picture(`surfaces/${file}.webp`), 0, 0, n, n);
      const d = g.getImageData(0, 0, n, n);
      edit(d.data);
      g.putImageData(d, 0, 0);
      for (let y = 0; y < this.H; y += size) for (let x = 0; x < this.W - 0.5; x += size) ctx.drawImage(g.canvas, x, y, size + 0.5 / k, size + 0.5 / k);
    };
    const mean = (d: Uint8ClampedArray, c: number): number => {
      let t = 0;
      for (let i = c; i < d.length; i += 4) t += d[i];
      return t / (d.length / 4);
    };
    const hex = parseInt(to.slice(1), 16), goal = [hex >> 16, (hex >> 8) & 255, hex & 255];
    lay(this.a, name, (d) => {
      for (let c = 0; c < 3; c++) {
        const m = mean(d, c), k = (goal[c] / Math.max(m, 1)) * contrast;
        for (let i = c; i < d.length; i += 4) d[i] = goal[c] + (d[i] - m) * k;
      }
    });
    lay(this.h, `${name}-d`, (d) => {
      const m = mean(d, 0);
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = h + ((d[i] - m) / 128) * relief;
    });
    lay(this.m, `${name}-d`, (d) => {
      const m = mean(d, 1);
      for (let i = 0; i < d.length; i += 4) {
        d[i + 1] = Math.min(255, r * 255 + (d[i + 1] - m) * 0.8);
        d[i] = 255;
        d[i + 2] = 0;
      }
    });
  }

  /** Per-pixel grain: keeps large flat areas from looking like plastic. */
  grain(rnd: Rng, alpha: number, bump: number): void {
    const N = 256;
    const g = ctx2d(N, N);
    const d = g.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const v = 40 + rnd() * 175;
      d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v;
      d.data[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    for (const [ctx, k, op] of [[this.a, alpha, "overlay"], [this.h, bump, "source-over"]] as const) {
      if (k <= 0) continue;
      ctx.save();
      ctx.globalAlpha = k;
      ctx.globalCompositeOperation = op;
      ctx.fillStyle = ctx.createPattern(g.canvas, "repeat") as CanvasPattern;
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }
  }

  blotches(rnd: Rng, n: number, r0: number, r1: number, colors: readonly string[]): void {
    for (let i = 0; i < n; i++) {
      const x = rnd() * this.W, y = rnd() * this.H, r = r0 + rnd() * (r1 - r0);
      const c = pick(rnd, colors);
      // Draw wrapped copies so the sheet still tiles.
      for (const ox of [-this.W, 0, this.W]) {
        for (const oy of [-this.H, 0, this.H]) {
          if (x + ox + r < 0 || x + ox - r > this.W || y + oy + r < 0 || y + oy - r > this.H) continue;
          const g = this.a.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          g.addColorStop(0, c);
          g.addColorStop(1, c.replace(/[\d.]+\)$/, "0)"));
          this.a.fillStyle = g;
          this.a.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
      }
    }
  }

  /** Rain streaks and soot, running down the wall. */
  streaks(rnd: Rng, n: number, alpha: number): void {
    for (let i = 0; i < n; i++) {
      const x = rnd() * this.W, y = rnd() * this.H, l = 60 + rnd() * 240;
      const g = this.a.createLinearGradient(0, y, 0, y + l);
      g.addColorStop(0, `rgba(24,18,14,${alpha * (0.4 + rnd() * 0.6)})`);
      g.addColorStop(1, "rgba(24,18,14,0)");
      this.a.fillStyle = g;
      this.a.fillRect(x, y, 3 + rnd() * 12, l);
    }
  }
}

function normalCanvas(src: Ctx, strength: number): Ctx {
  const { width: w, height: h } = src.canvas;
  const s = src.getImageData(0, 0, w, h).data;
  const g = ctx2d(w, h);
  const img = g.createImageData(w, h);
  const o = img.data;
  const k = strength / 255;
  for (let y = 0; y < h; y++) {
    const up = ((y - 1 + h) % h) * w, dn = ((y + 1) % h) * w, row = y * w;
    for (let x = 0; x < w; x++) {
      const nx = (s[(row + ((x - 1 + w) % w)) * 4] - s[(row + ((x + 1) % w)) * 4]) * k;
      const ny = (s[(dn + x) * 4] - s[(up + x) * 4]) * k;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (row + x) * 4;
      o[i] = (nx * l * 0.5 + 0.5) * 255;
      o[i + 1] = (ny * l * 0.5 + 0.5) * 255;
      o[i + 2] = (l * 0.5 + 0.5) * 255;
      o[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Facades                                                            */
/* ------------------------------------------------------------------ */

export type FacadeStyle =
  | "brickRed"
  | "brickTan"
  | "brickDark"
  | "stone"
  | "stucco"
  | "deco"
  | "concrete"
  | "glassBlue"
  | "glassBronze"
  | "shed";

/** Real-world size of one bay / storey and how many the sheet holds. */
export const FACADES: Record<FacadeStyle, { bay: number; floor: number; cols: number; rows: number; wall: string }> = {
  brickRed: { bay: 3.2, floor: 3.4, cols: 4, rows: 4, wall: "#93503d" },
  brickTan: { bay: 3.2, floor: 3.4, cols: 4, rows: 4, wall: "#b8956c" },
  brickDark: { bay: 3.2, floor: 3.4, cols: 4, rows: 4, wall: "#6b4c3f" },
  stone: { bay: 3.2, floor: 3.7, cols: 4, rows: 4, wall: "#cdc2ac" },
  stucco: { bay: 3.2, floor: 3.4, cols: 4, rows: 4, wall: "#e9dcc4" },
  deco: { bay: 3.2, floor: 3.4, cols: 4, rows: 4, wall: "#efe8db" },
  concrete: { bay: 3.2, floor: 3.7, cols: 4, rows: 4, wall: "#bdb7ab" },
  glassBlue: { bay: 1.6, floor: 3.9, cols: 8, rows: 8, wall: "#6f858f" },
  glassBronze: { bay: 1.6, floor: 3.9, cols: 8, rows: 8, wall: "#5a4a3c" },
  shed: { bay: 3.2, floor: 4, cols: 4, rows: 4, wall: "#a3aaa8" },
};

/** Glass is painted as a mirror tint; blinds, curtains and lamps sit behind it. */
function pane(s: Sheet, rnd: Rng, x: number, y: number, w: number, h: number, lit: boolean): void {
  const k = 0.78 + rnd() * 0.34;
  const g = s.a.createLinearGradient(x, y, x + w * 0.3, y + h);
  g.addColorStop(0, shade("#a9bac3", k));
  g.addColorStop(0.55, shade("#7b8e99", k));
  g.addColorStop(1, shade("#596973", k));
  s.rect(x, y, w, h, { a: g, r: 0.05 + rnd() * 0.07, m: 0.86, e: "#000000" });
  // A slightly different tilt per pane breaks reflections up like real glazing.
  const t = s.h.createLinearGradient(x, y, x + w * (rnd() * 2 - 1), y + h);
  t.addColorStop(0, gray(84));
  t.addColorStop(1, gray(84 + (rnd() - 0.5) * 24));
  s.h.fillStyle = t;
  s.h.fillRect(x, y, w, h);
  const what = rnd();
  if (lit) {
    // Homes glow warm, offices cooler: pick a colourway per pane, and make the
    // emissive strong enough to read as a lit room from across the street.
    const gc = pick(rnd, [[232, 176, 102], [250, 216, 152], [255, 230, 178], [178, 198, 214], [244, 186, 110]]);
    const l = s.a.createLinearGradient(0, y, 0, y + h);
    l.addColorStop(0, `rgb(${gc[0]},${gc[1]},${gc[2]})`);
    l.addColorStop(1, `rgb(${Math.round(gc[0] * 0.55)},${Math.round(gc[1] * 0.5)},${Math.round(gc[2] * 0.42)})`);
    s.rect(x, y, w, h, { a: l, r: 0.22, m: 0.3, e: `rgb(${gc[0]},${gc[1]},${gc[2]})` });
    s.rect(x + w * (0.2 + rnd() * 0.4), y + h * 0.55, w * 0.2, h * 0.45, { a: "rgba(48,36,26,0.55)", e: `rgb(${Math.round(gc[0] * 0.3)},${Math.round(gc[1] * 0.26)},${Math.round(gc[2] * 0.2)})` });
  } else if (what < 0.36) {
    const bh = h * (0.18 + rnd() * 0.55);
    s.rect(x, y, w, bh, { a: shade("#d8cfbd", 0.74 + rnd() * 0.24), r: 0.42, m: 0.12 });
    s.rect(x, y + bh - 3, w, 3, { a: "rgba(50,40,32,0.55)" });
  } else if (what < 0.56) {
    const cw = w * (0.16 + rnd() * 0.14);
    const col = shade(pick(rnd, ["#c9b9a0", "#8f4a40", "#47626b", "#d8d2c4"]), 0.85);
    s.rect(x, y, cw, h, { a: col, r: 0.45, m: 0.12 });
    s.rect(x + w - cw, y, cw, h, { a: col, r: 0.45, m: 0.12 });
  }
}

interface WindowSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  frame: string;
  bars?: "hung" | "cross" | "thirds";
  sill?: string;
  lintel?: string;
  ac?: boolean;
  lit?: boolean;
}

function windowAt(s: Sheet, rnd: Rng, o: WindowSpec): void {
  const { x, y, w, h } = o;
  const f = 6;
  if (o.lintel) {
    s.rect(x - 16, y - 31, w + 32, 21, { a: o.lintel, h: 178, r: 0.85 });
    s.rect(x - 16, y - 10, w + 32, 4, { a: "rgba(0,0,0,0.42)" });
  }
  s.rect(x - f - 3, y - f - 3, w + f * 2 + 6, h + f * 2 + 6, { a: "#231e1a", h: 62, r: 0.9 });
  s.rect(x - f, y - f, w + f * 2, h + f * 2, { a: o.frame, h: 112, r: 0.5 });
  pane(s, rnd, x, y, w, h, o.lit ?? false);
  const bar = (bx: number, by: number, bw: number, bh: number): void => s.rect(bx, by, bw, bh, { a: o.frame, h: 116, r: 0.5, e: "#000000" });
  if (o.bars === "hung") bar(x, y + h * 0.48, w, 6);
  if (o.bars === "cross") {
    bar(x + w / 2 - 3, y, 6, h);
    bar(x, y + h * 0.34, w, 5);
  }
  if (o.bars === "thirds") {
    bar(x + w / 3 - 3, y, 6, h);
    bar(x + (w * 2) / 3 - 3, y, 6, h);
  }
  const g = s.a.createLinearGradient(0, y - f, 0, y + 28);
  g.addColorStop(0, "rgba(0,0,0,0.62)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  s.rect(x - f, y - f, w + f * 2, 28 + f, { a: g });
  if (o.sill) {
    s.rect(x - 14, y + h + f, w + 28, 13, { a: o.sill, h: 194, r: 0.85 });
    s.rect(x - 12, y + h + f + 13, w + 24, 9, { a: "rgba(0,0,0,0.3)" });
  }
  if (o.ac) {
    const aw = Math.min(58, w * 0.62), ax = x + (w - aw) / 2, ay = y + h - 40;
    s.rect(ax - 2, ay - 2, aw + 4, 46, { a: "rgba(0,0,0,0.5)" });
    s.rect(ax, ay, aw, 40, { a: "#c9c5ba", h: 215, r: 0.5, m: 0.2, e: "#000000" });
    for (let k = 0; k < 6; k++) s.rect(ax + 5, ay + 6 + k * 5, aw - 10, 2, { a: "#77736a", h: 190 });
  }
}

interface MasonrySpec {
  wall: string;
  photo: string;
  /** Copies of the photo across the 12.8 m sheet. */
  across: number;
  frame: string;
  stone: string;
  paired?: boolean;
  lit: number;
}

function paintBrick(q: number, rnd: Rng, o: MasonrySpec): Sheet {
  const s = new Sheet(1024, 1024, q, true);
  s.photo(o.photo, o.across, { to: o.wall, contrast: 1.15, h: 136, relief: 46 });
  s.blotches(rnd, 22, 60, 220, ["rgba(30,18,12,0.2)", "rgba(255,226,196,0.1)"]);
  for (let r = 0; r < 4; r++) {
    s.rect(0, r * 256 + 240, 1024, 11, { a: shade(o.wall, 0.72), h: 166 });
    for (let c = 0; c < 4; c++) {
      const xs = o.paired ? [44, 150] : [76];
      for (const dx of xs) {
        windowAt(s, rnd, {
          x: c * 256 + dx,
          y: r * 256 + 50,
          w: o.paired ? 62 : 104,
          h: 154,
          frame: o.frame,
          bars: "hung",
          sill: o.stone,
          lintel: o.stone,
          ac: rnd() < 0.16,
          lit: rnd() < o.lit,
        });
      }
    }
  }
  s.streaks(rnd, 46, 0.2);
  return s;
}

function paintStone(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q, true);
  s.photo("ashlar", 4, { to: FACADES.stone.wall, contrast: 0.8, h: 136, relief: 40 });
  s.blotches(rnd, 24, 60, 240, ["rgba(60,48,36,0.1)", "rgba(255,248,230,0.1)"]);
  for (let c = 0; c < 4; c++) {
    // Fluted pilaster between the bays.
    const x = c * 256;
    s.rect(x, 0, 30, 1024, { a: "#d8ceba", h: 186 });
    s.rect(x + 226, 0, 30, 1024, { a: "#d8ceba", h: 186 });
    for (const fx of [8, 19, 235, 246]) s.rect(x + fx, 0, 4, 1024, { a: "rgba(70,58,44,0.3)", h: 150 });
    for (let r = 0; r < 4; r++) {
      windowAt(s, rnd, { x: x + 78, y: r * 256 + 26, w: 100, h: 164, frame: "#3a3f40", bars: "cross", lit: rnd() < 0.34 });
      // Carved spandrel panel under the window.
      s.rect(x + 66, r * 256 + 206, 124, 40, { a: "#c4b8a0", h: 108 });
      s.rect(x + 76, r * 256 + 213, 104, 26, { a: "#d5cab4", h: 160 });
      s.rect(x + 122, r * 256 + 217, 12, 18, { a: "#bcae94", h: 196 });
    }
  }
  s.streaks(rnd, 50, 0.16);
  return s;
}

function paintStucco(q: number, rnd: Rng, deco: boolean): Sheet {
  const s = new Sheet(1024, 1024, q, true);
  s.photo("plaster", 4, { to: deco ? FACADES.deco.wall : FACADES.stucco.wall, contrast: 2, h: 130, relief: 26, r: 0.9 });
  s.grain(rnd, 0.06, 0.03);
  s.blotches(rnd, 30, 50, 230, ["rgba(110,84,58,0.09)", "rgba(255,255,255,0.12)"]);
  for (let r = 0; r < 4; r++) {
    const y = r * 256;
    if (deco) {
      for (const dy of [214, 228, 242]) {
        s.rect(0, y + dy, 1024, 6, { a: "#fbf6ec", h: 186 });
        s.rect(0, y + dy + 6, 1024, 3, { a: "rgba(70,50,36,0.32)", h: 110 });
      }
    } else {
      s.rect(0, y + 240, 1024, 10, { a: "#f4ead6", h: 178 });
      s.rect(0, y + 250, 1024, 4, { a: "rgba(80,60,40,0.28)" });
    }
    for (let c = 0; c < 4; c++) {
      const x = c * 256;
      if (deco) {
        windowAt(s, rnd, { x: x + 34, y: y + 58, w: 188, h: 126, frame: "#5c6a6b", bars: "thirds", lit: rnd() < 0.34 });
      } else {
        for (const sx of [x + 40, x + 186]) {
          s.rect(sx, y + 52, 30, 158, { a: "#5f7f78", h: 162, r: 0.7 });
          for (let k = 0; k < 15; k++) s.rect(sx + 4, y + 57 + k * 10, 22, 3, { a: "rgba(20,34,32,0.42)", h: 140 });
        }
        windowAt(s, rnd, { x: x + 80, y: y + 56, w: 96, h: 148, frame: "#f3ece0", bars: "cross", sill: "#dccfb8", lit: rnd() < 0.34 });
      }
    }
  }
  s.streaks(rnd, 40, 0.13);
  return s;
}

function paintConcrete(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q, true);
  s.photo("concrete", 3, { to: FACADES.concrete.wall, contrast: 1.2, h: 150, relief: 24, r: 0.86 });
  s.blotches(rnd, 34, 50, 240, ["rgba(50,46,40,0.12)", "rgba(255,255,255,0.09)"]);
  for (let r = 0; r < 4; r++) {
    const y = r * 256;
    s.rect(0, y + 62, 1024, 132, { a: "#2c2a27", h: 60 });
    for (let c = 0; c < 8; c++) {
      pane(s, rnd, c * 128 + 5, y + 68, 118, 120, rnd() < 0.3);
      s.rect(c * 128 - 5, y + 62, 10, 132, { a: "#54524d", h: 120, r: 0.45, m: 0.5, e: "#000000" });
    }
    const g = s.a.createLinearGradient(0, y + 62, 0, y + 104);
    g.addColorStop(0, "rgba(0,0,0,0.6)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    s.rect(0, y + 62, 1024, 42, { a: g });
    s.rect(0, y + 194, 1024, 8, { a: "#d3cdc1", h: 196 });
    for (let c = 0; c < 4; c++) {
      s.rect(c * 256 - 2, y, 4, 62, { a: "rgba(40,36,30,0.5)", h: 90 });
      s.rect(c * 256 - 2, y + 202, 4, 54, { a: "rgba(40,36,30,0.5)", h: 90 });
    }
  }
  s.streaks(rnd, 70, 0.2);
  return s;
}

function paintCurtainWall(q: number, rnd: Rng, bronze: boolean): Sheet {
  const s = new Sheet(1024, 1024, q, true);
  const glass = bronze ? "#a58d72" : "#8fa9b8";
  const spandrel = bronze ? "#4a3a2d" : "#5d727d";
  const metal = bronze ? "#2e241c" : "#8d979b";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const x = c * 128, y = r * 128, k = 0.84 + rnd() * 0.26;
      s.rect(x, y, 128, 92, { a: shade(glass, k), r: 0.04 + rnd() * 0.05, m: 0.92, e: "#000000" });
      const t = s.h.createLinearGradient(x, y, x + 128 * (rnd() * 2 - 1), y + 92);
      t.addColorStop(0, gray(110));
      t.addColorStop(1, gray(110 + (rnd() - 0.5) * 18));
      s.h.fillStyle = t;
      s.h.fillRect(x, y, 128, 92);
      const w = rnd();
      if (w < 0.3) {
        // A lit office floor: warm or cool, glowing through the curtain wall.
        const lc = pick(rnd, ["#ffca7a", "#ffe2ae", "#d7e5ee", "#f9b968", "#fff3d0"]);
        s.rect(x + 3, y + 3, 122, 86, { a: lc, r: 0.12, m: 0.35, e: "rgb(176,128,64)" });
        if (rnd() < 0.55) s.rect(x + 10 + rnd() * 70, y + 40 + rnd() * 30, 16 + rnd() * 30, 49, { a: "rgba(60,44,30,0.5)", r: 0.2, m: 0.3, e: "rgb(70,50,28)" });
      } else if (w < 0.44) s.rect(x + 4, y + 3, 120, 18 + rnd() * 50, { a: shade(glass, k * 0.72), r: 0.3, m: 0.5 });
      s.rect(x, y + 92, 128, 36, { a: shade(spandrel, 0.94 + rnd() * 0.12), h: 122, r: 0.24, m: 0.7 });
      s.rect(x - 4, y, 8, 128, { a: metal, h: 190, r: 0.34, m: 0.8, e: "#000000" });
      s.rect(x, y + 89, 128, 5, { a: metal, h: 176, r: 0.34, m: 0.8, e: "#000000" });
      s.rect(x, y - 2, 128, 4, { a: metal, h: 176, r: 0.34, m: 0.8, e: "#000000" });
    }
  }
  s.rect(1020, 0, 4, 1024, { a: metal, h: 190, r: 0.34, m: 0.8 });
  return s;
}

function paintShed(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q, true);
  for (let i = 0; i < 64; i++) {
    const x = i * 16;
    s.rect(x, 0, 8, 1024, { a: shade(FACADES.shed.wall, 1.05), h: 176, r: 0.5, m: 0.45 });
    s.rect(x + 8, 0, 8, 1024, { a: shade(FACADES.shed.wall, 0.8), h: 104, r: 0.55, m: 0.45 });
  }
  for (let r = 0; r < 4; r++) s.rect(0, r * 256, 1024, 5, { a: "rgba(30,32,30,0.5)", h: 80 });
  s.blotches(rnd, 34, 30, 150, ["rgba(122,66,32,0.2)", "rgba(40,40,36,0.16)"]);
  s.streaks(rnd, 90, 0.24);
  s.grain(rnd, 0.12, 0.04);
  return s;
}

/* ------------------------------------------------------------------ */
/*  Street level                                                       */
/* ------------------------------------------------------------------ */

/** Cells in the shopfront atlas (4 × 2, each 6.4 m × 4.6 m). */
export const SHOP = { shops: 5, lobby: 5, home: 6, shutter: 7 } as const;

function paintShops(q: number, rnd: Rng): Sheet {
  const s = new Sheet(2048, 1024, q, true);
  const fronts = [
    { frame: "#23282c", band: "#1f2528", glow: "#f6e3bf" },
    { frame: "#7d2f26", band: "#93362a", glow: "#ffd49a" },
    { frame: "#2f5743", band: "#356650", glow: "#fbeccb" },
    { frame: "#4f3826", band: "#644730", glow: "#ffd9a6" },
    { frame: "#2c4d58", band: "#2c5866", glow: "#ffe8c6" },
  ];
  fronts.forEach((f, i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 512;
    s.rect(x, y, 512, 512, { a: f.frame, h: 150, r: 0.5 });
    s.rect(x + 6, y + 12, 500, 92, { a: f.band, h: 176, r: 0.45 });
    s.rect(x, y + 104, 512, 9, { a: "rgba(0,0,0,0.5)", h: 110 });
    for (const [gx, gw] of [[20, 158], [190, 158]] as const) {
      const g = s.a.createLinearGradient(0, y + 122, 0, y + 430);
      g.addColorStop(0, f.glow);
      g.addColorStop(0.6, shade(f.glow, 0.66));
      g.addColorStop(1, shade(f.glow, 0.36));
      s.rect(x + gx, y + 122, gw, 308, { a: g, h: 92, r: 0.08, m: 0.3, e: "rgb(96,68,40)" });
      // Stock on display.
      const n = 5 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const w = 12 + rnd() * 20, h = 40 + rnd() * 120, px = x + gx + 6 + (k / n) * (gw - 24);
        const tone = pick(rnd, ["#3c2a20", "#6b2f2a", "#2f4a50", "#8a6a3c", "#d5c8b0", "#4d5a38"]);
        s.rect(px, y + 428 - h, w, h, { a: tone, r: 0.4, m: 0.1, e: "rgb(16,10,6)" });
        if (i === 0) {
          s.a.fillStyle = tone;
          s.a.beginPath();
          s.a.arc(px + w / 2, y + 418 - h, w * 0.42, 0, 7);
          s.a.fill();
        }
      }
      if (i === 3 || i === 2) for (let k = 1; k < 4; k++) s.rect(x + gx, y + 160 + k * 62, gw, 5, { a: "#3a281b", r: 0.6, e: "rgb(10,6,3)" });
      // Diagonal sheen on the glass.
      s.a.fillStyle = "rgba(255,255,255,0.1)";
      s.a.beginPath();
      s.a.moveTo(x + gx + gw * 0.3, y + 122);
      s.a.lineTo(x + gx + gw * 0.62, y + 122);
      s.a.lineTo(x + gx + gw * 0.3, y + 430);
      s.a.lineTo(x + gx, y + 430);
      s.a.fill();
    }
    s.rect(x + 12, y + 438, 344, 66, { a: shade(f.frame, 1.25), h: 168, r: 0.5 });
    s.rect(x + 24, y + 450, 320, 42, { a: shade(f.frame, 0.85), h: 128, r: 0.5 });
    // Door.
    s.rect(x + 366, y + 122, 128, 382, { a: shade(f.frame, 1.2), h: 120, r: 0.5 });
    s.rect(x + 380, y + 134, 100, 58, { a: shade(f.glow, 0.7), r: 0.1, m: 0.3, e: "rgb(70,50,30)" });
    s.rect(x + 380, y + 204, 100, 244, { a: shade(f.glow, 0.42), h: 100, r: 0.08, m: 0.4, e: "rgb(40,28,16)" });
    s.rect(x + 386, y + 326, 7, 54, { a: "#d8b46a", h: 220, r: 0.25, m: 0.9 });
  });
  // Lobby: stone piers and tall clear glass.
  {
    const x = 512, y = 512;
    s.rect(x, y, 512, 512, { a: "#c9bda8", h: 170, r: 0.6 });
    for (const gx of [48, 288]) {
      s.rect(x + gx - 6, y + 50, 188, 456, { a: "#2a2a28", h: 80 });
      // The hall behind the glass: warm wall, lamps, a desk or armchairs, a plant.
      const g = s.a.createLinearGradient(0, y + 56, 0, y + 506), left = gx === 48;
      g.addColorStop(0, "#5e4c36");
      g.addColorStop(0.3, "#c39a63");
      g.addColorStop(0.66, "#8d6a43");
      g.addColorStop(0.7, "#4a3a2b");
      g.addColorStop(1, "#6b5a47");
      s.rect(x + gx, y + 56, 176, 450, { a: g, h: 86, r: 0.1, m: 0.3, e: "rgb(58,40,22)" });
      for (let k = 0; k < 4; k++) s.rect(x + gx + 6 + k * 44, y + 200, 34, 150, { a: k % 2 ? "rgba(70,46,26,0.5)" : "rgba(255,220,160,0.14)", r: 0.1, m: 0.2 });
      for (const k of [30, 122]) {
        s.rect(x + gx + k + 10, y + 56, 2, 76, { a: "#241c14" });
        const lamp = s.a.createRadialGradient(x + gx + k + 11, y + 146, 4, x + gx + k + 11, y + 146, 62);
        lamp.addColorStop(0, "rgba(255,236,190,0.95)");
        lamp.addColorStop(0.25, "rgba(255,214,150,0.5)");
        lamp.addColorStop(1, "rgba(255,200,130,0)");
        s.a.fillStyle = lamp;
        s.a.fillRect(x + gx, y + 84, 176, 130);
        s.rect(x + gx + k, y + 132, 22, 20, { a: "#fff0cd", r: 0.2, m: 0.1, e: "rgb(190,150,96)" });
      }
      if (left) {
        s.rect(x + gx + 14, y + 372, 132, 86, { a: "#3d2a1c", r: 0.3, m: 0.2 });
        s.rect(x + gx + 8, y + 362, 144, 12, { a: "#d9c7a2", r: 0.2, m: 0.2 });
      } else {
        for (const k of [12, 98]) {
          s.rect(x + gx + k, y + 384, 62, 50, { a: "#2f5a58", r: 0.6, m: 0.1 });
          s.rect(x + gx + k - 5, y + 418, 72, 34, { a: "#3a6d6a", r: 0.6, m: 0.1 });
        }
      }
      s.rect(x + gx + 146, y + 410, 22, 46, { a: "#c8b79c", r: 0.5, m: 0.1 });
      for (let k = 0; k < 9; k++) {
        s.a.save();
        s.a.translate(x + gx + 157, y + 410);
        s.a.rotate((k - 4) * 0.27);
        s.a.fillStyle = k % 2 ? "#37562f" : "#4d7440";
        s.a.beginPath();
        s.a.ellipse(0, -44, 7, 44, 0, 0, 7);
        s.a.fill();
        s.a.restore();
      }
      s.a.fillStyle = "rgba(226,240,250,0.13)";
      s.a.beginPath();
      s.a.moveTo(x + gx + 60, y + 56);
      s.a.lineTo(x + gx + 118, y + 56);
      s.a.lineTo(x + gx + 50, y + 506);
      s.a.lineTo(x + gx - 0, y + 506);
      s.a.lineTo(x + gx, y + 420);
      s.a.fill();
      s.rect(x + gx + 84, y + 56, 8, 450, { a: "#3a3a36", h: 130, r: 0.3, m: 0.7 });
      s.rect(x + gx, y + 170, 176, 8, { a: "#3a3a36", h: 130, r: 0.3, m: 0.7 });
    }
    s.rect(x, y, 512, 30, { a: "#b7aa93", h: 200, r: 0.6 });
  }
  // Apartment entrance.
  {
    const x = 1024, y = 512;
    s.rect(x, y, 512, 512, { a: "#bfae93", h: 150, r: 0.88 });
    for (let k = 0; k < 8; k++) s.rect(x, y + k * 64, 512, 3, { a: "rgba(60,46,32,0.4)", h: 104 });
    s.rect(x + 176, y + 92, 160, 414, { a: "#d8cab0", h: 196, r: 0.8 });
    s.rect(x + 200, y + 130, 112, 376, { a: "#3f2a1e", h: 96, r: 0.5 });
    s.rect(x + 212, y + 142, 88, 70, { a: "#e2c48e", r: 0.2, m: 0.2, e: "rgb(110,78,42)" });
    for (const dx of [214, 260]) s.rect(x + dx, y + 226, 38, 250, { a: "#54392a", h: 124, r: 0.45 });
    s.rect(x + 253, y + 212, 5, 294, { a: "#241811", h: 70 });
    for (const dx of [40, 374]) windowAt(s, rnd, { x: x + dx, y: y + 150, w: 96, h: 190, frame: "#e6dcc8", bars: "hung", sill: "#d8cab0", lintel: "#d8cab0", lit: false });
  }
  // Roll-down shutter.
  {
    const x = 1536, y = 512;
    s.rect(x, y, 512, 512, { a: "#8d867c", h: 150, r: 0.85 });
    s.rect(x + 40, y + 88, 432, 420, { a: "#4d5254", h: 90 });
    for (let k = 0; k < 26; k++) s.rect(x + 48, y + 96 + k * 16, 416, 11, { a: shade("#8e979a", 0.8 + rnd() * 0.2), h: 158, r: 0.45, m: 0.5 });
    s.a.lineWidth = 11;
    s.a.lineCap = "round";
    for (const c of ["#e2603f", "#2c8b8a", "#f3b33c"]) {
      s.a.strokeStyle = c;
      s.a.beginPath();
      let px = x + 100 + rnd() * 90, py = y + 240 + rnd() * 90;
      s.a.moveTo(px, py);
      for (let k = 0; k < 4; k++) {
        px += 60 + rnd() * 26;
        py += (rnd() - 0.5) * 120;
        s.a.quadraticCurveTo(px - 46, py - 70 + rnd() * 100, px, py);
      }
      s.a.stroke();
    }
  }
  s.streaks(rnd, 50, 0.16);
  return s;
}

export const SIGN_NAMES = [
  "SUNSET DINER", "VELA RECORDS", "SURF & SOUND", "CASA LUNA", "GOLDEN HOUR COFFEE", "LAUREL BOOKS", "TACOS EL MAR", "PALM LIQUOR",
  "METRO CINEMA", "SALT & CITRUS", "HARBOR PAWN", "OCEAN LAUNDRY", "MESA HARDWARE", "BAY CITY BIKES", "LUCKY 9 ARCADE", "ROSA'S FLOWERS",
  "NIGHT OWL DELI", "VESPER BARBERS", "CREST PHARMACY", "TIDE POOL BAR", "SOLANA BAKERY", "KEYSTONE LOANS", "NORTH PIER FISH", "ATLAS GYM",
  "CORNER GROCER", "BLUE HERON TEA", "VINTAGE ROW", "RAPID REPAIRS", "MOONLIGHT PIZZA", "FERN & FIG", "UNION TAILORS", "PACIFIC NOODLE",
] as const;

function paintSigns(q: number, rnd: Rng): Ctx {
  const g = ctx2d(1024 * q, 1280 * q);
  g.scale(q, q);
  const palettes = [
    ["#15201d", "#f6e6c6"], ["#7a2620", "#ffe9c9"], ["#f0e4cc", "#23312e"], ["#1f4a52", "#ffdf9e"],
    ["#e0a53c", "#2a1c10"], ["#27303f", "#ffb59a"], ["#ece7db", "#9b2f24"], ["#2f5643", "#f4ecd6"],
  ];
  const fonts = ['400 44px Anton, Impact, sans-serif', '800 36px Manrope, Arial, sans-serif', 'italic 700 40px Georgia, serif', '700 38px Georgia, serif'];
  g.textAlign = "center";
  g.textBaseline = "middle";
  SIGN_NAMES.forEach((name, i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 80;
    const [bg, fg] = palettes[(i * 5 + 3) % palettes.length];
    g.fillStyle = bg;
    g.fillRect(x, y, 512, 80);
    g.strokeStyle = fg;
    g.globalAlpha = 0.55;
    g.lineWidth = 2;
    if (rnd() < 0.6) g.strokeRect(x + 7, y + 7, 498, 66);
    g.globalAlpha = 1;
    g.fillStyle = fg;
    g.font = fonts[(i * 3) % fonts.length];
    g.fillText(name, x + 256, y + 43, 460);
  });
  return g;
}

/** Rooftop hoardings: eight invented adverts, 2 × 4 cells. */
function paintAds(q: number): Ctx {
  const g = ctx2d(1024 * q, 1024 * q);
  g.scale(q, q);
  const ads: Array<[string, string, string, string, string]> = [
    ["KESTREL GT", "Born for the coast road", "#f0803c", "#5b2136", "#fff3da"],
    ["SOLANA", "Sparkling blood orange", "#ffd9a0", "#e8623c", "#5a1c14"],
    ["VELA FM 98.6", "All night. All drive.", "#1c2f52", "#6a3a78", "#ffd37a"],
    ["HARBOR 3", "Small car. Big bay.", "#8fd0cc", "#2a6f78", "#0f2a2e"],
    ["THE LONG TIDE", "In cinemas now", "#0f1c24", "#23556a", "#e9efe8"],
    ["ATLAS GYM", "Lift the whole city", "#f2c230", "#d98a1e", "#201a10"],
    ["VESPER HOTEL", "Rooms with a sunset", "#f7b9a2", "#8c5a86", "#fff6e8"],
    ["SALT & CITRUS", "Dinner on the water", "#f4eddc", "#cfe0cf", "#22453c"],
  ];
  ads.forEach(([head, line, a, b, ink], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 256;
    const bg = g.createLinearGradient(x, y, x + 200, y + 256);
    bg.addColorStop(0, a);
    bg.addColorStop(1, b);
    g.fillStyle = bg;
    g.fillRect(x, y, 512, 256);
    g.save();
    g.beginPath();
    g.rect(x, y, 512, 256);
    g.clip();
    g.globalAlpha = 0.28;
    g.fillStyle = ink;
    g.beginPath();
    if (i % 3 === 0) g.arc(x + 400, y + 210, 120, 0, 7);
    else if (i % 3 === 1) for (let k = 0; k < 7; k++) g.rect(x + 300 + k * 34, y, 14, 256);
    else g.ellipse(x + 420, y + 256, 200, 90, 0, 0, 7);
    g.fill();
    g.restore();
    g.fillStyle = ink;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.font = "400 74px Anton, Impact, sans-serif";
    g.fillText(head, x + 28, y + 132, 450);
    g.font = "700 28px Manrope, Arial, sans-serif";
    g.fillText(line, x + 30, y + 184, 440);
  });
  return g;
}

/* ------------------------------------------------------------------ */
/*  Ground                                                             */
/* ------------------------------------------------------------------ */

function asphalt(s: Sheet, rnd: Rng): void {
  s.photo("asphalt", 4, { to: "#4d4d4e", contrast: 1.12, h: 128, relief: 34, r: 0.88 });
  s.blotches(rnd, 40, 40, 200, ["rgba(18,18,20,0.2)", "rgba(150,146,138,0.1)", "rgba(30,28,26,0.16)"]);
  for (let i = 0; i < 4; i++) {
    const w = 90 + rnd() * 160, h = 70 + rnd() * 200, x = rnd() * (s.W - w), y = rnd() * Math.max(1, s.H - h);
    s.rect(x, y, w, h, { a: rnd() < 0.5 ? "rgba(24,24,26,0.17)" : "rgba(128,124,118,0.07)", h: 131 });
    s.a.strokeStyle = "rgba(14,14,16,0.2)";
    s.a.lineWidth = 2;
    s.a.strokeRect(x, y, w, h);
  }
  for (let i = 0; i < 7; i++) {
    let x = rnd() * s.W, y = rnd() * s.H;
    for (const [c, col, w] of [[s.a, "rgba(16,16,18,0.4)", 1.7], [s.h, gray(82), 3]] as const) {
      c.strokeStyle = col;
      c.lineWidth = w;
    }
    s.a.beginPath();
    s.h.beginPath();
    s.a.moveTo(x, y);
    s.h.moveTo(x, y);
    for (let k = 0; k < 13; k++) {
      x += (rnd() - 0.5) * 26;
      y += 8 + rnd() * 26;
      s.a.lineTo(x, y);
      s.h.lineTo(x, y);
    }
    s.a.stroke();
    s.h.stroke();
  }
  s.grain(rnd, 0.34, 0.12);
}

const WHITE_PAINT = "#dfdcd2";
const YELLOW_PAINT = "#d6a53a";

function line(s: Sheet, rnd: Rng, x: number, y: number, w: number, h: number, col: string): void {
  // The road's own grain shows through the paint.
  s.a.globalAlpha = 0.88;
  s.rect(x, y, w, h, { a: col, h: 138, r: 0.62 });
  s.a.globalAlpha = 1;
  const n = Math.round((w * h) / 26);
  for (let i = 0; i < n; i++) s.rect(x + rnd() * w, y + rnd() * h, 0.6 + rnd() * 1.1, 0.8 + rnd() * 2.6, { a: `rgba(70,69,68,${0.12 + rnd() * 0.36})` });
  // Tyres have rubbed it thin in places.
  for (let i = 0; i < Math.max(1, (w * h) / 5200); i++) s.rect(x, y + rnd() * h * 0.9, w, Math.min(h, 6 + rnd() * 34), { a: `rgba(74,73,72,${0.05 + rnd() * 0.12})` });
}

/** Two-way street, 16 m wide × 16 m long: one lane each way plus kerbside parking. */
function paintStreet(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q);
  asphalt(s, rnd);
  for (const cx of [512 - 128, 512 + 128]) {
    for (const o of [-52, 52]) {
      const g = s.a.createLinearGradient(cx + o - 26, 0, cx + o + 26, 0);
      g.addColorStop(0, "rgba(14,14,16,0)");
      g.addColorStop(0.5, "rgba(14,14,16,0.3)");
      g.addColorStop(1, "rgba(14,14,16,0)");
      s.rect(cx + o - 26, 0, 52, 1024, { a: g });
    }
  }
  for (const x of [0, 984]) s.rect(x, 0, 40, 1024, { a: "rgba(20,18,16,0.32)" });
  line(s, rnd, 500, 0, 7, 1024, YELLOW_PAINT);
  line(s, rnd, 517, 0, 7, 1024, YELLOW_PAINT);
  for (const side of [-1, 1]) {
    const x = 512 + side * 334;
    line(s, rnd, x - 4, 0, 8, 1024, WHITE_PAINT);
    for (const y of [2, 343, 684]) line(s, rnd, side > 0 ? x : x - 84, y, 84, 7, WHITE_PAINT);
  }
  return s;
}

/** Last 7 m of a street. The junction is at the bottom of the sheet. */
function paintStreetEnd(q: number, rnd: Rng, crosswalk: boolean): Sheet {
  const s = new Sheet(1024, 448, q);
  asphalt(s, rnd);
  const m = 64;
  if (crosswalk) for (let k = 0; k < 15; k++) line(s, rnd, 18 + k * 68, 448 - 5.25 * m, 34, 3.1 * m, WHITE_PAINT);
  const stop = crosswalk ? 6.55 : 2.4;
  line(s, rnd, 20, 448 - stop * m, 474, 0.42 * m, WHITE_PAINT);
  const top = 448 - stop * m;
  if (top > 8) {
    line(s, rnd, 500, 0, 7, top, YELLOW_PAINT);
    line(s, rnd, 517, 0, 7, top, YELLOW_PAINT);
  }
  return s;
}

/** Ring road, 22 m wide × 16 m long. */
function paintRing(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q);
  asphalt(s, rnd);
  const m = 1024 / 22;
  line(s, rnd, 502, 0, 6, 1024, YELLOW_PAINT);
  line(s, rnd, 516, 0, 6, 1024, YELLOW_PAINT);
  for (const side of [-1, 1]) {
    for (const y of [60, 572]) line(s, rnd, 512 + side * 5.5 * m - 3, y, 6, 210, WHITE_PAINT);
    line(s, rnd, 512 + side * 9.6 * m - 3, 0, 6, 1024, WHITE_PAINT);
    const x = side < 0 ? 0 : 1024 - 0.9 * m;
    s.rect(x, 0, 0.9 * m, 1024, { a: "rgba(120,106,82,0.55)", h: 118 });
  }
  return s;
}

function paintPaving(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q);
  s.photo("slab", 2, { to: "#aaa59b", contrast: 0.75, h: 142, relief: 16, r: 0.88 });
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x = c * 256, y = r * 256;
      s.rect(x, y, 256, 256, { a: rnd() < 0.5 ? `rgba(40,34,28,${rnd() * 0.12})` : `rgba(255,250,240,${rnd() * 0.1})` });
      for (const [w, h] of [[256, 5], [5, 256]]) s.rect(x, y, w, h, { a: "rgba(52,47,41,0.75)", h: 92, r: 0.95 });
    }
  }
  s.blotches(rnd, 40, 20, 150, ["rgba(70,60,50,0.12)", "rgba(255,250,240,0.1)", "rgba(40,36,32,0.1)"]);
  for (let i = 0; i < 40; i++) {
    s.a.fillStyle = "rgba(44,42,40,0.42)";
    s.a.beginPath();
    s.a.arc(rnd() * 1024, rnd() * 1024, 3 + rnd() * 6, 0, 7);
    s.a.fill();
  }
  s.grain(rnd, 0.3, 0.14);
  return s;
}

function paintLawn(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q);
  s.photo("grass", 4, { to: "#5f7438", contrast: 1.05, h: 110, relief: 70, r: 0.96 });
  s.blotches(rnd, 46, 50, 190, ["rgba(134,146,72,0.18)", "rgba(44,66,28,0.24)", "rgba(150,134,84,0.16)"]);
  return s;
}

function paintPlanks(q: number, rnd: Rng): Sheet {
  const s = new Sheet(1024, 1024, q);
  const n = 28, ph = 1024 / n;
  for (let i = 0; i < n; i++) {
    const y = i * ph, tone = shade("#a68158", 0.78 + rnd() * 0.36);
    s.rect(0, y, 1024, ph, { a: "#2a1d13", h: 60, r: 0.9 });
    s.rect(0, y + 2, 1024, ph - 4, { a: tone, h: 146 + rnd() * 12, r: 0.78 });
    for (let k = 0; k < 9; k++) s.rect(rnd() * 700, y + 4 + rnd() * (ph - 9), 120 + rnd() * 420, 1.2, { a: `rgba(52,32,18,${0.1 + rnd() * 0.22})`, h: 132 });
    const j = rnd() * 1024;
    s.rect(j, y, 3, ph, { a: "#2a1d13", h: 60 });
    for (const x of [j - 12, j + 14, 512]) s.rect(x, y + ph * 0.3, 4, 4, { a: "#3a3632", h: 100 });
  }
  s.blotches(rnd, 26, 60, 210, ["rgba(230,214,188,0.14)", "rgba(50,34,22,0.14)"]);
  s.grain(rnd, 0.2, 0.08);
  return s;
}

function paintRoof(q: number, rnd: Rng): Sheet {
  const s = new Sheet(512, 512, q);
  s.photo("gravel", 2, { to: "#b7b1a6", contrast: 1.2, h: 128, relief: 50, r: 0.95 });
  s.blotches(rnd, 26, 30, 140, ["rgba(60,54,48,0.2)", "rgba(255,255,255,0.12)"]);
  for (const x of [0, 170, 341]) s.rect(x, 0, 5, 512, { a: "rgba(60,56,50,0.42)", h: 160 });
  s.grain(rnd, 0.42, 0.36);
  return s;
}

/** Smooth painted / dressed stone, near white; tinted by vertex colour. */
function paintTrim(q: number, rnd: Rng): Sheet {
  const s = new Sheet(512, 512, q);
  s.photo("smooth", 1, { to: "#e6e3dc", contrast: 1.3, h: 128, relief: 20, r: 0.8 });
  s.blotches(rnd, 20, 30, 150, ["rgba(90,78,64,0.12)", "rgba(255,255,255,0.12)"]);
  s.streaks(rnd, 16, 0.12);
  s.grain(rnd, 0.1, 0.06);
  return s;
}

/** Tree bark, near white; tinted by vertex colour. */
function paintBark(q: number): Sheet {
  const s = new Sheet(512, 512, q);
  s.photo("bark", 1, { to: "#d8d2c8", contrast: 1.7, h: 128, relief: 90, r: 0.95 });
  return s;
}

/* ------------------------------------------------------------------ */
/*  Open country                                                       */
/* ------------------------------------------------------------------ */

/** Photographed grass, sand, dry earth and rock, blended by the weights the terrain carries and tinted by its colours. */
function countryMaterial(aniso: number): THREE.MeshStandardMaterial {
  const layer = (name: string): { map: THREE.Texture; mean: THREE.Vector3 } => {
    const map = new THREE.Texture(picture(`surfaces/${name}.webp`) as HTMLImageElement);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = aniso;
    map.needsUpdate = true;
    const g = ctx2d(16, 16);
    g.imageSmoothingQuality = "high";
    g.drawImage(picture(`surfaces/${name}.webp`), 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data, c = new THREE.Color(), m = new THREE.Vector3();
    for (let i = 0; i < d.length; i += 4) {
      c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace);
      m.add(new THREE.Vector3(c.r, c.g, c.b).multiplyScalar(4 / d.length));
    }
    return { map, mean: m };
  };
  const names = ["hillGrass", "sand", "dry", "rock"], layers = names.map(layer);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    layers.forEach((l, i) => {
      s.uniforms[`uLand${i}`] = { value: l.map };
      s.uniforms[`uMean${i}`] = { value: l.mean };
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aLand; varying vec3 vLand; varying vec3 vSpot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLand = aLand; vSpot = position;\n#ifdef USE_INSTANCING\nvSpot = (instanceMatrix * vec4(position, 1.0)).xyz;\n#endif");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vLand; varying vec3 vSpot; float landLum, crag;
        ${names.map((_, i) => `uniform sampler2D uLand${i}; uniform vec3 uMean${i};`).join("\n")}
        // Near detail, a turned larger copy against visible repeats, and a very large one for patches on the hills.
        vec3 land(sampler2D t, vec3 mean, vec2 p, float size, float far) {
          vec3 a = texture2D(t, p / size).rgb, b = texture2D(t, mat2(0.8, 0.6, -0.6, 0.8) * p / (size * 5.3)).rgb, c = texture2D(t, mat2(0.6, -0.8, 0.8, 0.6) * p / (size * 27.0)).rgb;
          return mix(a, b, 0.35 + 0.4 * far) / mean * mix(vec3(1.0), c / mean, 0.55);
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          float far = smoothstep(20.0, 260.0, vViewPosition.z);
          vec3 w = clamp(vLand, 0.0, 1.0);
          vec3 flank = abs(normalize(cross(dFdx(vSpot), dFdy(vSpot))));
          vec2 cliff = flank.x > flank.z ? vSpot.zy : vSpot.xy;
          vec3 k = land(uLand0, uMean0, vSpot.xz, 3.4, far);
          k = mix(k, land(uLand2, uMean2, vSpot.xz, 4.0, far), w.z);
          k = mix(k, land(uLand1, uMean1, vSpot.xz, 3.0, far), w.x);
          float worn = dot(k, vec3(0.333));
          vec2 stone = mix(vSpot.xz, cliff, step(flank.y, 0.72));
          vec3 grit = mix(texture2D(uLand3, mat2(0.28, 0.96, -0.96, 0.28) * stone / 2.3).rgb / uMean3, vec3(1.0), smoothstep(8.0, 60.0, vViewPosition.z) * 0.8);
          k = mix(k, land(uLand3, uMean3, stone, 7.0, far) * mix(vec3(1.0), grit, 0.7), smoothstep(0.2, 0.8, w.y + (worn - 1.0) * 0.35));
          landLum = dot(k, vec3(0.333));
          // The same rock again at the size of boulders and of whole buttresses, as height in metres.
          vec2 face = mix(vSpot.xz, cliff, step(flank.y, 0.72));
          crag = smoothstep(0.25, 0.85, w.y) * (texture2D(uLand3, face / 31.0, 3.6).g / uMean3.g * 0.9 + texture2D(uLand3, mat2(0.6, -0.8, 0.8, 0.6) * face / 118.0, 3.2).g / uMean3.g * 3.0);
          diffuseColor.rgb *= mix(k, vec3(landLum), 0.62);
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          // Bumps from the photo's own light and dark.
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px);
          float det = dot(px, r1) * faceDirection, near = 0.06 * smoothstep(90.0, 8.0, vViewPosition.z);
          // A limit on the tilt keeps single grains from turning black.
          vec3 tilt = near * (dFdx(landLum) * r1 + dFdy(landLum) * r2) / (abs(det) + 1e-9);
          tilt *= 0.55 / (0.55 + length(tilt));
          vec3 rough = (dFdx(crag) * r1 + dFdy(crag) * r2) / (abs(det) + 1e-9);
          // Up close those blocks are too coarse to be stone: the photo's own detail takes over.
          tilt += rough * mix(0.16, 0.8, smoothstep(18.0, 130.0, vViewPosition.z)) / (0.8 + length(rough));
          normal = normalize(normal - sign(det) * tilt);
        }`);
  };
  mat.customProgramCacheKey = () => "country";
  return mat;
}

/* ------------------------------------------------------------------ */
/*  Foliage cut-outs                                                   */
/* ------------------------------------------------------------------ */

/** Alpha texture whose transparent pixels carry leaf colour, so edges never go black. */
function cutout(g: Ctx, bleed: readonly [number, number, number]): THREE.DataTexture {
  const { width: w, height: h } = g.canvas;
  const d = g.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4, a = d[i + 3];
      out[o] = a ? d[i] : bleed[0];
      out[o + 1] = a ? d[i + 1] : bleed[1];
      out[o + 2] = a ? d[i + 2] : bleed[2];
      out[o + 3] = a;
    }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function leafSheet(rnd: Rng): THREE.DataTexture {
  const g = ctx2d(512, 512);
  g.strokeStyle = "#5a4630";
  g.lineWidth = 5;
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rnd();
    g.beginPath();
    g.moveTo(256, 256);
    g.quadraticCurveTo(256 + Math.cos(a) * 90, 256 + Math.sin(a) * 90 + 20, 256 + Math.cos(a) * 190, 256 + Math.sin(a) * 190);
    g.stroke();
  }
  const leaves = picture("surfaces/leaves.webp"), cell = leaves.width / 3;
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 212, l = 34 + rnd() * 24, k = Math.floor(rnd() * 9);
    g.save();
    g.translate(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
    g.rotate(a + Math.PI / 2 + (rnd() - 0.5) * 1.9);
    // Leaves tilt away from the viewer by different amounts, and the inner ones sit in shade.
    g.scale(0.45 + rnd() * 0.5, 1);
    g.filter = `brightness(${(0.5 + (i / 260) * 0.4 + rnd() * 0.18).toFixed(2)}) saturate(${(0.62 + rnd() * 0.2).toFixed(2)})`;
    g.drawImage(leaves, (k % 3) * cell, Math.floor(k / 3) * cell, cell, cell, -l / 2, -l, l, l);
    g.restore();
  }
  return cutout(g, [92, 118, 54]);
}

/** Feather-shaped blade, base at the bottom. Used for palm fronds and conifer boughs. */
function featherSheet(rnd: Rng, conifer: boolean): THREE.DataTexture {
  const W = 256, H = conifer ? 512 : 1024;
  const g = ctx2d(W, H);
  const greens = conifer ? ["#3b5a34", "#4a6b3c", "#2f4a2b", "#577a45"] : ["#5f7d3e", "#4e6b34", "#76904c", "#425f2d", "#8a9455"];
  g.lineCap = "round";
  const step = conifer ? 8 : 8;
  for (let y = H - 8; y > 10; y -= step) {
    const t = 1 - y / H;
    const env = conifer ? Math.min(1, (1 - t) * 1.25) * 0.9 : Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.08 + t * 0.92)), 0.55);
    for (const side of [-1, 1]) {
      const l = 118 * env * (0.74 + rnd() * 0.28);
      g.strokeStyle = pick(rnd, greens);
      g.lineWidth = conifer ? 5 : 4 + rnd() * 1.6;
      g.beginPath();
      g.moveTo(W / 2, y);
      g.quadraticCurveTo(W / 2 + side * l * 0.6, y - l * 0.3, W / 2 + side * l, y - l * (conifer ? 0.45 : 0.72));
      g.stroke();
    }
  }
  g.strokeStyle = conifer ? "#5b4330" : "#9aa65a";
  g.lineWidth = conifer ? 6 : 8;
  g.beginPath();
  g.moveTo(W / 2, H);
  g.lineTo(W / 2, 14);
  g.stroke();
  return cutout(g, conifer ? [62, 88, 50] : [92, 132, 60]);
}

/* ------------------------------------------------------------------ */
/*  Library                                                            */
/* ------------------------------------------------------------------ */

/** Clock for the ripples; the world moves it on. */
export const poolTime = { value: 0 };

/** Shallow clear water: a tiled floor seen through moving ripples, with sunlight playing over it. */
function poolMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uPool = poolTime;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPool;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPool = (modelMatrix * vec4(position, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vPool; uniform float uPool;
        vec2 ripple(vec2 p) {
          vec2 g = vec2(0.0), d = vec2(0.8, 0.6); float f = 2.1, a = 0.05;
          for (int i = 0; i < 6; i++) { g += d * a * cos(dot(p, d) * f + uPool * (1.0 + f * 0.45) + float(i) * 1.7); d = mat2(0.36, 0.93, -0.93, 0.36) * d; f *= 1.5; a *= 0.86; }
          return g;
        }`)
      .replace("#include <map_fragment>", `
        vec2 wv = ripple(vPool.xz);
        vec3 eye = normalize(cameraPosition - vPool);
        vec2 floorAt = vPool.xz - eye.xz / max(eye.y, 0.3) * 0.35 + wv * 0.55;
        vec2 cell = floorAt / 0.3, px = fwidth(cell) + 0.001, e = abs(fract(cell) - 0.5);
        vec2 joint = smoothstep(vec2(0.46) - px, vec2(0.46) + px, e) * clamp(1.0 - px * 1.6, 0.0, 1.0);
        float tone = fract(sin(dot(floor(cell), vec2(12.99, 78.23))) * 43758.5);
        vec3 bed = mix(vec3(0.10, 0.29, 0.32), vec3(0.17, 0.39, 0.41), mix(0.5, tone, clamp(1.0 - px.x, 0.0, 1.0)));
        bed = mix(bed, vec3(0.34, 0.47, 0.46), max(joint.x, joint.y) * 0.55);
        vec2 q = floorAt * 2.4 + wv * 3.0;
        float play = 1.0 - abs(sin(q.x + sin(q.y * 1.3 + uPool * 0.7) * 1.4)) * 0.5 - abs(sin(q.y * 1.1 + sin(q.x * 0.9 - uPool * 0.6) * 1.5)) * 0.5;
        diffuseColor.rgb = bed * (0.85 + pow(play, 3.0) * 1.1);`)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(normalize(vec3(-wv.x, 1.0, -wv.y)), 0.0)).xyz);");
  };
  return mat;
}

/**
 * Billboard-impostor silhouettes for distant vegetation: near-white shapes so
 * the per-instance tint carries the colour, alpha-tested onto crossed cards.
 */
function cardTexture(kind: "broad" | "palm" | "pine"): THREE.CanvasTexture {
  const g = ctx2d(256, 256);
  const ellipse = (x: number, y: number, rx: number, ry: number, style: string): void => {
    g.fillStyle = style;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  if (kind === "broad") {
    g.fillStyle = "#8a7a63";
    g.beginPath();
    g.moveTo(121, 256); g.lineTo(135, 256); g.lineTo(131, 148); g.lineTo(125, 148);
    g.closePath(); g.fill();
    g.strokeStyle = "#7a6a54"; g.lineWidth = 4;
    for (const [x, y] of [[96, 92], [128, 66], [162, 90]] as const) {
      g.beginPath(); g.moveTo(128, 152); g.lineTo(x, y + 22); g.stroke();
    }
    ellipse(128, 92, 74, 54, "#7fae62");
    ellipse(86, 108, 48, 36, "#6d9a54");
    ellipse(170, 104, 50, 38, "#749f59");
    ellipse(106, 68, 44, 34, "#93bd74");
    ellipse(152, 64, 46, 36, "#89b56b");
    for (const [x, y, r] of [[96, 84, 16], [150, 100, 19], [120, 118, 14], [166, 78, 12], [88, 124, 12], [140, 66, 13]] as const)
      ellipse(x, y, r, r * 0.75, "rgba(46,74,38,0.5)");
    for (const [x, y, r] of [[104, 76, 11], [146, 88, 9], [122, 58, 10], [168, 108, 8]] as const)
      ellipse(x, y, r, r * 0.7, "rgba(205,228,175,0.5)");
  } else if (kind === "palm") {
    g.strokeStyle = "#9b8a70"; g.lineWidth = 10; g.lineCap = "round";
    g.beginPath(); g.moveTo(142, 256); g.quadraticCurveTo(152, 182, 120, 110); g.stroke();
    g.strokeStyle = "#b3a28a"; g.lineWidth = 5;
    g.beginPath(); g.moveTo(140, 256); g.quadraticCurveTo(149, 185, 121, 112); g.stroke();
    const topX = 120, topY = 104;
    for (let k = 0; k <= 10; k++) {
      const a = -Math.PI + (k / 10) * Math.PI * 0.92 + 0.22;
      const len = 78 + (k % 3) * 12;
      const tipX = topX + Math.cos(a) * len, tipY = topY + Math.sin(a) * 44 + 30;
      g.strokeStyle = "rgba(52,84,40,0.6)"; g.lineWidth = 7;
      g.beginPath(); g.moveTo(topX, topY + 4); g.quadraticCurveTo(topX + (tipX - topX) * 0.5, topY - 16, tipX, tipY + 3); g.stroke();
      g.strokeStyle = "#5e8f47"; g.lineWidth = 6;
      g.beginPath(); g.moveTo(topX, topY); g.quadraticCurveTo(topX + (tipX - topX) * 0.5, topY - 20, tipX, tipY); g.stroke();
    }
    ellipse(topX - 7, topY + 6, 6, 6, "#8a7a5c");
    ellipse(topX + 6, topY + 8, 5, 5, "#97835f");
    ellipse(topX, topY + 13, 5, 5, "#847354");
  } else {
    g.fillStyle = "#7d6c56";
    g.fillRect(124, 204, 8, 52);
    const tiers: Array<readonly [number, number, number]> = [[218, 64, 150], [184, 52, 118], [148, 40, 88], [114, 27, 56]];
    for (const [base, half, top] of tiers) {
      g.fillStyle = "#688f52";
      g.beginPath(); g.moveTo(128 - half, base); g.lineTo(128 + half, base); g.lineTo(128, top); g.closePath(); g.fill();
      g.fillStyle = "rgba(44,70,36,0.5)";
      g.beginPath(); g.moveTo(128, base); g.lineTo(128 + half, base); g.lineTo(128, top); g.closePath(); g.fill();
      g.strokeStyle = "rgba(190,215,160,0.55)"; g.lineWidth = 3;
      g.beginPath(); g.moveTo(128 - half, base); g.lineTo(128, top); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Trim sheet: a stone cornice/parapet band (cap, block joints, dentil course)
 *  drawn once and tiled along rooflines, so parapets gain profile detail with
 *  no extra geometry. One texture repeat spans one 3.2 m bay. */
function trimSheetTexture(): THREE.CanvasTexture {
  const g = ctx2d(512, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, "#e2dac8");
  grad.addColorStop(0.35, "#cbc1ab");
  grad.addColorStop(0.75, "#bfb399");
  grad.addColorStop(1, "#a99a7e");
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 128);
  // Stone block joints (one block per 64 px, staggered rows).
  g.fillStyle = "rgba(72,62,46,0.4)";
  for (let x = 0; x <= 512; x += 64) g.fillRect(x, 14, 2, 114);
  g.fillRect(0, 66, 512, 2);
  for (let x = 32; x <= 512; x += 64) g.fillRect(x, 14, 2, 52);
  // Dentil course: dark slots with a lit lip above.
  for (let x = 4; x < 512; x += 16) {
    g.fillStyle = "rgba(58,50,38,0.6)";
    g.fillRect(x, 88, 8, 22);
    g.fillStyle = "rgba(238,230,214,0.5)";
    g.fillRect(x, 84, 8, 3);
  }
  // Weathering: cap highlight, shadow under the cap, grime at the foot.
  g.fillStyle = "#efe8d6";
  g.fillRect(0, 0, 512, 9);
  g.fillStyle = "rgba(60,52,40,0.45)";
  g.fillRect(0, 9, 512, 5);
  const grime = g.createLinearGradient(0, 108, 0, 128);
  grime.addColorStop(0, "rgba(52,46,36,0)");
  grime.addColorStop(1, "rgba(52,46,36,0.4)");
  g.fillStyle = grime;
  g.fillRect(0, 108, 512, 20);
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export interface ArtLibrary {
  /** Materials for the static city mesh, keyed by the names used in ChunkedGeo. */
  city: Record<string, THREE.MeshStandardMaterial>;
  /** Facade materials with lit windows painted in: brighter after dark. */
  lit: THREE.MeshStandardMaterial[];
  terrain: THREE.MeshStandardMaterial;
  pool: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  leaf: THREE.Texture;
  frond: THREE.Texture;
  bough: THREE.Texture;
  /** Billboard-impostor silhouettes for distant trees, palms and pines. */
  treeCard: THREE.Texture;
  palmCard: THREE.Texture;
  pineCard: THREE.Texture;
  low: boolean;
}

export function buildArtLibrary(renderer: THREE.WebGLRenderer, low: boolean): ArtLibrary {
  const q = low ? 0.5 : 1, fine = low ? 0.5 : 1.5;
  const aniso = low ? 2 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = (g: Ctx, srgb: boolean): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(g.canvas);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    return t;
  };
  const lit: THREE.MeshStandardMaterial[] = [];
  const pbr = (s: Sheet, bump: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => {
    const orm = tex(s.m, false);
    const m = new THREE.MeshStandardMaterial({
      map: tex(s.a, true),
      roughnessMap: orm,
      metalnessMap: orm,
      roughness: 1,
      metalness: 1,
      vertexColors: true,
      ...(low ? {} : { normalMap: tex(normalCanvas(s.h, bump), false) }),
      ...(s.e ? { emissiveMap: tex(s.e, true), emissive: new THREE.Color(0xffffff), emissiveIntensity: 1 } : {}),
      ...extra,
    });
    if (s.e) lit.push(m);
    return m;
  };
  const r = (n: number): Rng => mulberry32(n);
  const plain = new Sheet(1024, 1024, fine);
  plain.photo("whiteBrick", 8, { to: "#c4bdb3", contrast: 1.1, h: 136, relief: 40 });
  plain.streaks(r(6), 60, 0.2);

  const signs = tex(paintSigns(low ? 0.75 : 1, r(31)), true);
  const ads = tex(paintAds(low ? 0.5 : 1), true);
  const flat = (map: THREE.Texture, glow: number): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0, vertexColors: true, emissiveMap: map, emissive: new THREE.Color(0xffffff), emissiveIntensity: glow });

  const city: Record<string, THREE.MeshStandardMaterial> = {
    brickRed: pbr(paintBrick(fine, r(11), { wall: FACADES.brickRed.wall, photo: "brickRed", across: 8, frame: "#e8dfcf", stone: "#cbbda4", lit: 0.38 }), 2.6),
    brickTan: pbr(paintBrick(fine, r(12), { wall: FACADES.brickTan.wall, photo: "brickTan", across: 8, frame: "#3d4a40", stone: "#d9cbb0", paired: true, lit: 0.38 }), 2.6),
    brickDark: pbr(paintBrick(fine, r(13), { wall: FACADES.brickDark.wall, photo: "brickDark", across: 8, frame: "#c9c0ae", stone: "#a5937c", lit: 0.38 }), 2.6),
    stone: pbr(paintStone(fine, r(14)), 2.8),
    stucco: pbr(paintStucco(q, r(15), false), 2.2),
    deco: pbr(paintStucco(q, r(16), true), 2.2),
    concrete: pbr(paintConcrete(q, r(17)), 2.6),
    glassBlue: pbr(paintCurtainWall(q, r(18), false), 1.6),
    glassBronze: pbr(paintCurtainWall(q, r(19), true), 1.6),
    shed: pbr(paintShed(q, r(20)), 3),
    plain: pbr(plain, 2.4),
    shop: pbr(paintShops(q, r(21)), 2),
    sign: flat(signs, 0.22),
    ad: flat(ads, 0.18),
    trim: pbr(paintTrim(q, r(22)), 1.4),
    trimSheet: new THREE.MeshStandardMaterial({ map: trimSheetTexture(), vertexColors: true, roughness: 0.85 }),
    roof: pbr(paintRoof(q, r(23)), 1.6),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.62 }),
    street: pbr(paintStreet(fine, r(24)), 1.5),
    streetEnd: pbr(paintStreetEnd(fine, r(25), true), 1.5),
    streetStop: pbr(paintStreetEnd(fine, r(26), false), 1.5),
    ring: pbr(paintRing(fine, r(27)), 1.5),
    asphalt: pbr((() => { const s = new Sheet(1024, 1024, fine); asphalt(s, r(28)); return s; })(), 1.5),
    paving: pbr(paintPaving(fine, r(29)), 1.7),
    lawn: pbr(paintLawn(fine, r(30)), 2.4),
    plank: pbr(paintPlanks(q, r(32)), 2.2),
  };
  // Static city geometry ships quantized (uint16 positions, int8 normals);
  // the matching dequantization is chained into every city material.
  for (const m of Object.values(city)) quantizeMaterial(m);
  return {
    city,
    lit,
    terrain: countryMaterial(aniso),
    pool: poolMaterial(),
    bark: pbr(paintBark(q), 2.4),
    leaf: leafSheet(r(34)),
    frond: featherSheet(r(35), false),
    bough: featherSheet(r(36), true),
    treeCard: cardTexture("broad"),
    palmCard: cardTexture("palm"),
    pineCard: cardTexture("pine"),
    low,
  };
}

/* ------------------------------------------------------------------ */
/*  Landmark lettering                                                 */
/* ------------------------------------------------------------------ */

export interface SignOptions {
  w?: number;
  h?: number;
  bg?: string;
  fg?: string;
  accent?: string;
  border?: string;
  transparent?: boolean;
  sub?: string;
}

/** One-off painted sign used by landmarks (pier, hillside letters, hotels). */
/** Every painted sign, so the whole city of them can glow harder after dark. */
export const signGlow: THREE.MeshStandardMaterial[] = [];

/** The glow a sign keeps in daylight; night multiplies it. */
export const SIGN_GLOW_DAY = 0.16;

export function makeSignMaterial(text: string, o: SignOptions = {}): THREE.MeshStandardMaterial {
  const W = o.w ?? 1024, H = o.h ?? 256;
  const g = ctx2d(W, H);
  if (!o.transparent) {
    g.fillStyle = o.bg ?? "#13201d";
    g.fillRect(0, 0, W, H);
  }
  if (o.border) {
    g.strokeStyle = o.border;
    g.lineWidth = H * 0.03;
    g.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H - H * 0.12);
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = o.fg ?? "#f4ead8";
  g.font = `400 ${Math.round(H * (o.sub ? 0.54 : 0.7))}px Anton, Impact, sans-serif`;
  g.fillText(text, W / 2, H * (o.sub ? 0.43 : 0.53), W * 0.86);
  if (o.sub) {
    g.fillStyle = o.accent ?? o.fg ?? "#f4ead8";
    g.font = `800 ${Math.round(H * 0.11)}px Manrope, Arial, sans-serif`;
    g.fillText(o.sub, W / 2, H * 0.83, W * 0.8);
  }
  const map = new THREE.CanvasTexture(g.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({
    map,
    transparent: o.transparent ?? false,
    alphaTest: o.transparent ? 0.15 : 0,
    side: o.transparent ? THREE.DoubleSide : THREE.FrontSide,
    roughness: 0.6,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: map,
    emissiveIntensity: SIGN_GLOW_DAY,
  });
  signGlow.push(m);
  return m;
}

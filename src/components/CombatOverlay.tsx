import { useEffect, useRef } from "react";
import type { CombatView, OpenWorldGame } from "@/game/engine";

const SIZE = 340;
const CREAM = "246,238,220";
const FOE = "255,96,66";
const GOLD = "255,196,92";
const HIT = { body: CREAM, head: GOLD, kill: FOE } as const;

function draw(g: CanvasRenderingContext2D, v: CombatView, height: number): void {
  const c = SIZE / 2;
  g.clearRect(0, 0, SIZE, SIZE);
  g.lineCap = "round";
  const line = (x0: number, y0: number, x1: number, y1: number, rgb: string, alpha: number, w: number): void => {
    // Dark underlay keeps the reticle readable against sky and sand.
    for (const [style, width] of [[`rgba(8,12,10,${alpha * 0.6})`, w + 2.2], [`rgba(${rgb},${alpha})`, w]] as const) {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
  };
  const ring = (r: number, from: number, to: number, rgb: string, alpha: number, w: number): void => {
    for (const [style, width] of [[`rgba(8,12,10,${alpha * 0.55})`, w + 2.2], [`rgba(${rgb},${alpha})`, w]] as const) {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      g.arc(c, c, r, from, to);
      g.stroke();
    }
  };

  if (v.on) {
    const r = Math.min(150, Math.max(3, v.spread * height)), rgb = v.over === "foe" ? FOE : v.over === "person" ? GOLD : CREAM;
    const alpha = v.reload > 0 ? 0.3 : 0.92;
    if (v.over === "blocked") {
      // Something is in front of the gun: the shot won't get there.
      for (const s of [-1, 1]) line(c - 5, c - 5 * s, c + 5, c + 5 * s, FOE, 0.9, 1.8);
    } else {
      g.fillStyle = `rgba(8,12,10,${alpha * 0.6})`;
      g.beginPath();
      g.arc(c, c, 2.6, 0, 7);
      g.fill();
      g.fillStyle = `rgba(${rgb},${alpha})`;
      g.beginPath();
      g.arc(c, c, 1.5, 0, 7);
      g.fill();
    }
    if (v.weapon === "shotgun") for (let k = 0; k < 4; k++) ring(r, (k * Math.PI) / 2 + 0.32, ((k + 1) * Math.PI) / 2 - 0.32, rgb, alpha * 0.85, 1.8);
    else {
      const len = v.weapon === "smg" ? 6 : 8;
      for (const [x, y] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
        // The sub-machine gun leaves the top open so its climb is easy to read.
        if (v.weapon === "smg" && y === -1) continue;
        line(c + x * (r + 3), c + y * (r + 3), c + x * (r + 3 + len), c + y * (r + 3 + len), rgb, alpha, 1.8);
      }
    }
    if (v.reload > 0) {
      ring(24, 0, Math.PI * 2, CREAM, 0.16, 2.4);
      ring(24, -Math.PI / 2, -Math.PI / 2 + v.reload * Math.PI * 2, GOLD, 0.95, 2.4);
    } else if (v.empty) ring(24, 0, Math.PI * 2, FOE, 0.55, 1.8);
  }

  if (v.hit > 0) {
    const rgb = HIT[v.hitKind], pop = v.hitKind === "body" ? 0 : 3, a = Math.min(1, v.hit * 1.5), from = 5 + pop + (1 - v.hit) * 5, to = from + 7 + pop;
    for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) line(c + x * from, c + y * from, c + x * to, c + y * to, rgb, a, v.hitKind === "kill" ? 3 : 2.2);
  }

  for (const h of v.hurt) {
    // Wedges around the centre point at whoever is doing the damage.
    const a = h.angle - Math.PI / 2, w = 0.3;
    const grad = g.createRadialGradient(c, c, 88, c, c, 122);
    grad.addColorStop(0, `rgba(255,70,42,${0.95 * Math.min(1, h.life * 1.6)})`);
    grad.addColorStop(1, "rgba(190,20,8,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(c, c, 122, a - w, a + w);
    g.arc(c, c, 92, a + w * 0.72, a - w * 0.72, true);
    g.fill();
  }
}

/** Crosshair, hit markers and damage direction, redrawn every frame straight from the game. */
export default function CombatOverlay({ game }: { game: OpenWorldGame }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current, g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = SIZE * ratio;
    g.scale(ratio, ratio);
    let raf = 0;
    const tick = (): void => {
      raf = requestAnimationFrame(tick);
      draw(g, game.getCombatView(), window.innerHeight);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ width: SIZE, height: SIZE }} />;
}

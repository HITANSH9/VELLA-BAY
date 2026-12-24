import { useEffect, useRef } from "react";
import type { OpenWorldGame } from "@/game/engine";
import { HELIPADS, MAP_EXTENT, VENUES } from "@/game/layout";
import { drawArrow, drawMeal, drawNorth, drawPad, drawPin, drawPistol, drawRoute, getBaseMap } from "@/game/mapcanvas";

/** Metres from the centre to the edge of the dial. */
const REACH = 118;
/** How far down the dial the player sits, leaving more room for what is ahead. */
const LOW = 0.64;

/** Live crop of the city chart that turns with the player: whatever is ahead is at the top. */
export default function Minimap({ game }: { game: OpenWorldGame }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    let raf = 0, last = 0, up = game.getMapSnapshot().ahead;
    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw);
      if (now - last < 15) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const size = Math.round((canvas.clientWidth || 178) * Math.min(window.devicePixelRatio || 1, 2));
      if (canvas.width !== size) canvas.width = canvas.height = size;
      const s = game.getMapSnapshot(), k = size / (REACH * 2);
      // Follow turns closely, but swing round rather than jump when getting in or out of a car.
      up += Math.atan2(Math.sin(s.ahead - up), Math.cos(s.ahead - up)) * (1 - Math.exp(-14 * dt));
      const turn = up - Math.PI, cos = Math.cos(turn), sin = Math.sin(turn), px = size / 2, py = size * LOW;
      const to = (x: number, z: number): [number, number] => {
        const dx = (x - s.x) * k, dz = (z - s.z) * k;
        return [px + dx * cos - dz * sin, py + dx * sin + dz * cos];
      };
      const shown = (x: number, y: number, pad: number): boolean => x > -pad && y > -pad && x < size + pad && y < size + pad;
      /** Pulls an off-dial point back along its bearing from the player, to the edge of the dial. */
      const low = size * (s.waypoint ? 0.8 : 0.92);
      const hold = (x: number, y: number): [number, number, boolean] => {
        const dx = x - px, dy = y - py, rim = size * 0.08;
        const f = Math.min(1, (px - rim) / Math.abs(dx || 1e-6), (dy > 0 ? low - py : py - rim) / Math.abs(dy || 1e-6));
        return [px + dx * f, py + dy * f, f < 1];
      };
      g.fillStyle = "#24586a";
      g.fillRect(0, 0, size, size);
      g.save();
      g.translate(px, py);
      g.rotate(turn);
      g.scale(k, k);
      g.imageSmoothingQuality = "high";
      g.drawImage(getBaseMap(), -MAP_EXTENT - s.x, -MAP_EXTENT - s.z, MAP_EXTENT * 2, MAP_EXTENT * 2);
      g.restore();
      if (s.route) drawRoute(g, s.route, to, size * 0.034);
      const dots = (list: Array<[number, number]>, col: string, r: number): void => {
        g.fillStyle = col;
        for (const [x, z] of list) {
          const [a, b] = to(x, z);
          if (!shown(a, b, r * size)) continue;
          g.beginPath();
          g.arc(a, b, r * size, 0, 7);
          g.fill();
        }
      };
      dots(s.parked, "rgba(30,36,38,0.5)", 0.011);
      dots(s.people, "#0f8f84", 0.0105);
      dots(s.traffic, "#e8602c", 0.017);
      for (const p of Object.values(HELIPADS)) {
        const [a, b] = to(p.x, p.z);
        if (shown(a, b, size * 0.04)) drawPad(g, a, b, size * 0.036);
      }
      const north = -Math.PI / 2 + turn;
      drawNorth(g, size * (0.5 + 0.42 * Math.cos(north)), size * (0.5 + 0.42 * Math.sin(north)), size * 0.044);
      // Gun shops and restaurants: in place when they are on the dial, and the nearest of each held at its edge.
      const pinned: Array<[number, number]> = [];
      for (const kind of ["guns", "food"] as const) {
        const list = VENUES.filter((v) => v.kind === kind), far = list.map((p) => Math.hypot(p.x - s.x, p.z - s.z)), next = far.indexOf(Math.min(...far));
        list.forEach((p, i) => {
          const r = size * 0.052;
          const [ex, ey, off] = hold(...to(p.x, p.z));
          let x = ex, y = ey;
          if (off && i !== next) return;
          // Two pins in the same spot at the edge: slide the second one along it.
          const hit = off ? pinned.find(([a, b]) => Math.hypot(a - x, b - y) < r * 2.2) : undefined;
          if (hit) {
            if (x < size * 0.09 || x > size * 0.91) y = hit[1] + (hit[1] > size / 2 ? -1 : 1) * r * 2.3;
            else x = hit[0] + (hit[0] > size / 2 ? -1 : 1) * r * 2.3;
          }
          if (off) pinned.push([x, y]);
          (kind === "guns" ? drawPistol : drawMeal)(g, x, y, r, off ? 0.8 : 1);
        });
      }
      if (s.waypoint) {
        const [x, y] = hold(...to(s.waypoint.x, s.waypoint.z));
        // The pin stands above its point, so keep its head on the dial.
        drawPin(g, x, Math.max(y, size * 0.1), size * 0.035, now / 1000);
      }
      drawArrow(g, px, py, s.heading - turn, size * 0.046);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  return <canvas ref={ref} className="pointer-events-none block h-full w-full" aria-hidden="true" />;
}

import { useEffect, useRef } from "react";
import type { OpenWorldGame } from "@/game/engine";
import { MAP_EXTENT } from "@/game/layout";
import { drawArrow, drawPin, drawRoute, getBaseMap } from "@/game/mapcanvas";

/** Metres from the centre to the edge of the dial. */
const REACH = 118;

/** Live crop of the city chart that follows the player. */
export default function Minimap({ game }: { game: OpenWorldGame }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    let raf = 0, last = 0;
    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw);
      if (now - last < 40) return;
      last = now;
      const size = Math.round((canvas.clientWidth || 178) * Math.min(window.devicePixelRatio || 1, 2));
      if (canvas.width !== size) canvas.width = canvas.height = size;
      const s = game.getMapSnapshot(), k = size / (REACH * 2);
      const to = (x: number, z: number): [number, number] => [size / 2 + (x - s.x) * k, size / 2 + (z - s.z) * k];
      g.fillStyle = "#24586a";
      g.fillRect(0, 0, size, size);
      const [ox, oy] = to(-MAP_EXTENT, -MAP_EXTENT);
      g.imageSmoothingQuality = "high";
      g.drawImage(getBaseMap(), ox, oy, MAP_EXTENT * 2 * k, MAP_EXTENT * 2 * k);
      if (s.route) drawRoute(g, s.route, to, size * 0.034);
      const dots = (list: Array<[number, number]>, col: string, r: number): void => {
        g.fillStyle = col;
        for (const [x, z] of list) {
          if (Math.abs(x - s.x) > REACH || Math.abs(z - s.z) > REACH) continue;
          g.beginPath();
          g.arc(...to(x, z), r * size, 0, 7);
          g.fill();
        }
      };
      dots(s.parked, "rgba(30,36,38,0.5)", 0.011);
      dots(s.people, "#0f8f84", 0.0105);
      dots(s.traffic, "#e8602c", 0.017);
      if (s.waypoint) {
        const [wx, wy] = to(s.waypoint.x, s.waypoint.z), dx = wx - size / 2, dy = wy - size / 2, m = Math.max(Math.abs(dx), Math.abs(dy)), lim = size * 0.44;
        const f = m > lim ? lim / m : 1;
        drawPin(g, size / 2 + dx * f, size / 2 + dy * f, size * 0.035, now / 1000);
      }
      drawArrow(g, size / 2, size / 2, s.heading, size * 0.046);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  return <canvas ref={ref} className="pointer-events-none block h-full w-full" aria-hidden="true" />;
}

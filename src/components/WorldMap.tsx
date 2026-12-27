import MealIcon from "@/components/MealIcon";
import PistolIcon from "@/components/PistolIcon";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HELIPADS, MAP_EXTENT, VENUES } from "@/game/layout";
import { drawArrow, drawCar, drawLabels, drawMeal, drawPad, drawPin, drawPistol, drawRacePin, drawRoute, drawScale, getMapFor, SEA, type Box } from "@/game/mapcanvas";
import { RACES } from "@/game/races";
import type { OpenWorldGame } from "@/game/engine";
import { distance } from "./format";

interface WorldMapProps {
  game: OpenWorldGame;
  onClose: () => void;
}

interface Gesture {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
}

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 7;
/** Centre and size of the area shown when the map opens: the entire city, pier to ring road. */
const WHOLE = { cx: 40, cz: 150, w: 1210, h: 850 };

/**
 * Full-screen pause map. Drag to pan, scroll / pinch to zoom, click to drop a
 * GPS waypoint; the shortest road route is drawn from the player to the pin.
 */
export default function WorldMap({ game, onClose }: WorldMapProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const view = useRef({ cx: WHOLE.cx, cz: WHOLE.cz, zoom: 0.8 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const pinchDist = useRef(0);
  const [route, setRoute] = useState<{ distance: number; label: string } | null>(null);
  const [hoverLabel, setHoverLabel] = useState("");
  // The game stands still while the map is up, so distances only need working out once.
  const [places] = useState(() => {
    const s = game.getMapSnapshot();
    return VENUES.map((v) => ({ v, d: Math.hypot(v.x - s.x, v.z - s.z) })).sort((a, b) => a.d - b.d);
  });
  const [goal, setGoal] = useState<{ x: number; z: number } | null>(null);
  const [races] = useState(() => {
    const s = game.getMapSnapshot();
    return RACES.map((r) => ({ r, d: Math.hypot(r.startX - s.x, r.startZ - s.z) })).sort((a, b) => a.d - b.d);
  });

  /** Fit the whole city into the frame. */
  const showAll = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const zoom = Math.min(el.clientWidth / WHOLE.w, el.clientHeight / WHOLE.h);
    view.current = { cx: WHOLE.cx, cz: WHOLE.cz, zoom: Math.max(MIN_ZOOM * 0.6, zoom) };
  }, []);
  useLayoutEffect(showAll, [showAll]);

  const screenToWorld = useCallback((clientX: number, clientY: number): [number, number] => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const { cx, cz, zoom } = view.current;
    return [cx + (clientX - rect.left - rect.width / 2) / zoom, cz + (clientY - rect.top - rect.height / 2) / zoom];
  }, []);

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const canvas = canvasRef.current;
    const v = view.current;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
    if (canvas && clientX !== undefined && clientY !== undefined) {
      const rect = canvas.getBoundingClientRect();
      const ox = clientX - rect.left - rect.width / 2;
      const oy = clientY - rect.top - rect.height / 2;
      const wx = v.cx + ox / v.zoom;
      const wz = v.cz + oy / v.zoom;
      v.zoom = next;
      v.cx = wx - ox / next;
      v.cz = wz - oy / next;
    } else {
      v.zoom = next;
    }
  }, []);

  /* ---------------- render loop ---------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let raf = 0;
    let last = 0;
    let lastRouteKey = "";

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw);
      if (now - last < 33) return;
      last = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = wrap.clientWidth;
      const cssH = wrap.clientHeight;
      const W = Math.round(cssW * dpr);
      const H = Math.round(cssH * dpr);
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const snap = game.getMapSnapshot();
      const { cx, cz, zoom } = view.current;
      const time = now / 1000;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = SEA;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(zoom * dpr, zoom * dpr);
      ctx.translate(-cx, -cz);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const chart = getMapFor(zoom * dpr), n = chart.width, far = 3000;
      // Past the end of the chart its last row and column carry on, so land and sea have no hard edge.
      ctx.drawImage(chart, 0, 0, n, 1, -MAP_EXTENT, -MAP_EXTENT - far, MAP_EXTENT * 2, far + 1);
      ctx.drawImage(chart, 0, n - 1, n, 1, -MAP_EXTENT, MAP_EXTENT - 1, MAP_EXTENT * 2, far);
      ctx.drawImage(chart, n - 1, 0, 1, n, MAP_EXTENT - 1, -MAP_EXTENT, far, MAP_EXTENT * 2);
      ctx.drawImage(chart, -MAP_EXTENT, -MAP_EXTENT, MAP_EXTENT * 2, MAP_EXTENT * 2);

      if (snap.route) drawRoute(ctx, snap.route, (x, z) => [x, z], Math.max(2.2, 6 / zoom));
      ctx.restore();

      const toScreen = (x: number, z: number): [number, number] => [W / 2 + (x - cx) * zoom * dpr, H / 2 + (z - cz) * zoom * dpr];
      const mark = Math.min(1.5, Math.max(0.85, zoom ** 0.4)) * dpr;
      const spots = VENUES.map((v) => ({ v, at: toScreen(v.x, v.z) }));
      for (const a of spots) for (const b of spots) {
        // A shop and a restaurant side by side: ease their marks apart until both can be read.
        const dx = b.at[0] - a.at[0], d = Math.hypot(dx, b.at[1] - a.at[1]), room = 30 * mark;
        if (a === b || dx < 0 || d >= room) continue;
        a.at[0] -= (room - d) / 2;
        b.at[0] += (room - d) / 2;
      }
      // Marks first claim their room, then names are fitted in around them.
      const taken: Box[] = [], pads = zoom > 0.6 ? Object.values(HELIPADS).map((p) => ({ p, at: toScreen(p.x, p.z) })) : [];
      const claim = ([x, y]: [number, number], r: number, name: string, below: boolean): void => {
        const w = Math.max(r, name.length * 3.3 * dpr);
        taken.push([x - r, y - r, x + r, y + r]);
        if (name) taken.push([x - w, y + (below ? r : -r - 17 * dpr), x + w, y + (below ? r + 17 * dpr : -r)]);
      };
      const named = zoom > 0.7;
      for (const { v, at } of spots) claim(at, 15 * mark, named ? v.name : "", v.kind === "food");
      for (const { p, at } of pads) claim(at, 8 * mark, zoom > 1.6 ? p.name : "", true);
      if (snap.waypoint) {
        const [x, y] = toScreen(snap.waypoint.x, snap.waypoint.z), r = 13 * dpr;
        taken.push([x - r, y - r * 2, x + r, y + r]);
      }
      drawLabels(ctx, toScreen, zoom, dpr, taken);
      for (const { p, at } of pads) drawPad(ctx, ...at, 7.5 * mark, zoom > 1.6 ? p.name : "", dpr);
      for (const { v, at } of spots) (v.kind === "guns" ? drawPistol : v.kind === "food" ? drawMeal : drawCar)(ctx, ...at, 14 * mark, 1, named ? v.name : "", dpr);
      drawScale(ctx, 16 * dpr, H - 16 * dpr, zoom, dpr);
      if (snap.waypoint) {
        const [wx, wy] = toScreen(snap.waypoint.x, snap.waypoint.z);
        drawPin(ctx, wx, wy, 11 * dpr, time);
      }
      for (const r of RACES) {
        const [rx, ry] = toScreen(r.startX, r.startZ);
        drawRacePin(ctx, rx, ry, 9 * mark, time, named ? r.name : "", dpr);
      }
      if (snap.mine) {
        const [mx, my] = toScreen(snap.mine[0], snap.mine[1]);
        drawCar(ctx, mx, my, 11 * mark, 1, named ? "Your car" : "", dpr);
      }
      const [px, py] = toScreen(snap.x, snap.z);
      drawArrow(ctx, px, py, snap.heading, 9 * dpr);

      const key = snap.waypoint ? `${snap.waypoint.x.toFixed(0)}_${snap.waypoint.z.toFixed(0)}_${Math.round(snap.routeLength)}` : "";
      if (key !== lastRouteKey) {
        lastRouteKey = key;
        setGoal(snap.waypoint);
        setRoute(snap.waypoint ? { distance: snap.routeLength, label: snap.waypointLabel ?? "" } : null);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  /* ---------------- pointer handling ---------------- */
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    e.preventDefault();
    (e.currentTarget as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
      if (gesture.current) gesture.current.moved = true;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const [wx, wz] = screenToWorld(e.clientX, e.clientY);
    setHoverLabel(game.locationAt(wx, wz));
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const v = view.current;
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0 && d > 0) zoomAt(d / pinchDist.current, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchDist.current = d;
      return;
    }
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.lastX;
    const dy = e.clientY - g.lastY;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6) g.moved = true;
    if (g.moved) {
      v.cx -= dx / v.zoom;
      v.cz -= dy / v.zoom;
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean): void => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (g && g.id === e.pointerId) {
      if (!cancelled && !g.moved) {
        const [wx, wz] = screenToWorld(e.clientX, e.clientY);
        const snap = game.getMapSnapshot();
        if (snap.waypoint) {
          const dpx = Math.hypot(snap.waypoint.x - wx, snap.waypoint.z - wz) * view.current.zoom;
          if (dpx < 16) {
            game.clearWaypoint();
            gesture.current = null;
            return;
          }
        }
        game.setWaypoint(wx, wz);
      }
      gesture.current = null;
    }
    if (pointers.current.size < 2) pinchDist.current = 0;
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>): void => {
    zoomAt(Math.exp(-e.deltaY * 0.0012), e.clientX, e.clientY);
  };

  const centerOnPlayer = (): void => {
    const s = game.getMapSnapshot();
    view.current = { cx: s.x, cz: s.z, zoom: Math.max(2.2, view.current.zoom) };
  };

  const chosen = (v: { x: number; z: number }): boolean => !!goal && Math.hypot(goal.x - v.x, goal.z - v.z) < 14;
  const small = "rounded-lg bg-cream/10 px-3.5 py-2.5 text-[14px] font-bold transition-colors hover:bg-cream/20";

  return (
    <div role="dialog" aria-modal="true" aria-label="Map of Vela Bay" className="absolute inset-0 z-40 flex flex-col bg-[#0a0f0d] text-cream md:flex-row-reverse landscape:max-md:flex-row-reverse">
      {/* ---------- map ---------- */}
      <div ref={wrapRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          className="map-surface block h-full w-full"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endPointer(e, false)}
          onPointerCancel={(e) => endPointer(e, true)}
          onLostPointerCapture={(e) => endPointer(e, true)}
          onWheel={onWheel}
          onContextMenu={(e) => e.preventDefault()}
        />
        <div className="absolute right-3 top-3 flex flex-col items-end gap-2">
          <button type="button" onClick={onClose} aria-label="Close map" className="flex items-center gap-2.5 rounded-lg bg-gold px-4 py-2.5 text-[15px] font-extrabold text-ink hover:bg-[#ffb95c]">
            Close<kbd className="keycap hidden md:inline-flex">M</kbd>
          </button>
          <div className="plate flex flex-col overflow-hidden rounded-lg text-[22px] font-bold leading-none">
            <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.35)} className="grid h-11 w-11 place-items-center hover:bg-cream/15">+</button>
            <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.35)} className="grid h-11 w-11 place-items-center hover:bg-cream/15">−</button>
          </div>
        </div>
        {hoverLabel && <div className="plate pointer-events-none absolute bottom-3 right-3 hidden rounded-lg px-3 py-1.5 text-[14px] font-semibold md:block">{hoverLabel}</div>}
      </div>

      {/* ---------- where to ---------- */}
      <aside className="flex shrink-0 flex-col gap-3 px-3 py-3 md:w-[300px] md:gap-5 md:overflow-y-auto md:px-5 md:py-6 landscape:max-md:w-[250px]">
        <h2 className="hidden font-display text-[42px] uppercase leading-none md:block">Map</h2>
        {route ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-display text-[26px] leading-none text-[#cfa6ff] md:text-[34px]">{distance(route.distance)}</div>
              <div className="mt-1 truncate text-[14px] font-semibold">{route.label}</div>
            </div>
            <button type="button" onClick={() => game.clearWaypoint()} className={small}>Clear</button>
          </div>
        ) : (
          <p className="text-[14px] font-medium leading-relaxed text-cream/85">Pick a place, or press anywhere on the map, and the route is drawn for you.</p>
        )}
        <h3 className="px-1 text-[12px] font-bold uppercase tracking-wider text-cream/55">Street races · checkered flags</h3>
        <ul className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 md:-mx-2.5 md:flex-col md:overflow-visible md:px-0 landscape:max-md:flex-col landscape:max-md:overflow-y-auto">
          {races.map(({ r, d }) => (
            <li key={r.id} className="shrink-0">
              <button
                type="button"
                aria-pressed={chosen({ x: r.startX, z: r.startZ })}
                onClick={() => game.setWaypoint(r.startX, r.startZ)}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${chosen({ x: r.startX, z: r.startZ }) ? "bg-[#cfa6ff] text-ink" : "bg-cream/8 hover:bg-cream/15 md:bg-transparent"}`}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-md ring-[1.5px] ring-inset ring-amber-300" aria-hidden="true">
                  <span className="grid grid-cols-3">
                    {Array.from({ length: 6 }, (_, i) => (
                      <span key={i} className={`h-2 w-2 ${(Math.floor(i / 3) + i) % 2 ? "bg-[#14161a]" : "bg-[#f5f0e6]"}`} />
                    ))}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold leading-tight">{r.name}</span>
                  <span className={`block truncate text-[13px] font-medium ${chosen({ x: r.startX, z: r.startZ }) ? "text-ink/80" : "text-cream/75"}`}>${r.purse.toLocaleString("en-US")} purse</span>
                </span>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums">{distance(d)}</span>
              </button>
            </li>
          ))}
        </ul>
        <ul className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 md:-mx-2.5 md:flex-col md:overflow-visible md:px-0 landscape:max-md:flex-col landscape:max-md:overflow-y-auto">
          {places.map(({ v, d }) => (
            <li key={v.id} className="shrink-0">
              <button
                type="button"
                aria-pressed={chosen(v)}
                onClick={() => game.setWaypoint(v.x, v.z)}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${chosen(v) ? "bg-[#cfa6ff] text-ink" : "bg-cream/8 hover:bg-cream/15 md:bg-transparent"}`}
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${v.kind === "guns" ? "bg-[#14110c] text-gold ring-[1.5px] ring-inset ring-gold" : v.kind === "food" ? "bg-[#c2412f] text-[#fff1dc]" : "bg-[#1d3a4a] text-[#ffd23e] ring-[1.5px] ring-inset ring-[#ffd23e]"}`}>
                  {v.kind === "guns" ? <PistolIcon className="h-3.5 w-5" /> : v.kind === "food" ? <MealIcon className="h-4 w-4" /> : (
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                      <path d="M5 17.5V9.2C5 7.4 6.3 6 8 6h8c1.7 0 3 1.4 3 3.2v8.3h-2.5v-1.8H7.5v1.8H5z" opacity=".95" />
                      <path d="M7.6 12.6h8.8V10H7.6z" fill="#1d3a4a" />
                    </svg>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold leading-tight">{v.name}</span>
                  <span className={`block truncate text-[13px] font-medium ${chosen(v) ? "text-ink/80" : "text-cream/75"}`}>{v.area}</span>
                </span>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums">{distance(d)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="hidden gap-2 md:mt-auto md:flex">
          <button type="button" onClick={centerOnPlayer} className={small}>Find me</button>
          <button type="button" onClick={showAll} className={small}>Whole city</button>
        </div>
      </aside>
    </div>
  );
}

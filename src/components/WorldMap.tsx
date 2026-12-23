import MealIcon from "@/components/MealIcon";
import PistolIcon from "@/components/PistolIcon";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HELIPADS, MAP_EXTENT, VENUES } from "@/game/layout";
import { drawArrow, drawLabels, drawMeal, drawPad, drawPin, drawPistol, drawRoute, getBaseMap } from "@/game/mapcanvas";
import type { OpenWorldGame } from "@/game/engine";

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

function formatDistance(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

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
  const [zoomLabel, setZoomLabel] = useState("0.8");

  /** Fit the whole city into the frame. */
  const showAll = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const zoom = Math.min(el.clientWidth / WHOLE.w, el.clientHeight / WHOLE.h);
    view.current = { cx: WHOLE.cx, cz: WHOLE.cz, zoom: Math.max(MIN_ZOOM * 0.6, zoom) };
    setZoomLabel(zoom.toFixed(1));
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
    setZoomLabel(next.toFixed(1));
  }, []);

  /* ---------------- render loop ---------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const base = getBaseMap();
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
      ctx.fillStyle = "#24586a";
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(zoom * dpr, zoom * dpr);
      ctx.translate(-cx, -cz);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(base, -MAP_EXTENT, -MAP_EXTENT, MAP_EXTENT * 2, MAP_EXTENT * 2);

      // Traffic as faint blips so the city reads as alive.
      ctx.fillStyle = "#e8602c";
      const blipR = Math.max(2.2 / zoom, 2);
      for (const [tx, tz] of snap.traffic) {
        ctx.beginPath();
        ctx.arc(tx, tz, blipR, 0, Math.PI * 2);
        ctx.fill();
      }

      if (snap.route) drawRoute(ctx, snap.route, (x, z) => [x, z], Math.max(2.2, 6 / zoom));
      ctx.restore();

      const toScreen = (x: number, z: number): [number, number] => [W / 2 + (x - cx) * zoom * dpr, H / 2 + (z - cz) * zoom * dpr];
      drawLabels(ctx, toScreen, zoom, dpr);
      const mark = Math.min(1.5, Math.max(0.85, zoom ** 0.4)) * dpr;
      for (const p of Object.values(HELIPADS)) drawPad(ctx, ...toScreen(p.x, p.z), 8 * mark, zoom > 1.25 ? p.name : "", dpr);
      for (const s of VENUES) (s.kind === "guns" ? drawPistol : drawMeal)(ctx, ...toScreen(s.x, s.z), 14 * mark, 1, zoom > 0.7 ? s.name : "", dpr);
      if (snap.waypoint) {
        const [wx, wy] = toScreen(snap.waypoint.x, snap.waypoint.z);
        drawPin(ctx, wx, wy, 11 * dpr, time);
      }
      const [px, py] = toScreen(snap.x, snap.z);
      drawArrow(ctx, px, py, snap.heading, 9 * dpr);

      const key = snap.waypoint ? `${snap.waypoint.x.toFixed(0)}_${snap.waypoint.z.toFixed(0)}_${Math.round(snap.routeLength)}` : "";
      if (key !== lastRouteKey) {
        lastRouteKey = key;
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
    setZoomLabel(view.current.zoom.toFixed(1));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vela Bay world map"
      className="absolute inset-0 z-40 flex flex-col bg-ink/92 text-cream backdrop-blur-sm"
    >
      {/* ---------- header ---------- */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gold font-display text-xl leading-none text-ink">V</div>
          <div>
            <div className="font-display text-lg leading-none tracking-[0.08em]">VELA BAY · MAP</div>
            <div className="mt-1 text-[9.5px] font-bold uppercase tracking-[0.22em] text-cream/55">
              Click to drop a waypoint · drag to pan · scroll to zoom
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={centerOnPlayer}
            className="panel pointer-events-auto rounded-full px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/80 transition-colors hover:bg-white/10 hover:text-cream"
          >
            Find me
          </button>
          <button
            type="button"
            onClick={showAll}
            className="panel pointer-events-auto rounded-full px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/80 transition-colors hover:bg-white/10 hover:text-cream"
          >
            Whole map
          </button>
          <button
            type="button"
            onClick={() => game.clearWaypoint()}
            disabled={!route}
            className="panel pointer-events-auto rounded-full px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/80 transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-40"
          >
            Clear route
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map"
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-gold px-4 py-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-ink transition-transform hover:-translate-y-0.5"
          >
            <kbd className="keycap keycap-dark">Esc</kbd>
            Close
          </button>
        </div>
      </div>

      {/* ---------- map ---------- */}
      <div ref={wrapRef} className="relative mx-3 mb-3 flex-1 overflow-hidden rounded-2xl border border-cream/15 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] sm:mx-6 sm:mb-6">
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

        {/* zoom controls */}
        <div className="pointer-events-auto absolute right-3 top-3 flex flex-col overflow-hidden rounded-xl border border-cream/20 bg-ink/80">
          <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.35)} className="grid h-9 w-9 place-items-center text-lg font-bold text-cream/85 hover:bg-white/10">
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.35)} className="grid h-9 w-9 place-items-center border-t border-cream/15 text-lg font-bold text-cream/85 hover:bg-white/10">
            −
          </button>
        </div>

        {/* legend / route card */}
        <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-end gap-2">
          <div className="panel rounded-2xl px-4 py-3">
            <div className="eyebrow text-[9px] text-cream/50">{route ? "GPS route" : "No destination"}</div>
            {route ? (
              <>
                <div className="mt-0.5 font-display text-[22px] leading-none tracking-[0.03em]">{formatDistance(route.distance)}</div>
                <div className="mt-1 text-[10.5px] font-bold uppercase tracking-[0.18em] text-[#c58cff]">{route.label}</div>
              </>
            ) : (
              <div className="mt-1 max-w-[260px] text-[11.5px] leading-snug text-cream/70">
                Tap anywhere on the map to set a waypoint. The purple line is the shortest road route.
              </div>
            )}
          </div>
          <div className="panel flex items-center gap-3 rounded-full px-3.5 py-2 text-[9px] font-bold uppercase tracking-[0.16em] text-cream/60">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              You
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-3 rounded-full bg-[#b77bff]" />
              Route
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#e8602c]" />
              Traffic
            </span>
            <span className="inline-flex items-center gap-1.5">
              <PistolIcon className="h-3 w-4 text-gold" />
              Gun shop
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MealIcon className="h-3.5 w-3.5 text-[#ff8f78]" />
              Food
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-cream/70 text-[8px] leading-none text-cream">H</span>
              Helipad
            </span>
            <span className="hidden sm:inline">Zoom {zoomLabel}×</span>
          </div>
        </div>

        {hoverLabel && (
          <div className="pointer-events-none absolute right-3 bottom-3 hidden rounded-full panel px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/75 sm:block">
            {hoverLabel}
          </div>
        )}
      </div>
    </div>
  );
}

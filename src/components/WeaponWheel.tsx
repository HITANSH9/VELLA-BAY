import { useEffect, useRef } from "react";
import type { OpenWorldGame, WheelView } from "@/game/engine";
import { weaponArt } from "@/game/gunart";
import { SLOTS, WEAPONS, type WeaponId } from "@/game/weapons";

const GOLD = "#f3a23c", CREAM = "#f4ead8", INK = "#14110c";
/** Widest a slot gets, so two weapons don't turn into two half-moons. */
const WIDEST = 1.75;

function paint(g: CanvasRenderingContext2D, v: WheelView, size: number, lit: Map<WeaponId, number>): void {
  const c = size / 2, inner = size * 0.225, outer = size * 0.455, gap = size * 0.007, span = Math.min(WIDEST, (Math.PI * 2) / Math.max(1, v.slots.length));
  g.clearRect(0, 0, size, size);
  // Faint track behind the slots ties the wheel together when only a couple are filled.
  g.lineWidth = outer - inner;
  g.strokeStyle = "rgba(10,13,12,0.3)";
  g.beginPath();
  g.arc(c, c, (inner + outer) / 2, 0, 7);
  g.stroke();

  for (const s of v.slots) {
    const on = lit.get(s.id) ?? 0, a = s.angle - Math.PI / 2, r0 = inner, r1 = outer + on * size * 0.018;
    const slot = (): void => {
      // The same gap in pixels at both rims.
      g.beginPath();
      g.arc(c, c, r1, a - span / 2 + gap / r1, a + span / 2 - gap / r1);
      g.arc(c, c, r0, a + span / 2 - gap / r0, a - span / 2 + gap / r0, true);
      g.closePath();
    };
    slot();
    g.fillStyle = "rgba(12,16,15,0.8)";
    g.fill();
    if (on > 0.01) {
      g.globalAlpha = on;
      g.fillStyle = GOLD;
      g.fill();
      g.globalAlpha = 1;
    }
    g.lineWidth = Math.max(1, size * 0.0022);
    g.strokeStyle = "rgba(244,234,216,0.2)";
    g.stroke();

    const mid = (r0 + r1) / 2, x = c + Math.sin(s.angle) * mid, y = c - Math.cos(s.angle) * mid, art = weaponArt(s.id), gun = WEAPONS[s.id].kind === "gun";
    // Real proportions: the long guns fill the slot, the pistol sits smaller.
    const room = size * (s.id === "fists" ? 0.1 : s.id === "pistol" ? 0.135 : 0.2), w = Math.min(room, size * 0.13 * art.aspect), h = w / art.aspect, top = y - h / 2 - (gun ? size * 0.018 : 0);
    g.drawImage(art.light, x - w / 2, top, w, h);
    if (on > 0.01) {
      g.globalAlpha = on;
      g.drawImage(art.dark, x - w / 2, top, w, h);
      g.globalAlpha = 1;
    }
    if (gun) {
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `800 ${size * 0.026}px Manrope, Arial, sans-serif`;
      g.fillStyle = on > 0.5 ? INK : s.mag + s.reserve ? CREAM : "#ff8a6b";
      g.fillText(s.mag + s.reserve ? `${s.mag} / ${s.reserve}` : "Empty", x, y + h / 2 + size * 0.022);
    }
  }

  /* hub */
  g.beginPath();
  g.arc(c, c, inner - gap * 1.6, 0, 7);
  g.fillStyle = "rgba(12,16,15,0.86)";
  g.fill();
  const s = v.slots.find((q) => q.id === v.pick);
  if (s) {
    const def = WEAPONS[s.id];
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = CREAM;
    g.font = `400 ${size * 0.052}px Anton, Impact, sans-serif`;
    g.fillText(def.name, c, c - size * 0.03, inner * 1.6);
    g.fillStyle = "rgba(244,234,216,0.72)";
    g.font = `600 ${size * 0.0245}px Manrope, Arial, sans-serif`;
    g.fillText(def.kind === "gun" ? `${def.damage * def.pellets} damage` : "Bare hands", c, c + size * 0.024, inner * 1.6);
    g.fillStyle = GOLD;
    g.fillText(v.pick === v.held ? "In hand" : "Let go to equip", c, c + size * 0.066, inner * 1.6);
  }

  /* pointer: a notch on the hub's rim, and a dot where the mouse is */
  const d = Math.hypot(v.x, v.y);
  if (d > 4) {
    const a = Math.atan2(v.x, -v.y), r = inner - gap * 1.6;
    g.fillStyle = GOLD;
    g.beginPath();
    for (const [o, q] of [[-0.075, r], [0.075, r], [0, r + size * 0.02]]) g.lineTo(c + Math.sin(a + o) * q, c - Math.cos(a + o) * q);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(c + v.x, c + v.y, size * 0.0085, 0, 7);
    g.fillStyle = "#fffaf0";
    g.fill();
    g.lineWidth = size * 0.004;
    g.strokeStyle = INK;
    g.stroke();
  }
}

/** Hold Alt: everything the player owns, in a ring. Drawn every frame straight from the game. */
export default function WeaponWheel({ game }: { game: OpenWorldGame }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const back = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = ref.current, g = canvas?.getContext("2d"), veil = back.current;
    if (!canvas || !g || !veil) return;
    // Draw the pictures ahead of time, so the first press doesn't stutter.
    const warm = window.setTimeout(() => SLOTS.forEach(weaponArt), 1200);
    const lit = new Map<WeaponId, number>();
    let raf = 0, then = performance.now(), show = 0;
    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick);
      const v = game.getWheel(), dt = Math.max(0, Math.min(0.05, (now - then) / 1000));
      then = now;
      if (!v.open && show === 0) return;
      const fresh = show === 0;
      show = v.open ? Math.min(1, show + dt * 9) : Math.max(0, show - dt * 9);
      veil.style.visibility = show > 0 ? "visible" : "hidden";
      veil.style.opacity = String(show);
      if (!show) return;
      const size = Math.min(window.innerWidth, window.innerHeight) * 0.92, ratio = Math.min(2, window.devicePixelRatio || 1), px = Math.round(size * ratio);
      if (canvas.width !== px) {
        canvas.width = canvas.height = px;
        canvas.style.width = canvas.style.height = `${size}px`;
      }
      if (fresh) lit.clear();
      for (const s of v.slots) {
        const want = s.id === v.pick ? 1 : 0, at = lit.get(s.id) ?? want;
        lit.set(s.id, at + (want - at) * (1 - Math.exp(-26 * dt)));
      }
      canvas.style.transform = `scale(${0.93 + 0.07 * show})`;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(g, v, size, lit);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(warm);
    };
  }, [game]);

  return (
    <div ref={back} aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 grid place-items-center" style={{ visibility: "hidden", opacity: 0, background: "rgba(8,11,10,0.42)", backdropFilter: "saturate(45%)", WebkitBackdropFilter: "saturate(45%)" }}>
      <canvas ref={ref} />
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import type { OpenWorldGame, Telemetry } from "@/game/engine";
import { WEAPONS } from "@/game/weapons";

interface TouchControlsProps {
  game: OpenWorldGame;
  telemetry: Telemetry;
}

interface HoldButtonProps {
  label: string;
  hint: string;
  onHold: (held: boolean) => void;
  /** Thumb movement in pixels while the button is held. */
  onDrag?: (dx: number, dy: number) => void;
  big?: boolean;
}

/** Keep a held pointer even when the thumb slides off. Browsers may refuse; the control still works. */
function capture(el: Element, id: number): void {
  try {
    el.setPointerCapture(id);
  } catch {
    /* optional */
  }
}

function HoldButton({ label, hint, onHold, onDrag, big = false }: HoldButtonProps) {
  const activePointer = useRef<number | null>(null);
  const last = useRef({ x: 0, y: 0 });
  const stop = () => {
    if (activePointer.current !== null) {
      activePointer.current = null;
      onHold(false);
    }
  };
  return (
    <button
      type="button"
      aria-label={hint}
      className={`touch-btn pointer-events-auto grid select-none place-items-center rounded-full font-bold text-cream transition-transform duration-100 active:scale-95 active:bg-cream/35 ${big ? "h-[76px] w-[76px] text-[16px]" : "h-[60px] w-[60px] text-[13px]"}`}
      onPointerDown={(e) => {
        e.preventDefault();
        activePointer.current = e.pointerId;
        last.current = { x: e.clientX, y: e.clientY };
        onHold(true);
        capture(e.currentTarget, e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!onDrag || activePointer.current !== e.pointerId) return;
        onDrag(e.clientX - last.current.x, e.clientY - last.current.y);
        last.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

/** Something to do right here: get in, order, talk. */
function Pill({ label, onTap, main = false }: { label: string; onTap: () => void; main?: boolean }) {
  return (
    <button type="button" onClick={onTap} className={`pointer-events-auto h-12 max-w-[60vw] select-none truncate rounded-full px-5 text-[15px] font-bold transition-transform duration-100 active:scale-95 ${main ? "bg-gold text-ink" : "plate"}`}>
      {label}
    </button>
  );
}

/** Tap for the next weapon; hold and slide for the wheel. */
function SwapButton({ game }: { game: OpenWorldGame }) {
  const finger = useRef<{ id: number; x: number; y: number; timer: number; wheel: boolean; at: number; moved: boolean } | null>(null);
  const end = (e: React.PointerEvent, take: boolean): void => {
    const f = finger.current;
    if (!f || f.id !== e.pointerId) return;
    finger.current = null;
    window.clearTimeout(f.timer);
    // A quick tap stays a tap, even when a slow phone has already brought the wheel up.
    const tap = !f.moved && e.timeStamp - f.at < 260;
    if (f.wheel) game.closeWheel(take && !tap);
    if (take && (tap || !f.wheel)) game.cycleWeapon();
  };
  useEffect(() => () => {
    if (!finger.current) return;
    window.clearTimeout(finger.current.timer);
    game.closeWheel(false);
  }, [game]);
  return (
    <button
      type="button"
      aria-label="Switch weapon. Hold for the weapon wheel."
      onPointerDown={(e) => {
        e.preventDefault();
        capture(e.currentTarget, e.pointerId);
        const f = { id: e.pointerId, x: e.clientX, y: e.clientY, timer: 0, wheel: false, at: e.timeStamp, moved: false };
        f.timer = window.setTimeout(() => {
          f.wheel = true;
          game.openWheel();
        }, 200);
        finger.current = f;
      }}
      onPointerMove={(e) => {
        const f = finger.current;
        if (!f?.wheel || f.id !== e.pointerId) return;
        // A thumb's worth of travel covers the whole wheel.
        game.steerWheel((e.clientX - f.x) * 1.9, (e.clientY - f.y) * 1.9);
        f.moved = true;
        f.x = e.clientX;
        f.y = e.clientY;
      }}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
      onKeyDown={(e) => {
        if (e.key === "Enter") game.cycleWeapon();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="touch-btn pointer-events-auto grid h-[60px] w-[60px] select-none place-items-center rounded-full text-[13px] font-bold text-cream transition-transform duration-100 active:scale-95 active:bg-cream/35"
    >
      Swap
    </button>
  );
}

/**
 * Touch-only controls: a floating analog stick for movement/throttle plus
 * context-sensitive action buttons. Gestures on the unobstructed canvas are
 * handled by OrbitControls (one finger orbits, two fingers pinch-zoom).
 */
export default function TouchControls({ game, telemetry }: TouchControlsProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const updateFromPointer = (clientX: number, clientY: number): void => {
    const base = baseRef.current;
    if (!base) return;
    const r = base.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const travel = r.width * 0.31;
    let nx = (clientX - cx) / travel;
    let ny = (clientY - cy) / travel;
    const len = Math.hypot(nx, ny);
    if (len > 1) {
      nx /= len;
      ny /= len;
    }
    const dead = Math.hypot(nx, ny) < 0.14;
    if (dead) {
      nx = 0;
      ny = 0;
    }
    setKnob({ x: nx * travel, y: ny * travel });
    game.setTouchMove(nx, -ny);
  };

  const release = (): void => {
    pointerRef.current = null;
    setKnob({ x: 0, y: 0 });
    game.setTouchMove(0, 0);
  };

  useEffect(() => {
    return () => {
      game.setTouchMove(0, 0);
      game.setTouchSprint(false);
      game.setTouchBrake(false);
      game.setFireHeld(false);
      game.setAimHeld(false);
    };
  }, [game]);

  const inCar = telemetry.mode === "car", fists = telemetry.weapon === "fists";
  const canReload = telemetry.armed && telemetry.mag < WEAPONS[telemetry.weapon].mag && telemetry.reserve > 0;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-20 flex items-end justify-between gap-2 px-4 sm:gap-4 sm:px-6"
      style={{ bottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
    >
      {/* ---------- stick ---------- */}
      <div
        ref={baseRef}
        role="group"
        aria-label="Movement joystick"
        className="joystick-base pointer-events-auto relative h-[128px] w-[128px] shrink-0 rounded-full"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => {
          e.preventDefault();
          pointerRef.current = e.pointerId;
          capture(e.currentTarget, e.pointerId);
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerRef.current === e.pointerId) release();
        }}
        onPointerCancel={(e) => {
          if (pointerRef.current === e.pointerId) release();
        }}
        onLostPointerCapture={(e) => {
          if (pointerRef.current === e.pointerId) release();
        }}
      >
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div
            className="h-[56px] w-[56px] rounded-full bg-cream/75"
            style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
          />
        </div>
      </div>

      {/* ---------- actions: what is at hand on top, the thumb buttons below ---------- */}
      <div className="flex min-w-0 flex-col items-end gap-3">
        <div className="flex flex-col items-end gap-2 landscape:flex-row landscape:items-center">
          {telemetry.photo ? (
            <Pill main label="Exit photo" onTap={() => game.togglePhoto()} />
          ) : (
            <>
              {!telemetry.down && <Pill label="Photo" onTap={() => game.togglePhoto()} />}
              {!telemetry.down && <Pill label="📱 Phone" onTap={() => game.togglePhone()} />}
              {!telemetry.down && <Pill label="View" onTap={() => game.cycleCamera()} />}
              {!inCar && !telemetry.down && telemetry.npcPrompt && <Pill label="Talk" onTap={() => game.triggerGreet()} />}
              {!telemetry.down && telemetry.job && <Pill label={telemetry.job.offer ? `Job · $${telemetry.job.pay}` : "Drop job"} onTap={() => game.toggleJob()} />}
              {!telemetry.down && (inCar || telemetry.prompt) && <Pill main label={inCar ? "Get out" : telemetry.prompt ?? ""} onTap={() => game.triggerInteract()} />}
            </>
          )}
        </div>
        {telemetry.photo ? null : inCar ? (
          <div className="flex items-end gap-3">
            <HoldButton label="Horn" hint="Honk the horn" onHold={(held) => game.setHorn(held)} />
            <HoldButton big label="Brake" hint="Hold for the handbrake" onHold={(held) => game.setTouchBrake(held)} />
          </div>
        ) : !telemetry.down && (
          <div className="grid grid-cols-[60px_60px_76px] items-end justify-items-end gap-2.5">
            {canReload ? <HoldButton label="Reload" hint="Reload" onHold={(held) => held && game.triggerReload()} /> : <span />}
            <SwapButton game={game} />
            <HoldButton label={fists ? "Block" : "Aim"} hint={fists ? "Hold to block punches" : "Hold to aim"} onHold={(held) => game.setAimHeld(held)} onDrag={(dx, dy) => game.dragLook(dx, dy)} />
            <HoldButton label="Jump" hint="Jump" onHold={(held) => held && game.triggerJump()} />
            <HoldButton label="Run" hint="Hold to sprint" onHold={(held) => game.setTouchSprint(held)} />
            <HoldButton big label={fists ? "Punch" : "Fire"} hint="Hold to fire or swing, drag to look" onHold={(held) => game.setFireHeld(held)} onDrag={(dx, dy) => game.dragLook(dx, dy)} />
          </div>
        )}
      </div>
    </div>
  );
}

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
  tone?: "default" | "active";
}

/** Keep a held pointer even when the thumb slides off. Browsers may refuse; the control still works. */
function capture(el: Element, id: number): void {
  try {
    el.setPointerCapture(id);
  } catch {
    /* optional */
  }
}

function HoldButton({ label, hint, onHold, onDrag, tone = "default" }: HoldButtonProps) {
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
      className={`touch-btn pointer-events-auto flex h-[66px] w-[66px] select-none flex-col items-center justify-center gap-0.5 rounded-full text-cream shadow-[0_12px_28px_-14px_rgba(0,0,0,0.9)] transition-transform duration-100 active:scale-95 ${
        tone === "active" ? "border-gold/50 text-gold" : ""
      }`}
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
      <span className="text-[9px] font-extrabold uppercase leading-none tracking-[0.14em]">{label}</span>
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

  const inCar = telemetry.mode === "car";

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
        className="joystick-base pointer-events-auto relative h-[128px] w-[128px] shrink-0 rounded-full shadow-[0_18px_44px_-18px_rgba(0,0,0,0.9)]"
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
          <span className="absolute left-1/2 top-2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-cream/35" />
          <span className="absolute bottom-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-cream/35" />
          <span className="absolute left-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-cream/35" />
          <span className="absolute right-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-cream/35" />
          <div
            className="grid h-[52px] w-[52px] place-items-center rounded-full border border-cream/35 bg-gradient-to-b from-cream/25 to-cream/5 font-display text-[11px] tracking-[0.16em] text-cream/75 shadow-[0_8px_18px_rgba(0,0,0,0.45)]"
            style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
          >
            MOVE
          </div>
        </div>
      </div>

      {/* ---------- action cluster ---------- */}
      <div className="pointer-events-auto flex min-w-0 flex-wrap-reverse items-end justify-end gap-2 sm:gap-3">
        <div className="flex flex-col items-center gap-2.5">
          {!inCar && (
            <>
              <HoldButton
                label="RUN"
                hint="Hold to sprint"
                onHold={(held) => game.setTouchSprint(held)}
                tone="active"
              />
              <button
                type="button"
                aria-label="Jump"
                onClick={() => game.triggerJump()}
                onPointerDown={(e) => e.preventDefault()}
                className="touch-btn pointer-events-auto flex h-[66px] w-[66px] select-none items-center justify-center rounded-full text-[9px] font-extrabold uppercase tracking-[0.14em] text-cream shadow-[0_12px_28px_-14px_rgba(0,0,0,0.9)] transition-transform duration-100 active:scale-95"
              >
                <span className="font-extrabold uppercase leading-none text-[9px] tracking-[0.14em]">JUMP</span>
              </button>
            </>
          )}
          {inCar && (
            <>
              <button
                type="button"
                aria-label="Honk horn"
                onClick={() => game.triggerHorn()}
                onPointerDown={(e) => e.preventDefault()}
                className="touch-btn pointer-events-auto flex h-[56px] w-[56px] select-none items-center justify-center rounded-full text-[9px] font-extrabold uppercase tracking-[0.14em] text-cream shadow-[0_12px_28px_-14px_rgba(0,0,0,0.9)] transition-transform duration-100 active:scale-95"
              >
                HORN
              </button>
              <HoldButton
                label="BRAKE"
                hint="Hold for handbrake"
                onHold={(held) => game.setTouchBrake(held)}
                tone="active"
              />
            </>
          )}
        </div>

        {!inCar && !telemetry.down && (
          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              aria-label="Switch weapon"
              onClick={() => game.cycleWeapon()}
              onPointerDown={(e) => e.preventDefault()}
              className="touch-btn pointer-events-auto flex h-[56px] w-[56px] select-none items-center justify-center rounded-full text-[9px] font-extrabold uppercase tracking-[0.14em] text-gold shadow-[0_12px_28px_-14px_rgba(0,0,0,0.9)] transition-transform duration-100 active:scale-95"
            >
              <span className="font-extrabold uppercase leading-none text-[9px] tracking-[0.14em]">SWAP</span>
            </button>
            {telemetry.armed && telemetry.mag < WEAPONS[telemetry.weapon].mag && telemetry.reserve > 0 && (
              <button
                type="button"
                aria-label="Reload"
                onClick={() => game.triggerReload()}
                onPointerDown={(e) => e.preventDefault()}
                className="touch-btn pointer-events-auto flex h-[48px] w-[56px] select-none items-center justify-center rounded-full text-[8.5px] font-extrabold uppercase tracking-[0.1em] text-cream transition-transform duration-100 active:scale-95"
              >
                <span className="font-extrabold uppercase leading-none text-[8.5px] tracking-[0.06em]">RELOAD</span>
              </button>
            )}
            <HoldButton
              label={telemetry.weapon === "fists" ? "BLOCK" : "AIM"}
              hint={telemetry.weapon === "fists" ? "Hold to block punches" : "Hold to aim"}
              onHold={(held) => game.setAimHeld(held)}
              onDrag={(dx, dy) => game.dragLook(dx, dy)}
            />
            <HoldButton
              label={telemetry.weapon === "fists" ? "PUNCH" : "FIRE"}
              hint="Hold to fire or swing, drag to look"
              onHold={(held) => game.setFireHeld(held)}
              onDrag={(dx, dy) => game.dragLook(dx, dy)}
              tone="active"
            />
          </div>
        )}

        {!inCar && telemetry.npcPrompt && (
          <button
            type="button"
            aria-label={telemetry.npcPrompt}
            onClick={() => game.triggerGreet()}
            onPointerDown={(e) => e.preventDefault()}
            className="touch-btn pointer-events-auto flex h-[64px] w-[64px] select-none items-center justify-center rounded-full border-[#74e4d6]/50 text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#74e4d6] shadow-[0_12px_28px_-14px_rgba(0,0,0,0.9)] transition-transform duration-100 active:scale-95"
          >
            TALK
          </button>
        )}

        <button
          type="button"
          aria-label={inCar ? "Exit vehicle" : telemetry.prompt ?? "Move closer to a car to drive"}
          disabled={!inCar && !telemetry.prompt}
          onClick={() => game.triggerInteract()}
          onPointerDown={(e) => {
            if (!inCar && !telemetry.prompt) e.preventDefault();
          }}
          className={`pointer-events-auto grid h-[72px] w-[72px] sm:h-[88px] sm:w-[88px] select-none place-items-center rounded-full border text-center text-[11px] font-extrabold uppercase leading-tight tracking-[0.14em] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.9)] transition-transform duration-100 active:scale-95 ${
            inCar || telemetry.prompt
              ? "border-[#ffd27a] bg-gold text-ink"
              : "border-cream/15 bg-cream/10 text-cream/40"
          }`}
        >
          {inCar ? "EXIT" : telemetry.prompt?.startsWith("Shop") ? "SHOP" : "DRIVE"}
        </button>
      </div>
    </div>
  );
}

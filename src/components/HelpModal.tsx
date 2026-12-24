import { useEffect, useRef, useState } from "react";
import type { Quality } from "@/game/engine";

interface HelpModalProps {
  onClose: () => void;
  quality: Quality;
  onQuality: (q: Quality) => void;
  sensitivity: number;
  onSensitivity: (v: number) => void;
}

const QUALITIES: Array<{ id: Quality; label: string; note: string }> = [
  { id: "high", label: "High", note: "Full detail and shadows" },
  { id: "medium", label: "Medium", note: "Lighter on laptops" },
  { id: "low", label: "Low", note: "Fastest, no shadows" },
];

const SECTIONS: Array<{ title: string; rows: Array<{ keys: string[]; label: string }> }> = [
  {
    title: "On foot",
    rows: [
      { keys: ["W", "A", "S", "D"], label: "Walk (camera-relative)" },
      { keys: ["Shift"], label: "Sprint" },
      { keys: ["Space"], label: "Jump" },
      { keys: ["G"], label: "Greet & talk to nearby locals" },
      { keys: ["E"], label: "Take the nearest car, shop at a gun counter, or order at a restaurant" },
    ],
  },
  {
    title: "Combat",
    rows: [
      { keys: ["Alt"], label: "Hold for the weapon wheel: move the mouse to a gun and let go to take it. Time slows meanwhile, and it holds only what you own" },
      { keys: ["1", "2", "3", "4"], label: "Fists, Vela 9 pistol, Harbor SMG, Bay Broom shotgun (buy the last two at Vela Arms)" },
      { keys: ["Q"], label: "Back to the last weapon you held" },
      { keys: ["LMB"], label: "Fire. Click fast with the pistol, hold for the SMG. Bare hands: jab, cross, haymaker" },
      { keys: ["RMB"], label: "Hold to aim over the shoulder; with bare hands, hold to block" },
      { keys: ["SPACE"], label: "While aiming or blocking and moving: sidestep" },
      { keys: ["R"], label: "Reload; guns also reload themselves when you run dry" },
      { keys: ["F"], label: "Fire from the keyboard" },
    ],
  },
  {
    title: "Behind the wheel",
    rows: [
      { keys: ["W", "S"], label: "Throttle / brake, then reverse" },
      { keys: ["A", "D"], label: "Steer left / right" },
      { keys: ["Space"], label: "Handbrake" },
      { keys: ["H"], label: "Honk horn (alerts pedestrians)" },
      { keys: ["E"], label: "Leave the car (once you slow down)" },
    ],
  },
  {
    title: "Looking around",
    rows: [
      { keys: ["Mouse"], label: "Click the view once, then just move the mouse to look. Esc gives the cursor back." },
      { keys: ["Drag"], label: "Right-drag (or left-drag) to look without capturing the mouse" },
      { keys: ["Wheel"], label: "Zoom in / out; pinch with two fingers on touch" },
      { keys: [",", "."], label: "Orbit the camera left / right from the keyboard" },
      { keys: ["Z", "X"], label: "Zoom in / out from the keyboard" },
      { keys: ["C"], label: "Look behind you" },
      { keys: ["V"], label: "Re-centre the camera behind you or your car" },
      { keys: ["M"], label: "Whole-city map (or press the minimap); click it to set a route. The minimap turns with you: ahead is up" },
    ],
  },
];

export default function HelpModal({ onClose, quality, onQuality, sensitivity, onSensitivity }: HelpModalProps) {
  const [picked, setPicked] = useState(quality);
  const [look, setLook] = useState(sensitivity);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      className="absolute inset-0 z-40 flex items-end justify-center bg-ink/75 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="panel-solid animate-hud-in relative max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-3xl p-5 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] no-scrollbar sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="eyebrow flex items-center gap-2.5 text-gold">
              <span className="h-px w-6 bg-gold" />
              Paused · take a breath
            </div>
            <h2
              id="help-title"
              className="mt-2 font-display text-[34px] uppercase leading-[0.92] tracking-[0.01em] text-cream sm:text-[44px]"
            >
              Field guide
            </h2>
            <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed text-cream/62">
              Everything you need to get around. Tap outside this card or press Esc to get
              straight back behind the wheel.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close field guide and resume"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-cream/20 bg-cream/5 text-cream/80 transition-colors duration-200 hover:bg-cream/15 hover:text-cream focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
              <path
                d="M3 3l10 10M13 3L3 13"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="mt-7 grid gap-x-10 gap-y-7 sm:grid-cols-2">
          {SECTIONS.map((section) => (
            <div key={section.title}>
              <h3 className="eyebrow text-cream/42">{section.title}</h3>
              <ul className="mt-3.5 space-y-3">
                {section.rows.map((row) => (
                  <li key={row.label} className="flex items-start gap-3">
                    <span className="flex w-[112px] shrink-0 flex-wrap items-center gap-1 pt-0.5">
                      {row.keys.map((key) => (
                        <kbd key={key} className="keycap">
                          {key}
                        </kbd>
                      ))}
                    </span>
                    <span className="text-[12.5px] leading-relaxed text-cream/78">{row.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <h3 className="eyebrow text-cream/42">Good to know</h3>
            <ul className="mt-3.5 space-y-2.5 text-[12.5px] leading-relaxed text-cream/68">
              <li className="flex gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  You can take a car from the traffic too. Walk up to any moving vehicle and press{" "}
                  <kbd className="keycap">E</kbd> — the city quietly tops its traffic back up out of
                  sight.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  The car turns exactly as far as its front wheels do. At speed the wheels turn less, so
                  brake before a corner to turn tighter.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  To drift, turn in at speed and hold <kbd className="keycap">Space</kbd> until the tail
                  slides, then steer the other way. Crashes dent the car; at 0% condition the engine dies.
                  While the mouse is captured the cursor is hidden — press <kbd className="keycap">Esc</kbd> to
                  get it back for the map and these menus.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  Head shots hurt most, leg shots slow people down, and the shotgun knocks them flat up close. The
                  circle around the reticle is where the next round can land, so stop and aim to tighten it. Some locals
                  hit back. Shoot a car enough and it burns, then blows up — with anyone near it. People you
                  take out may drop cash. Long drifts pay too. Spend it at Vela Arms, marked with a pistol on the map.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  Hungry? Four restaurants are marked with a fork and knife: Pier Grill, Tandoor House, Casa Luna and
                  Koi Noodle Bar. Food patches you up and has you recover faster for a few minutes; most drinks have you
                  running faster.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  On a phone: use the floating stick, tap{" "}
                  <span className="font-bold text-cream/85">DRIVE</span> or{" "}
                  <span className="font-bold text-cream/85">JUMP</span>, hold{" "}
                  <span className="font-bold text-cream/85">RUN</span> to sprint and{" "}
                  <span className="font-bold text-cream/85">FIRE</span> to aim and shoot. Hold{" "}
                  <span className="font-bold text-cream/85">SWAP</span> and slide your thumb for the weapon wheel. Drag
                  any open part of the view to orbit the camera.
                </span>
              </li>
            </ul>
          </div>
        </div>

        <fieldset className="mt-7 border-t border-cream/10 pt-5">
          <legend className="sr-only">Look sensitivity</legend>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="look-sensitivity" className="eyebrow text-cream/42">Look sensitivity</label>
            <output htmlFor="look-sensitivity" className="text-[11px] font-extrabold tabular-nums text-gold">{look.toFixed(2)}×</output>
          </div>
          <input
            id="look-sensitivity"
            type="range"
            min={0.4}
            max={2.5}
            step={0.05}
            value={look}
            onChange={(e) => {
              const v = Number(e.target.value);
              setLook(v);
              onSensitivity(v);
            }}
            className="mt-3 h-2 w-full cursor-pointer accent-[#f3a23c]"
          />
          <div className="mt-1 flex justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-cream/40">
            <span>Precise</span>
            <span>Fast</span>
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-cream/55">
            Applies to mouse look and touch dragging. While driving, the camera eases back behind the car once the
            mouse is still for a moment.
          </p>
        </fieldset>

        <fieldset className="mt-7 border-t border-cream/10 pt-5">
          <legend className="sr-only">Graphics quality</legend>
          <div className="eyebrow text-cream/42" aria-hidden="true">Graphics</div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {QUALITIES.map((q) => (
              <button
                key={q.id}
                type="button"
                aria-pressed={picked === q.id}
                onClick={() => {
                  setPicked(q.id);
                  onQuality(q.id);
                }}
                className={`rounded-2xl border px-3 py-2.5 text-left transition-colors ${picked === q.id ? "border-gold bg-gold/15 text-cream" : "border-cream/15 text-cream/70 hover:bg-white/5"}`}
              >
                <span className="block text-[12px] font-extrabold">{q.label}</span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-cream/55">{q.note}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-cream/10 pt-5">
          <p className="max-w-[440px] text-[10px] leading-relaxed text-cream/38">
            Vela Bay is an original procedural world: no map, vehicle, character or audio asset
            from any other game is used. Everything you see is generated in Three.js at runtime.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-3 rounded-full bg-gold px-5 py-3 text-[11px] font-extrabold uppercase tracking-[0.18em] text-ink transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-[#ffb65a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            Resume roaming
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
              <path
                d="M3 8h9M8.5 4l4 4-4 4"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import type { Quality } from "@/game/engine";

interface PauseMenuProps {
  onClose: () => void;
  onOpenMap: () => void;
  isTouch: boolean;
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

type Row = [what: string, ...keys: string[]];
const KEYS: Array<{ title: string; rows: Row[] }> = [
  {
    title: "On foot",
    rows: [
      ["Walk", "W", "A", "S", "D"],
      ["Sprint", "Shift"],
      ["Jump", "Space"],
      ["Take a car, shop or order", "E"],
      ["Talk to someone", "G"],
    ],
  },
  {
    title: "Fighting",
    rows: [
      ["Fire or punch", "Left click"],
      ["Aim or block", "Right click"],
      ["Sidestep while aiming", "Space"],
      ["Reload", "R"],
      ["Weapon wheel", "Hold Alt"],
      ["Pick a weapon", "1", "2", "3", "4"],
      ["Last weapon", "Q"],
    ],
  },
  {
    title: "Driving",
    rows: [
      ["Drive, brake and steer", "W", "A", "S", "D"],
      ["Handbrake", "Space"],
      ["Indicate left / right", "Q", "R"],
      ["Headlights", "L"],
      ["Pass an hour", "T"],
      ["Horn", "H"],
      ["Get out", "E"],
    ],
  },
  {
    title: "Camera and map",
    rows: [
      ["Look around", "Mouse"],
      ["Free the cursor", "Esc"],
      ["Look back", "C"],
      ["Centre the view", "V"],
      ["Zoom", "Z", "X"],
      ["Photo mode", "P"],
      ["Photo lens", "[", "]"],
      ["Map", "M"],
    ],
  },
];

const TOUCH: Array<{ title: string; rows: Row[] }> = [
  {
    title: "On foot",
    rows: [
      ["Walk", "Left stick"],
      ["Look around", "Drag the view"],
      ["Sprint", "Hold Run"],
      ["Fire, and turn while firing", "Hold Fire and drag"],
      ["Next weapon", "Tap Swap"],
      ["Weapon wheel", "Hold Swap and slide"],
    ],
  },
  {
    title: "Driving and map",
    rows: [
      ["Drive and steer", "Left stick"],
      ["Handbrake", "Hold Brake"],
      ["Zoom", "Pinch"],
      ["Map", "Tap the small map"],
    ],
  },
];

const TIPS: Array<[string, string]> = [
  ["Any car is yours", "Walk up to a parked car or one in traffic and get in."],
  ["Corner slower to turn tighter", "At speed the front wheels turn less, so brake before the bend."],
  ["Drifting pays", "Turn in fast, hold the handbrake until the tail slides, then steer the other way. The longer the slide, the more you earn."],
  ["People remember you", "Talk to someone and they will wave next time, or point you to food and guns. Scare them and they will run when they see you again."],
  ["Mind their friends", "Hit someone who is out with friends and one of them may step in."],
  ["Wait for the ring to shrink", "The next round lands somewhere inside it. Stand still and aim to tighten it."],
  ["Burning cars explode", "Shoot a car enough and it catches fire. Get clear of it."],
  ["Eat before a fight", "Food restores health and speeds up recovery for a few minutes. Most drinks make you run faster."],
];

const TABS = ["Controls", "Tips", "Settings"] as const;
type Tab = (typeof TABS)[number];

export default function PauseMenu({ onClose, onOpenMap, isTouch, quality, onQuality, sensitivity, onSensitivity }: PauseMenuProps) {
  const [tab, setTab] = useState<Tab>("Controls");
  const [picked, setPicked] = useState(quality);
  const [look, setLook] = useState(sensitivity);
  const resume = useRef<HTMLButtonElement | null>(null);
  useEffect(() => resume.current?.focus({ preventScroll: true }), []);

  const side = "shrink-0 rounded-lg px-4 py-2.5 text-left text-[15px] font-bold transition-colors sm:text-[17px] md:w-full";
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="pause-title" className="absolute inset-0 z-40 flex flex-col overflow-hidden bg-[#0a0f0d]/92 text-cream md:flex-row">
      <div className="flex shrink-0 flex-col px-4 pt-5 sm:px-8 md:w-[230px] md:justify-center md:py-10 lg:w-[360px] lg:pl-14">
        <h2 id="pause-title" className="font-display text-[34px] uppercase leading-none md:text-[52px] lg:text-[64px]">Paused</h2>
        <div className="no-scrollbar mt-4 flex gap-1.5 overflow-x-auto pb-1 md:mt-8 md:flex-col md:overflow-visible">
          <button ref={resume} type="button" onClick={onClose} className={`${side} bg-gold text-ink hover:bg-[#ffb95c]`}>Resume</button>
          <button type="button" onClick={onOpenMap} className={`${side} hover:bg-cream/10`}>Map</button>
          {TABS.map((name) => (
            <button key={name} type="button" onClick={() => setTab(name)} aria-pressed={tab === name} className={`${side} ${tab === name ? "bg-cream/15" : "hover:bg-cream/10"}`}>{name}</button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 md:flex md:py-10 md:pr-10 lg:pr-14">
        <div className="w-full max-w-[860px] md:my-auto">
          {tab === "Controls" && (
            <div className={`gap-x-14 ${isTouch ? "lg:columns-2" : "sm:columns-2"}`}>
              {(isTouch ? TOUCH : KEYS).map((s) => (
                <section key={s.title} className="mb-7 break-inside-avoid">
                  <h3 className="mb-1.5 text-[17px] font-extrabold text-gold">{s.title}</h3>
                  <dl>
                    {s.rows.map(([what, ...keys]) => (
                      <div key={what} className="flex min-h-[37px] items-center justify-between gap-4 border-b border-cream/10 text-[15px]">
                        <dt className="text-cream/90">{what}</dt>
                        <dd className="flex shrink-0 gap-1">{keys.map((k) => (isTouch ? <span key={k} className="font-bold">{k}</span> : <kbd key={k} className="keycap">{k}</kbd>))}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          )}

          {tab === "Tips" && (
            <dl className="grid gap-x-14 gap-y-6 sm:grid-cols-2">
              {TIPS.map(([title, text]) => (
                <div key={title}>
                  <dt className="text-[17px] font-extrabold">{title}</dt>
                  <dd className="mt-1 text-[15px] leading-relaxed text-cream/80">{text}</dd>
                </div>
              ))}
            </dl>
          )}

          {tab === "Settings" && (
            <div className="max-w-[560px] space-y-10">
              <div>
                <div className="flex items-baseline justify-between">
                  <label htmlFor="look-sensitivity" className="text-[17px] font-extrabold">Look sensitivity</label>
                  <output htmlFor="look-sensitivity" className="text-[15px] font-bold tabular-nums">{look.toFixed(2)}</output>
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
                  className="mt-4 h-2 w-full cursor-pointer accent-gold"
                />
              </div>
              <fieldset>
                <legend className="text-[17px] font-extrabold">Graphics</legend>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {QUALITIES.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      aria-pressed={picked === q.id}
                      onClick={() => {
                        setPicked(q.id);
                        onQuality(q.id);
                      }}
                      className={`rounded-lg px-4 py-3 text-left transition-colors ${picked === q.id ? "bg-gold text-ink" : "bg-cream/8 hover:bg-cream/15"}`}
                    >
                      <span className="block text-[16px] font-extrabold">{q.label}</span>
                      <span className={`block text-[13px] font-medium ${picked === q.id ? "text-ink/80" : "text-cream/75"}`}>{q.note}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

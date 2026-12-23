import MealIcon from "@/components/MealIcon";
import PistolIcon from "@/components/PistolIcon";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { OpenWorldGame, Telemetry } from "@/game/engine";
import { HERO } from "@/game/layout";
import { SLOTS, WEAPONS } from "@/game/weapons";
import CombatOverlay from "./CombatOverlay";
import Minimap from "./Minimap";

interface HudProps {
  game: OpenWorldGame;
  telemetry: Telemetry;
  isTouch: boolean;
  onOpenHelp: () => void;
  onOpenMap: () => void;
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="keycap">{children}</kbd>;
}

function HintItem({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="flex items-center gap-1">
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
}

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function formatDistance(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export default function Hud({ game, telemetry, isTouch, onOpenHelp, onOpenMap }: HudProps) {
  const [toastOpen, setToastOpen] = useState(true);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const id = window.setTimeout(() => setToastOpen(false), 7600);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    setNow(performance.now());
  }, [telemetry]);

  const inCar = telemetry.mode === "car";
  const speedMax = inCar ? 95 : 16;
  const speedPct = Math.min(100, Math.max(0, (telemetry.speedMph / speedMax) * 100));
  const speedText = String(telemetry.speedMph).padStart(2, "0");
  const health = telemetry.vehicleHealth ?? 100;
  const healthColor = health > 60 ? "#76e2a8" : health > 30 ? "#f3a23c" : "#ef5a3c";
  const arrivedVisible = telemetry.arrivedAt > 0 && now - telemetry.arrivedAt < 3400;
  const weak = !telemetry.down && telemetry.playerHp < 35;
  const lowMag = telemetry.armed && telemetry.mag <= Math.ceil(WEAPONS[telemetry.weapon].mag * 0.25);

  return (
    <section
      aria-label="In-game display"
      className="animate-hud-in pointer-events-none absolute inset-0 z-20 select-none font-body text-cream"
    >
      {/* ---------------- crash flash ---------------- */}
      {telemetry.crashCount > 0 && <div key={telemetry.crashCount} className="crash-flash pointer-events-none absolute inset-0" />}

      {/* ---------------- hurt vignette ---------------- */}
      {telemetry.healthFlash > 0 && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(ellipse at center, rgba(160,20,10,0) 40%, rgba(172,24,12,0.64) 100%)", opacity: Math.min(1, telemetry.healthFlash * 1.1) }}
        />
      )}

      {weak && (
        <div
          className="low-health pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(ellipse at center, rgba(120,10,4,0) 46%, rgba(130,12,6,0.6) 100%)", opacity: 0.35 + (35 - telemetry.playerHp) / 55 }}
        />
      )}

      {/* ---------------- wanted stars ---------------- */}
      {telemetry.wanted > 0 && !telemetry.down && (
        <div className="absolute left-1/2 top-[4.6rem] flex -translate-x-1/2 items-center gap-0.5 rounded-full panel px-3.5 py-1.5 shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]" role="status" aria-label={`Wanted level ${telemetry.wanted} of 5`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <svg key={n} viewBox="0 0 24 24" className={`h-5 w-5 drop-shadow-[0_2px_5px_rgba(0,0,0,0.8)] transition-colors duration-300 sm:h-6 sm:w-6 ${n <= telemetry.wanted ? `text-gold ${telemetry.evading ? "evading" : ""}` : "text-cream/20"}`} fill="currentColor" aria-hidden="true">
              <path d="M12 2.4l2.9 6.1 6.7.9-4.9 4.6 1.2 6.7L12 17.6l-5.9 3.1 1.2-6.7L2.4 9.4l6.7-.9z" />
            </svg>
          ))}
          <span className="ml-2 hidden text-[9px] font-extrabold uppercase tracking-[0.2em] text-cream/70 sm:inline">{telemetry.evading ? "Losing them" : "Vela PD"}</span>
        </div>
      )}

      {/* ---------------- crosshair, hit markers, damage direction ---------------- */}
      {!telemetry.down && <CombatOverlay game={game} />}

      {/* ---------------- burning car, pickups, empty guns ---------------- */}
      {!telemetry.down && (telemetry.burning || telemetry.notice) && (
        <div className="absolute left-1/2 top-[62%] -translate-x-1/2" role="status">
          {telemetry.burning ? (
            <div className="animate-pulse rounded-full border border-coral/70 bg-[#3a120c]/85 px-5 py-2.5 text-[12px] font-extrabold uppercase tracking-[0.16em] text-cream">
              Car on fire — {isTouch ? "tap exit" : "press E"} to bail out
            </div>
          ) : (
            <div className="animate-hud-in whitespace-nowrap rounded-full panel px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-gold">{telemetry.notice}</div>
          )}
        </div>
      )}

      {/* ---------------- vitals ---------------- */}
      {!telemetry.down && (
        <div className={`absolute left-4 w-[132px] sm:left-6 sm:w-[178px] ${isTouch ? "top-[4.3rem]" : "top-[4.6rem] sm:top-[5rem]"}`}>
          <div className="flex items-center justify-between text-[8.5px] font-extrabold uppercase tracking-[0.18em]">
            <span className="text-cream/55">Condition</span>
            <span className={telemetry.playerHp > 50 ? "text-cream/85" : "text-coral"}>{telemetry.playerHp}</span>
          </div>
          <div className="mt-1 h-[5px] overflow-hidden rounded-full bg-ink/60 ring-1 ring-cream/15">
            <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${telemetry.playerHp}%`, background: telemetry.playerHp > 55 ? "#6fd6a0" : telemetry.playerHp > 25 ? "#f3a23c" : "#ef5a3c" }} />
          </div>
          {telemetry.armour > 0 && (
            <div className="mt-1 h-[5px] overflow-hidden rounded-full bg-ink/60 ring-1 ring-cream/15" role="img" aria-label={`Armour ${telemetry.armour}`}>
              <div className="h-full rounded-full bg-[#7fb8e6] transition-[width] duration-200" style={{ width: `${telemetry.armour}%` }} />
            </div>
          )}
          <div className="mt-1.5 font-display text-[21px] leading-none tracking-[0.03em] tabular-nums text-[#9be08f] text-shadow-soft">${telemetry.cash.toLocaleString("en-US")}</div>
          {(telemetry.fed > 0 || telemetry.energy > 0) && (
            <div className={`mt-1.5 flex gap-1.5 text-[11px] font-bold tabular-nums ${isTouch ? "flex-col items-start" : ""}`}>
              {telemetry.fed > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-ink/60 px-2 py-1 text-[#ffb3a1]" title="Well fed: you recover faster">
                  <MealIcon className="h-3 w-3" />
                  {clock(telemetry.fed)}
                </span>
              )}
              {telemetry.energy > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-ink/60 px-2 py-1 text-[#8fe3f0]" title="Energy: you move faster">
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden="true"><path d="M14 1L4 14h6.5L9 23l11-13.5h-7z" /></svg>
                  {clock(telemetry.energy)}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* ---------------- weapon, ammo and reload ---------------- */}
      {!telemetry.down && (isTouch ? (
        <div className="pointer-events-auto absolute left-1/2 top-[7.9rem] flex -translate-x-1/2 items-center gap-2 rounded-full panel px-3.5 py-1.5">
          <button type="button" onClick={() => game.cycleWeapon()} aria-label="Switch weapon" className="text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-gold">
            {telemetry.weaponName}
          </button>
          <span className={`text-[10.5px] font-bold tabular-nums ${lowMag ? "text-coral" : "text-cream/85"}`}>{telemetry.armed ? `${telemetry.mag}/${telemetry.reserve}` : "Melee"}</span>
        </div>
      ) : (
        <div className="absolute bottom-[15.4rem] left-4 w-[178px] sm:bottom-[17.4rem] sm:left-6 sm:w-[214px]">
          <div className="overflow-hidden rounded-2xl panel px-3.5 pb-3 pt-2.5 sm:px-4 sm:pb-3.5 sm:pt-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[12px] font-extrabold uppercase tracking-[0.12em] text-cream/90">{telemetry.weaponName}</span>
              {telemetry.armed ? (
                <span className="shrink-0 text-[11.5px] font-bold tabular-nums text-cream/80">
                  <span className={lowMag ? "text-coral" : ""}>{telemetry.mag}</span>
                  <span className="text-cream/40"> / {telemetry.reserve}</span>
                </span>
              ) : (
                <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.16em] text-cream/45">Melee</span>
              )}
            </div>
            {telemetry.reload > 0 && (
              <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-cream/12">
                <div className="h-full rounded-full bg-gold transition-[width] duration-100" style={{ width: `${Math.round(telemetry.reload * 100)}%` }} />
              </div>
            )}
            <div className="mt-2 flex items-center gap-1">
              {SLOTS.map((id, i) => telemetry.owned.includes(id) && (
                <span key={id} className={`flex-1 rounded-md px-0.5 py-1 text-center text-[8px] font-extrabold uppercase tracking-[0.06em] ${telemetry.weapon === id ? "bg-gold text-ink" : "bg-cream/10 text-cream/55"}`}>
                  {i + 1} {WEAPONS[id].name.split(" ")[0]}
                </span>
              ))}
            </div>
          </div>
        </div>
      ))}

      {/* ---------------- downed overlay ---------------- */}
      {telemetry.down && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[#2a0704]/72 px-6 text-center backdrop-blur-[2px]">
          <div className="eyebrow text-coral">{{ police: "Vela PD wins this round", fight: "Beaten by a local", blast: "Caught in the blast" }[telemetry.downBy]}</div>
          <div className="font-display text-[46px] uppercase leading-none text-cream sm:text-[64px]">You went down</div>
          <p className="max-w-md text-[12.5px] leading-relaxed text-cream/75">Patched up at Santa Vela Hospital. You&apos;ll wake up on Ocean Avenue with the guns, rounds and cash you had on you.</p>
        </div>
      )}

      {/* ---------------- brand ---------------- */}
      <div className="absolute left-4 top-4 flex items-center gap-2.5 sm:left-6 sm:top-6 sm:gap-3">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-gold font-display text-xl leading-none text-ink shadow-[0_10px_26px_-10px_rgba(243,162,60,0.9)] sm:h-10 sm:w-10 sm:text-2xl">
          V
        </div>
        <div>
          <div className="font-display text-lg leading-none tracking-[0.08em] text-shadow-soft sm:text-xl">VELA BAY</div>
          <div className="mt-1 max-w-[160px] truncate text-[9px] font-bold uppercase tracking-[0.22em] text-cream/65 sm:max-w-none sm:text-[10px] sm:tracking-[0.24em]">
            {isTouch ? telemetry.location : `${HERO.name} · ${inCar ? "At the wheel" : "Free roam"}`}
          </div>
        </div>
      </div>

      {/* ---------------- compact speed chip (touch devices) ---------------- */}
      {isTouch && inCar && (
        <div className="absolute right-[7.4rem] top-4 flex items-baseline gap-1.5 rounded-full panel px-3.5 py-2 sm:hidden">
          <span className="font-display text-[19px] leading-none tracking-[0.02em] text-cream">{telemetry.speedMph}</span>
          <span className="text-[8.5px] font-extrabold uppercase tracking-[0.18em] text-cream/55">mph</span>
        </div>
      )}

      {/* ---------------- top right ---------------- */}
      <div className="absolute right-4 top-4 flex items-center gap-2 sm:right-6 sm:top-6">
        <div className="hidden items-center gap-2 rounded-full panel px-3.5 py-2.5 text-[9.5px] font-bold uppercase tracking-[0.2em] text-cream/70 lg:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-gold" />
          Late sun · 17:20
        </div>
        {!isTouch && (
          <button
            type="button"
            onClick={() => game.requestMouseLook()}
            disabled={telemetry.mouseLook}
            aria-label={
              telemetry.mouseLook
                ? "Mouse look is on. Press Escape to free the cursor."
                : "Capture the mouse so moving it looks around"
            }
            title={
              telemetry.mouseLook
                ? "Mouse look is on — move the mouse to look, Esc releases it"
                : "Click the world to capture the mouse and look around freely"
            }
            className={`pointer-events-auto inline-flex items-center gap-2 rounded-full border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:px-3.5 sm:py-2.5 ${
              telemetry.mouseLook
                ? "border-gold/60 bg-gold/20 text-gold"
                : "border-cream/15 bg-ink/60 text-cream/80 backdrop-blur-md hover:bg-white/10 hover:text-cream"
            }`}
          >
            <svg viewBox="0 0 16 22" className="h-4 w-3" fill="none" aria-hidden="true">
              <rect x="1" y="1" width="14" height="20" rx="7" stroke="currentColor" strokeWidth="1.6" />
              <path d="M8 1.8v5.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <span className="hidden sm:inline">{telemetry.mouseLook ? "Mouse look" : "Look"}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenMap}
          aria-label="Open world map"
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full panel px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/80 transition-colors duration-200 hover:bg-white/10 hover:text-cream focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:px-3.5 sm:py-2.5"
        >
          <kbd className="keycap">M</kbd>
          <span>Map</span>
        </button>
        <button
          type="button"
          onClick={onOpenHelp}
          aria-label="Open controls and pause"
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full panel px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/80 transition-colors duration-200 hover:bg-white/10 hover:text-cream focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:px-3.5 sm:py-2.5"
        >
          <kbd className="keycap">?</kbd>
          <span className="hidden sm:inline">Controls</span>
        </button>
      </div>

      {/* ---------------- welcome toast / arrival toast ---------------- */}
      {(toastOpen || arrivedVisible) && telemetry.wanted === 0 && !telemetry.down && (
        <div className="absolute left-1/2 top-[4.7rem] w-[calc(100vw-2.5rem)] max-w-[560px] -translate-x-1/2 sm:w-auto sm:max-w-[600px]">
          <div className="panel flex items-start gap-3 rounded-2xl px-4 py-3 text-left shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)] sm:items-center sm:rounded-full sm:px-5">
            <span className="relative mt-1.5 flex h-2 w-2 shrink-0 sm:mt-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-gold" />
            </span>
            {arrivedVisible ? (
              <p className="text-[11.5px] font-semibold leading-snug text-cream/90">
                <span className="font-extrabold uppercase tracking-[0.16em] text-[#c58cff]">Destination reached.</span> You have arrived — set a
                new waypoint on the map whenever you like.
              </p>
            ) : (
              <p className="text-[11.5px] font-semibold leading-snug text-cream/90">
                <span className="font-extrabold uppercase tracking-[0.16em] text-gold">Welcome to Vela Bay.</span>{" "}
                {isTouch
                  ? "The orange Kestrel GT is right beside you — tap DRIVE to take the wheel, and tap MAP to set a destination."
                  : "The orange Kestrel GT is parked beside you — press E to take the wheel. Click the view once, then just move the mouse to look around; Esc gives the cursor back. M opens the map."}
              </p>
            )}
          </div>
        </div>
      )}

      {/* ---------------- people hit ---------------- */}
      <div className="absolute right-4 top-[5.2rem] flex w-[240px] flex-col items-end gap-1.5 sm:right-6" aria-live="polite">
        {telemetry.feed.map((f) => (
          <div key={f.id} className={`animate-hud-in w-full rounded-xl border px-3 py-2 backdrop-blur-md ${f.kind === "out" ? "border-coral/60 bg-[#3a120c]/80" : "border-cream/15 bg-ink/70"}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[11px] font-bold text-cream/95">{f.label}</span>
              <span className={`shrink-0 text-[10px] font-extrabold uppercase tracking-[0.12em] ${f.kind === "out" ? "text-coral" : "text-gold"}`}>{f.kind === "out" ? (f.head ? "Headshot" : "Eliminated") : `-${f.damage} HP`}</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-cream/15">
              <div className="h-full rounded-full" style={{ width: `${f.hp}%`, background: f.hp > 55 ? "#5fd08e" : f.hp > 25 ? "#f3a23c" : "#ef5a3c" }} />
            </div>
          </div>
        ))}
      </div>

      {/* ---------------- NPC dialogue ---------------- */}
      {telemetry.dialogue && (
        <div className="animate-hud-in absolute bottom-[19.5rem] left-1/2 w-[calc(100vw-2rem)] max-w-[520px] -translate-x-1/2 sm:bottom-[8.8rem]">
          <div className="panel rounded-2xl px-4 py-3 shadow-[0_18px_50px_-22px_rgba(0,0,0,0.88)]">
            <div className="flex items-center justify-between gap-2 text-[9.5px] font-extrabold uppercase tracking-[0.18em]">
              <span
                className={
                  telemetry.dialogue.tone === "startled" ? "text-coral" : telemetry.dialogue.tone === "hype" ? "text-gold" : "text-[#76e2d6]"
                }
              >
                {telemetry.dialogue.speaker}
              </span>
              <span className="text-cream/45">{telemetry.dialogue.activity}</span>
            </div>
            <p className="mt-1 text-[12.5px] font-medium leading-snug text-cream/95">&ldquo;{telemetry.dialogue.text}&rdquo;</p>
          </div>
        </div>
      )}

      {/* ---------------- meal in hand ---------------- */}
      {telemetry.eating && (
        <div className={`absolute left-1/2 w-[190px] -translate-x-1/2 rounded-2xl panel px-4 py-2.5 ${isTouch ? "bottom-[25.5rem]" : "bottom-[5.4rem]"}`} role="status">
          <div className="truncate text-center text-[12px] font-semibold text-cream/90">{telemetry.eating.drink ? "Drinking" : "Eating"} · {telemetry.eating.name}</div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-cream/12">
            <div className="h-full rounded-full bg-[#ff8f78] transition-[width] duration-150 ease-linear" style={{ width: `${Math.round(telemetry.eating.done * 100)}%` }} />
          </div>
        </div>
      )}

      {/* ---------------- interaction prompts (desktop) ---------------- */}
      {!telemetry.eating && (telemetry.prompt || telemetry.npcPrompt) && !inCar && (
        <div className="absolute bottom-[5.4rem] left-1/2 hidden -translate-x-1/2 items-center gap-2.5 sm:flex">
          {telemetry.prompt && (
            <div className="flex items-center gap-2.5 rounded-full panel px-4 py-2 shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]">
              <Kbd>E</Kbd>
              <span className="text-[12px] font-semibold tracking-wide text-cream/90">{telemetry.prompt}</span>
            </div>
          )}
          {telemetry.npcPrompt && (
            <div className="flex items-center gap-2.5 rounded-full panel px-4 py-2 shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]">
              <Kbd>G</Kbd>
              <span className="text-[12px] font-semibold tracking-wide text-cream/90">{telemetry.npcPrompt}</span>
            </div>
          )}
        </div>
      )}

      {/* ---------------- drift badge ---------------- */}
      {inCar && telemetry.drifting && (
        <div className="absolute bottom-[7.6rem] right-4 flex items-baseline gap-2 rounded-full border border-gold/50 bg-ink/70 px-4 py-2 sm:bottom-[11.6rem] sm:right-6">
          <span className="font-display text-[20px] leading-none tracking-[0.12em] text-gold">DRIFT</span>
          <span className="text-[11px] font-extrabold tabular-nums text-cream/80">{telemetry.driftTime.toFixed(1)}s</span>
        </div>
      )}

      {/* ---------------- minimap (non-touch) ---------------- */}
      {!isTouch && (
        <div className="absolute bottom-4 left-4 w-[132px] sm:bottom-6 sm:left-6 sm:w-[178px]">
          <div className="mb-2 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="eyebrow truncate text-[9px] text-cream/70">{telemetry.street ?? "Off road"}</div>
              <div className="truncate font-display text-[15px] leading-tight tracking-[0.035em] text-shadow-soft sm:text-[17px]">{telemetry.location}</div>
            </div>
          </div>
          <button
            type="button"
            onPointerDown={(e) => {
              // Open on press: no waiting for a full click to register.
              e.preventDefault();
              onOpenMap();
            }}
            onClick={onOpenMap}
            tabIndex={-1}
            aria-label="Open the full map"
            title="Open the whole map (M)"
            className="pointer-events-auto relative block h-[132px] w-[132px] overflow-hidden rounded-2xl border border-cream/20 bg-ink/70 shadow-[0_18px_44px_-18px_rgba(0,0,0,0.85)] transition-transform duration-200 hover:scale-[1.02] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:h-[178px] sm:w-[178px]"
          >
            <Minimap game={game} />
            <span className="pointer-events-none absolute right-1.5 top-1.5 rounded-md bg-ink/75 px-1.5 py-1 text-[8px] font-extrabold uppercase leading-none tracking-[0.12em] text-cream/90">Open map</span>
            <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-black/40" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-9 bg-gradient-to-t from-ink/70 to-transparent" />
            {telemetry.waypoint && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-2.5 pb-1.5 text-[9px] font-extrabold uppercase tracking-[0.14em]">
                <span className="text-[#c58cff]">GPS</span>
                <span className="text-cream/90">{formatDistance(telemetry.waypoint.distance)}</span>
              </div>
            )}
          </button>
          <div className="mt-2 hidden items-center gap-2.5 text-[9px] font-bold uppercase tracking-[0.16em] text-cream/50 sm:flex sm:w-max">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              You
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#e8602c]" />
              Traffic
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0f8f84]" />
              Locals
            </span>
            <span className="inline-flex items-center gap-1.5">
              <PistolIcon className="h-2.5 w-3.5 text-gold" />
              Guns
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MealIcon className="h-3 w-3 text-[#ff8f78]" />
              Food
            </span>
          </div>
        </div>
      )}

      {/* ---------------- waypoint chip (touch) ---------------- */}
      {isTouch && telemetry.waypoint && (
        <div className="absolute left-4 top-[4.1rem] flex items-center gap-2 rounded-full panel px-3 py-1.5 text-[9.5px] font-extrabold uppercase tracking-[0.16em]">
          <span className="text-[#c58cff]">GPS</span>
          <span className="text-cream/90">{formatDistance(telemetry.waypoint.distance)}</span>
          <span className="text-cream/50">· {telemetry.waypoint.label}</span>
        </div>
      )}

      {/* ---------------- speedometer (non-touch) ---------------- */}
      {!isTouch && (
        <div className="absolute bottom-4 right-4 w-[186px] overflow-hidden rounded-2xl panel px-4 pb-4 pt-3 shadow-[0_18px_44px_-18px_rgba(0,0,0,0.85)] sm:bottom-6 sm:right-6 sm:w-[214px] sm:px-5 sm:pb-5 sm:pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow text-[9px] text-cream/50">Velocity</span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[8.5px] font-extrabold uppercase tracking-[0.16em] ${
                inCar ? "border-gold/40 bg-gold/12 text-gold" : "border-cream/15 bg-cream/5 text-cream/60"
              }`}
            >
              {inCar ? (health <= 0 ? "Wrecked" : "Drive") : "On foot"}
            </span>
          </div>
          <div className="mt-1 flex items-end gap-2">
            <div className="font-display text-[62px] leading-[0.84] tracking-[-0.01em] text-shadow-soft sm:text-[70px]">{speedText}</div>
            <div className="pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.22em] text-cream/50">mph</div>
          </div>
          <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-cream/12">
            <div
              className="h-full rounded-full bg-gradient-to-r from-coral via-gold to-[#ffe0a3] transition-[width] duration-150 ease-out"
              style={{ width: `${speedPct}%` }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="truncate text-[10px] font-bold uppercase tracking-[0.18em] text-cream/70">{telemetry.vehicleName ?? HERO.name}</span>
            <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.18em] text-cream/35">{inCar ? "Vela Bay" : "On foot"}</span>
          </div>
          {inCar && (
            <div className="mt-2.5 flex items-center justify-between text-[8.5px] font-extrabold uppercase tracking-[0.18em] text-cream/45">
              <span>Front wheels</span>
              <span className="flex items-center gap-2" aria-label={`Front wheels turned ${Math.round(telemetry.wheels)} degrees`}>
                {[0, 1].map((k) => (
                  <span key={k} className="block h-[15px] w-[6px] rounded-[2px] bg-gold" style={{ transform: `rotate(${telemetry.wheels.toFixed(1)}deg)` }} />
                ))}
                <span className="w-7 text-right tabular-nums text-cream/80">{Math.abs(Math.round(telemetry.wheels))}°</span>
              </span>
            </div>
          )}
          {inCar && (
            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[8.5px] font-extrabold uppercase tracking-[0.18em] text-cream/45">
                <span>Condition</span>
                <span style={{ color: healthColor }}>{health}%</span>
              </div>
              <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-cream/12">
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${health}%`, background: healthColor }} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- bottom hints (wide desktop) ---------------- */}
      {!isTouch && (
        <div className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 items-center gap-x-4 rounded-full panel px-4 py-2.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-cream/60 xl:flex">
          {inCar ? (
            <>
              <HintItem keys={["W", "S"]} label="Throttle" />
              <HintItem keys={["A", "D"]} label="Steer" />
              <HintItem keys={["Space"]} label="Handbrake / drift" />
              <HintItem keys={["C"]} label="Look back" />
              <HintItem keys={["H"]} label="Horn" />
              <HintItem keys={["M"]} label="Map" />
              <HintItem keys={["E"]} label="Exit" />
            </>
          ) : (
            <>
              <HintItem keys={["W", "A", "S", "D"]} label="Move" />
              <HintItem keys={["Shift"]} label="Sprint" />
              <HintItem keys={["LMB"]} label={telemetry.armed ? "Fire" : "Punch"} />
              <HintItem keys={["RMB"]} label={telemetry.armed ? "Aim" : "Block"} />
              {telemetry.armed && <HintItem keys={["R"]} label="Reload" />}
              <HintItem keys={["Alt"]} label="Hold for guns" />
              <HintItem keys={["Q"]} label="Last" />
              <HintItem keys={["E"]} label="Drive" />
              <HintItem keys={["M"]} label="Map" />
            </>
          )}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-28 bg-gradient-to-b from-ink/55 to-transparent" />
    </section>
  );
}

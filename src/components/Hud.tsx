import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import MealIcon from "@/components/MealIcon";
import WeaponArt from "@/components/WeaponArt";
import type { OpenWorldGame, Telemetry } from "@/game/engine";
import { WEAPONS } from "@/game/weapons";
import CombatOverlay from "./CombatOverlay";
import { clock, distance, money, raceTime, vital } from "./format";
import Minimap from "./Minimap";

interface HudProps {
  game: OpenWorldGame;
  telemetry: Telemetry;
  isTouch: boolean;
  onOpenMenu: () => void;
  onOpenMap: () => void;
}

const TONE = { chill: "text-[#8ce6da]", hype: "text-gold", startled: "text-[#ff9a78]" } as const;

function Bar({ value, color, label, className = "" }: { value: number; color: string; label: string; className?: string }) {
  return (
    <div className={`h-[7px] overflow-hidden rounded-[2px] bg-ink/75 ${className}`} role="img" aria-label={`${label} ${value}%`}>
      <div className="h-full transition-[width] duration-200" style={{ width: `${value}%`, background: color }} />
    </div>
  );
}

function Prompt({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="plate flex items-center gap-2.5 whitespace-nowrap rounded-lg py-2 pl-2.5 pr-3.5 text-[15px] font-semibold">
      <kbd className="keycap">{k}</kbd>
      {children}
    </div>
  );
}

const ON_FOOT = (armed: boolean): Array<[string, string]> => [
  ["Move", "WASD"],
  ["Sprint", "Shift"],
  [armed ? "Fire" : "Punch", "Left click"],
  [armed ? "Aim" : "Block", "Right click"],
  ["Weapons", "Hold Alt"],
  ["Camera view", "B"],
  ["Phone", "U"],
  ["Map", "M"],
  ["Pause and controls", "P"],
];
const DRIVING: Array<[string, string]> = [
  ["Drive and steer", "WASD"],
  ["Handbrake", "Space"],
  ["Indicate left / right", "Q / R"],
  ["Headlights", "L"],
  ["Look back", "C"],
  ["Horn", "H"],
  ["Camera view", "B"],
  ["Phone", "U"],
  ["Get out", "E"],
];

/** The tell-tales of a dashboard: lamps, indicators and the brake lights. */
function Telltales({ t }: { t: Telemetry }) {
  if (!t.headlights && !t.indicator && !t.brakeLights) return null;
  const arrow = (on: boolean, flip: boolean): ReactNode => (
    <svg viewBox="0 0 24 16" className={`h-[15px] w-[22px] ${flip ? "-scale-x-100" : ""}`} aria-hidden>
      <path d="M2 8 L11 2 L11 5.5 L22 5.5 L22 10.5 L11 10.5 L11 14 Z" fill={on ? "#4ade80" : "#2b3a30"} opacity={on ? 1 : 0.5} />
    </svg>
  );
  return (
    <div className="mb-1.5 flex items-center gap-2.5" role="img" aria-label={`Lights: ${t.headlights ? "on" : "off"}${t.indicator ? `, indicating ${t.indicator < 0 ? "left" : "right"}` : ""}`}>
      {arrow(t.indicator < 0 && t.indicatorLit, false)}
      {t.headlights && (
        <svg viewBox="0 0 24 16" className="h-[15px] w-[22px]" aria-hidden>
          <path d="M13 3 h4 a5 5 0 0 1 0 10 h-4 z" fill="#7dd3fc" />
          <path d="M2 4 h8 M2 8 h8 M2 12 h8" stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      {t.brakeLights && <span className="h-[9px] w-[9px] rounded-full bg-[#ff4d3d] shadow-[0_0_8px_#ff4d3d]" aria-hidden />}
      {arrow(t.indicator > 0 && t.indicatorLit, true)}
    </div>
  );
}

/** Keys worth knowing. Shown the first time on foot and the first time in a car, then gone. */
function Hints({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="hints hud-text grid grid-cols-[auto_auto] items-center justify-end gap-x-3 gap-y-1.5 text-[14px] font-semibold">
      {rows.map(([what, key]) => (
        <div key={what} className="contents">
          <dt className="text-right">{what}</dt>
          <dd><kbd className="keycap">{key}</kbd></dd>
        </div>
      ))}
    </dl>
  );
}

export default function Hud({ game, telemetry: t, isTouch, onOpenMenu, onOpenMap }: HudProps) {
  const [now, setNow] = useState(() => performance.now());
  const [drove, setDrove] = useState(0);
  useEffect(() => setNow(performance.now()), [t]);

  const inCar = t.mode === "car";
  useEffect(() => {
    if (inCar) setDrove((n) => n + 1);
  }, [inCar]);

  const health = t.vehicleHealth ?? 100;
  const arrived = t.arrivedAt > 0 && now - t.arrivedAt < 3400;
  const weak = !t.down && t.playerHp < 35;
  const lowMag = t.armed && t.mag <= Math.ceil(WEAPONS[t.weapon].mag * 0.25);
  const message = t.burning ? `Your car is on fire. ${isTouch ? "Tap Get out" : "Press E"}!` : t.notice ?? (arrived ? "You have arrived" : null);
  if (t.photo) return (
    <section aria-label="Photo mode" className="animate-hud-in pointer-events-none absolute inset-0 z-20 select-none font-body text-cream">
      <div className="plate absolute left-4 top-4 flex items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] font-semibold">
        <span className="tracking-widest text-gold">PHOTO MODE</span>
        {!isTouch && (
          <>
            <Prompt k="P">Exit</Prompt>
            <Prompt k="WASD">Move</Prompt>
            <Prompt k="Mouse">Look</Prompt>
            <Prompt k="Wheel">Zoom</Prompt>
            <Prompt k="[ ]">Lens</Prompt>
            <Prompt k="Space">Save shot</Prompt>
          </>
        )}
        {isTouch && <span className="text-cream/80">Drag to look · stick to move</span>}
      </div>
    </section>
  );

  return (
    <section aria-label="In-game display" className="animate-hud-in pointer-events-none absolute inset-0 z-20 select-none font-body text-cream">
      {/* ---------------- damage washes ---------------- */}
      {t.crashCount > 0 && <div key={t.crashCount} className="crash-flash absolute inset-0" />}
      {t.healthFlash > 0 && (
        <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at center, rgba(160,20,10,0) 40%, rgba(172,24,12,0.64) 100%)", opacity: Math.min(1, t.healthFlash * 1.1) }} />
      )}
      {weak && (
        <div className="low-health absolute inset-0" style={{ background: "radial-gradient(ellipse at center, rgba(120,10,4,0) 46%, rgba(130,12,6,0.6) 100%)", opacity: 0.35 + (35 - t.playerHp) / 55 }} />
      )}
      {!t.down && <CombatOverlay game={game} />}

      {/* ---------------- top left: the way into the menus while the cursor is free ---------------- */}
      {!isTouch && (
        <div className={`absolute left-6 top-6 transition-opacity duration-300 ${t.mouseLook ? "invisible opacity-0" : "opacity-100"}`}>
          <div className="flex gap-2">
            <button type="button" onClick={onOpenMenu} className="plate pointer-events-auto flex items-center gap-2.5 rounded-lg py-2 pl-2.5 pr-3.5 text-[14px] font-semibold transition-colors hover:bg-ink">
              <kbd className="keycap">P</kbd>Pause
            </button>
            <button type="button" onClick={onOpenMap} className="plate pointer-events-auto flex items-center gap-2.5 rounded-lg py-2 pl-2.5 pr-3.5 text-[14px] font-semibold transition-colors hover:bg-ink">
              <kbd className="keycap">M</kbd>Map
            </button>
          </div>
          <p className="hud-text mt-3 text-[14px] font-semibold">Click the view to look around with the mouse.</p>
        </div>
      )}

      {/* ---------------- top right: money and what is in hand ---------------- */}
      <div className={`absolute flex flex-col items-end ${isTouch ? "right-[4.4rem] top-3" : "right-6 top-5"}`}>
        <div className={`hud-text font-display leading-none tabular-nums text-[#9be08f] ${isTouch ? "text-[24px]" : "text-[34px]"}`}>{money(t.cash)}</div>
        <div className="hud-text mt-1 text-[13px] font-semibold tabular-nums text-cream/70" aria-label={`Time ${t.clock}, ${t.dayPhase}`}>{t.clock} · {t.dayPhase}{t.wet > 0.25 && <span className="text-sky-200/80"> · rain</span>}</div>
        {t.race && (
          <div className="hud-text mt-1 text-[13px] font-semibold tabular-nums text-amber-300/90" aria-label={`Street race ${t.race.name}`}>
            {t.race.live
              ? `${t.race.name} · ${["", "1st", "2nd", "3rd", "4th"][t.race.pos] ?? `${t.race.pos}th`} of ${t.race.total} · ${Math.round(t.race.pct * 100)}%`
              : `${t.race.name} · $${t.race.purse} · stop at the line${t.race.best ? ` · best ${raceTime(t.race.best)}` : ""}`}
          </div>
        )}
        {t.job && (
          <div className="hud-text mt-1 text-[13px] font-semibold tabular-nums text-emerald-300/90" aria-label="Courier job">
            {t.job.offer
              ? `Courier job · $${t.job.pay} · ${Math.round(t.job.distM)} m${isTouch ? "" : " · press J"}${t.job.mult > 1 ? ` · streak ×${t.job.mult.toFixed(1)}` : ""}`
              : `Courier job · $${t.job.pay} · ${Math.round(t.job.distM)} m · ${Math.ceil(t.job.leftS)}s${t.job.mult > 1 ? ` · streak ×${t.job.mult.toFixed(1)}` : ""}`}
          </div>
        )}
        {t.wanted > 0 && !t.down && (
          <div className="mt-2 flex" role="status" aria-label={`Wanted level ${t.wanted} of 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <svg key={n} viewBox="0 0 24 24" className={`hud-art h-6 w-6 ${n <= t.wanted ? `text-cream ${t.evading ? "evading" : ""}` : "text-ink/50"}`} fill="currentColor" aria-hidden="true">
                <path d="M12 2.4l2.9 6.1 6.7.9-4.9 4.6 1.2 6.7L12 17.6l-5.9 3.1 1.2-6.7L2.4 9.4l6.7-.9z" />
              </svg>
            ))}
          </div>
        )}
        {!t.down && !inCar && t.armed && (
          <div className={`flex items-center gap-3 ${isTouch ? "mt-1.5" : "mt-3"}`}>
            <WeaponArt id={t.weapon} className={`hud-art w-auto ${isTouch ? "h-6" : "h-9"}`} />
            <div className="hud-text min-w-[3.6rem] text-right font-display leading-none tabular-nums" aria-label={`${t.weaponName}, ${t.mag} loaded, ${t.reserve} spare`}>
              <span className={`${isTouch ? "text-[21px]" : "text-[28px]"} ${lowMag ? "text-[#ff7d5c]" : ""}`}>{t.mag}</span>
              <span className={`ml-1.5 text-cream/80 ${isTouch ? "text-[14px]" : "text-[17px]"}`}>{t.reserve}</span>
            </div>
          </div>
        )}
        {!t.down && !inCar && t.reload > 0 && (
          <div className="mt-2 h-1 w-28 overflow-hidden rounded-[2px] bg-ink/75" role="img" aria-label="Reloading">
            <div className="h-full bg-gold transition-[width] duration-100" style={{ width: `${Math.round(t.reload * 100)}%` }} />
          </div>
        )}
        {isTouch && inCar && (
          <div className="hud-text mt-1 flex items-baseline gap-1.5">
            <span className="font-display text-[38px] leading-none tabular-nums">{t.speedMph}</span>
            <span className="text-[13px] font-semibold">mph</span>
          </div>
        )}
        {isTouch && inCar && health < 100 && <Bar value={health} color={vital(health)} label="Car condition" className="mt-1.5 w-20" />}

        {/* who was hit, newest last */}
        <div className="mt-4 flex w-[200px] flex-col gap-2" aria-live="polite">
          {t.feed.slice(isTouch ? -2 : -4).map((f) => (
            <div key={f.id} className="animate-hud-in">
              <div className="hud-text flex items-baseline justify-end gap-2 text-[13px] font-semibold">
                <span className="truncate">{f.label}</span>
                <span className={`shrink-0 font-extrabold ${f.kind === "out" ? "text-[#ff7d5c]" : "text-gold"}`}>{f.kind === "out" ? (f.head ? "Headshot" : "Down") : `-${f.damage}`}</span>
              </div>
              {f.kind !== "out" && <Bar value={f.hp} color={vital(f.hp)} label="Their health" className="ml-auto mt-1 !h-1 w-24" />}
            </div>
          ))}
        </div>
      </div>

      {isTouch && (
        <button type="button" onClick={onOpenMenu} aria-label="Pause" className="touch-btn pointer-events-auto absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full">
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M3.5 2h3v12h-3zM9.5 2h3v12h-3z" /></svg>
        </button>
      )}

      {/* ---------------- minimap with health and armour under it ---------------- */}
      {!t.down && (
        <div className={`absolute ${isTouch ? "left-3 top-3 w-[124px]" : "bottom-6 left-6 w-[236px]"}`}>
          {!isTouch && (
            <div className="hud-text mb-2 truncate text-[15px] font-bold leading-tight">
              {t.location}
              <span className="font-semibold text-cream/85">{t.street ? `, ${t.street}` : ""}</span>
            </div>
          )}
          <button
            type="button"
            onPointerDown={(e) => {
              // Open on press: no waiting for a full click to register.
              e.preventDefault();
              onOpenMap();
            }}
            onClick={onOpenMap}
            tabIndex={isTouch ? 0 : -1}
            aria-label="Open the full map"
            className={`pointer-events-auto relative block w-full overflow-hidden rounded-[10px] shadow-[0_0_0_2px_rgba(9,13,12,0.75)] ${isTouch ? "h-[92px]" : "h-[156px]"}`}
          >
            <Minimap game={game} />
            {t.waypoint && <span className={`plate absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-md px-2 py-0.5 font-bold tabular-nums ${isTouch ? "text-[11px]" : "text-[13px]"}`}>{distance(t.waypoint.distance)}</span>}
          </button>
          <div className="mt-[7px] flex gap-1">
            <Bar value={t.playerHp} color={vital(t.playerHp)} label="Health" className="flex-[2]" />
            {t.armour > 0 && <Bar value={t.armour} color="#7fb8e6" label="Armour" className="flex-1" />}
          </div>
          {(t.fed > 0 || t.energy > 0) && (
            <div className={`hud-text flex text-[14px] font-bold tabular-nums ${isTouch ? "mt-1.5 gap-3" : "absolute bottom-0 left-full ml-4 flex-col gap-1.5"}`}>
              {t.fed > 0 && (
                <span className="flex items-center gap-1.5 text-[#ffb9a8]" title="Well fed: you recover faster">
                  <MealIcon className="hud-art h-4 w-4" />{clock(t.fed)}
                </span>
              )}
              {t.energy > 0 && (
                <span className="flex items-center gap-1.5 text-[#9be8f4]" title="Energy: you move faster">
                  <svg viewBox="0 0 24 24" className="hud-art h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M14 1L4 14h6.5L9 23l11-13.5h-7z" /></svg>{clock(t.energy)}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* ---------------- bottom right: the car, or keys to begin with ---------------- */}
      {!isTouch && !t.down && (
        <div className="absolute bottom-6 right-6 flex flex-col items-end">
          {inCar ? (
            <>
              {drove === 1 && <div className="mb-7"><Hints rows={DRIVING} /></div>}
              {t.drifting && <div className="hud-text mb-1 font-display text-[24px] leading-none tracking-[0.02em] tabular-nums text-gold">Drift {t.driftTime.toFixed(1)}s</div>}
              <Telltales t={t} />
              <div className="hud-text flex items-baseline gap-2">
                <span className="font-display text-[76px] leading-[0.95] tabular-nums">{t.speedMph}</span>
                <span className="text-[17px] font-bold">mph</span>
              </div>
              <div className="hud-text mt-1 text-[15px] font-bold">{health <= 0 ? `${t.vehicleName}, wrecked` : t.vehicleName}
                {t.vehiclePrice !== null && <span className="ml-2 font-semibold tabular-nums text-cream/70">${t.vehiclePrice.toLocaleString("en-US")}</span>}</div>
              <div className="relative mt-2 h-[7px] w-[190px] rounded-[2px] bg-ink/75" role="img" aria-label={`Car condition ${health}%`}>
                <div className="h-full rounded-[2px] transition-[width] duration-300" style={{ width: `${health}%`, background: vital(health) }} />
              </div>
              {/* Where the front wheels point */}
              <div className="relative mt-1.5 h-[3px] w-[190px] rounded-full bg-ink/60" role="img" aria-label={`Front wheels turned ${Math.round(t.wheels)} degrees`}>
                <span className="absolute -top-[2px] left-1/2 h-[7px] w-5 rounded-[2px] bg-cream transition-transform duration-100" style={{ transform: `translateX(calc(-50% + ${Math.max(-85, Math.min(85, t.wheels * 2.6)).toFixed(0)}px))` }} />
              </div>
            </>
          ) : drove === 0 && <Hints rows={ON_FOOT(t.armed)} />}
        </div>
      )}

      {/* ---------------- middle: messages, subtitles, prompts ---------------- */}
      {!t.down && message && (
        <div className="absolute left-1/2 top-[62%] -translate-x-1/2" role="status">
          <div className={`animate-hud-in whitespace-nowrap rounded-lg px-4 py-2 text-[15px] font-bold ${t.burning ? "bg-[#c2341a] text-[#fff8ec]" : "plate"}`}>{message}</div>
        </div>
      )}

      {t.dialogue && (
        <p className={`absolute left-1/2 -translate-x-1/2 text-balance text-center font-semibold ${isTouch ? "text-[14px] leading-[1.7] landscape:top-3 landscape:w-[calc(100vw-27rem)] portrait:top-[10.5rem] portrait:w-[calc(100vw-1.5rem)]" : "bottom-[6.6rem] w-[min(620px,calc(100vw-34rem))] text-[17px] leading-[1.75]"}`} aria-live="polite">
          <span className="subtitle">
            <span className={`font-extrabold ${TONE[t.dialogue.tone]}`}>{t.dialogue.speaker}</span>
            <span className="ml-2.5">{t.dialogue.text}</span>
          </span>
        </p>
      )}

      {!t.down && t.eating && (
        <div className={`plate absolute left-1/2 w-[210px] -translate-x-1/2 rounded-lg px-4 py-2.5 ${isTouch ? "landscape:bottom-5 portrait:top-[15rem]" : "bottom-6"}`} role="status">
          <div className="truncate text-center text-[14px] font-semibold">{t.eating.name}</div>
          <div className="mt-2 h-1 overflow-hidden rounded-[2px] bg-cream/20">
            <div className="h-full bg-[#ff8f78] transition-[width] duration-150 ease-linear" style={{ width: `${Math.round(t.eating.done * 100)}%` }} />
          </div>
        </div>
      )}

      {!isTouch && !t.down && !t.eating && !inCar && (t.prompt || t.npcPrompt) && (
        <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 gap-2">
          {t.prompt && <Prompt k="E">{t.prompt}</Prompt>}
          {t.npcPrompt && <Prompt k="G">Talk</Prompt>}
        </div>
      )}

      {/* ---------------- downed ---------------- */}
      {t.down && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#1d0503]/75 px-6 text-center">
          <div className="font-display text-[56px] uppercase leading-none sm:text-[92px]">You went down</div>
          <p className="mt-4 max-w-md text-[16px] font-semibold leading-relaxed text-cream/85">
            {{ police: "Vela PD got you, fine and all.", fight: "You lost the fight.", blast: "You were caught in the blast." }[t.downBy]} You wake up on Ocean Avenue.
          </p>
        </div>
      )}
    </section>
  );
}

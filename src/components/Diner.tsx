import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import MealIcon from "@/components/MealIcon";
import Turntable from "@/components/Turntable";
import { dishGeometry, dishMaterial } from "@/game/dishes";
import type { OpenWorldGame } from "@/game/engine";
import { EATERIES, ENERGY_PACE, type Dish, type DishId } from "@/game/food";

/** The dish itself; the stand frees what it shows, so it gets its own copy. */
const serve = (id: DishId): THREE.Object3D => new THREE.Mesh(dishGeometry(id).clone(), dishMaterial());

const minutes = (s: number): string => (s >= 60 ? `${Number((s / 60).toFixed(1))} min` : `${s} s`);
const effect = (d: Dish): string => (d.energy > d.fed ? `Energy ${minutes(d.energy)}` : `+${d.heal} health`);

/** A restaurant's menu: pick a dish, see what it does, order it. */
export default function Diner({ game, onClose }: { game: OpenWorldGame; onClose: () => void }) {
  const [menu] = useState(() => game.getMenu());
  const eatery = menu ? EATERIES[menu.id] : undefined;
  const [pick, setPick] = useState<Dish | undefined>(eatery?.menu[0]);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => closeRef.current?.focus({ preventScroll: true }), []);
  if (!menu || !eatery || !pick) return null;

  const accent = eatery.accent, poor = pick.price > menu.cash, after = Math.min(100, menu.hp + pick.heal);
  const order = (): void => {
    if (game.order(pick.id).ok) onClose();
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`${menu.name}, ${menu.area}`} className="absolute inset-0 z-40 flex flex-col overflow-hidden text-cream" style={{ background: `color-mix(in srgb, ${eatery.wall} 14%, #0d0b0a 86%)` }}>
      <header className="flex items-center justify-between gap-4 px-5 pb-3 pt-4 sm:px-9 sm:pt-7">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink sm:h-14 sm:w-14" style={{ background: accent }}>
            <MealIcon className="h-6 w-6 sm:h-8 sm:w-8" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display whitespace-nowrap text-[21px] uppercase leading-none tracking-[0.05em] sm:text-[28px] lg:text-[38px]">{menu.name}</h2>
            <p className="mt-1 truncate text-[13px] font-semibold text-cream/75">{eatery.cuisine}, {menu.area}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="font-display text-[21px] leading-none tabular-nums text-[#9be08f] sm:text-[34px]">${menu.cash.toLocaleString("en-US")}</div>
          <button ref={closeRef} type="button" onClick={onClose} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-cream/20 bg-cream/5 px-4 text-[13px] font-bold transition-colors hover:bg-cream/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold">
            Leave <span className="hidden sm:inline"><kbd className="keycap">Esc</kbd></span>
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-4 px-5 pb-6 sm:px-9 md:grid-cols-[230px_minmax(0,1fr)_270px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[290px_minmax(0,1fr)_330px] lg:gap-8 lg:pb-9">
        <nav aria-label="Menu" className="no-scrollbar flex min-h-0 gap-1 overflow-x-auto overscroll-x-contain md:flex-col md:overflow-x-visible md:overflow-y-auto md:overscroll-y-contain md:pr-1">
          {eatery.menu.map((d) => {
            const on = d.id === pick.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setPick(d)}
                aria-pressed={on}
                className={`flex w-full min-w-[212px] items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cream md:min-w-0 ${on ? "text-ink" : "hover:bg-cream/8"}`}
                style={on ? { background: accent } : undefined}
              >
                <span className="min-w-0">
                  <span className="block truncate font-display text-[18px] leading-tight tracking-[0.03em]">{d.name}</span>
                  <span className={`block truncate text-[12px] font-semibold ${on ? "text-ink/75" : "text-cream/75"}`}>{effect(d)}</span>
                </span>
                <span className="shrink-0 text-[14px] font-bold tabular-nums">${d.price}</span>
              </button>
            );
          })}
        </nav>

        <div className="relative min-h-[120px] md:h-auto" style={{ background: `radial-gradient(ellipse 60% 55% at 50% 54%, color-mix(in srgb, ${accent} 26%, transparent), transparent 72%)` }}>
          <Turntable id={pick.id} build={serve} seated accent={new THREE.Color(accent).getHex()} />
          {pick.hot && (
            <div key={pick.id} aria-hidden="true" className="steam pointer-events-none absolute left-1/2 top-[8%] h-[38%] w-[34%] -translate-x-1/2">
              <span /><span /><span />
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain md:justify-center">
          <div>
            <h3 className="font-display text-[32px] leading-[1.04] tracking-[0.02em] sm:text-[40px]">{pick.name}</h3>
            <p className="mt-2.5 text-[14px] leading-relaxed text-cream/75">{pick.blurb}</p>
          </div>
          <div>
            <div className="flex items-baseline justify-between text-[13px] font-semibold">
              <span className="text-cream/80">Health</span>
              <span className="tabular-nums">{after > menu.hp ? `${menu.hp} to ${after}` : "Already full"}</span>
            </div>
            <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-cream/12">
              <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 ease-out" style={{ width: `${after}%`, background: accent }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-cream" style={{ width: `${menu.hp}%` }} />
            </div>
          </div>
          {(pick.fed > 0 || pick.energy > 0) && (
            <dl className="space-y-2.5 text-[13px] font-semibold">
              {pick.fed > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-cream/80">Recover twice as fast</dt>
                  <dd className="tabular-nums">{minutes(pick.fed)}</dd>
                </div>
              )}
              {pick.energy > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-cream/80">Move {Math.round((ENERGY_PACE - 1) * 100)}% faster</dt>
                  <dd className="tabular-nums">{minutes(pick.energy)}</dd>
                </div>
              )}
            </dl>
          )}
          <button
            type="button"
            onClick={order}
            disabled={poor}
            className="flex min-h-12 w-full shrink-0 items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left text-[14px] font-bold text-ink transition-[filter] duration-150 hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream disabled:cursor-not-allowed disabled:bg-cream/10 disabled:text-cream/55 disabled:hover:brightness-100"
            style={poor ? undefined : { background: accent }}
          >
            <span>{pick.kind === "drink" ? "Order and drink" : "Order and eat"}</span>
            <span className="tabular-nums">{poor ? `$${pick.price - menu.cash} short` : `$${pick.price}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

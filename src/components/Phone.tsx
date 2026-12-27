import type { OpenWorldGame, Telemetry } from "@/game/engine";
import { money } from "@/components/format";

interface PhoneProps {
  game: OpenWorldGame;
  telemetry: Telemetry;
  onClose: () => void;
  onOpenMap: () => void;
}

const CAM_LABEL = { third: "Third person", first: "First person", hood: "Hood view" } as const;

/** App tile on the phone home screen. */
function AppTile({ label, sub, glyph, onTap }: { label: string; sub?: string; glyph: string; onTap: () => void }) {
  return (
    <button
      type="button"
      onClick={onTap}
      className="flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-2xl bg-cream/10 px-2 py-2.5 text-cream transition-colors hover:bg-cream/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
    >
      <span className="text-[22px] leading-none" aria-hidden="true">{glyph}</span>
      <span className="text-[12px] font-bold leading-tight">{label}</span>
      {sub && <span className="max-w-full truncate text-[10px] font-semibold text-cream/60">{sub}</span>}
    </button>
  );
}

/** Contact row: tap to put a GPS marker on the place and pocket the phone. */
function Contact({ name, sub, onTap }: { name: string; sub: string; onTap: () => void }) {
  return (
    <button
      type="button"
      onClick={onTap}
      className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-cream/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold/20 text-[16px] text-gold" aria-hidden="true">☎</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-bold text-cream">{name}</span>
        <span className="block truncate text-[12px] font-semibold text-cream/60">{sub}</span>
      </span>
      <span className="shrink-0 text-[12px] font-bold text-gold">GPS →</span>
    </button>
  );
}

/**
 * The phone, GTA-style: status line with the world clock, quick apps
 * (map, photo, courier work, camera view, time), and contacts that
 * drop a GPS marker — Sol Motors, the spray booths, the next race.
 */
export default function Phone({ game, telemetry: t, onClose, onOpenMap }: PhoneProps) {
  const call = (target: "dealer" | "spray" | "race" | "guns" | "food"): void => game.phoneCall(target);
  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex items-end justify-end p-3 sm:p-5" role="dialog" aria-modal="true" aria-label="Phone">
      <div className="animate-phone-in pointer-events-auto flex h-[min(620px,94dvh)] w-[min(330px,94vw)] flex-col overflow-hidden rounded-[2rem] border border-cream/25 bg-[#101418]/97 shadow-[0_18px_60px_rgba(0,0,0,0.65)] backdrop-blur">
        {/* status bar */}
        <div className="flex items-center justify-between px-5 pb-1 pt-3 text-[12px] font-bold text-cream">
          <span className="tabular-nums">{t.clock} · {t.dayPhase}</span>
          <span className="flex items-center gap-1.5" aria-hidden="true">
            <span className="flex items-end gap-[2px]">
              {[5, 8, 11, 14].map((h) => <span key={h} className="w-[3px] rounded-sm bg-cream/85" style={{ height: h }} />)}
            </span>
            <svg viewBox="0 0 24 12" className="h-3 w-6" aria-hidden="true"><rect x="1" y="1" width="18" height="10" rx="3" fill="none" stroke="currentColor" opacity="0.6" /><rect x="3" y="3" width="13" height="6" rx="1.5" fill="currentColor" /><rect x="20.5" y="4" width="2.5" height="4" rx="1" fill="currentColor" opacity="0.6" /></svg>
          </span>
        </div>
        <div className="flex items-center justify-between px-5 pb-2">
          <div>
            <div className="font-display text-[20px] leading-none text-cream">Vela <span className="text-gold">Phone</span></div>
            <div className="mt-1 text-[12px] font-semibold text-cream/60">{t.wet > 0.25 ? "Rain over the bay" : "Clear over the bay"}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close phone"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cream/10 text-[16px] font-bold text-cream transition-colors hover:bg-cream/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
          {/* status card */}
          <div className="mb-3 rounded-2xl bg-cream/8 px-4 py-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] font-bold uppercase tracking-wider text-cream/55">Cash</span>
              <span className="font-display text-[22px] leading-none tabular-nums text-[#9be08f]">{money(t.cash)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[13px] font-semibold text-cream/80">
              <span>{t.vehicleName ? `${t.vehicleName} · ${t.vehicleHealth ?? 100}%` : "On foot"}</span>
              {t.wanted > 0
                ? <span aria-label={`Wanted level ${t.wanted}`}>{"★".repeat(t.wanted)}<span className="text-cream/30">{"★".repeat(5 - t.wanted)}</span></span>
                : <span className="text-cream/50">No heat</span>}
            </div>
            {t.job && (
              <div className="mt-1.5 text-[13px] font-semibold text-emerald-300/90">
                {t.job.offer ? `Courier offer · $${t.job.pay}` : `Courier job · $${t.job.pay} · ${Math.ceil(t.job.leftS)}s left`}
              </div>
            )}
          </div>

          {/* apps */}
          <div className="grid grid-cols-3 gap-2">
            <AppTile label="Map" glyph="🗺" onTap={() => { game.closePhone(); onOpenMap(); }} />
            <AppTile label="Photo" glyph="📷" onTap={() => { game.closePhone(); game.togglePhoto(); }} />
            <AppTile label="Courier" glyph="📦" sub={t.job?.offer ? `$${t.job.pay} offer` : undefined} onTap={() => { game.closePhone(); game.toggleJob(); }} />
            <AppTile label="View" glyph="👁" sub={CAM_LABEL[t.camMode]} onTap={() => game.cycleCamera()} />
            <AppTile label="+1 hour" glyph="🕐" sub={t.dayPhase} onTap={() => game.skipTime(1)} />
            <AppTile label="Race" glyph="🏁" sub="Nearest start" onTap={() => call("race")} />
          </div>

          {/* contacts */}
          <h3 className="mb-1 mt-4 px-1 text-[12px] font-bold uppercase tracking-wider text-cream/55">Contacts · tap for GPS</h3>
          <div className="flex flex-col">
            <Contact name="Sol Motors" sub="Cars · buy, trade in, sell" onTap={() => call("dealer")} />
            <Contact name="Pay'n Spray" sub="Nearest booth · $200 respray + repair" onTap={() => call("spray")} />
            <Contact name="Street race" sub="Nearest start line" onTap={() => call("race")} />
            <Contact name="Vela Arms" sub="Nearest gun shop" onTap={() => call("guns")} />
            <Contact name="Kitchen" sub="Nearest restaurant" onTap={() => call("food")} />
          </div>
          <p className="px-1 pb-1 pt-3 text-[12px] font-semibold leading-relaxed text-cream/50">
            Press <kbd className="keycap">U</kbd> or tap ✕ to pocket the phone. <kbd className="keycap">B</kbd> changes the camera view.
          </p>
        </div>
        <div className="mx-auto mb-2 h-1 w-24 shrink-0 rounded-full bg-cream/40" aria-hidden="true" />
      </div>
    </div>
  );
}

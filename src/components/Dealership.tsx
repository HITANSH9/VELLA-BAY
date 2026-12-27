import { useCallback, useEffect, useRef, useState } from "react";
import Turntable from "@/components/Turntable";
import { money } from "@/components/format";
import type { OpenWorldGame } from "@/game/engine";
import { VENUES } from "@/game/layout";
import { CAR_SPECS, MODELS, type CarModel } from "@/game/vehicles";

/** Every car that can be bought, cheapest first. Prices decide how rare each one is out on the street. */
const CATALOG = MODELS.slice().sort((a, b) => CAR_SPECS[a].price - CAR_SPECS[b].price);
const FALLBACK_PAINTS = ["#c9ccce", "#22262b", "#7d1f1f", "#1d4f8f", "#3f7d1e"] as const;
const TOP = Math.max(...MODELS.map((m) => CAR_SPECS[m].maxSpeed));
const ACC = Math.max(...MODELS.map((m) => CAR_SPECS[m].accel));
const GRIP = Math.max(...MODELS.map((m) => CAR_SPECS[m].grip));

function Bar({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px] font-semibold">
        <span className="text-cream/75">{label}</span>
        <span className="tabular-nums text-cream">{text}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-cream/12">
        <div className="h-full rounded-full bg-gold transition-[width] duration-500 ease-out" style={{ width: `${Math.round(Math.max(0.04, Math.min(1, value)) * 100)}%` }} />
      </div>
    </div>
  );
}

export default function Dealership({ game, onClose }: { game: OpenWorldGame; onClose: () => void }) {
  const dealer = VENUES.find((v) => v.kind === "cars");
  const [info, setInfo] = useState(() => game.dealerInfo());
  const [pick, setPick] = useState<CarModel>(() => game.dealerInfo().mine?.model ?? "corolla");
  const [color, setColor] = useState<string>(() => game.dealerInfo().mine?.color ?? CAR_SPECS.corolla.paints?.[0] ?? FALLBACK_PAINTS[0]);
  const [receipt, setReceipt] = useState<{ ok: boolean; text: string; at: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => closeRef.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (!receipt) return;
    const id = window.setTimeout(() => setReceipt(null), 2200);
    return () => window.clearTimeout(id);
  }, [receipt]);

  const build = useCallback(
    (id: string) => {
      const [m, c] = id.split(":");
      return game.carPreview(m as CarModel, c);
    },
    [game],
  );

  const spec = CAR_SPECS[pick];
  const paints = spec.paints ?? FALLBACK_PAINTS;
  const effColor = paints.includes(color) ? color : paints[0];
  const mine = info.mine;
  const trade = mine ? mine.trade : 0;
  const cost = spec.price - trade;
  const poor = cost > info.cash;
  const isMine = mine?.model === pick;

  const buy = (): void => {
    setReceipt({ ...game.buyCar(pick, effColor), at: Date.now() });
    setInfo(game.dealerInfo());
  };

  const sell = (): void => {
    setReceipt({ ...game.sellCar(), at: Date.now() });
    setInfo(game.dealerInfo());
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`${dealer?.name ?? "Sol Motors"}, ${dealer?.area ?? ""}`} className="absolute inset-0 z-40 flex flex-col overflow-hidden bg-[#0d0c0a]/94 text-cream backdrop-blur-sm">
      <header className="flex items-center justify-between gap-4 px-5 pb-3 pt-4 sm:px-9 sm:pt-7">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
          <svg viewBox="0 0 48 32" className="h-7 w-10 shrink-0 text-gold sm:h-10 sm:w-14" fill="currentColor" aria-hidden="true">
            <path d="M6 22l4.5-8.5A6 6 0 0 1 16 10h9l5.5 5.5 5 .5c2 .2 3.5 1.8 3.5 4v2h-4.7a4.8 4.8 0 0 0-9.5 0H14.2a4.8 4.8 0 0 0-9.5 0H3v-1.5c0-.4.3-.7.7-.7L6 22z" opacity=".9" />
            <circle cx="14" cy="22" r="3.4" />
            <circle cx="29.5" cy="22" r="3.4" />
          </svg>
          <div className="min-w-0">
            <h2 className="font-display whitespace-nowrap text-[21px] uppercase leading-none tracking-[0.03em] sm:text-[28px] lg:text-[38px]">{dealer?.name ?? "Sol Motors"}</h2>
            <p className="mt-1 truncate text-[13px] font-semibold text-cream/75">{dealer?.area ?? ""} · every car on the stand, yours to keep</p>
          </div>
        </div>
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="text-right">
            <div className="font-display text-[21px] leading-none tabular-nums text-[#9be08f] sm:text-[28px] lg:text-[34px]">{money(info.cash)}</div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-cream/20 bg-cream/5 px-4 text-[13px] font-bold transition-colors hover:bg-cream/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold">
            Leave <span className="hidden sm:inline"><kbd className="keycap">Esc</kbd></span>
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-4 px-5 pb-6 sm:px-9 md:grid-cols-[210px_minmax(0,1fr)_290px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[250px_minmax(0,1fr)_340px] lg:gap-8 lg:pb-9">
        <nav aria-label="Cars for sale" className="no-scrollbar flex max-h-44 min-h-0 gap-1 overflow-x-auto overscroll-x-contain md:max-h-none md:flex-col md:overflow-y-auto md:overflow-x-visible md:overscroll-y-contain md:pr-1">
          {CATALOG.map((m) => {
            const s = CAR_SPECS[m];
            const yours = mine?.model === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setPick(m)}
                aria-pressed={pick === m}
                className={`flex w-full min-w-[196px] shrink-0 items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold md:min-w-0 ${pick === m ? "bg-gold text-ink" : "text-cream hover:bg-cream/8"}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-display text-[19px] leading-tight tracking-[0.03em]">{s.name}</span>
                  <span className={`block truncate text-[12px] font-semibold ${pick === m ? "text-ink/70" : "text-cream/70"}`}>
                    {yours ? "Yours · parked out front" : `${s.type} · ${Math.round(s.maxSpeed * 2.237)} mph`}
                  </span>
                </span>
                <span className={`shrink-0 text-[13px] font-bold tabular-nums ${yours ? "opacity-60" : ""}`}>{yours ? "Owned" : money(s.price)}</span>
              </button>
            );
          })}
        </nav>

        <div className="relative min-h-[120px] md:h-auto" style={{ background: "radial-gradient(ellipse 60% 55% at 50% 52%, rgba(72,150,180,0.30), rgba(20,40,60,0) 72%)" }}>
          <Turntable id={`${pick}:${effColor}`} build={build} seated />
          {receipt && (
            <div key={receipt.at} role="status" className={`animate-hud-in absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-bold ${receipt.ok ? "bg-[#9be08f] text-ink" : "bg-coral text-ink"}`}>
              {receipt.text}
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain md:justify-center">
          <div>
            <h3 className="font-display text-[34px] leading-none tracking-[0.02em] sm:text-[42px]">{spec.name}</h3>
            <p className="mt-2.5 text-[14px] leading-relaxed text-cream/75">
              {spec.type} · {spec.length.toFixed(1)} m · comes with a full tank and our regards.
            </p>
          </div>
          <div className="space-y-3">
            <Bar label="Top speed" value={spec.maxSpeed / TOP} text={`${Math.round(spec.maxSpeed * 2.237)} mph`} />
            <Bar label="Acceleration" value={spec.accel / ACC} text={`${spec.accel.toFixed(1)} m/s²`} />
            <Bar label="Grip" value={spec.grip / GRIP} text={spec.grip.toFixed(2)} />
          </div>
          <div>
            <div className="mb-2 text-[12px] font-semibold text-cream/75">Paint</div>
            <div className="flex flex-wrap gap-2">
              {paints.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setColor(p)}
                  aria-label={`Paint ${p}`}
                  aria-pressed={effColor === p}
                  className={`h-9 w-9 rounded-full border-2 transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${effColor === p ? "border-gold" : "border-cream/25"}`}
                  style={{ background: p }}
                />
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {mine && (
              <div className="flex justify-between text-[13px] font-semibold text-cream/70">
                <span>Trade-in · your {CAR_SPECS[mine.model].name}</span>
                <span className="tabular-nums text-[#9be08f]">−{money(trade)}</span>
              </div>
            )}
            <button
              type="button"
              onClick={buy}
              disabled={poor}
              className="flex min-h-12 w-full shrink-0 items-center justify-between gap-3 rounded-xl bg-gold px-4 py-2.5 text-left text-[13px] font-bold text-ink transition-colors duration-150 hover:bg-[#ffb95c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:bg-cream/10 disabled:text-cream/50"
            >
              <span>{isMine ? "Buy a fresh one" : "Buy it"}</span>
              <span className="shrink-0 tabular-nums">{poor ? `${money(cost - info.cash)} short` : money(cost)}</span>
            </button>
            {mine && (
              <button
                type="button"
                onClick={sell}
                className="flex min-h-12 w-full shrink-0 items-center justify-between gap-3 rounded-xl border border-cream/20 bg-cream/5 px-4 py-2.5 text-left text-[13px] font-bold text-cream transition-colors duration-150 hover:bg-cream/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
              >
                <span>Sell your {CAR_SPECS[mine.model].name}</span>
                <span className="shrink-0 tabular-nums text-[#9be08f]">+{money(trade)}</span>
              </button>
            )}
            <p className="text-[12px] font-semibold text-cream/55">It will be parked out front when you leave. The floor models are not for driving away.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface IntroProps {
  ready: boolean;
  error: string | null;
  starting: boolean;
  onStart: () => void;
}

const CONTROL_ROWS: Array<{ keys: string[]; label: string }> = [
  { keys: ["W", "A", "S", "D"], label: "Walk, steer and drive" },
  { keys: ["Shift"], label: "Sprint on foot" },
  { keys: ["Space"], label: "Jump / handbrake" },
  { keys: ["E"], label: "Take or leave a car, shop, order food" },
  { keys: ["G", "H"], label: "Greet locals / honk horn" },
  { keys: ["Mouse"], label: "Click the view, then look freely around" },
  { keys: [",", "."], label: "Orbit the camera · C looks back" },
  { keys: ["Alt"], label: "Hold for weapons · LMB fire · RMB aim" },
  { keys: ["M"], label: "Whole-city map & GPS routes" },
];

const BG_DESKTOP =
  "linear-gradient(100deg, rgba(7,12,10,0.985) 0%, rgba(7,12,10,0.95) 23%, rgba(7,12,10,0.72) 43%, rgba(7,12,10,0.22) 68%, rgba(7,12,10,0.08) 84%, rgba(7,12,10,0.34) 100%), linear-gradient(0deg, rgba(7,12,10,0.66) 0%, rgba(7,12,10,0) 36%)";
const BG_MOBILE =
  "linear-gradient(180deg, rgba(7,12,10,0.6) 0%, rgba(7,12,10,0.82) 34%, rgba(7,12,10,0.93) 72%, rgba(7,12,10,0.97) 100%)";

function Key({ children, dark = false }: { children: string; dark?: boolean }) {
  return <kbd className={`keycap ${dark ? "keycap-dark" : ""}`}>{children}</kbd>;
}

export default function Intro({ ready, error, starting, onStart }: IntroProps) {
  const blocked = !ready || !!error || starting;
  return (
    <section
      aria-label="Welcome to Vela Bay"
      aria-hidden={starting}
      className={`absolute inset-0 z-30 overflow-y-auto overflow-x-hidden text-cream no-scrollbar transition-opacity duration-[1100ms] ease-out ${
        starting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {/* Readability wash: stronger on phones, cinematic and open on desktop. */}
      <div className="pointer-events-none absolute inset-0 sm:hidden" style={{ background: BG_MOBILE }} />
      <div className="pointer-events-none absolute inset-0 hidden sm:block" style={{ background: BG_DESKTOP }} />
      <div className="bar-grain pointer-events-none absolute inset-0 opacity-[0.35] mix-blend-soft-light" />

      <div className="relative mx-auto flex min-h-full w-full max-w-[1640px] flex-col px-5 py-5 sm:px-8 sm:py-7 lg:px-14 lg:py-9">
        {/* ---------- top bar ---------- */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gold font-display text-2xl leading-none text-ink shadow-[0_10px_30px_-10px_rgba(243,162,60,0.9)]">
              V
            </div>
            <div>
              <div className="font-display text-[19px] leading-none tracking-[0.09em]">VELA BAY</div>
              <div className="mt-1 text-[9px] font-bold uppercase tracking-[0.26em] text-cream/55">
                An original open world
              </div>
            </div>
          </div>
          <div className="hidden items-center gap-3 text-[10px] font-bold uppercase tracking-[0.22em] text-cream/55 md:flex">
            <span className="inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              Live scene
            </span>
            <span className="h-3 w-px bg-cream/20" />
            <span>Three.js / WebGL</span>
          </div>
        </header>

        {/* ---------- hero copy ---------- */}
        <main className="intro-main flex flex-1 items-center py-7 sm:py-10">
          <div className="w-full max-w-[760px]">
            <div
              className="animate-fade-up flex items-center gap-3"
              style={{ animationDelay: "70ms" }}
            >
              <span className="h-px w-8 bg-gold" />
              <span className="eyebrow text-gold">Open-world driving sandbox</span>
            </div>

            <h1 className="mt-4 font-display text-[clamp(3.5rem,15.5vw,6rem)] uppercase leading-[0.83] tracking-[-0.008em] text-shadow-soft sm:mt-5 sm:text-[clamp(4.6rem,9.4vw,9rem)]">
              <span
                className="animate-fade-up block"
                style={{ animationDelay: "150ms" }}
              >
                The city
              </span>
              <span
                className="animate-fade-up block text-gold"
                style={{ animationDelay: "230ms" }}
              >
                is yours<span className="text-cream">.</span>
              </span>
            </h1>

            <p
              className="animate-fade-up mt-5 max-w-[540px] text-[14px] leading-relaxed text-cream/74 sm:mt-6 sm:text-[15.5px]"
              style={{ animationDelay: "320ms" }}
            >
              You&apos;re Dario Sol, night courier with the evening off. Roam all of Vela Bay on
              foot, take any car you like, and let the city get on with its life around you.
            </p>

            <div
              className="animate-fade-up mt-7 flex flex-wrap items-center gap-x-5 gap-y-4 sm:mt-8"
              style={{ animationDelay: "400ms" }}
            >
              <button
                type="button"
                onClick={onStart}
                disabled={blocked}
                className="group inline-flex min-h-[52px] items-center gap-4 rounded-full bg-gold px-6 py-3.5 text-[12px] font-extrabold uppercase tracking-[0.2em] text-ink shadow-[0_22px_60px_-22px_rgba(243,162,60,0.95)] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-[#ffb65a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-65 disabled:hover:translate-y-0 sm:px-8 sm:py-4"
              >
                {!ready && !error ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink/25 border-t-ink" />
                    Building the city
                  </>
                ) : error ? (
                  "WebGL unavailable"
                ) : starting ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink/25 border-t-ink" />
                    Rolling out
                  </>
                ) : (
                  <>
                    Start driving
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-gold transition-transform duration-200 group-hover:translate-x-0.5">
                      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
                        <path
                          d="M3 8h9M8.5 4l4 4-4 4"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </>
                )}
              </button>

              <div className="text-[11px] font-semibold uppercase leading-relaxed tracking-[0.16em] text-cream/50">
                Forty-eight blocks. One coastline.
                <br className="hidden sm:block" />
                <span className="text-cream/38"> All of it open.</span>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 max-w-[560px] rounded-2xl border border-coral/40 bg-coral/10 p-4 text-[12.5px] leading-relaxed text-cream/85"
              >
                <strong className="font-extrabold text-cream">The world could not start.</strong>{" "}
                This experience needs WebGL. Try enabling hardware acceleration or opening it in a
                current desktop or mobile browser.
                <span className="mt-2 block break-words font-mono text-[10px] text-cream/45">
                  {error}
                </span>
              </div>
            )}

            {/* ---------- controls ---------- */}
            <div className="intro-controls mt-8 hidden sm:block">
              <div className="eyebrow mb-3 text-cream/40">How it works</div>
              <div className="grid max-w-[600px] grid-cols-2 gap-x-8 gap-y-3.5">
                {CONTROL_ROWS.map((row) => (
                  <div key={row.label} className="flex items-center gap-3">
                    <span className="flex shrink-0 items-center gap-1">
                      {row.keys.map((k) => (
                        <Key key={k}>{k}</Key>
                      ))}
                    </span>
                    <span className="text-[12.5px] font-medium text-cream/72">{row.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <p className="mt-7 max-w-[520px] text-[12.5px] leading-relaxed text-cream/68 sm:hidden">
              Touch controls appear once you start: joystick to move, drag the view to orbit, and tap
              <span className="font-bold text-gold"> DRIVE </span>
              when you get close to a car.
            </p>
          </div>
        </main>

        {/* ---------- footer ---------- */}
        <footer className="intro-footer flex items-end justify-between gap-4 pb-1 text-[9.5px] font-bold uppercase tracking-[0.2em] text-cream/38">
          <div className="hidden max-w-[680px] items-start gap-2.5 normal-case tracking-normal sm:flex">
            <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-cream/25" />
            <span className="text-[10.5px] leading-relaxed text-cream/42">
              Original, procedurally built world. Terrain, skyline, vehicles, names and characters
              are original creations — no map or asset data from existing games is included.
            </span>
          </div>
          <div className="flex items-center gap-3 whitespace-nowrap">
            <span>Six districts</span>
            <span className="h-1 w-1 rounded-full bg-cream/25" />
            <span>One coastline</span>
            <span className="hidden h-1 w-1 rounded-full bg-cream/25 sm:block" />
            <span className="hidden sm:block">Yours to roam</span>
          </div>
        </footer>
      </div>
    </section>
  );
}

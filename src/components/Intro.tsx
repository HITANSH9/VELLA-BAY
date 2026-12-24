interface IntroProps {
  ready: boolean;
  /** Share of the art loaded so far, 0..1. */
  loaded: number;
  error: string | null;
  starting: boolean;
  isTouch: boolean;
  onStart: () => void;
}

const KEYS: Array<[string, string]> = [
  ["WASD", "Walk and drive"],
  ["Mouse", "Look around"],
  ["E", "Get in a car"],
  ["Hold Alt", "Choose a weapon"],
  ["M", "Map"],
];

/** Title screen over the live city. */
export default function Intro({ ready, loaded, error, starting, isTouch, onStart }: IntroProps) {
  return (
    <section
      aria-label="Vela Bay"
      aria-hidden={starting}
      className={`absolute inset-0 z-30 flex flex-col overflow-y-auto p-5 text-cream transition-opacity duration-[1100ms] ease-out sm:p-10 lg:p-14 ${starting ? "pointer-events-none opacity-0" : "opacity-100"}`}
      style={{ background: "linear-gradient(75deg, rgba(7,12,10,0.9) 0%, rgba(7,12,10,0.66) 34%, rgba(7,12,10,0) 68%), linear-gradient(0deg, rgba(7,12,10,0.8) 0%, rgba(7,12,10,0) 34%)" }}
    >
      <h1 className="animate-fade-up mt-auto font-display text-[clamp(3.4rem,min(24vw,25vh),17rem)] uppercase leading-[0.86]">
        Vela<br />Bay
      </h1>
      <p className="animate-fade-up mt-[2.5vh] max-w-[30rem] text-[16px] font-medium leading-relaxed text-cream/90 sm:text-[18px]" style={{ animationDelay: "90ms" }}>
        You&apos;re Dario Sol, a night courier with the evening off. Walk the city, take any car you like, and see where it goes.
      </p>

      {error ? (
        <div role="alert" className="mt-7 max-w-[34rem] rounded-lg bg-[#5a1a0d] p-4 text-[15px] leading-relaxed">
          <strong className="font-extrabold">The city could not start.</strong> The game needs WebGL. Turn on hardware acceleration, or try a current version of Chrome, Edge, Firefox or Safari.
          <span className="mt-2 block break-words font-mono text-[12px] text-cream/75">{error}</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={onStart}
          disabled={!ready || starting}
          className="animate-fade-up mt-[3.5vh] min-h-[56px] shrink-0 min-w-[13rem] self-start rounded-lg bg-gold px-9 font-display text-[26px] uppercase leading-none tracking-[0.02em] text-ink transition-colors hover:bg-[#ffb95c] focus-visible:outline-offset-4 disabled:bg-cream/20 disabled:text-cream"
          style={{ animationDelay: "160ms" }}
        >
          {ready ? "Play" : loaded < 1 ? `Loading ${Math.floor(loaded * 100)}%` : "Building city"}
        </button>
      )}

      <div className="animate-fade-up mt-[4.5vh] flex flex-wrap gap-x-7 gap-y-3 text-[15px] font-semibold" style={{ animationDelay: "230ms" }}>
        {isTouch ? (
          <span>Left stick to move. Drag the view to look around.</span>
        ) : (
          KEYS.map(([key, what]) => (
            <span key={key} className="flex items-center gap-2.5">
              <kbd className="keycap">{key}</kbd>
              {what}
            </span>
          ))
        )}
      </div>
    </section>
  );
}

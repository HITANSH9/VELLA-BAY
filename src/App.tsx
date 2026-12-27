import { useCallback, useEffect, useRef, useState } from "react";
import Armory from "@/components/Armory";
import Diner from "@/components/Diner";
import Dealership from "@/components/Dealership";
import GameCanvas from "@/components/GameCanvas";
import Hud from "@/components/Hud";
import Intro from "@/components/Intro";
import PauseMenu from "@/components/PauseMenu";
import Phone from "@/components/Phone";
import TouchControls from "@/components/TouchControls";
import WeaponWheel from "@/components/WeaponWheel";
import WorldMap from "@/components/WorldMap";
import type { OpenWorldGame, Telemetry } from "@/game/engine";
import { getBaseMap } from "@/game/mapcanvas";

type Phase = "intro" | "starting" | "playing";

const INITIAL_TELEMETRY: Telemetry = {
  mode: "foot",
  speedMph: 0,
  photo: false,
  job: null,
  vehicleName: null,
  vehiclePrice: null,
  location: "Vesper Beach",
  street: null,
  prompt: null,
  npcPrompt: null,
  dialogue: null,
  drifting: false,
  driftTime: 0,
  vehicleHealth: null,
  wheels: 0,
  headlights: false,
    clock: "16:42",
    wet: 0,
    race: null,
  indicator: 0,
  indicatorLit: false,
  brakeLights: false,
  mouseLook: false,
  playerHp: 100,
  down: false,
  wanted: 0,
  weapon: "fists",
  weaponName: "Fists",
  mag: 0,
  reserve: 0,
  reload: 0,
  armed: false,
  evading: false,
  burning: false,
  downBy: "fight",
  notice: null,
  cash: 0,
  armour: 0,
  owned: ["fists", "pistol"],
  shopping: null,
  fed: 0,
  energy: 0,
  eating: null,
  healthFlash: 0,
  crashCount: 0,
  feed: [],
  waypoint: null,
  arrivedAt: 0,
  camMode: "third",
  phoneOpen: false,
  dayPhase: "Afternoon",
};

function useIsTouch(): boolean {
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(hover: none) and (pointer: coarse)");
    const update = (): void => setIsTouch(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return isTouch;
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("intro");
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [game, setGame] = useState<OpenWorldGame | null>(null);
  const [telemetry, setTelemetry] = useState<Telemetry>(INITIAL_TELEMETRY);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const gameRef = useRef<OpenWorldGame | null>(null);
  const isTouch = useIsTouch();

  const handleReady = useCallback((instance: OpenWorldGame) => {
    gameRef.current = instance;
    setGame(instance);
    setReady(true);
    setError(null);
    // Paint the shared map once while the intro is idle, so opening the
    // minimap / world map later never hitches.
    const warm = (): void => {
      void getBaseMap();
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(warm, { timeout: 2500 });
    else window.setTimeout(warm, 900);
  }, []);

  const handleError = useCallback((message: string) => {
    setReady(false);
    setError(message || "WebGL is unavailable in this browser.");
  }, []);

  /* Poll HUD telemetry at 10 Hz while the game is live. */
  useEffect(() => {
    if (phase !== "playing" || !game) return;
    const read = (): void => setTelemetry(game.getTelemetry());
    read();
    const id = window.setInterval(read, 100);
    return () => window.clearInterval(id);
  }, [phase, game]);

  /* The simulation pauses while any overlay is open. */
  useEffect(() => {
    gameRef.current?.setPaused(menuOpen || mapOpen || telemetry.shopping !== null || telemetry.phoneOpen);
  }, [menuOpen, mapOpen, telemetry.shopping, telemetry.phoneOpen]);

  const handleStart = useCallback(async (): Promise<void> => {
    const instance = gameRef.current;
    if (!instance || phase !== "intro") return;
    setPhase("starting");
    try {
      await instance.start();
      setTelemetry(instance.getTelemetry());
      setPhase("playing");
    } catch (err) {
      console.error("Vela Bay failed to start the roam:", err);
      setPhase("intro");
      setReady(false);
      setError(err instanceof Error && err.message ? err.message : "The camera transition failed.");
    }
  }, [phase]);

  const openMenu = useCallback((): void => {
    if (phase !== "playing") return;
    setMapOpen(false);
    setMenuOpen(true);
  }, [phase]);

  const closeMenu = useCallback((): void => setMenuOpen(false), []);
  const openMap = useCallback((): void => {
    if (phase !== "playing") return;
    setMenuOpen(false);
    setMapOpen(true);
  }, [phase]);
  const closeMap = useCallback((): void => setMapOpen(false), []);
  const closeShop = useCallback((): void => {
    const instance = gameRef.current;
    if (!instance) return;
    instance.closeShop();
    setTelemetry(instance.getTelemetry());
  }, []);

  /* Keyboard: M toggles the map, P or Esc the pause menu; Esc also closes whatever is open. */
  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (telemetry.phoneOpen && (event.key === "Escape" || event.code === "KeyU") && !event.repeat) {
        event.preventDefault();
        gameRef.current?.closePhone();
      } else if (telemetry.shopping) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        closeShop();
      } else if (event.code === "KeyM" && !event.repeat) {
        event.preventDefault();
        setMenuOpen(false);
        setMapOpen((open) => !open);
      } else if ((event.key === "Escape" || event.code === "KeyP" || event.key === "?") && !event.repeat) {
        // The first Esc only frees the mouse: the browser keeps that one to itself.
        event.preventDefault();
        setMapOpen(false);
        setMenuOpen(!mapOpen && !menuOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, mapOpen, menuOpen, telemetry.shopping, telemetry.phoneOpen, closeShop]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-ink font-body text-cream">
      <GameCanvas onReady={handleReady} onError={handleError} onProgress={setLoaded} />

      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{ background: "radial-gradient(ellipse at center, rgba(5,8,7,0) 54%, rgba(5,8,7,0.42) 100%)" }}
      />

      {phase !== "playing" && <Intro ready={ready} loaded={loaded} error={error} starting={phase === "starting"} isTouch={isTouch} onStart={handleStart} />}

      {phase === "playing" && game && (
        <>
          {/* Faded rather than removed, so its one-time key hints don't start over. */}
          <div className={menuOpen || mapOpen || telemetry.shopping || telemetry.phoneOpen ? "opacity-0" : ""}>
            <Hud game={game} telemetry={telemetry} isTouch={isTouch} onOpenMenu={openMenu} onOpenMap={openMap} />
          </div>
          {isTouch && !mapOpen && !menuOpen && !telemetry.shopping && !telemetry.phoneOpen && <TouchControls game={game} telemetry={telemetry} />}
          {mapOpen && <WorldMap game={game} onClose={closeMap} />}
          {telemetry.phoneOpen && !mapOpen && <Phone game={game} telemetry={telemetry} onClose={() => gameRef.current?.closePhone()} onOpenMap={openMap} />}
          {telemetry.shopping === "guns" && <Armory game={game} onClose={closeShop} />}
          {telemetry.shopping === "food" && <Diner game={game} onClose={closeShop} />}
          {telemetry.shopping === "cars" && <Dealership game={game} onClose={closeShop} />}
          <WeaponWheel game={game} />
          {menuOpen && <PauseMenu
            isTouch={isTouch}
            onClose={closeMenu}
            onOpenMap={openMap}
            quality={game.getQuality()}
            onQuality={(q) => game.setQuality(q)}
            sensitivity={game.getLookSensitivity()}
            onSensitivity={(v) => game.setLookSensitivity(v)}
          />}
        </>
      )}
    </main>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import Armory from "@/components/Armory";
import Diner from "@/components/Diner";
import GameCanvas from "@/components/GameCanvas";
import Hud from "@/components/Hud";
import HelpModal from "@/components/HelpModal";
import Intro from "@/components/Intro";
import TouchControls from "@/components/TouchControls";
import WeaponWheel from "@/components/WeaponWheel";
import WorldMap from "@/components/WorldMap";
import type { OpenWorldGame, Telemetry } from "@/game/engine";
import { getBaseMap } from "@/game/mapcanvas";

type Phase = "intro" | "starting" | "playing";

const INITIAL_TELEMETRY: Telemetry = {
  mode: "foot",
  speedMph: 0,
  vehicleName: null,
  location: "Vesper Beach",
  street: null,
  prompt: null,
  npcPrompt: null,
  dialogue: null,
  drifting: false,
  driftTime: 0,
  vehicleHealth: null,
  wheels: 0,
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
  const [error, setError] = useState<string | null>(null);
  const [game, setGame] = useState<OpenWorldGame | null>(null);
  const [telemetry, setTelemetry] = useState<Telemetry>(INITIAL_TELEMETRY);
  const [helpOpen, setHelpOpen] = useState(false);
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
    gameRef.current?.setPaused(helpOpen || mapOpen || telemetry.shopping !== null);
  }, [helpOpen, mapOpen, telemetry.shopping]);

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

  const openHelp = useCallback((): void => {
    if (phase !== "playing") return;
    setMapOpen(false);
    setHelpOpen(true);
  }, [phase]);

  const closeHelp = useCallback((): void => setHelpOpen(false), []);
  const openMap = useCallback((): void => {
    if (phase !== "playing") return;
    setHelpOpen(false);
    setMapOpen(true);
  }, [phase]);
  const closeMap = useCallback((): void => setMapOpen(false), []);
  const closeShop = useCallback((): void => {
    const instance = gameRef.current;
    if (!instance) return;
    instance.closeShop();
    setTelemetry(instance.getTelemetry());
  }, []);

  /* Keyboard: M toggles the map, Esc closes overlays. */
  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (telemetry.shopping) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        closeShop();
      } else if (event.code === "KeyM" && !event.repeat) {
        event.preventDefault();
        setHelpOpen(false);
        setMapOpen((open) => !open);
      } else if (event.key === "Escape") {
        if (mapOpen || helpOpen) event.preventDefault();
        setMapOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, mapOpen, helpOpen, telemetry.shopping, closeShop]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-ink font-body text-cream">
      <GameCanvas onReady={handleReady} onError={handleError} />

      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{ background: "radial-gradient(ellipse at center, rgba(5,8,7,0) 54%, rgba(5,8,7,0.42) 100%)" }}
      />

      {phase !== "playing" && <Intro ready={ready} error={error} starting={phase === "starting"} onStart={handleStart} />}

      {phase === "playing" && game && (
        <>
          <Hud game={game} telemetry={telemetry} isTouch={isTouch} onOpenHelp={openHelp} onOpenMap={openMap} />
          {isTouch && !mapOpen && !telemetry.shopping && <TouchControls game={game} telemetry={telemetry} />}
          {mapOpen && <WorldMap game={game} onClose={closeMap} />}
          {telemetry.shopping === "guns" && <Armory game={game} onClose={closeShop} />}
          {telemetry.shopping === "food" && <Diner game={game} onClose={closeShop} />}
          <WeaponWheel game={game} />
          {helpOpen && <HelpModal
            onClose={closeHelp}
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

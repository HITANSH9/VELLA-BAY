import { useEffect, useRef } from "react";
import type { OpenWorldGame } from "@/game/engine";

interface GameCanvasProps {
  onReady: (game: OpenWorldGame) => void;
  onError: (message: string) => void;
  /** How much of the art has arrived, 0..1. */
  onProgress: (k: number) => void;
}

/**
 * Mounts the full-screen WebGL host and boots the game once. Callback identity
 * is kept in refs so re-renders never rebuild the world.
 */
export default function GameCanvas({ onReady, onError, onProgress }: GameCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  const onProgressRef = useRef(onProgress);
  onReadyRef.current = onReady;
  onErrorRef.current = onError;
  onProgressRef.current = onProgress;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let game: OpenWorldGame | null = null;
    let bootTimer = 0;
    let booted = false;

    const boot = async (): Promise<void> => {
      try {
        const mod = await import("@/game/engine");
        // Wait for the overlay's first paint so the loading state is visible.
        await new Promise<void>((resolve) => {
          bootTimer = window.setTimeout(resolve, 90);
        });
        // Signs are painted into textures, so their fonts must be ready first.
        await Promise.race([
          Promise.all([document.fonts.load("48px Anton"), document.fonts.load("800 32px Manrope")]),
          new Promise((resolve) => window.setTimeout(resolve, 2000)),
        ]).catch(() => undefined);
        const { loadAssets } = await import("@/game/assets");
        await loadAssets((k) => {
          if (!cancelled) onProgressRef.current(k);
        });
        if (cancelled) return;
        game = new mod.OpenWorldGame(host);
        booted = true;
        if (cancelled) {
          game.dispose();
          game = null;
          return;
        }
        onReadyRef.current(game);
      } catch (err) {
        console.error("Vela Bay failed to start:", err);
        if (!cancelled) {
          onErrorRef.current(
            err instanceof Error && err.message
              ? err.message
              : "This browser could not create a WebGL context.",
          );
        }
      }
    };
    void boot();

    return () => {
      cancelled = true;
      window.clearTimeout(bootTimer);
      if (game) {
        game.dispose();
        game = null;
      }
      if (booted) host.replaceChildren();
    };
  }, []);

  return <div ref={hostRef} className="absolute inset-0 z-0 overflow-hidden bg-ink" />;
}

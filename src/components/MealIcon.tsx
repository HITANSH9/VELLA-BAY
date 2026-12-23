import { FORK_KNIFE } from "@/game/mapcanvas";

/** The restaurant mark, the same shape as on the maps. */
export default function MealIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={FORK_KNIFE} />
    </svg>
  );
}

import { useEffect, useRef } from "react";
import { weaponArt } from "@/game/gunart";
import type { WeaponId } from "@/game/weapons";

/** Side view of the weapon in hand, the same picture as on the wheel. */
export default function WeaponArt({ id, className }: { id: WeaponId; className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current, g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const { light } = weaponArt(id), h = 96;
    canvas.height = h;
    canvas.width = Math.round((light.width / light.height) * h);
    g.imageSmoothingQuality = "high";
    g.drawImage(light, 0, 0, canvas.width, h);
  }, [id]);
  return <canvas ref={ref} aria-hidden="true" className={className} />;
}

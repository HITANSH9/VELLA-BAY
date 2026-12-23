import { useEffect, useRef, useState } from "react";
import PistolIcon from "@/components/PistolIcon";
import * as THREE from "three";
import type { OpenWorldGame, ShopItem, ShopView } from "@/game/engine";
import { buildGun } from "@/game/guns";
import { ARMOUR_SOAK, WEAPONS, type GunId } from "@/game/weapons";

type Pick = GunId | "armour" | "aid";

/** Loose parts of a protective vest or a first-aid case, for the stand. */
function buildGear(kind: "armour" | "aid"): THREE.Group {
  const g = new THREE.Group();
  const part = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, rx = 0): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05 }));
    m.position.set(x, y, z);
    m.rotation.x = rx;
    g.add(m);
  };
  if (kind === "armour") {
    for (const z of [-0.12, 0.12]) {
      part(0.44, 0.5, 0.06, 0, 0, z, 0x2b3236);
      part(0.36, 0.3, 0.05, 0, -0.03, z * 1.36, 0x394338);
    }
    for (const x of [-1, 1]) {
      part(0.09, 0.05, 0.3, x * 0.14, 0.27, 0, 0x22282b);
      part(0.04, 0.24, 0.24, x * 0.22, -0.08, 0, 0x22282b);
    }
    for (let k = 0; k < 3; k++) part(0.1, 0.13, 0.05, -0.12 + k * 0.12, -0.1, 0.205, 0x4a5546);
    part(0.2, 0.05, 0.012, 0, 0.09, 0.195, 0xc8923f);
  } else {
    part(0.5, 0.32, 0.2, 0, 0, 0, 0xe9e1d0);
    part(0.52, 0.03, 0.22, 0, 0.02, 0, 0xb83a28);
    part(0.05, 0.17, 0.012, 0, 0, 0.105, 0xb83a28);
    part(0.17, 0.05, 0.012, 0, 0, 0.106, 0xb83a28);
    part(0.16, 0.03, 0.04, 0, 0.21, 0, 0x2b2f31);
    for (const x of [-0.07, 0.07]) part(0.025, 0.05, 0.04, x, 0.18, 0, 0x2b2f31);
  }
  return g;
}

/** A slowly turning model on a lit stand. Drag to spin it. */
function Turntable({ pick }: { pick: Pick }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const show = useRef<((p: Pick) => void) | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return; // The list still works without the stand.
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 2, 0.1, 20), turn = new THREE.Group();
    camera.position.set(0, 0.42, 3.5);
    camera.lookAt(0, -0.06, 0);
    scene.add(turn, new THREE.HemisphereLight(0xfff0d8, 0x5a4634, 2.2));
    const lamp = (color: number, power: number, x: number, y: number, z: number): void => {
      const l = new THREE.DirectionalLight(color, power);
      l.position.set(x, y, z);
      scene.add(l);
    };
    lamp(0xffe2b8, 4.2, 2, 3, 3);
    lamp(0xfff2e0, 2.4, -1, 0.8, 4);
    lamp(0xffa04a, 5, -3, 1.4, -2.5);
    lamp(0x8fd0d8, 2.2, 3, 0.4, -2);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.9, 0.05, 64), new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.35, metalness: 0.5 }));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.008, 8, 80).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb554 }));
    disc.position.y = -0.52;
    rim.position.y = -0.49;
    scene.add(disc, rim);
    let spin = 0.5, speed = 0.55, held = false, last = 0, raf = 0, then = performance.now(), grow = 0;
    const free = (root: THREE.Object3D): void => root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    show.current = (p) => {
      turn.children.slice().forEach((c) => {
        turn.remove(c);
        free(c);
      });
      const model = p === "armour" || p === "aid" ? buildGear(p) : buildGun(p).group, stand = new THREE.Group();
      if (p !== "armour" && p !== "aid") {
        // Lay the barrel along x with the sights on top.
        model.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
      }
      // Showroom finish: brighter than the working guns, which are lit by the sun.
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        if (p !== "armour" && p !== "aid") {
          mat.color.multiplyScalar(2.6);
          mat.metalness = 0.3;
          mat.roughness = 0.38;
        }
        m.material = mat;
      });
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
      model.position.sub(box.getCenter(new THREE.Vector3()));
      stand.add(model);
      stand.scale.setScalar(Math.min(1.55 / size.x, 0.92 / size.y));
      turn.add(stand);
      grow = 0;
      spin = 0.5;
    };
    const down = (e: PointerEvent): void => {
      held = true;
      last = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (!held) return;
      spin += (e.clientX - last) * 0.012;
      last = e.clientX;
    };
    const up = (): void => void (held = false);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - then) / 1000), w = canvas.clientWidth, h = canvas.clientHeight;
      then = now;
      if (!w || !h) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.position.z = Math.max(3.5, 4.7 / camera.aspect);
        camera.updateProjectionMatrix();
      }
      speed += ((held ? 0 : 0.55) - speed) * Math.min(1, dt * 5);
      spin += speed * dt;
      grow = Math.min(1, grow + dt * 3.2);
      turn.rotation.y = spin;
      turn.scale.setScalar(0.72 + 0.28 * (1 - (1 - grow) ** 3));
      turn.position.y = Math.sin(now * 0.0014) * 0.02;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      show.current = null;
      free(scene);
      renderer.dispose();
    };
  }, []);

  useEffect(() => show.current?.(pick), [pick]);
  return <canvas ref={ref} className="h-full w-full cursor-grab touch-none active:cursor-grabbing" aria-hidden="true" />;
}

function Bar({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px] font-semibold">
        <span className="text-cream/65">{label}</span>
        <span className="tabular-nums text-cream">{text}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-cream/12">
        <div className="h-full rounded-full bg-gold transition-[width] duration-500 ease-out" style={{ width: `${Math.round(Math.max(0.04, Math.min(1, value)) * 100)}%` }} />
      </div>
    </div>
  );
}

const money = (n: number): string => `$${n.toLocaleString("en-US")}`;
const GEAR = { armour: { name: "Body armour", note: "Soaks up most of every hit until it wears out." }, aid: { name: "First aid", note: "Stops the bleeding and puts you back to full condition." } } as const;

export default function Armory({ game, onClose }: { game: OpenWorldGame; onClose: () => void }) {
  const [shop, setShop] = useState<ShopView | null>(() => game.getShop());
  const [pick, setPick] = useState<Pick>(() => game.getShop()?.guns.find((g) => !g.owned)?.id ?? "pistol");
  const [receipt, setReceipt] = useState<{ ok: boolean; text: string; at: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => closeRef.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (!receipt) return;
    const id = window.setTimeout(() => setReceipt(null), 2200);
    return () => window.clearTimeout(id);
  }, [receipt]);

  if (!shop) return null;
  const buy = (item: ShopItem): void => {
    setReceipt({ ...game.buy(item), at: Date.now() });
    setShop(game.getShop());
  };

  const gun = pick === "armour" || pick === "aid" ? null : shop.guns.find((g) => g.id === pick) ?? null;
  const def = gun ? WEAPONS[gun.id] : null;

  const buyButton = (item: ShopItem, label: string, main = false) => {
    const q = game.quote(item), poor = !!q && q.price > shop.cash;
    return (
      <button
        type="button"
        onClick={() => buy(item)}
        disabled={!q || poor}
        className={`flex min-h-12 w-full shrink-0 items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left text-[13px] font-bold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed ${
          main ? "bg-gold text-ink hover:bg-[#ffb95c] disabled:bg-cream/10 disabled:text-cream/50" : "border border-cream/20 bg-cream/5 text-cream hover:bg-cream/12 disabled:text-cream/40"
        }`}
      >
        <span>
          {label}
          {q && q.rounds > 0 && !item.startsWith("gun") && <span className="ml-2 font-semibold opacity-65">{q.rounds} {def?.shells ? "shells" : "rounds"}</span>}
        </span>
        <span className="shrink-0 tabular-nums">{q ? (poor ? `${money(q.price - shop.cash)} short` : money(q.price)) : "Full"}</span>
      </button>
    );
  };

  const row = (id: Pick, name: string, status: string, price: string, dim: boolean) => (
    <button
      key={id}
      type="button"
      onClick={() => setPick(id)}
      aria-pressed={pick === id}
      className={`flex w-full min-w-[196px] md:min-w-0 items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${pick === id ? "bg-gold text-ink" : "text-cream hover:bg-cream/8"}`}
    >
      <span className="min-w-0">
        <span className="block truncate font-display text-[19px] leading-tight tracking-[0.03em]">{name}</span>
        <span className={`block truncate text-[12px] font-semibold ${pick === id ? "text-ink/70" : "text-cream/55"}`}>{status}</span>
      </span>
      <span className={`shrink-0 text-[13px] font-bold tabular-nums ${dim ? "opacity-60" : ""}`}>{price}</span>
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={`${shop.name}, ${shop.area}`} className="absolute inset-0 z-40 flex flex-col overflow-y-auto bg-[#0d0c0a]/94 text-cream backdrop-blur-sm">
      <header className="flex items-center justify-between gap-4 px-5 pb-3 pt-4 sm:px-9 sm:pt-7">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
          <PistolIcon className="h-7 w-10 shrink-0 text-gold sm:h-10 sm:w-14" />
          <div className="min-w-0">
            <h2 className="font-display whitespace-nowrap text-[21px] uppercase leading-none tracking-[0.05em] sm:text-[38px]">{shop.name}</h2>
            <p className="mt-1 truncate text-[13px] font-semibold text-cream/60">{shop.area}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="text-right">
            <div className="font-display text-[21px] leading-none tabular-nums text-[#9be08f] sm:text-[34px]">{money(shop.cash)}</div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-cream/20 bg-cream/5 px-4 text-[13px] font-bold transition-colors hover:bg-cream/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold">
            Leave <span className="hidden sm:inline"><kbd className="keycap">Esc</kbd></span>
          </button>
        </div>
      </header>

      <div className="grid flex-1 content-start gap-4 px-5 pb-6 sm:px-9 md:grid-cols-[210px_minmax(0,1fr)_290px] md:content-stretch lg:grid-cols-[250px_minmax(0,1fr)_340px] lg:gap-8 lg:pb-9">
        <nav aria-label="Stock" className="no-scrollbar flex gap-1 overflow-x-auto md:flex-col md:self-center md:overflow-visible">
          {shop.guns.map((g) => row(g.id, WEAPONS[g.id].name, g.owned ? `${g.mag + g.reserve} ${WEAPONS[g.id].shells ? "shells" : "rounds"}` : "Not owned", g.owned ? "Owned" : money(WEAPONS[g.id].price), g.owned))}
          {row("armour", GEAR.armour.name, `${shop.armour}% left`, money(game.quote("armour")?.price ?? 0).replace("$0", "Full"), shop.armour >= 100)}
          {row("aid", GEAR.aid.name, `Condition ${shop.hp}`, money(game.quote("aid")?.price ?? 0).replace("$0", "Full"), shop.hp >= 100)}
        </nav>

        <div className="relative h-[34vh] min-h-[180px] md:h-auto" style={{ background: "radial-gradient(ellipse 60% 55% at 50% 52%, rgba(200,132,48,0.30), rgba(200,132,48,0) 72%)" }}>
          <Turntable pick={pick} />
          {receipt && (
            <div key={receipt.at} role="status" className={`animate-hud-in absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-bold ${receipt.ok ? "bg-[#9be08f] text-ink" : "bg-coral text-ink"}`}>
              {receipt.text}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-center gap-5">
          {gun && def ? (
            <>
              <div>
                <h3 className="font-display text-[34px] leading-none tracking-[0.02em] sm:text-[42px]">{def.name}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-cream/75">{def.blurb}</p>
              </div>
              <div className="space-y-3">
                <Bar label="Damage" value={(def.damage * def.pellets) / 126} text={def.pellets > 1 ? `${def.damage} × ${def.pellets}` : `${def.damage}`} />
                <Bar label="Fire rate" value={def.rate / 12.5} text={`${def.rate} a second`} />
                <Bar label="Range" value={def.range / 120} text={`${def.range} m`} />
                <Bar label="Magazine" value={def.mag / 30} text={`${def.mag}`} />
              </div>
              {gun.owned ? (
                <div className="flex flex-col gap-2">
                  <div className="mb-1 flex justify-between text-[13px] font-semibold text-cream/70">
                    <span>Carrying</span>
                    <span className="tabular-nums">{gun.reserve} of {def.maxReserve} spare</span>
                  </div>
                  {buyButton(`box:${gun.id}`, "One box", true)}
                  {buyButton(`fill:${gun.id}`, "Fill up")}
                </div>
              ) : (
                buyButton(`gun:${gun.id}`, `Buy, with ${def.mag * 2} ${def.shells ? "shells" : "rounds"}`, true)
              )}
            </>
          ) : pick === "armour" ? (
            <>
              <div>
                <h3 className="font-display text-[34px] leading-none tracking-[0.02em] sm:text-[42px]">{GEAR.armour.name}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-cream/75">{GEAR.armour.note}</p>
              </div>
              <div className="space-y-3">
                <Bar label="Stops" value={ARMOUR_SOAK} text={`${ARMOUR_SOAK * 100}% of each hit`} />
                <Bar label="On you now" value={shop.armour / 100} text={`${shop.armour}%`} />
              </div>
              {buyButton("armour", shop.armour > 0 ? "Repair" : "Buy", true)}
            </>
          ) : (
            <>
              <div>
                <h3 className="font-display text-[34px] leading-none tracking-[0.02em] sm:text-[42px]">{GEAR.aid.name}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-cream/75">{GEAR.aid.note}</p>
              </div>
              <Bar label="Condition" value={shop.hp / 100} text={`${shop.hp}`} />
              {buyButton("aid", "Get patched up", true)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

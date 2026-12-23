import { useEffect, useRef } from "react";
import * as THREE from "three";

interface TurntableProps<T extends string> {
  id: T;
  /** Makes the model for `id`; the stand owns it, and frees its geometry when it is swapped out. */
  build: (id: T) => THREE.Object3D;
  /** Stand the model on the disc and look down at it, rather than floating it at eye level. */
  seated?: boolean;
  accent?: number;
}

/** A slowly turning model on a lit stand. Drag to spin it. */
export default function Turntable<T extends string>({ id, build, seated = false, accent = 0xffb554 }: TurntableProps<T>) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const show = useRef<((p: T) => void) | null>(null);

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
    const place = (z: number): void => {
      camera.position.set(0, seated ? z * 0.46 - 0.3 : 0.42, z);
      camera.lookAt(0, seated ? -0.28 : -0.06, 0);
    };
    place(3.5);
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
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.008, 8, 80).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: accent }));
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
      const model = build(p), stand = new THREE.Group();
      const bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3());
      model.position.sub(bounds.getCenter(new THREE.Vector3()));
      stand.add(model);
      if (seated) {
        const k = Math.min(1.32 / Math.max(size.x, size.z), 1 / size.y);
        stand.scale.setScalar(k);
        stand.position.y = -0.495 + (size.y * k) / 2;
      } else stand.scale.setScalar(Math.min(1.55 / size.x, 0.92 / size.y));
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
      // The first frame can be stamped before the setup above finished, so never step backwards.
      const dt = Math.max(0, Math.min(0.05, (now - then) / 1000)), w = canvas.clientWidth, h = canvas.clientHeight;
      then = now;
      if (!w || !h) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        place(Math.max(3.5, 4.7 / camera.aspect));
        camera.updateProjectionMatrix();
      }
      speed += ((held ? 0 : 0.55) - speed) * Math.min(1, dt * 5);
      spin += speed * dt;
      grow = Math.min(1, grow + dt * 3.2);
      turn.rotation.y = spin;
      turn.scale.setScalar(0.72 + 0.28 * (1 - (1 - grow) ** 3));
      turn.position.y = seated ? 0 : Math.sin(now * 0.0014) * 0.02;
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
  }, [accent, build, seated]);

  useEffect(() => show.current?.(id), [id, build]);
  return <canvas ref={ref} className="h-full w-full cursor-grab touch-none active:cursor-grabbing" aria-hidden="true" />;
}

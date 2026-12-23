import * as THREE from "three";
import { buildGun } from "./guns";
import type { WeaponId } from "./weapons";

/** Side views of the weapons for the wheel, drawn from the same models the hero carries. Muzzle to the left. */

export interface WeaponArt {
  /** Shaded, for dark backgrounds, and a flat silhouette for light ones. */
  light: HTMLCanvasElement;
  dark: HTMLCanvasElement;
  /** Width over height. */
  aspect: number;
}

const HEIGHT = 220;

function sheet(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext("2d") as CanvasRenderingContext2D];
}

function finish(light: HTMLCanvasElement): WeaponArt {
  const [dark, g] = sheet(light.width, light.height);
  g.drawImage(light, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "#14110c";
  g.fillRect(0, 0, dark.width, dark.height);
  return { light, dark, aspect: light.width / light.height };
}

function fist(): WeaponArt {
  const [c, g] = sheet(210, HEIGHT);
  const pad = (x: number, y: number, w: number, h: number, r: number, tone: string): void => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = tone;
    g.fill();
  };
  pad(66, 138, 88, 78, 14, "#cbbfa8");
  pad(26, 60, 158, 108, 34, "#ddd1ba");
  for (let k = 0; k < 4; k++) pad(24 + k * 41, 18 + [10, 0, 3, 14][k], 37, 96, 17, "#f4ead8");
  // Thumb folded across the fingers.
  g.save();
  g.translate(40, 128);
  g.rotate(-0.16);
  g.lineWidth = 7;
  g.strokeStyle = "#a89a80";
  g.beginPath();
  g.roundRect(-14, -18, 116, 42, 21);
  g.stroke();
  g.fillStyle = "#f4ead8";
  g.fill();
  g.restore();
  return finish(c);
}

function gun(id: Exclude<WeaponId, "fists">): WeaponArt {
  const root = buildGun(id).group, faces: Array<{ pts: Array<[number, number]>; x: number; tone: string }> = [];
  root.updateMatrixWorld(true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), hsl = { h: 0, s: 0, l: 0 };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, p = geo.attributes.position;
    (m.material as THREE.MeshStandardMaterial).color.getHSL(hsl);
    // The real finishes are nearly black: keep their hue, lift them until they read as an icon.
    const tint = hsl.s > 0.5 ? [36, 82, 62] : hsl.s > 0.2 ? [32, 34, 66] : [38, 30, hsl.l < 0.08 ? 90 : 80];
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(p, i + 1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(p, i + 2).applyMatrix4(m.matrixWorld);
      n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
      if (n.x < 0.02) continue;
      const pts = [a, b, c].map((v): [number, number] => [v.y, -v.z]);
      for (const [x, y] of pts) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      faces.push({ pts, x: (a.x + b.x + c.x) / 3, tone: `hsl(${tint[0]} ${tint[1]}% ${tint[2] * (0.78 + 0.16 * n.x + 0.12 * n.z)}%)` });
    }
    if (geo !== m.geometry) geo.dispose();
    m.geometry.dispose();
  });
  faces.sort((p, q) => p.x - q.x);
  const k = (HEIGHT - 8) / (y1 - y0), [out, g] = sheet((x1 - x0) * k + 8, HEIGHT);
  g.lineJoin = "round";
  g.lineWidth = 1.4;
  for (const f of faces) {
    g.beginPath();
    f.pts.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, 4 + (x - x0) * k, 4 + (y - y0) * k));
    g.closePath();
    g.fillStyle = g.strokeStyle = f.tone;
    g.fill();
    g.stroke();
  }
  return finish(out);
}

const made = new Map<WeaponId, WeaponArt>();
export function weaponArt(id: WeaponId): WeaponArt {
  let art = made.get(id);
  if (!art) made.set(id, (art = id === "fists" ? fist() : gun(id)));
  return art;
}

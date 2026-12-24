import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/** Everything baked outside the browser: people, vehicles and photographed surfaces, loaded once before the city is built. */

const files = import.meta.glob<string>("../assets/**/*.{bin,webp}", { eager: true, query: "?url", import: "default" });

const bins = new Map<string, ArrayBuffer>();
const pictures = new Map<string, ImageBitmap | HTMLImageElement>();
let loading: Promise<void> | null = null;

/** Embedded files are decoded by hand, so the single-file build also works when opened straight from disk. */
async function bytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith("data:")) {
    const raw = atob(url.slice(url.indexOf(",") + 1)), out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out.buffer;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load a game file (${res.status}).`);
  return res.arrayBuffer();
}

async function decode(data: ArrayBuffer): Promise<ImageBitmap | HTMLImageElement> {
  const blob = new Blob([data], { type: "image/webp" });
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    } catch {
      /* fall through to a plain image */
    }
  }
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode();
  return img;
}

/** Load every file; `progress` gets 0..1. */
export function loadAssets(progress?: (k: number) => void): Promise<void> {
  loading ??= (async () => {
    const paths = Object.keys(files), next = paths.values();
    let done = 0;
    const worker = async (): Promise<void> => {
      for (const path of next) {
        const name = path.slice("../assets/".length), data = await bytes(files[path]);
        if (name.endsWith(".bin")) bins.set(name, data);
        else pictures.set(name, await decode(data));
        progress?.(++done / paths.length);
      }
    };
    await Promise.all([MeshoptDecoder.ready, ...Array.from({ length: 6 }, worker)]);
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

export function binary(name: string): ArrayBuffer {
  const b = bins.get(name);
  if (!b) throw new Error(`Game file ${name} was not loaded.`);
  return b;
}

export function picture(name: string): ImageBitmap | HTMLImageElement {
  const p = pictures.get(name);
  if (!p) throw new Error(`Picture ${name} was not loaded.`);
  return p;
}

const textures = new Map<string, THREE.Texture>();

/** A picture as a texture. `data` marks normal and roughness maps, which must not be colour corrected. */
export function texture(name: string, o: { data?: boolean; repeat?: boolean; aniso?: number } = {}): THREE.Texture {
  const had = textures.get(name);
  if (had) return had;
  const t = new THREE.Texture(picture(name) as HTMLImageElement);
  // Bitmaps cannot be flipped on upload; every baked model already counts rows from the top.
  t.flipY = false;
  if (!o.data) t.colorSpace = THREE.SRGBColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = o.aniso ?? 4;
  t.needsUpdate = true;
  textures.set(name, t);
  return t;
}

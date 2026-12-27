import * as THREE from "three";
import { texture } from "./assets";
import { WATER_Y } from "./terrain";

/** Direction towards the sun: late afternoon, out over the bay. */
export const SUN_DIR = new THREE.Vector3(-0.66, 0.6, 0.45).normalize();
export const HAZE = new THREE.Color("#cfd6d8");

const NOISE = /* glsl */ `
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < OCT; i++) { s += a * vn(p); p = mat2(1.6,1.2,-1.2,1.6) * p + 7.3; a *= 0.5; } return s; }
`;

/** Clear-sky colour, shared by the dome and the water's reflections. */
const SKY = /* glsl */ `
  uniform vec3 uTint, uHorWarm;
  vec3 skyBase(vec3 d, vec3 sun, vec3 haze) {
    float h = max(d.y, 0.0), sd = max(dot(d, sun), 0.0);
    float toward = pow(max(dot(normalize(d.xz + 1e-5), normalize(sun.xz)), 0.0), 2.0);
    vec3 hor = mix(haze * 1.02, uHorWarm, toward * 0.55);
    vec3 c = mix(vec3(0.34, 0.56, 0.84), vec3(0.075, 0.21, 0.52), smoothstep(0.06, 0.8, h));
    c = mix(hor, c, smoothstep(-0.02, 0.3, h));
    c += vec3(1.0, 0.8, 0.55) * (pow(sd, 6.0) * 0.14 + pow(sd, 48.0) * 0.32);
    return c * uTint;
  }
`;

const skyFrag = /* glsl */ `
  uniform float uTime, uDisc, uSat, uDay, uWet; uniform vec3 uSun, uHaze, uCloudTint, uDiscCol; uniform sampler2D uSky; varying vec3 vDir;
  ${SKY}
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  void main() {
    vec3 d = normalize(vDir);
    float sd = max(dot(d, uSun), 0.0);
    vec3 c = skyBase(d, uSun, uHaze);
    c += uDiscCol * uDisc * smoothstep(0.99982, 0.99993, sd);
    // Photographed sky: real clouds, warmed towards the horizon so it meets the haze.
    vec2 at = vec2(fract(atan(d.x, d.z) / 6.2831853 + uTime * 0.00006), clamp(1.0 - asin(clamp(d.y, 0.0, 1.0)) / 1.5707963, 0.002, 0.998));
    vec3 p = textureLod(uSky, at, 0.0).rgb;
    p = p * p * 1.8 * 1.3;
    float pl = dot(p, vec3(0.2126, 0.7152, 0.0722));
    p = max(mix(vec3(pl), p, 1.5), 0.0);
    p *= uCloudTint;
    float glare = smoothstep(0.9, 1.0, sd);
    // The photographer's own horizon (distant hills in the plate) must not
    // outshine the real one after dark, so the plate fades out at night.
    c = mix(c, p / (1.0 + max(max(p.r, max(p.g, p.b)) - 0.55, 0.0) * 1.05), smoothstep(0.0, 0.12, d.y) * (1.0 - glare * 0.35) * mix(0.12, 1.0, uDay));
    c = mix(uHaze, c, smoothstep(-0.05, 0.03, d.y));
    // Stars, once the sun is down.
    if (uDay < 0.98 && d.y > 0.0) {
      vec2 suv = vec2(atan(d.x, d.z) * 140.0, asin(clamp(d.y, -1.0, 1.0)) * 140.0);
      vec2 id = floor(suv), f = fract(suv) - 0.5;
      float hs = h21(id);
      vec2 off = (vec2(h21(id + 7.31), h21(id + 3.97)) - 0.5) * 0.6;
      float star = smoothstep(0.22, 0.0, length(f - off)) * step(0.985, hs);
      float samt = clamp((0.25 - uDay) / 0.25, 0.0, 1.0);
      c += vec3(0.72, 0.8, 1.0) * star * samt * samt * (1.0 - uWet) * smoothstep(0.02, 0.3, d.y) * 1.4;
    }
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.03, 1.0, 0.95), c, uSat);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const skyVert = /* glsl */ `
  varying vec3 vDir;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }
`;

const seaVert = /* glsl */ `
  uniform float uTime; varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    w.y += sin(w.x * 0.05 + uTime * 0.6) * 0.16 + sin(w.z * 0.07 - uTime * 0.45) * 0.12;
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const seaFrag = /* glsl */ `
  uniform float uTime, uFog, uGlitter; uniform vec3 uSun, uHaze, uDiscCol; varying vec3 vW;
  ${NOISE} ${SKY}
  void main() {
    vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
    vec2 p = vW.xz + 1.6 * vec2(vn(vW.xz * 0.09 + uTime * 0.06), vn(vW.xz * 0.09 + 31.0 - uTime * 0.05));
    vec2 g = vec2(0.0);
    float f = 0.16, a = 0.12; vec2 dir = vec2(0.8, 0.6);
    for (int i = 0; i < 9; i++) {
      float fade = 1.0 / (1.0 + dist * f * 0.02);
      g += dir * a * fade * cos(dot(p, dir) * f + uTime * (0.7 + f * 0.9) + float(i) * 1.7);
      dir = mat2(0.36, 0.93, -0.93, 0.36) * dir; f *= 1.52; a *= 0.86;
    }
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float fr = 0.02 + 0.7 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 R = reflect(-V, N);
    // Far waves tilt towards the viewer, so the sea mirrors sky well above the bright horizon.
    R.y = abs(R.y) + 0.16 + 0.1 * smoothstep(20.0, 300.0, dist);
    R = normalize(R);
    float d = (-445.0 + 22.0 * sin(vW.z * 0.011 + 0.4) + 9.0 * sin(vW.z * 0.031 + 1.1)) - vW.x;
    vec3 body = mix(vec3(0.17, 0.42, 0.40), vec3(0.012, 0.085, 0.13), smoothstep(-4.0, 70.0, d));
    body = mix(vec3(0.03, 0.13, 0.13), body, smoothstep(-60.0, -14.0, d));
    body += vec3(0.02, 0.07, 0.06) * max(dot(N, uSun), 0.0);
    // Between walls the water mirrors stone, trees and house fronts more than open sky.
    float canal = 1.0 - smoothstep(-60.0, -14.0, d);
    vec3 sky = skyBase(normalize(R), uSun, uHaze);
    sky = mix(sky, mix(vec3(0.13, 0.15, 0.13) * uTint, sky * 0.55, smoothstep(0.18, 0.5, R.y + (N.x + N.z) * 0.5)), canal);
    body = mix(body, vec3(0.028, 0.075, 0.07), canal);
    body *= uTint;
    vec3 c = mix(body, sky, fr);
    c += uDiscCol * pow(max(dot(R, uSun), 0.0), 420.0) * 9.0 * uGlitter * (1.0 - canal * 0.8);
    // Surf: two soft sets of breakers rolling towards the sand.
    float n = fbm(vW.xz * vec2(0.22, 0.12) + uTime * 0.05);
    float roll = fract(d * 0.045 + uTime * 0.045 + n * 0.35);
    float foam = smoothstep(0.86, 0.98, roll) * smoothstep(46.0, 8.0, d) * smoothstep(0.35, 0.62, n);
    foam += smoothstep(5.0 + n * 4.0, 0.0, d + sin(uTime * 0.7 + vW.z * 0.05) * 1.6) * 0.8 * smoothstep(0.3, 0.55, n);
    // The canal runs inland of the waterline: still, darker water without surf.
    foam *= smoothstep(-20.0, -8.0, d);
    c = mix(c, vec3(0.92, 0.95, 0.94) * uTint, clamp(foam, 0.0, 0.9));
    c = mix(c, uHaze, 1.0 - exp(-pow(dist * uFog, 2.0)));
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface Environment {
  update(time: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3, wide: boolean): void;
  /** 0 at noon, 1 in the small hours: how much of the night is on. */
  readonly dark: number;
  /** World-clock hours, 0..24. */
  readonly hours: number;
  /** Dawn, morning, noon, afternoon, dusk or night, by the clock. */
  readonly phase: string;
  /** Jump the clock forwards (for the impatient, and for testing). */
  skip(h: number): void;
  /** How wet it is out: 0 in sunshine, 1 in a downpour. */
  readonly wet: number;
  /** Bring on the weather now (testing, and future mood buttons). */
  setWet(w: number): void;
  /** Lightning brightness right now (0 when the sky is quiet). */
  readonly stormFlash: number;
  /** Called when a thunderclap arrives (strength 0..1, delay seconds after the flash). */
  onThunder: ((strength: number, delay: number) => void) | null;
}

/** Seconds of real time in one full day: one hour, dawn to dawn. */
export const DAY_SECONDS = 3600;

/** The named stretch of the day a clock hour falls in. */
export function dayPhase(hours: number): string {
  if (hours < 4.5) return "Midnight";
  if (hours < 5.8) return "Night";
  if (hours < 7.2) return "Dawn · sunrise";
  if (hours < 11) return "Morning";
  if (hours < 14) return "Noon";
  if (hours < 17.3) return "Afternoon";
  if (hours < 18.8) return "Golden hour";
  if (hours < 20) return "Dusk";
  return "Night";
}

/** Sky, sea, sunlight and the reflection map every glossy surface uses. */
export function buildEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, low: boolean): Environment {
  const defines = { OCT: low ? 3 : 5 };
  const clouds = texture("surfaces/sky.webp", { repeat: true });
  // Stored as square roots, not as sRGB.
  clouds.colorSpace = THREE.NoColorSpace;
  clouds.wrapT = THREE.ClampToEdgeWrapping;
  clouds.generateMipmaps = false;
  clouds.minFilter = THREE.LinearFilter;
  const uniforms = (): Record<string, THREE.IUniform> => ({
    uTime: { value: 0 },
    uSun: { value: SUN_DIR.clone() },
    uHaze: { value: HAZE.clone() },
    uSky: { value: clouds },
    uDisc: { value: 14 },
    uSat: { value: 1 },
    uDay: { value: 1 },
    uWet: { value: 0 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uCloudTint: { value: new THREE.Color(1, 1, 1) },
    uGlitter: { value: 1 },
    uHorWarm: { value: new THREE.Color(1.0, 0.83, 0.62) },
    uDiscCol: { value: new THREE.Color(1.0, 0.94, 0.82) },
    uFog: { value: scene.fog instanceof THREE.FogExp2 ? scene.fog.density : 0.0006 },
  });
  const skyMat = new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, uniforms: uniforms(), defines, side: THREE.BackSide, depthWrite: false, depthTest: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), skyMat);
  sky.name = "sky";
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  scene.add(sky);

  const seaMat = new THREE.ShaderMaterial({ vertexShader: seaVert, fragmentShader: seaFrag, uniforms: uniforms(), defines });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200, low ? 50 : 90, low ? 50 : 90).rotateX(-Math.PI / 2), seaMat);
  sea.name = "sea";
  sea.position.set(-1500, WATER_Y, 0);
  scene.add(sea);

  /* ---------------- reflections ---------------- */
  {
    const env = new THREE.Scene();
    const m = skyMat.clone();
    m.uniforms = uniforms();
    m.uniforms.uDisc.value = 3;
    // Bounce light in a city is far less blue than the sky itself.
    m.uniforms.uSat.value = 0.45;
    env.add(new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), m));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(490, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.17, 0.16, 0.15) }));
    ground.position.y = -3;
    env.add(ground);
    // A ring of soft building silhouettes gives glass and paintwork something to mirror.
    for (let k = 0; k < 34; k++) {
      const a = (k / 34) * Math.PI * 2, h = 14 + ((k * 37) % 23) * 1.5, v = 0.2 + ((k * 13) % 7) * 0.035;
      if (Math.cos(a - Math.atan2(SUN_DIR.x, SUN_DIR.z)) > 0.55) continue;
      const b = new THREE.Mesh(new THREE.BoxGeometry(11, h, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(v * 1.08, v, v * 0.92) }));
      b.position.set(Math.sin(a) * 78, h / 2 - 3, Math.cos(a) * 78);
      b.rotation.y = a;
      env.add(b);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.01, 0.5, 1200).texture;
    scene.environmentIntensity = 0.7;
    pmrem.dispose();
  }

  /* ---------------- lights ---------------- */
  const hemi = new THREE.HemisphereLight(0xd3dce6, 0xa08c70, 0.32);
  scene.add(hemi);
  const fog = scene.fog instanceof THREE.FogExp2 ? scene.fog : null;
  const sun = new THREE.DirectionalLight(0xffdfb4, 4);
  sun.castShadow = true;
  const res = low ? 1024 : 4096, reach = low ? 70 : 96;
  sun.shadow.mapSize.set(res, res);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.35;
  sun.shadow.radius = 2.4;
  scene.add(sun, sun.target);

  const UP = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3(1, 0, 0);
  const upish = new THREE.Vector3(0, 1, 0);
  /** Sun by day, moon by night: where the one strong light comes from. */
  const lightDir = SUN_DIR.clone();
  let range = 0;
  const aim = (focus: THREE.Vector3, r: number): void => {
    if (r !== range) {
      range = r;
      const c = sun.shadow.camera;
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 10;
      c.far = 900 + r;
      c.updateProjectionMatrix();
    }
    // Snap to whole shadow texels so edges don't crawl while driving.
    right.crossVectors(UP, lightDir);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0); else right.normalize();
    upish.crossVectors(lightDir, right);
    const t = (2 * r) / res;
    const a = Math.round(focus.dot(right) / t) * t, b = Math.round(focus.dot(upish) / t) * t;
    sun.target.position.copy(right).multiplyScalar(a).addScaledVector(upish, b).addScaledVector(lightDir, focus.dot(lightDir));
    sun.position.copy(sun.target.position).addScaledVector(lightDir, 480);
    sun.target.updateMatrixWorld();
  };

  /* ---------------- day and night ----------------
     One full turn of the clock takes one real hour. The sun climbs
     in the east, crosses the south at noon and sets over the bay in the
     west; after dark the same light becomes the moon, high in the
     north-east, and the fog, sky, sea and reflections all follow. */
  const MOON_DIR = new THREE.Vector3(0.766, 0.62, -0.643).normalize();
  const sunDir = SUN_DIR.clone();
  const C = (h: string): THREE.Color => new THREE.Color(h);
  const fogDay = C("#cfd6d8"), fogNight = C("#101927"), fogSet = C("#df9c63");
  const sunDay = C("#ffdfb4"), sunSet = C("#ff8a3d"), moonCol = C("#8fa8d8");
  const hemiDayS = C("#d3dce6"), hemiNightS = C("#2a3955"), hemiDayG = C("#a08c70"), hemiNightG = C("#161310");
  const tintDay = new THREE.Color(1, 1, 1), tintNight = new THREE.Color(0.11, 0.15, 0.27), tintSet = new THREE.Color(1.08, 0.8, 0.62);
  const cloudNight = new THREE.Color(0.045, 0.055, 0.09), cloudSet = new THREE.Color(1.18, 0.54, 0.28);
  const horDay = new THREE.Color(1.0, 0.83, 0.62), horNight = new THREE.Color(0.16, 0.2, 0.3), horSet = new THREE.Color(1.3, 0.48, 0.2);
  const wetFogDay = C("#8fa2af"), wetFogNight = C("#1c2733");
  const WET_CLOUD = new THREE.Color(0.18, 0.21, 0.26);
  const discDay = new THREE.Color(1.0, 0.94, 0.82), discNight = new THREE.Color(0.5, 0.62, 0.9), discSet = new THREE.Color(1.3, 0.38, 0.12);
  const tmp = new THREE.Color(), tmp2 = new THREE.Color();
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let hours = 16.7, lastT = -1, darkNow = 0;
  // Lightning rides the heavy fronts: a sky flash now, thunder after the sound's travel time.
  let flash = 0;
  const thunderQueue: Array<{ at: number; s: number; delay: number }> = [];
  // Weather fronts: every few hours the sky decides to open, or to clear.
  let wet = 0, wetTarget = 0, wetTimer = 0.9;
  const tmpW = new THREE.Color();

  /* Rain: streaks recycled in a box that follows the camera. */
  const DROPS = 2600, SPAN_XZ = 46, SPAN_Y = 26, FALL = 27;
  const rainPos = new Float32Array(DROPS * 6);
  const rainXZ = new Float32Array(DROPS * 2);
  const rainY = new Float32Array(DROPS);
  for (let i = 0; i < DROPS; i++) {
    rainXZ[i * 2] = (Math.random() - 0.5) * SPAN_XZ;
    rainXZ[i * 2 + 1] = (Math.random() - 0.5) * SPAN_XZ;
    rainY[i] = Math.random() * SPAN_Y;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0x9fb4c8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.name = "rain";
  scene.add(rain);

  return {
    get dark() { return darkNow; },
    get stormFlash() { return flash; },
    onThunder: null,
    get hours() { return hours; },
    get phase() { return dayPhase(hours); },
    skip(h: number) {
      hours = (hours + h) % 24;
      if (hours < 0) hours += 24;
    },
    update(time, camera, focus, wide) {
      const dt = lastT < 0 ? 0 : Math.min(Math.max(time - lastT, 0), 0.1);
      lastT = time;
      hours = (hours + (dt * 24) / DAY_SECONDS) % 24;
      const dh = (dt * 24) / DAY_SECONDS;
      wetTimer -= dh;
      if (wetTimer <= 0) {
        const roll = Math.random();
        wetTarget = roll < 0.52 ? 0 : roll < 0.76 ? 0.35 : 0.75 + Math.random() * 0.25;
        wetTimer = 1.2 + Math.random() * 2.8;
      }
      // Weather fronts arrive in game hours, but the rain itself eases in over real seconds.
      const wetStep = dt / 45;
      wet += Math.min(Math.max(wetTarget - wet, -wetStep), wetStep);
      flash *= Math.exp(-dt * 7.5);
      if (wet > 0.55 && Math.random() < dt * (wet - 0.5) * 0.55) {
        flash = 1.5 + Math.random() * 1.1;
        const dist = 250 + Math.random() * 1700;
        const delay = dist / 900;
        thunderQueue.push({ at: time + delay, s: Math.min(1, Math.max(0.12, 1.25 - dist / 2400)), delay });
      }
      for (let i = thunderQueue.length - 1; i >= 0; i--) {
        if (time >= thunderQueue[i].at) {
          this.onThunder?.(thunderQueue[i].s, thunderQueue[i].delay);
          thunderQueue.splice(i, 1);
        }
      }
      const f = (hours - 6) / 13.4;
      const el = Math.sin(Math.PI * f) * 58;
      const elr = (el * Math.PI) / 180, az = ((100 - 200 * f) * Math.PI) / 180;
      sunDir.set(Math.sin(az) * Math.cos(elr), Math.sin(elr), Math.cos(az) * Math.cos(elr));
      const day = sm(-2, 16, el);
      // The sky itself follows a slower curve than the lights do: at dawn and
      // dusk the ground can be lit while the dome is still deep blue.
      const skyDay = sm(-2, 26, el);
      const warm = Math.pow(Math.min(1, Math.max(0, 1 - Math.abs(el - 2) / 11)), 1.4);
      const moonAmt = sm(-1, -6, el);
      darkNow = 1 - day;
      lightDir.lerpVectors(sunDir, MOON_DIR, moonAmt).normalize();
      if (fog) {
        fog.color.copy(fogNight).lerp(fogDay, day).lerp(fogSet, warm * 0.5);
        tmpW.copy(wetFogNight).lerp(wetFogDay, day);
        fog.color.lerp(tmpW, wet * 0.75);
        fog.density = (0.00055 + 0.00042 * darkNow) * (1 + 1.3 * wet);
      }
      const sunI = 4.5 * Math.min(1, Math.max(0, Math.sin(elr) * 1.55));
      sun.color.copy(sunDay).lerp(sunSet, warm).lerp(moonCol, moonAmt);
      sun.intensity = Math.max(sunI, moonAmt * 0.42) * (1 - 0.85 * wet) + flash * 2.3;
      hemi.color.copy(hemiNightS).lerp(hemiDayS, day);
      hemi.groundColor.copy(hemiNightG).lerp(hemiDayG, day);
      hemi.intensity = 0.13 + 0.19 * day + 0.09 * wet * day + flash * 0.6;
      scene.environmentIntensity = (0.14 + 0.56 * day) * (1 - 0.35 * wet);
      tmp.copy(tintNight).lerp(tintDay, skyDay).lerp(tintSet, warm * 0.45);
      tmpW.copy(WET_CLOUD).multiplyScalar(0.18 + 0.82 * skyDay);
      tmp.lerp(tmpW, wet * 0.55).multiplyScalar(1 - 0.45 * wet);
      tmp2.copy(cloudNight).lerp(tintDay, skyDay).lerp(cloudSet, warm * 0.85);
      tmpW.copy(WET_CLOUD).multiplyScalar(0.14 + 0.86 * skyDay);
      tmp2.lerp(tmpW, wet * 0.9);
      for (const m of [skyMat, seaMat]) {
        m.uniforms.uSun.value.lerpVectors(sunDir, MOON_DIR, moonAmt).normalize();
        if (fog) m.uniforms.uHaze.value.copy(fog.color);
        m.uniforms.uTint.value.copy(tmp);
      }
      // Rain closes the sky over: stars out, horizon plate faded.
      skyMat.uniforms.uDay.value = skyDay * (1 - 0.92 * wet);
      skyMat.uniforms.uWet.value = wet;
      skyMat.uniforms.uCloudTint.value.copy(tmp2);
      skyMat.uniforms.uDisc.value = (2.2 + 11.8 * skyDay + 3 * warm) * (1 - 0.85 * wet);
      tmp.copy(horNight).lerp(horDay, skyDay).lerp(horSet, warm * 0.8 * (1 - wet));
      skyMat.uniforms.uHorWarm.value.copy(tmp);
      seaMat.uniforms.uHorWarm.value.copy(tmp);
      tmp.copy(discNight).lerp(discDay, sm(-2, 10, el)).lerp(discSet, warm * 0.85).lerp(discNight, moonAmt);
      skyMat.uniforms.uDiscCol.value.copy(tmp);
      seaMat.uniforms.uDiscCol.value.copy(tmp);
      seaMat.uniforms.uGlitter.value = (0.3 + 0.7 * day) * (1 - 0.6 * wet);
      if (fog) seaMat.uniforms.uFog.value = fog.density;
      sky.position.copy(camera.position);
      skyMat.uniforms.uTime.value = time;
      seaMat.uniforms.uTime.value = time;
      aim(focus, wide ? 430 : reach);
      rain.visible = wet > 0.02;
      if (rain.visible) {
        const rdt = Math.min(dt, 0.05);
        rainMat.opacity = 0.26 * wet;
        const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
        const vx = -5.5, vz = 2.2, vy = -FALL;
        const vl = Math.hypot(vx, vy, vz);
        const sx = (vx / vl) * 1.15, sy = (vy / vl) * 1.15, sz = (vz / vl) * 1.15;
        for (let i = 0; i < DROPS; i++) {
          let x = rainXZ[i * 2] + vx * rdt, z = rainXZ[i * 2 + 1] + vz * rdt, y = rainY[i] + vy * rdt;
          if (y < 0) {
            y += SPAN_Y;
            x = (Math.random() - 0.5) * SPAN_XZ;
            z = (Math.random() - 0.5) * SPAN_XZ;
          }
          if (x > SPAN_XZ / 2) x -= SPAN_XZ; else if (x < -SPAN_XZ / 2) x += SPAN_XZ;
          if (z > SPAN_XZ / 2) z -= SPAN_XZ; else if (z < -SPAN_XZ / 2) z += SPAN_XZ;
          rainXZ[i * 2] = x; rainXZ[i * 2 + 1] = z; rainY[i] = y;
          const wx = cx + x, wz = cz + z, wy = cy - SPAN_Y / 2 + y, o = i * 6;
          rainPos[o] = wx; rainPos[o + 1] = wy; rainPos[o + 2] = wz;
          // Drops right at the lens just smear across the view: hide their tails.
          const near = x * x + z * z < 4;
          rainPos[o + 3] = near ? wx : wx - sx; rainPos[o + 4] = near ? wy : wy - sy; rainPos[o + 5] = near ? wz : wz - sz;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
    },
    get wet() { return wet; },
    setWet(w: number) {
      wet = wetTarget = Math.min(1, Math.max(0, w));
      wetTimer = 1.5;
    },
  };
}

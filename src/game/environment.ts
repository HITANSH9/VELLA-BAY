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
  vec3 skyBase(vec3 d, vec3 sun, vec3 haze) {
    float h = max(d.y, 0.0), sd = max(dot(d, sun), 0.0);
    float toward = pow(max(dot(normalize(d.xz + 1e-5), normalize(sun.xz)), 0.0), 2.0);
    vec3 hor = mix(haze * 1.02, vec3(1.0, 0.83, 0.62), toward * 0.55);
    vec3 c = mix(vec3(0.34, 0.56, 0.84), vec3(0.075, 0.21, 0.52), smoothstep(0.06, 0.8, h));
    c = mix(hor, c, smoothstep(-0.02, 0.3, h));
    c += vec3(1.0, 0.8, 0.55) * (pow(sd, 6.0) * 0.14 + pow(sd, 48.0) * 0.32);
    return c;
  }
`;

const skyFrag = /* glsl */ `
  uniform float uTime, uDisc, uSat; uniform vec3 uSun, uHaze; uniform sampler2D uSky; varying vec3 vDir;
  ${SKY}
  void main() {
    vec3 d = normalize(vDir);
    float sd = max(dot(d, uSun), 0.0);
    vec3 c = skyBase(d, uSun, uHaze);
    c += vec3(1.0, 0.94, 0.82) * uDisc * smoothstep(0.99935, 0.9998, sd);
    // Photographed sky: real clouds, warmed towards the horizon so it meets the haze.
    vec2 at = vec2(fract(atan(d.x, d.z) / 6.2831853 + uTime * 0.00006), clamp(1.0 - asin(clamp(d.y, 0.0, 1.0)) / 1.5707963, 0.002, 0.998));
    vec3 p = textureLod(uSky, at, 0.0).rgb;
    p = p * p * 1.8 * 1.5;
    float pl = dot(p, vec3(0.2126, 0.7152, 0.0722));
    p = max(mix(vec3(pl), p, 1.5), 0.0);
    float glare = smoothstep(0.9, 1.0, sd);
    c = mix(c, p / (1.0 + max(max(p.r, max(p.g, p.b)) - 0.55, 0.0) * 1.05), smoothstep(0.0, 0.12, d.y) * (1.0 - glare * 0.35));
    c = mix(uHaze, c, smoothstep(-0.05, 0.03, d.y));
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
  uniform float uTime, uFog; uniform vec3 uSun, uHaze; varying vec3 vW;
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
    sky = mix(sky, mix(vec3(0.13, 0.15, 0.13), sky * 0.55, smoothstep(0.18, 0.5, R.y + (N.x + N.z) * 0.5)), canal);
    body = mix(body, vec3(0.028, 0.075, 0.07), canal);
    vec3 c = mix(body, sky, fr);
    c += vec3(1.0, 0.86, 0.62) * pow(max(dot(R, uSun), 0.0), 420.0) * 9.0 * (1.0 - canal * 0.8);
    // Surf: two soft sets of breakers rolling towards the sand.
    float n = fbm(vW.xz * vec2(0.22, 0.12) + uTime * 0.05);
    float roll = fract(d * 0.045 + uTime * 0.045 + n * 0.35);
    float foam = smoothstep(0.86, 0.98, roll) * smoothstep(46.0, 8.0, d) * smoothstep(0.35, 0.62, n);
    foam += smoothstep(5.0 + n * 4.0, 0.0, d + sin(uTime * 0.7 + vW.z * 0.05) * 1.6) * 0.8 * smoothstep(0.3, 0.55, n);
    // The canal runs inland of the waterline: still, darker water without surf.
    foam *= smoothstep(-20.0, -8.0, d);
    c = mix(c, vec3(0.92, 0.95, 0.94), clamp(foam, 0.0, 0.9));
    c = mix(c, uHaze, 1.0 - exp(-pow(dist * uFog, 2.0)));
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface Environment {
  update(time: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3, wide: boolean): void;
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
  scene.add(new THREE.HemisphereLight(0xd3dce6, 0xa08c70, 0.32));
  const sun = new THREE.DirectionalLight(0xffdfb4, 4);
  sun.castShadow = true;
  const res = low ? 1024 : 4096, reach = low ? 70 : 96;
  sun.shadow.mapSize.set(res, res);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.35;
  sun.shadow.radius = 2.4;
  scene.add(sun, sun.target);

  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  const upish = new THREE.Vector3().crossVectors(SUN_DIR, right);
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
    const t = (2 * r) / res;
    const a = Math.round(focus.dot(right) / t) * t, b = Math.round(focus.dot(upish) / t) * t;
    sun.target.position.copy(right).multiplyScalar(a).addScaledVector(upish, b).addScaledVector(SUN_DIR, focus.dot(SUN_DIR));
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 480);
    sun.target.updateMatrixWorld();
  };

  return {
    update(time, camera, focus, wide) {
      sky.position.copy(camera.position);
      skyMat.uniforms.uTime.value = time;
      seaMat.uniforms.uTime.value = time;
      aim(focus, wide ? 430 : reach);
    },
  };
}

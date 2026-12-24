import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

// Corner normals that point opposite ways cancel out somewhere along the edge between them, and a vector
// of no length cannot be normalised. A hair's breadth added keeps every surface shader clear of that.
const BENT = "vec3 normal = normalize( vNormal );";
if (THREE.ShaderChunk.normal_fragment_begin.includes(BENT)) THREE.ShaderChunk.normal_fragment_begin = THREE.ShaderChunk.normal_fragment_begin.replace(BENT, "vec3 normal = normalize( vNormal + vec3( 1.3e-4, 2.1e-4, 1.7e-4 ) );");

export type Quality = "high" | "medium" | "low";

const FINISH = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRush: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uRush; varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (uRush > 0.0005) {
        // Speed blur that leaves the car in the middle sharp.
        float k = uRush * smoothstep(0.12, 0.6, length(c));
        for (int i = 1; i < 7; i++) col += texture2D(tDiffuse, vUv - c * k * float(i)).rgb;
        col /= 7.0;
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.16);
      // A touch more contrast around middle grey, as film has.
      col = 0.2 * pow(max(col, 0.0) / 0.2, vec3(1.1));
      col *= mix(vec3(0.95, 1.0, 1.06), vec3(1.05, 1.0, 0.93), smoothstep(0.02, 0.9, l));
      col *= 1.0 - dot(c, c) * 0.62;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.016;
    }
  `,
};

/**
 * Contact shadows: darkens corners, the ground under cars and feet, and the undersides of ledges. Works from the
 * depth of the finished picture, so it covers every kind of mesh.
 */
const CONTACT = {
  uniforms: { tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform highp sampler2D tDepth; uniform mat4 uInv, uProj; uniform vec2 uPx; varying vec2 vUv;
    vec3 at(vec2 uv) { vec4 p = uInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
    void main() {
      vec3 P = at(vUv);
      float ao = 1.0;
      if (-P.z < 140.0) {
        vec3 r = at(vUv + vec2(uPx.x, 0.0)) - P, l = P - at(vUv - vec2(uPx.x, 0.0)), u = at(vUv + vec2(0.0, uPx.y)) - P, d = P - at(vUv - vec2(0.0, uPx.y));
        vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        float R = 0.75 + -P.z * 0.018, reach = min(R * uProj[1][1] * 0.5 / -P.z, 0.22), turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, sum = 0.0;
        for (int i = 0; i < 12; i++) {
          float a = turn + float(i) * 2.39996, q = (float(i) + 0.5) / 12.0;
          vec3 v = at(vUv + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * reach * q) - P;
          float dd = dot(v, v);
          sum += max(dot(v, N) - 0.02 - -P.z * 0.0012, 0.0) / (sqrt(dd) + 0.01) * max(1.0 - dd / (R * R), 0.0);
        }
        ao = mix(pow(clamp(1.0 - sum / 12.0 * 2.1, 0.0, 1.0), 1.3), 1.0, smoothstep(90.0, 140.0, -P.z));
      }
      gl_FragColor = vec4(ao, clamp(-P.z / 200.0, 0.0, 1.0), 0.0, 1.0);
    }
  `,
};

const SHADE = {
  uniforms: { tDiffuse: { value: null }, tContact: { value: null }, uPx: { value: new THREE.Vector2() } },
  vertexShader: CONTACT.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tContact; uniform vec2 uPx; varying vec2 vUv;
    void main() {
      vec2 mid = texture2D(tContact, vUv).rg; float sum = 0.0, all = 0.0;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
        vec2 s = texture2D(tContact, vUv + (vec2(x, y) + 0.5) * uPx).rg;
        float w = exp(-abs(s.g - mid.g) * 200.0 / (0.25 + mid.g * 4.0)) + 1e-4;
        sum += s.r * w; all += w;
      }
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // Sunlit and glowing things take less of it than shaded ones.
      float ao = mix(sum / all, 1.0, smoothstep(0.5, 1.6, max(c.r, max(c.g, c.b))) * 0.6);
      gl_FragColor = vec4(c * ao, 1.0);
    }
  `,
};

class ContactPass extends Pass {
  private readonly find = new THREE.ShaderMaterial({ ...CONTACT, uniforms: THREE.UniformsUtils.clone(CONTACT.uniforms), depthTest: false, depthWrite: false });
  private readonly apply = new THREE.ShaderMaterial({ ...SHADE, uniforms: THREE.UniformsUtils.clone(SHADE.uniforms), depthTest: false, depthWrite: false });
  private readonly half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly quad = new FullScreenQuad();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    super();
  }

  setSize(w: number, h: number): void {
    const a = Math.max(1, Math.ceil(w / 2)), b = Math.max(1, Math.ceil(h / 2));
    this.half.setSize(a, b);
    this.find.uniforms.uPx.value.set(1 / a, 1 / b);
    this.apply.uniforms.uPx.value.set(1 / a, 1 / b);
  }

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.find.uniforms.tDepth.value = read.depthTexture;
    this.find.uniforms.uInv.value.copy(this.camera.projectionMatrixInverse);
    this.find.uniforms.uProj.value.copy(this.camera.projectionMatrix);
    this.quad.material = this.find;
    renderer.setRenderTarget(this.half);
    this.quad.render(renderer);
    this.apply.uniforms.tDiffuse.value = read.texture;
    this.apply.uniforms.tContact.value = this.half.texture;
    this.quad.material = this.apply;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.half.dispose();
    this.find.dispose();
    this.apply.dispose();
    this.quad.dispose();
  }
}

/** Contact shadows, bloom, colour grade, speed blur and film grain. Low quality draws straight to screen. */
export class PostFX {
  rush = 0;
  /** No graphics card at all: draw straight to the screen. */
  plain = false;
  private composer: EffectComposer | null = null;
  private finish: ShaderPass | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {}

  configure(q: Quality, w: number, h: number, ratio: number): void {
    this.composer?.dispose();
    this.composer = null;
    if (this.plain) return;
    const target = new THREE.WebGLRenderTarget(w * ratio, h * ratio, { type: THREE.HalfFloatType, samples: q === "high" ? 4 : 2, depthTexture: new THREE.DepthTexture(w * ratio, h * ratio, THREE.UnsignedIntType) });
    const c = new EffectComposer(this.renderer, target);
    c.setPixelRatio(ratio);
    c.setSize(w, h);
    c.addPass(new RenderPass(this.scene, this.camera));
    if (q === "high") c.addPass(new ContactPass(this.camera));
    const glow = new UnrealBloomPass(new THREE.Vector2(w * 0.5, h * 0.5), 0.2, 0.55, 1.05);
    // The sun in a windscreen is thousands of times brighter than the street: without a ceiling it floods the picture.
    // The blur would carry a single invalid pixel across the whole picture, so none may enter it.
    const pick = glow.materialHighPassFilter, read = "vec4 texel = texture2D( tDiffuse, vUv );";
    if (!pick.fragmentShader.includes(read)) throw new Error("glow filter not found");
    pick.fragmentShader = pick.fragmentShader.replace(read, `${read}\n if (!(texel.r + texel.g + texel.b < 60000.0) || !(texel.r + texel.g + texel.b >= 0.0)) texel = vec4(0.0, 0.0, 0.0, 1.0);\n texel.rgb *= min(1.0, 3.2 / max(max(texel.r, texel.g), max(texel.b, 1e-4)));`);
    if (q !== "low") c.addPass(glow);
    this.finish = new ShaderPass(FINISH);
    c.addPass(this.finish);
    this.composer = c;
  }

  render(time: number): void {
    if (!this.composer || !this.finish) return this.renderer.render(this.scene, this.camera);
    this.finish.uniforms.uTime.value = time % 10;
    this.finish.uniforms.uRush.value = this.rush;
    this.composer.render();
  }

  dispose(): void {
    this.composer?.dispose();
  }
}

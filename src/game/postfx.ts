import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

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
      col = mix(vec3(l), col, 1.1);
      col *= mix(vec3(0.95, 1.0, 1.06), vec3(1.05, 1.0, 0.93), smoothstep(0.02, 0.9, l));
      col *= 1.0 - dot(c, c) * 0.62;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.016;
    }
  `,
};

/** Bloom, colour grade, speed blur and film grain. Low quality draws straight to screen. */
export class PostFX {
  rush = 0;
  private composer: EffectComposer | null = null;
  private finish: ShaderPass | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {}

  configure(q: Quality, w: number, h: number, ratio: number): void {
    this.composer?.dispose();
    this.composer = null;
    if (q === "low") return;
    const target = new THREE.WebGLRenderTarget(w * ratio, h * ratio, { type: THREE.HalfFloatType, samples: q === "high" ? 4 : 2 });
    const c = new EffectComposer(this.renderer, target);
    c.setPixelRatio(ratio);
    c.setSize(w, h);
    c.addPass(new RenderPass(this.scene, this.camera));
    c.addPass(new UnrealBloomPass(new THREE.Vector2(w * 0.5, h * 0.5), 0.2, 0.55, 1.05));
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

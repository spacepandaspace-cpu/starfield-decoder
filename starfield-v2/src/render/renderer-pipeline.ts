import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { getEffectiveDpr, type QualityProfileConfig } from './quality-profile';

const DEFAULT_BLOOM_THRESHOLD = 1.45;
const DEFAULT_BLOOM_RADIUS_HIGH = 0.28;
const DEFAULT_BLOOM_RADIUS_BALANCED = 0.24;
const DEFAULT_EXPOSURE = 1.05;

export interface BloomTuningOptions {
  threshold?: number;
  strength?: number;
  radius?: number;
}

/**
 * Probes whether the active WebGL context safely supports half-float color render targets
 * with linear texture filtering (critical for iPad Safari & Android WebView stability).
 */
function supportsHalfFloatRenderTarget(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  if (!gl) return false;

  if (renderer.capabilities.isWebGL2) {
    // WebGL2 has built-in linear filtering for HALF_FLOAT textures,
    // but rendering into RGBA16F requires EXT_color_buffer_float or EXT_color_buffer_half_float.
    const hasColorBuffer =
      gl.getExtension('EXT_color_buffer_float') !== null ||
      gl.getExtension('EXT_color_buffer_half_float') !== null;
    return hasColorBuffer;
  }

  // WebGL1 fallback probe
  const hasHalfFloatTex = gl.getExtension('OES_texture_half_float') !== null;
  const hasHalfFloatLinear = gl.getExtension('OES_texture_half_float_linear') !== null;
  const hasHalfFloatBuffer = gl.getExtension('EXT_color_buffer_half_float') !== null;
  return hasHalfFloatTex && hasHalfFloatLinear && hasHalfFloatBuffer;
}

/**
 * Starfield V2.0 Five-Pass HDR Rendering Pipeline:
 * - Pass 1: Mirror Reflectors (handled automatically by Reflector.onBeforeRender during Pass 2)
 * - Pass 2 & 3: Main PBR scene + Q21 Volumetric Laser / Mie Dust / Surface Impact FX -> HDR FBO
 * - Pass 4: Selective HDR UnrealBloomPass (threshold 1.15) + OutputPass (ACES Filmic, exposure 1.05)
 * - Pass 5: Crisp post-tonemap AR Tactical Overlay Scene (zero bloom blur)
 */
export class StarfieldRenderPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isHdrActive: boolean;

  private readonly composer: EffectComposer;
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;

  private profile: QualityProfileConfig;
  private width: number;
  private height: number;

  constructor(
    renderer: THREE.WebGLRenderer,
    profile: QualityProfileConfig,
    initialWidth?: number,
    initialHeight?: number,
  ) {
    this.renderer = renderer;
    this.profile = profile;

    const sizeVec = new THREE.Vector2();
    renderer.getSize(sizeVec);
    this.width = Math.max(1, Math.floor(initialWidth ?? (sizeVec.x || window.innerWidth || 1280)));
    this.height = Math.max(1, Math.floor(initialHeight ?? (sizeVec.y || window.innerHeight || 720)));

    // Configure ACES Filmic Tone Mapping & physical sRGB output
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = DEFAULT_EXPOSURE;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const dpr = getEffectiveDpr(profile);
    renderer.setPixelRatio(dpr);
    renderer.setSize(this.width, this.height, false);

    // Probe HalfFloat support with automatic graceful fallback to UnsignedByteType
    this.isHdrActive = supportsHalfFloatRenderTarget(renderer);
    const rtType = this.isHdrActive ? THREE.HalfFloatType : THREE.UnsignedByteType;
    if (!this.isHdrActive) {
      console.warn(
        '[StarfieldRenderPipeline] Half-float render target unsupported on this GPU/browser; falling back to UnsignedByteType LDR pipeline.',
      );
    }

    this.renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(this.width * dpr)),
      Math.max(1, Math.floor(this.height * dpr)),
      {
        type: rtType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      },
    );

    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);

    // Placeholders swapped cleanly on each render() call
    const placeholderScene = new THREE.Scene();
    const placeholderCam = new THREE.PerspectiveCamera();

    this.renderPass = new RenderPass(placeholderScene, placeholderCam);
    this.composer.addPass(this.renderPass);

    const bloomRadius =
      profile.bloomLevels <= 3 ? DEFAULT_BLOOM_RADIUS_BALANCED : DEFAULT_BLOOM_RADIUS_HIGH;
    const bloomThreshold = this.isHdrActive ? DEFAULT_BLOOM_THRESHOLD : 0.88;

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      profile.bloomStrength,
      bloomRadius,
      bloomThreshold,
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  public resize(w: number, h: number): void {
    this.width = Math.max(1, Math.floor(w));
    this.height = Math.max(1, Math.floor(h));
    const dpr = getEffectiveDpr(this.profile);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.resolution.set(this.width, this.height);
  }

  public setQuality(profile: QualityProfileConfig): void {
    this.profile = profile;
    this.bloomPass.strength = profile.bloomStrength;
    this.bloomPass.radius =
      profile.bloomLevels <= 3 ? DEFAULT_BLOOM_RADIUS_BALANCED : DEFAULT_BLOOM_RADIUS_HIGH;
    this.bloomPass.threshold = this.isHdrActive ? DEFAULT_BLOOM_THRESHOLD : 0.88;

    this.resize(this.width, this.height);
  }

  public setBloomParams(opts: BloomTuningOptions): void {
    if (typeof opts.threshold === 'number') {
      this.bloomPass.threshold = opts.threshold;
    }
    if (typeof opts.strength === 'number') {
      this.bloomPass.strength = opts.strength;
    }
    if (typeof opts.radius === 'number') {
      this.bloomPass.radius = opts.radius;
    }
  }

  public setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
  }

  /**
   * Executes Passes 1–4 via EffectComposer, then Pass 5 (AR overlay scene) directly
   * on top without bloom blur so technical normal axes, angle arcs, and telemetry stay razor-sharp.
   */
  public render(mainScene: THREE.Scene, camera: THREE.Camera, arScene?: THREE.Scene): void {
    this.renderPass.scene = mainScene;
    this.renderPass.camera = camera;

    this.renderer.autoClear = true;
    this.composer.render();

    if (arScene) {
      const prevAutoClear = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(arScene, camera);
      this.renderer.autoClear = prevAutoClear;
    }
  }

  public dispose(): void {
    this.renderPass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.renderTarget.dispose();
  }
}

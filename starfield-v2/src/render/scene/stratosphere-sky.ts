import * as THREE from 'three';
import type { V2AssetLoader } from '../assets/asset-loader';

/**
 * L1 远景平流层云海 + 赫利俄斯中央聚变主塔 + 通天主导光束
 */
export class StratosphereSkyLayer {
  readonly group = new THREE.Group();
  private cloudPlane: THREE.Mesh | null = null;
  private cloudMat: THREE.ShaderMaterial | null = null;
  private fusionTower: THREE.Object3D | null = null;
  private fusionCoreRing: THREE.Object3D | null = null;
  private towerLoading: Promise<void> | null = null;
  private disposed = false;
  private zenithBeam: THREE.Mesh;
  private zenithBeamMat: THREE.ShaderMaterial;
  private zenithIntensity = 0;
  private zenithTarget = 0;

  constructor() {
    this.group.name = 'L1_STRATOSPHERE_SKY';

    // 通天主导光束（通关时从舱顶天窗直冲赫利俄斯主塔方向）
    const beamGeom = new THREE.CylinderGeometry(0.18, 0.36, 48, 24, 1, true);
    beamGeom.translate(0, 24, 0);
    this.zenithBeamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uColor: { value: new THREE.Color(0x38bdf8) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float pulse = 0.78 + 0.22 * sin(vUv.y * 22.0 - uTime * 8.0);
          float fadeTop = smoothstep(1.0, 0.25, vUv.y);
          float fadeBot = smoothstep(0.0, 0.08, vUv.y);
          float alpha = uIntensity * pulse * fadeTop * fadeBot;
          vec3 col = mix(uColor, vec3(1.0, 0.96, 0.88), 0.55) * (2.6 * alpha);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.zenithBeam = new THREE.Mesh(beamGeom, this.zenithBeamMat);
    this.zenithBeam.position.set(0, 4.6, -2.6);
    this.zenithBeam.visible = false;
    this.group.add(this.zenithBeam);
  }

  async init(
    loader: V2AssetLoader,
    scene: THREE.Scene,
    options?: { deferDistantTower?: boolean },
  ): Promise<void> {
    // 1. Equirectangular 2K 平流层云海天空盒
    const skyTex = await loader.loadEnvTexture('env/stratosphere_cloudsea_2k.webp');
    skyTex.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = skyTex;
    scene.backgroundIntensity = 0.85;

    // 2. 下方缓慢翻涌的平流层云海平面（俯斜视增强万米高空悬浮巨构尺度感）
    const cloudGeom = new THREE.PlaneGeometry(260, 260, 1, 1);
    cloudGeom.rotateX(-Math.PI / 2);
    this.cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.02;
            a *= 0.5;
          }
          return v;
        }
        void main() {
          vec2 centered = vUv - 0.5;
          float dist = length(centered);
          vec2 uv = vUv * 5.0 + vec2(uTime * 0.012, -uTime * 0.008);
          float n = fbm(uv);
          float n2 = fbm(uv * 1.8 - vec2(uTime * 0.015, 0.0));
          float cloud = smoothstep(0.32, 0.78, n * 0.65 + n2 * 0.35);
          vec3 skyCol = mix(vec3(0.45, 0.62, 0.82), vec3(0.95, 0.96, 0.98), cloud);
          float edgeFade = smoothstep(0.5, 0.14, dist);
          gl_FragColor = vec4(skyCol, cloud * edgeFade * 0.55);
        }
      `,
    });
    this.cloudPlane = new THREE.Mesh(cloudGeom, this.cloudMat);
    this.cloudPlane.position.set(0, -14.5, 0);
    this.group.add(this.cloudPlane);

    // 3. 远景赫利俄斯中央聚变主塔（支持单关冷启动延后空闲挂载以严守首屏 ≤ 10MB 预算）
    if (!options?.deferDistantTower) {
      await this.ensureDistantTower(loader);
    }
  }

  async ensureDistantTower(loader: V2AssetLoader): Promise<void> {
    if (this.fusionTower || this.disposed) return;
    if (this.towerLoading) return this.towerLoading;
    this.towerLoading = (async () => {
      try {
        const towerGltf = await loader.loadModel('L1_helios_fusion_tower.glb');
        if (this.disposed || this.fusionTower) return;
        this.fusionTower = towerGltf.scene.clone(true);
        this.fusionTower.position.set(0, -8.5, -54);
        this.fusionTower.scale.setScalar(0.95);
        this.fusionCoreRing = this.fusionTower.getObjectByName('FUSION_CORE_RING') ?? null;
        this.group.add(this.fusionTower);
      } catch {
        // Fallback: non-blocking if distant tower fails
      } finally {
        this.towerLoading = null;
      }
    })();
    return this.towerLoading;
  }

  setDistantTowerVisible(visible: boolean): void {
    if (this.fusionTower) {
      this.fusionTower.visible = visible;
    }
  }

  setZenithBeamActive(active: boolean): void {
    this.zenithTarget = active ? 1.0 : 0.0;
  }

  update(dt: number, elapsed: number): void {
    if (this.cloudMat) {
      this.cloudMat.uniforms.uTime.value = elapsed;
    }
    if (this.fusionCoreRing) {
      this.fusionCoreRing.rotation.y = elapsed * 0.35;
    }
    this.zenithIntensity += (this.zenithTarget - this.zenithIntensity) * Math.min(1, dt * 3.0);
    this.zenithBeamMat.uniforms.uTime.value = elapsed;
    this.zenithBeamMat.uniforms.uIntensity.value = this.zenithIntensity;
    this.zenithBeam.visible = this.zenithIntensity > 0.01;
  }

  dispose(): void {
    this.disposed = true;
    this.cloudPlane?.geometry.dispose();
    this.cloudMat?.dispose();
    this.zenithBeam.geometry.dispose();
    this.zenithBeamMat.dispose();
  }
}

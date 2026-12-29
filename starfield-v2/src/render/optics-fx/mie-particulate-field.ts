import * as THREE from 'three';
import type { OpticalRaySegment } from '../../core/types/physics-contract';
import type { QualityProfileConfig } from '../quality-profile';
import { MAX_LASER_SEGMENTS, WAVELENGTH_LINEAR_COLORS } from './laser-beam-volumetric';

const CHAMBER_MIN = new THREE.Vector3(-11.2, 0.2, -11.2);
const CHAMBER_MAX = new THREE.Vector3(11.2, 5.2, 11.2);
const SHOCKWAVE_DURATION = 0.25;

const MIE_VERTEX_SHADER = /* glsl */ `
attribute vec3 aSeed;

uniform float uTime;
uniform float uPixelRatio;
uniform float uSizeScale;
uniform float uScatterGain;
uniform int uSegCount;
uniform vec3 uSegStart[${MAX_LASER_SEGMENTS}];
uniform vec3 uSegEnd[${MAX_LASER_SEGMENTS}];
uniform vec3 uSegColor[${MAX_LASER_SEGMENTS}];
uniform vec3 uShockOrigin;
uniform float uShockProgress;
uniform float uShockStrength;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;

varying vec3 vColor;
varying float vAlpha;
varying float vBeamFactor;

// Divergence-free trigonometric 3D curl-like flow field
vec3 sampleCurlDrift(vec3 p, float t, float phase) {
  float tt = t * 0.24 + phase * 6.2831853;
  float dx = sin(p.y * 0.85 + tt) * 0.24 + cos(p.z * 0.68 - tt * 0.72) * 0.17;
  float dy = cos(p.x * 0.74 + tt * 0.81) * 0.15 + sin(p.z * 0.92 + tt * 0.55) * 0.13;
  float dz = sin(p.x * 0.66 - tt * 0.88) * 0.24 + cos(p.y * 0.80 + tt * 0.63) * 0.17;
  return vec3(dx, dy, dz);
}

void main() {
  vec3 boundsSize = uBoundsMax - uBoundsMin;
  vec3 pos = position + sampleCurlDrift(position, uTime, aSeed.x);
  // Seamless wrap inside chamber aerosol volume
  pos = uBoundsMin + mod(pos - uBoundsMin, boundsSize);

  // 0.25s radial shockwave perturbation on mirror detent change / beam connect
  float shockGlow = 0.0;
  if (uShockStrength > 0.001 && uShockProgress < 1.0) {
    vec3 toParticle = pos - uShockOrigin;
    float distFromOrigin = length(toParticle);
    float waveRadius = uShockProgress * 5.2;
    float shell = exp(-pow((distFromOrigin - waveRadius) / 0.52, 2.0));
    float decay = 1.0 - uShockProgress;
    float radialPush = shell * decay * uShockStrength * 0.28;
    vec3 pushDir = distFromOrigin > 0.001 ? (toParticle / distFromOrigin) : vec3(0.0, 1.0, 0.0);
    pos += pushDir * radialPush;
    shockGlow = shell * decay * uShockStrength;
  }

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vec3 worldPos = worldPosition.xyz;
  vec3 viewDir = normalize(cameraPosition - worldPos);

  vec3 scatteredLight = vec3(0.0);
  float maxBeamProximity = 0.0;

  // Henyey-Greenstein forward Mie scattering phase function (g = 0.65)
  const float g = 0.65;
  const float g2 = g * g;
  const float invFourPi = 0.07957747;

  for (int i = 0; i < ${MAX_LASER_SEGMENTS}; i++) {
    if (i >= uSegCount) break;

    vec3 a = uSegStart[i];
    vec3 b = uSegEnd[i];
    vec3 ab = b - a;
    float abLenSq = max(dot(ab, ab), 0.00001);
    float proj = clamp(dot(worldPos - a, ab) / abLenSq, 0.0, 1.0);
    vec3 closest = a + ab * proj;
    float d = length(worldPos - closest);

    // Beam scattering envelope (~0.38m effective Tyndall radius)
    if (d < 0.75) {
      float coreNear = exp(-pow(d / 0.16, 2.0));
      float midBeam = exp(-pow(d / 0.38, 2.0));
      float radial = coreNear * 1.45 + midBeam * 0.48;

      vec3 rayDir = ab * inversesqrt(abLenSq);
      // Forward scatter when laser travels toward viewer
      float cosTheta = dot(rayDir, -viewDir);
      float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.04);
      float hg = (1.0 - g2) * invFourPi / (denom * sqrt(denom));
      // Blend isotropic floor with strong forward Mie lobe so side angles still sparkle
      float miePhase = clamp(0.42 + hg * 1.65, 0.42, 3.4);

      scatteredLight += uSegColor[i] * radial * miePhase;
      maxBeamProximity = max(maxBeamProximity, clamp(midBeam, 0.0, 1.0));
    }
  }

  // Dynamic shimmering stardust modulation
  float shimmer = 0.58 + 0.42 * sin(uTime * (2.6 + aSeed.z * 5.4) + aSeed.x * 43.0 + worldPos.x * 4.5);
  float beamFactor = clamp(maxBeamProximity, 0.0, 1.0);

  // Subtle ambient dust in darkness vs controlled Tyndall sparkle inside beams
  vec3 ambientDustColor = vec3(0.62, 0.74, 0.90);
  vec3 beamDustColor = scatteredLight * uScatterGain * (0.62 + 0.45 * shimmer) * (1.0 + shockGlow * 1.1);

  vColor = mix(ambientDustColor, beamDustColor, smoothstep(0.02, 0.22, beamFactor));
  if (beamFactor > 0.02) {
    vColor += ambientDustColor * 0.04;
  }

  float ambientAlpha = 0.035 * (0.75 + 0.25 * shimmer);
  float beamAlpha = clamp(beamFactor * (0.82 + 0.35 * shimmer) * uScatterGain, 0.0, 1.0);
  vAlpha = max(ambientAlpha, beamAlpha);
  vBeamFactor = beamFactor;

  vec4 mvPosition = viewMatrix * worldPosition;
  // P1: 悬浮微尘尺寸缩减 50%，精致细腻不干扰画面
  float baseSize = (0.9 + aSeed.y * 1.3) * mix(1.0, 1.45, beamFactor) * (1.0 + shockGlow * 0.32);
  float atten = 28.0 / max(-mvPosition.z, 0.75);
  gl_PointSize = clamp(baseSize * uSizeScale * uPixelRatio * atten, 0.8, 12.0);

  gl_Position = projectionMatrix * mvPosition;
}
`;

const MIE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying float vBeamFactor;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float r2 = dot(centered, centered);
  if (r2 > 0.25) discard;

  // Crisp luminous mote center with soft bokeh skirt
  float core = exp(-r2 * 26.0);
  float soft = exp(-r2 * 9.5);
  float shape = mix(soft, core * 1.35 + soft * 0.45, vBeamFactor);

  float alpha = vAlpha * shape;
  if (alpha < 0.002) discard;

  // Controlled HDR highlight inside beams so motes sparkle cleanly without glare
  vec3 outColor = vColor * mix(1.0, 1.32, vBeamFactor) * shape;
  gl_FragColor = vec4(outColor, alpha);
}
`;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Q21 GPU Aerosol Dust & Volumetric Mie Scattering Field.
 * Simulates suspended micro-particulates in the chamber that light up with
 * forward Mie scattering (g = 0.65) whenever intersected by active laser beams.
 */
export class MieParticulateField {
  public readonly group: THREE.Group;
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly material: THREE.ShaderMaterial;
  private readonly segStarts: THREE.Vector3[] = [];
  private readonly segEnds: THREE.Vector3[] = [];
  private readonly segColors: THREE.Vector3[] = [];

  private particleCount: number;
  private shockElapsed = SHOCKWAVE_DURATION;
  private shockActive = false;

  constructor(profile: QualityProfileConfig) {
    this.group = new THREE.Group();
    this.group.name = 'MieParticulateField';

    this.particleCount = profile.particleCount;

    for (let i = 0; i < MAX_LASER_SEGMENTS; i++) {
      this.segStarts.push(new THREE.Vector3());
      this.segEnds.push(new THREE.Vector3());
      this.segColors.push(new THREE.Vector3());
    }

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, profile.maxDpr) : 1 },
        uSizeScale: { value: profile.particleSizeScale },
        uScatterGain: { value: profile.particleScatterGain },
        uSegCount: { value: 0 },
        uSegStart: { value: this.segStarts },
        uSegEnd: { value: this.segEnds },
        uSegColor: { value: this.segColors },
        uShockOrigin: { value: new THREE.Vector3(0, 1.4, 0) },
        uShockProgress: { value: 1.0 },
        uShockStrength: { value: 0.0 },
        uBoundsMin: { value: CHAMBER_MIN.clone() },
        uBoundsMax: { value: CHAMBER_MAX.clone() },
      },
      vertexShader: MIE_VERTEX_SHADER,
      fragmentShader: MIE_FRAGMENT_SHADER,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    const geometry = this.buildParticleGeometry(this.particleCount);
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 21;
    this.group.add(this.points);
  }

  private buildParticleGeometry(count: number): THREE.BufferGeometry {
    const rand = mulberry32(20261215);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    const spanX = CHAMBER_MAX.x - CHAMBER_MIN.x;
    const spanY = CHAMBER_MAX.y - CHAMBER_MIN.y;
    const spanZ = CHAMBER_MAX.z - CHAMBER_MIN.z;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = CHAMBER_MIN.x + rand() * spanX;
      positions[i3 + 1] = CHAMBER_MIN.y + rand() * spanY;
      positions[i3 + 2] = CHAMBER_MIN.z + rand() * spanZ;

      seeds[i3] = rand(); // phase
      seeds[i3 + 1] = rand(); // size variance
      seeds[i3 + 2] = rand(); // shimmer frequency
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    return geom;
  }

  public updateSegments(segments: OpticalRaySegment[]): void {
    const count = Math.min(segments.length, MAX_LASER_SEGMENTS);
    this.material.uniforms.uSegCount.value = count;

    for (let i = 0; i < count; i++) {
      const seg = segments[i];
      const [r, g, b] = WAVELENGTH_LINEAR_COLORS[seg.wavelength];
      const energy = Math.max(0.2, Math.min(1.6, seg.energy));

      this.segStarts[i].set(seg.from[0], seg.from[1], seg.from[2]);
      this.segEnds[i].set(seg.to[0], seg.to[1], seg.to[2]);
      this.segColors[i].set(r * energy, g * energy, b * energy);
    }
  }

  /**
   * Injects a 0.25s radial shockwave perturbation into the aerosol field
   * when a mirror detent clicks or an optical path connects.
   */
  public triggerShockwave(origin?: THREE.Vector3): void {
    const originUniform = this.material.uniforms.uShockOrigin.value as THREE.Vector3;
    if (origin) {
      originUniform.copy(origin);
    } else {
      originUniform.set(0, 1.4, 0);
    }
    this.shockElapsed = 0;
    this.shockActive = true;
    this.material.uniforms.uShockProgress.value = 0.0;
    this.material.uniforms.uShockStrength.value = 1.0;
  }

  public update(dt: number, elapsed: number, pixelRatio?: number): void {
    this.material.uniforms.uTime.value = elapsed;
    if (typeof pixelRatio === 'number' && pixelRatio > 0) {
      this.material.uniforms.uPixelRatio.value = pixelRatio;
    }

    if (this.shockActive) {
      this.shockElapsed += Math.max(0, dt);
      const progress = Math.min(1.0, this.shockElapsed / SHOCKWAVE_DURATION);
      this.material.uniforms.uShockProgress.value = progress;
      if (progress >= 1.0) {
        this.shockActive = false;
        this.material.uniforms.uShockStrength.value = 0.0;
      }
    }
  }

  public setQuality(profile: QualityProfileConfig): void {
    this.material.uniforms.uSizeScale.value = profile.particleSizeScale;
    this.material.uniforms.uScatterGain.value = profile.particleScatterGain;

    if (typeof window !== 'undefined' && window.devicePixelRatio) {
      this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, profile.maxDpr);
    }

    if (profile.particleCount !== this.particleCount) {
      this.particleCount = profile.particleCount;
      const oldGeom = this.points.geometry;
      this.points.geometry = this.buildParticleGeometry(this.particleCount);
      oldGeom.dispose();
    }
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
    this.group.remove(this.points);
  }
}

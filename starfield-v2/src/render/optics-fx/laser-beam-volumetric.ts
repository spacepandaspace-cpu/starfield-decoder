import * as THREE from 'three';
import type { OpticalRaySegment, WavelengthKey } from '../../core/types/physics-contract';

export const MAX_LASER_SEGMENTS = 16;

/**
 * Linear-space physical wavelength RGB palette for HDR optical rendering:
 * - W: broad-spectrum warm sunlight white
 * - R: 656nm H-alpha crimson
 * - G: 546nm mercury green
 * - B: 450nm cobalt blue
 */
export const WAVELENGTH_LINEAR_COLORS: Record<WavelengthKey, readonly [number, number, number]> = {
  W: [1.0, 0.96, 0.88],
  R: [1.0, 0.14, 0.10],
  G: [0.12, 1.0, 0.36],
  B: [0.16, 0.52, 1.0],
};

export function getWavelengthColor(wl: WavelengthKey, target = new THREE.Color()): THREE.Color {
  const [r, g, b] = WAVELENGTH_LINEAR_COLORS[wl];
  return target.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
}

const RIBBON_VERTEX_SHADER = /* glsl */ `
uniform vec3 uStart;
uniform vec3 uEnd;
uniform float uHalfWidth;

varying vec2 vUv;
varying float vSegLen;

void main() {
  // position.x in [0, 1] along beam axis; position.y in [-1, 1] across beam width
  vec3 delta = uEnd - uStart;
  float segLen = max(length(delta), 0.0001);
  vec3 segDir = delta / segLen;

  vec3 axisPos = mix(uStart, uEnd, position.x);
  vec3 toCam = normalize(cameraPosition - axisPos);
  vec3 side = cross(segDir, toCam);
  float sideLen = length(side);

  vec3 right;
  if (sideLen > 0.0005) {
    right = side / sideLen;
  } else {
    vec3 fallbackUp = abs(segDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    right = normalize(cross(segDir, fallbackUp));
  }

  vec3 worldPos = axisPos + right * (position.y * uHalfWidth);
  vUv = vec2(position.x, position.y);
  vSegLen = segLen;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const RIBBON_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uEnergy;
uniform float uTime;
uniform float uInsidePrism;
uniform float uPathOffset;
uniform float uTotalPathLen;
uniform float uPulseWave;
uniform float uPulseIntensity;

varying vec2 vUv;
varying float vSegLen;

void main() {
  float r = abs(vUv.y);
  float distMeters = vUv.x * vSegLen;

  // Smooth end-cap feathering (~1.2 cm) to eliminate hard rectangular cuts
  float edgeFade = smoothstep(0.0, 0.012, distMeters) * smoothstep(0.0, 0.012, vSegLen - distMeters);

  // Subtle high-frequency atmospheric refractive scintillation
  float scint = 0.94
    + 0.035 * sin(distMeters * 13.0 - uTime * 21.0)
    + 0.025 * sin(distMeters * 29.0 + uTime * 11.5);

  // Climax photon pulse surge travelling along cumulative beam path [0..1]
  float normPath = (uPathOffset + distMeters) / max(uTotalPathLen, 0.001);
  float pulseDist = normPath - uPulseWave;
  float pulseEnvelope = exp(-pulseDist * pulseDist * 95.0) * uPulseIntensity;

  // Tighter core width inside crystal prism (razor-sharp laboratory laser profile)
  float coreWidth = mix(0.085, 0.065, uInsidePrism);
  float coronaWidth = mix(0.20, 0.16, uInsidePrism);

  // Layer 1: Razor-thin bright white core (controlled HDR linear 2.65)
  float coreMask = exp(-pow(r / (coreWidth * (1.0 + pulseEnvelope * 0.4)), 2.5));
  vec3 coreColor = vec3(1.0, 0.99, 0.97) * (2.65 + pulseEnvelope * 2.0) * coreMask;

  // Layer 2: High-saturation physical wavelength inner corona
  float coronaMask = exp(-pow(r / (coronaWidth * (1.0 + pulseEnvelope * 0.3)), 2.1));
  vec3 coronaColor = uColor * (1.25 + pulseEnvelope * 1.4) * coronaMask;

  // Layer 3: Tight exponential atmospheric mid glow + scintillation
  float midMask = exp(-r * 5.6) * (1.0 - smoothstep(0.75, 1.0, r));
  vec3 midColor = uColor * (0.34 + pulseEnvelope * 0.6) * midMask * scint;

  // Travelling surge highlights in pure bright wavelength-tinted white
  vec3 pulseSpark = mix(uColor, vec3(1.0), 0.72) * pulseEnvelope * exp(-r * 4.5) * 1.4;

  float energyScale = clamp(uEnergy, 0.15, 1.6);
  vec3 hdr = (coreColor + coronaColor + midColor + pulseSpark) * energyScale * edgeFade;

  float alpha = clamp((coreMask + coronaMask * 0.85 + midMask * 0.65) * edgeFade, 0.0, 1.0);
  if (alpha < 0.001) discard;

  gl_FragColor = vec4(hdr, alpha);
}
`;

const HALO_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const HALO_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uEnergy;
uniform float uTime;
uniform float uSegLen;
uniform float uPathOffset;
uniform float uTotalPathLen;
uniform float uPulseWave;
uniform float uPulseIntensity;

varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndotv = abs(dot(normalize(vNormalWorld), viewDir));

  // Soft coaxial atmospheric sheath that vanishes smoothly at silhouette grazing edges
  float radialSoft = pow(ndotv, 2.2);

  float distMeters = vUv.y * uSegLen;
  float endFade = smoothstep(0.0, 0.04, distMeters) * smoothstep(0.0, 0.04, uSegLen - distMeters);

  // Subtle travelling micro-turbulence
  float shimmer = 0.90 + 0.10 * sin(distMeters * 7.5 - uTime * 8.0 + vUv.x * 6.28318);

  float normPath = (uPathOffset + distMeters) / max(uTotalPathLen, 0.001);
  float pulseDist = normPath - uPulseWave;
  float pulseEnvelope = exp(-pulseDist * pulseDist * 65.0) * uPulseIntensity;

  vec3 haloColor = mix(uColor, vec3(1.0, 0.98, 0.94), pulseEnvelope * 0.35);
  float intensity = (0.13 + pulseEnvelope * 0.38) * clamp(uEnergy, 0.15, 1.4);
  vec3 hdr = haloColor * radialSoft * intensity * shimmer * endFade;

  float alpha = radialSoft * endFade * 0.28;
  if (alpha < 0.001) discard;

  gl_FragColor = vec4(hdr, alpha);
}
`;

interface BeamSlot {
  ribbonMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  haloMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  ribbonUniforms: {
    uStart: { value: THREE.Vector3 };
    uEnd: { value: THREE.Vector3 };
    uHalfWidth: { value: number };
    uColor: { value: THREE.Vector3 };
    uEnergy: { value: number };
    uTime: { value: number };
    uInsidePrism: { value: number };
    uPathOffset: { value: number };
    uTotalPathLen: { value: number };
    uPulseWave: { value: number };
    uPulseIntensity: { value: number };
  };
  haloUniforms: {
    uColor: { value: THREE.Vector3 };
    uEnergy: { value: number };
    uTime: { value: number };
    uSegLen: { value: number };
    uPathOffset: { value: number };
    uTotalPathLen: { value: number };
    uPulseWave: { value: number };
    uPulseIntensity: { value: number };
  };
}

function createRibbonUnitGeometry(): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  // 2 triangles spanning x in [0, 1] (length), y in [-1, 1] (width)
  const positions = new Float32Array([
    0, -1, 0,
    1, -1, 0,
    1,  1, 0,
    0, -1, 0,
    1,  1, 0,
    0,  1, 0,
  ]);
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geom;
}

/**
 * Q21 Volumetric HDR Laser Beam System.
 * Renders up to 16 active optical ray segments as multi-layer view-aligned HDR ribbons
 * paired with coaxial 3D atmospheric halo volumes.
 */
export class VolumetricLaserSystem {
  public readonly group: THREE.Group;

  private readonly ribbonGeom: THREE.BufferGeometry;
  private readonly haloGeom: THREE.CylinderGeometry;
  private readonly slots: BeamSlot[] = [];
  private activeCount = 0;

  private readonly tmpStart = new THREE.Vector3();
  private readonly tmpEnd = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'VolumetricLaserSystem';

    this.ribbonGeom = createRibbonUnitGeometry();
    // Open-ended unit cylinder along +Y, height 1, radius 1
    this.haloGeom = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);

    for (let i = 0; i < MAX_LASER_SEGMENTS; i++) {
      const ribbonUniforms = {
        uStart: { value: new THREE.Vector3() },
        uEnd: { value: new THREE.Vector3() },
        uHalfWidth: { value: 0.085 },
        uColor: { value: new THREE.Vector3(1.0, 0.96, 0.88) },
        uEnergy: { value: 1.0 },
        uTime: { value: 0.0 },
        uInsidePrism: { value: 0.0 },
        uPathOffset: { value: 0.0 },
        uTotalPathLen: { value: 1.0 },
        uPulseWave: { value: -1.0 },
        uPulseIntensity: { value: 0.0 },
      };

      const ribbonMat = new THREE.ShaderMaterial({
        uniforms: ribbonUniforms,
        vertexShader: RIBBON_VERTEX_SHADER,
        fragmentShader: RIBBON_FRAGMENT_SHADER,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });

      const ribbonMesh = new THREE.Mesh(this.ribbonGeom, ribbonMat);
      ribbonMesh.visible = false;
      ribbonMesh.frustumCulled = false;
      ribbonMesh.renderOrder = 20;

      const haloUniforms = {
        uColor: { value: new THREE.Vector3(1.0, 0.96, 0.88) },
        uEnergy: { value: 1.0 },
        uTime: { value: 0.0 },
        uSegLen: { value: 1.0 },
        uPathOffset: { value: 0.0 },
        uTotalPathLen: { value: 1.0 },
        uPulseWave: { value: -1.0 },
        uPulseIntensity: { value: 0.0 },
      };

      const haloMat = new THREE.ShaderMaterial({
        uniforms: haloUniforms,
        vertexShader: HALO_VERTEX_SHADER,
        fragmentShader: HALO_FRAGMENT_SHADER,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
        toneMapped: false,
      });

      const haloMesh = new THREE.Mesh(this.haloGeom, haloMat);
      haloMesh.visible = false;
      haloMesh.frustumCulled = false;
      haloMesh.renderOrder = 19;

      this.group.add(haloMesh);
      this.group.add(ribbonMesh);

      this.slots.push({ ribbonMesh, haloMesh, ribbonUniforms, haloUniforms });
    }
  }

  public updateSegments(segments: OpticalRaySegment[]): void {
    const count = Math.min(segments.length, MAX_LASER_SEGMENTS);
    this.activeCount = count;

    // Precompute cumulative optical path length for synchronized climax pulse waves
    let totalLen = 0;
    const lengths: number[] = [];
    for (let i = 0; i < count; i++) {
      const seg = segments[i];
      const dx = seg.to[0] - seg.from[0];
      const dy = seg.to[1] - seg.from[1];
      const dz = seg.to[2] - seg.from[2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      lengths.push(len);
      totalLen += len;
    }
    const safeTotalLen = Math.max(totalLen, 0.001);

    let pathOffset = 0;
    for (let i = 0; i < MAX_LASER_SEGMENTS; i++) {
      const slot = this.slots[i];
      if (i >= count) {
        slot.ribbonMesh.visible = false;
        slot.haloMesh.visible = false;
        continue;
      }

      const seg = segments[i];
      const segLen = lengths[i];
      if (segLen < 0.0005) {
        slot.ribbonMesh.visible = false;
        slot.haloMesh.visible = false;
        continue;
      }

      const [r, g, b] = WAVELENGTH_LINEAR_COLORS[seg.wavelength];
      this.tmpStart.set(seg.from[0], seg.from[1], seg.from[2]);
      this.tmpEnd.set(seg.to[0], seg.to[1], seg.to[2]);

      const halfWidth = seg.insidePrism ? 0.022 : 0.036;
      const haloRadius = seg.insidePrism ? 0.026 : 0.050;

      // Update view-aligned ribbon uniforms
      slot.ribbonUniforms.uStart.value.copy(this.tmpStart);
      slot.ribbonUniforms.uEnd.value.copy(this.tmpEnd);
      slot.ribbonUniforms.uHalfWidth.value = halfWidth;
      slot.ribbonUniforms.uColor.value.set(r, g, b);
      slot.ribbonUniforms.uEnergy.value = seg.energy;
      slot.ribbonUniforms.uInsidePrism.value = seg.insidePrism ? 1.0 : 0.0;
      slot.ribbonUniforms.uPathOffset.value = pathOffset;
      slot.ribbonUniforms.uTotalPathLen.value = safeTotalLen;
      slot.ribbonMesh.visible = true;

      // Update coaxial outer halo cylinder transform & uniforms
      this.tmpDir.subVectors(this.tmpEnd, this.tmpStart).divideScalar(segLen);
      this.tmpMid.addVectors(this.tmpStart, this.tmpEnd).multiplyScalar(0.5);
      this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpDir);

      slot.haloMesh.position.copy(this.tmpMid);
      slot.haloMesh.quaternion.copy(this.tmpQuat);
      slot.haloMesh.scale.set(haloRadius, segLen, haloRadius);

      slot.haloUniforms.uColor.value.set(r, g, b);
      slot.haloUniforms.uEnergy.value = seg.energy;
      slot.haloUniforms.uSegLen.value = segLen;
      slot.haloUniforms.uPathOffset.value = pathOffset;
      slot.haloUniforms.uTotalPathLen.value = safeTotalLen;
      slot.haloMesh.visible = true;

      pathOffset += segLen;
    }
  }

  /**
   * Advances time scintillation and climax photon wave animation.
   * @param _dt Frame delta seconds
   * @param elapsed Total elapsed seconds
   * @param pulseProgress Climax pulse progress in (0..1]; 0 disables the surge
   */
  public update(_dt: number, elapsed: number, pulseProgress = 0): void {
    const clampedPulse = Math.max(0, Math.min(1, pulseProgress));
    const isPulsing = clampedPulse > 0.0001 && clampedPulse < 0.9999;
    // Wave travels slightly past [0, 1] so it enters and exits smoothly
    const wavePos = isPulsing ? -0.12 + clampedPulse * 1.24 : -2.0;
    const pulseIntensity = isPulsing ? Math.sin(clampedPulse * Math.PI) * 1.35 : 0.0;

    for (let i = 0; i < this.activeCount; i++) {
      const slot = this.slots[i];
      slot.ribbonUniforms.uTime.value = elapsed;
      slot.ribbonUniforms.uPulseWave.value = wavePos;
      slot.ribbonUniforms.uPulseIntensity.value = pulseIntensity;

      slot.haloUniforms.uTime.value = elapsed;
      slot.haloUniforms.uPulseWave.value = wavePos;
      slot.haloUniforms.uPulseIntensity.value = pulseIntensity;
    }
  }

  public getActiveSegmentCount(): number {
    return this.activeCount;
  }

  public dispose(): void {
    for (const slot of this.slots) {
      slot.ribbonMesh.material.dispose();
      slot.haloMesh.material.dispose();
      this.group.remove(slot.ribbonMesh);
      this.group.remove(slot.haloMesh);
    }
    this.slots.length = 0;
    this.ribbonGeom.dispose();
    this.haloGeom.dispose();
  }
}

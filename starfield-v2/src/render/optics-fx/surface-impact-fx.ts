import * as THREE from 'three';
import type { OpticalImpactPoint } from '../../core/types/physics-contract';
import type { QualityProfileConfig } from '../quality-profile';
import { WAVELENGTH_LINEAR_COLORS } from './laser-beam-volumetric';

const MAX_GLINT_POOL = 12;
const MAX_BURN_POOL = 10;
const MAX_RECEIVER_POOL = 6;
const MAX_LIGHT_POOL = 4;
const MAX_SPARKS = 96;

const BILLBOARD_VERTEX_SHADER = /* glsl */ `
uniform vec3 uWorldPos;
uniform float uSize;

varying vec2 vUv;

void main() {
  vUv = uv;
  // View-aligned billboard quad centered at uWorldPos
  vec4 mvCenter = viewMatrix * vec4(uWorldPos, 1.0);
  mvCenter.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mvCenter;
}
`;

const GLINT_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uTime;
uniform float uIntensity;

varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;

  // Subtle slow rotation for optical lens flare life
  float angle = 0.22 + sin(uTime * 1.4) * 0.04;
  float c = cos(angle);
  float s = sin(angle);
  vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

  // Crisp specular hotspot
  float core = exp(-r * r * 38.0) * 3.4;
  // Primary 4-point cross diffraction glint
  float spikeH = exp(-abs(rp.y) * 26.0) * exp(-abs(rp.x) * 3.8);
  float spikeV = exp(-abs(rp.x) * 26.0) * exp(-abs(rp.y) * 3.8);
  // Secondary diagonal micro-diffraction
  vec2 dp = vec2(rp.x + rp.y, rp.x - rp.y) * 0.70710678;
  float diag = (exp(-abs(dp.y) * 32.0) * exp(-abs(dp.x) * 7.0)
              + exp(-abs(dp.x) * 32.0) * exp(-abs(dp.y) * 7.0)) * 0.45;
  // Soft grazing dust halo
  float halo = exp(-r * 4.5) * 0.55;

  float flicker = 0.94 + 0.06 * sin(uTime * 19.0 + r * 8.0);
  vec3 hdr = (vec3(1.0, 0.99, 0.97) * core + uColor * ((spikeH + spikeV) * 1.65 + diag + halo)) * uIntensity * flicker;
  float alpha = clamp((core + (spikeH + spikeV) * 0.8 + halo) * (1.0 - smoothstep(0.85, 1.0, r)), 0.0, 1.0);
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(hdr, alpha);
}
`;

const BURN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BURN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uTime;
uniform float uOverload;

varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;

  float jitter = 0.90 + 0.10 * sin(uTime * 34.0 + atan(p.y, p.x) * 3.0);
  float whiteCore = exp(-r * r * 28.0) * mix(3.2, 4.4, uOverload);
  float plasmaRing = exp(-pow((r - 0.24) / 0.14, 2.0)) * 1.45;
  float scorchGlow = exp(-r * 3.6) * 0.75;

  vec3 hotColor = mix(uColor, vec3(1.0, 0.45, 0.12), uOverload * 0.45);
  vec3 hdr = (vec3(1.0, 0.97, 0.92) * whiteCore + hotColor * (plasmaRing + scorchGlow)) * jitter;
  float alpha = clamp((whiteCore * 0.6 + plasmaRing + scorchGlow) * (1.0 - smoothstep(0.82, 1.0, r)), 0.0, 1.0);
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(hdr, alpha);
}
`;

const RECEIVER_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uTime;
uniform float uActivated;

varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;

  float theta = atan(p.y, p.x);
  // Sapphire lens internal caustic swirl + optical power ring
  float innerCaustic = exp(-r * r * 12.0) * (0.85 + 0.15 * sin(theta * 6.0 - uTime * 4.5));
  float outerRing = exp(-pow((r - 0.68) / 0.085, 2.0)) * (0.82 + 0.18 * sin(theta * 12.0 + uTime * 7.0));
  float midRing = exp(-pow((r - 0.40) / 0.06, 2.0)) * 0.7;

  vec3 sapphire = mix(vec3(0.20, 0.65, 1.0), uColor, 0.65);
  float boost = mix(0.85, 2.45, uActivated);
  vec3 hdr = (vec3(0.95, 0.99, 1.0) * innerCaustic * 1.4 + sapphire * (outerRing * 1.9 + midRing)) * boost;

  float alpha = clamp((innerCaustic + outerRing + midRing) * (1.0 - smoothstep(0.88, 1.0, r)), 0.0, 1.0);
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(hdr, alpha);
}
`;

const SPARK_VERTEX_SHADER = /* glsl */ `
attribute vec3 aColor;
attribute float aLife;

varying vec3 vColor;
varying float vLife;

void main() {
  vColor = aColor;
  vLife = aLife;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  float size = mix(1.0, 5.5, clamp(aLife, 0.0, 1.0)) * (18.0 / max(-mvPos.z, 0.6));
  gl_PointSize = aLife > 0.001 ? clamp(size, 1.5, 10.0) : 0.0;
  gl_Position = projectionMatrix * mvPos;
}
`;

const SPARK_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vLife;

void main() {
  if (vLife <= 0.001) discard;
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c);
  if (r2 > 0.25) discard;
  float falloff = exp(-r2 * 20.0);
  vec3 hdr = mix(vColor, vec3(1.0, 0.97, 0.90), vLife * 0.6) * (2.6 * vLife) * falloff;
  gl_FragColor = vec4(hdr, falloff * vLife);
}
`;

interface GlintSlot {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

interface BurnSlot {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

interface ReceiverSlot {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

interface SparkEmitterSource {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  color: [number, number, number];
  overload: boolean;
}

/**
 * Q21 Optical Surface Impact Micro-Physics FX:
 * - Mirror specular hotspots + cross diffraction glint sprites
 * - Wall/absorber/overload burn decals + pooled local PointLights (~0.9m) + ballistic micro-sparks
 * - Receiver sapphire lens internal volumetric glow rings
 */
export class SurfaceImpactFx {
  public readonly group: THREE.Group;

  private readonly unitQuadGeom: THREE.PlaneGeometry;
  private readonly glintSlots: GlintSlot[] = [];
  private readonly burnSlots: BurnSlot[] = [];
  private readonly receiverSlots: ReceiverSlot[] = [];
  private readonly lightPool: THREE.PointLight[] = [];

  private maxImpactLights: number;
  private lastImpacts: OpticalImpactPoint[] = [];
  private sparkSources: SparkEmitterSource[] = [];

  // Pooled micro-spark particle state
  private readonly sparkGeom: THREE.BufferGeometry;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly sparkPositions = new Float32Array(MAX_SPARKS * 3);
  private readonly sparkVelocities = new Float32Array(MAX_SPARKS * 3);
  private readonly sparkColors = new Float32Array(MAX_SPARKS * 3);
  private readonly sparkLives = new Float32Array(MAX_SPARKS);
  private readonly sparkMaxLives = new Float32Array(MAX_SPARKS);
  private sparkCursor = 0;
  private sparkSpawnAccum = 0;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpNorm = new THREE.Vector3();
  private readonly tmpZ = new THREE.Vector3(0, 0, 1);
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpTangent = new THREE.Vector3();
  private readonly tmpBitangent = new THREE.Vector3();

  constructor(profile: QualityProfileConfig) {
    this.group = new THREE.Group();
    this.group.name = 'SurfaceImpactFx';
    this.maxImpactLights = Math.min(profile.maxImpactLights, MAX_LIGHT_POOL);

    this.unitQuadGeom = new THREE.PlaneGeometry(1, 1);

    // 1. Mirror / prism diffraction glint billboard pool
    for (let i = 0; i < MAX_GLINT_POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uWorldPos: { value: new THREE.Vector3() },
          uSize: { value: 0.36 },
          uColor: { value: new THREE.Vector3(1.0, 0.96, 0.88) },
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
        },
        vertexShader: BILLBOARD_VERTEX_SHADER,
        fragmentShader: GLINT_FRAGMENT_SHADER,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.unitQuadGeom, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 23;
      this.group.add(mesh);
      this.glintSlots.push({ mesh });
    }

    // 2. Wall / absorber / overload burn decal pool
    for (let i = 0; i < MAX_BURN_POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Vector3(1.0, 0.96, 0.88) },
          uTime: { value: 0 },
          uOverload: { value: 0 },
        },
        vertexShader: BURN_VERTEX_SHADER,
        fragmentShader: BURN_FRAGMENT_SHADER,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.unitQuadGeom, mat);
      mesh.visible = false;
      mesh.renderOrder = 22;
      this.group.add(mesh);
      this.burnSlots.push({ mesh });
    }

    // 3. Receiver sapphire lens volumetric glow ring pool
    for (let i = 0; i < MAX_RECEIVER_POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Vector3(0.16, 0.52, 1.0) },
          uTime: { value: 0 },
          uActivated: { value: 0 },
        },
        vertexShader: BURN_VERTEX_SHADER,
        fragmentShader: RECEIVER_FRAGMENT_SHADER,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.unitQuadGeom, mat);
      mesh.visible = false;
      mesh.renderOrder = 22;
      this.group.add(mesh);
      this.receiverSlots.push({ mesh });
    }

    // 4. Pooled local dynamic PointLights (radius ~0.9m illuminating metal bevels)
    for (let i = 0; i < MAX_LIGHT_POOL; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 0.95, 2.0);
      light.visible = false;
      this.group.add(light);
      this.lightPool.push(light);
    }

    // 5. Micro-sparks particle burst buffer
    this.sparkGeom = new THREE.BufferGeometry();
    this.sparkGeom.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkGeom.setAttribute('aColor', new THREE.BufferAttribute(this.sparkColors, 3));
    this.sparkGeom.setAttribute('aLife', new THREE.BufferAttribute(this.sparkLives, 1));

    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    this.sparkPoints = new THREE.Points(this.sparkGeom, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.renderOrder = 24;
    this.group.add(this.sparkPoints);
  }

  public syncImpacts(impacts: OpticalImpactPoint[]): void {
    this.lastImpacts = impacts;

    let glintIdx = 0;
    let burnIdx = 0;
    let receiverIdx = 0;
    this.sparkSources.length = 0;

    // Collect candidates for local PointLights sorted by visual priority
    const lightCandidates: Array<{ priority: number; impact: OpticalImpactPoint }> = [];

    for (let i = 0; i < impacts.length; i++) {
      const imp = impacts[i];
      const [r, g, b] = WAVELENGTH_LINEAR_COLORS[imp.wavelength];
      this.tmpPos.set(imp.pos[0], imp.pos[1], imp.pos[2]);
      this.tmpNorm.set(imp.normal[0], imp.normal[1], imp.normal[2]);
      if (this.tmpNorm.lengthSq() < 1e-6) {
        this.tmpNorm.set(0, 1, 0);
      } else {
        this.tmpNorm.normalize();
      }

      if (imp.kind === 'mirror' || imp.kind === 'prism' || (imp.kind === 'filter' && imp.activated)) {
        if (glintIdx < MAX_GLINT_POOL) {
          const slot = this.glintSlots[glintIdx++];
          const u = slot.mesh.material.uniforms;
          (u.uWorldPos.value as THREE.Vector3).copy(this.tmpPos);
          u.uSize.value = imp.kind === 'prism' || imp.kind === 'filter' ? 0.3 : 0.42;
          (u.uColor.value as THREE.Vector3).set(r, g, b);
          u.uIntensity.value = imp.kind === 'filter' ? 0.85 : imp.kind === 'prism' ? 0.9 : 1.15;
          slot.mesh.visible = true;
        }
        lightCandidates.push({ priority: 1, impact: imp });
      } else if (imp.kind === 'filter' && !imp.activated) {
        // 滤色片波长不匹配吸收阻断涟漪光斑
        if (burnIdx < MAX_BURN_POOL) {
          const slot = this.burnSlots[burnIdx++];
          this.tmpQuat.setFromUnitVectors(this.tmpZ, this.tmpNorm);
          slot.mesh.position.copy(this.tmpPos).addScaledVector(this.tmpNorm, 0.012);
          slot.mesh.quaternion.copy(this.tmpQuat);
          slot.mesh.scale.set(0.38, 0.38, 1);
          const u = slot.mesh.material.uniforms;
          (u.uColor.value as THREE.Vector3).set(r, g, b);
          u.uOverload.value = 0.85;
          slot.mesh.visible = true;
        }
        lightCandidates.push({ priority: 3, impact: imp });
      } else if (imp.kind === 'wall' || imp.kind === 'overload') {
        const isOverload = imp.kind === 'overload';
        if (burnIdx < MAX_BURN_POOL) {
          const slot = this.burnSlots[burnIdx++];
          this.tmpQuat.setFromUnitVectors(this.tmpZ, this.tmpNorm);
          slot.mesh.position.copy(this.tmpPos).addScaledVector(this.tmpNorm, 0.009);
          slot.mesh.quaternion.copy(this.tmpQuat);
          const scale = isOverload ? 0.34 : 0.24;
          slot.mesh.scale.set(scale, scale, 1);
          const u = slot.mesh.material.uniforms;
          (u.uColor.value as THREE.Vector3).set(r, g, b);
          u.uOverload.value = isOverload ? 1.0 : 0.0;
          slot.mesh.visible = true;
        }
        // Also place a subtle tight glint at wall termination
        if (glintIdx < MAX_GLINT_POOL) {
          const slot = this.glintSlots[glintIdx++];
          const u = slot.mesh.material.uniforms;
          (u.uWorldPos.value as THREE.Vector3).copy(this.tmpPos).addScaledVector(this.tmpNorm, 0.012);
          u.uSize.value = isOverload ? 0.34 : 0.22;
          (u.uColor.value as THREE.Vector3).set(r, g, b);
          u.uIntensity.value = isOverload ? 1.3 : 0.75;
          slot.mesh.visible = true;
        }

        this.sparkSources.push({
          pos: this.tmpPos.clone().addScaledVector(this.tmpNorm, 0.015),
          normal: this.tmpNorm.clone(),
          color: [r, g, b],
          overload: isOverload,
        });

        lightCandidates.push({ priority: isOverload ? 4 : 3, impact: imp });
      } else if (imp.kind === 'receiver') {
        if (receiverIdx < MAX_RECEIVER_POOL) {
          const slot = this.receiverSlots[receiverIdx++];
          this.tmpQuat.setFromUnitVectors(this.tmpZ, this.tmpNorm);
          slot.mesh.position.copy(this.tmpPos).addScaledVector(this.tmpNorm, 0.01);
          slot.mesh.quaternion.copy(this.tmpQuat);
          const scale = imp.activated ? 0.44 : 0.34;
          slot.mesh.scale.set(scale, scale, 1);
          const u = slot.mesh.material.uniforms;
          (u.uColor.value as THREE.Vector3).set(r, g, b);
          u.uActivated.value = imp.activated ? 1.0 : 0.0;
          slot.mesh.visible = true;
        }
        if (glintIdx < MAX_GLINT_POOL) {
          const slot = this.glintSlots[glintIdx++];
          const u = slot.mesh.material.uniforms;
          (u.uWorldPos.value as THREE.Vector3).copy(this.tmpPos).addScaledVector(this.tmpNorm, 0.018);
          u.uSize.value = imp.activated ? 0.52 : 0.32;
          (u.uColor.value as THREE.Vector3).set(r, g, b);
          u.uIntensity.value = imp.activated ? 1.45 : 0.85;
          slot.mesh.visible = true;
        }
        lightCandidates.push({ priority: imp.activated ? 5 : 2, impact: imp });
      }
    }

    // Hide unused slots
    for (let i = glintIdx; i < MAX_GLINT_POOL; i++) {
      this.glintSlots[i].mesh.visible = false;
    }
    for (let i = burnIdx; i < MAX_BURN_POOL; i++) {
      this.burnSlots[i].mesh.visible = false;
    }
    for (let i = receiverIdx; i < MAX_RECEIVER_POOL; i++) {
      this.receiverSlots[i].mesh.visible = false;
    }

    // Assign pooled PointLights up to quality tier cap
    lightCandidates.sort((a, b) => b.priority - a.priority);
    const activeLightCount = Math.min(lightCandidates.length, this.maxImpactLights);

    for (let i = 0; i < MAX_LIGHT_POOL; i++) {
      const light = this.lightPool[i];
      if (i < activeLightCount) {
        const { impact } = lightCandidates[i];
        const [r, g, b] = WAVELENGTH_LINEAR_COLORS[impact.wavelength];
        this.tmpNorm.set(impact.normal[0], impact.normal[1], impact.normal[2]);
        if (this.tmpNorm.lengthSq() > 1e-6) {
          this.tmpNorm.normalize();
        } else {
          this.tmpNorm.set(0, 1, 0);
        }
        light.position
          .set(impact.pos[0], impact.pos[1], impact.pos[2])
          .addScaledVector(this.tmpNorm, 0.08);
        light.color.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
        light.distance = 0.95;
        light.intensity = impact.kind === 'overload' ? 2.4 : impact.activated ? 2.2 : 1.4;
        light.visible = true;
      } else {
        light.intensity = 0;
        light.visible = false;
      }
    }
  }

  private spawnSpark(source: SparkEmitterSource): void {
    const idx = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
    const i3 = idx * 3;

    // Build orthonormal basis around impact normal
    const refAxis = Math.abs(source.normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    this.tmpTangent.crossVectors(source.normal, refAxis).normalize();
    this.tmpBitangent.crossVectors(source.normal, this.tmpTangent);

    const phi = Math.random() * Math.PI * 2;
    const spread = 0.25 + Math.random() * 0.75;
    const speed = (source.overload ? 1.55 : 0.95) * (0.6 + Math.random() * 0.8);

    const vx =
      (source.normal.x * (1.0 - spread * 0.45) +
        (this.tmpTangent.x * Math.cos(phi) + this.tmpBitangent.x * Math.sin(phi)) * spread) *
      speed;
    const vy =
      (source.normal.y * (1.0 - spread * 0.45) +
        (this.tmpTangent.y * Math.cos(phi) + this.tmpBitangent.y * Math.sin(phi)) * spread) *
      speed;
    const vz =
      (source.normal.z * (1.0 - spread * 0.45) +
        (this.tmpTangent.z * Math.cos(phi) + this.tmpBitangent.z * Math.sin(phi)) * spread) *
      speed;

    this.sparkPositions[i3] = source.pos.x;
    this.sparkPositions[i3 + 1] = source.pos.y;
    this.sparkPositions[i3 + 2] = source.pos.z;

    this.sparkVelocities[i3] = vx;
    this.sparkVelocities[i3 + 1] = vy;
    this.sparkVelocities[i3 + 2] = vz;

    this.sparkColors[i3] = source.overload ? 1.0 : source.color[0];
    this.sparkColors[i3 + 1] = source.overload ? 0.55 : source.color[1];
    this.sparkColors[i3 + 2] = source.overload ? 0.18 : source.color[2];

    const life = 0.22 + Math.random() * 0.30;
    this.sparkMaxLives[idx] = life;
    this.sparkLives[idx] = 1.0;
  }

  public update(dt: number, elapsed: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    for (const slot of this.glintSlots) {
      if (slot.mesh.visible) {
        slot.mesh.material.uniforms.uTime.value = elapsed;
      }
    }
    for (const slot of this.burnSlots) {
      if (slot.mesh.visible) {
        slot.mesh.material.uniforms.uTime.value = elapsed;
      }
    }
    for (const slot of this.receiverSlots) {
      if (slot.mesh.visible) {
        slot.mesh.material.uniforms.uTime.value = elapsed;
      }
    }

    // Emit micro-sparks from active wall/overload impacts
    if (this.sparkSources.length > 0) {
      this.sparkSpawnAccum += safeDt * (28 * this.sparkSources.length);
      const toSpawn = Math.min(Math.floor(this.sparkSpawnAccum), 8);
      if (toSpawn > 0) {
        this.sparkSpawnAccum -= toSpawn;
        for (let s = 0; s < toSpawn; s++) {
          const src = this.sparkSources[s % this.sparkSources.length];
          this.spawnSpark(src);
        }
      }
    }

    // Integrate active ballistic sparks
    let anySparkUpdated = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.sparkLives[i] > 0) {
        anySparkUpdated = true;
        const maxLife = this.sparkMaxLives[i] || 0.3;
        this.sparkLives[i] = Math.max(0, this.sparkLives[i] - safeDt / maxLife);

        const i3 = i * 3;
        this.sparkVelocities[i3 + 1] -= 4.5 * safeDt; // gravity
        this.sparkPositions[i3] += this.sparkVelocities[i3] * safeDt;
        this.sparkPositions[i3 + 1] += this.sparkVelocities[i3 + 1] * safeDt;
        this.sparkPositions[i3 + 2] += this.sparkVelocities[i3 + 2] * safeDt;
      }
    }

    if (anySparkUpdated) {
      (this.sparkGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.sparkGeom.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.sparkGeom.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public setQuality(profile: QualityProfileConfig): void {
    this.maxImpactLights = Math.min(profile.maxImpactLights, MAX_LIGHT_POOL);
    // Re-sync lights immediately against current impact list
    this.syncImpacts(this.lastImpacts);
  }

  public dispose(): void {
    for (const slot of this.glintSlots) {
      slot.mesh.material.dispose();
      this.group.remove(slot.mesh);
    }
    this.glintSlots.length = 0;

    for (const slot of this.burnSlots) {
      slot.mesh.material.dispose();
      this.group.remove(slot.mesh);
    }
    this.burnSlots.length = 0;

    for (const slot of this.receiverSlots) {
      slot.mesh.material.dispose();
      this.group.remove(slot.mesh);
    }
    this.receiverSlots.length = 0;

    for (const light of this.lightPool) {
      this.group.remove(light);
    }
    this.lightPool.length = 0;

    this.unitQuadGeom.dispose();
    this.sparkGeom.dispose();
    this.sparkMat.dispose();
    this.group.remove(this.sparkPoints);
  }
}

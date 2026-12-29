import * as THREE from 'three';
import type { ARTelemetryPrimitive } from '../../core/types/physics-contract';

/**
 * Pass 5: Q8B AR 战术全息解码目镜层（在 Tone Mapping 之后独立渲染，保证工业细虚线与等宽数字锐利无 Bloom 模糊）
 */
export class ArAnalyzerLayer {
  readonly scene = new THREE.Scene();
  private readonly telemetryGroup = new THREE.Group();
  private readonly hintL3Group = new THREE.Group();
  private readonly sweepMesh: THREE.Mesh;
  private readonly sweepMat: THREE.ShaderMaterial;
  private enabled = false;
  private sweepProgress = 1.0;
  private hintL3Remaining = 0;

  constructor() {
    this.scene.name = 'PASS5_AR_ANALYZER';
    this.scene.add(this.telemetryGroup);
    this.scene.add(this.hintL3Group);
    this.telemetryGroup.visible = false;
    this.hintL3Group.visible = false;

    // 0.35s 蓝青激光测距扫屏波（空间内环扫平面）
    const sweepGeom = new THREE.PlaneGeometry(18, 14);
    sweepGeom.rotateX(-Math.PI / 2);
    this.sweepMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 1.0 },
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
        uniform float uProgress;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float dist = abs(vUv.y - uProgress);
          float band = smoothstep(0.08, 0.0, dist);
          float grid = step(0.95, fract(vUv.x * 24.0)) + step(0.95, fract(vUv.y * 18.0));
          float alpha = band * (0.45 + 0.35 * min(1.0, grid)) * (1.0 - smoothstep(0.88, 1.0, uProgress));
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    this.sweepMesh = new THREE.Mesh(sweepGeom, this.sweepMat);
    this.sweepMesh.position.set(0, 1.36, 0);
    this.sweepMesh.visible = false;
    this.scene.add(this.sweepMesh);
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.telemetryGroup.visible = enabled;
    if (enabled) {
      this.sweepProgress = 0;
      this.sweepMesh.visible = true;
    } else {
      this.sweepMesh.visible = false;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * 同步纯物理内核输出的 ARTelemetryPrimitive[]
   */
  syncTelemetry(primitives: ARTelemetryPrimitive[]): void {
    this.clearGroup(this.telemetryGroup);

    for (const p of primitives) {
      if (p.kind === 'normal_axis') {
        const origin = new THREE.Vector3(...p.origin);
        const dir = new THREE.Vector3(...p.dir).normalize();
        const a = origin.clone().addScaledVector(dir, -0.65);
        const b = origin.clone().addScaledVector(dir, 1.15);
        const geom = new THREE.BufferGeometry().setFromPoints([a, b]);
        const mat = new THREE.LineDashedMaterial({
          color: 0x38bdf8,
          dashSize: 0.09,
          gapSize: 0.05,
          transparent: true,
          opacity: 0.92,
        });
        const line = new THREE.Line(geom, mat);
        line.computeLineDistances();
        this.telemetryGroup.add(line);

        const labelPos = origin.clone().addScaledVector(dir, 1.28);
        labelPos.y += 0.08;
        this.telemetryGroup.add(this.createTextSprite(p.label, labelPos, '#38bdf8', 0.42));
      } else if (p.kind === 'angle_arc') {
        const center = new THREE.Vector3(...p.center);
        const nDir = new THREE.Vector3(...p.normalDir).normalize();
        const rDir = new THREE.Vector3(...p.rayDir).normalize();
        const radius = 0.56;
        const steps = 18;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const v = new THREE.Vector3().lerpVectors(nDir, rDir, t).normalize().multiplyScalar(radius);
          pts.push(center.clone().add(v));
        }
        const arcGeom = new THREE.BufferGeometry().setFromPoints(pts);
        const arcMat = new THREE.LineBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0.9,
        });
        this.telemetryGroup.add(new THREE.Line(arcGeom, arcMat));

        const midDir = new THREE.Vector3().addVectors(nDir, rDir).normalize();
        const labelPos = center.clone().addScaledVector(midDir, radius + 0.24);
        labelPos.y += 0.14;
        this.telemetryGroup.add(
          this.createTextSprite(`${p.tag}=${p.deg.toFixed(1)}°`, labelPos, '#e0f2fe', 0.56)
        );
      } else if (p.kind === 'hazard_sector') {
        const center = new THREE.Vector3(...p.center);
        const pts: THREE.Vector3[] = [];
        const segs = 40;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          pts.push(
            new THREE.Vector3(
              center.x + Math.cos(a) * (p.radius + 0.14),
              center.y + 0.04,
              center.z + Math.sin(a) * (p.radius + 0.14)
            )
          );
        }
        const geom = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineDashedMaterial({
          color: 0xf59e0b,
          dashSize: 0.08,
          gapSize: 0.05,
        });
        const ring = new THREE.Line(geom, mat);
        ring.computeLineDistances();
        this.telemetryGroup.add(ring);

        const labelPos = center.clone().add(new THREE.Vector3(0, 0.52, 0));
        this.telemetryGroup.add(this.createTextSprite(p.label, labelPos, '#fbbf24', 0.88));
      } else if (p.kind === 'target_badge') {
        const pos = new THREE.Vector3(...p.pos);
        const hex = '#' + p.colorHex.toString(16).padStart(6, '0');
        const labelPos = pos.clone().add(new THREE.Vector3(0, 0.68, 0));
        this.telemetryGroup.add(this.createTextSprite(p.label, labelPos, hex, 0.96));

        const ringGeom = new THREE.RingGeometry(0.18, 0.23, 28);
        ringGeom.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: p.colorHex,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(ringGeom, ringMat);
        ring.position.set(pos.x, pos.y + 0.03, pos.z);
        this.telemetryGroup.add(ring);
      } else if (p.kind === 'lidar_virtual_point') {
        const pos = new THREE.Vector3(...p.pos);
        const floorPos = new THREE.Vector3(pos.x, 0.04, pos.z);
        const dropGeom = new THREE.BufferGeometry().setFromPoints([floorPos, pos]);
        const dropMat = new THREE.LineDashedMaterial({
          color: 0x38bdf8,
          dashSize: 0.08,
          gapSize: 0.06,
          transparent: true,
          opacity: 0.85,
        });
        const dropLine = new THREE.Line(dropGeom, dropMat);
        dropLine.computeLineDistances();
        this.telemetryGroup.add(dropLine);

        const diamondGeom = new THREE.RingGeometry(0.13, 0.19, 4);
        diamondGeom.rotateX(-Math.PI / 2);
        const diamondMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
        });
        const diamond = new THREE.Mesh(diamondGeom, diamondMat);
        diamond.position.set(pos.x, 0.045, pos.z);
        this.telemetryGroup.add(diamond);

        const labelPos = pos.clone().add(new THREE.Vector3(0, 0.48, 0));
        this.telemetryGroup.add(this.createTextSprite(p.label, labelPos, '#7dd3fc', 1.05));
      }
    }
  }

  /**
   * 提示 L3：在指定位置投射 3 秒极简工业全息光路角关系示意图（绝不直接代转答案）
   */
  showHintL3Principle(
    worldPos: THREE.Vector3,
    mode:
      | 'reflection'
      | 'dispersion'
      | 'pinhole'
      | 'mirror_symmetry'
      | 'splitter'
      | 'refract_tir'
      | 'lens_rail',
  ): void {
    this.clearGroup(this.hintL3Group);
    const label =
      mode === 'reflection'
        ? 'LAW: r = i  |  Δθ_beam = 2 × Δφ_mirror'
        : mode === 'dispersion'
          ? 'DISPERSION: n_R(1.62) < n_G(1.66) < n_B(1.72)  |  同色滤片透过'
          : mode === 'pinhole'
            ? 'PINHOLE: 倒立实像 180°  |  m = v / u  |  圆孔与三角小孔均清晰'
            : mode === 'splitter'
              ? 'SPLITTER: 50% 透射直行 + 50% 反射 (r=i)  |  额定 3 件双路同步并网'
              : mode === 'refract_tir'
                ? 'SNELL & TIR: n1·sinθ1 = n2·sinθ2  |  石英全反射 θ_i > θ_c (40.49°)'
                : mode === 'lens_rail'
                  ? 'THIN LENS: 凹扩束 + 凸准直  |  1/u + 1/v = 1/f (f=0.80m)  |  u>2F 缩聚 4×'
                  : "PLANE MIRROR: x' = x, z' = -z  |  虚像不可被光屏承接 (0.0 mW)";
    const pos = worldPos.clone().add(new THREE.Vector3(0, 1.05, 0));
    this.hintL3Group.add(this.createTextSprite(label, pos, '#38bdf8', 1.55));
    this.hintL3Group.visible = true;
    this.hintL3Remaining = 3.6;
  }

  update(dt: number): void {
    if (this.sweepMesh.visible) {
      this.sweepProgress += dt / 0.35;
      this.sweepMat.uniforms.uProgress.value = Math.min(1.0, this.sweepProgress);
      if (this.sweepProgress >= 1.0) {
        this.sweepMesh.visible = false;
      }
    }
    if (this.hintL3Remaining > 0) {
      this.hintL3Remaining -= dt;
      if (this.hintL3Remaining <= 0) {
        this.hintL3Group.visible = false;
      }
    }
  }

  private createTextSprite(text: string, pos: THREE.Vector3, color: string, scaleWidth: number): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(6, 14, 26, 0.82)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(8, 12, 496, 72, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 30px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 49);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(scaleWidth * 1.4, scaleWidth * 0.27, 1);
    return sprite;
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
        const m = child.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      } else if (child instanceof THREE.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      }
    }
  }

  dispose(): void {
    this.clearGroup(this.telemetryGroup);
    this.clearGroup(this.hintL3Group);
    this.sweepMesh.geometry.dispose();
    this.sweepMat.dispose();
  }
}

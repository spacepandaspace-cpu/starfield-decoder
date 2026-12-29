import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type CameraMode = 'panoramic' | 'macro';

interface BezierTransition {
  active: boolean;
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  ctrlPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  onComplete?: () => void;
}

/**
 * Q24A 双模态相机状态机：
 * - 模态 A（Panoramic Orbit）：360° 水平环绕、俯仰 26°–68°、视距 6.5–16.0m、平移钳制 X∈[-3.5,3.5], Z∈[-2.8,2.8]
 * - 模态 B（Macro Focus）：0.45s 二次贝塞尔平滑推镜 + “三七偏置同框构图法”（左下黄铜表盘 + 右上直望下游光路）
 */
export class DualCameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private mode: CameraMode = 'panoramic';
  private focusedDeviceId: string | null = null;
  private savedPanPos = new THREE.Vector3();
  private savedPanTarget = new THREE.Vector3(0, 1.2, 0);
  private constraintMode: 'standard' | 'mirror_wall_front' = 'standard';

  private transition: BezierTransition = {
    active: false,
    elapsed: 0,
    duration: 0.45,
    startPos: new THREE.Vector3(),
    ctrlPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    endTarget: new THREE.Vector3(),
  };

  constructor(canvas: HTMLCanvasElement, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 320);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.78;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.7;

    this.applyPanoramicBounds();
    this.setDefaultEntryPose();
  }

  setChamberConstraintMode(mode: 'standard' | 'mirror_wall_front'): void {
    this.constraintMode = mode;
    if (mode === 'mirror_wall_front') {
      const target = new THREE.Vector3(0, 1.32, 0.25);
      this.camera.position.set(-2.35, 3.65, 5.85);
      this.controls.target.copy(target);
      this.controls.update();
      this.savedPanPos.copy(this.camera.position);
      this.savedPanTarget.copy(target);
    } else {
      this.setDefaultEntryPose();
    }
  }

  /**
   * 计算标准蓝图入场机位（不改变当前相机姿态，供开篇动画 Shot-04 末尾 2.0s 三次贝塞尔零跳变收敛查询）
   */
  getDefaultEntryPose(): { position: THREE.Vector3; target: THREE.Vector3 } {
    const target = new THREE.Vector3(0, 1.2, 0);
    const az = THREE.MathUtils.degToRad(215);
    const el = THREE.MathUtils.degToRad(42);
    const dist = 12.8;
    const horiz = dist * Math.cos(el);
    const pos = new THREE.Vector3(
      THREE.MathUtils.clamp(target.x + horiz * Math.cos(az), -16.5, 11.2),
      THREE.MathUtils.clamp(target.y + dist * Math.sin(el), 1.6, 10.4),
      THREE.MathUtils.clamp(target.z - horiz * Math.sin(az), -11.2, 16.5),
    );
    return { position: pos, target };
  }

  /**
   * 过场动画交接瞬间零跳变同步内部全景锚点与 OrbitControls 状态
   */
  snapToPose(position: THREE.Vector3, target: THREE.Vector3): void {
    this.transition.active = false;
    this.mode = 'panoramic';
    this.focusedDeviceId = null;
    this.applyPanoramicBounds();
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.camera.lookAt(target);
    this.controls.update();
    this.savedPanPos.copy(position);
    this.savedPanTarget.copy(target);
  }

  /**
   * 蓝图入场机位（宽阔大厅全局俯斜视）：锚点 (0, 1.2, 0)，方位角 215°，俯仰 42°，视距 12.8m
   */
  setDefaultEntryPose(): void {
    const { position, target } = this.getDefaultEntryPose();
    this.camera.position.copy(position);
    this.clampCameraInsideChamber();
    this.controls.target.copy(target);
    this.controls.update();
    this.savedPanPos.copy(this.camera.position);
    this.savedPanTarget.copy(target);
  }

  /**
   * 休眠唤醒开场平滑滑入（从宽阔云海露台侧滑入全局视角）
   */
  playOpeningGlide(): void {
    const endPos = this.camera.position.clone();
    const endTarget = this.controls.target.clone();
    const startPos = new THREE.Vector3(-9.5, 8.2, 9.2);
    this.camera.position.copy(startPos);
    this.controls.target.set(0, 1.4, 0.4);
    this.controls.update();
    this.startBezier(startPos, endPos, new THREE.Vector3(0, 1.4, 0.4), endTarget, 3.0);
  }

  cancelTransition(): void {
    this.transition.active = false;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  getFocusedDeviceId(): string | null {
    return this.focusedDeviceId;
  }

  getFocusPoint(): THREE.Vector3 {
    return this.controls.target;
  }

  /**
   * 检查微距态相机是否已到达最远边界 maxDistance（供触控板捏合/滚轮二次拉远退回全景使用）
   */
  isAtMacroMaxDistance(tolerance = 0.15): boolean {
    if (this.mode !== 'macro' || this.transition.active) return false;
    const dist = this.camera.position.distanceTo(this.controls.target);
    return dist >= this.controls.maxDistance - tolerance;
  }

  /**
   * 切入模态 B（微距特写）并应用“三七偏置同框构图法”
   */
  enterMacroFocus(deviceId: string, devicePos: THREE.Vector3): void {
    if (this.mode === 'panoramic') {
      this.savedPanPos.copy(this.camera.position);
      this.savedPanTarget.copy(this.controls.target);
    }

    this.mode = 'macro';
    this.focusedDeviceId = deviceId;

    // 针对 OPT-03 三台转台定制“拉远 3.4–3.7m + 下移瞄准高度 (y≈0.75m)”构图：
    // 确保底座黄铜游标环 (y=0.14m) 完整露出于底栏上方 + 完整镜框 + 下游光学走廊三者同框无裁切
    let camOffset = new THREE.Vector3(-2.25, 1.58, 2.25);
    let targetOffset = new THREE.Vector3(0.32, -0.60, -0.42);

    if (deviceId === 'MIR-01') {
      camOffset = new THREE.Vector3(-1.95, 1.58, 2.65);
      targetOffset = new THREE.Vector3(0.20, -0.60, -0.58);
    } else if (deviceId === 'MIR-02') {
      camOffset = new THREE.Vector3(-2.52, 1.62, 1.96);
      targetOffset = new THREE.Vector3(0.70, -0.60, 0.04);
    } else if (deviceId === 'MIR-03') {
      camOffset = new THREE.Vector3(-2.22, 1.60, 2.22);
      targetOffset = new THREE.Vector3(0.54, -0.60, -0.48);
    }

    const endPos = devicePos.clone().add(camOffset);
    const endTarget = devicePos.clone().add(targetOffset);

    this.controls.enablePan = false;
    this.controls.minDistance = 1.8;
    this.controls.maxDistance = 5.2;
    this.controls.minPolarAngle = THREE.MathUtils.degToRad(24);
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(72);

    this.startBezier(this.camera.position.clone(), endPos, this.controls.target.clone(), endTarget, 0.85);
  }

  /**
   * 0.70s 平滑退回模态 A（舱室全景环绕态）
   */
  exitMacroFocus(): void {
    if (this.mode === 'panoramic') return;
    this.mode = 'panoramic';
    this.focusedDeviceId = null;
    this.applyPanoramicBounds();
    this.startBezier(
      this.camera.position.clone(),
      this.savedPanPos.clone(),
      this.controls.target.clone(),
      this.savedPanTarget.clone(),
      0.70
    );
  }

  setOrbitEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private applyPanoramicBounds(): void {
    this.controls.enablePan = true;
    this.controls.minDistance = 5.0;
    this.controls.maxDistance = 17.5;
    // PolarAngle = 90° - Elevation: Elevation [18°, 74°] => Polar [16°, 72°]，支持高俯视全局
    this.controls.minPolarAngle = THREE.MathUtils.degToRad(16);
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(72);
  }

  /**
   * 放大后的大厅安全包围盒：
   * - 有实体石墙的两侧（东 +X、北 -Z）及天花板（+Y）保留 ≥ 0.8m 边距，严禁穿墙
   * - 面向平流层云海的开放露台两侧（西 -X、南 +Z）允许自由拉远俯瞰全局全貌
   */
  private clampCameraInsideChamber(): void {
    if (this.constraintMode === 'mirror_wall_front') {
      // OPT-04 防窥约束：限制相机位于镜前 z >= 0.85m 观察侧，必须透过 z=0 巨型平面观察窗测绘镜中虚像
      this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, -4.6, 4.6);
      this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 1.45, 7.8);
      this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z, 0.88, 12.5);
      return;
    }
    this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, -16.5, 11.2);
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 1.6, 10.4);
    this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z, -11.2, 16.5);
  }

  private startBezier(
    startPos: THREE.Vector3,
    endPos: THREE.Vector3,
    startTarget: THREE.Vector3,
    endTarget: THREE.Vector3,
    duration: number
  ): void {
    const mid = new THREE.Vector3().addVectors(startPos, endPos).multiplyScalar(0.5);
    mid.y += 0.65;
    this.transition = {
      active: true,
      elapsed: 0,
      duration,
      startPos,
      ctrlPos: mid,
      endPos,
      startTarget,
      endTarget,
    };
  }

  update(dt: number): void {
    if (this.transition.active) {
      this.transition.elapsed += dt;
      const rawT = Math.min(1, this.transition.elapsed / this.transition.duration);
      // EaseOutCubic
      const t = 1 - Math.pow(1 - rawT, 3);
      const omt = 1 - t;

      // Quadratic Bezier
      this.camera.position.set(
        omt * omt * this.transition.startPos.x + 2 * omt * t * this.transition.ctrlPos.x + t * t * this.transition.endPos.x,
        omt * omt * this.transition.startPos.y + 2 * omt * t * this.transition.ctrlPos.y + t * t * this.transition.endPos.y,
        omt * omt * this.transition.startPos.z + 2 * omt * t * this.transition.ctrlPos.z + t * t * this.transition.endPos.z
      );
      this.controls.target.lerpVectors(this.transition.startTarget, this.transition.endTarget, t);
      this.camera.lookAt(this.controls.target);

      if (rawT >= 1) {
        this.transition.active = false;
        this.transition.onComplete?.();
      }
      return;
    }

    this.controls.update();

    // 全景态柔性平移焦点包络 + 相机室内硬包围盒钳制，确保任意旋转/缩放都永远在室内
    if (this.mode === 'panoramic') {
      this.controls.target.x = THREE.MathUtils.clamp(this.controls.target.x, -3.2, 3.2);
      this.controls.target.z = THREE.MathUtils.clamp(this.controls.target.z, -2.5, 2.5);
      this.controls.target.y = THREE.MathUtils.clamp(this.controls.target.y, 0.7, 2.0);
      this.clampCameraInsideChamber();
      this.camera.lookAt(this.controls.target);
    }
  }

  dispose(): void {
    this.controls.dispose();
  }
}

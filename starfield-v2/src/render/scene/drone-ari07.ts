import * as THREE from 'three';
import type { V2AssetLoader } from '../assets/asset-loader';

/**
 * L4 伴飞球形工程无人机 ARI-07（支持 OPT-01 休眠充电锚座待机 → 接通唤醒起飞旋转演出）
 */
export class DroneAri07 {
  readonly group = new THREE.Group();
  readonly cradleGroup = new THREE.Group();
  private droneModel: THREE.Object3D | null = null;
  private opticEyeMat: THREE.MeshStandardMaterial | null = null;
  private scanCone: THREE.Mesh;
  private scanConeMat: THREE.MeshBasicMaterial;
  private targetPos = new THREE.Vector3(-2.6, 2.35, 1.4);
  private lookAtPos = new THREE.Vector3(-1.8, 1.35, 2.5);
  private coneIntensity = 0;
  private coneTarget = 0;
  private coldGasPuffs: THREE.Points;
  private puffPositions: Float32Array;
  private puffPhases: Float32Array;
  private dormant = false;
  private wakeSpinProgress = 1.0;

  constructor() {
    this.group.name = 'L4_DRONE_ARI07';
    this.group.position.copy(this.targetPos);

    // L1 观测焦点扫描锥
    const coneGeom = new THREE.ConeGeometry(0.65, 1.6, 24, 1, true);
    coneGeom.translate(0, -0.8, 0);
    this.scanConeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.scanCone = new THREE.Mesh(coneGeom, this.scanConeMat);
    this.scanCone.visible = false;
    this.group.add(this.scanCone);

    // 两侧微型冷气姿态喷口粒子
    const puffCount = 24;
    this.puffPositions = new Float32Array(puffCount * 3);
    this.puffPhases = new Float32Array(puffCount);
    for (let i = 0; i < puffCount; i++) {
      this.puffPhases[i] = Math.random();
    }
    const puffGeom = new THREE.BufferGeometry();
    puffGeom.setAttribute('position', new THREE.BufferAttribute(this.puffPositions, 3));
    const puffMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 0.045,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coldGasPuffs = new THREE.Points(puffGeom, puffMat);
    this.group.add(this.coldGasPuffs);

    // OPT-01 休眠充电锚座
    this.cradleGroup.name = 'ARI07_CHARGING_CRADLE';
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.32 });
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xd4a259,
      metalness: 0.85,
      roughness: 0.25,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.35,
    });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.36, 18), baseMat);
    ped.position.y = 0.18;
    ped.castShadow = true;
    const dockRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 12, 28), ringMat);
    dockRing.rotation.x = Math.PI / 2;
    dockRing.position.y = 0.37;
    this.cradleGroup.add(ped, dockRing);
    this.cradleGroup.position.set(-2.8, 0, -2.1);
    this.cradleGroup.visible = false;
  }

  async init(loader: V2AssetLoader): Promise<void> {
    const gltf = await loader.loadModel('L5_hunyuan_ari07_drone.glb');
    this.droneModel = gltf.scene.clone(true);
    this.droneModel.scale.setScalar(0.82);
    this.droneModel.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.name === 'OPTIC_SURFACE') {
        this.opticEyeMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          metalness: 0.4,
          roughness: 0.15,
          emissive: new THREE.Color(0x38bdf8),
          emissiveIntensity: 1.8,
        });
        obj.material = this.opticEyeMat;
      }
    });
    this.group.add(this.droneModel);
  }

  /**
   * 切换 OPT-01 首关休眠待机态 vs 常规伴飞巡航态
   */
  setDormantMode(dormant: boolean, snapImmediately = true): void {
    this.dormant = dormant;
    this.cradleGroup.visible = dormant;
    this.coldGasPuffs.visible = !dormant;
    if (dormant) {
      this.targetPos.set(-2.8, 0.56, -2.1);
      this.lookAtPos.set(-1.5, 0.9, 1.5);
      this.coneTarget = 0;
      if (snapImmediately) {
        this.group.position.copy(this.targetPos);
      }
    } else {
      this.targetPos.set(-2.4, 2.35, 1.2);
      this.lookAtPos.set(-1.5, 1.35, 0.0);
    }
  }

  /**
   * OPT-01 光能接通瞬间：蓝宝石眼灯点亮青金光，冷气喷射浮空旋转一圈面向镜头
   */
  triggerWakeUp(cameraPos?: THREE.Vector3): void {
    this.dormant = false;
    this.cradleGroup.visible = true; // 保留底座在地面作为场景锚点
    this.coldGasPuffs.visible = true;
    this.wakeSpinProgress = 0;
    this.targetPos.set(-2.1, 2.15, -0.6);
    if (cameraPos) {
      this.lookAtPos.copy(cameraPos);
    } else {
      this.lookAtPos.set(-3.5, 2.2, 3.5);
    }
  }

  flyToTarget(hoverPos: THREE.Vector3, lookPos: THREE.Vector3, showScanCone = false): void {
    if (this.dormant) return;
    this.targetPos.copy(hoverPos);
    this.lookAtPos.copy(lookPos);
    this.coneTarget = showScanCone ? 0.24 : 0;
  }

  clearScanCone(): void {
    this.coneTarget = 0;
  }

  update(dt: number, elapsed: number): void {
    if (this.opticEyeMat) {
      if (this.dormant) {
        // 休眠低功耗琥珀呼吸微光
        const slow = 0.5 + 0.5 * Math.sin(elapsed * 2.2);
        this.opticEyeMat.color.setHex(0xf59e0b);
        this.opticEyeMat.emissive.setHex(0xd97706);
        this.opticEyeMat.emissiveIntensity = 0.2 + 0.35 * slow;
      } else {
        this.opticEyeMat.color.setHex(0x7dd3fc);
        this.opticEyeMat.emissive.setHex(0x38bdf8);
        this.opticEyeMat.emissiveIntensity = 1.9 + 0.35 * Math.sin(elapsed * 4.5);
      }
    }

    const bobAmp = this.dormant ? 0.004 : 0.08;
    const driftAmp = this.dormant ? 0.0 : 0.06;
    const bobY = Math.sin(elapsed * 2.1) * bobAmp;
    const desiredX = this.targetPos.x + Math.cos(elapsed * 0.9) * driftAmp;
    const desiredY = this.targetPos.y + bobY;
    const desiredZ = this.targetPos.z + Math.sin(elapsed * 0.7) * driftAmp;

    const lerp = Math.min(1, dt * 3.2);
    this.group.position.x += (desiredX - this.group.position.x) * lerp;
    this.group.position.y += (desiredY - this.group.position.y) * lerp;
    this.group.position.z += (desiredZ - this.group.position.z) * lerp;

    if (this.droneModel) {
      this.droneModel.lookAt(this.lookAtPos);
      if (this.wakeSpinProgress < 1.0) {
        this.wakeSpinProgress = Math.min(1.0, this.wakeSpinProgress + dt * 1.15);
        const ease = 1 - Math.pow(1 - this.wakeSpinProgress, 3);
        this.droneModel.rotateY(ease * Math.PI * 2);
      }
    }

    this.coneIntensity += (this.coneTarget - this.coneIntensity) * Math.min(1, dt * 4.0);
    this.scanConeMat.opacity = this.coneIntensity * (0.85 + 0.15 * Math.sin(elapsed * 6.0));
    this.scanCone.visible = this.coneIntensity > 0.005;

    if (!this.dormant) {
      const posAttr = this.coldGasPuffs.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.puffPhases.length; i++) {
        this.puffPhases[i] = (this.puffPhases[i] + dt * 0.9) % 1.0;
        const p = this.puffPhases[i];
        const side = i % 2 === 0 ? 1 : -1;
        this.puffPositions[i * 3] = side * (0.18 + p * 0.22);
        this.puffPositions[i * 3 + 1] = -0.05 - p * 0.16;
        this.puffPositions[i * 3 + 2] = Math.sin(i * 1.7 + elapsed) * 0.04 * p;
      }
      posAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.scanCone.geometry.dispose();
    this.scanConeMat.dispose();
    this.coldGasPuffs.geometry.dispose();
    (this.coldGasPuffs.material as THREE.Material).dispose();
    this.cradleGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const m = obj.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}

import * as THREE from 'three';
import type { OpticsChamberConfig } from '../../core/types/level-schema';
import type {
  ChamberInputSnapshot,
  OpticsFieldPayload,
  PhysicsSolveResult,
  WavelengthKey,
} from '../../core/types/physics-contract';
import type { V2AssetLoader } from '../assets/asset-loader';
import type { MirrorReflectorPool } from '../optics-fx/mirror-reflector-pool';

export type MirrorHitPart = 'vernier' | 'frame';

export interface MirrorRigHandle {
  id: string;
  kind: 'mirror' | 'prism' | 'splitter';
  wrapDeg: number;
  stepDeg: number;
  mountable?: boolean;
  mountedSocketId?: string | null;
  root: THREE.Group;
  vernierHitTarget: THREE.Mesh;
  frameHitTarget: THREE.Mesh;
  vernierRing: THREE.Mesh;
  guideHaloMesh?: THREE.Mesh | null;
  baseVernier: THREE.Object3D | null;
  gearSun: THREE.Object3D | null;
  gearPlanet1: THREE.Object3D | null;
  gearPlanet2: THREE.Object3D | null;
  ratchetPawl: THREE.Object3D | null;
  mirrorPivot: THREE.Object3D | null;
  waveguideRing: THREE.Object3D | null;
  opticSurface: THREE.Object3D | null;
  waveguideMat: THREE.MeshStandardMaterial | null;
  worldPos: THREE.Vector3;
  targetDeg: number;
  currentDeg: number;
  pawlKick: number;
  energized: number;
  focused: boolean;
  hoveredPart: MirrorHitPart | null;
  activeDragging: boolean;
}

interface FilterGateVisual {
  id: string;
  glassMat: THREE.MeshPhysicalMaterial;
  badgeCanvas: HTMLCanvasElement;
  badgeTex: THREE.CanvasTexture;
  blockRingMat: THREE.MeshBasicMaterial;
  lastMode: string;
  lastBlocked: boolean;
}

interface PinholeRigVisual {
  sourcePivot: THREE.Group;
  apertureWheel: THREE.Object3D;
  apertureBadgeCanvas: HTMLCanvasElement;
  apertureBadgeTex: THREE.CanvasTexture;
  screenGroup: THREE.Group;
  screenCanvas: HTMLCanvasElement;
  screenTex: THREE.CanvasTexture;
  frustumFront: THREE.Mesh;
  frustumBack: THREE.Mesh;
  targetSourceDeg: number;
  currentSourceDeg: number;
  targetWheelDeg: number;
  currentWheelDeg: number;
  targetScreenX: number;
  currentScreenX: number;
  lastRenderKey: string;
}

interface MirrorWallVisual {
  beaconMeshes: Map<string, { root: THREE.Group; targetPos: THREE.Vector3; ringMat: THREE.MeshStandardMaterial }>;
  calStakeGroup: THREE.Group;
  calStakeTargetPos: THREE.Vector3;
  calStakeVisible: boolean;
  slotMats: THREE.MeshStandardMaterial[];
  selectionRing: THREE.Mesh;
  rearScreenGroup: THREE.Group;
  rearScreenTargetY: number;
  selectedPieceId: string;
}

interface Q6bSocketVisual {
  id: string;
  pos: THREE.Vector3;
  ringMat: THREE.MeshStandardMaterial;
  badgeCanvas: HTMLCanvasElement;
  badgeTex: THREE.CanvasTexture;
  lastOccupantKey: string;
}

interface RefractTankVisual {
  tankId: string;
  fluidMesh: THREE.Mesh;
  meniscusMesh: THREE.Mesh;
  valveWheel: THREE.Object3D;
  valveBadgeCanvas: HTMLCanvasElement;
  valveBadgeTex: THREE.CanvasTexture;
  quartzMat: THREE.MeshPhysicalMaterial;
  bevelGlowMat: THREE.MeshBasicMaterial;
  quartzBadgeCanvas: HTMLCanvasElement;
  quartzBadgeTex: THREE.CanvasTexture;
  targetFluidTopY: number;
  currentFluidTopY: number;
  targetValveRad: number;
  currentValveRad: number;
  lastRenderKey: string;
}

interface LensSlotVisual {
  slotId: string;
  emptyRing: THREE.Object3D;
  concaveCarriage: THREE.Object3D;
  convexCarriage: THREE.Object3D;
  badgeCanvas: HTMLCanvasElement;
  badgeTex: THREE.CanvasTexture;
  lastMode: string;
}

interface LensRailVisual {
  slot1: LensSlotVisual;
  slot2: LensSlotVisual;
  absorberRingMat: THREE.MeshStandardMaterial;
  focusGroup: THREE.Group;
  focusBadgeCanvas: HTMLCanvasElement;
  focusBadgeTex: THREE.CanvasTexture;
  targetGroup: THREE.Group;
  targetCanvas: HTMLCanvasElement;
  targetTex: THREE.CanvasTexture;
  leverPivot: THREE.Group;
  leverBadgeCanvas: HTMLCanvasElement;
  leverBadgeTex: THREE.CanvasTexture;
  leverArcLight: THREE.PointLight;
  fusionBeamMesh: THREE.Mesh;
  targetFocusX: number;
  currentFocusX: number;
  targetScreenX: number;
  currentScreenX: number;
  leverTargetDeg: number;
  leverCurrentDeg: number;
  leverMisfireTimer: number;
  ignitionLocked: boolean;
  lastRenderKey: string;
}

function wavelengthHex(wl: WavelengthKey): number {
  if (wl === 'R') return 0xef4444;
  if (wl === 'G') return 0x22c55e;
  if (wl === 'B') return 0x3b82f6;
  return 0xf59e0b;
}

/**
 * L3 S 级可拆解精密科学仪器绑定与多关专关机构总成驱动器（覆盖 OPT-01 / 02 / 03 / 04 / 07）
 */
export class DeviceRigManager {
  readonly group = new THREE.Group();
  readonly mirrors = new Map<string, MirrorRigHandle>();
  readonly interactiveMeshes: THREE.Object3D[] = [];
  readonly customInteractiveMeshes: THREE.Object3D[] = [];

  private config: OpticsChamberConfig | null = null;
  private reflectorPool: MirrorReflectorPool | null = null;

  private emitterShutter: THREE.Mesh | null = null;
  private emitterGlowMat: THREE.MeshStandardMaterial | null = null;
  private prismGlowMat: THREE.MeshPhysicalMaterial | null = null;
  private overloadLight: THREE.PointLight | null = null;
  private overloadMat: THREE.MeshStandardMaterial | null = null;

  private airlockRoot: THREE.Object3D | null = null;
  private airlockGearSun: THREE.Object3D | null = null;
  private airlockGearPlanet: THREE.Object3D | null = null;
  private readonly mainReceptorMats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly calReceptorMats = new Map<string, THREE.MeshStandardMaterial>();
  private receptorMatB: THREE.MeshStandardMaterial | null = null;
  private airlockOpenProgress = 0;
  private airlockTargetOpen = 0;

  private blackboxRoot: THREE.Object3D | null = null;
  private blackboxAnchor: { x: number; z: number } | null = null;
  private blackboxRiseProgress = 0;
  private blackboxTargetRise = 0;
  private overloadActive = false;
  private disposed = false;

  private readonly filterGates = new Map<string, FilterGateVisual>();
  private readonly q6bSockets = new Map<string, Q6bSocketVisual>();
  private q6bSelectedDeviceId = 'SPLIT-01';
  private refractTankVisual: RefractTankVisual | null = null;
  private lensRailVisual: LensRailVisual | null = null;
  private pinholeVisual: PinholeRigVisual | null = null;
  private mirrorWallVisual: MirrorWallVisual | null = null;
  private idleGuideActive = false;

  constructor() {
    this.group.name = 'L3_PRECISION_DEVICES';
  }

  async init(
    loader: V2AssetLoader,
    config: OpticsChamberConfig,
    reflectorPool?: MirrorReflectorPool,
    options?: { deferBlackBoxModel?: boolean },
  ): Promise<void> {
    this.config = config;
    this.reflectorPool = reflectorPool ?? null;
    this.disposed = false;

    const blackboxProto =
      options?.deferBlackBoxModel && !loader.isModelCached('L5_hunyuan_datacore_blackbox.glb')
        ? null
        : (await loader.loadModel('L5_hunyuan_datacore_blackbox.glb')).scene;

    // 分支 A：OPT-02 针孔星象仪专属导轨总成
    if (config.pinholeRig) {
      await this.initPinholeChamber(loader, config, blackboxProto);
      return;
    }

    // 分支 B：OPT-04 对称观测舱专属平面镜墙与 5×4 感应网格
    if (config.mirrorWallSymmetry) {
      await this.initMirrorWallChamber(loader, config, blackboxProto);
      return;
    }

    // 分支 D：OPT-08 赫利俄斯主焦室（凹凸透镜组合准直 + F/2F 成像轨 + Q7B 脉冲总闸）
    if (config.lensRail) {
      await this.initLensRailChamber(loader, config, blackboxProto);
      return;
    }

    // 分支 C：射线追迹族实验舱（OPT-01 / OPT-03 / OPT-05 / OPT-06 / OPT-07）
    const mirrorGltf = await loader.loadModel('L3_hunyuan_mirror_turntable.glb');
    const airlockGltf = await loader.loadModel('L3_hunyuan_airlock_stargate.glb');
    const prismGltf = config.prism ? await loader.loadModel('L3_hunyuan_prism_60.glb') : null;
    const splitterGltf =
      config.beamSplitters && config.beamSplitters.length > 0
        ? await loader.loadModel('L3_hunyuan_splitter_50.glb')
        : null;
    const refractTankGltf =
      (config.refractTanks && config.refractTanks.length > 0) ||
      (config.quartzGuides && config.quartzGuides.length > 0)
        ? await loader.loadModel('L3_hunyuan_refract_tank.glb')
        : null;
    const hazardGltf = config.overloads.length > 0 ? await loader.loadModel('L3_hunyuan_hazard_overload.glb') : null;

    // 1. 高能广谱白光发射器 EMIT-01（支持任意发射方位角 dirDeg）
    this.buildEmitter(config);

    // 1.5 OPT-05 Q6B 光学卡口基座（SOCK-A / B / C / D）与 50/50 半透半反分束器
    if (config.sockets && config.sockets.length > 0) {
      this.buildQ6bSockets(config);
    }
    if (splitterGltf && config.beamSplitters && config.beamSplitters.length > 0) {
      this.buildBeamSplitters(config, splitterGltf.scene);
    }

    // 2. 5° 步进棘轮反射转台（含 OPT-05 可自由装卸的 Q6B 器材舱转台）
    for (const mCfg of config.mirrors) {
      const initSocket = mCfg.mountable ? (mCfg.initSocketId ?? null) : undefined;
      const initPos =
        mCfg.mountable && initSocket
          ? (config.sockets?.find((s) => s.id === initSocket)?.pos ?? mCfg.pos)
          : mCfg.pos;
      const root = new THREE.Group();
      root.name = `RIG_${mCfg.id}`;
      root.position.set(initPos.x, 0, initPos.z);
      root.visible = mCfg.mountable ? Boolean(initSocket) : true;

      const model = mirrorGltf.scene.clone(true);
      const scaleY = config.opticPlaneY / 1.35;
      const scaleXZ = mCfg.halfWidth / 0.44;
      model.scale.set(scaleXZ, scaleY, scaleXZ);

      let waveguideMat: THREE.MeshStandardMaterial | null = null;
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.userData.mirrorId = mCfg.id;
          if (obj.name === 'BASE_VERNIER' || obj.name.startsWith('GEAR_') || obj.name === 'RATCHET_PAWL') {
            obj.userData.partType = 'vernier';
          } else {
            obj.userData.partType = 'frame';
          }
          if (obj.name === 'WAVEGUIDE_RING' && obj.material instanceof THREE.MeshStandardMaterial) {
            waveguideMat = obj.material.clone();
            waveguideMat.emissive = new THREE.Color(0x38bdf8);
            waveguideMat.emissiveIntensity = 0.08;
            obj.material = waveguideMat;
          } else if (obj.name === 'OPTIC_SURFACE') {
            obj.material = new THREE.MeshPhysicalMaterial({
              color: 0xf0f9ff,
              metalness: 0.92,
              roughness: 0.04,
              envMapIntensity: 1.8,
              emissive: new THREE.Color(0xbae6fd),
              emissiveIntensity: 0.12,
              clearcoat: 1.0,
              clearcoatRoughness: 0.03,
              reflectivity: 1.0,
            });
          }
        }
      });

      const rotatableRig = new THREE.Group();
      rotatableRig.name = `ROTATABLE_${mCfg.id}`;
      rotatableRig.add(model);

      // 底座正前方短指针刻度
      const ptrShape = new THREE.Shape();
      ptrShape.moveTo(0, -0.2);
      ptrShape.lineTo(-0.075, 0);
      ptrShape.lineTo(0.075, 0);
      ptrShape.closePath();
      const ptrGeom = new THREE.ExtrudeGeometry(ptrShape, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 1,
      });
      ptrGeom.rotateX(-Math.PI / 2);
      const ptrMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        metalness: 0.72,
        roughness: 0.22,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 0.75,
      });
      const frontPointer = new THREE.Mesh(ptrGeom, ptrMat);
      frontPointer.position.set(0, 0.165, 0.78 * scaleXZ);
      rotatableRig.add(frontPointer);
      root.add(rotatableRig);

      // Q25-1 3D 实体黄铜游标刻度外环
      const ringRadius = 0.92 * scaleXZ;
      const ringGeom = new THREE.TorusGeometry(ringRadius, 0.032, 14, 72);
      ringGeom.rotateX(Math.PI / 2);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xd4a259,
        metalness: 0.86,
        roughness: 0.24,
        emissive: new THREE.Color(0xd4a259),
        emissiveIntensity: 0.14,
      });
      const vernierRing = new THREE.Mesh(ringGeom, ringMat);
      vernierRing.name = `VERNIER_RING_${mCfg.id}`;
      vernierRing.position.set(0, 0.14, 0);
      vernierRing.userData.mirrorId = mCfg.id;
      vernierRing.userData.partType = 'vernier';
      vernierRing.userData.isVernierRing = true;
      root.add(vernierRing);

      // OPT-01 专属 6s 零文字呼吸引导光环
      let guideHaloMesh: THREE.Mesh | null = null;
      if (config.chamberId === 'OPT-01' && mCfg.id === 'MIR-01') {
        const haloGeom = new THREE.RingGeometry(ringRadius + 0.08, ringRadius + 0.24, 48);
        haloGeom.rotateX(-Math.PI / 2);
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        guideHaloMesh = new THREE.Mesh(haloGeom, haloMat);
        guideHaloMesh.position.set(0, 0.08, 0);
        guideHaloMesh.visible = false;
        root.add(guideHaloMesh);
      }

      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const vernierHitTarget = new THREE.Mesh(
        new THREE.CylinderGeometry(ringRadius + 0.16, ringRadius + 0.16, 0.56, 20),
        hitMat,
      );
      vernierHitTarget.position.set(0, 0.28, 0);
      vernierHitTarget.userData.mirrorId = mCfg.id;
      vernierHitTarget.userData.partType = 'vernier';
      vernierHitTarget.userData.isVernierRing = true;
      root.add(vernierHitTarget);

      const frameHitTarget = new THREE.Mesh(
        new THREE.CylinderGeometry(mCfg.halfWidth + 0.24, mCfg.halfWidth + 0.24, 1.34, 18),
        hitMat,
      );
      frameHitTarget.position.set(0, 1.25, 0);
      frameHitTarget.userData.mirrorId = mCfg.id;
      frameHitTarget.userData.partType = 'frame';
      root.add(frameHitTarget);

      this.interactiveMeshes.push(vernierRing, vernierHitTarget, frameHitTarget);

      const handle: MirrorRigHandle = {
        id: mCfg.id,
        kind: 'mirror',
        wrapDeg: 360,
        stepDeg: mCfg.stepDeg,
        mountable: Boolean(mCfg.mountable),
        mountedSocketId: initSocket ?? null,
        root,
        vernierHitTarget,
        frameHitTarget,
        vernierRing,
        guideHaloMesh,
        baseVernier: model.getObjectByName('BASE_VERNIER') ?? null,
        gearSun: model.getObjectByName('GEAR_SUN') ?? null,
        gearPlanet1: model.getObjectByName('GEAR_PLANET_1') ?? null,
        gearPlanet2: model.getObjectByName('GEAR_PLANET_2') ?? null,
        ratchetPawl: model.getObjectByName('RATCHET_PAWL') ?? null,
        mirrorPivot: rotatableRig,
        waveguideRing: model.getObjectByName('WAVEGUIDE_RING') ?? null,
        opticSurface: model.getObjectByName('OPTIC_SURFACE') ?? null,
        waveguideMat,
        worldPos: new THREE.Vector3(initPos.x, config.opticPlaneY, initPos.z),
        targetDeg: mCfg.initAngleDeg,
        currentDeg: mCfg.initAngleDeg,
        pawlKick: 0,
        energized: 0,
        focused: false,
        hoveredPart: null,
        activeDragging: false,
      };
      this.applyRigRotation(handle, mCfg.initAngleDeg);
      this.mirrors.set(mCfg.id, handle);
      this.group.add(root);
    }

    // 3. 重火石玻璃等边三棱镜 PRISM-01（总控 M2-1 精修版 1:1 零拉伸 + 180° 顶角对齐）
    if (config.prism && prismGltf) {
      const pCfg = config.prism;
      const prismContainer = new THREE.Group();
      prismContainer.name = `RIG_${pCfg.id}`;
      prismContainer.position.set(pCfg.center.x, 0, pCfg.center.z);

      const prismModel = prismGltf.scene.clone(true);
      // 消除旧版 /0.92 垂直拉伸：PRISM_PIVOT 原生 y=1.350m，物理边长 sideLen_m=0.680m
      const scaleY = config.opticPlaneY / 1.35;
      const scaleXZ = pCfg.sideLen / 0.68;
      prismModel.scale.set(scaleXZ, scaleY, scaleXZ);

      let prismWaveguideMat: THREE.MeshStandardMaterial | null = null;
      this.prismGlowMat = new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        metalness: 0.04,
        roughness: 0.04,
        transmission: 0.88,
        thickness: 0.78,
        ior: 1.66,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 0.1,
      });

      prismModel.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (obj.name === 'OPTIC_PRISM_GLASS' || obj.name === 'OPTIC_SURFACE') {
            obj.material = this.prismGlowMat!;
          } else if (obj.name === 'WAVEGUIDE_RING' && obj.material instanceof THREE.MeshStandardMaterial) {
            prismWaveguideMat = obj.material.clone();
            prismWaveguideMat.emissive = new THREE.Color(0x38bdf8);
            prismWaveguideMat.emissiveIntensity = 0.12;
            obj.material = prismWaveguideMat;
          }
        }
      });

      const prismPivot = prismModel.getObjectByName('PRISM_PIVOT') ?? prismModel;
      const initPrismDeg = pCfg.fixed ? pCfg.rotDeg : (pCfg.initAngleDeg ?? pCfg.rotDeg);
      // GLB 初始顶角朝 +Z，求解器 buildPrismVerts(rotDeg=0) 顶角朝 -Z -> +180° 精确重合！
      prismPivot.rotation.y = THREE.MathUtils.degToRad(initPrismDeg + 180);
      prismContainer.add(prismModel);

      // OPT-07 可旋转三棱镜：挂载 Q25 hybrid 游标外环与上下分区命中体
      if (!pCfg.fixed) {
        const ringRadius = 0.58 * scaleXZ;
        const ringGeom = new THREE.TorusGeometry(ringRadius, 0.03, 14, 72);
        ringGeom.rotateX(Math.PI / 2);
        const ringMat = new THREE.MeshStandardMaterial({
          color: 0xd4a259,
          metalness: 0.86,
          roughness: 0.24,
          emissive: new THREE.Color(0xd4a259),
          emissiveIntensity: 0.22,
        });
        const vernierRing = new THREE.Mesh(ringGeom, ringMat);
        vernierRing.position.set(0, 0.14, 0);
        vernierRing.userData.mirrorId = pCfg.id;
        vernierRing.userData.partType = 'vernier';
        vernierRing.userData.isVernierRing = true;
        prismContainer.add(vernierRing);

        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        const vernierHitTarget = new THREE.Mesh(
          new THREE.CylinderGeometry(ringRadius + 0.18, ringRadius + 0.18, 0.58, 20),
          hitMat,
        );
        vernierHitTarget.position.set(0, 0.29, 0);
        vernierHitTarget.userData.mirrorId = pCfg.id;
        vernierHitTarget.userData.partType = 'vernier';
        vernierHitTarget.userData.isVernierRing = true;
        prismContainer.add(vernierHitTarget);

        const frameHitTarget = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55 * scaleXZ, 0.55 * scaleXZ, 1.25, 18),
          hitMat,
        );
        frameHitTarget.position.set(0, 1.22, 0);
        frameHitTarget.userData.mirrorId = pCfg.id;
        frameHitTarget.userData.partType = 'frame';
        prismContainer.add(frameHitTarget);

        this.interactiveMeshes.push(vernierRing, vernierHitTarget, frameHitTarget);

        const pHandle: MirrorRigHandle = {
          id: pCfg.id,
          kind: 'prism',
          wrapDeg: pCfg.detentWrapDeg ?? 120,
          stepDeg: pCfg.stepDeg ?? 5,
          root: prismContainer,
          vernierHitTarget,
          frameHitTarget,
          vernierRing,
          baseVernier: prismModel.getObjectByName('BASE_VERNIER') ?? null,
          gearSun: null,
          gearPlanet1: null,
          gearPlanet2: null,
          ratchetPawl: null,
          mirrorPivot: prismPivot,
          waveguideRing: prismModel.getObjectByName('WAVEGUIDE_RING') ?? null,
          opticSurface: prismModel.getObjectByName('OPTIC_PRISM_GLASS') ?? null,
          waveguideMat: prismWaveguideMat,
          worldPos: new THREE.Vector3(pCfg.center.x, config.opticPlaneY, pCfg.center.z),
          targetDeg: initPrismDeg,
          currentDeg: initPrismDeg,
          pawlKick: 0,
          energized: 0,
          focused: false,
          hoveredPart: null,
          activeDragging: false,
        };
        this.applyRigRotation(pHandle, initPrismDeg);
        this.mirrors.set(pCfg.id, pHandle);
      }

      this.group.add(prismContainer);
    }

    // 4. 过载传感器禁区（如 OPT-03 OVL-01）
    if (hazardGltf) {
      for (const ovl of config.overloads) {
        const ovlModel = hazardGltf.scene.clone(true);
        ovlModel.name = `RIG_${ovl.id}`;
        ovlModel.position.set(ovl.center.x, 0, ovl.center.z);
        ovlModel.scale.set(0.75, config.opticPlaneY / 1.15, 0.75);
        ovlModel.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            this.overloadMat = obj.material.clone();
            this.overloadMat.emissive = new THREE.Color(0xf59e0b);
            this.overloadMat.emissiveIntensity = 0.25;
            obj.material = this.overloadMat;
          }
        });
        this.group.add(ovlModel);

        this.overloadLight = new THREE.PointLight(0xf59e0b, 1.2, 2.2);
        this.overloadLight.position.set(ovl.center.x, config.opticPlaneY + 0.15, ovl.center.z);
        this.group.add(this.overloadLight);
      }
    }

    // 5. RGB 窄带滤色闸门（OPT-07）
    if (config.colorFilters && config.colorFilters.length > 0) {
      this.buildColorFilterGates(config);
    }

    // 5.5 OPT-06 高透辐射屏蔽液槽 + 5 顶点 1:1 弯曲重石英全反射导光晶柱
    if (
      (config.refractTanks && config.refractTanks.length > 0) ||
      (config.quartzGuides && config.quartzGuides.length > 0)
    ) {
      this.buildRefractTankAndQuartzBridge(config, refractTankGltf?.scene ?? null);
    }

    // 6. 主光电接收腔、3★ 次级校准靶与隐藏黑匣子
    this.buildReceiversAndAirlock(config, airlockGltf.scene, blackboxProto);
  }

  public async mountDeferredBlackBox(loader: V2AssetLoader): Promise<void> {
    if (this.disposed || this.blackboxRoot || !this.blackboxAnchor) return;
    try {
      const gltf = await loader.loadModel('L5_hunyuan_datacore_blackbox.glb');
      if (this.disposed || this.blackboxRoot || !this.blackboxAnchor) return;
      const bb = gltf.scene.clone(true);
      bb.name = 'RIG_BLACKBOX';
      bb.position.set(this.blackboxAnchor.x, 0.45 + this.blackboxRiseProgress * 0.62, this.blackboxAnchor.z);
      bb.scale.setScalar(0.88);
      this.blackboxRoot = bb;
      this.group.add(bb);
    } catch {
      // Ignore non-blocking pedestal decoration failure
    }
  }

  private buildColorFilterGates(config: OpticsChamberConfig): void {
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.82,
      roughness: 0.28,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a259,
      metalness: 0.88,
      roughness: 0.24,
    });

    for (const flt of config.colorFilters ?? []) {
      const g = new THREE.Group();
      g.name = `RIG_${flt.id}`;
      g.position.set(flt.pos.x, 0, flt.pos.z);
      // 局部 +Z 旋转 normalDeg + 90° 对齐物理法线 (cos deg, 0, -sin deg)
      g.rotation.y = THREE.MathUtils.degToRad(flt.normalDeg + 90);

      // 立柱底座 + 精密黄铜滤光外环
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.18, config.opticPlaneY - 0.34, 14),
        frameMat,
      );
      stem.position.y = (config.opticPlaneY - 0.34) * 0.5;
      stem.castShadow = true;
      g.add(stem);

      const bezel = new THREE.Mesh(new THREE.TorusGeometry(flt.halfWidth, 0.036, 14, 36), brassMat);
      bezel.position.y = config.opticPlaneY;
      g.add(bezel);

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        metalness: 0.05,
        roughness: 0.06,
        transparent: true,
        opacity: 0.55,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 0.22,
        side: THREE.DoubleSide,
      });
      const glassDisc = new THREE.Mesh(new THREE.CylinderGeometry(flt.halfWidth - 0.02, flt.halfWidth - 0.02, 0.028, 32), glassMat);
      glassDisc.rotation.x = Math.PI / 2;
      glassDisc.position.y = config.opticPlaneY;
      g.add(glassDisc);

      // 错色阻断吸收波纹警示环
      const blockRingMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
      });
      const blockRing = new THREE.Mesh(new THREE.RingGeometry(flt.halfWidth + 0.03, flt.halfWidth + 0.1, 32), blockRingMat);
      blockRing.position.y = config.opticPlaneY;
      g.add(blockRing);

      // 顶部状态铭牌 Sprite
      const badgeCanvas = document.createElement('canvas');
      badgeCanvas.width = 256;
      badgeCanvas.height = 64;
      const badgeTex = new THREE.CanvasTexture(badgeCanvas);
      badgeTex.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false }));
      sprite.position.set(0, config.opticPlaneY + flt.halfWidth + 0.26, 0);
      sprite.scale.set(1.05, 0.26, 1);
      g.add(sprite);

      // 3D 点击命中体
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(flt.halfWidth + 0.16, flt.halfWidth + 0.16, 1.1, 16),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.y = config.opticPlaneY;
      hitMesh.userData.interactiveKind = 'color_filter';
      hitMesh.userData.deviceId = flt.id;
      g.add(hitMesh);
      this.customInteractiveMeshes.push(hitMesh);

      const visual: FilterGateVisual = {
        id: flt.id,
        glassMat,
        badgeCanvas,
        badgeTex,
        blockRingMat,
        lastMode: '',
        lastBlocked: false,
      };
      this.updateFilterVisual(visual, flt.initMode, false);
      this.filterGates.set(flt.id, visual);
      this.group.add(g);
    }
  }

  private updateFilterVisual(v: FilterGateVisual, mode: string, blocked: boolean): void {
    if (v.lastMode === mode && v.lastBlocked === blocked) return;
    v.lastMode = mode;
    v.lastBlocked = blocked;

    const palette: Record<string, { hex: number; css: string; text: string }> = {
      ALL: { hex: 0xe2e8f0, css: '#e2e8f0', text: 'ALL 全通石英' },
      R: { hex: 0xef4444, css: '#fca5a5', text: '656nm 透红 R' },
      G: { hex: 0x22c55e, css: '#86efac', text: '546nm 透绿 G' },
      B: { hex: 0x3b82f6, css: '#93c5fd', text: '450nm 透蓝 B' },
    };
    const p = palette[mode] ?? palette.ALL;
    v.glassMat.color.setHex(p.hex);
    v.glassMat.emissive.setHex(blocked ? 0xef4444 : p.hex);
    v.glassMat.opacity = mode === 'ALL' ? 0.32 : 0.68;
    v.glassMat.emissiveIntensity = blocked ? 1.15 : mode === 'ALL' ? 0.14 : 0.45;
    v.blockRingMat.opacity = blocked ? 0.85 : 0.0;

    const ctx = v.badgeCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 64);
      ctx.fillStyle = blocked ? 'rgba(127,29,29,0.9)' : 'rgba(15,23,42,0.86)';
      ctx.strokeStyle = blocked ? '#f87171' : p.css;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(6, 6, 244, 52, 10);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
      ctx.fillStyle = blocked ? '#fecaca' : p.css;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(blocked ? `${v.id}: 异色阻断!` : `${v.id}: ${p.text}`, 128, 33);
      v.badgeTex.needsUpdate = true;
    }
  }

  private buildReceiversAndAirlock(
    config: OpticsChamberConfig,
    airlockProto: THREE.Object3D,
    blackboxProto: THREE.Object3D | null,
  ): void {
    const mainRecs = config.receivers.filter((r) => r.isMain);
    const pedMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.32 });

    // 主电磁气闸门挂载于首个（或居中）主接收腔后方
    const gateAnchor = mainRecs.length === 3 ? mainRecs[1] : mainRecs[0];
    if (gateAnchor) {
      const nRad = THREE.MathUtils.degToRad(gateAnchor.normalDeg);
      const backX = -Math.cos(nRad) * 0.35;
      const backZ = Math.sin(nRad) * 0.35;
      const gate = airlockProto.clone(true);
      gate.name = 'RIG_AIRLOCK_MAIN';
      gate.position.set(gateAnchor.pos.x + backX, 0, gateAnchor.pos.z + backZ);
      gate.scale.setScalar(0.86);
      gate.rotation.y = THREE.MathUtils.degToRad(gateAnchor.normalDeg + 90);
      this.airlockGearSun = gate.getObjectByName('GEAR_SUN') ?? null;
      this.airlockGearPlanet = gate.getObjectByName('GEAR_PLANET_1') ?? null;
      this.airlockRoot = gate;
      this.group.add(gate);
    }

    for (const rec of mainRecs) {
      const hex = wavelengthHex(rec.acceptWavelength);
      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        metalness: 0.7,
        roughness: 0.2,
        emissive: new THREE.Color(hex),
        emissiveIntensity: 0.45,
      });
      const recMesh = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.034, 16, 36), mat);
      recMesh.position.set(rec.pos.x, config.opticPlaneY, rec.pos.z);
      recMesh.rotation.y = THREE.MathUtils.degToRad(rec.normalDeg + 90);
      this.group.add(recMesh);
      this.mainReceptorMats.set(rec.id, mat);

      if (rec !== gateAnchor) {
        const stand = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.22, config.opticPlaneY - 0.16, 16),
          pedMat,
        );
        stand.position.set(rec.pos.x, (config.opticPlaneY - 0.16) * 0.5, rec.pos.z);
        stand.castShadow = true;
        this.group.add(stand);
      }
    }

    // 3★ 次级校准靶（如 OPT-01 REC-CAL-01）
    for (const calRec of config.receivers.filter((r) => r.role === 'calibration')) {
      const calGroup = new THREE.Group();
      calGroup.position.set(calRec.pos.x, 0, calRec.pos.z);
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.2, config.opticPlaneY - 0.16, 16),
        pedMat,
      );
      stand.position.y = (config.opticPlaneY - 0.16) * 0.5;
      stand.castShadow = true;
      calGroup.add(stand);

      const calMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.75,
        roughness: 0.22,
        emissive: new THREE.Color(0xf59e0b),
        emissiveIntensity: 0.42,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 14, 32), calMat);
      ring.position.y = config.opticPlaneY;
      ring.rotation.y = THREE.MathUtils.degToRad(calRec.normalDeg + 90);
      calGroup.add(ring);
      this.calReceptorMats.set(calRec.id, calMat);
      this.group.add(calGroup);
    }

    // 隐藏黑匣子光电锁
    const bbRec = config.receivers.find((r) => !r.isMain && r.blackBoxId);
    if (bbRec) {
      this.mountBlackBoxPedestal(blackboxProto, bbRec.pos.x, bbRec.pos.z, config.opticPlaneY, bbRec.normalDeg);
    }
  }

  private mountBlackBoxPedestal(
    blackboxProto: THREE.Object3D | null,
    x: number,
    z: number,
    opticY: number,
    normalDeg = 180,
  ): void {
    this.blackboxAnchor = { x, z };
    if (blackboxProto) {
      const bb = blackboxProto.clone(true);
      bb.name = 'RIG_BLACKBOX';
      bb.position.set(x, 0.45, z);
      bb.scale.setScalar(0.88);
      this.blackboxRoot = bb;
      this.group.add(bb);
    }

    this.receptorMatB = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      metalness: 0.7,
      roughness: 0.2,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.4,
    });
    const bbRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 16, 36), this.receptorMatB);
    bbRing.position.set(x, opticY, z);
    bbRing.rotation.y = THREE.MathUtils.degToRad(normalDeg + 90);
    this.group.add(bbRing);
  }

  // ==================== OPT-02 针孔星象仪 3D 机构总成 ====================
  private async initPinholeChamber(
    loader: V2AssetLoader,
    config: OpticsChamberConfig,
    blackboxProto: THREE.Object3D | null,
  ): Promise<void> {
    const rig = config.pinholeRig!;
    const gltf = await loader.loadModel('L3_hunyuan_pinhole_rig.glb');
    const proto = gltf.scene.clone(true);

    const railBase = proto.getObjectByName('RAIL_BASE');
    const lightTargetL = proto.getObjectByName('LIGHT_TARGET_L');
    const apertureWheel = proto.getObjectByName('APERTURE_WHEEL');
    const imagingScreen = proto.getObjectByName('IMAGING_SCREEN');

    proto.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // 1. 精密导轨基座（横跨 [-2.4m, +1.3m]）
    if (railBase) {
      railBase.position.set(-0.55, 0, rig.opticalAxisZ);
      railBase.scale.set(1.12, config.opticPlaneY / 1.35, 1.0);
      this.group.add(railBase);
    }

    // 2. 非对称 L 型等离子发光靶 SRC-L01 (x = -2.40m)
    const sourcePivot = new THREE.Group();
    sourcePivot.name = 'RIG_SRC_L01';
    sourcePivot.position.set(rig.sourceX, config.opticPlaneY, rig.opticalAxisZ);
    if (lightTargetL) {
      lightTargetL.position.set(0, 0, 0);
      sourcePivot.add(lightTargetL);
    }
    const plasmaMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });
    // 非对称 L 发光几何体（位于 YZ 平面，朝 +X 出射：竖长臂 + 底短横臂）
    const vArm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.042), plasmaMat);
    vArm.position.set(0.035, 0.0, -0.05);
    const hArm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.042, 0.14), plasmaMat);
    hArm.position.set(0.035, -0.1, 0.02);
    sourcePivot.add(vArm, hArm);

    const srcHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.8, 16),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    srcHit.userData.interactiveKind = 'pinhole_source';
    srcHit.userData.deviceId = rig.sourceControlId;
    sourcePivot.add(srcHit);
    this.customInteractiveMeshes.push(srcHit);
    this.group.add(sourcePivot);

    // 3. 孔形切换转盘 APERTURE-01 (x = -1.20m)
    const apContainer = new THREE.Group();
    apContainer.name = 'RIG_APERTURE_01';
    apContainer.position.set(rig.pinholeX, config.opticPlaneY, rig.opticalAxisZ);
    const wheelObj = apertureWheel ?? new THREE.Group();
    wheelObj.position.set(0, 0, 0);
    apContainer.add(wheelObj);

    const apBadgeCanvas = document.createElement('canvas');
    apBadgeCanvas.width = 320;
    apBadgeCanvas.height = 64;
    const apBadgeTex = new THREE.CanvasTexture(apBadgeCanvas);
    apBadgeTex.colorSpace = THREE.SRGBColorSpace;
    const apSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: apBadgeTex, transparent: true, depthTest: false }),
    );
    apSprite.position.set(0, 0.78, 0);
    apSprite.scale.set(1.3, 0.26, 1);
    apContainer.add(apSprite);

    const apHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 1.1, 18),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    apHit.userData.interactiveKind = 'pinhole_aperture';
    apHit.userData.deviceId = rig.apertureControlId;
    apContainer.add(apHit);
    this.customInteractiveMeshes.push(apHit);
    this.group.add(apContainer);

    // 4. 精密导轨感光成像屏 SCREEN-01 (x = pinholeX + v)
    const initV = rig.vMinMeters + rig.initScreenDetentIndex * rig.vStepMeters;
    const initScreenX = rig.pinholeX + initV;
    const screenGroup = new THREE.Group();
    screenGroup.name = 'RIG_IMAGING_SCREEN';
    screenGroup.position.set(initScreenX, config.opticPlaneY, rig.opticalAxisZ);
    if (imagingScreen) {
      imagingScreen.position.set(0, 0, 0);
      screenGroup.add(imagingScreen);
    }

    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 512;
    screenCanvas.height = 512;
    const screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    const projPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.68),
      new THREE.MeshBasicMaterial({ map: screenTex }),
    );
    // 朝向 -X（小孔方向）
    projPlane.rotation.y = -Math.PI / 2;
    projPlane.position.set(-0.064, 0, 0);
    screenGroup.add(projPlane);

    const scrHit = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 1.1, 0.85),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    scrHit.userData.interactiveKind = 'pinhole_screen';
    scrHit.userData.deviceId = rig.screenControlId;
    screenGroup.add(scrHit);
    this.customInteractiveMeshes.push(scrHit);
    this.group.add(screenGroup);

    // 5. 半透明双锥体光束包络（直观展现直线交叉成倒立像）
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const frustumFront = new THREE.Mesh(new THREE.ConeGeometry(0.16, rig.uMeters, 20, 1, true), coneMat);
    frustumFront.rotation.z = -Math.PI / 2;
    frustumFront.position.set((rig.sourceX + rig.pinholeX) * 0.5, config.opticPlaneY, rig.opticalAxisZ);
    const frustumBack = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 20, 1, true), coneMat);
    frustumBack.rotation.z = Math.PI / 2;
    this.group.add(frustumFront, frustumBack);

    // 6. 隐藏黑匣子 DC-02 基座
    this.mountBlackBoxPedestal(blackboxProto, -0.3, -1.35, config.opticPlaneY, 90);

    this.pinholeVisual = {
      sourcePivot,
      apertureWheel: wheelObj,
      apertureBadgeCanvas: apBadgeCanvas,
      apertureBadgeTex: apBadgeTex,
      screenGroup,
      screenCanvas,
      screenTex,
      frustumFront,
      frustumBack,
      targetSourceDeg: rig.initSourceOrientationDeg,
      currentSourceDeg: rig.initSourceOrientationDeg,
      targetWheelDeg: rig.initApertureIndex * 120,
      currentWheelDeg: rig.initApertureIndex * 120,
      targetScreenX: initScreenX,
      currentScreenX: initScreenX,
      lastRenderKey: '',
    };
  }

  private drawLShapeOnCanvas(
    ctx: CanvasRenderingContext2D,
    scale: number,
    rotDeg: number,
    strokeStyle: string,
    lineWidth: number,
    dashed = false,
    blurPx = 0,
  ): void {
    ctx.save();
    ctx.translate(256, 256);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth / Math.max(0.5, scale);
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    if (dashed) ctx.setLineDash([10 / scale, 7 / scale]);
    if (blurPx > 0) {
      ctx.shadowColor = strokeStyle;
      ctx.shadowBlur = blurPx;
      ctx.filter = `blur(${blurPx}px)`;
    }
    // 标准非对称 L（基准 0°：竖长臂 + 底右短横臂）
    ctx.beginPath();
    ctx.moveTo(-28, -76);
    ctx.lineTo(-28, 76);
    ctx.lineTo(54, 76);
    ctx.stroke();
    ctx.restore();
  }

  private syncPinholeVisual(result: PhysicsSolveResult<OpticsFieldPayload>): void {
    const pv = this.pinholeVisual;
    const ph = result.fieldPayload.imaging?.pinhole;
    const rig = this.config?.pinholeRig;
    if (!pv || !ph || !rig) return;

    const apIdx = ph.apertureMode === 'circle_small' ? 0 : ph.apertureMode === 'triangle_small' ? 1 : 2;
    pv.targetSourceDeg = ph.sourceOrientationDeg;
    pv.targetWheelDeg = apIdx * 120;
    pv.targetScreenX = rig.pinholeX + ph.vMeters;

    const key = `${ph.sourceOrientationDeg}|${ph.apertureMode}|${ph.vMeters.toFixed(2)}|${ph.mainMatched ? 1 : 0}|${ph.blackBoxMatched ? 1 : 0}`;
    if (key === pv.lastRenderKey) return;
    pv.lastRenderKey = key;

    // 更新孔形铭牌
    const apCtx = pv.apertureBadgeCanvas.getContext('2d');
    if (apCtx) {
      apCtx.clearRect(0, 0, 320, 64);
      apCtx.fillStyle = ph.isSharp ? 'rgba(15,23,42,0.88)' : 'rgba(127,29,29,0.9)';
      apCtx.strokeStyle = ph.isSharp ? '#38bdf8' : '#f87171';
      apCtx.lineWidth = 3;
      apCtx.beginPath();
      apCtx.roundRect(6, 6, 308, 52, 10);
      apCtx.fill();
      apCtx.stroke();
      apCtx.font = 'bold 19px ui-monospace, Menlo, monospace';
      apCtx.fillStyle = ph.isSharp ? '#e0f2fe' : '#fecaca';
      apCtx.textAlign = 'center';
      apCtx.textBaseline = 'middle';
      const label =
        ph.apertureMode === 'circle_small'
          ? '● 圆孔-小 (d=4mm · 清晰)'
          : ph.apertureMode === 'triangle_small'
            ? '▲ 三角孔-小 (d=4mm · 清晰L像!)'
            : '■ 方孔-大 (d=45mm · 弥散模糊!)';
      apCtx.fillText(label, 160, 33);
      pv.apertureBadgeTex.needsUpdate = true;
    }

    // 更新感光屏实时投影图像
    const ctx = pv.screenCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#070e1b';
      ctx.fillRect(0, 0, 512, 512);

      // 毫米测绘网格
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      for (let p = 32; p < 512; p += 32) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, 512);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(512, p);
        ctx.stroke();
      }

      // 1. 主定标靶框 (m = 1.50x, targetImageOrientationDeg = 270°)
      this.drawLShapeOnCanvas(
        ctx,
        rig.targetMagnification,
        rig.targetImageOrientationDeg,
        ph.mainMatched ? '#22c55e' : 'rgba(212, 162, 89, 0.65)',
        ph.mainMatched ? 16 : 10,
        !ph.mainMatched,
        0,
      );

      // 2. 隐藏黑匣子 DC-02 蓝光副靶框 (m = 0.75x)
      this.drawLShapeOnCanvas(
        ctx,
        rig.blackBoxMagnification,
        rig.targetImageOrientationDeg,
        ph.blackBoxMatched ? '#38bdf8' : 'rgba(56, 189, 248, 0.45)',
        8,
        !ph.blackBoxMatched,
        0,
      );

      // 3. 实时光学实像投影（圆孔-小与三角孔-小均投出锐利倒立 L 像；大孔高度弥散模糊）
      if (ph.isSharp) {
        this.drawLShapeOnCanvas(ctx, ph.magnification, ph.imageOrientationDeg, '#fef3c7', 14, false, 6);
        this.drawLShapeOnCanvas(ctx, ph.magnification, ph.imageOrientationDeg, '#f59e0b', 8, false, 0);
      } else {
        this.drawLShapeOnCanvas(ctx, ph.magnification, ph.imageOrientationDeg, 'rgba(248,113,113,0.65)', 36, false, 24);
      }

      // 屏面顶部/底部工程遥测读数
      ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
      ctx.fillStyle = '#7dd3fc';
      ctx.textAlign = 'left';
      ctx.fillText(`u=${ph.uMeters.toFixed(2)}m  v=${ph.vMeters.toFixed(2)}m  m=${ph.magnification.toFixed(2)}×`, 20, 34);

      ctx.font = 'bold 19px ui-monospace, Menlo, monospace';
      if (!ph.isSharp) {
        ctx.fillStyle = '#f87171';
        ctx.fillText(`⚠ 弥散斑 c=${ph.blurCircleMm.toFixed(0)}mm 超限 · 像模糊失锁`, 20, 486);
      } else if (ph.mainMatched) {
        ctx.fillStyle = '#4ade80';
        ctx.fillText('✓ 1.50× 倒立 L 实像精准锁定!', 20, 486);
      } else if (ph.blackBoxMatched) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillText('◆ 0.75× 副靶吻合 · DC-02 已解码!', 20, 486);
      } else {
        ctx.fillStyle = '#fcd34d';
        ctx.fillText(
          ph.apertureMode === 'triangle_small'
            ? '▲ 三角小孔仍成清晰倒立 L 像（请对准金框）'
            : '● 滑动导轨与旋转光源以重合 1.50× 金框',
          20,
          486,
        );
      }

      pv.screenTex.needsUpdate = true;
    }
  }

  // ==================== OPT-04 对称观测舱 3D 机构总成 ====================
  private async initMirrorWallChamber(
    loader: V2AssetLoader,
    config: OpticsChamberConfig,
    blackboxProto: THREE.Object3D | null,
  ): Promise<void> {
    const sym = config.mirrorWallSymmetry!;
    const gltf = await loader.loadModel('L3_hunyuan_mirror_wall_04.glb');
    const wallModel = gltf.scene.clone(true);
    wallModel.position.set(0, 0, sym.mirrorPlaneZ);

    wallModel.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.name === 'OPTIC_MIRROR_PLANE') {
          // 半透半反镀膜观察窗：既透出镜后基准环境，又叠加 MirrorReflectorPool 实时平面镜反射虚像
          obj.material = new THREE.MeshPhysicalMaterial({
            color: 0x0f172a,
            metalness: 0.35,
            roughness: 0.06,
            transparent: true,
            opacity: 0.34,
            clearcoat: 1.0,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
        }
      }
    });
    this.group.add(wallModel);

    // 挂载实时平面镜反射层（半透叠加混合，使镜前实体信标的反射虚像在镜后 (x, -z) 处零视差重合！）
    if (this.reflectorPool) {
      const reflector = this.reflectorPool.registerMirror('MIR-WALL-01', {
        width: 4.1,
        height: 2.0,
        color: 0x4b6a88,
        parent: this.group,
        localPosition: new THREE.Vector3(0, config.opticPlaneY, sym.mirrorPlaneZ + 0.004),
      });
      const rMat = reflector.material as THREE.ShaderMaterial;
      rMat.transparent = true;
      rMat.blending = THREE.AdditiveBlending;
      rMat.depthWrite = false;
    }

    // 两侧工业防窥翼板（强化隔离舱质感）
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x162030, metalness: 0.65, roughness: 0.45 });
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.85, 2.8), wingMat);
      wing.position.set(side * 2.38, 1.425, -1.1);
      wing.castShadow = true;
      this.group.add(wing);
    }

    // 镜后空间 (z < 0)：3 枚高对比加密信标虚像参照靶 + 侧翼隐蔽 DC-04 靶
    for (const t of sym.rearTargets) {
      this.group.add(this.createBeaconPillarMesh(t.rearPos.x, t.rearPos.z, 0x38bdf8, 0.72, true));
    }
    this.group.add(
      this.createBeaconPillarMesh(
        sym.hiddenRearTarget.rearPos.x,
        sym.hiddenRearTarget.rearPos.z,
        0x3b82f6,
        0.48,
        true,
      ),
    );

    // 镜前 5 × 4 离散感应插槽网格 (z ∈ [0.5, 2.0], x ∈ [-1.0, 1.0])
    const slotMats: THREE.MeshStandardMaterial[] = [];
    const totalSlots = sym.gridCols * sym.gridRows;
    const brassRingGeom = new THREE.RingGeometry(0.14, 0.19, 28);
    brassRingGeom.rotateX(-Math.PI / 2);
    const padGeom = new THREE.CylinderGeometry(0.14, 0.16, 0.03, 24);
    const hitGeom = new THREE.CylinderGeometry(0.23, 0.23, 0.22, 16);
    const hitInvisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let idx = 0; idx < totalSlots; idx++) {
      const col = idx % sym.gridCols;
      const row = Math.floor(idx / sym.gridCols);
      const sx = sym.gridOriginX + col * sym.gridSpacingMeters;
      const sz = sym.gridFirstRowZ + row * sym.gridSpacingMeters;

      const sMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.75,
        roughness: 0.3,
        emissive: new THREE.Color(0xd4a259),
        emissiveIntensity: 0.16,
      });
      slotMats.push(sMat);

      const pad = new THREE.Mesh(padGeom, sMat);
      pad.position.set(sx, 0.015, sz);
      pad.receiveShadow = true;
      this.group.add(pad);

      const ring = new THREE.Mesh(
        brassRingGeom,
        new THREE.MeshBasicMaterial({ color: 0xd4a259, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      ring.position.set(sx, 0.032, sz);
      this.group.add(ring);

      const slotHit = new THREE.Mesh(hitGeom, hitInvisibleMat);
      slotHit.position.set(sx, 0.1, sz);
      slotHit.userData.interactiveKind = 'mirror_grid_slot';
      slotHit.userData.slotIndex = idx;
      this.group.add(slotHit);
      this.customInteractiveMeshes.push(slotHit);
    }

    // 镜前 3 枚玩家可调配实体谐振信标柱 BEACON-01 / 02 / 03
    const beaconMeshes = new Map<
      string,
      { root: THREE.Group; targetPos: THREE.Vector3; ringMat: THREE.MeshStandardMaterial }
    >();
    for (let i = 0; i < sym.beaconControlIds.length; i++) {
      const bId = sym.beaconControlIds[i];
      const initSlot = sym.initBeaconSlots[i];
      const sx = sym.gridOriginX + (initSlot % sym.gridCols) * sym.gridSpacingMeters;
      const sz = sym.gridFirstRowZ + Math.floor(initSlot / sym.gridCols) * sym.gridSpacingMeters;

      const root = this.createBeaconPillarMesh(0, 0, 0xf59e0b, 1.35, false);
      root.position.set(sx, 0, sz);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: new THREE.Color(0xf59e0b),
        emissiveIntensity: 0.9,
      });
      const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 12, 24), ringMat);
      topRing.rotation.x = Math.PI / 2;
      topRing.position.y = 1.35;
      root.add(topRing);

      const bHit = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.5, 14), hitInvisibleMat);
      bHit.position.y = 0.75;
      bHit.userData.interactiveKind = 'mirror_beacon';
      bHit.userData.deviceId = bId;
      root.add(bHit);
      this.customInteractiveMeshes.push(bHit);

      this.group.add(root);
      beaconMeshes.set(bId, { root, targetPos: new THREE.Vector3(sx, 0, sz), ringMat });
    }

    // 侧翼 AR 校准桩 CAL-STAKE-01 (DC-04)
    const calStakeGroup = this.createBeaconPillarMesh(0, 0, 0x38bdf8, 1.4, false);
    calStakeGroup.visible = false;
    this.group.add(calStakeGroup);

    // 当前选中信标高亮圈
    const selGeom = new THREE.RingGeometry(0.21, 0.26, 32);
    selGeom.rotateX(-Math.PI / 2);
    const selectionRing = new THREE.Mesh(
      selGeom,
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide }),
    );
    selectionRing.position.y = 0.04;
    this.group.add(selectionRing);

    // 科学误区检验装置：镜后实像感光屏 REAR-SCREEN-01 + 镜前右侧实体测试开关柱
    const rearScreenGroup = new THREE.Group();
    rearScreenGroup.position.set(sym.rearTargets[0].rearPos.x, 3.2, sym.rearTargets[0].rearPos.z - 0.08);
    const scrCanvas = document.createElement('canvas');
    scrCanvas.width = 384;
    scrCanvas.height = 256;
    const sCtx = scrCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#090d16';
      sCtx.fillRect(0, 0, 384, 256);
      sCtx.strokeStyle = '#ef4444';
      sCtx.lineWidth = 4;
      sCtx.strokeRect(8, 8, 368, 240);
      sCtx.font = 'bold 28px ui-monospace, Menlo, monospace';
      sCtx.fillStyle = '#f87171';
      sCtx.textAlign = 'center';
      sCtx.fillText('POWER: 0.0 mW', 192, 108);
      sCtx.font = 'bold 18px sans-serif';
      sCtx.fillStyle = '#cbd5e1';
      sCtx.fillText('虚像无实光汇聚 · 不可用光屏承接', 192, 156);
    }
    const scrTex = new THREE.CanvasTexture(scrCanvas);
    scrTex.colorSpace = THREE.SRGBColorSpace;
    const scrMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.62),
      new THREE.MeshBasicMaterial({ map: scrTex, side: THREE.DoubleSide }),
    );
    rearScreenGroup.add(scrMesh);
    this.group.add(rearScreenGroup);

    // 镜前右侧可点击测试台
    const consoleGroup = new THREE.Group();
    consoleGroup.position.set(2.05, 0, 0.65);
    const cPed = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.18, 1.0, 14),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 }),
    );
    cPed.position.y = 0.5;
    const cBtn = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 16, 16),
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: new THREE.Color(0xdc2626),
        emissiveIntensity: 0.8,
      }),
    );
    cBtn.position.y = 1.05;
    const cHit = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.3, 14), hitInvisibleMat);
    cHit.position.y = 0.65;
    cHit.userData.interactiveKind = 'mirror_rear_screen';
    cHit.userData.deviceId = sym.rearScreenControlId;
    consoleGroup.add(cPed, cBtn, cHit);
    this.customInteractiveMeshes.push(cHit);
    this.group.add(consoleGroup);

    // 隐藏黑匣子 DC-04 基座
    this.mountBlackBoxPedestal(blackboxProto, -2.15, 1.85, config.opticPlaneY, 0);

    this.mirrorWallVisual = {
      beaconMeshes,
      calStakeGroup,
      calStakeTargetPos: new THREE.Vector3(-0.5, 0, 2.0),
      calStakeVisible: false,
      slotMats,
      selectionRing,
      rearScreenGroup,
      rearScreenTargetY: 3.2,
      selectedPieceId: sym.beaconControlIds[0],
    };
  }

  private createBeaconPillarMesh(
    x: number,
    z: number,
    glowHex: number,
    glowIntensity: number,
    isRearReference: boolean,
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isRearReference ? 0x0f172a : 0x1e293b,
      metalness: 0.82,
      roughness: 0.28,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: glowHex,
      emissive: new THREE.Color(glowHex),
      emissiveIntensity: glowIntensity,
      roughness: 0.18,
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 1.18, 16), bodyMat);
    base.position.y = 0.59;
    base.castShadow = true;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 16), glowMat);
    core.position.y = 1.35;
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), glowMat);
    tip.position.y = 1.56;
    g.add(base, core, tip);
    return g;
  }

  public setMirrorWallSelectedPiece(pieceId: string): void {
    if (this.mirrorWallVisual) {
      this.mirrorWallVisual.selectedPieceId = pieceId;
    }
  }

  public getMirrorWallSelectedPiece(): string {
    return this.mirrorWallVisual?.selectedPieceId ?? 'BEACON-01';
  }

  public setQ6bSelectedDevice(deviceId: string): void {
    this.q6bSelectedDeviceId = deviceId;
  }

  public getQ6bSelectedDevice(): string {
    return this.q6bSelectedDeviceId;
  }

  public triggerPulseLeverAnim(success: boolean): void {
    if (!this.lensRailVisual) return;
    const lv = this.lensRailVisual;
    lv.leverTargetDeg = 58;
    if (success) {
      lv.ignitionLocked = true;
      lv.leverMisfireTimer = 0;
      lv.leverArcLight.color.setHex(0x4ade80);
      lv.leverArcLight.intensity = 6.0;
    } else {
      lv.ignitionLocked = false;
      lv.leverMisfireTimer = 0.62;
      lv.leverArcLight.color.setHex(0xef4444);
      lv.leverArcLight.intensity = 7.5;
    }
  }

  // ==================== OPT-05 分束器与 Q6B 光学卡口总成 ====================
  private buildQ6bSockets(config: OpticsChamberConfig): void {
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x162032,
      metalness: 0.82,
      roughness: 0.3,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a259,
      metalness: 0.88,
      roughness: 0.24,
    });
    const hitInvisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    const firstSplitter = config.beamSplitters?.[0]?.id;
    this.q6bSelectedDeviceId = firstSplitter ?? config.mirrors[0]?.id ?? 'SPLIT-01';

    for (const sk of config.sockets ?? []) {
      const g = new THREE.Group();
      g.name = `RIG_${sk.id}`;
      g.position.set(sk.pos.x, 0, sk.pos.z);

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.08, 8), baseMat);
      plinth.position.y = 0.04;
      plinth.receiveShadow = true;
      g.add(plinth);

      const bayonetCollar = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.024, 12, 32), brassMat);
      bayonetCollar.rotation.x = Math.PI / 2;
      bayonetCollar.position.y = 0.085;
      g.add(bayonetCollar);

      const ringMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 0.65,
        roughness: 0.2,
      });
      const statusRing = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.55, 32), ringMat);
      statusRing.rotation.x = -Math.PI / 2;
      statusRing.position.y = 0.025;
      g.add(statusRing);

      const badgeCanvas = document.createElement('canvas');
      badgeCanvas.width = 256;
      badgeCanvas.height = 64;
      const badgeTex = new THREE.CanvasTexture(badgeCanvas);
      badgeTex.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false }),
      );
      sprite.position.set(0, 0.42, 0.62);
      sprite.scale.set(1.1, 0.27, 1);
      g.add(sprite);

      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.26, 16), hitInvisibleMat);
      hit.position.y = 0.13;
      hit.userData.interactiveKind = 'q6b_socket';
      hit.userData.socketId = sk.id;
      g.add(hit);
      this.customInteractiveMeshes.push(hit);

      const vis: Q6bSocketVisual = {
        id: sk.id,
        pos: new THREE.Vector3(sk.pos.x, 0, sk.pos.z),
        ringMat,
        badgeCanvas,
        badgeTex,
        lastOccupantKey: '',
      };
      this.updateQ6bSocketBadge(vis, null, false);
      this.q6bSockets.set(sk.id, vis);
      this.group.add(g);
    }
  }

  private updateQ6bSocketBadge(vis: Q6bSocketVisual, occupantId: string | null, redundant: boolean): void {
    const key = `${occupantId ?? 'EMPTY'}|${redundant ? 1 : 0}`;
    if (vis.lastOccupantKey === key) return;
    vis.lastOccupantKey = key;

    const hex = !occupantId ? 0x38bdf8 : redundant ? 0xf87171 : 0x22c55e;
    const css = !occupantId ? '#7dd3fc' : redundant ? '#fca5a5' : '#86efac';
    vis.ringMat.color.setHex(hex);
    vis.ringMat.emissive.setHex(hex);
    vis.ringMat.emissiveIntensity = occupantId ? 0.95 : 0.48;

    const ctx = vis.badgeCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 64);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.strokeStyle = css;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(6, 6, 244, 52, 10);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 19px ui-monospace, Menlo, monospace';
      ctx.fillStyle = css;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(occupantId ? `${vis.id}: ${occupantId}` : `${vis.id} [点此安装]`, 128, 33);
      vis.badgeTex.needsUpdate = true;
    }
  }

  private buildBeamSplitters(config: OpticsChamberConfig, splitterProto: THREE.Object3D): void {
    for (const spCfg of config.beamSplitters ?? []) {
      const initSocket = spCfg.mountable ? (spCfg.initSocketId ?? null) : undefined;
      const initPos =
        spCfg.mountable && initSocket
          ? (config.sockets?.find((s) => s.id === initSocket)?.pos ?? spCfg.pos)
          : spCfg.pos;

      const root = new THREE.Group();
      root.name = `RIG_${spCfg.id}`;
      root.position.set(initPos.x, 0, initPos.z);
      root.visible = spCfg.mountable ? Boolean(initSocket) : true;

      const model = splitterProto.clone(true);
      // 总控二进制核查规范：OPTIC_SPLITTER_GLASS 原生半宽 0.360m，光心高度 1.350m
      const scaleY = config.opticPlaneY / 1.35;
      const scaleXZ = spCfg.halfWidth / 0.36;
      model.scale.set(scaleXZ, scaleY, scaleXZ);

      let waveguideMat: THREE.MeshStandardMaterial | null = null;
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.userData.mirrorId = spCfg.id;
          if (obj.name === 'BASE_VERNIER') {
            obj.userData.partType = 'vernier';
          } else {
            obj.userData.partType = 'frame';
          }
          if (obj.name === 'OPTIC_SPLITTER_GLASS') {
            obj.material = new THREE.MeshPhysicalMaterial({
              color: 0xe0f2fe,
              metalness: 0.16,
              roughness: 0.04,
              transmission: 0.62,
              thickness: 0.08,
              ior: 1.52,
              clearcoat: 1.0,
              emissive: new THREE.Color(0x38bdf8),
              emissiveIntensity: 0.22,
              side: THREE.DoubleSide,
            });
          } else if (obj.name === 'WAVEGUIDE_RING' && obj.material instanceof THREE.MeshStandardMaterial) {
            waveguideMat = obj.material.clone();
            waveguideMat.emissive = new THREE.Color(0x38bdf8);
            waveguideMat.emissiveIntensity = 0.14;
            obj.material = waveguideMat;
          }
        }
      });

      const splitterPivot = model.getObjectByName('SPLITTER_PIVOT') ?? model;
      root.add(model);

      const ringRadius = 0.78 * scaleXZ;
      const ringGeom = new THREE.TorusGeometry(ringRadius, 0.03, 14, 72);
      ringGeom.rotateX(Math.PI / 2);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xd4a259,
        metalness: 0.86,
        roughness: 0.24,
        emissive: new THREE.Color(0xd4a259),
        emissiveIntensity: 0.18,
      });
      const vernierRing = new THREE.Mesh(ringGeom, ringMat);
      vernierRing.position.set(0, 0.14, 0);
      vernierRing.userData.mirrorId = spCfg.id;
      vernierRing.userData.partType = 'vernier';
      vernierRing.userData.isVernierRing = true;
      root.add(vernierRing);

      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const vernierHitTarget = new THREE.Mesh(
        new THREE.CylinderGeometry(ringRadius + 0.16, ringRadius + 0.16, 0.56, 20),
        hitMat,
      );
      vernierHitTarget.position.set(0, 0.28, 0);
      vernierHitTarget.userData.mirrorId = spCfg.id;
      vernierHitTarget.userData.partType = 'vernier';
      vernierHitTarget.userData.isVernierRing = true;
      root.add(vernierHitTarget);

      const frameHitTarget = new THREE.Mesh(
        new THREE.CylinderGeometry(spCfg.halfWidth + 0.24, spCfg.halfWidth + 0.24, 1.3, 18),
        hitMat,
      );
      frameHitTarget.position.set(0, 1.25, 0);
      frameHitTarget.userData.mirrorId = spCfg.id;
      frameHitTarget.userData.partType = 'frame';
      root.add(frameHitTarget);

      this.interactiveMeshes.push(vernierRing, vernierHitTarget, frameHitTarget);

      const handle: MirrorRigHandle = {
        id: spCfg.id,
        kind: 'splitter',
        wrapDeg: spCfg.detentWrapDeg ?? 180,
        stepDeg: spCfg.stepDeg,
        mountable: Boolean(spCfg.mountable),
        mountedSocketId: initSocket ?? null,
        root,
        vernierHitTarget,
        frameHitTarget,
        vernierRing,
        baseVernier: model.getObjectByName('BASE_VERNIER') ?? null,
        gearSun: null,
        gearPlanet1: null,
        gearPlanet2: null,
        ratchetPawl: null,
        mirrorPivot: splitterPivot,
        waveguideRing: model.getObjectByName('WAVEGUIDE_RING') ?? null,
        opticSurface: model.getObjectByName('OPTIC_SPLITTER_GLASS') ?? null,
        waveguideMat,
        worldPos: new THREE.Vector3(initPos.x, config.opticPlaneY, initPos.z),
        targetDeg: spCfg.initAngleDeg,
        currentDeg: spCfg.initAngleDeg,
        pawlKick: 0,
        energized: 0,
        focused: false,
        hoveredPart: null,
        activeDragging: false,
      };
      this.applyRigRotation(handle, spCfg.initAngleDeg);
      this.mirrors.set(spCfg.id, handle);
      this.group.add(root);
    }
  }

  private syncQ6bMountableVisuals(snapshot: ChamberInputSnapshot): void {
    const config = this.config;
    if (!config?.sockets || config.sockets.length === 0) return;

    const socketOccupants = new Map<string, string>();
    for (const [id, handle] of this.mirrors.entries()) {
      if (!handle.mountable) continue;
      const sockId = snapshot.controls[id]?.mountedSocketId ?? null;
      handle.mountedSocketId = sockId;
      if (sockId) {
        const sk = config.sockets.find((s) => s.id === sockId);
        if (sk) {
          handle.root.position.set(sk.pos.x, 0, sk.pos.z);
          handle.worldPos.set(sk.pos.x, config.opticPlaneY, sk.pos.z);
          handle.root.visible = true;
          socketOccupants.set(sockId, id);
          continue;
        }
      }
      handle.root.visible = false;
    }

    for (const [sockId, vis] of this.q6bSockets.entries()) {
      const occ = socketOccupants.get(sockId) ?? null;
      const isRedundant = Boolean(occ && config.mirrors.find((m) => m.id === occ)?.isRedundant);
      this.updateQ6bSocketBadge(vis, occ, isRedundant);
    }
  }

  // ==================== OPT-06 深海折射槽 + 1:1 重石英全反射断桥总成 ====================
  private buildRefractTankAndQuartzBridge(
    config: OpticsChamberConfig,
    refractProto: THREE.Object3D | null,
  ): void {
    const tCfg = config.refractTanks?.[0];
    const qCfg = config.quartzGuides?.[0];
    if (!tCfg || !qCfg) return;

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x162032, metalness: 0.84, roughness: 0.28 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a259, metalness: 0.88, roughness: 0.24 });

    // 1. 从 L3_hunyuan_refract_tank.glb 提取法兰端头与石英桥基座（置于光平面下方/端部，零遮挡光路）
    if (refractProto) {
      const tankFrameProto = refractProto.getObjectByName('TANK_FRAME');
      if (tankFrameProto) {
        for (const zEnd of [tCfg.zMin - 0.28, tCfg.zMax + 0.28]) {
          const endFlange = tankFrameProto.clone(true);
          endFlange.position.set((tCfg.xMin + tCfg.xMax) * 0.5, 0, zEnd);
          endFlange.scale.set(0.88, 0.36, 0.42);
          endFlange.traverse((o) => {
            if (o instanceof THREE.Mesh) {
              o.castShadow = true;
              o.receiveShadow = true;
            }
          });
          this.group.add(endFlange);
        }
      }
      const bridgeProto = refractProto.getObjectByName('QUARTZ_BRIDGE_CORE');
      if (bridgeProto) {
        const support = bridgeProto.clone(true);
        support.position.set(3.15, -0.35, -0.25);
        support.scale.set(1.15, 0.62, 1.0);
        this.group.add(support);
      }
    }

    // 2. 严格 1:1 物理边界高透钢化玻璃液槽 (x ∈ [-1.5, 1.5], z ∈ [-3.2, 2.0])
    const tankW = tCfg.xMax - tCfg.xMin;
    const tankD = tCfg.zMax - tCfg.zMin;
    const tankCx = (tCfg.xMin + tCfg.xMax) * 0.5;
    const tankCz = (tCfg.zMin + tCfg.zMax) * 0.5;
    const tankH = 1.72;

    const tankBase = new THREE.Mesh(new THREE.BoxGeometry(tankW + 0.14, 0.14, tankD + 0.14), steelMat);
    tankBase.position.set(tankCx, 0.07, tankCz);
    tankBase.receiveShadow = true;
    this.group.add(tankBase);

    const glassWallMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe8ff,
      metalness: 0.04,
      roughness: 0.06,
      transmission: 0.78,
      thickness: 0.14,
      ior: 1.5,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const glassShell = new THREE.Mesh(new THREE.BoxGeometry(tankW, tankH, tankD), glassWallMat);
    glassShell.position.set(tankCx, 0.14 + tankH * 0.5, tankCz);
    this.group.add(glassShell);

    const shellEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(tankW, tankH, tankD)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 }),
    );
    shellEdges.position.copy(glassShell.position);
    this.group.add(shellEdges);

    // 四角工业钢柱
    for (const sx of [tCfg.xMin, tCfg.xMax]) {
      for (const sz of [tCfg.zMin, tCfg.zMax]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, tankH + 0.18, 0.11), steelMat);
        post.position.set(sx, (tankH + 0.18) * 0.5, sz);
        post.castShadow = true;
        this.group.add(post);
      }
    }

    // 东壁双精密折光窗口黄铜框：主折光口 z∈[-1.60,-1.00] 与排液黑匣子口 z∈[-2.65,-2.20]
    for (const port of [
      { cz: -1.3, w: 0.6, color: 0xd4a259 },
      { cz: -2.425, w: 0.45, color: 0x38bdf8 },
    ]) {
      const portMat = port.color === 0xd4a259 ? brassMat : new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        metalness: 0.78,
        roughness: 0.22,
        emissive: new THREE.Color(0x0284c7),
        emissiveIntensity: 0.45,
      });
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, port.w + 0.08), portMat);
      topBar.position.set(tCfg.xMax, config.opticPlaneY + 0.24, port.cz);
      const botBar = topBar.clone();
      botBar.position.y = config.opticPlaneY - 0.24;
      this.group.add(topBar, botBar);
    }

    // 槽内可升降高折射率辐射屏蔽液 (n=1.50 液面 Y=1.74m 浸没激光；排液 n=1.00 液面降至 Y=0.30m)
    const fluidMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      emissive: new THREE.Color(0x0369a1),
      emissiveIntensity: 0.32,
      roughness: 0.08,
      metalness: 0.02,
      transparent: true,
      opacity: 0.42,
      ior: 1.5,
      depthWrite: false,
    });
    const fluidMesh = new THREE.Mesh(new THREE.BoxGeometry(tankW - 0.05, 1.0, tankD - 0.05), fluidMat);
    const meniscusMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(tankW - 0.05, tankD - 0.05),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    meniscusMesh.rotation.x = -Math.PI / 2;
    const initTopY = tCfg.initFilled ? 1.74 : 0.3;
    fluidMesh.scale.y = Math.max(0.08, initTopY - 0.15);
    fluidMesh.position.set(tankCx, 0.15 + fluidMesh.scale.y * 0.5, tankCz);
    meniscusMesh.position.set(tankCx, initTopY, tankCz);
    this.group.add(fluidMesh, meniscusMesh);

    // 3. 液槽西南角 3D 实体注排液手轮阀门台
    const valveGroup = new THREE.Group();
    valveGroup.name = 'RIG_TANK_VALVE';
    valveGroup.position.set(tCfg.xMin - 0.46, 0, tCfg.zMax - 0.35);
    const vPed = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.05, 14), steelMat);
    vPed.position.y = 0.525;
    valveGroup.add(vPed);

    const valveWheel = new THREE.Group();
    valveWheel.position.set(0, 1.12, 0);
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.032, 12, 28), brassMat);
    wheelRim.rotation.x = Math.PI / 2;
    const spoke1 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), brassMat);
    spoke1.rotation.z = Math.PI / 2;
    const spoke2 = spoke1.clone();
    spoke2.rotation.y = Math.PI / 2;
    valveWheel.add(wheelRim, spoke1, spoke2);
    valveGroup.add(valveWheel);

    const valveBadgeCanvas = document.createElement('canvas');
    valveBadgeCanvas.width = 320;
    valveBadgeCanvas.height = 64;
    const valveBadgeTex = new THREE.CanvasTexture(valveBadgeCanvas);
    valveBadgeTex.colorSpace = THREE.SRGBColorSpace;
    const vSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: valveBadgeTex, transparent: true, depthTest: false }),
    );
    vSprite.position.set(0, 1.56, 0);
    vSprite.scale.set(1.38, 0.28, 1);
    valveGroup.add(vSprite);

    const vHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 1.45, 14),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    vHit.position.y = 0.75;
    vHit.userData.interactiveKind = 'refract_tank_valve';
    vHit.userData.deviceId = tCfg.id;
    valveGroup.add(vHit);
    this.customInteractiveMeshes.push(vHit);
    this.group.add(valveGroup);

    // 4. 断桥深渊沟槽警示带 (x ∈ [3.75, 4.65]) + 5 顶点 ExtrudeGeometry 1:1 弯曲重石英导光晶柱
    const chasmFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 10.2),
      new THREE.MeshStandardMaterial({
        color: 0x030712,
        roughness: 0.9,
        emissive: new THREE.Color(0x0f172a),
        emissiveIntensity: 0.3,
      }),
    );
    chasmFloor.rotation.x = -Math.PI / 2;
    chasmFloor.position.set(4.2, 0.012, -0.2);
    this.group.add(chasmFloor);

    // 关键几何映射：Shape(v.x, -v.z) 经 rotateX(-PI/2) 后精确落于世界 (v.x, y, +v.z)，误差 0.000 mm
    const qShape = new THREE.Shape();
    qCfg.vertices.forEach((v, idx) => {
      if (idx === 0) qShape.moveTo(v.x, -v.z);
      else qShape.lineTo(v.x, -v.z);
    });
    qShape.closePath();

    const qHeight = 0.72;
    const qGeom = new THREE.ExtrudeGeometry(qShape, { depth: qHeight, bevelEnabled: false });
    qGeom.rotateX(-Math.PI / 2);

    const quartzMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      metalness: 0.05,
      roughness: 0.04,
      transmission: 0.84,
      thickness: 0.65,
      ior: qCfg.nQuartz,
      clearcoat: 1.0,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.16,
    });
    const quartzMesh = new THREE.Mesh(qGeom, quartzMat);
    quartzMesh.name = `RIG_${qCfg.id}`;
    quartzMesh.position.y = config.opticPlaneY - qHeight * 0.5;
    this.group.add(quartzMesh);

    const qEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(qGeom),
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.78 }),
    );
    qEdges.position.y = quartzMesh.position.y;
    this.group.add(qEdges);

    // 45° 全反射导光斜面 (v3 -> v4) 高亮警示条与实时临界角铭牌
    const v3 = qCfg.vertices[3];
    const v4 = qCfg.vertices[4];
    const bevelMidX = (v3.x + v4.x) * 0.5;
    const bevelMidZ = (v3.z + v4.z) * 0.5;
    const bevelLen = Math.hypot(v4.x - v3.x, v4.z - v3.z);
    const bevelGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bevelPlane = new THREE.Mesh(new THREE.PlaneGeometry(bevelLen, qHeight + 0.04), bevelGlowMat);
    bevelPlane.position.set(bevelMidX, config.opticPlaneY, bevelMidZ);
    bevelPlane.rotation.y = -Math.atan2(v4.z - v3.z, v4.x - v3.x);
    this.group.add(bevelPlane);

    const quartzBadgeCanvas = document.createElement('canvas');
    quartzBadgeCanvas.width = 384;
    quartzBadgeCanvas.height = 72;
    const quartzBadgeTex = new THREE.CanvasTexture(quartzBadgeCanvas);
    quartzBadgeTex.colorSpace = THREE.SRGBColorSpace;
    const qSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: quartzBadgeTex, transparent: true, depthTest: false }),
    );
    qSprite.position.set(bevelMidX + 0.15, config.opticPlaneY + 0.68, bevelMidZ);
    qSprite.scale.set(1.65, 0.31, 1);
    this.group.add(qSprite);

    this.refractTankVisual = {
      tankId: tCfg.id,
      fluidMesh,
      meniscusMesh,
      valveWheel,
      valveBadgeCanvas,
      valveBadgeTex,
      quartzMat,
      bevelGlowMat,
      quartzBadgeCanvas,
      quartzBadgeTex,
      targetFluidTopY: initTopY,
      currentFluidTopY: initTopY,
      targetValveRad: 0,
      currentValveRad: 0,
      lastRenderKey: '',
    };
  }

  private syncRefractTankVisual(
    snapshot: ChamberInputSnapshot,
    result: PhysicsSolveResult<OpticsFieldPayload>,
  ): void {
    const rv = this.refractTankVisual;
    if (!rv) return;

    const filled = (snapshot.controls[rv.tankId]?.detentIndex ?? 1) > 0;
    rv.targetFluidTopY = filled ? 1.74 : 0.3;
    rv.targetValveRad = filled ? 0 : Math.PI * 1.5;

    const qStatus = result.fieldPayload.quartzStatus?.['QUARTZ-01'];
    const leaked = Boolean(qStatus?.leaked);
    const tirOk = Boolean(qStatus && qStatus.tirCount > 0 && !qStatus.leaked);
    const angleStr = qStatus?.internalAngleDeg !== null && qStatus?.internalAngleDeg !== undefined
      ? qStatus.internalAngleDeg.toFixed(1)
      : '--';

    const key = `${filled ? 1 : 0}|${leaked ? 1 : 0}|${tirOk ? 1 : 0}|${angleStr}`;
    if (key === rv.lastRenderKey) return;
    rv.lastRenderKey = key;

    // 1. 液槽阀门铭牌
    const vCtx = rv.valveBadgeCanvas.getContext('2d');
    if (vCtx) {
      vCtx.clearRect(0, 0, 320, 64);
      vCtx.fillStyle = filled ? 'rgba(12, 74, 110, 0.9)' : 'rgba(69, 26, 3, 0.9)';
      vCtx.strokeStyle = filled ? '#38bdf8' : '#f59e0b';
      vCtx.lineWidth = 3;
      vCtx.beginPath();
      vCtx.roundRect(6, 6, 308, 52, 10);
      vCtx.fill();
      vCtx.stroke();
      vCtx.font = 'bold 18px ui-monospace, Menlo, monospace';
      vCtx.fillStyle = filled ? '#e0f2fe' : '#fde68a';
      vCtx.textAlign = 'center';
      vCtx.textBaseline = 'middle';
      vCtx.fillText(filled ? '💧 已注液 n=1.50 [点击排液]' : '💧 已排液 n=1.00 [点击注液]', 160, 33);
      rv.valveBadgeTex.needsUpdate = true;
    }

    // 2. 石英全反射/漏光材质与临界角铭牌
    if (leaked) {
      rv.quartzMat.emissive.setHex(0xef4444);
      rv.quartzMat.emissiveIntensity = 0.72;
      rv.bevelGlowMat.color.setHex(0xef4444);
      rv.bevelGlowMat.opacity = 0.75;
    } else if (tirOk) {
      rv.quartzMat.emissive.setHex(0x22c55e);
      rv.quartzMat.emissiveIntensity = 0.92;
      rv.bevelGlowMat.color.setHex(0x34d399);
      rv.bevelGlowMat.opacity = 0.55;
    } else {
      rv.quartzMat.emissive.setHex(0x38bdf8);
      rv.quartzMat.emissiveIntensity = 0.16;
      rv.bevelGlowMat.color.setHex(0x38bdf8);
      rv.bevelGlowMat.opacity = 0.18;
    }

    const qCtx = rv.quartzBadgeCanvas.getContext('2d');
    if (qCtx) {
      qCtx.clearRect(0, 0, 384, 72);
      const stroke = leaked ? '#f87171' : tirOk ? '#4ade80' : '#7dd3fc';
      qCtx.fillStyle = leaked ? 'rgba(127, 29, 29, 0.92)' : 'rgba(15, 23, 42, 0.88)';
      qCtx.strokeStyle = stroke;
      qCtx.lineWidth = 3;
      qCtx.beginPath();
      qCtx.roundRect(6, 6, 372, 60, 10);
      qCtx.fill();
      qCtx.stroke();
      qCtx.font = 'bold 18px ui-monospace, Menlo, monospace';
      qCtx.fillStyle = stroke;
      qCtx.textAlign = 'center';
      qCtx.textBaseline = 'middle';
      const label = leaked
        ? `⚠ θ_i=${angleStr}° < 40.49° 折射漏光!`
        : tirOk
          ? `✓ θ_i=${angleStr}° > 40.49° 全反射锁能!`
          : 'QUARTZ n=1.54 · 临界角 θ_c=40.49°';
      qCtx.fillText(label, 192, 37);
      rv.quartzBadgeTex.needsUpdate = true;
    }
  }

  // ==================== OPT-08 赫利俄斯主焦室 3D 透镜导轨与 Q7B 脉冲总闸总成 ====================
  private async initLensRailChamber(
    loader: V2AssetLoader,
    config: OpticsChamberConfig,
    blackboxProto: THREE.Object3D | null,
  ): Promise<void> {
    const rail = config.lensRail!;
    const [lensGltf, airlockGltf] = await Promise.all([
      loader.loadModel('L3_hunyuan_lens_assembly.glb'),
      loader.loadModel('L3_hunyuan_airlock_stargate.glb'),
    ]);
    const protoScene = lensGltf.scene;
    const protoRail = protoScene.getObjectByName('OPTICAL_RAIL_BASE');
    const protoConcave = protoScene.getObjectByName('LENS_CARRIAGE_CONCAVE');
    const protoConvex = protoScene.getObjectByName('LENS_CARRIAGE_CONVEX');
    const protoLever = protoScene.getObjectByName('PULSE_LEVER_HANDLE');

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x162032, metalness: 0.84, roughness: 0.28 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a259, metalness: 0.88, roughness: 0.24 });
    const hitInvisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    // 辅助函数：克隆拆分透镜滑架，归零局部 Z 偏移并绕 +Y 旋转 +90° 使其镜面垂直于 +X 光轴、光心精确落于 Y=1.350m
    const cloneAlignedCarriage = (kind: 'concave' | 'convex', scale = 1.0): THREE.Group => {
      const wrap = new THREE.Group();
      const src = kind === 'concave' ? protoConcave : protoConvex;
      if (src) {
        const cloned = src.clone(true);
        cloned.position.set(0, 0, 0);
        cloned.rotation.set(0, Math.PI * 0.5, 0);
        cloned.scale.setScalar(scale);
        cloned.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            if (o.name === 'OPTIC_LENS_CONCAVE' || o.name === 'OPTIC_LENS_CONVEX') {
              o.material = new THREE.MeshPhysicalMaterial({
                color: kind === 'concave' ? 0xbae6fd : 0xfef3c7,
                metalness: 0.05,
                roughness: 0.04,
                transmission: 0.86,
                thickness: 0.16,
                ior: kind === 'concave' ? 1.52 : 1.58,
                clearcoat: 1.0,
                emissive: new THREE.Color(kind === 'concave' ? 0x38bdf8 : 0xf59e0b),
                emissiveIntensity: 0.22,
              });
            }
          }
        });
        wrap.add(cloned);
      }
      return wrap;
    };

    // 1. 发射器 EMIT-08 + 沿 +X 轴铺设的 4 段重型精密光学导轨基座 (旋转 +90° 对齐 +X)
    this.buildEmitter(config);
    if (protoRail) {
      for (const rx of [-3.7, -1.65, 0.4, 2.35]) {
        const seg = protoRail.clone(true);
        seg.position.set(rx, 0, rail.opticalAxisZ);
        seg.rotation.set(0, Math.PI * 0.5, 0);
        seg.scale.set(1.0, config.opticPlaneY / 1.35, 1.0);
        seg.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        this.group.add(seg);
      }
    }

    // 2. 第一段扩束准直双插槽 (LENS-SLOT-1 @ -3.6m, LENS-SLOT-2 @ -2.4m) + 中央吸光柱 (-3.0m) + 物方定标光阑 (-1.6m)
    const buildSlot = (slotId: string, worldX: number): LensSlotVisual => {
      const g = new THREE.Group();
      g.name = `RIG_${slotId}`;
      g.position.set(worldX, config.opticPlaneY, rail.opticalAxisZ);

      const emptyRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.022, 12, 32), brassMat);
      emptyRing.rotation.y = Math.PI * 0.5;
      const concaveCarriage = cloneAlignedCarriage('concave', 0.96);
      const convexCarriage = cloneAlignedCarriage('convex', 0.96);
      concaveCarriage.visible = false;
      convexCarriage.visible = false;
      g.add(emptyRing, concaveCarriage, convexCarriage);

      const badgeCanvas = document.createElement('canvas');
      badgeCanvas.width = 300;
      badgeCanvas.height = 64;
      const badgeTex = new THREE.CanvasTexture(badgeCanvas);
      badgeTex.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false }),
      );
      sprite.position.set(0, 0.62, 0);
      sprite.scale.set(1.28, 0.27, 1);
      g.add(sprite);

      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 16), hitInvisibleMat);
      hit.userData.interactiveKind = 'lens_slot';
      hit.userData.deviceId = slotId;
      g.add(hit);
      this.customInteractiveMeshes.push(hit);
      this.group.add(g);

      return {
        slotId,
        emptyRing,
        concaveCarriage,
        convexCarriage,
        badgeCanvas,
        badgeTex,
        lastMode: '',
      };
    };

    const slot1 = buildSlot(rail.slot1ControlId, rail.slot1X);
    const slot2 = buildSlot(rail.slot2ControlId, rail.slot2X);

    // 中央遮光吸光芯柱 PILLAR-ABS-01 (x = -3.0m)
    const absGroup = new THREE.Group();
    absGroup.position.set(rail.absorberX, 0, rail.opticalAxisZ);
    const absStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, config.opticPlaneY, 12), steelMat);
    absStem.position.y = config.opticPlaneY * 0.5;
    const absCore = new THREE.Mesh(
      new THREE.CylinderGeometry(rail.absorberRadiusMeters, rail.absorberRadiusMeters, 0.22, 20),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.92, metalness: 0.2 }),
    );
    absCore.rotation.z = Math.PI * 0.5;
    absCore.position.y = config.opticPlaneY;
    const absorberRingMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: new THREE.Color(0xef4444),
      emissiveIntensity: 1.1,
    });
    const absRing = new THREE.Mesh(
      new THREE.TorusGeometry(rail.absorberRadiusMeters + 0.018, 0.015, 10, 24),
      absorberRingMat,
    );
    absRing.rotation.y = Math.PI * 0.5;
    absRing.position.y = config.opticPlaneY;
    absGroup.add(absStem, absCore, absRing);
    this.group.add(absGroup);

    // 物方定标基准光阑 (x = rail.objectReticleX = -1.60m, u = 0 起点)
    const reticleGroup = new THREE.Group();
    reticleGroup.position.set(rail.objectReticleX, config.opticPlaneY, rail.opticalAxisZ);
    const retRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.024, 12, 36), brassMat);
    retRing.rotation.y = Math.PI * 0.5;
    reticleGroup.add(retRing);
    this.group.add(reticleGroup);

    // 3. 实体 F (0.80m) / 2F (1.60m) / 3F (2.40m) 黄铜立式刻度铭牌
    for (const mark of [
      { u: rail.mainFocalMeters, text: 'F (0.80m)', color: '#fbbf24' },
      { u: rail.mainFocalMeters * 2, text: '2F (1.60m · DC-08)', color: '#38bdf8' },
      { u: rail.mainFocalMeters * 3, text: '3F (2.40m · 缩聚)', color: '#4ade80' },
    ]) {
      const mx = rail.objectReticleX + mark.u;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.95), brassMat);
      tick.position.set(mx, 0.72, rail.opticalAxisZ);
      this.group.add(tick);

      const mc = document.createElement('canvas');
      mc.width = 256;
      mc.height = 56;
      const mCtx = mc.getContext('2d');
      if (mCtx) {
        mCtx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        mCtx.strokeStyle = mark.color;
        mCtx.lineWidth = 3;
        mCtx.beginPath();
        mCtx.roundRect(4, 4, 248, 48, 8);
        mCtx.fill();
        mCtx.stroke();
        mCtx.font = 'bold 19px ui-monospace, Menlo, monospace';
        mCtx.fillStyle = mark.color;
        mCtx.textAlign = 'center';
        mCtx.textBaseline = 'middle';
        mCtx.fillText(mark.text, 128, 29);
      }
      const mTex = new THREE.CanvasTexture(mc);
      mTex.colorSpace = THREE.SRGBColorSpace;
      const mSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: mTex, transparent: true }));
      mSprite.position.set(mx, 0.96, 0.62);
      mSprite.scale.set(1.02, 0.22, 1);
      this.group.add(mSprite);
    }

    // 4. 可沿导轨滑行的主聚焦凸透镜滑架 FOCUS-LENS-01 (f = +0.80m)
    const initU = rail.uMinMeters + rail.initUDetentIndex * rail.uStepMeters;
    const initFocusX = rail.objectReticleX + initU;
    const focusGroup = new THREE.Group();
    focusGroup.name = 'RIG_FOCUS_LENS_01';
    focusGroup.position.set(initFocusX, config.opticPlaneY, rail.opticalAxisZ);
    focusGroup.add(cloneAlignedCarriage('convex', 1.12));

    const focusBadgeCanvas = document.createElement('canvas');
    focusBadgeCanvas.width = 320;
    focusBadgeCanvas.height = 64;
    const focusBadgeTex = new THREE.CanvasTexture(focusBadgeCanvas);
    focusBadgeTex.colorSpace = THREE.SRGBColorSpace;
    const focusSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: focusBadgeTex, transparent: true, depthTest: false }),
    );
    focusSprite.position.set(0, 0.72, 0);
    focusSprite.scale.set(1.38, 0.28, 1);
    focusGroup.add(focusSprite);

    const focusHit = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.15, 0.88), hitInvisibleMat);
    focusHit.userData.interactiveKind = 'lens_focus_u';
    focusHit.userData.deviceId = rail.focusLensControlId;
    focusGroup.add(focusHit);
    this.customInteractiveMeshes.push(focusHit);
    this.group.add(focusGroup);

    // 5. 可沿导轨滑行的聚变点火靶屏 IGNITION-TARGET-01 (D ∈ [2.40, 4.40]m)
    const initD = rail.dMinMeters + rail.initDDetentIndex * rail.dStepMeters;
    const initScreenX = rail.objectReticleX + initD;
    const targetGroup = new THREE.Group();
    targetGroup.name = 'RIG_IGNITION_TARGET_01';
    targetGroup.position.set(initScreenX, config.opticPlaneY, rail.opticalAxisZ);

    const targetFrame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.86, 0.86), steelMat);
    targetFrame.position.x = 0.04;
    targetFrame.castShadow = true;
    const targetBezel = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.028, 14, 36), brassMat);
    targetBezel.rotation.y = Math.PI * 0.5;
    targetBezel.position.x = -0.032;
    targetGroup.add(targetFrame, targetBezel);

    const targetCanvas = document.createElement('canvas');
    targetCanvas.width = 512;
    targetCanvas.height = 512;
    const targetTex = new THREE.CanvasTexture(targetCanvas);
    targetTex.colorSpace = THREE.SRGBColorSpace;
    const targetPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.72),
      new THREE.MeshBasicMaterial({ map: targetTex }),
    );
    targetPlane.rotation.y = -Math.PI * 0.5;
    targetPlane.position.x = -0.038;
    targetGroup.add(targetPlane);

    const targetHit = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.15, 0.94), hitInvisibleMat);
    targetHit.userData.interactiveKind = 'lens_target_d';
    targetHit.userData.deviceId = rail.targetScreenControlId;
    targetGroup.add(targetHit);
    this.customInteractiveMeshes.push(targetHit);
    this.group.add(targetGroup);

    // 6. Q7B 高能脉冲激发总闸台 (PULSE_LEVER_HANDLE)
    const leverConsole = new THREE.Group();
    leverConsole.name = 'RIG_Q7B_PULSE_BREAKER';
    leverConsole.position.set(1.45, 0, 1.55);

    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 0.52), steelMat);
    consoleBox.position.y = 0.44;
    consoleBox.castShadow = true;
    const consoleTrim = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.56), brassMat);
    consoleTrim.position.y = 0.89;
    leverConsole.add(consoleBox, consoleTrim);

    const leverPivot = new THREE.Group();
    leverPivot.position.set(0, 0.9, 0);
    if (protoLever) {
      const leverMesh = protoLever.clone(true);
      leverMesh.position.set(0, 0, 0);
      leverMesh.rotation.set(0, 0, 0);
      leverMesh.scale.setScalar(0.72);
      leverMesh.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
        }
      });
      leverPivot.add(leverMesh);
    } else {
      const fallbackArm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 12), brassMat);
      fallbackArm.position.y = 0.27;
      leverPivot.add(fallbackArm);
    }
    leverConsole.add(leverPivot);

    const leverBadgeCanvas = document.createElement('canvas');
    leverBadgeCanvas.width = 360;
    leverBadgeCanvas.height = 72;
    const leverBadgeTex = new THREE.CanvasTexture(leverBadgeCanvas);
    leverBadgeTex.colorSpace = THREE.SRGBColorSpace;
    const leverSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: leverBadgeTex, transparent: true, depthTest: false }),
    );
    leverSprite.position.set(0, 1.92, 0);
    leverSprite.scale.set(1.55, 0.31, 1);
    leverConsole.add(leverSprite);

    const leverArcLight = new THREE.PointLight(0xf59e0b, 0.0, 4.2);
    leverArcLight.position.set(0, 1.35, 0.25);
    leverConsole.add(leverArcLight);

    const leverHit = new THREE.Mesh(new THREE.BoxGeometry(0.88, 1.95, 0.82), hitInvisibleMat);
    leverHit.position.y = 0.98;
    leverHit.userData.interactiveKind = 'q7b_pulse_lever';
    leverConsole.add(leverHit);
    this.customInteractiveMeshes.push(leverHit);
    this.group.add(leverConsole);

    // 7. 主塔气闸星门 + 天顶聚变主光柱 + DC-08 2F 等大校准黑匣子座
    const gate = airlockGltf.scene.clone(true);
    gate.position.set(4.6, 0, 0);
    gate.scale.setScalar(0.95);
    gate.rotation.y = THREE.MathUtils.degToRad(270);
    this.airlockGearSun = gate.getObjectByName('GEAR_SUN') ?? null;
    this.airlockGearPlanet = gate.getObjectByName('GEAR_PLANET_1') ?? null;
    this.airlockRoot = gate;
    this.group.add(gate);

    const fusionBeamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.34, 11.2, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    fusionBeamMesh.position.set(2.0, 5.6, 0);
    fusionBeamMesh.visible = false;
    this.group.add(fusionBeamMesh);

    this.mountBlackBoxPedestal(blackboxProto, 0.0, -1.55, config.opticPlaneY, 90);

    this.lensRailVisual = {
      slot1,
      slot2,
      absorberRingMat,
      focusGroup,
      focusBadgeCanvas,
      focusBadgeTex,
      targetGroup,
      targetCanvas,
      targetTex,
      leverPivot,
      leverBadgeCanvas,
      leverBadgeTex,
      leverArcLight,
      fusionBeamMesh,
      targetFocusX: initFocusX,
      currentFocusX: initFocusX,
      targetScreenX: initScreenX,
      currentScreenX: initScreenX,
      leverTargetDeg: 0,
      leverCurrentDeg: 0,
      leverMisfireTimer: 0,
      ignitionLocked: false,
      lastRenderKey: '',
    };
  }

  private updateLensSlotVisual(vis: LensSlotVisual, idxLabel: string, mode: 'empty' | 'concave' | 'convex'): void {
    if (vis.lastMode === mode) return;
    vis.lastMode = mode;
    vis.emptyRing.visible = mode === 'empty';
    vis.concaveCarriage.visible = mode === 'concave';
    vis.convexCarriage.visible = mode === 'convex';

    const ctx = vis.badgeCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 300, 64);
      const color = mode === 'concave' ? '#38bdf8' : mode === 'convex' ? '#fbbf24' : '#94a3b8';
      const text =
        mode === 'concave'
          ? `${idxLabel}: 凹透镜 f=-0.60m`
          : mode === 'convex'
            ? `${idxLabel}: 凸透镜 f=+1.80m`
            : `${idxLabel}: 空槽 [点击装镜]`;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(6, 6, 288, 52, 10);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 18px ui-monospace, Menlo, monospace';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 150, 33);
      vis.badgeTex.needsUpdate = true;
    }
  }

  private syncLensRailVisual(result: PhysicsSolveResult<OpticsFieldPayload>, cleared: boolean): void {
    const lv = this.lensRailVisual;
    const lr = result.fieldPayload.imaging?.lensRail;
    const rail = this.config?.lensRail;
    if (!lv || !lr || !rail) return;

    this.updateLensSlotVisual(lv.slot1, '槽1', lr.slot1Lens);
    this.updateLensSlotVisual(lv.slot2, '槽2', lr.slot2Lens);

    lv.absorberRingMat.color.setHex(lr.bypassedAbsorber ? 0x22c55e : 0xef4444);
    lv.absorberRingMat.emissive.setHex(lr.bypassedAbsorber ? 0x22c55e : 0xef4444);
    lv.absorberRingMat.emissiveIntensity = lr.bypassedAbsorber ? 0.55 : 1.4;

    lv.targetFocusX = rail.objectReticleX + lr.uMeters;
    lv.targetScreenX = rail.objectReticleX + lr.uMeters + lr.vTargetMeters;

    if (cleared || lr.ignitionSuccess) {
      lv.ignitionLocked = true;
      lv.leverTargetDeg = 58;
    }

    const dMeters = lr.uMeters + lr.vTargetMeters;
    const key = `${lr.slot1Lens}|${lr.slot2Lens}|${lr.uMeters.toFixed(2)}|${dMeters.toFixed(2)}|${lr.imageType}|${lr.focusAligned ? 1 : 0}|${lr.equal2FCalibrated ? 1 : 0}|${cleared ? 1 : 0}`;
    if (key === lv.lastRenderKey) return;
    lv.lastRenderKey = key;

    // 1. 主聚焦凸透镜顶部物距铭牌
    const fCtx = lv.focusBadgeCanvas.getContext('2d');
    if (fCtx) {
      fCtx.clearRect(0, 0, 320, 64);
      const tag =
        lr.uMeters < rail.mainFocalMeters - 1e-3
          ? 'u < F 虚像区'
          : Math.abs(lr.uMeters - rail.mainFocalMeters) < 1e-3
            ? 'u = F 焦点界'
            : Math.abs(lr.uMeters - 2 * rail.mainFocalMeters) < 1e-3
              ? 'u = 2F 等大界'
              : lr.uMeters > 2 * rail.mainFocalMeters
                ? 'u > 2F 缩聚区'
                : 'F < u < 2F 放大区';
      const stroke = lr.uMeters > 2 * rail.mainFocalMeters ? '#4ade80' : lr.uMeters < rail.mainFocalMeters ? '#f87171' : '#fbbf24';
      fCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      fCtx.strokeStyle = stroke;
      fCtx.lineWidth = 3;
      fCtx.beginPath();
      fCtx.roundRect(6, 6, 308, 52, 10);
      fCtx.fill();
      fCtx.stroke();
      fCtx.font = 'bold 18px ui-monospace, Menlo, monospace';
      fCtx.fillStyle = stroke;
      fCtx.textAlign = 'center';
      fCtx.textBaseline = 'middle';
      fCtx.fillText(`u=${lr.uMeters.toFixed(2)}m (${tag})`, 160, 33);
      lv.focusBadgeTex.needsUpdate = true;
    }

    // 2. Q7B 脉冲拉杆顶部状态铭牌
    const lCtx = lv.leverBadgeCanvas.getContext('2d');
    if (lCtx) {
      lCtx.clearRect(0, 0, 360, 72);
      const stroke = cleared ? '#4ade80' : lr.focusAligned ? '#fbbf24' : '#94a3b8';
      lCtx.fillStyle = lr.focusAligned ? 'rgba(20, 83, 45, 0.9)' : 'rgba(15, 23, 42, 0.9)';
      lCtx.strokeStyle = stroke;
      lCtx.lineWidth = 3;
      lCtx.beginPath();
      lCtx.roundRect(6, 6, 348, 60, 10);
      lCtx.fill();
      lCtx.stroke();
      lCtx.font = 'bold 18px ui-monospace, Menlo, monospace';
      lCtx.fillStyle = stroke;
      lCtx.textAlign = 'center';
      lCtx.textBaseline = 'middle';
      const txt = cleared
        ? '✓ Q7B 主塔聚变已点火!'
        : lr.focusAligned
          ? '⚡ 4.0× 主焦锁定 [点击拉闸点火]'
          : '⚡ Q7B 脉冲总闸 (需先对准焦点)';
      lCtx.fillText(txt, 180, 37);
      lv.leverBadgeTex.needsUpdate = true;
    }

    // 3. 点火靶屏 512×512 实时聚能光斑画布
    const tCtx = lv.targetCanvas.getContext('2d');
    if (tCtx) {
      tCtx.fillStyle = '#070e1b';
      tCtx.fillRect(0, 0, 512, 512);

      // 十字准星与同心靶环
      tCtx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
      tCtx.lineWidth = 1.5;
      tCtx.beginPath();
      tCtx.moveTo(256, 28);
      tCtx.lineTo(256, 484);
      tCtx.moveTo(28, 256);
      tCtx.lineTo(484, 256);
      tCtx.stroke();

      // 2F 等大校准蓝环 (r = 104px)
      tCtx.strokeStyle = lr.equal2FCalibrated ? '#38bdf8' : 'rgba(56, 189, 248, 0.42)';
      tCtx.lineWidth = lr.equal2FCalibrated ? 5 : 2;
      tCtx.setLineDash([8, 6]);
      tCtx.beginPath();
      tCtx.arc(256, 256, 104, 0, Math.PI * 2);
      tCtx.stroke();

      // 4.0x 缩聚主焦金环 (r = 52px)
      tCtx.strokeStyle = lr.focusAligned ? '#4ade80' : 'rgba(212, 162, 89, 0.8)';
      tCtx.lineWidth = lr.focusAligned ? 6 : 3;
      tCtx.setLineDash([]);
      tCtx.beginPath();
      tCtx.arc(256, 256, 52, 0, Math.PI * 2);
      tCtx.stroke();

      // 实时光斑渲染
      if (!lr.collimated) {
        tCtx.fillStyle = 'rgba(239, 68, 68, 0.16)';
        tCtx.beginPath();
        tCtx.arc(256, 256, 138, 0, Math.PI * 2);
        tCtx.fill();
      } else if (lr.imageType === 'virtual' || lr.imageType === 'none_at_focus') {
        const grad = tCtx.createRadialGradient(256, 256, 24, 256, 256, 190);
        grad.addColorStop(0, 'rgba(248, 113, 113, 0.35)');
        grad.addColorStop(1, 'rgba(248, 113, 113, 0.02)');
        tCtx.fillStyle = grad;
        tCtx.beginPath();
        tCtx.arc(256, 256, 190, 0, Math.PI * 2);
        tCtx.fill();
      } else {
        const baseRad = Math.max(24, Math.min(185, 104 * (lr.magnification ?? 1) + lr.focusErrorMm * 0.22));
        const grad = tCtx.createRadialGradient(256, 256, 4, 256, 256, baseRad);
        if (lr.focusAligned) {
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.45, '#fde047');
          grad.addColorStop(1, 'rgba(245, 158, 11, 0.05)');
        } else if (lr.equal2FCalibrated) {
          grad.addColorStop(0, '#e0f2fe');
          grad.addColorStop(0.6, 'rgba(56, 189, 248, 0.55)');
          grad.addColorStop(1, 'rgba(56, 189, 248, 0.04)');
        } else {
          grad.addColorStop(0, 'rgba(254, 243, 199, 0.85)');
          grad.addColorStop(1, 'rgba(245, 158, 11, 0.05)');
        }
        tCtx.fillStyle = grad;
        tCtx.beginPath();
        tCtx.arc(256, 256, baseRad, 0, Math.PI * 2);
        tCtx.fill();
      }

      // 屏面工程公式与聚能读数
      tCtx.font = 'bold 19px ui-monospace, Menlo, monospace';
      tCtx.fillStyle = '#7dd3fc';
      tCtx.textAlign = 'left';
      const vCompStr = lr.vComputedMeters !== null ? `${lr.vComputedMeters.toFixed(2)}m` : '∞/虚';
      tCtx.fillText(`u=${lr.uMeters.toFixed(2)}m  v_靶=${lr.vTargetMeters.toFixed(2)}m  v_理=${vCompStr}`, 18, 34);

      tCtx.font = 'bold 19px ui-monospace, Menlo, monospace';
      if (!lr.bypassedAbsorber) {
        tCtx.fillStyle = '#f87171';
        tCtx.fillText('⚠ 光束被吸光柱阻断 (需槽1凹透镜扩束)', 18, 484);
      } else if (!lr.collimated) {
        tCtx.fillStyle = '#fcd34d';
        tCtx.fillText('⚠ 扩束光未准直 (需槽2凸透镜准直)', 18, 484);
      } else if (lr.imageType === 'virtual') {
        tCtx.fillStyle = '#f87171';
        tCtx.fillText('⚠ u < F 成正立虚像 · 光线发散无法聚能!', 18, 484);
      } else if (lr.imageType === 'none_at_focus') {
        tCtx.fillStyle = '#fcd34d';
        tCtx.fillText('⚠ u = F 出射平行光 · 不汇聚成实像点', 18, 484);
      } else if (lr.focusAligned) {
        tCtx.fillStyle = '#4ade80';
        tCtx.fillText(`✓ ${lr.fluxDensityMultiplier.toFixed(1)}× 高能实像锁定 · 请拉 Q7B 总闸!`, 18, 484);
      } else if (lr.equal2FCalibrated) {
        tCtx.fillStyle = '#38bdf8';
        tCtx.fillText('◆ u=v=2F (1.0× 等大实像) · DC-08 已解码!', 18, 484);
      } else {
        tCtx.fillStyle = '#fcd34d';
        tCtx.fillText(`离焦误差 ${lr.focusErrorMm.toFixed(0)}mm · 通量 ${lr.fluxDensityMultiplier.toFixed(2)}× (需 ≥2.0×)`, 18, 484);
      }

      lv.targetTex.needsUpdate = true;
    }
  }

  private syncMirrorWallVisual(
    snapshot: ChamberInputSnapshot,
    result: PhysicsSolveResult<OpticsFieldPayload>,
  ): void {
    const mwv = this.mirrorWallVisual;
    const sym = this.config?.mirrorWallSymmetry;
    if (!mwv || !sym) return;

    const totalSlots = sym.gridCols * sym.gridRows;
    for (let i = 0; i < mwv.slotMats.length; i++) {
      mwv.slotMats[i].emissiveIntensity = 0.14;
      mwv.slotMats[i].emissive.setHex(0xd4a259);
    }

    for (const [bId, entry] of mwv.beaconMeshes.entries()) {
      const slotIdx = snapshot.controls[bId]?.detentIndex ?? 0;
      if (slotIdx >= 0 && slotIdx < totalSlots) {
        const sx = sym.gridOriginX + (slotIdx % sym.gridCols) * sym.gridSpacingMeters;
        const sz = sym.gridFirstRowZ + Math.floor(slotIdx / sym.gridCols) * sym.gridSpacingMeters;
        entry.targetPos.set(sx, 0, sz);
        // 检查该槽是否命中任一对称靶点
        const matched = sym.rearTargets.some(
          (t) => Math.hypot(sx - t.rearPos.x, sz - (2 * sym.mirrorPlaneZ - t.rearPos.z)) < 0.02,
        );
        entry.ringMat.color.setHex(matched ? 0x22c55e : 0xf59e0b);
        entry.ringMat.emissive.setHex(matched ? 0x22c55e : 0xf59e0b);
        mwv.slotMats[slotIdx].emissive.setHex(matched ? 0x22c55e : 0x38bdf8);
        mwv.slotMats[slotIdx].emissiveIntensity = matched ? 0.95 : 0.45;
      }
    }

    const calIdx = snapshot.controls[sym.calibrationStakeControlId]?.detentIndex ?? -1;
    if (calIdx >= 0 && calIdx < totalSlots) {
      const sx = sym.gridOriginX + (calIdx % sym.gridCols) * sym.gridSpacingMeters;
      const sz = sym.gridFirstRowZ + Math.floor(calIdx / sym.gridCols) * sym.gridSpacingMeters;
      mwv.calStakeTargetPos.set(sx, 0, sz);
      if (!mwv.calStakeVisible) {
        mwv.calStakeGroup.position.set(sx, 0, sz);
        mwv.calStakeVisible = true;
      }
      mwv.calStakeGroup.visible = true;
    } else {
      mwv.calStakeVisible = false;
      mwv.calStakeGroup.visible = false;
    }

    const rearPlaced = result.fieldPayload.imaging?.mirrorWall?.rearScreenPlaced ?? false;
    mwv.rearScreenTargetY = rearPlaced ? this.config!.opticPlaneY : 3.4;
  }

  private buildEmitter(config: OpticsChamberConfig): void {
    const emitGroup = new THREE.Group();
    emitGroup.name = 'RIG_EMIT_01';
    emitGroup.position.set(config.emitter.pos.x, 0, config.emitter.pos.z);
    emitGroup.rotation.y = THREE.MathUtils.degToRad(config.emitter.dirDeg);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.78,
      roughness: 0.3,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a259,
      metalness: 0.85,
      roughness: 0.26,
    });

    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.42, config.opticPlaneY - 0.12, 16),
      bodyMat,
    );
    ped.position.y = (config.opticPlaneY - 0.12) * 0.5;
    ped.castShadow = true;
    emitGroup.add(ped);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.72, 20), bodyMat);
    barrel.rotation.z = -Math.PI / 2;
    barrel.position.set(0.08, config.opticPlaneY, 0);
    emitGroup.add(barrel);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 12, 24), brassMat);
    collar.rotation.y = Math.PI / 2;
    collar.position.set(0.42, config.opticPlaneY, 0);
    emitGroup.add(collar);

    const shutterGeom = new THREE.CylinderGeometry(0.17, 0.17, 0.05, 16);
    shutterGeom.rotateZ(-Math.PI / 2);
    const shutterMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.75,
      roughness: 0.32,
      emissive: new THREE.Color(0xdc2626),
      emissiveIntensity: 0.8,
    });
    this.emitterShutter = new THREE.Mesh(shutterGeom, shutterMat);
    this.emitterShutter.position.set(0.47, config.opticPlaneY, 0);
    this.emitterShutter.visible = false;
    emitGroup.add(this.emitterShutter);

    this.emitterGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xfff7ed),
      emissiveIntensity: 3.2,
    });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), this.emitterGlowMat);
    lens.rotation.y = Math.PI / 2;
    lens.position.set(0.445, config.opticPlaneY, 0);
    emitGroup.add(lens);

    this.group.add(emitGroup);
  }

  setMirrorTargetAngle(mirrorId: string, angleDeg: number, triggerClickAnim = true): void {
    const h = this.mirrors.get(mirrorId);
    if (!h) return;
    if (triggerClickAnim && Math.abs(h.targetDeg - angleDeg) > 0.1) {
      h.pawlKick = 1.0;
    }
    h.targetDeg = angleDeg;
  }

  setFocusedMirror(mirrorId: string | null): void {
    for (const [id, h] of this.mirrors.entries()) {
      h.focused = id === mirrorId;
      if (!h.focused) {
        h.hoveredPart = null;
        h.activeDragging = false;
      }
    }
  }

  setHoverState(mirrorId: string | null, part: MirrorHitPart | null, activeDragging: boolean): void {
    for (const [id, h] of this.mirrors.entries()) {
      if (id === mirrorId) {
        h.hoveredPart = part;
        h.activeDragging = activeDragging;
      } else {
        h.hoveredPart = null;
        h.activeDragging = false;
      }
    }
  }

  setIdleGuideActive(active: boolean): void {
    this.idleGuideActive = active;
  }

  /**
   * 同步物理求解结果与控制快照到全部 3D 仪器状态
   */
  syncSolveResult(
    result: PhysicsSolveResult<OpticsFieldPayload>,
    overloadLocked: boolean,
    cleared: boolean,
    blackboxUnlocked: boolean,
    snapshot?: ChamberInputSnapshot,
    permanentSubObjectives: string[] = [],
  ): void {
    this.overloadActive = overloadLocked || result.fieldPayload.overloadHit;
    if (this.emitterShutter) {
      this.emitterShutter.visible = overloadLocked;
    }
    if (this.emitterGlowMat) {
      this.emitterGlowMat.emissiveIntensity = overloadLocked ? 0.2 : 3.2;
    }

    const energizedSet = new Set(result.energizedDevices.map((d) => d.deviceId));
    for (const [id, h] of this.mirrors.entries()) {
      h.energized = energizedSet.has(id) ? 1.0 : 0.0;
    }

    if (this.prismGlowMat) {
      this.prismGlowMat.emissiveIntensity = result.fieldPayload.prismEnergized ? 0.85 : 0.1;
    }

    for (const [recId, mat] of this.mainReceptorMats.entries()) {
      const recActive = Boolean(result.objectives.subObjectives[recId]) || cleared;
      mat.emissiveIntensity = recActive ? 3.4 : 0.45;
    }

    for (const [calId, mat] of this.calReceptorMats.entries()) {
      const calDone =
        permanentSubObjectives.includes(calId) || Boolean(result.objectives.subObjectives[calId]);
      mat.color.setHex(calDone ? 0x22c55e : 0xf59e0b);
      mat.emissive.setHex(calDone ? 0x22c55e : 0xf59e0b);
      mat.emissiveIntensity = calDone ? 2.6 : 0.45;
    }

    if (this.receptorMatB) {
      this.receptorMatB.emissiveIntensity =
        blackboxUnlocked || result.objectives.blackBoxIdsActivated.length > 0 ? 3.2 : 0.4;
    }

    // OPT-07 滤色闸门材质同步
    if (this.filterGates.size > 0 && snapshot) {
      const modes = ['ALL', 'R', 'G', 'B'] as const;
      const blockedIds = result.fieldPayload.filterBlockedIds ?? [];
      for (const [fId, vis] of this.filterGates.entries()) {
        const idx = ((snapshot.controls[fId]?.detentIndex ?? 0) % 4 + 4) % 4;
        this.updateFilterVisual(vis, modes[idx], blockedIds.includes(fId));
      }
    }

    // OPT-02 小孔成像视觉同步
    if (this.pinholeVisual) {
      this.syncPinholeVisual(result);
    }

    // OPT-04 平面镜对称网格同步
    if (this.mirrorWallVisual && snapshot) {
      this.syncMirrorWallVisual(snapshot, result);
    }

    // OPT-05 Q6B 可装卸器材卡口同步
    if (this.q6bSockets.size > 0 && snapshot) {
      this.syncQ6bMountableVisuals(snapshot);
    }

    // OPT-06 折射液槽与石英全反射临界角同步
    if (this.refractTankVisual && snapshot) {
      this.syncRefractTankVisual(snapshot, result);
    }

    // OPT-08 透镜导轨与 Q7B 点火靶同步
    if (this.lensRailVisual) {
      this.syncLensRailVisual(result, cleared);
    }

    this.airlockTargetOpen = cleared ? 1.0 : 0.0;
    this.blackboxTargetRise = blackboxUnlocked ? 1.0 : 0.0;
  }

  private applyRigRotation(h: MirrorRigHandle, deg: number): void {
    const rad = THREE.MathUtils.degToRad(deg);
    if (h.kind === 'prism') {
      // PRISM_PIVOT 顶角 +180° 对齐求解器 -Z 基准顶角
      if (h.mirrorPivot) {
        h.mirrorPivot.rotation.y = THREE.MathUtils.degToRad(deg + 180);
      }
      return;
    }
    if (h.mirrorPivot) {
      h.mirrorPivot.rotation.y = rad + Math.PI * 0.5;
    }
    if (h.gearSun) {
      h.gearSun.rotation.y = rad * 2.0;
    }
    if (h.gearPlanet1) {
      h.gearPlanet1.rotation.y = -rad * 5.0;
    }
    if (h.gearPlanet2) {
      h.gearPlanet2.rotation.y = -rad * 5.0;
    }
  }

  update(dt: number, elapsed: number, dialDamping = 0.18): void {
    const normDamp = THREE.MathUtils.clamp((dialDamping - 0.05) / 0.35, 0, 1);
    const smoothRate = 28.0 * Math.pow(4.5 / 28.0, normDamp);

    for (const h of this.mirrors.values()) {
      const wrap = h.wrapDeg;
      const halfWrap = wrap * 0.5;
      const diff = (((h.targetDeg - h.currentDeg + wrap + halfWrap) % wrap) + wrap) % wrap - halfWrap;
      if (Math.abs(diff) < 0.02) {
        h.currentDeg = h.targetDeg;
      } else {
        h.currentDeg = (((h.currentDeg + diff * Math.min(1, dt * smoothRate)) % wrap) + wrap) % wrap;
      }
      this.applyRigRotation(h, h.currentDeg);

      if (h.pawlKick > 0) {
        h.pawlKick = Math.max(0, h.pawlKick - dt * 7.5);
        if (h.ratchetPawl) {
          h.ratchetPawl.rotation.z = Math.sin(h.pawlKick * Math.PI) * 0.24;
        }
      }

      if (h.waveguideMat) {
        const isFrameHi = h.hoveredPart === 'frame';
        const baseGlow = h.energized > 0.5 ? 1.2 + 0.2 * Math.sin(elapsed * 5.5) : 0.06;
        const targetGlow = isFrameHi ? (h.activeDragging ? 1.85 : 1.4) : baseGlow;
        h.waveguideMat.emissive.setHex(0x38bdf8);
        h.waveguideMat.emissiveIntensity +=
          (targetGlow - h.waveguideMat.emissiveIntensity) * Math.min(1, dt * 10);
      }

      const ringMat = h.vernierRing.material as THREE.MeshStandardMaterial;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2);
      const isVernierHi = h.hoveredPart === 'vernier';
      if (isVernierHi) {
        ringMat.emissive.setHex(0xfbbf24);
        ringMat.emissiveIntensity = h.activeDragging ? 1.25 : 0.85 + 0.12 * pulse;
      } else if (this.idleGuideActive && h.id === 'MIR-01') {
        ringMat.emissive.setHex(0x38bdf8);
        ringMat.emissiveIntensity = 0.55 + 0.45 * pulse;
      } else {
        ringMat.emissive.setHex(0xd4a259);
        ringMat.emissiveIntensity = h.focused
          ? 0.32 + 0.12 * pulse
          : h.id === 'MIR-01' || h.kind === 'prism'
            ? 0.16 + 0.14 * pulse
            : 0.06;
      }

      if (h.guideHaloMesh) {
        h.guideHaloMesh.visible = this.idleGuideActive;
        if (this.idleGuideActive) {
          const wave = (elapsed * 0.75) % 1.0;
          const sc = 1.0 + wave * 0.38;
          h.guideHaloMesh.scale.set(sc, sc, 1);
          (h.guideHaloMesh.material as THREE.MeshBasicMaterial).opacity = (1.0 - wave) * 0.55;
        }
      }
    }

    // OPT-02 小孔导轨平滑阻尼更新
    if (this.pinholeVisual && this.config?.pinholeRig) {
      const pv = this.pinholeVisual;
      const rig = this.config.pinholeRig;
      const rate = Math.min(1, dt * 14);
      const sDiff = (((pv.targetSourceDeg - pv.currentSourceDeg + 540) % 360) + 360) % 360 - 180;
      pv.currentSourceDeg = (pv.currentSourceDeg + sDiff * rate + 360) % 360;
      pv.sourcePivot.rotation.x = THREE.MathUtils.degToRad(pv.currentSourceDeg);

      const wDiff = (((pv.targetWheelDeg - pv.currentWheelDeg + 540) % 360) + 360) % 360 - 180;
      pv.currentWheelDeg = (pv.currentWheelDeg + wDiff * rate + 360) % 360;
      pv.apertureWheel.rotation.x = THREE.MathUtils.degToRad(pv.currentWheelDeg);

      pv.currentScreenX += (pv.targetScreenX - pv.currentScreenX) * rate;
      pv.screenGroup.position.x = pv.currentScreenX;

      const curV = Math.max(0.2, pv.currentScreenX - rig.pinholeX);
      const coneRad = 0.16 * (curV / rig.uMeters);
      pv.frustumBack.scale.set(coneRad, curV, coneRad);
      pv.frustumBack.position.set(
        rig.pinholeX + curV * 0.5,
        this.config.opticPlaneY,
        rig.opticalAxisZ,
      );
    }

    // OPT-04 平面镜信标平滑吸附与选中高亮
    if (this.mirrorWallVisual) {
      const mwv = this.mirrorWallVisual;
      const rate = Math.min(1, dt * 15);
      for (const entry of mwv.beaconMeshes.values()) {
        entry.root.position.lerp(entry.targetPos, rate);
      }
      if (mwv.calStakeVisible) {
        mwv.calStakeGroup.position.lerp(mwv.calStakeTargetPos, rate);
      }
      mwv.rearScreenGroup.position.y += (mwv.rearScreenTargetY - mwv.rearScreenGroup.position.y) * Math.min(1, dt * 10);

      const selBeacon = mwv.beaconMeshes.get(mwv.selectedPieceId);
      if (selBeacon) {
        mwv.selectionRing.visible = true;
        mwv.selectionRing.position.x = selBeacon.root.position.x;
        mwv.selectionRing.position.z = selBeacon.root.position.z;
        const sc = 1.0 + 0.08 * Math.sin(elapsed * 5.0);
        mwv.selectionRing.scale.set(sc, sc, 1);
      } else if (mwv.selectedPieceId === 'CAL-STAKE-01' && mwv.calStakeVisible) {
        mwv.selectionRing.visible = true;
        mwv.selectionRing.position.x = mwv.calStakeGroup.position.x;
        mwv.selectionRing.position.z = mwv.calStakeGroup.position.z;
      } else {
        mwv.selectionRing.visible = false;
      }
    }

    // OPT-06 屏蔽液槽液面平滑升降与手轮旋转
    if (this.refractTankVisual && this.config?.refractTanks?.[0]) {
      const rv = this.refractTankVisual;
      const tCfg = this.config.refractTanks[0];
      const tankCx = (tCfg.xMin + tCfg.xMax) * 0.5;
      const tankCz = (tCfg.zMin + tCfg.zMax) * 0.5;
      const rate = Math.min(1, dt * 5.5);
      rv.currentFluidTopY += (rv.targetFluidTopY - rv.currentFluidTopY) * rate;
      const fluidH = Math.max(0.06, rv.currentFluidTopY - 0.15);
      rv.fluidMesh.scale.y = fluidH;
      rv.fluidMesh.position.set(tankCx, 0.15 + fluidH * 0.5, tankCz);
      rv.meniscusMesh.position.set(tankCx, rv.currentFluidTopY, tankCz);

      rv.currentValveRad += (rv.targetValveRad - rv.currentValveRad) * Math.min(1, dt * 9);
      rv.valveWheel.rotation.y = rv.currentValveRad;
    }

    // OPT-08 透镜导轨滑架平滑阻尼、Q7B 脉冲拉杆回弹与主聚变光柱动画
    if (this.lensRailVisual) {
      const lv = this.lensRailVisual;
      const rate = Math.min(1, dt * 14);
      lv.currentFocusX += (lv.targetFocusX - lv.currentFocusX) * rate;
      lv.focusGroup.position.x = lv.currentFocusX;

      lv.currentScreenX += (lv.targetScreenX - lv.currentScreenX) * rate;
      lv.targetGroup.position.x = lv.currentScreenX;

      if (lv.leverMisfireTimer > 0) {
        lv.leverMisfireTimer = Math.max(0, lv.leverMisfireTimer - dt);
        lv.leverArcLight.intensity = 4.5 + 3.5 * Math.sin(elapsed * 48);
        if (lv.leverMisfireTimer === 0 && !lv.ignitionLocked) {
          lv.leverTargetDeg = 0;
          lv.leverArcLight.intensity = 0;
        }
      } else if (lv.ignitionLocked) {
        lv.leverArcLight.intensity = 2.4 + 0.6 * Math.sin(elapsed * 6);
      }

      lv.leverCurrentDeg += (lv.leverTargetDeg - lv.leverCurrentDeg) * Math.min(1, dt * 14);
      lv.leverPivot.rotation.x = THREE.MathUtils.degToRad(lv.leverCurrentDeg);

      if (lv.ignitionLocked) {
        lv.fusionBeamMesh.visible = true;
        lv.fusionBeamMesh.position.x = lv.currentScreenX;
        const bMat = lv.fusionBeamMesh.material as THREE.MeshBasicMaterial;
        const targetOp = 0.58 + 0.14 * Math.sin(elapsed * 7.5);
        bMat.opacity += (targetOp - bMat.opacity) * Math.min(1, dt * 4.5);
        const pulseScale = 1.0 + 0.08 * Math.sin(elapsed * 9.0);
        lv.fusionBeamMesh.scale.set(pulseScale, 1, pulseScale);
      } else {
        lv.fusionBeamMesh.visible = false;
      }
    }

    // 过载传感器警戒灯脉冲
    if (this.overloadMat && this.overloadLight) {
      if (this.overloadActive) {
        const flash = 0.5 + 0.5 * Math.sin(elapsed * 24);
        this.overloadMat.emissive.setHex(0xef4444);
        this.overloadMat.emissiveIntensity = 1.5 + 2.2 * flash;
        this.overloadLight.color.setHex(0xef4444);
        this.overloadLight.intensity = 3.5 + 2.5 * flash;
      } else {
        const slow = 0.5 + 0.5 * Math.sin(elapsed * 2.5);
        this.overloadMat.emissive.setHex(0xf59e0b);
        this.overloadMat.emissiveIntensity = 0.22 + 0.22 * slow;
        this.overloadLight.color.setHex(0xf59e0b);
        this.overloadLight.intensity = 0.9 + 0.4 * slow;
      }
    }

    // 通关电磁气闸门齿轮咬合 + 开启演出
    this.airlockOpenProgress += (this.airlockTargetOpen - this.airlockOpenProgress) * Math.min(1, dt * 1.4);
    if (this.airlockGearSun) {
      this.airlockGearSun.rotation.z = this.airlockOpenProgress * Math.PI * 3.0;
    }
    if (this.airlockGearPlanet) {
      this.airlockGearPlanet.rotation.z = -this.airlockOpenProgress * Math.PI * 3.0;
    }
    if (this.airlockRoot && this.airlockOpenProgress > 0.01) {
      this.airlockRoot.position.y = this.airlockOpenProgress * 0.22;
    }

    // 隐藏黑匣子弹升旋转
    this.blackboxRiseProgress += (this.blackboxTargetRise - this.blackboxRiseProgress) * Math.min(1, dt * 2.4);
    if (this.blackboxRoot) {
      this.blackboxRoot.position.y = 0.45 + this.blackboxRiseProgress * 0.62;
      if (this.blackboxRiseProgress > 0.05) {
        this.blackboxRoot.rotation.y += dt * 0.65;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.blackboxAnchor = null;
    if (this.reflectorPool) {
      this.reflectorPool.dispose();
    }
    for (const fg of this.filterGates.values()) {
      fg.badgeTex.dispose();
    }
    this.filterGates.clear();
    for (const sk of this.q6bSockets.values()) {
      sk.badgeTex.dispose();
    }
    this.q6bSockets.clear();
    if (this.refractTankVisual) {
      this.refractTankVisual.valveBadgeTex.dispose();
      this.refractTankVisual.quartzBadgeTex.dispose();
      this.refractTankVisual = null;
    }
    if (this.lensRailVisual) {
      this.lensRailVisual.slot1.badgeTex.dispose();
      this.lensRailVisual.slot2.badgeTex.dispose();
      this.lensRailVisual.focusBadgeTex.dispose();
      this.lensRailVisual.targetTex.dispose();
      this.lensRailVisual.leverBadgeTex.dispose();
      this.lensRailVisual = null;
    }
    if (this.pinholeVisual) {
      this.pinholeVisual.apertureBadgeTex.dispose();
      this.pinholeVisual.screenTex.dispose();
      this.pinholeVisual = null;
    }
    this.mirrorWallVisual = null;
    this.mirrors.clear();
    this.interactiveMeshes.length = 0;
    this.customInteractiveMeshes.length = 0;
    this.mainReceptorMats.clear();
    this.calReceptorMats.clear();

    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      } else if (obj instanceof THREE.Sprite) {
        obj.material.map?.dispose();
        obj.material.dispose();
      }
    });
    this.group.clear();
  }
}

import type { PhysicsDiscipline, Vec2XZ, WavelengthKey } from './physics-contract';

export interface WavelengthSpec {
  key: Exclude<WavelengthKey, 'W'>;
  nm: number;
  nPrism: number;
}

export interface EmitterConfig {
  id: string;
  pos: Vec2XZ;
  dirDeg: number;
  wavelengths: WavelengthSpec[];
}

export interface MirrorConfig {
  id: string;
  label: string;
  pos: Vec2XZ;
  halfWidth: number;
  stepDeg: number;
  initAngleDeg: number;
  mainSolutionDeg: number;
  hiddenSolutionDeg?: number;
  /** Q6B 自由布设模式：为 true 时位置由 mountedSocketId 决定（null 表示收纳于器材舱） */
  mountable?: boolean;
  initSocketId?: string | null;
  isRedundant?: boolean;
}

export interface PrismConfig {
  id: string;
  center: Vec2XZ;
  sideLen: number;
  rotDeg: number;
  fixed: boolean;
  stepDeg?: number;
  initAngleDeg?: number;
  detentWrapDeg?: number;
  mainSolutionDeg?: number;
  hiddenSolutionDeg?: number;
}

export interface BeamSplitterConfig {
  id: string;
  label: string;
  pos: Vec2XZ;
  halfWidth: number;
  stepDeg: number;
  initAngleDeg: number;
  mainSolutionDeg: number;
  /** 分光透射/反射能量比，默认 0.5 */
  splitRatio?: number;
  /** 对称平板旋转周期（默认 180°） */
  detentWrapDeg?: number;
  mountable?: boolean;
  initSocketId?: string | null;
}

export interface EquipmentSocketConfig {
  id: string;
  label: string;
  pos: Vec2XZ;
}

export interface RefractTankConfig {
  id: string;
  label: string;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /** 注液状态折射率（如 1.50） */
  nFilled: number;
  /** 排液状态折射率（默认 1.00） */
  nDrained?: number;
  /** 初始状态是否注液（0=排液, 1=注液） */
  initFilled: boolean;
}

export interface QuartzGuideConfig {
  id: string;
  label: string;
  /** 凸多边形顶点序列（米制 XZ 平面） */
  vertices: Vec2XZ[];
  /** 石英介质折射率（如 1.54 -> 临界角 40.49°） */
  nQuartz: number;
  /** 监测全反射/漏光的关键斜面索引（对应 vertices[i] -> vertices[(i+1)%n]） */
  tirFaceIndex: number;
}

export type FilterBandMode = 'ALL' | 'R' | 'G' | 'B';

export interface ColorFilterGateConfig {
  id: string;
  label: string;
  pos: Vec2XZ;
  /** 滤光门面板法线方向角（度） */
  normalDeg: number;
  halfWidth: number;
  /** 0=ALL, 1=R, 2=G, 3=B */
  initMode: FilterBandMode;
  targetMode: FilterBandMode;
}

export interface PinholeRigConfig {
  sourceControlId: string;
  apertureControlId: string;
  screenControlId: string;
  opticalAxisZ: number;
  sourceX: number;
  pinholeX: number;
  /** 固定物距 u（米） */
  uMeters: number;
  /** 光源物理高度（米） */
  sourceHeightMeters: number;
  /** 屏幕导轨最小像距（米） */
  vMinMeters: number;
  /** 导轨步进（米） */
  vStepMeters: number;
  /** 导轨总档位数 */
  vDetentCount: number;
  initSourceOrientationDeg: number;
  initApertureIndex: 0 | 1 | 2;
  initScreenDetentIndex: number;
  /** 目标倒立像姿态角（度） */
  targetImageOrientationDeg: number;
  /** 主靶要求放大率（如 1.50） */
  targetMagnification: number;
  magnificationTolerance: number;
  /** 黑匣子副靶放大率（如 0.75） */
  blackBoxMagnification: number;
  /** 小孔径与大孔径（毫米） */
  smallApertureMm: number;
  largeApertureMm: number;
  maxSharpBlurMm: number;
}

export interface MirrorWallTargetSpec {
  id: string;
  rearPos: Vec2XZ;
  label: string;
}

export interface MirrorWallSymmetryConfig {
  mirrorPlaneZ: number;
  mirrorHalfWidth: number;
  gridCols: number;
  gridRows: number;
  gridSpacingMeters: number;
  gridOriginX: number;
  gridFirstRowZ: number;
  beaconControlIds: string[];
  initBeaconSlots: number[];
  rearTargets: MirrorWallTargetSpec[];
  rearScreenControlId: string;
  calibrationStakeControlId: string;
  hiddenRearTarget: MirrorWallTargetSpec;
}

export interface LensRailConfig {
  opticalAxisZ: number;
  emitterX: number;
  slot1ControlId: string;
  slot1X: number;
  absorberX: number;
  absorberRadiusMeters: number;
  slot2ControlId: string;
  slot2X: number;
  objectReticleX: number;
  focusLensControlId: string;
  targetScreenControlId: string;
  /** 扩束凹透镜焦距（负值，米） */
  concaveFocalMeters: number;
  /** 准直凸透镜焦距（正值，米） */
  collimatorFocalMeters: number;
  /** 入射光束半径（米） */
  inputBeamRadiusMeters: number;
  /** 主汇聚凸透镜焦距 f（米） */
  mainFocalMeters: number;
  uMinMeters: number;
  uStepMeters: number;
  uDetentCount: number;
  initUDetentIndex: number;
  /** 靶屏相对物面总距 D = u + v（米） */
  dMinMeters: number;
  dStepMeters: number;
  dDetentCount: number;
  initDDetentIndex: number;
  focusToleranceMm: number;
  /** 点火所需最小聚能倍率（1 / m^2，u > 2f 缩小实像时 > 1） */
  minIgnitionFluxMultiplier: number;
}

export type ChamberStarRule =
  | 'opt01_tutorial_ar_cal'
  | 'opt02_pinhole_precision'
  | 'opt03_overload_timer'
  | 'opt04_mirror_symmetry'
  | 'opt05_splitter_quota'
  | 'opt06_refract_tir'
  | 'opt07_dispersion_filter'
  | 'opt08_lens_pulse';

export interface WallSegmentConfig {
  id: string;
  a: Vec2XZ;
  b: Vec2XZ;
}

export interface WallBoxVisualConfig {
  id: string;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  height: number;
  occluder: boolean;
}

export interface OverloadZoneConfig {
  id: string;
  center: Vec2XZ;
  radius: number;
  lockSeconds: number;
}

export interface ReceiverConfig {
  id: string;
  label: string;
  pos: Vec2XZ;
  normalDeg: number;
  radius: number;
  acceptWavelength: WavelengthKey;
  acceptNm: number;
  maxAngleToleranceDeg: number;
  isMain: boolean;
  blackBoxId?: string;
  role?: 'main' | 'blackbox' | 'calibration';
  /** 要求入射光必须穿过对应单色窄带滤光片（OPT-07） */
  requireFilterBand?: Exclude<WavelengthKey, 'W'>;
}

export interface OpticsChamberConfig {
  chamberId: string;
  chapterId: string;
  title: string;
  code: string;
  discipline: PhysicsDiscipline;
  solverMode?: 'ray' | 'imaging';
  starRule?: ChamberStarRule;
  opticPlaneY: number;
  bounds: { xMin: number; xMax: number; zMin: number; zMax: number; height: number };
  softCrisisSeconds: number;
  holdToClearSeconds: number;
  emitter: EmitterConfig;
  mirrors: MirrorConfig[];
  prism?: PrismConfig;
  beamSplitters?: BeamSplitterConfig[];
  sockets?: EquipmentSocketConfig[];
  ratedDeviceQuota?: number;
  refractTanks?: RefractTankConfig[];
  quartzGuides?: QuartzGuideConfig[];
  colorFilters?: ColorFilterGateConfig[];
  pinholeRig?: PinholeRigConfig;
  mirrorWallSymmetry?: MirrorWallSymmetryConfig;
  lensRail?: LensRailConfig;
  walls: WallSegmentConfig[];
  wallBoxes: WallBoxVisualConfig[];
  overloads: OverloadZoneConfig[];
  receivers: ReceiverConfig[];
  archiveCardId: string;
  blackBoxId: string;
  /** OPT-08 Q7B 脉冲总闸模式：仅在拉闸激发瞬间判通关 */
  requiresPulseTrigger?: boolean;
}

export type PhysicsDiscipline =
  | 'optics'
  | 'acoustics'
  | 'thermal'
  | 'mechanics'
  | 'electromagnetism';

export type WavelengthKey = 'W' | 'R' | 'G' | 'B';

export interface Vec2XZ {
  x: number;
  z: number;
}

/** 1. 统一机械档位输入（极简可序列化，直接作为存档快照） */
export interface DeviceControlState {
  deviceId: string;
  /** 离散机械档位索引（如 5° 棘轮：0..71） */
  detentIndex: number;
  /** 可选第二自由度（俯仰角档位、焦距插槽等） */
  secondaryDetent?: number;
  /** 器材舱自由布设模式（Q6B）下的安装卡口 ID */
  mountedSocketId?: string | null;
}

export interface ChamberInputSnapshot {
  chamberId: string;
  discipline: PhysicsDiscipline;
  controls: Record<string, DeviceControlState>;
  pulseTriggered?: boolean;
}

/** 2. AR 战术全息目镜统一遥测数据层（Q8B 跨五章通用） */
export type ARTelemetryPrimitive =
  | { kind: 'normal_axis'; origin: [number, number, number]; dir: [number, number, number]; label: string }
  | {
      kind: 'angle_arc';
      center: [number, number, number];
      normalDir: [number, number, number];
      rayDir: [number, number, number];
      deg: number;
      tag: string;
    }
  | { kind: 'lidar_virtual_point'; pos: [number, number, number]; label: string }
  | { kind: 'hazard_sector'; center: [number, number, number]; radius: number; label: string }
  | { kind: 'target_badge'; pos: [number, number, number]; label: string; colorHex: number }
  | { kind: 'field_vector'; origin: [number, number, number]; vec: [number, number, number]; unit: string }
  | { kind: 'wave_spectrum'; pos: [number, number, number]; freqHz: number; amplitude: number }
  | { kind: 'thermal_node'; pos: [number, number, number]; tempC: number; phase: string };

/** 光学专属光路段（供 Q21 体积激光束与米氏散射粒子 Shader 消费） */
export interface OpticalRaySegment {
  from: [number, number, number];
  to: [number, number, number];
  dirDeg: number;
  wavelength: WavelengthKey;
  nm: number;
  energy: number;
  insidePrism: boolean;
  hitType:
    | 'wall'
    | 'mirror'
    | 'mirror_back'
    | 'prism_enter'
    | 'prism_exit'
    | 'splitter'
    | 'tank_enter'
    | 'tank_exit'
    | 'quartz_enter'
    | 'quartz_tir'
    | 'quartz_exit'
    | 'quartz_leak'
    | 'filter_pass'
    | 'filter_blocked'
    | 'lens'
    | 'pinhole'
    | 'screen'
    | 'overload'
    | 'receiver'
    | 'none';
}

export interface OpticalImpactPoint {
  pos: [number, number, number];
  normal: [number, number, number];
  kind:
    | 'mirror'
    | 'wall'
    | 'receiver'
    | 'overload'
    | 'prism'
    | 'splitter'
    | 'tank'
    | 'quartz'
    | 'filter'
    | 'lens'
    | 'screen';
  wavelength: WavelengthKey;
  deviceId?: string;
  activated?: boolean;
}

export interface QuartzGuideRuntimeStatus {
  entered: boolean;
  tirCount: number;
  leaked: boolean;
  internalAngleDeg: number | null;
  criticalAngleDeg: number;
}

export interface PinholeTelemetryData {
  uMeters: number;
  vMeters: number;
  magnification: number;
  sourceOrientationDeg: number;
  imageOrientationDeg: number;
  apertureMode: 'circle_small' | 'triangle_small' | 'square_large';
  blurCircleMm: number;
  isSharp: boolean;
  imageHeightMeters: number;
  mainMatched: boolean;
  blackBoxMatched: boolean;
}

export interface MirrorWallTelemetryData {
  matchedTargetCount: number;
  totalTargets: number;
  maxErrorMm: number;
  rearScreenPlaced: boolean;
  rearScreenPowerMw: number;
  virtualImageScreenBlocked: boolean;
  calibrationStakeMatched: boolean;
  virtualTargetPositions: Array<{ id: string; pos: [number, number, number] }>;
}

export interface LensRailTelemetryData {
  slot1Lens: 'empty' | 'concave' | 'convex';
  slot2Lens: 'empty' | 'concave' | 'convex';
  bypassedAbsorber: boolean;
  collimated: boolean;
  uMeters: number;
  vComputedMeters: number | null;
  vTargetMeters: number;
  focalLengthMeters: number;
  magnification: number | null;
  fluxDensityMultiplier: number;
  imageType:
    | 'real_reduced'
    | 'real_equal'
    | 'real_enlarged'
    | 'none_at_focus'
    | 'virtual'
    | 'blocked';
  focusErrorMm: number;
  focusAligned: boolean;
  equal2FCalibrated: boolean;
  pulseTriggered: boolean;
  ignitionSuccess: boolean;
}

export interface ImagingTelemetryData {
  mode: 'pinhole' | 'mirror_wall' | 'lens_rail';
  pinhole?: PinholeTelemetryData;
  mirrorWall?: MirrorWallTelemetryData;
  lensRail?: LensRailTelemetryData;
}

export interface OpticsFieldPayload {
  segments: OpticalRaySegment[];
  impacts: OpticalImpactPoint[];
  prismEnergized: boolean;
  receiverStatus: Record<
    string,
    { hit: boolean; wlMatch: boolean; aligned: boolean; errorMm: number; filterMatched?: boolean }
  >;
  overloadHit: boolean;
  overloadIds: string[];
  /** M2 扩展字段（向后兼容 OPT-03，均为可选） */
  branchCount?: number;
  tankFilled?: Record<string, boolean>;
  quartzStatus?: Record<string, QuartzGuideRuntimeStatus>;
  filterBlockedIds?: string[];
  mountedDeviceCount?: number;
  imaging?: ImagingTelemetryData;
}

/** 3. 确定性物理求解输出（同时驱动通关判定、AR 目镜与 Three.js 渲染同步） */
export interface PhysicsSolveResult<TFieldPayload = unknown> {
  discipline: PhysicsDiscipline;
  fieldPayload: TFieldPayload;
  arTelemetry: ARTelemetryPrimitive[];
  energizedDevices: Array<{ deviceId: string; level: number; harmonicStep: number }>;
  hazardsTriggered: Array<{ hazardId: string; lockSeconds: number }>;
  objectives: {
    mainActivated: boolean;
    mainErrorMm?: number;
    subObjectives: Record<string, boolean>;
    blackBoxIdsActivated: string[];
  };
}

/** 4. 跨板块统一求解器接口 */
export interface IPhysicsSolver<TConfig, TFieldPayload> {
  readonly discipline: PhysicsDiscipline;
  solve(config: TConfig, input: ChamberInputSnapshot): PhysicsSolveResult<TFieldPayload>;
}

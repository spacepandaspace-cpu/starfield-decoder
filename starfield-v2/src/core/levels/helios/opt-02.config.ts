import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot } from '../../types/physics-contract.ts';

/**
 * OPT-02 二号舱：针孔星象仪（小孔成像定量缩放 · 免计时）
 * 物理考点：小孔成像（倒立实像、像形取决于光源而非孔形、放大率 m = v / u）
 * - 光源 SRC-L01：4 姿态 (0°/90°/180°/270°)，小孔成 180° 倒立像；目标倒立像 270° => 光源须 90° (detent 1)
 * - 孔形盘 APERTURE-01：0=圆孔-小(合法清晰), 1=三角孔-小(合法清晰，破除误区), 2=方孔-大(弥散斑过糊拦截)
 * - 导轨屏 SCREEN-01：u = 1.20m，v ∈ [0.60, 2.40]m 步进 0.15m 共 13 档
 *   - 主靶 m = 1.50x => v = 1.80m (detent 8)
 *   - 隐藏黑匣子 DC-02 副靶 m = 0.75x => v = 0.90m (detent 2)
 */
export const OPT_02_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-02',
  chapterId: 'HELIOS',
  title: '针孔星象仪',
  code: 'OPT-02',
  discipline: 'optics',
  solverMode: 'imaging',
  starRule: 'opt02_pinhole_precision',
  opticPlaneY: 1.35,
  bounds: {
    xMin: -11.56,
    xMax: 11.56,
    zMin: -12.4,
    zMax: 11.56,
    height: 11.6,
  },
  softCrisisSeconds: 0,
  holdToClearSeconds: 0.4,
  emitter: {
    id: 'SRC-L01',
    pos: { x: -2.4, z: 0.0 },
    dirDeg: 0,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  mirrors: [],
  pinholeRig: {
    sourceControlId: 'SRC-L01',
    apertureControlId: 'APERTURE-01',
    screenControlId: 'SCREEN-01',
    opticalAxisZ: 0.0,
    sourceX: -2.4,
    pinholeX: -1.2,
    uMeters: 1.2,
    sourceHeightMeters: 0.24,
    vMinMeters: 0.6,
    vStepMeters: 0.15,
    vDetentCount: 13,
    initSourceOrientationDeg: 0,
    initApertureIndex: 0,
    initScreenDetentIndex: 4, // v = 1.20 m (m = 1.00x)
    targetImageOrientationDeg: 270,
    targetMagnification: 1.5,
    magnificationTolerance: 0.02,
    blackBoxMagnification: 0.75,
    smallApertureMm: 4.0,
    largeApertureMm: 45.0,
    maxSharpBlurMm: 15.0,
  },
  walls: [
    { id: 'WALL-N', a: { x: -11.56, z: -12.4 }, b: { x: 11.56, z: -12.4 } },
    { id: 'WALL-S', a: { x: -11.56, z: 11.56 }, b: { x: 11.56, z: 11.56 } },
    { id: 'WALL-W', a: { x: -11.56, z: -12.4 }, b: { x: -11.56, z: 11.56 } },
    { id: 'WALL-E', a: { x: 11.56, z: -12.4 }, b: { x: 11.56, z: 11.56 } },
  ],
  wallBoxes: [],
  overloads: [],
  receivers: [
    {
      id: 'REC-MAIN',
      label: '感光成像主靶 (m = 1.50x 倒立 L 像)',
      pos: { x: 0.6, z: 0.0 },
      normalDeg: 180,
      radius: 0.18,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 20,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-BB-02',
      label: '蓝光副定标靶框 (DC-02 · m = 0.75x)',
      pos: { x: -0.3, z: 0.0 },
      normalDeg: 180,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 20,
      isMain: false,
      blackBoxId: 'DC-02',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-02',
  blackBoxId: 'DC-02',
};

export function createInitialOpt02Snapshot(): ChamberInputSnapshot {
  const rig = OPT_02_CONFIG.pinholeRig!;
  return {
    chamberId: OPT_02_CONFIG.chamberId,
    discipline: OPT_02_CONFIG.discipline,
    controls: {
      [rig.sourceControlId]: { deviceId: rig.sourceControlId, detentIndex: 0 },
      [rig.apertureControlId]: { deviceId: rig.apertureControlId, detentIndex: rig.initApertureIndex },
      [rig.screenControlId]: { deviceId: rig.screenControlId, detentIndex: rig.initScreenDetentIndex },
    },
  };
}

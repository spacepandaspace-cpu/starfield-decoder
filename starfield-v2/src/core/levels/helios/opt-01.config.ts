import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot, DeviceControlState } from '../../types/physics-contract.ts';

const STANDARD_BOUNDS = {
  xMin: -11.56,
  xMax: 11.56,
  zMin: -12.4,
  zMax: 11.56,
  height: 11.6,
};

const STANDARD_WAVELENGTHS = [
  { key: 'R' as const, nm: 656, nPrism: 1.62 },
  { key: 'G' as const, nm: 546, nPrism: 1.66 },
  { key: 'B' as const, nm: 450, nPrism: 1.72 },
];

/**
 * OPT-01 一号舱：晨昏定日台（新手零文字闭环 · 免计时）
 * 物理考点：光的直线传播、遮挡成影、单镜平面反射（i = r）
 * - 中央机械遮挡柱 PILLAR-01 直接截断 EMIT-01 -> REC-MAIN 直线与初始 150° 反射光束
 * - 唯一主解：MIR-01 = 135° -> REC-MAIN (误差 0.000 mm)
 * - 3★ 校准解：MIR-01 = 120° -> REC-CAL-01 (永久记录，搭配 AR 目镜复核)
 * - 唯一隐藏解：MIR-01 = 225° -> REC-BB-01 (DC-01《晨昏值班日志》)
 */
export const OPT_01_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-01',
  chapterId: 'HELIOS',
  title: '晨昏定日台',
  code: 'OPT-01',
  discipline: 'optics',
  solverMode: 'ray',
  starRule: 'opt01_tutorial_ar_cal',
  opticPlaneY: 1.35,
  bounds: STANDARD_BOUNDS,
  softCrisisSeconds: 0,
  holdToClearSeconds: 0.4,
  emitter: {
    id: 'EMIT-01',
    pos: { x: -4.5, z: 1.5 },
    dirDeg: 0,
    wavelengths: STANDARD_WAVELENGTHS,
  },
  mirrors: [
    {
      id: 'MIR-01',
      label: '一号定日反射转台',
      pos: { x: -1.5, z: 1.5 },
      halfWidth: 0.44,
      stepDeg: 5,
      initAngleDeg: 150,
      mainSolutionDeg: 135,
      hiddenSolutionDeg: 225,
    },
  ],
  walls: [
    { id: 'WALL-N', a: { x: -11.56, z: -12.4 }, b: { x: 11.56, z: -12.4 } },
    { id: 'WALL-S', a: { x: -11.56, z: 11.56 }, b: { x: 11.56, z: 11.56 } },
    { id: 'WALL-W', a: { x: -11.56, z: -12.4 }, b: { x: -11.56, z: 11.56 } },
    { id: 'WALL-E', a: { x: 11.56, z: -12.4 }, b: { x: 11.56, z: 11.56 } },
    // 中央机械遮挡柱 PILLAR-01：截断 EMIT-01 -> REC-MAIN 直线与初始 150° 反射光束
    { id: 'PILLAR-01-N', a: { x: -3.2, z: -0.8 }, b: { x: -2.2, z: -0.8 } },
    { id: 'PILLAR-01-S', a: { x: -3.2, z: 0.2 }, b: { x: -2.2, z: 0.2 } },
    { id: 'PILLAR-01-W', a: { x: -3.2, z: -0.8 }, b: { x: -3.2, z: 0.2 } },
    { id: 'PILLAR-01-E', a: { x: -2.2, z: -0.8 }, b: { x: -2.2, z: 0.2 } },
  ],
  wallBoxes: [
    {
      id: 'PILLAR-01',
      xMin: -3.2,
      xMax: -2.2,
      zMin: -0.8,
      zMax: 0.2,
      height: 3.6,
      occluder: true,
    },
  ],
  overloads: [],
  receivers: [
    {
      id: 'REC-MAIN',
      label: '底层光电主接收腔 (广谱白光)',
      pos: { x: -1.5, z: -2.5 },
      normalDeg: 270,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 15,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-CAL-01',
      label: '次级校准传感器 (3★ 工程复核)',
      pos: { x: 0.1, z: -1.271281 },
      normalDeg: 240,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 15,
      isMain: false,
      role: 'calibration',
    },
    {
      id: 'REC-BB-01',
      label: '黑匣子光电锁 (DC-01)',
      pos: { x: -1.5, z: 4.7 },
      normalDeg: 90,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 15,
      isMain: false,
      blackBoxId: 'DC-01',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-01',
  blackBoxId: 'DC-01',
};

export function createInitialOpt01Snapshot(): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  for (const m of OPT_01_CONFIG.mirrors) {
    const normalizedDeg = ((m.initAngleDeg % 360) + 360) % 360;
    controls[m.id] = {
      deviceId: m.id,
      detentIndex: Math.round(normalizedDeg / m.stepDeg),
    };
  }
  return {
    chamberId: OPT_01_CONFIG.chamberId,
    discipline: OPT_01_CONFIG.discipline,
    controls,
  };
}

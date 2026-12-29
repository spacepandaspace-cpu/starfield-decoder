import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot, DeviceControlState } from '../../types/physics-contract.ts';

/**
 * OPT-06 六号舱：深海折射槽（斯涅尔定律 + 全反射临界角 · 270s）
 * 物理考点：
 * 1. 斯涅尔折射：空气 n1=1.00 -> 辐射屏蔽液槽 n2=1.50（注液 detent=1），向法线偏折穿越水下折光口；
 *    排液（detent=0, n=1.00）直线穿过打偏，直观打破“直瞄虚像”误区。
 * 2. 全反射临界角：石英导光柱 QUARTZ-01（n_q=1.54 -> θ_c = 40.49°）：
 *    - 主解 MIR-01=335°, TANK-01=1(注液), MIR-02=245° -> 石英斜面入射角 45.0° > 40.49° 触发全反射命中 REC-MAIN (误差 0.000 mm)
 *    - 漏光陷阱 MIR-02=240° -> 石英斜面入射角 38.53° < 40.49° 从石英壁折射漏出！
 * 3. 隐藏黑匣子 DC-06：排液状态 TANK-01=0, MIR-01=335° 直线穿过北侧隐蔽光口命中 REC-BB-06
 */
export const OPT_06_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-06',
  chapterId: 'HELIOS',
  title: '深海折射槽',
  code: 'OPT-06',
  discipline: 'optics',
  solverMode: 'ray',
  starRule: 'opt06_refract_tir',
  opticPlaneY: 1.35,
  bounds: {
    xMin: -11.56,
    xMax: 11.56,
    zMin: -12.4,
    zMax: 11.56,
    height: 11.6,
  },
  softCrisisSeconds: 270,
  holdToClearSeconds: 0.4,
  emitter: {
    id: 'EMIT-01',
    pos: { x: -2.8, z: 3.8 },
    dirDeg: 90,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  mirrors: [
    {
      id: 'MIR-01',
      label: '液槽入射转台',
      pos: { x: -2.8, z: 1.2 },
      halfWidth: 0.4,
      stepDeg: 5,
      initAngleDeg: 315,
      mainSolutionDeg: 335,
      hiddenSolutionDeg: 335,
    },
    {
      id: 'MIR-02',
      label: '石英耦合反射转台',
      pos: { x: 3.185298, z: -2.727792 },
      halfWidth: 0.32,
      stepDeg: 5,
      initAngleDeg: 260,
      mainSolutionDeg: 245,
    },
  ],
  refractTanks: [
    {
      id: 'TANK-01',
      label: '高折射率辐射屏蔽液槽 (n=1.50)',
      xMin: -1.5,
      xMax: 1.5,
      zMin: -3.2,
      zMax: 2.0,
      nFilled: 1.5,
      nDrained: 1.0,
      initFilled: true,
    },
  ],
  quartzGuides: [
    {
      id: 'QUARTZ-01',
      label: '弯曲石英导光晶柱 (n=1.54, θc=40.49°)',
      vertices: [
        { x: 2.685298, z: -1.0 },
        { x: 5.6, z: -1.0 },
        { x: 5.6, z: 0.5 },
        { x: 3.685298, z: 0.5 },
        { x: 2.685298, z: -0.5 },
      ],
      nQuartz: 1.54,
      tirFaceIndex: 3, // 45° 全反射导光斜面 (3.6853, 0.5) -> (2.6853, -0.5)
    },
  ],
  walls: [
    { id: 'WALL-N', a: { x: -11.56, z: -12.4 }, b: { x: 11.56, z: -12.4 } },
    { id: 'WALL-S', a: { x: -11.56, z: 11.56 }, b: { x: 11.56, z: 11.56 } },
    { id: 'WALL-W', a: { x: -11.56, z: -12.4 }, b: { x: -11.56, z: 11.56 } },
    { id: 'WALL-E', a: { x: 11.56, z: -12.4 }, b: { x: 11.56, z: 11.56 } },
    // 液槽后壁遮光隔板：仅留注液折光口 z∈[-1.60,-1.00] 与排液黑匣子口 z∈[-2.65,-2.20]
    { id: 'WALL-TANK-SOUTH', a: { x: 1.505, z: -1.0 }, b: { x: 1.505, z: 4.5 } },
    { id: 'WALL-TANK-MID', a: { x: 1.505, z: -2.2 }, b: { x: 1.505, z: -1.6 } },
    { id: 'WALL-TANK-NORTH', a: { x: 1.505, z: -5.5 }, b: { x: 1.505, z: -2.65 } },
    // 断桥防绕行隔墙：彻底封死石英柱上下方空间，光束必须经 QUARTZ-01 全反射跨桥
    { id: 'WALL-CHASM-N', a: { x: 4.2, z: -5.5 }, b: { x: 4.2, z: -1.02 } },
    { id: 'WALL-CHASM-S', a: { x: 4.2, z: 0.52 }, b: { x: 4.2, z: 5.5 } },
  ],
  wallBoxes: [
    { id: 'WALL-TANK-BAFFLE-S', xMin: 1.5, xMax: 1.62, zMin: -1.0, zMax: 4.5, height: 3.4, occluder: true },
    { id: 'WALL-TANK-BAFFLE-M', xMin: 1.5, xMax: 1.62, zMin: -2.2, zMax: -1.6, height: 3.4, occluder: true },
    { id: 'WALL-CHASM-N', xMin: 4.15, xMax: 4.35, zMin: -5.5, zMax: -1.02, height: 3.4, occluder: true },
    { id: 'WALL-CHASM-S', xMin: 4.15, xMax: 4.35, zMin: 0.52, zMax: 5.5, height: 3.4, occluder: true },
  ],
  overloads: [],
  receivers: [
    {
      id: 'REC-MAIN',
      label: '断桥对岸主光电接收腔',
      pos: { x: 7.2, z: 0.0 },
      normalDeg: 180,
      radius: 0.14,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 8,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-BB-06',
      label: '液槽侧壁黑匣子光口 (DC-06)',
      pos: { x: 2.4, z: -3.163318 },
      normalDeg: 220,
      radius: 0.15,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 12,
      isMain: false,
      blackBoxId: 'DC-06',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-06',
  blackBoxId: 'DC-06',
};

export function createInitialOpt06Snapshot(): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  for (const m of OPT_06_CONFIG.mirrors) {
    const normalizedDeg = ((m.initAngleDeg % 360) + 360) % 360;
    controls[m.id] = {
      deviceId: m.id,
      detentIndex: Math.round(normalizedDeg / m.stepDeg),
    };
  }
  for (const t of OPT_06_CONFIG.refractTanks ?? []) {
    controls[t.id] = {
      deviceId: t.id,
      detentIndex: t.initFilled ? 1 : 0,
    };
  }
  return {
    chamberId: OPT_06_CONFIG.chamberId,
    discipline: OPT_06_CONFIG.discipline,
    controls,
  };
}

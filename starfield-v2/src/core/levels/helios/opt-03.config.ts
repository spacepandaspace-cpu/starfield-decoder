import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot, DeviceControlState } from '../../types/physics-contract.ts';

/**
 * M1 标杆关【OPT-03 折光中继廊】唯一几何与物理参数配置
 * 与工具链/scripts/verify_m1_optics.mjs 保持 1:1 精确对齐：
 * - 唯一主解：MIR-01=135°, MIR-02=315°, MIR-03=100° -> REC-MAIN (656nm 红光)
 * - 唯一隐藏解：MIR-01=135°, MIR-02=315°, MIR-03=70°  -> REC-BLACKBOX (450nm 蓝光, CORE-HEL-03)
 */
export const OPT_03_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-03',
  chapterId: 'HELIOS',
  title: '折光中继廊',
  code: 'OPT-03',
  discipline: 'optics',
  opticPlaneY: 1.35,
  bounds: {
    xMin: -11.56,
    xMax: 11.56,
    zMin: -12.4,
    zMax: 11.56,
    height: 11.6,
  },
  softCrisisSeconds: 210,
  holdToClearSeconds: 0.4,
  emitter: {
    id: 'EMIT-01',
    pos: { x: -4.8, z: 2.5 },
    dirDeg: 0,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  mirrors: [
    {
      id: 'MIR-01',
      label: '一号中继反射镜',
      pos: { x: -1.8, z: 2.5 },
      halfWidth: 0.36,
      stepDeg: 5,
      initAngleDeg: 165,
      mainSolutionDeg: 135,
    },
    {
      id: 'MIR-02',
      label: '二号折向反射镜',
      pos: { x: -1.8, z: -2.2 },
      halfWidth: 0.36,
      stepDeg: 5,
      initAngleDeg: 295,
      mainSolutionDeg: 315,
    },
    {
      id: 'MIR-03',
      label: '三号色散分束反射镜',
      pos: { x: 2.55, z: -0.2 },
      halfWidth: 0.45,
      stepDeg: 5,
      initAngleDeg: 150,
      mainSolutionDeg: 100,
      hiddenSolutionDeg: 70,
    },
  ],
  prism: {
    id: 'PRISM-01',
    center: { x: 1.1, z: -2.2 },
    sideLen: 0.8,
    rotDeg: -25,
    fixed: true,
  },
  walls: [
    // 舱室四壁（精确对齐 1.55× 放大后 L2_chamber_vintage_stone.glb 实际内墙面坐标）
    { id: 'WALL-N', a: { x: -11.56, z: -12.4 }, b: { x: 11.56, z: -12.4 } },
    { id: 'WALL-S', a: { x: -11.56, z: 11.56 }, b: { x: 11.56, z: 11.56 } },
    { id: 'WALL-W', a: { x: -11.56, z: -12.4 }, b: { x: -11.56, z: 11.56 } },
    { id: 'WALL-E', a: { x: 11.56, z: -12.4 }, b: { x: 11.56, z: 11.56 } },
    // 中央吸光隔断墙 WALL-A
    { id: 'WALL-A-N', a: { x: -0.6, z: 0.3 }, b: { x: 1.2, z: 0.3 } },
    { id: 'WALL-A-S', a: { x: -0.6, z: 0.7 }, b: { x: 1.2, z: 0.7 } },
    { id: 'WALL-A-W', a: { x: -0.6, z: 0.3 }, b: { x: -0.6, z: 0.7 } },
    { id: 'WALL-A-E', a: { x: 1.2, z: 0.3 }, b: { x: 1.2, z: 0.7 } },
    // 北侧遮光挡板 WALL-B（封闭四边）
    { id: 'WALL-B-N', a: { x: 2.3, z: -4.5 }, b: { x: 2.6, z: -4.5 } },
    { id: 'WALL-B-W', a: { x: 2.3, z: -4.5 }, b: { x: 2.3, z: -2.4 } },
    { id: 'WALL-B-E', a: { x: 2.6, z: -4.5 }, b: { x: 2.6, z: -2.4 } },
    { id: 'WALL-B-S', a: { x: 2.3, z: -2.4 }, b: { x: 2.6, z: -2.4 } },
  ],
  wallBoxes: [
    {
      id: 'WALL-A',
      xMin: -0.6,
      xMax: 1.2,
      zMin: 0.3,
      zMax: 0.7,
      height: 3.2,
      occluder: true,
    },
    {
      id: 'WALL-B',
      xMin: 2.3,
      xMax: 2.6,
      zMin: -4.5,
      zMax: -2.4,
      height: 3.4,
      occluder: true,
    },
  ],
  overloads: [
    {
      id: 'OVL-01',
      center: { x: -0.8, z: 0.77 },
      radius: 0.24,
      lockSeconds: 2.0,
    },
  ],
  receivers: [
    {
      id: 'REC-MAIN',
      label: '主光电接收腔 (656nm RED)',
      pos: { x: 4.056, z: -3.3137 },
      normalDeg: 248.21,
      radius: 0.14,
      acceptWavelength: 'R',
      acceptNm: 656,
      maxAngleToleranceDeg: 15,
      isMain: true,
    },
    {
      id: 'REC-BLACKBOX',
      label: '黑匣子光电锁 (450nm BLUE)',
      pos: { x: 4.9466, z: -1.2104 },
      normalDeg: 199.19,
      radius: 0.14,
      acceptWavelength: 'B',
      acceptNm: 450,
      maxAngleToleranceDeg: 15,
      isMain: false,
      blackBoxId: 'CORE-HEL-03',
    },
  ],
  archiveCardId: 'ARC-HEL-03',
  blackBoxId: 'CORE-HEL-03',
};

/**
 * 构造 OPT-03 初始机械档位快照（detentIndex = angle / 5）
 */
export function createInitialOpt03Snapshot(): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  for (const mirror of OPT_03_CONFIG.mirrors) {
    const normalizedDeg = ((mirror.initAngleDeg % 360) + 360) % 360;
    controls[mirror.id] = {
      deviceId: mirror.id,
      detentIndex: Math.round(normalizedDeg / mirror.stepDeg),
    };
  }
  return {
    chamberId: OPT_03_CONFIG.chamberId,
    discipline: OPT_03_CONFIG.discipline,
    controls,
  };
}

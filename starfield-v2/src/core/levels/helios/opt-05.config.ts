import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot, DeviceControlState } from '../../types/physics-contract.ts';

/**
 * OPT-05 五号舱：分束谐振室（50/50 分束 + 器材舱自由布设 Q6B · 240s）
 * 物理考点：半透半反分光能量分配、双光路同步耦合
 * - 4 座标准卡口 SOCK-A / B / C / D；额定配额 3 件（2★/3★），额外提供 1 台冗余镜 MIR-EXTRA（1★ 容错）
 * - 额定 3 件唯一主解（误差 0.000 mm）：
 *   - SPLIT-01 @ SOCK-A (-1.5, 0.0), 135° -> 反射支路 90° 至 SOCK-B，透射支路 0° 至 SOCK-C
 *   - MIR-01   @ SOCK-B (-1.5, -3.0), 315° -> 0° 命中 REC-MAIN-L (3.5, -3.0)
 *   - MIR-02   @ SOCK-C (2.0, 0.0), 240°   -> 300° 命中 REC-MAIN-R (3.6, 2.771281)
 * - 冗余 4 件 1★ 容错解：MIR-02 @ SOCK-C (225°) -> MIR-EXTRA @ SOCK-D (2.0, 2.771281, 45°) -> REC-MAIN-R
 * - 隐藏黑匣子 DC-05：MIR-01 @ SOCK-B (225°) -> 180° 命中西侧 REC-BB-05 (-4.8, -3.0)
 */
export const OPT_05_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-05',
  chapterId: 'HELIOS',
  title: '分束谐振室',
  code: 'OPT-05',
  discipline: 'optics',
  solverMode: 'ray',
  starRule: 'opt05_splitter_quota',
  opticPlaneY: 1.35,
  bounds: {
    xMin: -11.56,
    xMax: 11.56,
    zMin: -12.4,
    zMax: 11.56,
    height: 11.6,
  },
  softCrisisSeconds: 240,
  holdToClearSeconds: 0.4,
  ratedDeviceQuota: 3,
  emitter: {
    id: 'EMIT-01',
    pos: { x: -4.5, z: 0.0 },
    dirDeg: 0,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  sockets: [
    { id: 'SOCK-A', label: 'A 号中轴分光卡口', pos: { x: -1.5, z: 0.0 } },
    { id: 'SOCK-B', label: 'B 号北翼中继卡口', pos: { x: -1.5, z: -3.0 } },
    { id: 'SOCK-C', label: 'C 号东翼折光卡口', pos: { x: 2.0, z: 0.0 } },
    { id: 'SOCK-D', label: 'D 号南翼备用卡口', pos: { x: 2.0, z: 2.771281 } },
  ],
  beamSplitters: [
    {
      id: 'SPLIT-01',
      label: '50/50 半透分光镜',
      pos: { x: -1.5, z: 0.0 },
      halfWidth: 0.44,
      stepDeg: 5,
      initAngleDeg: 90,
      mainSolutionDeg: 135,
      splitRatio: 0.5,
      detentWrapDeg: 180,
      mountable: true,
      initSocketId: null,
    },
  ],
  mirrors: [
    {
      id: 'MIR-01',
      label: '北翼反射转台',
      pos: { x: -1.5, z: -3.0 },
      halfWidth: 0.42,
      stepDeg: 5,
      initAngleDeg: 270,
      mainSolutionDeg: 315,
      hiddenSolutionDeg: 225,
      mountable: true,
      initSocketId: null,
    },
    {
      id: 'MIR-02',
      label: '东翼反射转台',
      pos: { x: 2.0, z: 0.0 },
      halfWidth: 0.42,
      stepDeg: 5,
      initAngleDeg: 180,
      mainSolutionDeg: 240,
      mountable: true,
      initSocketId: null,
    },
    {
      id: 'MIR-EXTRA',
      label: '冗余备用反射转台 (超配额)',
      pos: { x: 2.0, z: 2.771281 },
      halfWidth: 0.42,
      stepDeg: 5,
      initAngleDeg: 0,
      mainSolutionDeg: 45,
      mountable: true,
      initSocketId: null,
      isRedundant: true,
    },
  ],
  walls: [
    { id: 'WALL-N', a: { x: -11.56, z: -12.4 }, b: { x: 11.56, z: -12.4 } },
    { id: 'WALL-S', a: { x: -11.56, z: 11.56 }, b: { x: 11.56, z: 11.56 } },
    { id: 'WALL-W', a: { x: -11.56, z: -12.4 }, b: { x: -11.56, z: 11.56 } },
    { id: 'WALL-E', a: { x: 11.56, z: -12.4 }, b: { x: 11.56, z: 11.56 } },
    // 北翼隔断墙：阻断 SOCK-A 直射 REC-MAIN-L 捷径
    { id: 'WALL-NORTH-N', a: { x: 0.2, z: -2.0 }, b: { x: 0.6, z: -2.0 } },
    { id: 'WALL-NORTH-S', a: { x: 0.2, z: -0.8 }, b: { x: 0.6, z: -0.8 } },
    { id: 'WALL-NORTH-W', a: { x: 0.2, z: -2.0 }, b: { x: 0.2, z: -0.8 } },
    { id: 'WALL-NORTH-E', a: { x: 0.6, z: -2.0 }, b: { x: 0.6, z: -0.8 } },
    // 南翼隔断墙：阻断 SOCK-A 直射 REC-MAIN-R 捷径
    { id: 'WALL-SOUTH-N', a: { x: 0.2, z: 0.8 }, b: { x: 0.6, z: 0.8 } },
    { id: 'WALL-SOUTH-S', a: { x: 0.2, z: 2.0 }, b: { x: 0.6, z: 2.0 } },
    { id: 'WALL-SOUTH-W', a: { x: 0.2, z: 0.8 }, b: { x: 0.2, z: 2.0 } },
    { id: 'WALL-SOUTH-E', a: { x: 0.6, z: 0.8 }, b: { x: 0.6, z: 2.0 } },
  ],
  wallBoxes: [
    { id: 'WALL-NORTH', xMin: 0.2, xMax: 0.6, zMin: -2.0, zMax: -0.8, height: 3.2, occluder: true },
    { id: 'WALL-SOUTH', xMin: 0.2, xMax: 0.6, zMin: 0.8, zMax: 2.0, height: 3.2, occluder: true },
  ],
  overloads: [],
  receivers: [
    {
      id: 'REC-MAIN-L',
      label: '左翼平衡主接收腔',
      pos: { x: 3.5, z: -3.0 },
      normalDeg: 180,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 15,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-MAIN-R',
      label: '右翼平衡主接收腔',
      pos: { x: 3.6, z: 2.771281 },
      normalDeg: 150,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 35,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-BB-05',
      label: '西壁黑匣子接口 (DC-05)',
      pos: { x: -4.8, z: -3.0 },
      normalDeg: 0,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 15,
      isMain: false,
      blackBoxId: 'DC-05',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-05',
  blackBoxId: 'DC-05',
};

export function createInitialOpt05Snapshot(): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  for (const sp of OPT_05_CONFIG.beamSplitters ?? []) {
    controls[sp.id] = {
      deviceId: sp.id,
      detentIndex: Math.round(sp.initAngleDeg / sp.stepDeg),
      mountedSocketId: sp.initSocketId ?? null,
    };
  }
  for (const m of OPT_05_CONFIG.mirrors) {
    controls[m.id] = {
      deviceId: m.id,
      detentIndex: Math.round(m.initAngleDeg / m.stepDeg),
      mountedSocketId: m.initSocketId ?? null,
    };
  }
  return {
    chamberId: OPT_05_CONFIG.chamberId,
    discipline: OPT_05_CONFIG.discipline,
    controls,
  };
}

import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot } from '../../types/physics-contract.ts';

/**
 * OPT-04 四号舱：对称观测舱（平面镜虚像等距对称 · 240s）
 * 物理考点：平面镜成像特点（等大、等距、连线垂直镜面、虚像不可用光屏承接）
 * - 平面观察窗 MIR-WALL-01 位于 z = 0.0m（法线 +z）
 * - 镜前 5 × 4 离散插槽网格：x ∈ {-1.0, -0.5, 0.0, 0.5, 1.0}, z ∈ {0.5, 1.0, 1.5, 2.0} (间隔 0.50m)
 * - 3 枚镜后目标的镜前唯一对称格集合：{ slot 0 (-1.0, 0.5), slot 9 (1.0, 1.0), slot 12 (0.0, 1.5) }
 * - 科学误区检验装置 REAR-SCREEN-01：放置镜后读数恒为 0.0 mW 并记录误探（影响 2★/3★）
 * - 隐藏黑匣子 DC-04：校准桩 CAL-STAKE-01 落位 slot 16 (-0.5, 2.0) 对应镜后 (-0.5, -2.0)
 */
export const OPT_04_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-04',
  chapterId: 'HELIOS',
  title: '对称观测舱',
  code: 'OPT-04',
  discipline: 'optics',
  solverMode: 'imaging',
  starRule: 'opt04_mirror_symmetry',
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
  emitter: {
    id: 'LIDAR-04',
    pos: { x: 0.0, z: 3.2 },
    dirDeg: 90,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  mirrors: [],
  mirrorWallSymmetry: {
    mirrorPlaneZ: 0.0,
    mirrorHalfWidth: 2.5,
    gridCols: 5,
    gridRows: 4,
    gridSpacingMeters: 0.5,
    gridOriginX: -1.0,
    gridFirstRowZ: 0.5,
    beaconControlIds: ['BEACON-01', 'BEACON-02', 'BEACON-03'],
    initBeaconSlots: [1, 7, 13],
    rearTargets: [
      { id: 'TARGET-A', rearPos: { x: -1.0, z: -0.5 }, label: '加密信标虚像 A' },
      { id: 'TARGET-B', rearPos: { x: 0.0, z: -1.5 }, label: '加密信标虚像 B' },
      { id: 'TARGET-C', rearPos: { x: 1.0, z: -1.0 }, label: '加密信标虚像 C' },
    ],
    rearScreenControlId: 'REAR-SCREEN-01',
    calibrationStakeControlId: 'CAL-STAKE-01',
    hiddenRearTarget: {
      id: 'TARGET-BB-04',
      rearPos: { x: -0.5, z: -2.0 },
      label: '侧翼隐蔽偏移信标 (DC-04)',
    },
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
      label: '对称谐振阵主锁',
      pos: { x: 0.0, z: 0.0 },
      normalDeg: 270,
      radius: 0.2,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 20,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-BB-04',
      label: '黑匣子校准桩位 (DC-04)',
      pos: { x: -0.5, z: 2.0 },
      normalDeg: 270,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 20,
      isMain: false,
      blackBoxId: 'DC-04',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-04',
  blackBoxId: 'DC-04',
};

export function createInitialOpt04Snapshot(): ChamberInputSnapshot {
  const sym = OPT_04_CONFIG.mirrorWallSymmetry!;
  return {
    chamberId: OPT_04_CONFIG.chamberId,
    discipline: OPT_04_CONFIG.discipline,
    controls: {
      [sym.beaconControlIds[0]]: { deviceId: sym.beaconControlIds[0], detentIndex: sym.initBeaconSlots[0] },
      [sym.beaconControlIds[1]]: { deviceId: sym.beaconControlIds[1], detentIndex: sym.initBeaconSlots[1] },
      [sym.beaconControlIds[2]]: { deviceId: sym.beaconControlIds[2], detentIndex: sym.initBeaconSlots[2] },
      [sym.rearScreenControlId]: { deviceId: sym.rearScreenControlId, detentIndex: 0 },
      [sym.calibrationStakeControlId]: { deviceId: sym.calibrationStakeControlId, detentIndex: -1 },
    },
  };
}

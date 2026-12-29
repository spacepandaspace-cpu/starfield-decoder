import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot } from '../../types/physics-contract.ts';

/**
 * OPT-08 八号舱：赫利俄斯主焦室（凹凸透镜组合 + F/2F 成像轨 + Q7B 脉冲总闸 · 300s）
 * 物理考点：凹透镜发散绕障、凸透镜准直、薄透镜公式 1/u + 1/v = 1/f、虚像 vs 实像聚能
 * - 1 段扩束准直：Slot 1 = 凹透镜 (f=-0.60m, detent 1) 扩束绕过中央吸光柱 + Slot 2 = 凸透镜 (f=+1.80m, detent 2) 准直
 * - 2 段主焦成像轨 (f = 0.80m, F = 0.80m, 2F = 1.60m)：
 *   - u < F (0.40m / 0.60m)：成虚像，100% 无法点火
 *   - u = F (0.80m)：平行光不成像，无法点火
 *   - 隐藏黑匣子 DC-08：u = 2F = 1.60m (detent 6), D = 3.20m (detent 4, v = 1.60m, m = 1.0x 等大倒立校准)
 *   - 唯一主解对准：u = 2.40m (detent 10, u > 2F), D = 3.60m (detent 6, v = 1.20m, m = 0.50x, 聚能 4.0x)
 * - 3 段 Q7B 高能脉冲总闸：低功率校准不误通关，拉动 PULSE_LEVER_HANDLE 一次性激发点燃主焦靶！
 */
export const OPT_08_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-08',
  chapterId: 'HELIOS',
  title: '赫利俄斯主焦室',
  code: 'OPT-08',
  discipline: 'optics',
  solverMode: 'imaging',
  starRule: 'opt08_lens_pulse',
  requiresPulseTrigger: true,
  opticPlaneY: 1.35,
  bounds: {
    xMin: -11.56,
    xMax: 11.56,
    zMin: -12.4,
    zMax: 11.56,
    height: 11.6,
  },
  softCrisisSeconds: 300,
  holdToClearSeconds: 0.0,
  emitter: {
    id: 'EMIT-08',
    pos: { x: -5.0, z: 0.0 },
    dirDeg: 0,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  mirrors: [],
  lensRail: {
    opticalAxisZ: 0.0,
    emitterX: -5.0,
    slot1ControlId: 'LENS-SLOT-1',
    slot1X: -3.6,
    absorberX: -3.0,
    absorberRadiusMeters: 0.09,
    slot2ControlId: 'LENS-SLOT-2',
    slot2X: -2.4,
    objectReticleX: -1.6,
    focusLensControlId: 'FOCUS-LENS-01',
    targetScreenControlId: 'IGNITION-TARGET-01',
    concaveFocalMeters: -0.6,
    collimatorFocalMeters: 1.8,
    inputBeamRadiusMeters: 0.08,
    mainFocalMeters: 0.8,
    uMinMeters: 0.4,
    uStepMeters: 0.2,
    uDetentCount: 11, // 0.40 .. 2.40 m (F=detent 2, 2F=detent 6, 3F=detent 10)
    initUDetentIndex: 1, // 0.60 m < F (初始虚像，直觉警示)
    dMinMeters: 2.4,
    dStepMeters: 0.2,
    dDetentCount: 11, // 2.40 .. 4.40 m
    initDDetentIndex: 3, // 3.00 m
    focusToleranceMm: 15.0,
    minIgnitionFluxMultiplier: 2.0,
  },
  walls: [
    { id: 'WALL-N', a: { x: -11.56, z: -12.4 }, b: { x: 11.56, z: -12.4 } },
    { id: 'WALL-S', a: { x: -11.56, z: 11.56 }, b: { x: 11.56, z: 11.56 } },
    { id: 'WALL-W', a: { x: -11.56, z: -12.4 }, b: { x: -11.56, z: 11.56 } },
    { id: 'WALL-E', a: { x: 11.56, z: -12.4 }, b: { x: 11.56, z: 11.56 } },
  ],
  wallBoxes: [
    { id: 'PILLAR-ABS-01', xMin: -3.09, xMax: -2.91, zMin: -0.09, zMax: 0.09, height: 2.4, occluder: true },
  ],
  overloads: [],
  receivers: [
    {
      id: 'REC-MAIN',
      label: '中央聚变主焦靶心 (Q7B 脉冲点火)',
      pos: { x: 2.0, z: 0.0 },
      normalDeg: 180,
      radius: 0.18,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 20,
      isMain: true,
      role: 'main',
    },
    {
      id: 'REC-BB-08',
      label: '侧翼 2F 等大校准口 (DC-08)',
      pos: { x: 1.6, z: 0.0 },
      normalDeg: 180,
      radius: 0.16,
      acceptWavelength: 'W',
      acceptNm: 550,
      maxAngleToleranceDeg: 20,
      isMain: false,
      blackBoxId: 'DC-08',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-08',
  blackBoxId: 'DC-08',
};

export function createInitialOpt08Snapshot(): ChamberInputSnapshot {
  const rail = OPT_08_CONFIG.lensRail!;
  return {
    chamberId: OPT_08_CONFIG.chamberId,
    discipline: OPT_08_CONFIG.discipline,
    controls: {
      [rail.slot1ControlId]: { deviceId: rail.slot1ControlId, detentIndex: 0 },
      [rail.slot2ControlId]: { deviceId: rail.slot2ControlId, detentIndex: 0 },
      [rail.focusLensControlId]: { deviceId: rail.focusLensControlId, detentIndex: rail.initUDetentIndex },
      [rail.targetScreenControlId]: { deviceId: rail.targetScreenControlId, detentIndex: rail.initDDetentIndex },
    },
    pulseTriggered: false,
  };
}

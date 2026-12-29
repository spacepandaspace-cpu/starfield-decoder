import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot, DeviceControlState } from '../../types/physics-contract.ts';

/**
 * OPT-07 七号舱：光谱色散厅（可旋 60° 三棱镜 + RGB 滤色门三波段鉴权 · 270s）
 * 物理考点：白光色散（nR=1.62 < nG=1.66 < nB=1.72）、透明滤光片选择性透过
 * - 可旋转三棱镜 PRISM-01（fixed=false, 5° 步进, 120° 等边周期）：
 *   - 唯一主解：PRISM-01 = 115° (色散向东南), MIR-01 = 195°, MIR-02 = 100°,
 *               FILT-R = R(1), FILT-G = G(2), FILT-B = B(3) -> REC-R / REC-G / REC-B 同步点亮 (误差 < 0.01 mm)
 *   - 唯一隐藏解：PRISM-01 = 10° (西向色散角) -> 450nm 蓝光直击西侧暗室 REC-BB-07 (DC-07《百年耀斑终极警报》)
 */
export const OPT_07_CONFIG: OpticsChamberConfig = {
  chamberId: 'OPT-07',
  chapterId: 'HELIOS',
  title: '光谱色散厅',
  code: 'OPT-07',
  discipline: 'optics',
  solverMode: 'ray',
  starRule: 'opt07_dispersion_filter',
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
    pos: { x: 0.0, z: -5.5 },
    dirDeg: 270,
    wavelengths: [
      { key: 'R', nm: 656, nPrism: 1.62 },
      { key: 'G', nm: 546, nPrism: 1.66 },
      { key: 'B', nm: 450, nPrism: 1.72 },
    ],
  },
  prism: {
    id: 'PRISM-01',
    center: { x: 0.0, z: -2.5 },
    sideLen: 0.9,
    rotDeg: 45,
    fixed: false,
    stepDeg: 5,
    initAngleDeg: 45,
    detentWrapDeg: 120,
    mainSolutionDeg: 115,
    hiddenSolutionDeg: 10,
  },
  mirrors: [
    {
      id: 'MIR-01',
      label: '红波段副反射转台',
      pos: { x: 4.068675, z: 1.122772 },
      halfWidth: 0.22,
      stepDeg: 5,
      initAngleDeg: 165,
      mainSolutionDeg: 195,
    },
    {
      id: 'MIR-02',
      label: '蓝波段副反射转台',
      pos: { x: 4.151972, z: 0.047365 },
      halfWidth: 0.25,
      stepDeg: 5,
      initAngleDeg: 130,
      mainSolutionDeg: 100,
    },
  ],
  colorFilters: [
    {
      id: 'FILT-R',
      label: '红光通道滤色闸门',
      pos: { x: 3.631224, z: 2.452673 },
      normalDeg: 71.79,
      halfWidth: 0.36,
      initMode: 'ALL',
      targetMode: 'R',
    },
    {
      id: 'FILT-G',
      label: '绿光通道滤色闸门',
      pos: { x: 4.6224, z: 1.099862 },
      normalDeg: 142.22,
      halfWidth: 0.32,
      initMode: 'ALL',
      targetMode: 'G',
    },
    {
      id: 'FILT-B',
      label: '蓝光通道滤色闸门',
      pos: { x: 5.036545, z: -1.037776 },
      normalDeg: 230.81,
      halfWidth: 0.36,
      initMode: 'ALL',
      targetMode: 'B',
    },
  ],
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
      id: 'REC-R',
      label: '预热鉴权腔 (656nm RED)',
      pos: { x: 3.193773, z: 3.782574 },
      normalDeg: 71.79,
      radius: 0.15,
      acceptWavelength: 'R',
      acceptNm: 656,
      maxAngleToleranceDeg: 12,
      isMain: true,
      role: 'main',
      requireFilterBand: 'R',
    },
    {
      id: 'REC-G',
      label: '稳态鉴权腔 (546nm GREEN)',
      pos: { x: 5.728987, z: 1.957225 },
      normalDeg: 142.22,
      radius: 0.15,
      acceptWavelength: 'G',
      acceptNm: 546,
      maxAngleToleranceDeg: 12,
      isMain: true,
      role: 'main',
      requireFilterBand: 'G',
    },
    {
      id: 'REC-B',
      label: '电离鉴权腔 (450nm BLUE)',
      pos: { x: 5.921118, z: -2.122917 },
      normalDeg: 230.81,
      radius: 0.15,
      acceptWavelength: 'B',
      acceptNm: 450,
      maxAngleToleranceDeg: 12,
      isMain: true,
      role: 'main',
      requireFilterBand: 'B',
    },
    {
      id: 'REC-BB-07',
      label: '西侧暗室黑匣子锁 (450nm BLUE · DC-07)',
      pos: { x: -5.168339, z: 0.407947 },
      normalDeg: 28.08,
      radius: 0.14,
      acceptWavelength: 'B',
      acceptNm: 450,
      maxAngleToleranceDeg: 12,
      isMain: false,
      blackBoxId: 'DC-07',
      role: 'blackbox',
    },
  ],
  archiveCardId: 'CARD-OPT-07',
  blackBoxId: 'DC-07',
};

export function createInitialOpt07Snapshot(): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  if (OPT_07_CONFIG.prism) {
    const step = OPT_07_CONFIG.prism.stepDeg ?? 5;
    const initDeg = OPT_07_CONFIG.prism.initAngleDeg ?? OPT_07_CONFIG.prism.rotDeg;
    controls[OPT_07_CONFIG.prism.id] = {
      deviceId: OPT_07_CONFIG.prism.id,
      detentIndex: Math.round(initDeg / step),
    };
  }
  for (const m of OPT_07_CONFIG.mirrors) {
    const normalizedDeg = ((m.initAngleDeg % 360) + 360) % 360;
    controls[m.id] = {
      deviceId: m.id,
      detentIndex: Math.round(normalizedDeg / m.stepDeg),
    };
  }
  for (const flt of OPT_07_CONFIG.colorFilters ?? []) {
    const modeIdx = flt.initMode === 'R' ? 1 : flt.initMode === 'G' ? 2 : flt.initMode === 'B' ? 3 : 0;
    controls[flt.id] = {
      deviceId: flt.id,
      detentIndex: modeIdx,
    };
  }
  return {
    chamberId: OPT_07_CONFIG.chamberId,
    discipline: OPT_07_CONFIG.discipline,
    controls,
  };
}

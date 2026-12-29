import type {
  LensRailConfig,
  MirrorWallSymmetryConfig,
  OpticsChamberConfig,
  PinholeRigConfig,
} from '../../types/level-schema.ts';
import type {
  ARTelemetryPrimitive,
  ChamberInputSnapshot,
  IPhysicsSolver,
  OpticalImpactPoint,
  OpticalRaySegment,
  OpticsFieldPayload,
  PhysicsSolveResult,
  Vec2XZ,
} from '../../types/physics-contract.ts';

const RAD = 180 / Math.PI;
const EPS = 1e-6;

function dirDegBetween(from: Vec2XZ, to: Vec2XZ): number {
  let deg = Math.atan2(-(to.z - from.z), to.x - from.x) * RAD;
  if (deg < 0) deg += 360;
  return deg;
}

/**
 * OPT-02：针孔星象仪（小孔成像定量缩放）
 * 物理规律：
 * 1. 光沿直线传播穿过小孔，成倒立实像（二维平面旋转 180°）；
 * 2. 放大率 m = v / u，像高 h_i = h_o * (v / u)；
 * 3. 像的形状由光源决定而非小孔形状：圆孔-小 与 三角孔-小 均成清晰倒立 L 像；
 * 4. 大孔弥散斑 c = d * (1 + v / u) 超出清晰阈值，导致像模糊失效。
 */
function solvePinholeChamber(
  config: OpticsChamberConfig,
  rig: PinholeRigConfig,
  input: ChamberInputSnapshot,
): PhysicsSolveResult<OpticsFieldPayload> {
  const y = config.opticPlaneY;
  const z = rig.opticalAxisZ;

  const srcDetentRaw = input.controls[rig.sourceControlId]?.detentIndex;
  const srcDetent =
    srcDetentRaw !== undefined
      ? ((srcDetentRaw % 4) + 4) % 4
      : Math.round(((rig.initSourceOrientationDeg % 360) + 360) % 360 / 90) % 4;
  const sourceOrientationDeg = srcDetent * 90;
  // 小孔成像严格倒立（旋转 180°）
  const imageOrientationDeg = (sourceOrientationDeg + 180) % 360;

  const apertureDetentRaw = input.controls[rig.apertureControlId]?.detentIndex;
  const apertureDetent =
    apertureDetentRaw !== undefined
      ? Math.max(0, Math.min(2, Math.round(apertureDetentRaw)))
      : rig.initApertureIndex;
  const apertureModes = ['circle_small', 'triangle_small', 'square_large'] as const;
  const apertureMode = apertureModes[apertureDetent];
  const apertureMm = apertureMode === 'square_large' ? rig.largeApertureMm : rig.smallApertureMm;

  const screenDetentRaw = input.controls[rig.screenControlId]?.detentIndex;
  const screenDetent =
    screenDetentRaw !== undefined
      ? Math.max(0, Math.min(rig.vDetentCount - 1, Math.round(screenDetentRaw)))
      : rig.initScreenDetentIndex;

  const u = rig.uMeters;
  const v = Number((rig.vMinMeters + screenDetent * rig.vStepMeters).toFixed(4));
  const magnification = v / u;
  const imageHeightMeters = rig.sourceHeightMeters * magnification;
  // 几何弥散斑直径 c = d * (1 + v / u)
  const blurCircleMm = apertureMm * (1 + magnification);
  const isSharp = blurCircleMm <= rig.maxSharpBlurMm;

  const orientationMatched = imageOrientationDeg === rig.targetImageOrientationDeg;
  const mainMagErr = Math.abs(magnification - rig.targetMagnification);
  const mainMatched = isSharp && orientationMatched && mainMagErr <= rig.magnificationTolerance;
  const mainErrorMm = Math.abs(v - rig.uMeters * rig.targetMagnification) * 1000;

  const bbMagErr = Math.abs(magnification - rig.blackBoxMagnification);
  const blackBoxMatched = isSharp && orientationMatched && bbMagErr <= rig.magnificationTolerance;

  const screenX = rig.pinholeX + v;
  const halfHo = rig.sourceHeightMeters * 0.5;
  const halfHi = imageHeightMeters * 0.5;

  // 两条主边界直线传播交叉光束（可视化倒立实像形成过程）
  const segments: OpticalRaySegment[] = [
    {
      from: [rig.sourceX, y + halfHo, z],
      to: [rig.pinholeX, y, z],
      dirDeg: 0,
      wavelength: 'W',
      nm: 550,
      energy: 1.0,
      insidePrism: false,
      hitType: 'pinhole',
    },
    {
      from: [rig.pinholeX, y, z],
      to: [screenX, y - halfHi, z],
      dirDeg: 0,
      wavelength: 'W',
      nm: 550,
      energy: isSharp ? 0.9 : 0.35,
      insidePrism: false,
      hitType: 'screen',
    },
    {
      from: [rig.sourceX, y - halfHo, z],
      to: [rig.pinholeX, y, z],
      dirDeg: 0,
      wavelength: 'W',
      nm: 550,
      energy: 1.0,
      insidePrism: false,
      hitType: 'pinhole',
    },
    {
      from: [rig.pinholeX, y, z],
      to: [screenX, y + halfHi, z],
      dirDeg: 0,
      wavelength: 'W',
      nm: 550,
      energy: isSharp ? 0.9 : 0.35,
      insidePrism: false,
      hitType: 'screen',
    },
  ];

  const impacts: OpticalImpactPoint[] = [
    {
      pos: [rig.pinholeX, y, z],
      normal: [-1, 0, 0],
      kind: 'screen',
      wavelength: 'W',
      deviceId: rig.apertureControlId,
      activated: isSharp,
    },
    {
      pos: [screenX, y, z],
      normal: [-1, 0, 0],
      kind: 'receiver',
      wavelength: 'W',
      deviceId: rig.screenControlId,
      activated: mainMatched || blackBoxMatched,
    },
  ];

  const arTelemetry: ARTelemetryPrimitive[] = [
    {
      kind: 'target_badge',
      pos: [rig.pinholeX, y, z],
      label: `u=${u.toFixed(2)}m | ${apertureMode === 'square_large' ? 'BLUR' : 'SHARP'} c=${blurCircleMm.toFixed(1)}mm`,
      colorHex: isSharp ? 0x38bdf8 : 0xf59e0b,
    },
    {
      kind: 'target_badge',
      pos: [screenX, y, z],
      label: `v=${v.toFixed(2)}m | m=v/u=${magnification.toFixed(2)}x | θ_img=${imageOrientationDeg}°`,
      colorHex: mainMatched ? 0x22c55e : blackBoxMatched ? 0x3b82f6 : 0xe2e8f0,
    },
    {
      kind: 'lidar_virtual_point',
      pos: [rig.pinholeX + u * rig.targetMagnification, y, z],
      label: `MAIN TARGET m=${rig.targetMagnification.toFixed(2)}x (v=${(u * rig.targetMagnification).toFixed(2)}m)`,
    },
    {
      kind: 'lidar_virtual_point',
      pos: [rig.pinholeX + u * rig.blackBoxMagnification, y, z],
      label: `DC-02 CAL m=${rig.blackBoxMagnification.toFixed(2)}x (v=${(u * rig.blackBoxMagnification).toFixed(2)}m)`,
    },
  ];

  const energizedDevices: PhysicsSolveResult<OpticsFieldPayload>['energizedDevices'] = [
    { deviceId: rig.sourceControlId, level: 1.0, harmonicStep: 1 },
  ];
  if (isSharp) {
    energizedDevices.push({ deviceId: rig.apertureControlId, level: 1.0, harmonicStep: 2 });
  }
  if (mainMatched || blackBoxMatched) {
    energizedDevices.push({ deviceId: rig.screenControlId, level: 1.0, harmonicStep: 3 });
  }

  const receiverStatus: OpticsFieldPayload['receiverStatus'] = {
    'REC-MAIN': {
      hit: true,
      wlMatch: isSharp,
      aligned: mainMatched,
      errorMm: orientationMatched && isSharp ? mainErrorMm : Number.POSITIVE_INFINITY,
    },
    'REC-BB-02': {
      hit: true,
      wlMatch: isSharp,
      aligned: blackBoxMatched,
      errorMm:
        orientationMatched && isSharp
          ? Math.abs(v - rig.uMeters * rig.blackBoxMagnification) * 1000
          : Number.POSITIVE_INFINITY,
    },
  };

  return {
    discipline: 'optics',
    fieldPayload: {
      segments,
      impacts,
      prismEnergized: false,
      receiverStatus,
      overloadHit: false,
      overloadIds: [],
      imaging: {
        mode: 'pinhole',
        pinhole: {
          uMeters: u,
          vMeters: v,
          magnification,
          sourceOrientationDeg,
          imageOrientationDeg,
          apertureMode,
          blurCircleMm,
          isSharp,
          imageHeightMeters,
          mainMatched,
          blackBoxMatched,
        },
      },
    },
    arTelemetry,
    energizedDevices,
    hazardsTriggered: [],
    objectives: {
      mainActivated: mainMatched,
      mainErrorMm: mainMatched ? mainErrorMm : undefined,
      subObjectives: {
        isSharp,
        blurActive: !isSharp,
        orientationMatched,
        'REC-MAIN': mainMatched,
        'REC-BB-02': blackBoxMatched,
      },
      blackBoxIdsActivated: blackBoxMatched ? [config.blackBoxId] : [],
    },
  };
}

function slotIndexToXZ(cfg: MirrorWallSymmetryConfig, slotIdx: number): Vec2XZ | null {
  const totalSlots = cfg.gridCols * cfg.gridRows;
  if (slotIdx < 0 || slotIdx >= totalSlots) return null;
  const col = slotIdx % cfg.gridCols;
  const row = Math.floor(slotIdx / cfg.gridCols);
  return {
    x: Number((cfg.gridOriginX + col * cfg.gridSpacingMeters).toFixed(4)),
    z: Number((cfg.gridFirstRowZ + row * cfg.gridSpacingMeters).toFixed(4)),
  };
}

function reflectAcrossMirrorZ(pos: Vec2XZ, mirrorPlaneZ: number): Vec2XZ {
  return {
    x: Number(pos.x.toFixed(4)),
    z: Number((2 * mirrorPlaneZ - pos.z).toFixed(4)),
  };
}

/**
 * OPT-04：对称观测舱（平面镜虚像等距对称 + 镜后实像光屏零能量误探拦截）
 * 物理规律：
 * 1. 平面镜成像：像与物等大，到镜面距离相等 |z' - z_m| = |z - z_m|，连线垂直镜面 x' = x；
 * 2. 虚像由反射光反向延长线相交形成，镜后无实际光线汇聚，实像感光屏读数恒为 0.0 mW。
 */
function solveMirrorWallChamber(
  config: OpticsChamberConfig,
  sym: MirrorWallSymmetryConfig,
  input: ChamberInputSnapshot,
): PhysicsSolveResult<OpticsFieldPayload> {
  const y = config.opticPlaneY;
  const totalSlots = sym.gridCols * sym.gridRows;

  // 1. 解析镜前 3 枚实体谐振信标位置（去重确保不可叠放在同一格）
  const placedPositions: Array<{ id: string; slotIdx: number; pos: Vec2XZ }> = [];
  const usedSlots = new Set<number>();
  for (let i = 0; i < sym.beaconControlIds.length; i++) {
    const id = sym.beaconControlIds[i];
    const ctrl = input.controls[id];
    const slotIdx = ctrl !== undefined ? Math.round(ctrl.detentIndex) : sym.initBeaconSlots[i];
    const pos = slotIndexToXZ(sym, slotIdx);
    if (pos && !usedSlots.has(slotIdx)) {
      usedSlots.add(slotIdx);
      placedPositions.push({ id, slotIdx, pos });
    }
  }

  // 2. 计算每个镜后加密信标关于镜面 z = mirrorPlaneZ 的理论对称点
  const expectedFrontTargets = sym.rearTargets.map((t) => ({
    id: t.id,
    label: t.label,
    rearPos: t.rearPos,
    symFrontPos: reflectAcrossMirrorZ(t.rearPos, sym.mirrorPlaneZ),
  }));

  let matchedTargetCount = 0;
  let maxErrorMm = 0;
  for (const target of expectedFrontTargets) {
    let minDist = Number.POSITIVE_INFINITY;
    for (const placed of placedPositions) {
      const dist = Math.hypot(placed.pos.x - target.symFrontPos.x, placed.pos.z - target.symFrontPos.z);
      if (dist < minDist) minDist = dist;
    }
    const errMm = minDist * 1000;
    if (errMm < 1.0) {
      matchedTargetCount += 1;
    }
    if (errMm > maxErrorMm) {
      maxErrorMm = errMm;
    }
  }

  const mainMatched =
    placedPositions.length === sym.rearTargets.length &&
    matchedTargetCount === sym.rearTargets.length;

  // 3. 科学误区检验装置：镜后实像感光屏（恒为 0.0 mW）
  const rearScreenDetent = input.controls[sym.rearScreenControlId]?.detentIndex ?? 0;
  const rearScreenPlaced = rearScreenDetent > 0;
  const rearScreenPowerMw = 0.0;

  // 4. 隐藏黑匣子 DC-04 校准桩对称匹配
  const calStakeDetent = input.controls[sym.calibrationStakeControlId]?.detentIndex ?? -1;
  const calStakePos = calStakeDetent >= 0 && calStakeDetent < totalSlots ? slotIndexToXZ(sym, calStakeDetent) : null;
  const hiddenSymPos = reflectAcrossMirrorZ(sym.hiddenRearTarget.rearPos, sym.mirrorPlaneZ);
  const calibrationStakeMatched =
    calStakePos !== null &&
    Math.hypot(calStakePos.x - hiddenSymPos.x, calStakePos.z - hiddenSymPos.z) * 1000 < 1.0;

  // 5. 生成测距激光光路（仅在镜前真实光学区，镜后绝无实光穿透）
  const segments: OpticalRaySegment[] = [];
  const impacts: OpticalImpactPoint[] = [];
  const arTelemetry: ARTelemetryPrimitive[] = [
    {
      kind: 'normal_axis',
      origin: [0, y, sym.mirrorPlaneZ],
      dir: [0, 0, 1],
      label: `MIR-WALL-01 z=${sym.mirrorPlaneZ.toFixed(1)}m N(+z)`,
    },
  ];

  for (const placed of placedPositions) {
    const mirrorHit: Vec2XZ = { x: placed.pos.x, z: sym.mirrorPlaneZ };
    segments.push({
      from: [placed.pos.x, y, placed.pos.z],
      to: [mirrorHit.x, y, mirrorHit.z],
      dirDeg: dirDegBetween(placed.pos, mirrorHit),
      wavelength: 'W',
      nm: 550,
      energy: 0.75,
      insidePrism: false,
      hitType: 'mirror',
    });
    impacts.push({
      pos: [mirrorHit.x, y, mirrorHit.z],
      normal: [0, 0, 1],
      kind: 'mirror',
      wavelength: 'W',
      deviceId: placed.id,
      activated: true,
    });
  }

  for (const t of expectedFrontTargets) {
    arTelemetry.push({
      kind: 'lidar_virtual_point',
      pos: [t.rearPos.x, y, t.rearPos.z],
      label: `${t.id} 虚像 (${t.rearPos.x.toFixed(1)}, ${t.rearPos.z.toFixed(1)})`,
    });
  }

  arTelemetry.push({
    kind: 'lidar_virtual_point',
    pos: [sym.hiddenRearTarget.rearPos.x, y, sym.hiddenRearTarget.rearPos.z],
    label: `DC-04 侧翼虚像 (${sym.hiddenRearTarget.rearPos.x.toFixed(1)}, ${sym.hiddenRearTarget.rearPos.z.toFixed(1)})`,
  });

  if (rearScreenPlaced) {
    arTelemetry.push({
      kind: 'hazard_sector',
      center: [expectedFrontTargets[0].rearPos.x, y, expectedFrontTargets[0].rearPos.z],
      radius: 0.35,
      label: '0.0 mW · 虚像无实光汇聚，无法被光屏承接',
    });
  }

  const energizedDevices: PhysicsSolveResult<OpticsFieldPayload>['energizedDevices'] = [];
  if (matchedTargetCount >= 1) {
    energizedDevices.push({ deviceId: 'MIR-WALL-01', level: matchedTargetCount / sym.rearTargets.length, harmonicStep: matchedTargetCount });
  }
  if (calibrationStakeMatched) {
    energizedDevices.push({ deviceId: sym.calibrationStakeControlId, level: 1.0, harmonicStep: 4 });
  }

  const receiverStatus: OpticsFieldPayload['receiverStatus'] = {
    'REC-MAIN': {
      hit: matchedTargetCount > 0,
      wlMatch: true,
      aligned: mainMatched,
      errorMm: mainMatched ? 0 : maxErrorMm,
    },
    'REC-BB-04': {
      hit: calStakePos !== null,
      wlMatch: true,
      aligned: calibrationStakeMatched,
      errorMm: calStakePos
        ? Math.hypot(calStakePos.x - hiddenSymPos.x, calStakePos.z - hiddenSymPos.z) * 1000
        : Number.POSITIVE_INFINITY,
    },
  };

  return {
    discipline: 'optics',
    fieldPayload: {
      segments,
      impacts,
      prismEnergized: false,
      receiverStatus,
      overloadHit: false,
      overloadIds: [],
      imaging: {
        mode: 'mirror_wall',
        mirrorWall: {
          matchedTargetCount,
          totalTargets: sym.rearTargets.length,
          maxErrorMm: Number.isFinite(maxErrorMm) ? maxErrorMm : 9999,
          rearScreenPlaced,
          rearScreenPowerMw,
          virtualImageScreenBlocked: rearScreenPlaced,
          calibrationStakeMatched,
          virtualTargetPositions: expectedFrontTargets.map((t) => ({
            id: t.id,
            pos: [t.rearPos.x, y, t.rearPos.z],
          })),
        },
      },
    },
    arTelemetry,
    energizedDevices,
    hazardsTriggered: [],
    objectives: {
      mainActivated: mainMatched,
      mainErrorMm: mainMatched ? 0 : undefined,
      subObjectives: {
        'REC-MAIN': mainMatched,
        rearScreenPlaced,
        rearScreenZeroEnergy: rearScreenPlaced,
        calibrationStakeMatched,
      },
      blackBoxIdsActivated: calibrationStakeMatched ? [config.blackBoxId] : [],
    },
  };
}

/**
 * OPT-08：赫利俄斯主焦室（凹透镜扩束绕障 + 凸透镜准直 + F/2F 导轨 1/u + 1/v = 1/f + Q7B 脉冲总闸）
 */
function solveLensRailChamber(
  config: OpticsChamberConfig,
  rail: LensRailConfig,
  input: ChamberInputSnapshot,
): PhysicsSolveResult<OpticsFieldPayload> {
  const y = config.opticPlaneY;
  const z = rail.opticalAxisZ;

  const lensChoices = ['empty', 'concave', 'convex'] as const;
  const s1Idx = Math.max(0, Math.min(2, Math.round(input.controls[rail.slot1ControlId]?.detentIndex ?? 0)));
  const s2Idx = Math.max(0, Math.min(2, Math.round(input.controls[rail.slot2ControlId]?.detentIndex ?? 0)));
  const slot1Lens = lensChoices[s1Idx];
  const slot2Lens = lensChoices[s2Idx];

  const uIdx = Math.max(
    0,
    Math.min(rail.uDetentCount - 1, Math.round(input.controls[rail.focusLensControlId]?.detentIndex ?? rail.initUDetentIndex)),
  );
  const dIdx = Math.max(
    0,
    Math.min(rail.dDetentCount - 1, Math.round(input.controls[rail.targetScreenControlId]?.detentIndex ?? rail.initDDetentIndex)),
  );

  const uMeters = Number((rail.uMinMeters + uIdx * rail.uStepMeters).toFixed(4));
  const dMeters = Number((rail.dMinMeters + dIdx * rail.dStepMeters).toFixed(4));
  const vTargetMeters = Number((dMeters - uMeters).toFixed(4));
  const f = rail.mainFocalMeters;

  // Stage 1：伽利略扩束绕障计算
  const distSlot1ToAbsorber = rail.absorberX - rail.slot1X;
  let radiusAtAbsorber = rail.inputBeamRadiusMeters;
  if (slot1Lens === 'concave') {
    // 凹透镜发散：r(x) = r0 * (1 + dx / |f1|)
    radiusAtAbsorber = rail.inputBeamRadiusMeters * (1 + distSlot1ToAbsorber / Math.abs(rail.concaveFocalMeters));
  } else if (slot1Lens === 'convex') {
    // 凸透镜会聚，束宽收窄，被中央吸光柱完全拦截
    radiusAtAbsorber = Math.max(0, rail.inputBeamRadiusMeters * (1 - distSlot1ToAbsorber / rail.collimatorFocalMeters));
  }
  const bypassedAbsorber = slot1Lens === 'concave' && radiusAtAbsorber > rail.absorberRadiusMeters + EPS;

  // 检验准直条件：槽 1 到槽 2 间距 + |f_concave| === f_convex
  const distVirtualFocusToSlot2 = Math.abs(rail.concaveFocalMeters) + (rail.slot2X - rail.slot1X);
  const collimated =
    bypassedAbsorber &&
    slot2Lens === 'convex' &&
    Math.abs(distVirtualFocusToSlot2 - rail.collimatorFocalMeters) < 0.05;

  // Stage 2：薄透镜公式 1/u + 1/v = 1/f
  let vComputedMeters: number | null = null;
  let magnification: number | null = null;
  let fluxDensityMultiplier = 0;
  let imageType:
    | 'real_reduced'
    | 'real_equal'
    | 'real_enlarged'
    | 'none_at_focus'
    | 'virtual'
    | 'blocked' = 'blocked';
  let focusErrorMm = Number.POSITIVE_INFINITY;

  if (collimated) {
    if (Math.abs(uMeters - f) < EPS) {
      imageType = 'none_at_focus';
      vComputedMeters = null;
    } else if (uMeters < f) {
      // u < f：虚像 (v < 0)，无法在实靶屏聚能点火！
      imageType = 'virtual';
      vComputedMeters = (uMeters * f) / (uMeters - f);
      magnification = Math.abs(vComputedMeters / uMeters);
    } else {
      vComputedMeters = (uMeters * f) / (uMeters - f);
      magnification = vComputedMeters / uMeters;
      fluxDensityMultiplier = 1 / (magnification * magnification);
      focusErrorMm = Math.abs(vTargetMeters - vComputedMeters) * 1000;
      if (Math.abs(uMeters - 2 * f) < 0.01) {
        imageType = 'real_equal';
      } else if (uMeters > 2 * f) {
        imageType = 'real_reduced';
      } else {
        imageType = 'real_enlarged';
      }
    }
  }

  const sharpRealFocus =
    collimated &&
    vComputedMeters !== null &&
    vComputedMeters > 0 &&
    vTargetMeters > 0 &&
    focusErrorMm <= rail.focusToleranceMm;

  // 隐藏黑匣子 DC-08：u = 2f 等大倒立实像精准校准位 (m = 1.0x)
  const equal2FCalibrated = sharpRealFocus && imageType === 'real_equal';

  // 主焦聚能对准：u > 2f 缩小实像（高能量密度 >= minIgnitionFluxMultiplier）
  const focusAligned =
    sharpRealFocus &&
    imageType === 'real_reduced' &&
    fluxDensityMultiplier >= rail.minIgnitionFluxMultiplier;

  // Stage 3：Q7B 高能脉冲总闸判定（低功率预检期绝不误通关！）
  const pulseTriggered = Boolean(input.pulseTriggered);
  const ignitionSuccess = focusAligned && pulseTriggered;

  // 构建真实几何光束段供渲染器可视化
  const lensX = rail.objectReticleX + uMeters;
  const targetX = rail.objectReticleX + dMeters;
  const segments: OpticalRaySegment[] = [];
  const impacts: OpticalImpactPoint[] = [];

  // 入射段到槽 1
  segments.push({
    from: [rail.emitterX, y, z],
    to: [rail.slot1X, y, z],
    dirDeg: 0,
    wavelength: 'W',
    nm: 550,
    energy: pulseTriggered ? 1.0 : 0.45,
    insidePrism: false,
    hitType: 'lens',
  });

  if (!bypassedAbsorber) {
    segments.push({
      from: [rail.slot1X, y, z],
      to: [rail.absorberX, y, z],
      dirDeg: 0,
      wavelength: 'W',
      nm: 550,
      energy: pulseTriggered ? 0.9 : 0.4,
      insidePrism: false,
      hitType: 'wall',
    });
    impacts.push({
      pos: [rail.absorberX, y, z],
      normal: [-1, 0, 0],
      kind: 'wall',
      wavelength: 'W',
      deviceId: 'PILLAR-ABS-01',
      activated: false,
    });
  } else {
    // 上下两条扩束绕过屏蔽柱的外缘光线
    const rAbs = radiusAtAbsorber;
    const rSlot2 =
      rail.inputBeamRadiusMeters *
      (1 + (rail.slot2X - rail.slot1X) / Math.abs(rail.concaveFocalMeters));
    for (const sign of [1, -1]) {
      segments.push({
        from: [rail.slot1X, y, z + sign * rail.inputBeamRadiusMeters],
        to: [rail.slot2X, y, z + sign * rSlot2],
        dirDeg: dirDegBetween(
          { x: rail.slot1X, z: z + sign * rail.inputBeamRadiusMeters },
          { x: rail.slot2X, z: z + sign * rSlot2 },
        ),
        wavelength: 'W',
        nm: 550,
        energy: pulseTriggered ? 0.95 : 0.45,
        insidePrism: false,
        hitType: 'lens',
      });
    }
    impacts.push({
      pos: [rail.absorberX, y, z + rAbs],
      normal: [0, 0, 1],
      kind: 'lens',
      wavelength: 'W',
      deviceId: rail.slot1ControlId,
      activated: true,
    });

    if (collimated) {
      // 准直平行光送入主汇聚凸透镜
      for (const sign of [1, -1]) {
        segments.push({
          from: [rail.slot2X, y, z + sign * rSlot2],
          to: [lensX, y, z + sign * rSlot2],
          dirDeg: 0,
          wavelength: 'W',
          nm: 550,
          energy: pulseTriggered ? 0.95 : 0.45,
          insidePrism: false,
          hitType: 'lens',
        });
      }
      // 主透镜后汇聚至像点或目标靶屏
      if (vComputedMeters !== null && vComputedMeters > 0) {
        const focusX = lensX + vComputedMeters;
        const endX = Math.min(targetX, focusX);
        const endHalfSpread =
          Math.abs(focusX - endX) < 1e-4
            ? 0
            : rSlot2 * (Math.abs(focusX - endX) / vComputedMeters);
        for (const sign of [1, -1]) {
          segments.push({
            from: [lensX, y, z + sign * rSlot2],
            to: [endX, y, z + sign * endHalfSpread],
            dirDeg: dirDegBetween(
              { x: lensX, z: z + sign * rSlot2 },
              { x: endX, z: z + sign * endHalfSpread },
            ),
            wavelength: ignitionSuccess ? 'R' : 'W',
            nm: ignitionSuccess ? 656 : 550,
            energy: ignitionSuccess ? 1.0 : 0.5,
            insidePrism: false,
            hitType: sharpRealFocus ? 'receiver' : 'screen',
          });
        }
        impacts.push({
          pos: [targetX, y, z],
          normal: [-1, 0, 0],
          kind: 'receiver',
          wavelength: ignitionSuccess ? 'R' : 'W',
          deviceId: 'REC-MAIN',
          activated: ignitionSuccess,
        });
      }
    }
  }

  const arTelemetry: ARTelemetryPrimitive[] = [
    {
      kind: 'lidar_virtual_point',
      pos: [rail.objectReticleX + f, y, z],
      label: `F = ${f.toFixed(2)}m`,
    },
    {
      kind: 'lidar_virtual_point',
      pos: [rail.objectReticleX + 2 * f, y, z],
      label: `2F = ${(2 * f).toFixed(2)}m (DC-08 等大校准)`,
    },
    {
      kind: 'target_badge',
      pos: [lensX, y, z],
      label:
        imageType === 'virtual'
          ? `u=${uMeters.toFixed(2)}m < F · 虚像无法点火`
          : imageType === 'none_at_focus'
            ? `u=${uMeters.toFixed(2)}m = F · 平行光不成像`
            : `u=${uMeters.toFixed(2)}m | v_calc=${vComputedMeters !== null ? vComputedMeters.toFixed(2) : '∞'}m`,
      colorHex: focusAligned ? 0x22c55e : imageType === 'virtual' ? 0xf59e0b : 0x38bdf8,
    },
    {
      kind: 'target_badge',
      pos: [targetX, y, z],
      label: focusAligned
        ? pulseTriggered
          ? 'Q7B 高能脉冲已点火 · 并网成功'
          : '低功率对准就绪 · 请拉动 PULSE_LEVER_HANDLE'
        : `D=${dMeters.toFixed(2)}m | v_target=${vTargetMeters.toFixed(2)}m | 聚能=${fluxDensityMultiplier.toFixed(2)}x`,
      colorHex: ignitionSuccess ? 0xef4444 : focusAligned ? 0x22c55e : 0x94a3b8,
    },
  ];

  const energizedDevices: PhysicsSolveResult<OpticsFieldPayload>['energizedDevices'] = [];
  if (bypassedAbsorber) {
    energizedDevices.push({ deviceId: rail.slot1ControlId, level: 1.0, harmonicStep: 1 });
  }
  if (collimated) {
    energizedDevices.push({ deviceId: rail.slot2ControlId, level: 1.0, harmonicStep: 2 });
  }
  if (sharpRealFocus) {
    energizedDevices.push({ deviceId: rail.focusLensControlId, level: 1.0, harmonicStep: 3 });
  }
  if (ignitionSuccess) {
    energizedDevices.push({ deviceId: 'PULSE_LEVER_HANDLE', level: 1.0, harmonicStep: 4 });
  }

  const receiverStatus: OpticsFieldPayload['receiverStatus'] = {
    'REC-MAIN': {
      hit: collimated && vComputedMeters !== null && vComputedMeters > 0,
      wlMatch: focusAligned,
      aligned: ignitionSuccess,
      errorMm: Number.isFinite(focusErrorMm) ? focusErrorMm : Number.POSITIVE_INFINITY,
    },
    'REC-BB-08': {
      hit: equal2FCalibrated,
      wlMatch: equal2FCalibrated,
      aligned: equal2FCalibrated,
      errorMm: equal2FCalibrated ? focusErrorMm : Number.POSITIVE_INFINITY,
    },
  };

  return {
    discipline: 'optics',
    fieldPayload: {
      segments,
      impacts,
      prismEnergized: false,
      receiverStatus,
      overloadHit: false,
      overloadIds: [],
      mountedDeviceCount: (slot1Lens !== 'empty' ? 1 : 0) + (slot2Lens !== 'empty' ? 1 : 0),
      imaging: {
        mode: 'lens_rail',
        lensRail: {
          slot1Lens,
          slot2Lens,
          bypassedAbsorber,
          collimated,
          uMeters,
          vComputedMeters,
          vTargetMeters,
          focalLengthMeters: f,
          magnification,
          fluxDensityMultiplier,
          imageType,
          focusErrorMm,
          focusAligned,
          equal2FCalibrated,
          pulseTriggered,
          ignitionSuccess,
        },
      },
    },
    arTelemetry,
    energizedDevices,
    hazardsTriggered: [],
    objectives: {
      mainActivated: ignitionSuccess,
      mainErrorMm: ignitionSuccess ? focusErrorMm : undefined,
      subObjectives: {
        bypassedAbsorber,
        collimated,
        focusAligned,
        equal2FCalibrated,
        virtualImageBlocked: imageType === 'virtual',
        pulseTriggered,
        'REC-MAIN': ignitionSuccess,
        'REC-BB-08': equal2FCalibrated,
      },
      blackBoxIdsActivated: equal2FCalibrated ? [config.blackBoxId] : [],
    },
  };
}

export function solveImagingOptics(
  config: OpticsChamberConfig,
  input: ChamberInputSnapshot,
): PhysicsSolveResult<OpticsFieldPayload> {
  if (config.pinholeRig) {
    return solvePinholeChamber(config, config.pinholeRig, input);
  }
  if (config.mirrorWallSymmetry) {
    return solveMirrorWallChamber(config, config.mirrorWallSymmetry, input);
  }
  if (config.lensRail) {
    return solveLensRailChamber(config, config.lensRail, input);
  }
  throw new Error(`Chamber ${config.chamberId} requested imaging solver but has no imaging rig config`);
}

export class ImagingOpticsSolver implements IPhysicsSolver<OpticsChamberConfig, OpticsFieldPayload> {
  readonly discipline = 'optics' as const;

  solve(
    config: OpticsChamberConfig,
    input: ChamberInputSnapshot,
  ): PhysicsSolveResult<OpticsFieldPayload> {
    return solveImagingOptics(config, input);
  }
}

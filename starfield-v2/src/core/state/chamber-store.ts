import type { MirrorConfig, OpticsChamberConfig } from '../types/level-schema.ts';
import type {
  ChamberInputSnapshot,
  DeviceControlState,
  IPhysicsSolver,
  OpticsFieldPayload,
  PhysicsSolveResult,
} from '../types/physics-contract.ts';
import type { ChamberRecordV2, ProgressPayloadV2 } from '../types/save-contract.ts';
import { getSolver } from '../solvers/solver-registry.ts';

export type TimerPhase = 'disabled' | 'standby' | 'running' | 'venting';

export type ChamberEvent =
  | { type: 'detent_changed'; deviceId: string; detentIndex: number; angleDeg: number; stepCount: number }
  | { type: 'device_mounted'; deviceId: string; socketId: string | null; stepCount: number }
  | { type: 'pulse_fired'; success: boolean; pulseAttempts: number }
  | { type: 'overload_triggered'; hazardIds: string[]; lockSeconds: number; overloadCount: number }
  | { type: 'overload_recovered' }
  | { type: 'timer_warn60'; remainingSec: number }
  | { type: 'timer_crit15'; remainingSec: number }
  | { type: 'timer_vent'; ventCount: number }
  | { type: 'main_cleared'; stars: 0 | 1 | 2 | 3; stepCount: number; zeroOverload: boolean; lostThreeStarWindow: boolean }
  | { type: 'blackbox_unlocked'; blackBoxId: string }
  | { type: 'energized_step_up'; deviceId: string; harmonicStep: number };

export type ChamberEventListener = (event: ChamberEvent) => void;

export interface ChamberStoreState {
  snapshot: ChamberInputSnapshot;
  solveResult: PhysicsSolveResult<OpticsFieldPayload>;
  stepCount: number;
  overloadLockRemainingSec: number;
  overloadCount: number;
  zeroOverload: boolean;
  timerPhase: TimerPhase;
  timerRemainingSec: number;
  ventRemainingSec: number;
  paused: boolean;
  lostThreeStarWindow: boolean;
  warn60Fired: boolean;
  crit15Fired: boolean;
  ventCount: number;
  mainHoldProgress: number;
  cleared: boolean;
  stars: 0 | 1 | 2 | 3;
  blackBoxesActivated: string[];
  arUsed: boolean;
  hintUsedCount: number;
  blurApertureMistakes: number;
  railReversals: number;
  railOvershootCount: number;
  mirrorBackScreenMistakes: number;
  quartzLeakCount: number;
  filterBlockMistakeCount: number;
  pulseAttempts: number;
  permanentSubObjectives: string[];
}

const VENT_DURATION_SEC = 3.0;

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function buildInitialControls(config: OpticsChamberConfig): Record<string, DeviceControlState> {
  const controls: Record<string, DeviceControlState> = {};

  for (const m of config.mirrors) {
    const detentsPerRev = Math.round(360 / m.stepDeg);
    const idx = Math.round(normalizeDeg(m.initAngleDeg) / m.stepDeg) % detentsPerRev;
    controls[m.id] = {
      deviceId: m.id,
      detentIndex: idx,
      ...(m.mountable ? { mountedSocketId: m.initSocketId ?? null } : {}),
    };
  }

  for (const sp of config.beamSplitters ?? []) {
    const wrap = sp.detentWrapDeg ?? 180;
    const detentsPerWrap = Math.round(wrap / sp.stepDeg);
    const idx = Math.round((((sp.initAngleDeg % wrap) + wrap) % wrap) / sp.stepDeg) % detentsPerWrap;
    controls[sp.id] = {
      deviceId: sp.id,
      detentIndex: idx,
      ...(sp.mountable ? { mountedSocketId: sp.initSocketId ?? null } : {}),
    };
  }

  if (config.prism && !config.prism.fixed) {
    const step = config.prism.stepDeg ?? 5;
    const wrap = config.prism.detentWrapDeg ?? 120;
    const initDeg = config.prism.initAngleDeg ?? config.prism.rotDeg;
    const detentsPerWrap = Math.round(wrap / step);
    const idx = Math.round((((initDeg % wrap) + wrap) % wrap) / step) % detentsPerWrap;
    controls[config.prism.id] = { deviceId: config.prism.id, detentIndex: idx };
  }

  for (const tank of config.refractTanks ?? []) {
    controls[tank.id] = { deviceId: tank.id, detentIndex: tank.initFilled ? 1 : 0 };
  }

  for (const flt of config.colorFilters ?? []) {
    const idx = flt.initMode === 'R' ? 1 : flt.initMode === 'G' ? 2 : flt.initMode === 'B' ? 3 : 0;
    controls[flt.id] = { deviceId: flt.id, detentIndex: idx };
  }

  if (config.pinholeRig) {
    const rig = config.pinholeRig;
    controls[rig.sourceControlId] = {
      deviceId: rig.sourceControlId,
      detentIndex: Math.round(normalizeDeg(rig.initSourceOrientationDeg) / 90) % 4,
    };
    controls[rig.apertureControlId] = {
      deviceId: rig.apertureControlId,
      detentIndex: rig.initApertureIndex,
    };
    controls[rig.screenControlId] = {
      deviceId: rig.screenControlId,
      detentIndex: rig.initScreenDetentIndex,
    };
  }

  if (config.mirrorWallSymmetry) {
    const sym = config.mirrorWallSymmetry;
    for (let i = 0; i < sym.beaconControlIds.length; i++) {
      controls[sym.beaconControlIds[i]] = {
        deviceId: sym.beaconControlIds[i],
        detentIndex: sym.initBeaconSlots[i],
      };
    }
    controls[sym.rearScreenControlId] = { deviceId: sym.rearScreenControlId, detentIndex: 0 };
    controls[sym.calibrationStakeControlId] = { deviceId: sym.calibrationStakeControlId, detentIndex: -1 };
  }

  if (config.lensRail) {
    const rail = config.lensRail;
    controls[rail.slot1ControlId] = { deviceId: rail.slot1ControlId, detentIndex: 0 };
    controls[rail.slot2ControlId] = { deviceId: rail.slot2ControlId, detentIndex: 0 };
    controls[rail.focusLensControlId] = { deviceId: rail.focusLensControlId, detentIndex: rail.initUDetentIndex };
    controls[rail.targetScreenControlId] = { deviceId: rail.targetScreenControlId, detentIndex: rail.initDDetentIndex };
  }

  return controls;
}

function cloneSnapshot(src: ChamberInputSnapshot): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  for (const [id, ctrl] of Object.entries(src.controls)) {
    controls[id] = { ...ctrl };
  }
  return {
    chamberId: src.chamberId,
    discipline: src.discipline,
    controls,
    pulseTriggered: src.pulseTriggered,
  };
}

export class ChamberStore {
  readonly config: OpticsChamberConfig;
  private readonly solver: IPhysicsSolver<OpticsChamberConfig, OpticsFieldPayload>;
  private readonly listeners = new Set<ChamberEventListener>();
  private readonly mirrorMap = new Map<string, MirrorConfig>();

  snapshot: ChamberInputSnapshot;
  solveResult: PhysicsSolveResult<OpticsFieldPayload>;
  stepCount = 0;

  overloadLockRemainingSec = 0;
  overloadCount = 0;

  timerPhase: TimerPhase;
  timerRemainingSec: number;
  ventRemainingSec = 0;
  paused = false;
  lostThreeStarWindow = false;
  warn60Fired = false;
  crit15Fired = false;
  ventCount = 0;

  private mainHoldSec = 0;
  mainHoldProgress = 0;
  cleared = false;
  stars: 0 | 1 | 2 | 3 = 0;

  readonly blackBoxesActivated = new Set<string>();
  readonly permanentSubObjectives = new Set<string>();
  private maxEnergizedStep = 0;

  // M2 多关工程指标追踪
  arUsed = false;
  hintUsedCount = 0;
  blurApertureMistakes = 0;
  railReversals = 0;
  railOvershootCount = 0;
  private lastRailDirection: -1 | 0 | 1 = 0;
  mirrorBackScreenMistakes = 0;
  quartzLeakCount = 0;
  filterBlockMistakeCount = 0;
  pulseAttempts = 0;

  constructor(
    config: OpticsChamberConfig,
    initialSnapshot?: ChamberInputSnapshot,
    solver?: IPhysicsSolver<OpticsChamberConfig, OpticsFieldPayload>,
  ) {
    this.config = config;
    this.solver = solver ?? getSolver('optics');
    for (const m of config.mirrors) {
      this.mirrorMap.set(m.id, m);
    }

    this.timerPhase = config.softCrisisSeconds > 0 ? 'standby' : 'disabled';
    this.timerRemainingSec = Math.max(0, config.softCrisisSeconds);
    this.snapshot = initialSnapshot
      ? cloneSnapshot(initialSnapshot)
      : {
          chamberId: config.chamberId,
          discipline: config.discipline,
          controls: buildInitialControls(config),
          ...(config.requiresPulseTrigger ? { pulseTriggered: false } : {}),
        };
    this.solveResult = this.solver.solve(this.config, this.snapshot);
    this.maxEnergizedStep = this.computeMaxEnergizedStep(this.solveResult);
    this.recordPermanentObjectives(this.solveResult, false);
  }

  get zeroOverload(): boolean {
    return this.overloadCount === 0;
  }

  on(listener: ChamberEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  off(listener: ChamberEventListener): void {
    this.listeners.delete(listener);
  }

  private emit(event: ChamberEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  markArUsed(): void {
    this.arUsed = true;
  }

  markHintUsed(): void {
    this.hintUsedCount += 1;
  }

  getMirrorAngleDeg(deviceId: string): number {
    const mirror = this.mirrorMap.get(deviceId);
    if (!mirror) return 0;
    const ctrl = this.snapshot.controls[deviceId];
    const detent = ctrl ? ctrl.detentIndex : Math.round(normalizeDeg(mirror.initAngleDeg) / mirror.stepDeg);
    return normalizeDeg(detent * mirror.stepDeg);
  }

  setMirrorAngleDeg(deviceId: string, angleDeg: number): boolean {
    const mirror = this.mirrorMap.get(deviceId);
    if (!mirror) return false;
    const detentsPerRev = Math.round(360 / mirror.stepDeg);
    const targetDetent = ((Math.round(angleDeg / mirror.stepDeg) % detentsPerRev) + detentsPerRev) % detentsPerRev;
    return this.applyDetent(mirror, targetDetent);
  }

  stepMirrorDetent(deviceId: string, deltaDetents: number): boolean {
    const mirror = this.mirrorMap.get(deviceId);
    if (!mirror || deltaDetents === 0) return false;
    const detentsPerRev = Math.round(360 / mirror.stepDeg);
    const current =
      this.snapshot.controls[deviceId]?.detentIndex ?? Math.round(normalizeDeg(mirror.initAngleDeg) / mirror.stepDeg);
    const targetDetent = (((current + deltaDetents) % detentsPerRev) + detentsPerRev) % detentsPerRev;
    return this.applyDetent(mirror, targetDetent);
  }

  /**
   * 通用机械档位控制接口：覆盖三棱镜旋转、分束器、液槽注排、滤色门、小孔导轨、平面镜网格与透镜导轨
   */
  setControlDetent(deviceId: string, detentIndex: number): boolean {
    const mirror = this.mirrorMap.get(deviceId);
    if (mirror) {
      const detentsPerRev = Math.round(360 / mirror.stepDeg);
      const norm = ((Math.round(detentIndex) % detentsPerRev) + detentsPerRev) % detentsPerRev;
      return this.applyDetent(mirror, norm);
    }

    if (this.overloadLockRemainingSec > 0) {
      return false;
    }

    const prevCtrl = this.snapshot.controls[deviceId];
    const prevDetent = prevCtrl?.detentIndex;
    const nextDetent = Math.round(detentIndex);
    if (prevDetent === nextDetent) {
      return false;
    }

    if (this.timerPhase === 'standby') {
      this.timerPhase = 'running';
    }

    // 记录 OPT-02 小孔导轨方向折返与目标过冲
    if (this.config.pinholeRig && deviceId === this.config.pinholeRig.screenControlId && prevDetent !== undefined) {
      const rig = this.config.pinholeRig;
      const targetDetent = Math.round((rig.uMeters * rig.targetMagnification - rig.vMinMeters) / rig.vStepMeters);
      const dir: -1 | 1 = nextDetent > prevDetent ? 1 : -1;
      if (this.lastRailDirection !== 0 && dir !== this.lastRailDirection) {
        this.railReversals += 1;
      }
      if (
        (prevDetent < targetDetent && nextDetent > targetDetent) ||
        (prevDetent > targetDetent && nextDetent < targetDetent) ||
        (prevDetent === targetDetent && nextDetent !== targetDetent)
      ) {
        this.railOvershootCount += 1;
      }
      this.lastRailDirection = dir;
    }

    this.snapshot.controls[deviceId] = {
      ...(prevCtrl ?? { deviceId, detentIndex: nextDetent }),
      deviceId,
      detentIndex: nextDetent,
    };
    this.stepCount += 1;

    // 计算展示角度（对旋转器件有意义，其余为 0）
    let angleDeg = 0;
    const sp = this.config.beamSplitters?.find((s) => s.id === deviceId);
    if (sp) {
      const wrap = sp.detentWrapDeg ?? 180;
      angleDeg = (((nextDetent * sp.stepDeg) % wrap) + wrap) % wrap;
    } else if (this.config.prism && this.config.prism.id === deviceId && !this.config.prism.fixed) {
      const step = this.config.prism.stepDeg ?? 5;
      const wrap = this.config.prism.detentWrapDeg ?? 120;
      angleDeg = (((nextDetent * step) % wrap) + wrap) % wrap;
    }

    const prevMaxStep = this.maxEnergizedStep;
    this.solveResult = this.solver.solve(this.config, this.snapshot);

    // 记录各物理误区计数
    this.recordControlMistakes(deviceId, nextDetent);

    this.emit({
      type: 'detent_changed',
      deviceId,
      detentIndex: nextDetent,
      angleDeg,
      stepCount: this.stepCount,
    });

    this.processSolveSideEffects(prevMaxStep);
    return true;
  }

  /**
   * Q6B 器材舱自由布设：将器件安装至指定卡口（传 null 表示拆回收纳舱）
   */
  mountDeviceToSocket(deviceId: string, socketId: string | null): boolean {
    if (this.overloadLockRemainingSec > 0) return false;
    if (socketId !== null) {
      const valid = (this.config.sockets ?? []).some((s) => s.id === socketId);
      if (!valid) return false;
    }
    const prevCtrl = this.snapshot.controls[deviceId];
    if (prevCtrl && prevCtrl.mountedSocketId === socketId) {
      return false;
    }

    if (this.timerPhase === 'standby') {
      this.timerPhase = 'running';
    }

    // 若目标卡口已有其他器件，先自动卸回收纳舱
    if (socketId !== null) {
      for (const ctrl of Object.values(this.snapshot.controls)) {
        if (ctrl.deviceId !== deviceId && ctrl.mountedSocketId === socketId) {
          ctrl.mountedSocketId = null;
        }
      }
    }

    this.snapshot.controls[deviceId] = {
      ...(prevCtrl ?? { deviceId, detentIndex: 0 }),
      deviceId,
      mountedSocketId: socketId,
    };
    this.stepCount += 1;

    const prevMaxStep = this.maxEnergizedStep;
    this.solveResult = this.solver.solve(this.config, this.snapshot);

    this.emit({
      type: 'device_mounted',
      deviceId,
      socketId,
      stepCount: this.stepCount,
    });

    this.processSolveSideEffects(prevMaxStep);
    return true;
  }

  /**
   * Q7B 高能脉冲激发总闸（OPT-08 专属）：低功率预检不误通关，拉闸瞬间执行一次性脉冲点火判定
   */
  triggerPulse(): boolean {
    if (!this.config.requiresPulseTrigger || this.cleared || this.overloadLockRemainingSec > 0) {
      return false;
    }

    if (this.timerPhase === 'standby') {
      this.timerPhase = 'running';
    }

    this.pulseAttempts += 1;
    this.snapshot.pulseTriggered = true;
    const prevMaxStep = this.maxEnergizedStep;
    this.solveResult = this.solver.solve(this.config, this.snapshot);
    this.processSolveSideEffects(prevMaxStep);

    const success = this.solveResult.objectives.mainActivated;
    this.emit({
      type: 'pulse_fired',
      success,
      pulseAttempts: this.pulseAttempts,
    });

    if (success) {
      this.cleared = true;
      this.mainHoldProgress = 1;
      this.stars = this.computeStars();
      this.emit({
        type: 'main_cleared',
        stars: this.stars,
        stepCount: this.stepCount,
        zeroOverload: this.zeroOverload,
        lostThreeStarWindow: this.lostThreeStarWindow,
      });
      return true;
    }

    // 点火未命中：复位总闸回低功率调试态，保留已调导轨，记录失败次数
    this.snapshot.pulseTriggered = false;
    this.solveResult = this.solver.solve(this.config, this.snapshot);
    return false;
  }

  private recordControlMistakes(deviceId: string, nextDetent: number): void {
    // OPT-02：误切大孔（模糊档 detent=2）
    if (this.config.pinholeRig && deviceId === this.config.pinholeRig.apertureControlId && nextDetent === 2) {
      this.blurApertureMistakes += 1;
    }
    // OPT-04：镜后误放实像感光屏
    if (
      this.config.mirrorWallSymmetry &&
      deviceId === this.config.mirrorWallSymmetry.rearScreenControlId &&
      nextDetent > 0
    ) {
      this.mirrorBackScreenMistakes += 1;
    }
    // OPT-07：滤色门错误遮挡阻断光路
    if (
      this.config.colorFilters?.some((f) => f.id === deviceId) &&
      (this.solveResult.fieldPayload.filterBlockedIds?.includes(deviceId) ?? false)
    ) {
      this.filterBlockMistakeCount += 1;
    }
  }

  private applyDetent(mirror: MirrorConfig, targetDetent: number): boolean {
    if (this.overloadLockRemainingSec > 0) {
      return false;
    }
    const prev = this.snapshot.controls[mirror.id]?.detentIndex;
    if (prev === targetDetent) {
      return false;
    }

    // 首次操纵装置时启动策略 A 软危机倒计时（免计时关保持 disabled）
    if (this.timerPhase === 'standby') {
      this.timerPhase = 'running';
    }

    this.snapshot.controls[mirror.id] = {
      ...(this.snapshot.controls[mirror.id] ?? { deviceId: mirror.id, detentIndex: targetDetent }),
      deviceId: mirror.id,
      detentIndex: targetDetent,
    };
    this.stepCount += 1;
    const angleDeg = normalizeDeg(targetDetent * mirror.stepDeg);

    // P0: 必须先基于新档位更新 solveResult，再派发 detent_changed，避免渲染滞后 1 档
    const prevMaxStep = this.maxEnergizedStep;
    this.solveResult = this.solver.solve(this.config, this.snapshot);

    // OPT-06：检测石英柱漏光盲扫
    if (this.solveResult.fieldPayload.quartzStatus) {
      const anyLeaked = Object.values(this.solveResult.fieldPayload.quartzStatus).some((q) => q.leaked);
      if (anyLeaked) {
        this.quartzLeakCount += 1;
      }
    }

    this.emit({
      type: 'detent_changed',
      deviceId: mirror.id,
      detentIndex: targetDetent,
      angleDeg,
      stepCount: this.stepCount,
    });

    this.processSolveSideEffects(prevMaxStep);
    return true;
  }

  private processSolveSideEffects(prevMaxStep: number): void {
    // 1. 检测谐波阶梯上升
    const currMaxStep = this.computeMaxEnergizedStep(this.solveResult);
    if (currMaxStep > prevMaxStep) {
      const topDevice = this.solveResult.energizedDevices.find((d) => d.harmonicStep === currMaxStep);
      this.emit({
        type: 'energized_step_up',
        deviceId: topDevice ? topDevice.deviceId : 'UNKNOWN',
        harmonicStep: currMaxStep,
      });
    }
    this.maxEnergizedStep = currMaxStep;

    // 2. 永久记录黑匣子激活与次级校准目标
    this.recordPermanentObjectives(this.solveResult, true);

    // 3. 检测过载禁区触发
    if (this.solveResult.hazardsTriggered.length > 0) {
      const lockSeconds = Math.max(
        ...this.solveResult.hazardsTriggered.map((h) => h.lockSeconds),
      );
      this.overloadLockRemainingSec = lockSeconds;
      this.overloadCount += 1;
      this.mainHoldSec = 0;
      this.mainHoldProgress = 0;
      this.emit({
        type: 'overload_triggered',
        hazardIds: this.solveResult.hazardsTriggered.map((h) => h.hazardId),
        lockSeconds,
        overloadCount: this.overloadCount,
      });
    }

    // 4. 若主接收腔失锁，重置 0.40s 保持进度
    if (!this.solveResult.objectives.mainActivated && !this.cleared) {
      this.mainHoldSec = 0;
      this.mainHoldProgress = 0;
    }
  }

  private computeMaxEnergizedStep(result: PhysicsSolveResult<OpticsFieldPayload>): number {
    let maxStep = 0;
    for (const dev of result.energizedDevices) {
      if (dev.harmonicStep > maxStep) maxStep = dev.harmonicStep;
    }
    return maxStep;
  }

  private recordPermanentObjectives(
    result: PhysicsSolveResult<OpticsFieldPayload>,
    emitEvent: boolean,
  ): void {
    for (const bbId of result.objectives.blackBoxIdsActivated) {
      if (!this.blackBoxesActivated.has(bbId)) {
        this.blackBoxesActivated.add(bbId);
        if (emitEvent) {
          this.emit({ type: 'blackbox_unlocked', blackBoxId: bbId });
        }
      }
    }
    for (const rec of this.config.receivers) {
      if (rec.role === 'calibration' && result.objectives.subObjectives[rec.id]) {
        this.permanentSubObjectives.add(rec.id);
      }
    }
  }

  tick(dtSec: number): void {
    if (dtSec <= 0 || !Number.isFinite(dtSec)) return;

    // 1. 过载冷却锁定计时（暂停时冻结）
    if (!this.paused && this.overloadLockRemainingSec > 0) {
      this.overloadLockRemainingSec = Math.max(0, this.overloadLockRemainingSec - dtSec);
      if (this.overloadLockRemainingSec === 0) {
        this.emit({ type: 'overload_recovered' });
      }
    }

    // 2. 策略 A 软危机倒计时（免计时关、暂停或通关后冻结）
    if (!this.paused && !this.cleared && this.timerPhase !== 'disabled') {
      if (this.timerPhase === 'running') {
        this.timerRemainingSec = Math.max(0, this.timerRemainingSec - dtSec);
        if (!this.warn60Fired && this.timerRemainingSec <= 60) {
          this.warn60Fired = true;
          this.emit({ type: 'timer_warn60', remainingSec: this.timerRemainingSec });
        }
        if (!this.crit15Fired && this.timerRemainingSec <= 15) {
          this.crit15Fired = true;
          this.emit({ type: 'timer_crit15', remainingSec: this.timerRemainingSec });
        }
        if (this.timerRemainingSec <= 0) {
          // 进入 3 秒热排放：严禁重置任何机关角度/导轨，锁定失去 3 星窗口
          this.timerPhase = 'venting';
          this.ventRemainingSec = VENT_DURATION_SEC;
          this.lostThreeStarWindow = true;
          this.ventCount += 1;
          this.emit({ type: 'timer_vent', ventCount: this.ventCount });
        }
      } else if (this.timerPhase === 'venting') {
        this.ventRemainingSec = Math.max(0, this.ventRemainingSec - dtSec);
        if (this.ventRemainingSec <= 0) {
          this.timerPhase = 'running';
          this.timerRemainingSec = this.config.softCrisisSeconds;
        }
      }
    }

    // 3. 主接收腔 0.40s 稳定充能通关判定（Q7B 脉冲总闸关由 triggerPulse() 触发，不自动通过）
    if (!this.paused && !this.cleared && !this.config.requiresPulseTrigger) {
      if (this.solveResult.objectives.mainActivated && this.overloadLockRemainingSec <= 0) {
        this.mainHoldSec += dtSec;
        const holdTarget = Math.max(1e-6, this.config.holdToClearSeconds);
        this.mainHoldProgress = Math.min(1, this.mainHoldSec / holdTarget);
        if (this.mainHoldSec >= this.config.holdToClearSeconds) {
          this.cleared = true;
          this.mainHoldProgress = 1;
          this.stars = this.computeStars();
          this.emit({
            type: 'main_cleared',
            stars: this.stars,
            stepCount: this.stepCount,
            zeroOverload: this.zeroOverload,
            lostThreeStarWindow: this.lostThreeStarWindow,
          });
        }
      } else {
        this.mainHoldSec = 0;
        this.mainHoldProgress = 0;
      }
    }
  }

  private computeStars(): 0 | 1 | 2 | 3 {
    if (!this.cleared) return 0;

    switch (this.config.starRule) {
      case 'opt01_tutorial_ar_cal': {
        if (this.hintUsedCount > 0) return 1;
        if (this.arUsed && this.permanentSubObjectives.has('REC-CAL-01')) return 3;
        return 2;
      }
      case 'opt02_pinhole_precision': {
        if (this.blurApertureMistakes > 2) return 1;
        if (this.railOvershootCount === 0 && this.railReversals <= 1) return 3;
        return 2;
      }
      case 'opt04_mirror_symmetry': {
        if (this.mirrorBackScreenMistakes > 0) return 1;
        return this.lostThreeStarWindow ? 2 : 3;
      }
      case 'opt05_splitter_quota': {
        const quota = this.config.ratedDeviceQuota ?? 3;
        const mounted = this.solveResult.fieldPayload.mountedDeviceCount ?? 0;
        if (mounted > quota) return 1;
        return this.lostThreeStarWindow ? 2 : 3;
      }
      case 'opt06_refract_tir': {
        if (!this.zeroOverload || this.quartzLeakCount > 0) return 1;
        return this.lostThreeStarWindow ? 2 : 3;
      }
      case 'opt07_dispersion_filter': {
        if (this.filterBlockMistakeCount > 0) return 1;
        return this.lostThreeStarWindow ? 2 : 3;
      }
      case 'opt08_lens_pulse': {
        if (this.pulseAttempts !== 1) return 1;
        return this.lostThreeStarWindow ? 2 : 3;
      }
      case 'opt03_overload_timer':
      default: {
        if (!this.zeroOverload) return 1;
        if (this.lostThreeStarWindow) return 2;
        return 3;
      }
    }
  }

  resetChamber(preserveBlackBoxes = true): void {
    this.snapshot = {
      chamberId: this.config.chamberId,
      discipline: this.config.discipline,
      controls: buildInitialControls(this.config),
      ...(this.config.requiresPulseTrigger ? { pulseTriggered: false } : {}),
    };
    this.stepCount = 0;
    this.overloadLockRemainingSec = 0;
    this.overloadCount = 0;
    this.timerPhase = this.config.softCrisisSeconds > 0 ? 'standby' : 'disabled';
    this.timerRemainingSec = Math.max(0, this.config.softCrisisSeconds);
    this.ventRemainingSec = 0;
    this.lostThreeStarWindow = false;
    this.warn60Fired = false;
    this.crit15Fired = false;
    this.ventCount = 0;
    this.mainHoldSec = 0;
    this.mainHoldProgress = 0;
    this.cleared = false;
    this.stars = 0;
    this.arUsed = false;
    this.hintUsedCount = 0;
    this.blurApertureMistakes = 0;
    this.railReversals = 0;
    this.railOvershootCount = 0;
    this.lastRailDirection = 0;
    this.mirrorBackScreenMistakes = 0;
    this.quartzLeakCount = 0;
    this.filterBlockMistakeCount = 0;
    this.pulseAttempts = 0;
    this.permanentSubObjectives.clear();
    if (!preserveBlackBoxes) {
      this.blackBoxesActivated.clear();
    }
    this.solveResult = this.solver.solve(this.config, this.snapshot);
    this.maxEnergizedStep = this.computeMaxEnergizedStep(this.solveResult);
    this.recordPermanentObjectives(this.solveResult, false);
  }

  getState(): ChamberStoreState {
    return {
      snapshot: cloneSnapshot(this.snapshot),
      solveResult: this.solveResult,
      stepCount: this.stepCount,
      overloadLockRemainingSec: this.overloadLockRemainingSec,
      overloadCount: this.overloadCount,
      zeroOverload: this.zeroOverload,
      timerPhase: this.timerPhase,
      timerRemainingSec: this.timerRemainingSec,
      ventRemainingSec: this.ventRemainingSec,
      paused: this.paused,
      lostThreeStarWindow: this.lostThreeStarWindow,
      warn60Fired: this.warn60Fired,
      crit15Fired: this.crit15Fired,
      ventCount: this.ventCount,
      mainHoldProgress: this.mainHoldProgress,
      cleared: this.cleared,
      stars: this.stars,
      blackBoxesActivated: Array.from(this.blackBoxesActivated),
      arUsed: this.arUsed,
      hintUsedCount: this.hintUsedCount,
      blurApertureMistakes: this.blurApertureMistakes,
      railReversals: this.railReversals,
      railOvershootCount: this.railOvershootCount,
      mirrorBackScreenMistakes: this.mirrorBackScreenMistakes,
      quartzLeakCount: this.quartzLeakCount,
      filterBlockMistakeCount: this.filterBlockMistakeCount,
      pulseAttempts: this.pulseAttempts,
      permanentSubObjectives: Array.from(this.permanentSubObjectives),
    };
  }
}

export interface ChapterChamberSummary {
  chamberId: string;
  cleared: boolean;
  stars: 0 | 1 | 2 | 3;
  bestSteps: number;
  zeroOverload: boolean;
  bestPulseAttempts?: number;
}

/**
 * 第一章《赫利俄斯·光子阵列》跨关进度管理器（多关星级、8 枚黑匣子集合与 0/8 → 8/8 并网进度）
 */
export class HeliosChapterProgressStore {
  static readonly CHAMBER_IDS = [
    'OPT-01',
    'OPT-02',
    'OPT-03',
    'OPT-04',
    'OPT-05',
    'OPT-06',
    'OPT-07',
    'OPT-08',
  ] as const;

  private readonly records = new Map<string, ChapterChamberSummary>();
  private readonly blackBoxes = new Set<string>();

  constructor() {
    for (const id of HeliosChapterProgressStore.CHAMBER_IDS) {
      this.records.set(id, {
        chamberId: id,
        cleared: false,
        stars: 0,
        bestSteps: 0,
        zeroOverload: false,
      });
    }
  }

  recordChamberState(chamberId: string, state: ChamberStoreState): void {
    for (const bb of state.blackBoxesActivated) {
      this.blackBoxes.add(bb);
    }
    const existing = this.records.get(chamberId);
    if (!existing) return;

    if (state.cleared) {
      existing.cleared = true;
      existing.stars = Math.max(existing.stars, state.stars) as 0 | 1 | 2 | 3;
      existing.zeroOverload = existing.zeroOverload || state.zeroOverload;
      if (state.stepCount > 0) {
        existing.bestSteps =
          existing.bestSteps === 0 ? state.stepCount : Math.min(existing.bestSteps, state.stepCount);
      }
      if (state.pulseAttempts > 0) {
        existing.bestPulseAttempts =
          existing.bestPulseAttempts === undefined
            ? state.pulseAttempts
            : Math.min(existing.bestPulseAttempts, state.pulseAttempts);
      }
    }
  }

  getGridProgress(): { completed: number; total: number; ratio: number; totalStars: number; maxStars: number } {
    let completed = 0;
    let totalStars = 0;
    for (const rec of this.records.values()) {
      if (rec.cleared) completed += 1;
      totalStars += rec.stars;
    }
    const total = HeliosChapterProgressStore.CHAMBER_IDS.length;
    return {
      completed,
      total,
      ratio: completed / total,
      totalStars,
      maxStars: total * 3,
    };
  }

  getUnlockedBlackBoxes(): string[] {
    return Array.from(this.blackBoxes).sort();
  }

  getChamberRecord(chamberId: string): ChapterChamberSummary | undefined {
    const rec = this.records.get(chamberId);
    return rec ? { ...rec } : undefined;
  }

  getSummary(): {
    completed: number;
    total: number;
    ratio: number;
    totalStars: number;
    maxStars: number;
    blackBoxes: string[];
    chambers: Record<string, ChapterChamberSummary>;
  } {
    const grid = this.getGridProgress();
    const chambers: Record<string, ChapterChamberSummary> = {};
    for (const [id, rec] of this.records.entries()) {
      chambers[id] = { ...rec };
    }
    return {
      ...grid,
      blackBoxes: this.getUnlockedBlackBoxes(),
      chambers,
    };
  }

  hydrateFromPayload(payload: ProgressPayloadV2 | null): void {
    if (!payload) return;
    for (const bb of payload.blackBoxes ?? []) {
      this.blackBoxes.add(bb);
    }
    for (const [id, saved] of Object.entries(payload.chambers ?? {})) {
      const rec = this.records.get(id);
      if (!rec) continue;
      if (saved.stars > 0) {
        rec.cleared = true;
        rec.stars = Math.max(rec.stars, saved.stars) as 0 | 1 | 2 | 3;
      }
      if (saved.bestSteps > 0) {
        rec.bestSteps = rec.bestSteps === 0 ? saved.bestSteps : Math.min(rec.bestSteps, saved.bestSteps);
      }
      rec.zeroOverload = rec.zeroOverload || saved.zeroOverload;
    }
  }

  /**
   * 账号切换或退出登录时彻底清空内存章节进度，杜绝跨账号残留
   */
  reset(): void {
    this.blackBoxes.clear();
    for (const id of HeliosChapterProgressStore.CHAMBER_IDS) {
      this.records.set(id, {
        chamberId: id,
        cleared: false,
        stars: 0,
        bestSteps: 0,
        zeroOverload: false,
      });
    }
  }

  replaceFromPayload(payload: ProgressPayloadV2 | null): void {
    this.reset();
    this.hydrateFromPayload(payload);
  }

  exportToPayload(currentChamber: string, activeSnapshot: ChamberInputSnapshot): ProgressPayloadV2 {
    const chambers: Record<string, ChamberRecordV2> = {};
    const archives: string[] = [];
    for (const [id, rec] of this.records.entries()) {
      if (rec.cleared || rec.stars > 0) {
        chambers[id] = {
          stars: rec.stars,
          bestSteps: rec.bestSteps,
          zeroOverload: rec.zeroOverload,
        };
        const idx = id.replace('OPT-', '');
        archives.push(`CARD-OPT-${idx}`);
      }
    }
    return {
      format: 2,
      contentVersion: '2.0.0-m2',
      currentChapter: 'HELIOS',
      currentChamber,
      chambers,
      blackBoxes: this.getUnlockedBlackBoxes(),
      archives,
      activeSnapshot: cloneSnapshot(activeSnapshot),
    };
  }
}

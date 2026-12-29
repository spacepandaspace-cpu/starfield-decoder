#!/usr/bin/env node
import assert from 'node:assert/strict';
import { OPT_03_CONFIG, createInitialOpt03Snapshot } from '../src/core/levels/helios/opt-03.config.ts';
import { OpticsSolver } from '../src/core/solvers/optics/optics-solver.ts';
import { getSolver } from '../src/core/solvers/solver-registry.ts';
import { ChamberStore } from '../src/core/state/chamber-store.ts';
import {
  loadLocalPreferences,
  mergeProgressMonotonic,
  saveLocalPreferences,
} from '../src/core/state/sync-adapter.ts';

function makeSnapshot(a1, a2, a3) {
  return {
    chamberId: OPT_03_CONFIG.chamberId,
    discipline: 'optics',
    controls: {
      'MIR-01': { deviceId: 'MIR-01', detentIndex: a1 / 5 },
      'MIR-02': { deviceId: 'MIR-02', detentIndex: a2 / 5 },
      'MIR-03': { deviceId: 'MIR-03', detentIndex: a3 / 5 },
    },
  };
}

console.log('=== [1] Solver Registry & 光学核心基础检查 ===');
const solver = getSolver('optics');
assert.ok(solver instanceof OpticsSolver, 'registry should return OpticsSolver');

// 验证主解 (135°, 315°, 100°) 的白光合并、三棱镜色散、充能阶梯与 AR 遥测
const mainRes = solver.solve(OPT_03_CONFIG, makeSnapshot(135, 315, 100));
assert.equal(mainRes.objectives.mainActivated, true, 'main solution must activate REC-MAIN');
assert.ok(
  typeof mainRes.objectives.mainErrorMm === 'number' && mainRes.objectives.mainErrorMm < 0.1,
  `mainErrorMm should be < 0.1mm, got ${mainRes.objectives.mainErrorMm}`,
);
assert.equal(mainRes.fieldPayload.prismEnergized, true, 'prism must be energized on main solution');

const whiteSegs = mainRes.fieldPayload.segments.filter((s) => s.wavelength === 'W');
const redSegs = mainRes.fieldPayload.segments.filter((s) => s.wavelength === 'R');
const greenSegs = mainRes.fieldPayload.segments.filter((s) => s.wavelength === 'G');
const blueSegs = mainRes.fieldPayload.segments.filter((s) => s.wavelength === 'B');
assert.equal(whiteSegs.length, 3, 'pre-prism should emit 3 combined W segments (EMIT->MIR1->MIR2->PRISM)');
assert.ok(redSegs.length >= 3, 'post-prism R segments must exist');
assert.ok(greenSegs.length >= 2, 'post-prism G segments must exist');
assert.ok(blueSegs.length >= 2, 'post-prism B segments must exist');

assert.deepEqual(
  mainRes.energizedDevices.map((d) => [d.deviceId, d.harmonicStep]),
  [
    ['MIR-01', 1],
    ['MIR-02', 2],
    ['PRISM-01', 3],
    ['MIR-03', 4],
  ],
  'harmonicStep order must be MIR-01(1), MIR-02(2), PRISM-01(3), MIR-03(4)',
);

assert.ok(mainRes.arTelemetry.some((p) => p.kind === 'normal_axis'), 'arTelemetry must include normal_axis');
assert.ok(mainRes.arTelemetry.some((p) => p.kind === 'angle_arc'), 'arTelemetry must include angle_arc');
assert.ok(mainRes.arTelemetry.some((p) => p.kind === 'hazard_sector'), 'arTelemetry must include hazard_sector');
assert.ok(
  mainRes.arTelemetry.some((p) => p.kind === 'target_badge' && p.label.includes('656nm RED')),
  'arTelemetry must include REC-MAIN target_badge',
);
assert.ok(
  mainRes.arTelemetry.some((p) => p.kind === 'target_badge' && p.label.includes('450nm BLUE')),
  'arTelemetry must include REC-BLACKBOX target_badge',
);
console.log(
  `  主解命中误差: ${mainRes.objectives.mainErrorMm.toFixed(4)} mm | 白光段=${whiteSegs.length}, R=${redSegs.length}, G=${greenSegs.length}, B=${blueSegs.length}`,
);

console.log('\n=== [2] 过载禁区 OVL-01 与安全路径检查 ===');
const overloadAngles = [];
for (let a1 = 0; a1 < 360; a1 += 5) {
  const res = solver.solve(OPT_03_CONFIG, makeSnapshot(a1, 295, 150));
  if (res.fieldPayload.overloadHit) {
    overloadAngles.push(a1);
  }
}
assert.ok(overloadAngles.includes(120), `OVL-01 must trigger at MIR-01=120°, got [${overloadAngles.join(', ')}]`);
const safePath = [165, 160, 155, 150, 145, 140, 135];
const safeOverloads = safePath.filter((a) => overloadAngles.includes(a));
assert.equal(safeOverloads.length, 0, `safe path 165->135 must have 0 overload, got ${safeOverloads}`);
console.log(`  OVL-01 触发档位: ${overloadAngles.map((a) => `${a}°`).join(', ')} | 安全路径 165°->135° 零过载 ✅`);

console.log('\n=== [3] 全量 72 × 72 × 72 = 373,248 组合穷举验算 ===');
const t0 = Date.now();
const mainSolutions = [];
const hiddenSolutions = [];
const shortcuts = [];

for (let a1 = 0; a1 < 360; a1 += 5) {
  for (let a2 = 0; a2 < 360; a2 += 5) {
    // 预检 (a1, a2, 0) 是否接触 MIR-03（正面反射或背面命中）
    const probe = solver.solve(OPT_03_CONFIG, makeSnapshot(a1, a2, 0));
    const touchesM3 =
      probe.energizedDevices.some((d) => d.deviceId === 'MIR-03') ||
      probe.fieldPayload.impacts.some((imp) => imp.deviceId === 'MIR-03');

    if (!touchesM3) {
      if (probe.objectives.mainActivated) {
        shortcuts.push({ type: 'MAIN_BYPASS_M3', angles: [a1, a2, 0] });
      }
      if (probe.objectives.blackBoxIdsActivated.includes('CORE-HEL-03')) {
        shortcuts.push({ type: 'BB_BYPASS_M3', angles: [a1, a2, 0] });
      }
      continue;
    }

    for (let a3 = 0; a3 < 360; a3 += 5) {
      const res = solver.solve(OPT_03_CONFIG, makeSnapshot(a1, a2, a3));
      const mirrorCount = res.energizedDevices.filter((d) => d.deviceId.startsWith('MIR-')).length;
      const passedPrism = res.fieldPayload.prismEnergized;

      if (res.objectives.mainActivated) {
        const errMm = res.objectives.mainErrorMm ?? Number.POSITIVE_INFINITY;
        mainSolutions.push({ angles: [a1, a2, a3], errMm });
        if (!passedPrism || mirrorCount < 3) {
          shortcuts.push({ type: 'MAIN_SHORTCUT', angles: [a1, a2, a3] });
        }
      }

      if (res.objectives.blackBoxIdsActivated.includes('CORE-HEL-03')) {
        const bbStatus = res.fieldPayload.receiverStatus['REC-BLACKBOX'];
        const errMm = bbStatus ? bbStatus.errorMm : Number.POSITIVE_INFINITY;
        hiddenSolutions.push({ angles: [a1, a2, a3], errMm });
        if (!passedPrism || mirrorCount < 3) {
          shortcuts.push({ type: 'BB_SHORTCUT', angles: [a1, a2, a3] });
        }
      }
    }
  }
}

const elapsedMs = Date.now() - t0;
console.log(`  穷举耗时: ${elapsedMs} ms`);
console.log(`  主解 (${mainSolutions.length}):`, mainSolutions);
console.log(`  隐藏解 (${hiddenSolutions.length}):`, hiddenSolutions);
console.log(`  捷径 (${shortcuts.length}):`, shortcuts);

assert.equal(mainSolutions.length, 1, 'must have exactly 1 main solution');
assert.deepEqual(mainSolutions[0].angles, [135, 315, 100], 'main solution must be [135, 315, 100]');
assert.ok(mainSolutions[0].errMm < 0.1, `main solution error must be < 0.1mm, got ${mainSolutions[0].errMm}`);

assert.equal(hiddenSolutions.length, 1, 'must have exactly 1 hidden solution');
assert.deepEqual(hiddenSolutions[0].angles, [135, 315, 70], 'hidden solution must be [135, 315, 70]');
assert.ok(hiddenSolutions[0].errMm < 0.1, `hidden solution error must be < 0.1mm, got ${hiddenSolutions[0].errMm}`);

assert.equal(shortcuts.length, 0, 'must have 0 shortcuts');

console.log('\n=== [4] ChamberStore 状态机测试 ===');
{
  const events = [];
  const store = new ChamberStore(OPT_03_CONFIG, createInitialOpt03Snapshot());
  store.on((ev) => events.push(ev));

  // 4.1 初始 standby，不倒计时
  assert.equal(store.timerPhase, 'standby');
  assert.equal(store.timerRemainingSec, 210);
  store.tick(5);
  assert.equal(store.timerRemainingSec, 210, 'standby must not tick down');

  // 4.2 首次操纵启动倒计时 + P0 回归断言：detent_changed 回调瞬间 solveResult 必须已是新角度结果
  let sawFreshMir1InCallback = false;
  let sawFreshMir2InCallback = false;
  const unsubSyncCheck = store.on((ev) => {
    if (ev.type === 'detent_changed' && ev.deviceId === 'MIR-01' && ev.angleDeg === 135) {
      const energized = store.getState().solveResult.energizedDevices.map((d) => d.deviceId);
      assert.ok(energized.includes('MIR-02'), 'P0 regression: MIR-02 must already be energized inside MIR-01 detent_changed callback');
      sawFreshMir1InCallback = true;
    }
    if (ev.type === 'detent_changed' && ev.deviceId === 'MIR-02' && ev.angleDeg === 315) {
      const stateNow = store.getState();
      assert.equal(stateNow.solveResult.fieldPayload.prismEnergized, true, 'P0 regression: PRISM-01 must already be energized inside MIR-02 detent_changed callback');
      sawFreshMir2InCallback = true;
    }
  });

  assert.equal(store.setMirrorAngleDeg('MIR-01', 135), true);
  assert.equal(sawFreshMir1InCallback, true, 'MIR-01 detent_changed fresh-solve assertion must execute');
  assert.equal(store.timerPhase, 'running');
  assert.equal(store.getMirrorAngleDeg('MIR-01'), 135);

  // 4.3 暂停冻结倒计时
  store.setPaused(true);
  store.tick(10);
  assert.equal(store.timerRemainingSec, 210, 'paused must freeze countdown');
  store.setPaused(false);

  // 4.4 倒计时 60s / 15s 警告与 0s 热排放（保留全部镜面角度 + 失去 3 星）
  store.setMirrorAngleDeg('MIR-02', 315);
  assert.equal(sawFreshMir2InCallback, true, 'MIR-02 detent_changed fresh-solve assertion must execute');
  unsubSyncCheck();
  store.tick(150); // -> 60s
  assert.equal(store.warn60Fired, true);
  assert.ok(events.some((e) => e.type === 'timer_warn60'));

  store.tick(45); // -> 15s
  assert.equal(store.crit15Fired, true);
  assert.ok(events.some((e) => e.type === 'timer_crit15'));

  store.tick(15); // -> 0s venting
  assert.equal(store.timerPhase, 'venting');
  assert.equal(store.lostThreeStarWindow, true);
  assert.equal(store.ventCount, 1);
  assert.ok(events.some((e) => e.type === 'timer_vent'));
  // 严禁重置镜面角度！
  assert.equal(store.getMirrorAngleDeg('MIR-01'), 135, 'venting must preserve MIR-01 angle');
  assert.equal(store.getMirrorAngleDeg('MIR-02'), 315, 'venting must preserve MIR-02 angle');

  // 3s 后刷新回 210s
  store.tick(3.0);
  assert.equal(store.timerPhase, 'running');
  assert.equal(store.timerRemainingSec, 210);

  // 4.5 MIR-03 = 70° 永久记录 CORE-HEL-03（转走后依然保留）
  store.setMirrorAngleDeg('MIR-03', 70);
  assert.equal(store.blackBoxesActivated.has('CORE-HEL-03'), true);
  assert.ok(events.some((e) => e.type === 'blackbox_unlocked' && e.blackBoxId === 'CORE-HEL-03'));

  // 转到主解 100°，黑匣子依然保留
  store.setMirrorAngleDeg('MIR-03', 100);
  assert.equal(store.blackBoxesActivated.has('CORE-HEL-03'), true, 'blackbox must stay permanently recorded');

  // 4.6 0.40s 保持通关（因已触发过热排放但零过载 -> 2 星）
  store.tick(0.2);
  assert.equal(store.cleared, false);
  assert.ok(Math.abs(store.mainHoldProgress - 0.5) < 1e-6);
  store.tick(0.2);
  assert.equal(store.cleared, true);
  assert.equal(store.stars, 2, 'zeroOverload + lostThreeStarWindow must award 2 stars');
  assert.ok(events.some((e) => e.type === 'main_cleared' && e.stars === 2));
}

// 4.7 完美 3 星路径 + 过载锁定 1 星路径
{
  const cleanStore = new ChamberStore(OPT_03_CONFIG, createInitialOpt03Snapshot());
  cleanStore.setMirrorAngleDeg('MIR-01', 135);
  cleanStore.setMirrorAngleDeg('MIR-02', 315);
  cleanStore.setMirrorAngleDeg('MIR-03', 100);
  cleanStore.tick(0.4);
  assert.equal(cleanStore.cleared, true);
  assert.equal(cleanStore.stars, 3, 'clean run must award 3 stars');

  const ovlStore = new ChamberStore(OPT_03_CONFIG, createInitialOpt03Snapshot());
  assert.equal(ovlStore.setMirrorAngleDeg('MIR-01', 120), true);
  assert.equal(ovlStore.overloadCount, 1);
  assert.equal(ovlStore.overloadLockRemainingSec, 2.0);
  assert.equal(ovlStore.setMirrorAngleDeg('MIR-01', 135), false, 'must block input during overload lock');
  ovlStore.tick(2.0);
  assert.equal(ovlStore.overloadLockRemainingSec, 0);
  assert.equal(ovlStore.setMirrorAngleDeg('MIR-01', 135), true);
  ovlStore.setMirrorAngleDeg('MIR-02', 315);
  ovlStore.setMirrorAngleDeg('MIR-03', 100);
  ovlStore.tick(0.4);
  assert.equal(ovlStore.cleared, true);
  assert.equal(ovlStore.stars, 1, 'run with overload must award 1 star');
}
console.log('  ChamberStore 软危机/过载锁/永久黑匣子/0.4s保持通关/星级评定 全部通过 ✅');

console.log('\n=== [5] SyncAdapter 偏好与单调合并测试 ===');
{
  const prefs = loadLocalPreferences();
  assert.equal(prefs.q25.stepDeg, 5);
  assert.equal(saveLocalPreferences(prefs), false, 'Node without localStorage should return false safely');

  const baseSnap = createInitialOpt03Snapshot();
  const local = {
    format: 2,
    contentVersion: '2.0.0-m1',
    currentChapter: 'HELIOS',
    currentChamber: 'OPT-03',
    chambers: {
      'OPT-03': { stars: 2, bestSteps: 14, zeroOverload: true, clearedAt: '2026-12-15T10:00:00Z' },
    },
    blackBoxes: ['CORE-HEL-03'],
    archives: ['ARC-HEL-01'],
    activeSnapshot: baseSnap,
  };
  const remote = {
    format: 2,
    contentVersion: '2.0.0-m1',
    currentChapter: 'HELIOS',
    currentChamber: 'OPT-03',
    chambers: {
      'OPT-03': { stars: 3, bestSteps: 18, zeroOverload: false, clearedAt: '2026-12-15T09:00:00Z' },
    },
    blackBoxes: ['CORE-HEL-01'],
    archives: ['ARC-HEL-03'],
    activeSnapshot: baseSnap,
  };
  const merged = mergeProgressMonotonic(local, remote);
  assert.equal(merged.chambers['OPT-03'].stars, 3);
  assert.equal(merged.chambers['OPT-03'].bestSteps, 14);
  assert.equal(merged.chambers['OPT-03'].zeroOverload, true);
  assert.deepEqual(merged.blackBoxes, ['CORE-HEL-01', 'CORE-HEL-03']);
  assert.deepEqual(merged.archives, ['ARC-HEL-01', 'ARC-HEL-03']);
}
console.log('  SyncAdapter 全部通过 ✅');

console.log('\n✅ ALL OPTICS CORE & STATE MACHINE TESTS PASSED!');

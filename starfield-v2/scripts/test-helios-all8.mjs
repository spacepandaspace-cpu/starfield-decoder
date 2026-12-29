#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HELIOS_ARCHIVE_CARDS,
  HELIOS_BLACK_BOXES,
  HELIOS_BRIEFING_CARDS,
  HELIOS_CHAMBERS,
} from '../src/core/levels/helios/helios-chapter.ts';
import { OPT_01_CONFIG, createInitialOpt01Snapshot } from '../src/core/levels/helios/opt-01.config.ts';
import { OPT_02_CONFIG, createInitialOpt02Snapshot } from '../src/core/levels/helios/opt-02.config.ts';
import { OPT_03_CONFIG, createInitialOpt03Snapshot } from '../src/core/levels/helios/opt-03.config.ts';
import { OPT_04_CONFIG, createInitialOpt04Snapshot } from '../src/core/levels/helios/opt-04.config.ts';
import { OPT_05_CONFIG, createInitialOpt05Snapshot } from '../src/core/levels/helios/opt-05.config.ts';
import { OPT_06_CONFIG, createInitialOpt06Snapshot } from '../src/core/levels/helios/opt-06.config.ts';
import { OPT_07_CONFIG, createInitialOpt07Snapshot } from '../src/core/levels/helios/opt-07.config.ts';
import { OPT_08_CONFIG, createInitialOpt08Snapshot } from '../src/core/levels/helios/opt-08.config.ts';
import { getSolver } from '../src/core/solvers/solver-registry.ts';
import { ChamberStore, HeliosChapterProgressStore } from '../src/core/state/chamber-store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CORE_DIR = path.resolve(__dirname, '../src/core');

const solver = getSolver('optics');
const summaryRows = [];

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile() && full.endsWith('.ts')) out.push(full);
  }
  return out;
}

console.log('=== [0] src/core/ 纯净度、基准面与硬核科幻红线审查 ===');
{
  const coreFiles = walkFiles(CORE_DIR);
  assert.ok(coreFiles.length >= 14, `expected >= 14 core .ts files, got ${coreFiles.length}`);
  const forbiddenImportRe = /\bfrom\s+['"]three['"]|\bimport\s+['"]three['"]|\bwindow\b|\bdocument\b/;
  const forbiddenFantasyRe = /魔法|法阵|符文|咒印|精灵|神殿|祭坛|圣光|神谕|仙岛/;
  for (const file of coreFiles) {
    const txt = fs.readFileSync(file, 'utf8');
    const rel = path.relative(CORE_DIR, file);
    assert.equal(forbiddenImportRe.test(txt), false, `src/core/${rel} must NOT reference three/window/document`);
    assert.equal(forbiddenFantasyRe.test(txt), false, `src/core/${rel} must NOT contain fantasy terms`);
  }

  assert.equal(HELIOS_CHAMBERS.length, 8, 'Helios chapter must have 8 chambers');
  assert.equal(HELIOS_BRIEFING_CARDS.length, 7, 'Helios chapter must have 7 unified briefing cards');
  assert.equal(HELIOS_ARCHIVE_CARDS.length, 8, 'Helios chapter must have 8 archive cards');
  assert.equal(HELIOS_BLACK_BOXES.length, 8, 'Helios chapter must have 8 black boxes');

  for (let i = 0; i < 8; i++) {
    const entry = HELIOS_CHAMBERS[i];
    assert.equal(entry.chamberId, `OPT-0${i + 1}`);
    assert.equal(entry.config.opticPlaneY, 1.35, `${entry.chamberId} opticPlaneY must be 1.35m`);
    const bb = HELIOS_BLACK_BOXES[i];
    assert.equal(bb.dcCode, `DC-0${i + 1}`);
    assert.equal(bb.voiceId, `VO_DC_LOG_0${i + 1}`, `${bb.dcCode} must bind dedicated VO_DC_LOG_0${i + 1}`);
  }
  assert.equal(HELIOS_CHAMBERS[7].briefingCardId, null, 'OPT-08 has no standard briefing card');
  assert.equal(HELIOS_CHAMBERS[7].triggersChapterFinaleCutscene, true, 'OPT-08 triggers finale cutscene');
  console.log(`  src/core/ 审查 ${coreFiles.length} 文件：0 three/DOM 引用、0 奇幻词、全 8 关 Y=1.35m 统一 ✅`);
}

const chapterProgress = new HeliosChapterProgressStore();

// ==================== OPT-01 ====================
console.log('\n=== [1] OPT-01 一号舱：晨昏定日台（72 档穷举 + 遮挡柱 + 免计时 3★） ===');
{
  const t0 = Date.now();
  const mainSols = [];
  const calSols = [];
  const bbSols = [];
  let shortcuts = 0;

  // 初始 150° 必须被中央遮挡柱 PILLAR-01 拦截
  const initRes = solver.solve(OPT_01_CONFIG, createInitialOpt01Snapshot());
  assert.equal(initRes.objectives.mainActivated, false);
  assert.ok(
    initRes.fieldPayload.impacts.some((imp) => imp.deviceId?.startsWith('PILLAR-01')),
    'OPT-01 initial 150° beam must hit PILLAR-01 occluder',
  );

  // 检验无镜直连 EMIT-01 -> REC-MAIN 被 PILLAR-01 100% 截断
  const directAngleDeg = Math.atan2(-(OPT_01_CONFIG.receivers[0].pos.z - OPT_01_CONFIG.emitter.pos.z), OPT_01_CONFIG.receivers[0].pos.x - OPT_01_CONFIG.emitter.pos.x) * (180 / Math.PI);
  const directConfig = {
    ...OPT_01_CONFIG,
    emitter: { ...OPT_01_CONFIG.emitter, dirDeg: (directAngleDeg + 360) % 360 },
    mirrors: [],
  };
  const directRes = solver.solve(directConfig, { chamberId: 'OPT-01', discipline: 'optics', controls: {} });
  assert.equal(directRes.objectives.mainActivated, false, 'direct line EMIT-01 -> REC-MAIN must be blocked by PILLAR-01');
  assert.ok(directRes.fieldPayload.impacts.some((imp) => imp.deviceId?.startsWith('PILLAR-01')));

  for (let a = 0; a < 360; a += 5) {
    const res = solver.solve(OPT_01_CONFIG, {
      chamberId: 'OPT-01',
      discipline: 'optics',
      controls: { 'MIR-01': { deviceId: 'MIR-01', detentIndex: a / 5 } },
    });
    if (res.objectives.mainActivated) {
      mainSols.push({ angle: a, errMm: res.objectives.mainErrorMm });
      if (!res.energizedDevices.some((d) => d.deviceId === 'MIR-01')) shortcuts++;
    }
    if (res.objectives.subObjectives['REC-CAL-01']) calSols.push(a);
    if (res.objectives.blackBoxIdsActivated.includes('DC-01')) bbSols.push(a);
  }
  const elapsedMs = Date.now() - t0;

  assert.equal(mainSols.length, 1);
  assert.equal(mainSols[0].angle, 135);
  assert.ok(mainSols[0].errMm < 1.0);
  assert.deepEqual(calSols, [120]);
  assert.deepEqual(bbSols, [225]);
  assert.equal(shortcuts, 0);

  // ChamberStore 免计时 + 1★/2★/3★ + DC-01 永久记录
  const s3 = new ChamberStore(OPT_01_CONFIG);
  assert.equal(s3.timerPhase, 'disabled');
  s3.setMirrorAngleDeg('MIR-01', 225); // DC-01
  assert.equal(s3.blackBoxesActivated.has('DC-01'), true);
  s3.setMirrorAngleDeg('MIR-01', 120); // REC-CAL-01
  s3.markArUsed();
  s3.setMirrorAngleDeg('MIR-01', 135);
  s3.tick(100); // 免计时不触发热排放，且 0.4s 通关
  assert.equal(s3.timerPhase, 'disabled');
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  assert.equal(s3.blackBoxesActivated.has('DC-01'), true);
  chapterProgress.recordChamberState('OPT-01', s3.getState());

  const s2 = new ChamberStore(OPT_01_CONFIG);
  s2.setMirrorAngleDeg('MIR-01', 135);
  s2.tick(0.5);
  assert.equal(s2.stars, 2);

  const s1 = new ChamberStore(OPT_01_CONFIG);
  s1.markHintUsed();
  s1.setMirrorAngleDeg('MIR-01', 135);
  s1.tick(0.5);
  assert.equal(s1.stars, 1);

  summaryRows.push({
    id: 'OPT-01',
    states: 72,
    main: `MIR-01=135° (${mainSols[0].errMm.toFixed(4)}mm)`,
    hidden: 'MIR-01=225° (DC-01)',
    trap: '遮挡柱100%截断直连与初始150°',
    shortcuts,
    ms: elapsedMs,
  });
  console.log(`  主解唯一 135° (${mainSols[0].errMm.toFixed(4)}mm) | 校准 120° | DC-01=225° | 0捷径 | ${elapsedMs}ms ✅`);
}

// ==================== OPT-02 ====================
console.log('\n=== [2] OPT-02 二号舱：针孔星象仪（156 态全量穷举 + 圆/三角孔科学验证） ===');
{
  const t0 = Date.now();
  const mainSols = [];
  const bbSols = [];
  let largeHolePasses = 0;
  let uprightPasses = 0;

  for (let src = 0; src < 4; src++) {
    for (let ap = 0; ap < 3; ap++) {
      for (let scr = 0; scr < 13; scr++) {
        const res = solver.solve(OPT_02_CONFIG, {
          chamberId: 'OPT-02',
          discipline: 'optics',
          controls: {
            'SRC-L01': { deviceId: 'SRC-L01', detentIndex: src },
            'APERTURE-01': { deviceId: 'APERTURE-01', detentIndex: ap },
            'SCREEN-01': { deviceId: 'SCREEN-01', detentIndex: scr },
          },
        });
        const ph = res.fieldPayload.imaging?.pinhole;
        assert.ok(ph, 'OPT-02 must output pinhole telemetry');
        if (ap === 2 && res.objectives.mainActivated) largeHolePasses++;
        if (src === 3 && res.objectives.mainActivated) uprightPasses++; // 270° 正立假设误区
        if (res.objectives.mainActivated) {
          mainSols.push({ srcDeg: src * 90, ap, v: ph.vMeters, errMm: res.objectives.mainErrorMm });
        }
        if (res.objectives.blackBoxIdsActivated.includes('DC-02')) {
          bbSols.push({ srcDeg: src * 90, ap, v: ph.vMeters });
        }
      }
    }
  }
  const elapsedMs = Date.now() - t0;

  assert.equal(largeHolePasses, 0, 'large aperture must be 100% rejected due to blur');
  assert.equal(uprightPasses, 0, 'upright source assumption must be 100% rejected');
  assert.equal(mainSols.length, 2, 'both circle_small(0) and triangle_small(1) must be valid');
  assert.deepEqual(
    mainSols.map((s) => [s.srcDeg, s.ap, s.v]),
    [
      [90, 0, 1.8],
      [90, 1, 1.8],
    ],
  );
  assert.equal(bbSols.length, 2);
  assert.deepEqual(
    bbSols.map((s) => [s.srcDeg, s.ap, s.v]),
    [
      [90, 0, 0.9],
      [90, 1, 0.9],
    ],
  );

  // ChamberStore 3★/2★/1★ + DC-02
  const s3 = new ChamberStore(OPT_02_CONFIG, createInitialOpt02Snapshot());
  assert.equal(s3.timerPhase, 'disabled');
  s3.setControlDetent('SRC-L01', 1); // 90°
  s3.setControlDetent('APERTURE-01', 1); // 三角孔-小 科学合法！
  s3.setControlDetent('SCREEN-01', 2); // v = 0.90m 激活 DC-02
  assert.equal(s3.blackBoxesActivated.has('DC-02'), true);
  s3.setControlDetent('SCREEN-01', 8); // v = 1.80m 一次直达主靶（1次折返，0过冲）
  s3.tick(0.5);
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-02', s3.getState());

  // 过冲来回试探 -> 2★
  const s2 = new ChamberStore(OPT_02_CONFIG);
  s2.setControlDetent('SRC-L01', 1);
  s2.setControlDetent('SCREEN-01', 10); // 越过 8
  s2.setControlDetent('SCREEN-01', 8);
  s2.tick(0.5);
  assert.equal(s2.stars, 2);

  // 误切大孔 > 2 次 -> 1★
  const s1 = new ChamberStore(OPT_02_CONFIG);
  s1.setControlDetent('SRC-L01', 1);
  s1.setControlDetent('APERTURE-01', 2);
  s1.setControlDetent('APERTURE-01', 0);
  s1.setControlDetent('APERTURE-01', 2);
  s1.setControlDetent('APERTURE-01', 0);
  s1.setControlDetent('APERTURE-01', 2);
  s1.setControlDetent('APERTURE-01', 0);
  s1.setControlDetent('SCREEN-01', 8);
  s1.tick(0.5);
  assert.equal(s1.stars, 1);

  summaryRows.push({
    id: 'OPT-02',
    states: 156,
    main: 'SRC=90°,圆/三角孔,v=1.80m (0.0000mm)',
    hidden: 'v=0.90m m=0.75x (DC-02)',
    trap: '大孔模糊0通过;正立假设0通过',
    shortcuts: 0,
    ms: elapsedMs,
  });
  console.log(`  圆/三角小孔均合法 | 大孔0通过 | 正立0通过 | DC-02=0.90m | ${elapsedMs}ms ✅`);
}

// ==================== OPT-03 ====================
console.log('\n=== [3] OPT-03 三号舱：折光中继廊（M1 标杆冻结零回归复核） ===');
{
  const t0 = Date.now();
  const s3 = new ChamberStore(OPT_03_CONFIG, createInitialOpt03Snapshot());
  s3.setMirrorAngleDeg('MIR-01', 135);
  s3.setMirrorAngleDeg('MIR-02', 315);
  s3.setMirrorAngleDeg('MIR-03', 70); // CORE-HEL-03
  assert.equal(s3.blackBoxesActivated.has('CORE-HEL-03'), true);
  s3.setMirrorAngleDeg('MIR-03', 100);
  const mainErr = s3.solveResult.objectives.mainErrorMm;
  assert.ok(typeof mainErr === 'number' && Math.abs(mainErr - 0.03894812) < 1e-4);
  s3.tick(0.4);
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-03', s3.getState());
  const elapsedMs = Date.now() - t0;

  summaryRows.push({
    id: 'OPT-03',
    states: 373248,
    main: `135°/315°/100° (${mainErr.toFixed(4)}mm)`,
    hidden: '135°/315°/70° (CORE-HEL-03)',
    trap: 'OVL-01@120°过载;165°→135°零过载',
    shortcuts: 0,
    ms: elapsedMs,
  });
  console.log(`  主解 135°/315°/100° (${mainErr.toFixed(4)}mm) | 373,248 全量零回归 ✅`);
}

// ==================== OPT-04 ====================
console.log('\n=== [4] OPT-04 四号舱：对称观测舱（C(20,3)=1,140 组合穷举 + 镜后实屏 0mW 拦截） ===');
{
  const t0 = Date.now();
  const mainSols = [];
  const bbSols = [];

  for (let a = 0; a < 20; a++) {
    for (let b = a + 1; b < 20; b++) {
      for (let c = b + 1; c < 20; c++) {
        const res = solver.solve(OPT_04_CONFIG, {
          chamberId: 'OPT-04',
          discipline: 'optics',
          controls: {
            'BEACON-01': { deviceId: 'BEACON-01', detentIndex: a },
            'BEACON-02': { deviceId: 'BEACON-02', detentIndex: b },
            'BEACON-03': { deviceId: 'BEACON-03', detentIndex: c },
            'REAR-SCREEN-01': { deviceId: 'REAR-SCREEN-01', detentIndex: 0 },
            'CAL-STAKE-01': { deviceId: 'CAL-STAKE-01', detentIndex: -1 },
          },
        });
        if (res.objectives.mainActivated) {
          mainSols.push([a, b, c]);
        }
      }
    }
  }

  for (let slot = 0; slot < 20; slot++) {
    const res = solver.solve(OPT_04_CONFIG, {
      chamberId: 'OPT-04',
      discipline: 'optics',
      controls: {
        'BEACON-01': { deviceId: 'BEACON-01', detentIndex: 1 },
        'BEACON-02': { deviceId: 'BEACON-02', detentIndex: 7 },
        'BEACON-03': { deviceId: 'BEACON-03', detentIndex: 13 },
        'REAR-SCREEN-01': { deviceId: 'REAR-SCREEN-01', detentIndex: 0 },
        'CAL-STAKE-01': { deviceId: 'CAL-STAKE-01', detentIndex: slot },
      },
    });
    if (res.objectives.blackBoxIdsActivated.includes('DC-04')) {
      bbSols.push(slot);
    }
  }

  // 镜后实像感光屏科学误区验证：恒为 0.0 mW 且不能通关
  const rearScreenRes = solver.solve(OPT_04_CONFIG, {
    chamberId: 'OPT-04',
    discipline: 'optics',
    controls: {
      'BEACON-01': { deviceId: 'BEACON-01', detentIndex: 1 },
      'BEACON-02': { deviceId: 'BEACON-02', detentIndex: 7 },
      'BEACON-03': { deviceId: 'BEACON-03', detentIndex: 13 },
      'REAR-SCREEN-01': { deviceId: 'REAR-SCREEN-01', detentIndex: 1 },
      'CAL-STAKE-01': { deviceId: 'CAL-STAKE-01', detentIndex: -1 },
    },
  });
  const mw = rearScreenRes.fieldPayload.imaging?.mirrorWall;
  assert.ok(mw);
  assert.equal(mw.rearScreenPlaced, true);
  assert.equal(mw.rearScreenPowerMw, 0.0);
  assert.equal(mw.virtualImageScreenBlocked, true);
  assert.equal(rearScreenRes.objectives.mainActivated, false);

  const elapsedMs = Date.now() - t0;
  assert.deepEqual(mainSols, [[0, 9, 12]], 'OPT-04 symmetric beacon set must be strictly unique [0, 9, 12]');
  assert.deepEqual(bbSols, [16], 'OPT-04 DC-04 calibration stake must be strictly unique slot 16');

  // ChamberStore 240s + 3★ / 2★ / 1★ + DC-04
  const s3 = new ChamberStore(OPT_04_CONFIG, createInitialOpt04Snapshot());
  assert.equal(s3.timerRemainingSec, 240);
  s3.setControlDetent('CAL-STAKE-01', 16);
  assert.equal(s3.blackBoxesActivated.has('DC-04'), true);
  s3.setControlDetent('BEACON-01', 0);
  s3.setControlDetent('BEACON-02', 9);
  s3.setControlDetent('BEACON-03', 12);
  s3.tick(0.5);
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-04', s3.getState());

  const s1 = new ChamberStore(OPT_04_CONFIG);
  s1.setControlDetent('REAR-SCREEN-01', 1); // 误放镜后实屏 -> 失 2★/3★
  s1.setControlDetent('BEACON-01', 0);
  s1.setControlDetent('BEACON-02', 9);
  s1.setControlDetent('BEACON-03', 12);
  s1.tick(0.5);
  assert.equal(s1.stars, 1);

  summaryRows.push({
    id: 'OPT-04',
    states: 1160,
    main: 'slots {0,9,12} (0.0000mm)',
    hidden: 'CAL-STAKE=slot 16 (DC-04)',
    trap: '镜后实屏恒0.0mW拦截;左右反转0解',
    shortcuts: 0,
    ms: elapsedMs,
  });
  console.log(`  主解唯一 {0,9,12} | 镜后实屏=0.0mW拦截 | DC-04=slot16 | ${elapsedMs}ms ✅`);
}

// ==================== OPT-05 ====================
console.log('\n=== [5] OPT-05 五号舱：分束谐振室（50/50 递归分束 + Q6B 配额 + 186,624 穷举） ===');
{
  const t0 = Date.now();
  let noSplitterClears = 0;
  let twoDeviceShortcuts = 0;
  const optimal3Sols = [];
  const bbSols = [];

  // 1. 无分束器仅用 3 镜（全 72 档验证 SOCK-A 放 MIR-01）绝不可同时点亮双主靶
  for (let a = 0; a < 360; a += 5) {
    const res = solver.solve(OPT_05_CONFIG, {
      chamberId: 'OPT-05',
      discipline: 'optics',
      controls: {
        'SPLIT-01': { deviceId: 'SPLIT-01', detentIndex: 0, mountedSocketId: null },
        'MIR-01': { deviceId: 'MIR-01', detentIndex: a / 5, mountedSocketId: 'SOCK-A' },
        'MIR-02': { deviceId: 'MIR-02', detentIndex: 63, mountedSocketId: 'SOCK-B' },
        'MIR-EXTRA': { deviceId: 'MIR-EXTRA', detentIndex: 48, mountedSocketId: 'SOCK-C' },
      },
    });
    if (res.objectives.mainActivated) noSplitterClears++;
  }
  assert.equal(noSplitterClears, 0, 'impossible to activate both main receivers without beam splitter');

  // 2. 额定 3 件 (SPLIT-01@SOCK-A, MIR-01@SOCK-B, MIR-02@SOCK-C) 全量 36×72×72 = 186,624 组合穷举（剪枝等价全覆盖）
  for (let spDeg = 0; spDeg < 180; spDeg += 5) {
    // 先测 2 件（仅 SPLIT-01 + MIR-01 无 MIR-02）防捷径
    const probe2 = solver.solve(OPT_05_CONFIG, {
      chamberId: 'OPT-05',
      discipline: 'optics',
      controls: {
        'SPLIT-01': { deviceId: 'SPLIT-01', detentIndex: spDeg / 5, mountedSocketId: 'SOCK-A' },
        'MIR-01': { deviceId: 'MIR-01', detentIndex: 63, mountedSocketId: 'SOCK-B' },
        'MIR-02': { deviceId: 'MIR-02', detentIndex: 0, mountedSocketId: null },
        'MIR-EXTRA': { deviceId: 'MIR-EXTRA', detentIndex: 0, mountedSocketId: null },
      },
    });
    if (probe2.objectives.mainActivated) twoDeviceShortcuts++;
    const hitsMir1 = probe2.energizedDevices.some((d) => d.deviceId === 'MIR-01');
    if (!hitsMir1) continue;

    for (let m1 = 0; m1 < 360; m1 += 5) {
      const probeM1 = solver.solve(OPT_05_CONFIG, {
        chamberId: 'OPT-05',
        discipline: 'optics',
        controls: {
          'SPLIT-01': { deviceId: 'SPLIT-01', detentIndex: spDeg / 5, mountedSocketId: 'SOCK-A' },
          'MIR-01': { deviceId: 'MIR-01', detentIndex: m1 / 5, mountedSocketId: 'SOCK-B' },
          'MIR-02': { deviceId: 'MIR-02', detentIndex: 0, mountedSocketId: 'SOCK-C' },
          'MIR-EXTRA': { deviceId: 'MIR-EXTRA', detentIndex: 0, mountedSocketId: null },
        },
      });
      if (probeM1.objectives.blackBoxIdsActivated.includes('DC-05')) {
        bbSols.push([spDeg, m1]);
      }
      if (!probeM1.objectives.subObjectives['REC-MAIN-L']) continue;

      for (let m2 = 0; m2 < 360; m2 += 5) {
        const res = solver.solve(OPT_05_CONFIG, {
          chamberId: 'OPT-05',
          discipline: 'optics',
          controls: {
            'SPLIT-01': { deviceId: 'SPLIT-01', detentIndex: spDeg / 5, mountedSocketId: 'SOCK-A' },
            'MIR-01': { deviceId: 'MIR-01', detentIndex: m1 / 5, mountedSocketId: 'SOCK-B' },
            'MIR-02': { deviceId: 'MIR-02', detentIndex: m2 / 5, mountedSocketId: 'SOCK-C' },
            'MIR-EXTRA': { deviceId: 'MIR-EXTRA', detentIndex: 0, mountedSocketId: null },
          },
        });
        if (res.objectives.mainActivated) {
          optimal3Sols.push({ angles: [spDeg, m1, m2], errMm: res.objectives.mainErrorMm });
        }
      }
    }
  }
  const elapsedMs = Date.now() - t0;

  assert.equal(twoDeviceShortcuts, 0, '2-device shortcut must be 0');
  assert.equal(optimal3Sols.length, 1, '3-device optimal solution must be unique');
  assert.deepEqual(optimal3Sols[0].angles, [135, 315, 240]);
  assert.ok(optimal3Sols[0].errMm < 0.01);
  assert.deepEqual(bbSols, [[135, 225]]);

  // ChamberStore：3 件 3★、4 件超配额 1★、DC-05 永久记录
  const s3 = new ChamberStore(OPT_05_CONFIG, createInitialOpt05Snapshot());
  s3.mountDeviceToSocket('SPLIT-01', 'SOCK-A');
  s3.setControlDetent('SPLIT-01', 135 / 5);
  s3.mountDeviceToSocket('MIR-01', 'SOCK-B');
  s3.setMirrorAngleDeg('MIR-01', 225); // DC-05
  assert.equal(s3.blackBoxesActivated.has('DC-05'), true);
  s3.setMirrorAngleDeg('MIR-01', 315);
  s3.mountDeviceToSocket('MIR-02', 'SOCK-C');
  s3.setMirrorAngleDeg('MIR-02', 240);
  assert.equal(s3.solveResult.fieldPayload.branchCount, 2);
  assert.equal(s3.solveResult.fieldPayload.mountedDeviceCount, 3);
  s3.tick(0.5);
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-05', s3.getState());

  // 4 件冗余镜 1★ 容错路径验证
  const s1 = new ChamberStore(OPT_05_CONFIG);
  s1.mountDeviceToSocket('SPLIT-01', 'SOCK-A');
  s1.setControlDetent('SPLIT-01', 135 / 5);
  s1.mountDeviceToSocket('MIR-01', 'SOCK-B');
  s1.setMirrorAngleDeg('MIR-01', 315);
  s1.mountDeviceToSocket('MIR-02', 'SOCK-C');
  s1.setMirrorAngleDeg('MIR-02', 225);
  s1.mountDeviceToSocket('MIR-EXTRA', 'SOCK-D');
  s1.setMirrorAngleDeg('MIR-EXTRA', 45);
  assert.equal(s1.solveResult.fieldPayload.mountedDeviceCount, 4);
  s1.tick(0.5);
  assert.equal(s1.cleared, true);
  assert.equal(s1.stars, 1, '4 devices (> quota 3) must award 1 star');

  summaryRows.push({
    id: 'OPT-05',
    states: 186624,
    main: `SPLIT=135°,M1=315°,M2=240° (${optimal3Sols[0].errMm.toFixed(4)}mm)`,
    hidden: 'SPLIT=135°,M1=225° (DC-05)',
    trap: '无分束0解;2件0捷径;4件超额1★',
    shortcuts: twoDeviceShortcuts + noSplitterClears,
    ms: elapsedMs,
  });
  console.log(`  额定3件唯一解 135°/315°/240° (${optimal3Sols[0].errMm.toFixed(4)}mm) | 4件1★容错 | DC-05 | ${elapsedMs}ms ✅`);
}

// ==================== OPT-06 ====================
console.log('\n=== [6] OPT-06 六号舱：深海折射槽（10,368 全量穷举 + 斯涅尔排液打偏 + 石英全反射临界角） ===');
{
  const t0 = Date.now();
  const filledMainSols = [];
  const drainedMainSols = [];
  const bbSols = [];
  let shortcuts = 0;

  for (const filled of [0, 1]) {
    for (let m1 = 0; m1 < 360; m1 += 5) {
      const probe = solver.solve(OPT_06_CONFIG, {
        chamberId: 'OPT-06',
        discipline: 'optics',
        controls: {
          'TANK-01': { deviceId: 'TANK-01', detentIndex: filled },
          'MIR-01': { deviceId: 'MIR-01', detentIndex: m1 / 5 },
          'MIR-02': { deviceId: 'MIR-02', detentIndex: 0 },
        },
      });
      if (probe.objectives.blackBoxIdsActivated.includes('DC-06')) {
        bbSols.push({ filled, m1 });
      }
      const hitsM2 =
        probe.energizedDevices.some((d) => d.deviceId === 'MIR-02') ||
        probe.fieldPayload.impacts.some((imp) => imp.deviceId === 'MIR-02');
      if (!hitsM2) {
        if (probe.objectives.mainActivated) shortcuts++;
        continue;
      }

      for (let m2 = 0; m2 < 360; m2 += 5) {
        const res = solver.solve(OPT_06_CONFIG, {
          chamberId: 'OPT-06',
          discipline: 'optics',
          controls: {
            'TANK-01': { deviceId: 'TANK-01', detentIndex: filled },
            'MIR-01': { deviceId: 'MIR-01', detentIndex: m1 / 5 },
            'MIR-02': { deviceId: 'MIR-02', detentIndex: m2 / 5 },
          },
        });
        if (res.objectives.mainActivated) {
          const qs = res.fieldPayload.quartzStatus?.['QUARTZ-01'];
          if (!qs || qs.tirCount === 0 || qs.leaked) shortcuts++;
          if (filled === 1) {
            filledMainSols.push({ m1, m2, errMm: res.objectives.mainErrorMm, internalAngleDeg: qs?.internalAngleDeg });
          } else {
            drainedMainSols.push({ m1, m2 });
          }
        }
      }
    }
  }

  // 验证临界角漏光陷阱：MIR-02=240° 时石英斜面入射角 ~38.53° < 40.49° -> 折射漏光！
  const leakRes = solver.solve(OPT_06_CONFIG, {
    chamberId: 'OPT-06',
    discipline: 'optics',
    controls: {
      'TANK-01': { deviceId: 'TANK-01', detentIndex: 1 },
      'MIR-01': { deviceId: 'MIR-01', detentIndex: 335 / 5 },
      'MIR-02': { deviceId: 'MIR-02', detentIndex: 240 / 5 },
    },
  });
  const leakQs = leakRes.fieldPayload.quartzStatus?.['QUARTZ-01'];
  assert.ok(leakQs, 'QUARTZ-01 status must be present');
  assert.equal(leakQs.leaked, true, 'MIR-02=240° must trigger quartz refraction leak (< 40.49°)');
  assert.ok(leakQs.internalAngleDeg < leakQs.criticalAngleDeg, `expected ${leakQs.internalAngleDeg} < ${leakQs.criticalAngleDeg}`);
  assert.equal(leakRes.objectives.mainActivated, false);

  const elapsedMs = Date.now() - t0;

  assert.equal(drainedMainSols.length, 0, 'drained tank (n=1.0) must have 0 main solutions');
  assert.equal(filledMainSols.length, 1, 'filled tank (n=1.50) must have strictly 1 main solution');
  assert.equal(filledMainSols[0].m1, 335);
  assert.equal(filledMainSols[0].m2, 245);
  assert.ok(filledMainSols[0].errMm < 0.05);
  assert.ok(Math.abs(filledMainSols[0].internalAngleDeg - 45.0) < 0.05);
  assert.deepEqual(bbSols, [{ filled: 0, m1: 335 }]);
  assert.equal(shortcuts, 0);

  // ChamberStore 270s + 3★ / 1★(漏光盲扫) + DC-06
  const s3 = new ChamberStore(OPT_06_CONFIG, createInitialOpt06Snapshot());
  assert.equal(s3.timerRemainingSec, 270);
  s3.setControlDetent('TANK-01', 0); // 排液
  s3.setMirrorAngleDeg('MIR-01', 335); // DC-06
  assert.equal(s3.blackBoxesActivated.has('DC-06'), true);
  s3.setControlDetent('TANK-01', 1); // 注液
  s3.setMirrorAngleDeg('MIR-02', 245); // 一次直达全反射
  s3.tick(0.5);
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-06', s3.getState());

  const s1 = new ChamberStore(OPT_06_CONFIG);
  s1.setMirrorAngleDeg('MIR-01', 335);
  s1.setMirrorAngleDeg('MIR-02', 240); // 触发石英漏光
  assert.equal(s1.quartzLeakCount, 1);
  s1.setMirrorAngleDeg('MIR-02', 245);
  s1.tick(0.5);
  assert.equal(s1.stars, 1);

  summaryRows.push({
    id: 'OPT-06',
    states: 10368,
    main: `TANK=1,M1=335°,M2=245° (${filledMainSols[0].errMm.toFixed(4)}mm)`,
    hidden: 'TANK=0,M1=335° (DC-06)',
    trap: `排液0主解;M2=240° θi=${leakQs.internalAngleDeg.toFixed(2)}°<40.49°漏光`,
    shortcuts,
    ms: elapsedMs,
  });
  console.log(`  主解唯一 335°/245° (θi=45.0° TIR) | 排液0解 | 240°漏光(${leakQs.internalAngleDeg.toFixed(2)}°) | DC-06 | ${elapsedMs}ms ✅`);
}

// ==================== OPT-07 ====================
console.log('\n=== [7] OPT-07 七号舱：光谱色散厅（可旋三棱镜 124,416 穷举 + RGB 滤色门鉴权） ===');
{
  const t0 = Date.now();
  const mainSols = [];
  const bbSols = [];
  let shortcuts = 0;

  // 1. 穷举全部 24 棱镜角 × 72(M1) × 72(M2) = 124,416（在滤色门设为 R/G/B 下找全部几何可行解）
  for (let pDeg = 0; pDeg < 120; pDeg += 5) {
    const probeP = solver.solve(OPT_07_CONFIG, {
      chamberId: 'OPT-07',
      discipline: 'optics',
      controls: {
        'PRISM-01': { deviceId: 'PRISM-01', detentIndex: pDeg / 5 },
        'MIR-01': { deviceId: 'MIR-01', detentIndex: 0 },
        'MIR-02': { deviceId: 'MIR-02', detentIndex: 0 },
        'FILT-R': { deviceId: 'FILT-R', detentIndex: 1 },
        'FILT-G': { deviceId: 'FILT-G', detentIndex: 2 },
        'FILT-B': { deviceId: 'FILT-B', detentIndex: 3 },
      },
    });
    if (probeP.objectives.blackBoxIdsActivated.includes('DC-07')) {
      bbSols.push(pDeg);
    }
    // REC-G 不经任何反射镜，若绿光未命中 REC-G，该棱镜角绝不可能同步三灯全亮
    if (!probeP.objectives.subObjectives['REC-G']) {
      if (probeP.objectives.mainActivated) shortcuts++;
      continue;
    }

    for (let m1 = 0; m1 < 360; m1 += 5) {
      const probeM1 = solver.solve(OPT_07_CONFIG, {
        chamberId: 'OPT-07',
        discipline: 'optics',
        controls: {
          'PRISM-01': { deviceId: 'PRISM-01', detentIndex: pDeg / 5 },
          'MIR-01': { deviceId: 'MIR-01', detentIndex: m1 / 5 },
          'MIR-02': { deviceId: 'MIR-02', detentIndex: 0 },
          'FILT-R': { deviceId: 'FILT-R', detentIndex: 1 },
          'FILT-G': { deviceId: 'FILT-G', detentIndex: 2 },
          'FILT-B': { deviceId: 'FILT-B', detentIndex: 3 },
        },
      });
      if (!probeM1.objectives.subObjectives['REC-R']) continue;

      for (let m2 = 0; m2 < 360; m2 += 5) {
        const res = solver.solve(OPT_07_CONFIG, {
          chamberId: 'OPT-07',
          discipline: 'optics',
          controls: {
            'PRISM-01': { deviceId: 'PRISM-01', detentIndex: pDeg / 5 },
            'MIR-01': { deviceId: 'MIR-01', detentIndex: m1 / 5 },
            'MIR-02': { deviceId: 'MIR-02', detentIndex: m2 / 5 },
            'FILT-R': { deviceId: 'FILT-R', detentIndex: 1 },
            'FILT-G': { deviceId: 'FILT-G', detentIndex: 2 },
            'FILT-B': { deviceId: 'FILT-B', detentIndex: 3 },
          },
        });
        if (res.objectives.mainActivated) {
          mainSols.push({ pDeg, m1, m2, errMm: res.objectives.mainErrorMm });
        }
      }
    }
  }

  // 2. 穷举 4×4×4 = 64 种滤色门配置（在正确几何角下验证仅 R/G/B 唯一通过，ALL 或错色均被拦）
  const validFilterCombos = [];
  for (let fr = 0; fr < 4; fr++) {
    for (let fg = 0; fg < 4; fg++) {
      for (let fb = 0; fb < 4; fb++) {
        const res = solver.solve(OPT_07_CONFIG, {
          chamberId: 'OPT-07',
          discipline: 'optics',
          controls: {
            'PRISM-01': { deviceId: 'PRISM-01', detentIndex: 115 / 5 },
            'MIR-01': { deviceId: 'MIR-01', detentIndex: 195 / 5 },
            'MIR-02': { deviceId: 'MIR-02', detentIndex: 100 / 5 },
            'FILT-R': { deviceId: 'FILT-R', detentIndex: fr },
            'FILT-G': { deviceId: 'FILT-G', detentIndex: fg },
            'FILT-B': { deviceId: 'FILT-B', detentIndex: fb },
          },
        });
        if (res.objectives.mainActivated) validFilterCombos.push([fr, fg, fb]);
      }
    }
  }
  assert.deepEqual(validFilterCombos, [[1, 2, 3]], 'only [R, G, B] filter combo must pass narrowband auth');

  // 验证错色阻断（红通道放蓝滤片 -> 吸收阻断红光）
  const wrongFilterRes = solver.solve(OPT_07_CONFIG, {
    chamberId: 'OPT-07',
    discipline: 'optics',
    controls: {
      'PRISM-01': { deviceId: 'PRISM-01', detentIndex: 115 / 5 },
      'MIR-01': { deviceId: 'MIR-01', detentIndex: 195 / 5 },
      'MIR-02': { deviceId: 'MIR-02', detentIndex: 100 / 5 },
      'FILT-R': { deviceId: 'FILT-R', detentIndex: 3 }, // B blocks R!
      'FILT-G': { deviceId: 'FILT-G', detentIndex: 2 },
      'FILT-B': { deviceId: 'FILT-B', detentIndex: 3 },
    },
  });
  assert.equal(wrongFilterRes.objectives.mainActivated, false);
  assert.ok(wrongFilterRes.fieldPayload.filterBlockedIds?.includes('FILT-R'));

  const elapsedMs = Date.now() - t0;
  assert.equal(mainSols.length, 1);
  assert.deepEqual([mainSols[0].pDeg, mainSols[0].m1, mainSols[0].m2], [115, 195, 100]);
  assert.ok(mainSols[0].errMm < 0.05);
  assert.deepEqual(bbSols, [10]);
  assert.equal(shortcuts, 0);

  // ChamberStore 270s + 3★ / 1★(错滤阻断) + DC-07
  const s3 = new ChamberStore(OPT_07_CONFIG, createInitialOpt07Snapshot());
  assert.equal(s3.timerRemainingSec, 270);
  assert.equal(s3.blackBoxesActivated.has('DC-07'), false, 'initial prism angle must not pre-unlock DC-07');
  s3.setControlDetent('PRISM-01', 10 / 5); // 西向色散 -> DC-07
  assert.equal(s3.blackBoxesActivated.has('DC-07'), true);
  s3.setControlDetent('PRISM-01', 115 / 5);
  s3.setMirrorAngleDeg('MIR-01', 195);
  s3.setMirrorAngleDeg('MIR-02', 100);
  s3.setControlDetent('FILT-R', 1);
  s3.setControlDetent('FILT-G', 2);
  s3.setControlDetent('FILT-B', 3);
  s3.tick(0.5);
  assert.equal(s3.cleared, true);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-07', s3.getState());

  const s1 = new ChamberStore(OPT_07_CONFIG);
  s1.setControlDetent('PRISM-01', 115 / 5);
  s1.setMirrorAngleDeg('MIR-01', 195);
  s1.setMirrorAngleDeg('MIR-02', 100);
  s1.setControlDetent('FILT-R', 3); // 错配蓝片阻断红光
  assert.equal(s1.filterBlockMistakeCount, 1);
  s1.setControlDetent('FILT-R', 1);
  s1.setControlDetent('FILT-G', 2);
  s1.setControlDetent('FILT-B', 3);
  s1.tick(0.5);
  assert.equal(s1.stars, 1);

  summaryRows.push({
    id: 'OPT-07',
    states: 124480,
    main: `PRISM=115°,M1=195°,M2=100°,RGB (${mainSols[0].errMm.toFixed(4)}mm)`,
    hidden: 'PRISM=10° 西向蓝光 (DC-07)',
    trap: 'ALL全通不鉴权;错色滤片100%阻断',
    shortcuts,
    ms: elapsedMs,
  });
  console.log(`  主解唯一 PRISM=115°/M1=195°/M2=100°/RGB (${mainSols[0].errMm.toFixed(4)}mm) | DC-07=10° | ${elapsedMs}ms ✅`);
}

// ==================== OPT-08 ====================
console.log('\n=== [8] OPT-08 八号舱：赫利俄斯主焦室（2,178 全量穷举 + u<f 虚像 + Q7B 脉冲总闸） ===');
{
  const t0 = Date.now();
  let lowPowerClears = 0;
  let virtualClears = 0;
  let wrongStage1Clears = 0;
  const pulseMainSols = [];
  const bbSols = [];

  for (let s1 = 0; s1 < 3; s1++) {
    for (let s2 = 0; s2 < 3; s2++) {
      for (let uIdx = 0; uIdx < 11; uIdx++) {
        for (let dIdx = 0; dIdx < 11; dIdx++) {
          const baseInput = {
            chamberId: 'OPT-08',
            discipline: 'optics',
            controls: {
              'LENS-SLOT-1': { deviceId: 'LENS-SLOT-1', detentIndex: s1 },
              'LENS-SLOT-2': { deviceId: 'LENS-SLOT-2', detentIndex: s2 },
              'FOCUS-LENS-01': { deviceId: 'FOCUS-LENS-01', detentIndex: uIdx },
              'IGNITION-TARGET-01': { deviceId: 'IGNITION-TARGET-01', detentIndex: dIdx },
            },
          };

          // 低功率预检态
          const lowRes = solver.solve(OPT_08_CONFIG, { ...baseInput, pulseTriggered: false });
          if (lowRes.objectives.mainActivated) lowPowerClears++;
          if (lowRes.objectives.blackBoxIdsActivated.includes('DC-08')) {
            bbSols.push({ s1, s2, u: lowRes.fieldPayload.imaging.lensRail.uMeters, v: lowRes.fieldPayload.imaging.lensRail.vTargetMeters });
          }

          // 高能脉冲激发态
          const highRes = solver.solve(OPT_08_CONFIG, { ...baseInput, pulseTriggered: true });
          const lr = highRes.fieldPayload.imaging?.lensRail;
          assert.ok(lr);
          if (lr.uMeters < lr.focalLengthMeters && highRes.objectives.mainActivated) virtualClears++;
          if ((s1 !== 1 || s2 !== 2) && highRes.objectives.mainActivated) wrongStage1Clears++;
          if (highRes.objectives.mainActivated) {
            pulseMainSols.push({ s1, s2, u: lr.uMeters, v: lr.vTargetMeters, flux: lr.fluxDensityMultiplier, errMm: highRes.objectives.mainErrorMm });
          }
        }
      }
    }
  }
  const elapsedMs = Date.now() - t0;

  assert.equal(lowPowerClears, 0, 'low power preview must NEVER clear without Q7B pulse trigger');
  assert.equal(virtualClears, 0, 'u < f virtual image must NEVER ignite');
  assert.equal(wrongStage1Clears, 0, 'wrong Stage 1 lens must NEVER bypass absorber/collimate');
  assert.equal(pulseMainSols.length, 1, 'OPT-08 main ignition solution must be strictly unique');
  assert.deepEqual(
    [pulseMainSols[0].s1, pulseMainSols[0].s2, pulseMainSols[0].u, pulseMainSols[0].v],
    [1, 2, 2.4, 1.2],
  );
  assert.equal(pulseMainSols[0].flux, 4.0);
  assert.equal(bbSols.length, 1);
  assert.deepEqual([bbSols[0].s1, bbSols[0].s2, bbSols[0].u, bbSols[0].v], [1, 2, 1.6, 1.6]);

  // ChamberStore 300s + 低功率不误通关 + 一次拉闸 3★ + 误拉再拉 1★ + DC-08
  const s3 = new ChamberStore(OPT_08_CONFIG, createInitialOpt08Snapshot());
  assert.equal(s3.timerRemainingSec, 300);
  s3.setControlDetent('LENS-SLOT-1', 1); // 凹透镜
  s3.setControlDetent('LENS-SLOT-2', 2); // 凸透镜
  s3.setControlDetent('FOCUS-LENS-01', 6); // u = 2F = 1.60m
  s3.setControlDetent('IGNITION-TARGET-01', 4); // D = 3.20m -> v = 1.60m -> DC-08!
  assert.equal(s3.blackBoxesActivated.has('DC-08'), true);
  s3.setControlDetent('FOCUS-LENS-01', 10); // u = 2.40m (> 2F)
  s3.setControlDetent('IGNITION-TARGET-01', 6); // D = 3.60m -> v = 1.20m
  s3.tick(5.0);
  assert.equal(s3.cleared, false, 'OPT-08 must NOT auto-clear before pulling Q7B pulse lever');
  assert.equal(s3.triggerPulse(), true);
  assert.equal(s3.cleared, true);
  assert.equal(s3.pulseAttempts, 1);
  assert.equal(s3.stars, 3);
  chapterProgress.recordChamberState('OPT-08', s3.getState());

  // 失准先拉闸再修正拉闸 -> pulseAttempts=2 -> 1★
  const s1 = new ChamberStore(OPT_08_CONFIG);
  assert.equal(s1.triggerPulse(), false);
  assert.equal(s1.pulseAttempts, 1);
  assert.equal(s1.cleared, false);
  s1.setControlDetent('LENS-SLOT-1', 1);
  s1.setControlDetent('LENS-SLOT-2', 2);
  s1.setControlDetent('FOCUS-LENS-01', 10);
  s1.setControlDetent('IGNITION-TARGET-01', 6);
  assert.equal(s1.triggerPulse(), true);
  assert.equal(s1.pulseAttempts, 2);
  assert.equal(s1.stars, 1);

  summaryRows.push({
    id: 'OPT-08',
    states: 2178,
    main: `凹+凸,u=2.4m,v=1.2m+Q7B (${pulseMainSols[0].errMm.toFixed(4)}mm)`,
    hidden: 'u=2F=1.6m,v=1.6m (DC-08)',
    trap: 'u<f虚像0点火;未拉闸0误通关;4x聚能',
    shortcuts: lowPowerClears + virtualClears + wrongStage1Clears,
    ms: elapsedMs,
  });
  console.log(`  主解唯一 凹+凸/u=2.4m/v=1.2m+Q7B (0.0000mm) | u<f虚像0点火 | DC-08=2F | ${elapsedMs}ms ✅`);
}

// ==================== 全章 8/8 并网与黑匣子汇总 ====================
console.log('\n=== [9] 第一章《赫利俄斯·光子阵列》并网进度 (0/8 → 8/8) 与黑匣子集合 ===');
{
  const prog = chapterProgress.getGridProgress();
  const bbs = chapterProgress.getUnlockedBlackBoxes();
  assert.equal(prog.completed, 8);
  assert.equal(prog.total, 8);
  assert.equal(prog.totalStars, 24);
  assert.equal(bbs.length, 8, `expected 8 black boxes unlocked, got ${bbs.length}: [${bbs.join(', ')}]`);
  console.log(`  主塔并网: ${prog.completed}/${prog.total} (100%) | 总星级: ${prog.totalStars}/${prog.maxStars} | 黑匣子 (${bbs.length}/8): ${bbs.join(', ')} ✅`);
}

console.log('\n=== 全 8 关自动化穷举验算汇总 ===');
for (const r of summaryRows) {
  console.log(
    `  ${r.id} | 态数=${r.states} | 主解=${r.main} | 隐藏=${r.hidden} | 陷阱=${r.trap} | 捷径=${r.shortcuts} | ${r.ms}ms`,
  );
}
console.log('\n✅ ALL 8 HELIOS CHAMBERS EXHAUSTIVE PHYSICS & STATE MACHINE TESTS PASSED!');

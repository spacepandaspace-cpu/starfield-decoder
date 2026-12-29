#!/usr/bin/env node
/**
 * M3-B AC01 / AC09 账号与 Serverless 云存档五大必过跨设备联调自动化单测
 * - 自动在本地随机端口拉起同构 Serverless 服务（零外部付费网关、零公网云计费）
 * - 端到端实测《账号与云存档规格 V1.0》§1–§4 全部契约（format: 2）
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startLocalCloudServer } from '../cloud-serverless/local-server.mjs';
import { OPT_01_CONFIG, createInitialOpt01Snapshot } from '../src/core/levels/helios/opt-01.config.ts';
import { OPT_03_CONFIG, createInitialOpt03Snapshot } from '../src/core/levels/helios/opt-03.config.ts';
import { OPT_04_CONFIG, createInitialOpt04Snapshot } from '../src/core/levels/helios/opt-04.config.ts';
import { OPT_05_CONFIG, createInitialOpt05Snapshot } from '../src/core/levels/helios/opt-05.config.ts';
import { OPT_06_CONFIG, createInitialOpt06Snapshot } from '../src/core/levels/helios/opt-06.config.ts';
import { OPT_07_CONFIG, createInitialOpt07Snapshot } from '../src/core/levels/helios/opt-07.config.ts';
import { ChamberStore, HeliosChapterProgressStore } from '../src/core/state/chamber-store.ts';
import {
  InMemoryStorage,
  StarfieldCloudSyncClient,
  getAccountBucketKey,
  loadAccountSyncBucket,
  loadLocalPreferences,
  loadProgressPayload,
  mergeProgressMonotonic,
  restoreChamberSnapshot,
  saveLocalPreferences,
} from '../src/core/state/sync-adapter.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfield-m3b-cloud-'));
const dbFilePath = path.join(tmpDir, 'cloud-db.json');
const mailboxPath = path.join(tmpDir, 'dev-mailbox.json');

let virtualNowMs = Date.parse('2026-12-27T14:00:00.000Z');
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

async function loginClientWithOtp(client, identifier) {
  const codeRes = await client.requestAuthCode(identifier);
  assert.equal(codeRes.ok, true, `requestAuthCode should succeed for ${identifier}: ${codeRes.error}`);
  assert.ok(codeRes.devCode && /^\d{6}$/.test(codeRes.devCode), 'devCode must be 6 digits');
  const verifyRes = await client.verifyAuthCode(identifier, codeRes.devCode);
  assert.equal(verifyRes.ok, true, `verifyAuthCode should succeed: ${verifyRes.error}`);
  return verifyRes;
}

function buildPayloadFromStores(chapterStore, activeChamberId, chamberStore, existingPayload = null) {
  const st = chamberStore.getState();
  chapterStore.recordChamberState(activeChamberId, st);
  const exported = chapterStore.exportToPayload(activeChamberId, st.snapshot);
  const merged = existingPayload ? mergeProgressMonotonic(exported, existingPayload) : exported;
  merged.currentChamber = activeChamberId;
  merged.activeSnapshot = exported.activeSnapshot;
  return merged;
}

const cloud = await startLocalCloudServer({
  host: '127.0.0.1',
  port: 0,
  dataFilePath: dbFilePath,
  devMailboxPath: mailboxPath,
  devMode: true,
  nowFn: () => virtualNowMs,
  logger: silentLogger,
});

try {
  console.log(`=== [M3-B] 本地同构 Serverless 云存档联调服务已启动 (${cloud.baseUrl}) ===`);

  // ---------------------------------------------------------------------------
  // 0. 验证码 60s 频控防刷与最小隐私采集（零明文邮箱/手机号落盘）验证
  // ---------------------------------------------------------------------------
  console.log('\n=== [0] 60s 验证码频控防刷 & D-ACC-06 最小隐私零明文落盘检查 ===');
  {
    const probeStorage = new InMemoryStorage();
    const probeClient = new StarfieldCloudSyncClient({
      apiBaseUrl: cloud.baseUrl,
      storage: probeStorage,
    });

    const badRes = await probeClient.requestAuthCode('not-an-email-or-phone');
    assert.equal(badRes.ok, false, 'invalid identifier must be rejected');

    const firstOtp = await probeClient.requestAuthCode('privacy.parent@example.com');
    assert.equal(firstOtp.ok, true);
    assert.equal(firstOtp.maskedIdentifier, 'p***t@example.com');

    // 30 秒内再次请求同一账号必须触发 429 频控
    virtualNowMs += 25_000;
    const rateLimited = await probeClient.requestAuthCode('privacy.parent@example.com');
    assert.equal(rateLimited.ok, false, 'within 60s cooldown must reject');
    assert.ok(
      typeof rateLimited.cooldownSec === 'number' && rateLimited.cooldownSec >= 30,
      `expected remaining cooldown >= 30s, got ${rateLimited.cooldownSec}`,
    );

    // 满 61 秒后允许重新发送并登录
    virtualNowMs += 40_000;
    const loginRes = await loginClientWithOtp(probeClient, 'privacy.parent@example.com');
    assert.ok(loginRes.session.accountId.startsWith('acc_'));

    // 核查服务端持久化 JSON 数据库绝不含明文邮箱
    const rawDbOnDisk = fs.readFileSync(dbFilePath, 'utf8');
    assert.equal(
      rawDbOnDisk.includes('privacy.parent@example.com'),
      false,
      'D-ACC-06 VIOLATION: raw email must NEVER be persisted in cloud-db.json',
    );
    console.log('  60s 频控防刷拦截 (HTTP 429) & 云端主库零明文联系方式落盘 ✅');
  }

  // ---------------------------------------------------------------------------
  // 1. 用例 ①：跨设备断点续玩（含 OPT-03 镜角 & OPT-05 Q6B 卡口装卸恢复 + 本机画质偏好物理隔离）
  // ---------------------------------------------------------------------------
  console.log('\n=== [1] 用例 ①：跨设备断点续玩（含 OPT-05 卡口装卸与 OPT-03 镜角恢复） ===');
  const familyEmail = 'helios.family@example.com';
  const desktopStorage = new InMemoryStorage();
  const tabletStorage = new InMemoryStorage();
  let desktopOnline = true;
  let tabletOnline = true;
  let tabletDetectedConflicts = 0;

  const desktopChapter = new HeliosChapterProgressStore();
  const tabletChapter = new HeliosChapterProgressStore();

  const desktopSync = new StarfieldCloudSyncClient({
    apiBaseUrl: cloud.baseUrl,
    storage: desktopStorage,
    isOnline: () => desktopOnline,
  });

  const tabletSync = new StarfieldCloudSyncClient({
    apiBaseUrl: cloud.baseUrl,
    storage: tabletStorage,
    isOnline: () => tabletOnline,
    onProgressReplaced: (progress) => {
      tabletChapter.replaceFromPayload(progress);
    },
    onConflictDetected: () => {
      tabletDetectedConflicts += 1;
    },
  });

  {
    // 本机偏好隔离：桌面设 desktop_high + 静音 false，平板设 tablet_balanced + 静音 true
    saveLocalPreferences(
      {
        qualityProfile: 'desktop_high',
        q25: { mode: 'hybrid', damping: 0.18, sensitivity: 1.2, stepDeg: 5 },
        arDefaultOn: false,
        muted: false,
        reduceMotion: false,
      },
      desktopStorage,
    );
    saveLocalPreferences(
      {
        qualityProfile: 'tablet_balanced',
        q25: { mode: 'dial_ring', damping: 0.24, sensitivity: 1.35, stepDeg: 5 },
        arDefaultOn: true,
        muted: true,
        reduceMotion: false,
      },
      tabletStorage,
    );

    virtualNowMs += 65_000;
    await loginClientWithOtp(desktopSync, familyEmail);
    assert.equal(desktopSync.getSnapshot().status, 'synced');
    assert.equal(desktopSync.getSnapshot().revision, 0);

    // 1A. 桌面端先以 1 星完成 OPT-01（使用过 1 次提示），再进入 OPT-03 调好前两面镜角 (135°, 315°, 65°) 后中途退出
    const deskOpt01 = new ChamberStore(OPT_01_CONFIG, createInitialOpt01Snapshot());
    deskOpt01.markHintUsed();
    deskOpt01.setMirrorAngleDeg('MIR-01', 135);
    deskOpt01.tick(0.5);
    assert.equal(deskOpt01.cleared, true);
    assert.equal(deskOpt01.stars, 1);
    await desktopSync.recordProgress(
      buildPayloadFromStores(desktopChapter, 'OPT-01', deskOpt01, desktopSync.getCurrentProgress()),
    );

    const deskOpt03Mid = new ChamberStore(OPT_03_CONFIG, createInitialOpt03Snapshot());
    deskOpt03Mid.setMirrorAngleDeg('MIR-01', 135);
    deskOpt03Mid.setMirrorAngleDeg('MIR-02', 315);
    deskOpt03Mid.setMirrorAngleDeg('MIR-03', 65);
    await desktopSync.recordProgress(
      buildPayloadFromStores(desktopChapter, 'OPT-03', deskOpt03Mid, desktopSync.getCurrentProgress()),
    );
    assert.equal(desktopSync.getSnapshot().status, 'synced');

    // 平板端首次登录同一家庭账号 -> 验证自动恢复至 OPT-03 且三面镜角精确为 135° / 315° / 65°，OPT-01 为 1★
    virtualNowMs += 65_000;
    const tabLogin1 = await loginClientWithOtp(tabletSync, familyEmail);
    assert.ok(tabLogin1.restoredProgress);
    assert.equal(tabLogin1.restoredProgress.currentChamber, 'OPT-03');
    assert.equal(tabletChapter.getChamberRecord('OPT-01')?.stars, 1);

    const tabOpt03Restored = new ChamberStore(
      OPT_03_CONFIG,
      restoreChamberSnapshot(createInitialOpt03Snapshot(), tabLogin1.restoredProgress.activeSnapshot),
    );
    assert.equal(tabOpt03Restored.getMirrorAngleDeg('MIR-01'), 135);
    assert.equal(tabOpt03Restored.getMirrorAngleDeg('MIR-02'), 315);
    assert.equal(tabOpt03Restored.getMirrorAngleDeg('MIR-03'), 65);

    // 1B. 桌面端接着通关 OPT-03 (3★)，进入 OPT-05 完成半程卡口装卸（SPLIT-01@SOCK-A 135°, MIR-01@SOCK-B 315°）后挂起
    deskOpt03Mid.setMirrorAngleDeg('MIR-03', 100);
    deskOpt03Mid.tick(0.5);
    assert.equal(deskOpt03Mid.cleared, true);
    assert.equal(deskOpt03Mid.stars, 3);
    await desktopSync.recordProgress(
      buildPayloadFromStores(desktopChapter, 'OPT-03', deskOpt03Mid, desktopSync.getCurrentProgress()),
    );

    const deskOpt05Mid = new ChamberStore(OPT_05_CONFIG, createInitialOpt05Snapshot());
    assert.equal(deskOpt05Mid.mountDeviceToSocket('SPLIT-01', 'SOCK-A'), true);
    assert.equal(deskOpt05Mid.setControlDetent('SPLIT-01', 135 / 5), true);
    assert.equal(deskOpt05Mid.mountDeviceToSocket('MIR-01', 'SOCK-B'), true);
    assert.equal(deskOpt05Mid.setMirrorAngleDeg('MIR-01', 315), true);
    await desktopSync.recordProgress(
      buildPayloadFromStores(desktopChapter, 'OPT-05', deskOpt05Mid, desktopSync.getCurrentProgress()),
    );

    // 平板端刷新拉取云档 -> 自动恢复 OPT-05 半程卡口摆位，仅需补装最后 1 面镜 MIR-02@SOCK-C (240°) 即可通关！
    const pulledOnTablet = await tabletSync.pullCloudProgress();
    assert.equal(pulledOnTablet.ok, true);
    assert.equal(pulledOnTablet.progress?.currentChamber, 'OPT-05');
    assert.equal(tabletChapter.getChamberRecord('OPT-03')?.stars, 3);

    const tabOpt05Restored = new ChamberStore(
      OPT_05_CONFIG,
      restoreChamberSnapshot(createInitialOpt05Snapshot(), pulledOnTablet.progress.activeSnapshot),
    );
    assert.equal(tabOpt05Restored.snapshot.controls['SPLIT-01'].mountedSocketId, 'SOCK-A');
    assert.equal(tabOpt05Restored.snapshot.controls['SPLIT-01'].detentIndex, 27);
    assert.equal(tabOpt05Restored.snapshot.controls['MIR-01'].mountedSocketId, 'SOCK-B');
    assert.equal(tabOpt05Restored.getMirrorAngleDeg('MIR-01'), 315);

    // 验证平板本机偏好未被桌面端覆盖
    const tabPrefs = loadLocalPreferences(tabletStorage);
    assert.equal(tabPrefs.qualityProfile, 'tablet_balanced');
    assert.equal(tabPrefs.q25.mode, 'dial_ring');
    assert.equal(tabPrefs.muted, true);

    console.log(
      '  跨设备恢复 OPT-03 镜角 (135°/315°/65°) & OPT-05 Q6B 卡口装卸 (SOCK-A/SOCK-B) & 本机画质偏好隔离 ✅',
    );
  }

  // ---------------------------------------------------------------------------
  // 2. 用例 ②：平板离线刷 3★/黑匣子 + 桌面在线推进至 OPT-06 触发 409 单调合并二选一
  // ---------------------------------------------------------------------------
  console.log('\n=== [2] 用例 ②：平板离线刷 3★/黑匣子 + 桌面在线推进至 OPT-06 触发 409 单调合并 ===');
  {
    // 2A. 平板断网离线：重刷 OPT-01 拿到 3★ + 解锁黑匣子 DC-01，并补拿 OPT-03 隐藏黑匣子 CORE-HEL-03
    tabletOnline = false;

    const tabOfflineOpt01 = new ChamberStore(OPT_01_CONFIG, createInitialOpt01Snapshot());
    tabOfflineOpt01.markArUsed();
    tabOfflineOpt01.setMirrorAngleDeg('MIR-01', 225); // 激活 DC-01
    tabOfflineOpt01.setMirrorAngleDeg('MIR-01', 120); // 激活 REC-CAL-01 次级校准靶
    tabOfflineOpt01.setMirrorAngleDeg('MIR-01', 135); // 激活主靶
    tabOfflineOpt01.tick(0.5);
    assert.equal(tabOfflineOpt01.cleared, true);
    assert.equal(tabOfflineOpt01.stars, 3);
    assert.equal(tabOfflineOpt01.blackBoxesActivated.has('DC-01'), true);

    await tabletSync.recordProgress(
      buildPayloadFromStores(
        tabletChapter,
        'OPT-01',
        tabOfflineOpt01,
        tabletSync.getCurrentProgress(),
      ),
    );
    assert.equal(
      tabletSync.getSnapshot().status,
      'offline_queued',
      'offline gameplay must enter honest offline_queued state',
    );
    assert.equal(tabletSync.getSnapshot().pendingCount, 1);

    // 同一时期，桌面端保持在线：先通关 OPT-05 (3★)，再推进至 OPT-06 深海折射槽将 MIR-01 调至 335°
    const deskOpt05Finish = new ChamberStore(
      OPT_05_CONFIG,
      restoreChamberSnapshot(createInitialOpt05Snapshot(), desktopSync.getCurrentProgress().activeSnapshot),
    );
    deskOpt05Finish.mountDeviceToSocket('MIR-02', 'SOCK-C');
    deskOpt05Finish.setMirrorAngleDeg('MIR-02', 240);
    deskOpt05Finish.tick(0.5);
    assert.equal(deskOpt05Finish.cleared, true);
    assert.equal(deskOpt05Finish.stars, 3);
    await desktopSync.recordProgress(
      buildPayloadFromStores(desktopChapter, 'OPT-05', deskOpt05Finish, desktopSync.getCurrentProgress()),
    );

    const deskOpt06 = new ChamberStore(OPT_06_CONFIG, createInitialOpt06Snapshot());
    deskOpt06.setMirrorAngleDeg('MIR-01', 335);
    await desktopSync.recordProgress(
      buildPayloadFromStores(desktopChapter, 'OPT-06', deskOpt06, desktopSync.getCurrentProgress()),
    );
    assert.equal(desktopSync.getSnapshot().status, 'synced');
    const revBeforeConflict = desktopSync.getSnapshot().revision;

    // 平板恢复联网重放队列 -> 服务端因 baseRevision 落后返回 HTTP 409 -> 触发 conflict 二选一！
    tabletOnline = true;
    const flushConflictRes = await tabletSync.flushPendingQueue();
    assert.equal(flushConflictRes.ok, false);
    assert.equal(flushConflictRes.status, 'conflict');
    assert.equal(tabletSync.getSnapshot().status, 'conflict');
    assert.equal(tabletDetectedConflicts, 1);

    const conflictCtx = tabletSync.getSnapshot().conflict;
    assert.ok(conflictCtx, 'conflict context must be populated');
    assert.equal(conflictCtx.remoteRecord.progress.currentChamber, 'OPT-06');
    assert.equal(conflictCtx.localProgress.currentChamber, 'OPT-01');
    // 验证单调并集基座同时保住了平板离线的 OPT-01 3★ + DC-01 与桌面在线的 OPT-05 3★！
    assert.equal(conflictCtx.mergedBase.chambers['OPT-01'].stars, 3);
    assert.equal(conflictCtx.mergedBase.chambers['OPT-05'].stars, 3);
    assert.ok(conflictCtx.mergedBase.blackBoxes.includes('DC-01'));

    // 玩家选择 "cloud"（采用云端最新位置 OPT-06）-> 必须位于 OPT-06 (MIR-01=335°) 且 OPT-01 3★ 与 DC-01 自动补写上云不丢失！
    const resolvedCloudChoice = await tabletSync.resolveConflict('cloud');
    assert.equal(resolvedCloudChoice.ok, true);
    assert.equal(resolvedCloudChoice.status, 'synced');
    assert.equal(resolvedCloudChoice.resolvedProgress?.currentChamber, 'OPT-06');
    assert.equal(resolvedCloudChoice.resolvedProgress?.chambers['OPT-01'].stars, 3);
    assert.equal(resolvedCloudChoice.resolvedProgress?.chambers['OPT-05'].stars, 3);
    assert.ok(resolvedCloudChoice.resolvedProgress?.blackBoxes.includes('DC-01'));
    assert.equal(
      tabletSync.getSnapshot().revision,
      revBeforeConflict + 1,
      'choosing cloud with newly gained offline 3★/blackBox must write merged union back to cloud',
    );

    // 桌面端同步拉取，确认收到平板离线刷出的 OPT-01 3★ 与 DC-01
    const deskVerifyPull = await desktopSync.pullCloudProgress();
    assert.equal(deskVerifyPull.progress?.chambers['OPT-01'].stars, 3);
    assert.ok(deskVerifyPull.progress?.blackBoxes.includes('DC-01'));
    assert.equal(deskVerifyPull.progress?.currentChamber, 'OPT-06');
    desktopChapter.replaceFromPayload(deskVerifyPull.progress);

    // 2B. 验证无现场差异（双方均在 OPT-06 相同镜角，但一方新增 CORE-HEL-03 黑匣子）时自动静默消解零弹窗
    tabletOnline = false;
    const tabSameScenePayload = tabletSync.getCurrentProgress();
    tabSameScenePayload.blackBoxes = Array.from(
      new Set([...tabSameScenePayload.blackBoxes, 'CORE-HEL-03']),
    );
    await tabletSync.recordProgress(tabSameScenePayload);

    // 桌面也在同一 OPT-06 相同镜角解锁 DC-06 并先提交云端使 revision + 1
    const deskSameScenePayload = desktopSync.getCurrentProgress();
    deskSameScenePayload.blackBoxes = Array.from(
      new Set([...deskSameScenePayload.blackBoxes, 'DC-06']),
    );
    await desktopSync.recordProgress(deskSameScenePayload);

    const conflictsBeforeSilent = tabletDetectedConflicts;
    tabletOnline = true;
    const silentMergeRes = await tabletSync.flushPendingQueue();
    assert.equal(silentMergeRes.ok, true, 'identical scene 409 must auto-resolve silently');
    assert.equal(silentMergeRes.status, 'synced');
    assert.equal(tabletDetectedConflicts, conflictsBeforeSilent, 'silent merge must NOT open ConflictDialog');
    assert.deepEqual(
      tabletSync.getCurrentProgress()?.blackBoxes,
      ['CORE-HEL-03', 'DC-01', 'DC-06'],
    );

    console.log(
      '  409 冲突二选一 (OPT-06 现场 + 离线 OPT-01 3★/DC-01 单调保留回写) & 同现场静默消解 ✅',
    );
  }

  // ---------------------------------------------------------------------------
  // 3. 用例 ③：PUT 超时响应丢失 -> 客户端以相同 writeId 自动重发 -> duplicate: true 且 revision 不二次递增
  // ---------------------------------------------------------------------------
  console.log('\n=== [3] 用例 ③：PUT 超时相同 writeId 幂等重试（revision 绝不二次递增） ===');
  {
    let dropNextPutResponse = false;
    const observedPutWriteIds = [];

    const flakyFetch = async (url, init) => {
      const isPutProgress =
        String(url).endsWith('/api/progress') &&
        (init?.method || 'GET').toUpperCase() === 'PUT';
      if (isPutProgress && init?.body) {
        const parsedBody = JSON.parse(String(init.body));
        observedPutWriteIds.push(parsedBody.id);
      }
      // 真实送达服务端落盘，但模拟回程响应因弱网超时中断
      const realResp = await fetch(url, init);
      if (isPutProgress && dropNextPutResponse) {
        dropNextPutResponse = false;
        throw new Error('SIMULATED_RESPONSE_LOST_AFTER_SERVER_COMMIT');
      }
      return realResp;
    };

    const retryStorage = new InMemoryStorage();
    const retryClient = new StarfieldCloudSyncClient({
      apiBaseUrl: cloud.baseUrl,
      storage: retryStorage,
      fetchImpl: flakyFetch,
    });

    virtualNowMs += 65_000;
    await loginClientWithOtp(retryClient, familyEmail);
    const revStart = retryClient.getSnapshot().revision;

    // 推进 OPT-06 通关 (MIR-02 = 245°)，开启响应丢失模拟
    dropNextPutResponse = true;
    const opt06Clear = new ChamberStore(OPT_06_CONFIG, createInitialOpt06Snapshot());
    opt06Clear.setMirrorAngleDeg('MIR-01', 335);
    opt06Clear.setMirrorAngleDeg('MIR-02', 245);
    opt06Clear.tick(0.5);
    assert.equal(opt06Clear.cleared, true);

    const retryChapter = new HeliosChapterProgressStore();
    retryChapter.replaceFromPayload(retryClient.getCurrentProgress());
    const nextPayload = buildPayloadFromStores(
      retryChapter,
      'OPT-06',
      opt06Clear,
      retryClient.getCurrentProgress(),
    );

    await retryClient.recordProgress(nextPayload);
    // 因回程超时，客户端必须诚实停留在 offline_queued，且队首保留原 writeId
    assert.equal(retryClient.getSnapshot().status, 'offline_queued');
    assert.equal(retryClient.getSnapshot().pendingCount, 1);
    assert.equal(observedPutWriteIds.length, 1);

    // 网络恢复后执行重放：客户端使用完全相同的 writeId 重试，服务端幂等返回 duplicate: true！
    const retryFlush = await retryClient.flushPendingQueue();
    assert.equal(retryFlush.ok, true);
    assert.equal(retryFlush.status, 'synced');
    assert.equal(retryFlush.duplicate, true, 'server must recognize duplicate writeId');
    assert.equal(observedPutWriteIds.length, 2);
    assert.equal(
      observedPutWriteIds[0],
      observedPutWriteIds[1],
      'retried PUT must send identical writeId',
    );
    assert.equal(
      retryClient.getSnapshot().revision,
      revStart + 1,
      `revision must increment only ONCE (${revStart} -> ${revStart + 1}), got ${retryClient.getSnapshot().revision}`,
    );
    console.log(
      `  超时重发 writeId=${observedPutWriteIds[0]} 幂等命中 duplicate=true，revision=${revStart + 1} 未二次递增 ✅`,
    );
  }

  // ---------------------------------------------------------------------------
  // 4. 用例 ④：共用设备退出账号 A（含未同步二次确认保护）后登录新账号 B 彻底零残留隔离
  // ---------------------------------------------------------------------------
  console.log('\n=== [4] 用例 ④：共用设备退出账号 A 登录新账号 B 彻底零残留隔离 ===');
  {
    const accountAId = tabletSync.getSnapshot().session.accountId;
    assert.ok(accountAId);

    // 先在共用平板上产生 1 项离线未同步改动，验证直接调用 logout() 会触发二次确认保护
    tabletOnline = false;
    const dirtyPayload = tabletSync.getCurrentProgress();
    dirtyPayload.currentChamber = 'OPT-07';
    await tabletSync.recordProgress(dirtyPayload);
    assert.equal(tabletSync.getSnapshot().pendingCount, 1);

    const guardLogout = await tabletSync.logout({ forceDiscardPending: false });
    assert.equal(guardLogout.ok, false, 'logout with unsynced queue must prompt confirmation first');
    assert.equal(guardLogout.requiresConfirm, true);
    assert.equal(guardLogout.pendingCount, 1);

    // 用户二次确认放弃未同步改动并退出账号 A
    tabletOnline = true;
    const confirmedLogout = await tabletSync.logout({ forceDiscardPending: true });
    assert.equal(confirmedLogout.ok, true);
    assert.equal(tabletSync.getSnapshot().status, 'local_only');
    assert.equal(tabletSync.getSnapshot().session, null);

    // 验证未登录态与物理存储桶中绝无账号 A 的任何残留缓存或队列
    assert.equal(tabletStorage.getItem(getAccountBucketKey(accountAId)), null);
    assert.equal(loadProgressPayload(tabletStorage), null);
    assert.equal(tabletChapter.getSummary().completed, 0);
    assert.deepEqual(tabletChapter.getUnlockedBlackBoxes(), []);

    // 在同一台共用平板上登录全新手机号账号 B (13812348899)
    virtualNowMs += 65_000;
    const loginB = await loginClientWithOtp(tabletSync, '13812348899');
    assert.equal(loginB.ok, true);
    assert.equal(loginB.session?.maskedIdentifier, '138****8899');
    assert.notEqual(loginB.session?.accountId, accountAId);
    assert.equal(loginB.restoredProgress, null, 'new Account B must start completely clean');
    assert.equal(tabletSync.getSnapshot().revision, 0);
    assert.equal(tabletSync.getCurrentProgress(), null);
    assert.equal(tabletChapter.getSummary().completed, 0);
    assert.equal(tabletChapter.getSummary().totalStars, 0);
    assert.equal(
      loadAccountSyncBucket(accountAId, tabletStorage).cachedProgress,
      null,
      'Account A bucket must remain completely empty after Account B logs in',
    );
    console.log('  未同步退出二次确认拦截 & 退出 A 后未登录态/新账号 B 100% 零残留物理隔离 ✅');
  }

  // ---------------------------------------------------------------------------
  // 5. 用例 ⑤：断网 / 401 会话过期（100% 保留内存进度续传！）/ 500 故障诚实状态机 & 导出/注销删档
  // ---------------------------------------------------------------------------
  console.log('\n=== [5] 用例 ⑤：断网 / 401 会话过期无损续传 / 500 故障诚实状态机 & 导出/注销闭环 ===');
  {
    // 5.1 首次无有效会话且断网时阻断登录并诚实提示重试 (D-ACC-04)
    const freshOfflineClient = new StarfieldCloudSyncClient({
      apiBaseUrl: cloud.baseUrl,
      storage: new InMemoryStorage(),
      isOnline: () => false,
    });
    const blockedCode = await freshOfflineClient.requestAuthCode('offline@example.com');
    assert.equal(blockedCode.ok, false);
    assert.equal(freshOfflineClient.getSnapshot().status, 'local_only');

    // 5.2 账号 B 在线先推进 OPT-04 对称观测舱拿到 3★ + DC-04
    const opt04 = new ChamberStore(OPT_04_CONFIG, createInitialOpt04Snapshot());
    opt04.setControlDetent('CAL-STAKE-01', 16); // 解锁 DC-04
    opt04.setControlDetent('BEACON-01', 0);
    opt04.setControlDetent('BEACON-02', 9);
    opt04.setControlDetent('BEACON-03', 12);
    opt04.tick(0.5);
    assert.equal(opt04.cleared, true);
    assert.equal(opt04.stars, 3);
    assert.equal(opt04.blackBoxesActivated.has('DC-04'), true);

    await tabletSync.recordProgress(
      buildPayloadFromStores(tabletChapter, 'OPT-04', opt04, tabletSync.getCurrentProgress()),
    );
    assert.equal(tabletSync.getSnapshot().status, 'synced');
    assert.equal(tabletSync.getSnapshot().revision, 1);

    // 5.3 模拟服务端 HTTP 500 故障：玩家旋转 OPT-07 三棱镜，状态必须诚实转为 offline_queued (http_5xx)，绝不假报 synced！
    cloud.router.setFaultModeForTest('http_500');
    const opt07 = new ChamberStore(OPT_07_CONFIG, createInitialOpt07Snapshot());
    opt07.setControlDetent('PRISM-01', 10 / 5); // 10° 激活 DC-07
    assert.equal(opt07.blackBoxesActivated.has('DC-07'), true);

    await tabletSync.recordProgress(
      buildPayloadFromStores(tabletChapter, 'OPT-07', opt07, tabletSync.getCurrentProgress()),
    );
    assert.equal(tabletSync.getSnapshot().status, 'offline_queued');
    assert.equal(tabletSync.getSnapshot().lastErrorReason, 'http_5xx');
    assert.notEqual(tabletSync.getSnapshot().status, 'synced', 'MUST NEVER fake synced on HTTP 500');

    // 解除 500 故障后重放恢复 synced
    cloud.router.setFaultModeForTest(null);
    const recover500 = await tabletSync.flushPendingQueue();
    assert.equal(recover500.ok, true);
    assert.equal(recover500.status, 'synced');
    assert.equal(tabletSync.getSnapshot().revision, 2);

    // 5.4 模拟服务端 401 会话过期：玩家正在通关 OPT-07 主解 (3★) -> 触发 auth_expired，但绝不丢弃当前内存与分桶进度！
    const activeTokenB = tabletSync.getSnapshot().session.accessToken;
    await cloud.router.expireAccessTokenForTest(activeTokenB);

    opt07.setControlDetent('PRISM-01', 115 / 5);
    opt07.setMirrorAngleDeg('MIR-01', 195);
    opt07.setMirrorAngleDeg('MIR-02', 100);
    opt07.setControlDetent('FILT-R', 1);
    opt07.setControlDetent('FILT-G', 2);
    opt07.setControlDetent('FILT-B', 3);
    opt07.tick(0.5);
    assert.equal(opt07.cleared, true);
    assert.equal(opt07.stars, 3);

    const inMemoryBeforeReauth = buildPayloadFromStores(
      tabletChapter,
      'OPT-07',
      opt07,
      tabletSync.getCurrentProgress(),
    );
    await tabletSync.recordProgress(inMemoryBeforeReauth);

    assert.equal(tabletSync.getSnapshot().status, 'auth_expired');
    assert.equal(tabletSync.getSnapshot().lastErrorReason, 'http_401');
    assert.ok(tabletSync.getSnapshot().authExpiredSession, 'expired session summary must be retained');
    // 关键红线断言：401 状态下当前内存与本机桶中的 OPT-07 3★ 及 DC-07 100% 完整保留！
    assert.equal(tabletSync.getCurrentProgress()?.chambers['OPT-07']?.stars, 3);
    assert.ok(tabletSync.getCurrentProgress()?.blackBoxes.includes('DC-07'));

    // 玩家点击 HUD「会话过期 · 点击续传」重新验证同一手机号 13812348899 -> 无损自动续传上云！
    virtualNowMs += 65_000;
    const reauthCode = await tabletSync.requestAuthCode('13812348899');
    assert.equal(reauthCode.ok, true);
    const reauthVerify = await tabletSync.verifyAuthCode(
      '13812348899',
      reauthCode.devCode,
      inMemoryBeforeReauth,
    );
    assert.equal(reauthVerify.ok, true);
    assert.equal(reauthVerify.switchedAccount, false, 'same account re-auth must preserve memory');
    assert.equal(tabletSync.getSnapshot().status, 'synced');
    assert.equal(tabletSync.getSnapshot().pendingCount, 0);
    assert.equal(tabletSync.getSnapshot().revision, 3);

    // 5.5 D-ACC-06 一键导出完整云端存档 JSON + 二次确认永久注销删档
    const exported = await tabletSync.exportArchiveJson();
    assert.equal(exported.ok, true);
    assert.equal(exported.data?.source, 'cloud_serverless');
    assert.equal(exported.data?.record?.revision, 3);
    assert.equal(exported.data?.record?.progress?.chambers?.['OPT-04']?.stars, 3);
    assert.equal(exported.data?.record?.progress?.chambers?.['OPT-07']?.stars, 3);

    const unconfirmedDel = await tabletSync.deleteAccount('wrong');
    assert.equal(unconfirmedDel.ok, false, 'deleteAccount without DELETE confirmation must reject');

    const tokenBeforeDelete = tabletSync.getSnapshot().session.accessToken;
    const confirmedDel = await tabletSync.deleteAccount('DELETE');
    assert.equal(confirmedDel.ok, true);
    assert.equal(tabletSync.getSnapshot().status, 'local_only');
    assert.equal(tabletSync.getCurrentProgress(), null);

    // 验证已注销账号的旧 Token 访问 /api/progress 立即返回 401
    const afterDelResp = await fetch(`${cloud.baseUrl}/api/progress`, {
      headers: { Authorization: `Bearer ${tokenBeforeDelete}` },
    });
    assert.equal(afterDelResp.status, 401);

    console.log(
      '  首次断网阻断登录 / HTTP 500 诚实队列 / HTTP 401 零丢档续传 / JSON 导出 / 二次确认删档 ✅',
    );
  }

  console.log('\n✅ ALL 5 M3-B CLOUD SYNC (AC01 / AC09) SCENARIOS PASSED 100%!');
} finally {
  await cloud.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

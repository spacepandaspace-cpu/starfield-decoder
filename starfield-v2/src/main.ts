import * as THREE from 'three';
import {
  HELIOS_CHAMBERS,
  getHeliosBlackBox,
  getHeliosBriefingCard,
  getHeliosChamberEntry,
} from './core/levels/helios/helios-chapter';
import { ChamberStore, HeliosChapterProgressStore } from './core/state/chamber-store';
import {
  StarfieldCloudSyncClient,
  loadLocalPreferences,
  loadProgressPayload,
  mergeProgressMonotonic,
  restoreChamberSnapshot,
  saveLocalPreferences,
  summarizeSnapshotControls,
} from './core/state/sync-adapter';
import type { OpticsChamberConfig } from './core/types/level-schema';
import type { ChamberInputSnapshot } from './core/types/physics-contract';
import type {
  LocalPreferencesV2,
  ProgressPayloadV2,
  SyncConflictContextV2,
  SyncCoordinatorSnapshot,
} from './core/types/save-contract';
import {
  V2AssetLoader,
  getRequiredAssetsForChamber,
  type AssetBudgetReport,
} from './render/assets/asset-loader';
import { detectDefaultQualityTier, getQualityProfile } from './render/quality-profile';
import { StarfieldRenderPipeline } from './render/renderer-pipeline';
import { VolumetricLaserSystem } from './render/optics-fx/laser-beam-volumetric';
import { MieParticulateField } from './render/optics-fx/mie-particulate-field';
import { MirrorReflectorPool } from './render/optics-fx/mirror-reflector-pool';
import { SurfaceImpactFx } from './render/optics-fx/surface-impact-fx';
import { StratosphereSkyLayer } from './render/scene/stratosphere-sky';
import { ModularChamberLayer } from './render/scene/modular-chamber';
import { DeviceRigManager } from './render/scene/device-rig';
import { DroneAri07 } from './render/scene/drone-ari07';
import { ArAnalyzerLayer } from './render/ar-overlay/ar-analyzer-layer';
import { DualCameraRig } from './interaction/dual-camera-rig';
import { DialController } from './interaction/dial-controller';
import { SciFiAudioEngine } from './audio/scifi-audio-engine';
import {
  TheodoliteHud,
  type CountdownVisualPhase,
  type HudChamberNavItem,
  type HudSpecialDeckState,
} from './ui/theodolite-hud';
import { ArchiveCardModal } from './ui/archive-card-modal';
import { AccountAuthModal } from './ui/account-auth-modal';
import { ConflictDialog } from './ui/conflict-dialog';
import { HeliosCutsceneDirector } from './cutscene/helios-cutscene-director';
import {
  ChapterFinaleMemorialOverlay,
  TitleLaunchOverlay,
} from './cutscene/title-launch-overlay';

/** M2-3 第一章《赫利俄斯·光子阵列》全 8 关 100% 3D 实装贯通开放 */
const HELIOS_PLAYABLE_ORDER = [
  'OPT-01',
  'OPT-02',
  'OPT-03',
  'OPT-04',
  'OPT-05',
  'OPT-06',
  'OPT-07',
  'OPT-08',
] as const;
const HELIOS_PLAYABLE_IDS = new Set<string>(HELIOS_PLAYABLE_ORDER);

export interface StarfieldV2DebugApi {
  loadChamber: (chamberId: string) => Promise<void>;
  getCurrentChamberId: () => string;
  getState: () => ReturnType<ChamberStore['getState']>;
  setMirrorAngle: (id: string, deg: number) => boolean;
  setControlDetent: (deviceId: string, detentIndex: number) => boolean;
  mountDevice: (deviceId: string, socketId: string | null) => boolean;
  triggerPulse: () => boolean;
  getChapterProgress: () => ReturnType<HeliosChapterProgressStore['getSummary']>;
  getAssetBudgetReport: () => AssetBudgetReport;
  playIntroCutscene: () => Promise<void>;
  playTransition1Cutscene: () => Promise<void>;
  skipCutscene: () => void;
  isCutscenePlaying: () => boolean;
  onChapterFinaleCutscene?: (summary: ReturnType<HeliosChapterProgressStore['getSummary']>) => void;
  focusMirror: (id: string) => void;
  exitMacro: () => void;
  setArEnabled: (enabled: boolean) => void;
  setQ25Mode: (mode: 'hybrid' | 'dial_ring' | 'frame_drag') => void;
  triggerHint: () => void;
  openArchive: () => void;
  openBlackBox: () => void;
  openAccountTerminal: () => void;
  getSyncSnapshot: () => SyncCoordinatorSnapshot;
  flushCloudSync: () => Promise<{ ok: boolean; duplicate?: boolean; status: string }>;
  resetChamber: () => void;
}

declare global {
  interface Window {
    __STARFIELD_V2__?: StarfieldV2DebugApi;
    __STARFIELD_M1__?: StarfieldV2DebugApi;
  }
}

function resolveCloudApiBaseUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const queryApi = params.get('apiBase')?.trim();
  if (queryApi) {
    return queryApi.replace(/\/+$/, '');
  }
  const envApi = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_CLOUD_API_BASE;
  if (envApi && envApi.trim()) {
    return envApi.trim().replace(/\/+$/, '');
  }
  const host = window.location.hostname;
  if ((host === '127.0.0.1' || host === 'localhost') && window.location.port !== '8788') {
    return 'http://127.0.0.1:8788';
  }
  return '';
}

function resolveStartupConfig(chapterProgress: HeliosChapterProgressStore): {
  directMode: boolean;
  targetChamberId: string;
  hasSavedProgress: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const queryLevel = params.get('level')?.toUpperCase().trim();
  const skipIntro = params.get('skipIntro') === '1' || params.get('skipIntro') === 'true';

  const saved = loadProgressPayload();
  const summary = chapterProgress.getSummary();
  const hasSavedProgress = Boolean(
    summary.completed > 0 ||
      summary.blackBoxes.length > 0 ||
      (saved?.currentChamber && saved.currentChamber !== 'OPT-01'),
  );

  if (queryLevel && HELIOS_PLAYABLE_IDS.has(queryLevel)) {
    return { directMode: true, targetChamberId: queryLevel, hasSavedProgress };
  }

  let resumeId = 'OPT-01';
  if (saved?.currentChamber && HELIOS_PLAYABLE_IDS.has(saved.currentChamber)) {
    resumeId = saved.currentChamber;
  } else {
    for (const id of HELIOS_PLAYABLE_ORDER) {
      if (!chapterProgress.getChamberRecord(id)?.cleared) {
        resumeId = id;
        break;
      }
    }
  }

  return {
    directMode: skipIntro,
    targetChamberId: resumeId,
    hasSavedProgress,
  };
}

function findNextPlayableChamber(currentId: string): { nextId: string | null; label: string } {
  const briefing = getHeliosBriefingCard(currentId);
  if (briefing && HELIOS_PLAYABLE_IDS.has(briefing.toChamberId)) {
    const nextEntry = getHeliosChamberEntry(briefing.toChamberId);
    return {
      nextId: briefing.toChamberId,
      label: `▶ 前往下一舱 [${briefing.toChamberId} ${nextEntry?.config.title ?? ''}] >>`,
    };
  }
  return {
    nextId: null,
    label: '▶ 启动主塔破云推进协议',
  };
}

function buildStarEvaluationCopy(
  config: OpticsChamberConfig,
  s: ReturnType<ChamberStore['getState']>,
): {
  labels: [string, string, string];
  descs: [string, string, string];
  earned: [boolean, boolean, boolean];
  blackBoxHint: string;
} {
  const errStr =
    s.solveResult.objectives.mainErrorMm !== undefined
      ? `${s.solveResult.objectives.mainErrorMm.toFixed(3)} mm`
      : '0.000 mm';

  switch (config.chamberId) {
    case 'OPT-01':
      return {
        labels: ['1 星 · 光能唤醒', '2 星 · 独立破译', '3 星 · 目镜校准'],
        descs: [
          `主反射激光绕过遮挡柱接通 REC-MAIN（误差 ${errStr}），唤醒 ARI-07。`,
          s.hintUsedCount === 0 ? '全程未借助提示独立贯通光路。' : '本局使用了遥测提示。',
          s.stars === 3
            ? '已开启 AR 目镜复核法线并激活 120° 次级校准靶 REC-CAL-01。'
            : '开启 AR 目镜 (TAB) 并将转台旋至 120° 点亮次级校准靶即可获 3 星。',
        ],
        earned: [true, s.hintUsedCount === 0, s.stars === 3],
        blackBoxHint: '未解封 · 将 MIR-01 旋至 225° 引导光束向南可解锁 DC-01',
      };
    case 'OPT-02':
      return {
        labels: ['1 星 · 实像定标', '2 星 · 孔径辨析', '3 星 · 一次锁定'],
        descs: [
          '1.50× 清晰倒立 L 实像精准重合感光主靶（v = 1.80m）。',
          s.blurApertureMistakes <= 2
            ? `大孔模糊误切次数 ${s.blurApertureMistakes} ≤ 2（圆孔与三角小孔均成清晰 L 像）。`
            : `误切大孔模糊档 ${s.blurApertureMistakes} 次（> 2 次）。`,
          s.stars === 3
            ? '导轨无过冲一次精准锁定目标像距 v = 1.80m。'
            : '导轨存在过冲往返试探，一次平稳推至 v = 1.80m 可拿 3 星。',
        ],
        earned: [true, s.blurApertureMistakes <= 2, s.stars === 3],
        blackBoxHint: '未解封 · 将成像屏滑至 v = 0.90m (0.75× 蓝框) 即可解锁 DC-02',
      };
    case 'OPT-04':
      return {
        labels: ['1 星 · 对称配准', '2 星 · 虚像认知', '3 星 · 时效达标'],
        descs: [
          '镜前 3 枚实体谐振信标与镜中虚像严格等距对称重合（误差 0 格）。',
          s.mirrorBackScreenMistakes === 0
            ? '全程未误投镜后实像感光屏（深刻理解虚像不可被光屏承接）。'
            : '曾尝试在镜后投放实像屏（功率 0.0 mW 虚像误探）。',
          s.stars === 3
            ? '零虚像误探且于首个 240s 镀膜电荷窗口内完成。'
            : '超出 240s 窗口或存在镜后实屏误探，可重试冲 3 星。',
        ],
        earned: [true, s.mirrorBackScreenMistakes === 0, s.stars === 3],
        blackBoxHint: '未解封 · 切换 [AR校准桩] 落位 (-0.5, +2.0) 对称格可解锁 DC-04',
      };
    case 'OPT-05': {
      const quota = config.ratedDeviceQuota ?? 3;
      const mounted = s.solveResult.fieldPayload.mountedDeviceCount ?? 0;
      const withinQuota = mounted <= quota;
      return {
        labels: ['1 星 · 双路谐振', '2 星 · 额定配额', '3 星 · 时效达标'],
        descs: [
          `50/50 透射与反射双路同步激活 REC-MAIN-L/R（误差 ${errStr}）。`,
          withinQuota
            ? `仅布设 ${mounted}/${quota} 件额定器材（零启用冗余备用镜）。`
            : `已布设 ${mounted}/${quota} 件器材（启用冗余备用镜限 1 星）。`,
          s.stars === 3
            ? '严守 3 件额定配额且于首个 240s 窗口内完成双路耦合。'
            : '超出 240s 窗口或启用了第 4 件冗余镜，可卸除冗余重试 3 星。',
        ],
        earned: [true, withinQuota, s.stars === 3],
        blackBoxHint: '未解封 · 将 SOCK-B 上的反射镜旋至 225° 引导北路分束向西即可解锁 DC-05',
      };
    }
    case 'OPT-06':
      return {
        labels: ['1 星 · 跨桥并网', '2 星 · 全反射锁能', '3 星 · 时效达标'],
        descs: [
          `光束经屏蔽液折射与重石英晶柱全反射精准命中对岸 REC-MAIN（误差 ${errStr}）。`,
          s.quartzLeakCount === 0 && s.zeroOverload
            ? '石英斜面零折射漏光（入射角 θ_i = 45.0° > 40.49° 临界角）。'
            : `调角过程中发生 ${s.quartzLeakCount} 次石英斜面折射漏光（θ_i < 40.49°）。`,
          s.stars === 3
            ? '零漏光损耗且于首个 270s 稳压窗口内贯通深海断桥。'
            : '超出 270s 窗口或存在石英斜面漏光记录，可重置冲 3 星。',
        ],
        earned: [true, s.quartzLeakCount === 0 && s.zeroOverload, s.stars === 3],
        blackBoxHint: '未解封 · 点击排空液槽 (n=1.00) 并保持 MIR-01=335° 直线射入北侧暗口可解锁 DC-06',
      };
    case 'OPT-07':
      return {
        labels: ['1 星 · 三色并网', '2 星 · 纯净滤光', '3 星 · 时效达标'],
        descs: [
          `656R / 546G / 450B 三波段鉴权锁同步激活（最大误差 ${errStr}）。`,
          s.filterBlockMistakeCount === 0
            ? '窄带滤色闸门零异色阻断错误。'
            : `曾发生 ${s.filterBlockMistakeCount} 次异色滤光片阻断吸收。`,
          s.stars === 3
            ? '滤色零失误且于首个 270s 稳压窗口内完成。'
            : '超出 270s 窗口或存在滤色阻断，可重试冲 3 星。',
        ],
        earned: [true, s.filterBlockMistakeCount === 0, s.stars === 3],
        blackBoxHint: '未解封 · 将三棱镜 PRISM-01 旋至 10° 使蓝光射向西侧可解锁 DC-07',
      };
    case 'OPT-08':
      return {
        labels: ['1 星 · 主焦点火', '2 星 · 一次拉闸', '3 星 · 时效达标'],
        descs: [
          `凹凸扩束准直 + 4.0× 高能缩聚实像锁定主焦靶（焦点误差 ${errStr}）。`,
          s.pulseAttempts === 1
            ? '对准焦点后一次拉动 Q7B 脉冲总闸精准点火（零电弧失锁）。'
            : `共拉动 Q7B 总闸 ${s.pulseAttempts} 次（未对准提前拉闸损失 2 星）。`,
          s.stars === 3
            ? '一次脉冲精准点火且于首个 300s 聚变窗口内完成全章并网。'
            : '超出 300s 窗口或存在提前拉闸失锁，可重置冲 3 星。',
        ],
        earned: [true, s.pulseAttempts === 1, s.stars === 3],
        blackBoxHint: '未解封 · 准直光下调主凸透镜 u=2F (1.60m)、靶屏 D=3.20m (v=1.60m 等大校准) 可解锁 DC-08',
      };
    case 'OPT-03':
    default:
      return {
        labels: ['1 星 · 主线畅通', '2 星 · 安全规范', '3 星 · 时效达标'],
        descs: [
          `656 nm 红光稳定命中 REC-MAIN（光轴误差 ${errStr}），主气闸开启。`,
          s.zeroOverload ? '全程零触发 OVL-01 过载禁区。' : '本局触发过 OVL-01 过载快门锁止。',
          s.stars === 3 && !s.lostThreeStarWindow
            ? '零过载且于首个 210s 软危机窗口内通关。'
            : '超出首个 210s 窗口或存在过载，可重新挑战 3 星。',
        ],
        earned: [true, s.zeroOverload, s.stars === 3],
        blackBoxHint: '未解封 · 将 MIR-03 切档至 70° 引导 450nm 蓝光可解锁 DC-03',
      };
  }
}

async function bootstrapV2(): Promise<void> {
  const appEl = document.getElementById('app') as HTMLDivElement;
  const canvas = document.getElementById('viewport') as HTMLCanvasElement;
  const bootOverlay = document.getElementById('boot-overlay') as HTMLDivElement;
  const bootFill = document.getElementById('boot-fill') as HTMLDivElement;
  const bootStatus = document.getElementById('boot-status') as HTMLDivElement;

  const setBootProgress = (pct: number, text: string) => {
    bootFill.style.width = `${pct}%`;
    bootStatus.textContent = text;
  };

  // 1. 加载本机偏好与章节存档进度
  const prefs: LocalPreferencesV2 = loadLocalPreferences();
  if (!localStorage.getItem('starfield_v2_local_prefs_v3')) {
    prefs.qualityProfile = detectDefaultQualityTier();
  }
  let qualityProfile = getQualityProfile(prefs.qualityProfile);

  const chapterProgress = new HeliosChapterProgressStore();
  chapterProgress.hydrateFromPayload(loadProgressPayload());

  // 2. 初始化 WebGLRenderer 与五阶段 HDR 管线
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const pipeline = new StarfieldRenderPipeline(
    renderer,
    qualityProfile,
    window.innerWidth,
    window.innerHeight,
  );

  const mainScene = new THREE.Scene();
  mainScene.fog = new THREE.FogExp2(0x07101f, 0.0085);

  const skylight = new THREE.DirectionalLight(0xdbeafe, 1.35);
  skylight.position.set(4.5, 11.0, 5.5);
  skylight.castShadow = true;
  skylight.shadow.mapSize.set(qualityProfile.shadowMapSize, qualityProfile.shadowMapSize);
  skylight.shadow.camera.near = 1;
  skylight.shadow.camera.far = 30;
  skylight.shadow.camera.left = -9;
  skylight.shadow.camera.right = 9;
  skylight.shadow.camera.top = 9;
  skylight.shadow.camera.bottom = -9;
  skylight.shadow.bias = -0.0005;
  mainScene.add(skylight);

  const fillLight = new THREE.HemisphereLight(0x93c5fd, 0x0b1322, 0.42);
  mainScene.add(fillLight);

  // 3. 加载 3D 资产清单与音频引擎（接入音频字节统计供首屏 ≤10MB 审计）
  const assetLoader = new V2AssetLoader();
  const audio = new SciFiAudioEngine();
  audio.setMuted(prefs.muted);
  audio.setVoiceByteReporter((audioId, bytes) => {
    assetLoader.recordVoiceAssetBytes(audioId, bytes);
  });

  const startupCfg = resolveStartupConfig(chapterProgress);

  setBootProgress(22, '加载赫利俄斯光子阵列资产清单与声学母带...');
  await Promise.all([assetLoader.loadManifest(), audio.loadManifest()]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdrTex = await assetLoader.loadEnvTexture('env/dark_lab_studio_1k.hdr');
  mainScene.environment = pmrem.fromEquirectangular(hdrTex).texture;
  mainScene.environmentIntensity = 0.72;
  pmrem.dispose();

  // 4. 构建跨关常驻层（单关直达模式延后加载远景主塔以严守首屏 ≤ 10.0 MB 硬预算）
  setBootProgress(50, '初始化平流层云海与 Q21 体积激光管线...');
  const skyLayer = new StratosphereSkyLayer();
  const drone = new DroneAri07();
  let droneInitialized = false;
  const ensureDroneReady = async () => {
    if (droneInitialized) return;
    await drone.init(assetLoader);
    droneInitialized = true;
  };

  if (startupCfg.directMode) {
    await Promise.all([
      skyLayer.init(assetLoader, mainScene, { deferDistantTower: true }),
      ensureDroneReady(),
    ]);
  } else {
    // 标题启动屏仅加载云海 + 远景赫利俄斯主塔（总计 ~2.93 MB），暂不预拉暗室与专关仪器
    await skyLayer.init(assetLoader, mainScene, { deferDistantTower: false });
  }

  const laserSystem = new VolumetricLaserSystem();
  const mieParticles = new MieParticulateField(qualityProfile);
  const impactFx = new SurfaceImpactFx(qualityProfile);
  const arLayer = new ArAnalyzerLayer();
  if (prefs.arDefaultOn) {
    arLayer.setEnabled(true);
  }

  mainScene.add(skyLayer.group);
  mainScene.add(drone.cradleGroup);
  mainScene.add(drone.group);
  mainScene.add(laserSystem.group);
  mainScene.add(mieParticles.group);
  mainScene.add(impactFx.group);

  // 5. 当前活动舱室运行时实例（随 loadChamber 零泄漏热切换）
  let currentChamberId = 'OPT-01';
  let currentConfig: OpticsChamberConfig = HELIOS_CHAMBERS[0].config;
  let chamberLayer = new ModularChamberLayer();
  let reflectorPool = new MirrorReflectorPool(qualityProfile);
  let deviceRigs = new DeviceRigManager();
  let store = new ChamberStore(currentConfig);
  let unsubStore: (() => void) | null = null;
  let clearModalTimer: number | null = null;
  let switchingChamber = false;
  let chamberMounted = false;
  let midwayEncouragePlayed = false;

  let climaxPulseProgress = 0;
  let climaxPlaying = false;
  let hintTier: 0 | 1 | 2 | 3 = 0;
  let hintCooldownSec = 0;
  let lastClearModalShown = false;
  let idleUnoperatedSec = 0;
  let activeManipAction: 'dial_ring' | 'frame_drag' | null = null;
  let activeManipDragging = false;

  const cameraRig = new DualCameraRig(canvas, window.innerWidth / window.innerHeight);
  const modal = new ArchiveCardModal(appEl);
  const conflictDialog = new ConflictDialog(appEl);
  let debouncedSyncTimer: number | null = null;
  let pendingReloadAfterSwitch: (() => void) | null = null;
  let browserReportedOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let hasUnboundGuestSession =
    !localStorage.getItem('starfield_v2_active_session_v1') &&
    !localStorage.getItem('starfield_v2_expired_session_v1');

  const exportCurrentMemoryPayload = (): ProgressPayloadV2 => {
    const s = store.getState();
    chapterProgress.recordChamberState(currentChamberId, s);
    const exported = chapterProgress.exportToPayload(currentChamberId, s.snapshot);
    const existing = syncClient.getCurrentProgress();
    const merged = existing ? mergeProgressMonotonic(exported, existing) : exported;
    merged.currentChamber = currentChamberId;
    merged.activeSnapshot = exported.activeSnapshot;
    return merged;
  };

  const openConflictResolution = (conflictCtx: SyncConflictContextV2) => {
    if (conflictDialog.isOpen()) return;
    store.setPaused(true);
    const totalMergedStars = Object.values(conflictCtx.mergedBase.chambers).reduce(
      (acc, r) => acc + r.stars,
      0,
    );
    const guaranteeText = `总星级 ${totalMergedStars}★ · 黑匣子 ${conflictCtx.mergedBase.blackBoxes.length}/8 ◆ · 图鉴 ${conflictCtx.mergedBase.archives.length}/8`;
    void conflictDialog
      .show({
        cloud: {
          chamberId: conflictCtx.remoteRecord.progress.currentChamber,
          revision: conflictCtx.remoteRecord.revision,
          updatedAt: conflictCtx.remoteRecord.updatedAt ?? undefined,
          deviceSummary: summarizeSnapshotControls(
            conflictCtx.remoteRecord.progress.activeSnapshot,
          ),
          mergedGuarantee: guaranteeText,
        },
        local: {
          chamberId: conflictCtx.localProgress.currentChamber,
          deviceSummary: summarizeSnapshotControls(conflictCtx.localProgress.activeSnapshot),
          mergedGuarantee: guaranteeText,
        },
      })
      .then(async (choice) => {
        await syncClient.resolveConflict(choice);
        store.setPaused(false);
        pushHudState();
      });
  };

  const applyReplacedProgressToRuntime = (nextProgress: ProgressPayloadV2 | null) => {
    hasUnboundGuestSession = false;
    if (debouncedSyncTimer !== null) {
      window.clearTimeout(debouncedSyncTimer);
      debouncedSyncTimer = null;
    }
    chapterProgress.replaceFromPayload(nextProgress);

    const targetChamber =
      nextProgress?.currentChamber && HELIOS_PLAYABLE_IDS.has(nextProgress.currentChamber)
        ? nextProgress.currentChamber
        : 'OPT-01';

    if (titleOverlay.isOpen()) {
      refreshTitleOverlay();
      return;
    }

    if (!chamberMounted) return;

    const runReload = () => {
      void loadChamber(targetChamber, {
        isInitialBoot: false,
        restoreSnapshot: nextProgress?.activeSnapshot ?? null,
        suppressPersist: true,
        suppressMidwayVoice: true,
      });
    };

    if (switchingChamber) {
      pendingReloadAfterSwitch = runReload;
    } else {
      runReload();
    }
  };

  const syncClient = new StarfieldCloudSyncClient({
    apiBaseUrl: resolveCloudApiBaseUrl(),
    isOnline: () => !browserReportedOffline && navigator.onLine !== false,
    onProgressReplaced: (nextProgress) => {
      applyReplacedProgressToRuntime(nextProgress);
    },
    onConflictDetected: (conflictCtx) => {
      pushHudState();
      openConflictResolution(conflictCtx);
    },
  });

  const accountModal = new AccountAuthModal(
    appEl,
    {
      onRequestCode: (identifier) => syncClient.requestAuthCode(identifier),
      onVerifyCode: (identifier, code) => {
        const snapNow = syncClient.getSnapshot();
        const carryMemory =
          (snapNow.authExpiredSession !== null || hasUnboundGuestSession) && chamberMounted
            ? exportCurrentMemoryPayload()
            : null;
        return syncClient.verifyAuthCode(identifier, code, carryMemory);
      },
      onManualSync: async () => {
        const snap = syncClient.getSnapshot();
        if (snap.pendingCount > 0) {
          await syncClient.flushPendingQueue();
        } else {
          await syncClient.pullCloudProgress();
        }
      },
      onExportJson: () =>
        syncClient.exportArchiveJson(
          chamberMounted ? exportCurrentMemoryPayload() : syncClient.getCurrentProgress(),
        ),
      onLogout: (forceDiscardPending) => syncClient.logout({ forceDiscardPending }),
      onDeleteAccount: (confirmPhrase) => syncClient.deleteAccount(confirmPhrase),
      onOpenConflict: () => {
        const conflictCtx = syncClient.getSnapshot().conflict;
        if (conflictCtx) {
          openConflictResolution(conflictCtx);
        }
      },
      onClose: () => {
        if (!modal.isOpen() && !conflictDialog.isOpen()) {
          store.setPaused(false);
        }
      },
    },
    syncClient.getSnapshot(),
  );

  syncClient.subscribe((syncSnap) => {
    accountModal.syncState(syncSnap);
    if (titleOverlay.isOpen()) {
      refreshTitleOverlay();
    }
    if (chamberMounted) {
      pushHudState();
    }
  });

  window.addEventListener('online', () => {
    browserReportedOffline = false;
    void syncClient.flushPendingQueue();
  });
  window.addEventListener('offline', () => {
    browserReportedOffline = true;
    pushHudState();
  });

  const persistProgress = (immediateFlush = true) => {
    const snapNow = syncClient.getSnapshot();
    if (!snapNow.session && !snapNow.authExpiredSession) {
      hasUnboundGuestSession = true;
    }
    const merged = exportCurrentMemoryPayload();
    if (immediateFlush) {
      if (debouncedSyncTimer !== null) {
        window.clearTimeout(debouncedSyncTimer);
        debouncedSyncTimer = null;
      }
      void syncClient.recordProgress(merged, { immediateFlush: true });
    } else {
      void syncClient.recordProgress(merged, { immediateFlush: false });
      if (debouncedSyncTimer !== null) {
        window.clearTimeout(debouncedSyncTimer);
      }
      debouncedSyncTimer = window.setTimeout(() => {
        debouncedSyncTimer = null;
        void syncClient.flushPendingQueue();
      }, 260);
    }
  };

  const isCurrentBlackBoxUnlocked = (): boolean => {
    const s = store.getState();
    const bbId = currentConfig.blackBoxId;
    return (
      s.blackBoxesActivated.includes(bbId) ||
      chapterProgress.getUnlockedBlackBoxes().includes(bbId)
    );
  };

  const getUnlockedArchiveChambers = (): Set<string> => {
    const set = new Set<string>();
    for (const c of HELIOS_CHAMBERS) {
      if (chapterProgress.getChamberRecord(c.chamberId)?.cleared) {
        set.add(c.chamberId);
      }
    }
    if (store.getState().cleared) {
      set.add(currentChamberId);
    }
    return set;
  };

  const getUnlockedBlackBoxSet = (): Set<string> => {
    const set = new Set<string>(chapterProgress.getUnlockedBlackBoxes());
    for (const bb of store.getState().blackBoxesActivated) {
      set.add(bb);
    }
    return set;
  };

  const getDeviceStepAngleDeg = (deviceId: string): number => {
    const sp = currentConfig.beamSplitters?.find((b) => b.id === deviceId);
    if (sp) {
      const wrap = sp.detentWrapDeg ?? 180;
      const det = store.getState().snapshot.controls[deviceId]?.detentIndex ?? 0;
      return (((det * sp.stepDeg) % wrap) + wrap) % wrap;
    }
    if (currentConfig.prism && currentConfig.prism.id === deviceId && !currentConfig.prism.fixed) {
      const step = currentConfig.prism.stepDeg ?? 5;
      const wrap = currentConfig.prism.detentWrapDeg ?? 120;
      const det = store.getState().snapshot.controls[deviceId]?.detentIndex ?? 0;
      return (((det * step) % wrap) + wrap) % wrap;
    }
    return store.getMirrorAngleDeg(deviceId);
  };

  const syncVisualsFromStore = (triggerShockwave = false) => {
    const state = store.getState();
    const locked = state.overloadLockRemainingSec > 0;
    const segments = locked ? [] : state.solveResult.fieldPayload.segments;
    const impacts = locked ? [] : state.solveResult.fieldPayload.impacts;

    laserSystem.updateSegments(segments);
    mieParticles.updateSegments(segments);
    impactFx.syncImpacts(impacts);
    arLayer.syncTelemetry(state.solveResult.arTelemetry);

    for (const [rigId] of deviceRigs.mirrors.entries()) {
      deviceRigs.setMirrorTargetAngle(rigId, getDeviceStepAngleDeg(rigId), triggerShockwave);
    }

    deviceRigs.syncSolveResult(
      state.solveResult,
      locked,
      state.cleared,
      isCurrentBlackBoxUnlocked(),
      state.snapshot,
      state.permanentSubObjectives,
    );

    if (triggerShockwave) {
      const focusedId = cameraRig.getFocusedDeviceId();
      const origin = focusedId ? deviceRigs.mirrors.get(focusedId)?.worldPos : undefined;
      mieParticles.triggerShockwave(origin);
    }

    audio.setLaserHum(!locked && segments.length > 0, locked ? 0 : 0.72);
  };

  const getCountdownVisualPhase = (): CountdownVisualPhase => {
    const s = store.getState();
    if (s.timerPhase === 'disabled' || currentConfig.softCrisisSeconds <= 0) return 'disabled';
    if (s.timerPhase === 'standby') return 'standby';
    if (s.timerPhase === 'venting') return 'venting';
    if (s.timerRemainingSec <= 15) return 'critical';
    if (s.timerRemainingSec <= 60) return 'warning';
    return 'active';
  };

  const buildSpecialDeckState = (s: ReturnType<ChamberStore['getState']>): HudSpecialDeckState | null => {
    if (currentConfig.pinholeRig && s.solveResult.fieldPayload.imaging?.pinhole) {
      const ph = s.solveResult.fieldPayload.imaging.pinhole;
      const rig = currentConfig.pinholeRig;
      const apIdx = ph.apertureMode === 'circle_small' ? 0 : ph.apertureMode === 'triangle_small' ? 1 : 2;
      const scrDet = s.snapshot.controls[rig.screenControlId]?.detentIndex ?? rig.initScreenDetentIndex;
      return {
        kind: 'pinhole',
        sourceDeg: ph.sourceOrientationDeg,
        apertureIndex: apIdx,
        vMeters: ph.vMeters,
        magnification: ph.magnification,
        isSharp: ph.isSharp,
        screenDetent: scrDet,
        maxScreenDetent: rig.vDetentCount - 1,
      };
    }
    if (currentConfig.mirrorWallSymmetry && s.solveResult.fieldPayload.imaging?.mirrorWall) {
      const sym = currentConfig.mirrorWallSymmetry;
      const mw = s.solveResult.fieldPayload.imaging.mirrorWall;
      const total = sym.gridCols * sym.gridRows;
      const fmtSlot = (ctrlId: string) => {
        const idx = s.snapshot.controls[ctrlId]?.detentIndex ?? -1;
        if (idx < 0 || idx >= total) return '未布设';
        const x = sym.gridOriginX + (idx % sym.gridCols) * sym.gridSpacingMeters;
        const z = sym.gridFirstRowZ + Math.floor(idx / sym.gridCols) * sym.gridSpacingMeters;
        return `(${x >= 0 ? '+' : ''}${x.toFixed(1)},+${z.toFixed(1)})`;
      };
      return {
        kind: 'mirror_wall',
        selectedPieceId: deviceRigs.getMirrorWallSelectedPiece(),
        pieceSlots: {
          'BEACON-01': fmtSlot('BEACON-01'),
          'BEACON-02': fmtSlot('BEACON-02'),
          'BEACON-03': fmtSlot('BEACON-03'),
          'CAL-STAKE-01': fmtSlot('CAL-STAKE-01'),
        },
        matchedCount: mw.matchedTargetCount,
        rearScreenPlaced: mw.rearScreenPlaced,
      };
    }
    if (currentConfig.colorFilters && currentConfig.colorFilters.length > 0) {
      const modes = ['ALL', 'R', 'G', 'B'] as const;
      const blocked = s.solveResult.fieldPayload.filterBlockedIds ?? [];
      return {
        kind: 'dispersion_filter',
        prismDeg: currentConfig.prism ? getDeviceStepAngleDeg(currentConfig.prism.id) : 0,
        filters: currentConfig.colorFilters.map((f) => {
          const idx = ((s.snapshot.controls[f.id]?.detentIndex ?? 0) % 4 + 4) % 4;
          return {
            id: f.id,
            label: f.label,
            mode: modes[idx],
            blocked: blocked.includes(f.id),
          };
        }),
      };
    }
    if (currentConfig.sockets && currentConfig.sockets.length > 0 && currentConfig.beamSplitters) {
      const allDevs = [
        ...currentConfig.beamSplitters.map((sp) => ({
          id: sp.id,
          shortLabel: '50/50分光镜',
          mountedSocketId: s.snapshot.controls[sp.id]?.mountedSocketId ?? null,
          angleDeg: getDeviceStepAngleDeg(sp.id),
          isRedundant: false,
        })),
        ...currentConfig.mirrors.map((m, idx) => ({
          id: m.id,
          shortLabel: m.isRedundant ? '备用镜(1★)' : `反射镜${idx + 1}`,
          mountedSocketId: s.snapshot.controls[m.id]?.mountedSocketId ?? null,
          angleDeg: getDeviceStepAngleDeg(m.id),
          isRedundant: Boolean(m.isRedundant),
        })),
      ];
      const mountedCount = allDevs.filter((d) => Boolean(d.mountedSocketId)).length;
      return {
        kind: 'q6b_splitter',
        mountedCount,
        ratedQuota: currentConfig.ratedDeviceQuota ?? 3,
        selectedDeviceId: deviceRigs.getQ6bSelectedDevice(),
        devices: allDevs,
        sockets: currentConfig.sockets.map((sk) => ({
          id: sk.id,
          occupantId: allDevs.find((d) => d.mountedSocketId === sk.id)?.id ?? null,
        })),
      };
    }
    if (currentConfig.refractTanks && currentConfig.refractTanks.length > 0) {
      const tCfg = currentConfig.refractTanks[0];
      const filled = (s.snapshot.controls[tCfg.id]?.detentIndex ?? 1) > 0;
      const qStatus = s.solveResult.fieldPayload.quartzStatus?.['QUARTZ-01'];
      return {
        kind: 'refract_tir',
        tankFilled: filled,
        mir1Deg: getDeviceStepAngleDeg('MIR-01'),
        mir2Deg: getDeviceStepAngleDeg('MIR-02'),
        quartzEntered: Boolean(qStatus?.entered),
        quartzLeaked: Boolean(qStatus?.leaked),
        tirCount: qStatus?.tirCount ?? 0,
        internalAngleDeg: qStatus?.internalAngleDeg ?? null,
        criticalAngleDeg: qStatus?.criticalAngleDeg ?? 40.49,
      };
    }
    if (currentConfig.lensRail && s.solveResult.fieldPayload.imaging?.lensRail) {
      const rail = currentConfig.lensRail;
      const lr = s.solveResult.fieldPayload.imaging.lensRail;
      const uDet = s.snapshot.controls[rail.focusLensControlId]?.detentIndex ?? rail.initUDetentIndex;
      const dDet = s.snapshot.controls[rail.targetScreenControlId]?.detentIndex ?? rail.initDDetentIndex;
      return {
        kind: 'lens_pulse',
        slot1Lens: lr.slot1Lens,
        slot2Lens: lr.slot2Lens,
        bypassedAbsorber: lr.bypassedAbsorber,
        collimated: lr.collimated,
        uMeters: lr.uMeters,
        uDetent: uDet,
        uMaxDetent: rail.uDetentCount - 1,
        dMeters: lr.uMeters + lr.vTargetMeters,
        vTargetMeters: lr.vTargetMeters,
        dDetent: dDet,
        dMaxDetent: rail.dDetentCount - 1,
        imageType: lr.imageType,
        fluxMultiplier: lr.fluxDensityMultiplier,
        focusAligned: lr.focusAligned,
        equal2FCalibrated: lr.equal2FCalibrated,
        pulseAttempts: s.pulseAttempts,
      };
    }
    return null;
  };

  const buildNavItems = (): HudChamberNavItem[] => {
    const unlockedBbs = new Set([
      ...chapterProgress.getUnlockedBlackBoxes(),
      ...store.getState().blackBoxesActivated,
    ]);
    return HELIOS_CHAMBERS.map((entry) => {
      const rec = chapterProgress.getChamberRecord(entry.chamberId);
      const isCurr = entry.chamberId === currentChamberId;
      const s = store.getState();
      const cleared = Boolean(rec?.cleared || (isCurr && s.cleared));
      const stars = Math.max(rec?.stars ?? 0, isCurr ? s.stars : 0) as 0 | 1 | 2 | 3;
      return {
        chamberId: entry.chamberId,
        code: entry.config.code,
        title: entry.config.title,
        playable: HELIOS_PLAYABLE_IDS.has(entry.chamberId),
        cleared,
        stars,
        blackBoxUnlocked: unlockedBbs.has(entry.runtimeBlackBoxId),
      };
    });
  };

  const pushHudState = () => {
    const s = store.getState();
    const focusedId = cameraRig.getFocusedDeviceId();
    const focusedMirrorCfg = focusedId ? currentConfig.mirrors.find((m) => m.id === focusedId) : null;
    const focusedSplitterCfg = focusedId ? currentConfig.beamSplitters?.find((b) => b.id === focusedId) : null;
    const focusedLabel = focusedMirrorCfg
      ? `${focusedMirrorCfg.id} ${focusedMirrorCfg.label}`
      : focusedSplitterCfg
        ? `${focusedSplitterCfg.id} ${focusedSplitterCfg.label}`
        : focusedId && currentConfig.prism?.id === focusedId
          ? `${currentConfig.prism.id} 可旋重火石三棱镜`
          : null;

    const camDir = new THREE.Vector3();
    cameraRig.camera.getWorldDirection(camDir);
    const heading = ((THREE.MathUtils.radToDeg(Math.atan2(-camDir.z, camDir.x)) % 360) + 360) % 360;

    const navItems = buildNavItems();
    const completedCount = navItems.filter((i) => i.cleared).length;
    const opt08Cleared = Boolean(navItems.find((i) => i.chamberId === 'OPT-08')?.cleared);
    const bbSpec = getHeliosBlackBox(currentChamberId);
    const syncSnap = syncClient.getSnapshot();
    const isCurrentlyOffline = browserReportedOffline || navigator.onLine === false;
    const effectiveSyncStatus =
      isCurrentlyOffline && (syncSnap.session || syncSnap.authExpiredSession) && syncSnap.status === 'synced'
        ? 'offline_queued'
        : syncSnap.status;
    const activeAccountMask =
      syncSnap.session?.maskedIdentifier ?? syncSnap.authExpiredSession?.maskedIdentifier ?? null;

    hud.update({
      chamberId: currentChamberId,
      chamberCode: currentConfig.code,
      chamberTitle: currentConfig.title,
      compassHeadingDeg: heading,
      cameraMode: cameraRig.getMode() === 'macro' ? 'macro' : 'panorama',
      focusedDeviceId: focusedId,
      focusedDeviceLabel: focusedLabel,
      focusedAngleDeg: focusedId ? getDeviceStepAngleDeg(focusedId) : null,
      countdownSeconds: s.timerRemainingSec,
      countdownTotalSeconds: currentConfig.softCrisisSeconds,
      countdownPhase: getCountdownVisualPhase(),
      ventingRemainingSec: s.ventRemainingSec,
      overloadLocked: s.overloadLockRemainingSec > 0,
      overloadRemainingSec: s.overloadLockRemainingSec,
      syncStatus: effectiveSyncStatus,
      syncAccountMask: activeAccountMask,
      syncPendingCount: syncSnap.pendingCount,
      syncTooltip: syncSnap.lastErrorMessage,
      hintTier,
      hintCooldownSec,
      arEnabled: arLayer.isEnabled(),
      q25Mode: prefs.q25.mode,
      q25Damping: prefs.q25.damping,
      q25Sensitivity: prefs.q25.sensitivity,
      activeManipAction,
      activeManipDragging,
      qualityTier: prefs.qualityProfile,
      muted: prefs.muted,
      archiveUnlocked: s.cleared || Boolean(chapterProgress.getChamberRecord(currentChamberId)?.cleared),
      blackBoxUnlocked: isCurrentBlackBoxUnlocked(),
      blackBoxCode: bbSpec?.dcCode ?? 'DC',
      chapterCompletedCount: completedCount,
      chapterTotalCount: 8,
      chapterNavItems: navItems,
      opt08Cleared,
      specialDeck: buildSpecialDeckState(s),
    });
  };

  const stepRotatableDevice = (deviceId: string, deltaSteps: number) => {
    if (deltaSteps === 0) return;
    const sp = currentConfig.beamSplitters?.find((b) => b.id === deviceId);
    if (sp) {
      const wrap = sp.detentWrapDeg ?? 180;
      const detentsPerWrap = Math.round(wrap / sp.stepDeg);
      const cur = store.getState().snapshot.controls[deviceId]?.detentIndex ?? 0;
      const next = (((cur + deltaSteps) % detentsPerWrap) + detentsPerWrap) % detentsPerWrap;
      store.setControlDetent(deviceId, next);
      return;
    }
    if (currentConfig.prism && currentConfig.prism.id === deviceId && !currentConfig.prism.fixed) {
      const step = currentConfig.prism.stepDeg ?? 5;
      const wrap = currentConfig.prism.detentWrapDeg ?? 120;
      const detentsPerWrap = Math.round(wrap / step);
      const cur = store.getState().snapshot.controls[deviceId]?.detentIndex ?? 0;
      const next = (((cur + deltaSteps) % detentsPerWrap) + detentsPerWrap) % detentsPerWrap;
      store.setControlDetent(deviceId, next);
      return;
    }
    store.stepMirrorDetent(deviceId, deltaSteps);
  };

  const handleSpecialControlAction = (action: string, value?: number | string) => {
    audio.unlock();
    const s = store.getState();

    if (action === 'pinhole-rot' && currentConfig.pinholeRig) {
      const id = currentConfig.pinholeRig.sourceControlId;
      const cur = s.snapshot.controls[id]?.detentIndex ?? 0;
      store.setControlDetent(id, (cur + 1) % 4);
      return;
    }
    if ((action === 'pinhole-ap' || action === 'pinhole-ap-cycle') && currentConfig.pinholeRig) {
      const id = currentConfig.pinholeRig.apertureControlId;
      const cur = s.snapshot.controls[id]?.detentIndex ?? 0;
      const next = action === 'pinhole-ap-cycle' ? (cur + 1) % 3 : Number(value ?? 0);
      if (store.setControlDetent(id, next)) {
        if (next === 2) {
          hud.showTelemetry(
            'ARI-07 // 孔径过大 (d=45mm)：多束光线重叠使弥散斑超限，实像边缘高度模糊失锁！',
            'OPTICS DIAG',
            '#f87171',
            4500,
          );
        } else if (next === 1) {
          hud.showTelemetry(
            'ARI-07 // 科学验证：三角小孔同样成清晰倒立 L 实像——小孔成像的形状仅取决于光源！',
            'ARI-07',
            '#38bdf8',
            4500,
          );
        }
      }
      return;
    }
    if (action === 'pinhole-v' && currentConfig.pinholeRig) {
      store.setControlDetent(currentConfig.pinholeRig.screenControlId, Number(value ?? 0));
      return;
    }
    if (action === 'mw-select' && typeof value === 'string') {
      deviceRigs.setMirrorWallSelectedPiece(value);
      audio.playRatchetClick(1);
      pushHudState();
      return;
    }
    if (action === 'mw-place-slot' && currentConfig.mirrorWallSymmetry && typeof value === 'number') {
      const sym = currentConfig.mirrorWallSymmetry;
      const pieceId = deviceRigs.getMirrorWallSelectedPiece();
      const targetSlot = value;
      // 若另一枚实体信标已占据该插槽，平滑互换二者插槽避免碰撞丢件
      if (sym.beaconControlIds.includes(pieceId)) {
        const prevSlot = s.snapshot.controls[pieceId]?.detentIndex ?? 0;
        const occupant = sym.beaconControlIds.find(
          (id) => id !== pieceId && s.snapshot.controls[id]?.detentIndex === targetSlot,
        );
        if (occupant) {
          store.setControlDetent(occupant, prevSlot);
        }
      }
      store.setControlDetent(pieceId, targetSlot);
      return;
    }
    if (action === 'mw-rear-screen' && currentConfig.mirrorWallSymmetry) {
      const id = currentConfig.mirrorWallSymmetry.rearScreenControlId;
      const cur = s.snapshot.controls[id]?.detentIndex ?? 0;
      const next = cur > 0 ? 0 : 1;
      store.setControlDetent(id, next);
      if (next === 1) {
        audio.playOverloadAlarm();
        hud.showTelemetry(
          '功率读数 0.0 mW：平面镜所成虚像由反射光反向延长线汇聚，镜后无实际光能，不可用光屏承接！',
          '0.0 mW 虚像诊断',
          '#f87171',
          6200,
        );
      }
      return;
    }
    if (action === 'cycle-filter' && typeof value === 'string') {
      const cur = s.snapshot.controls[value]?.detentIndex ?? 0;
      store.setControlDetent(value, (cur + 1) % 4);
      return;
    }
    if (action === 'q6b-select' && typeof value === 'string') {
      deviceRigs.setQ6bSelectedDevice(value);
      audio.playRatchetClick(1);
      pushHudState();
      return;
    }
    if (action === 'q6b-mount' && currentConfig.sockets && typeof value === 'string') {
      const devId = deviceRigs.getQ6bSelectedDevice();
      const targetSock = value === 'UNMOUNT' ? null : value;
      if (store.mountDeviceToSocket(devId, targetSock)) {
        audio.playSocketLatch(targetSock !== null);
        const focusedId = cameraRig.getFocusedDeviceId();
        if (focusedId && !store.getState().snapshot.controls[focusedId]?.mountedSocketId) {
          exitMacro();
        }
        const nextMounted = store.getState().solveResult.fieldPayload.mountedDeviceCount ?? 0;
        const quota = currentConfig.ratedDeviceQuota ?? 3;
        if (nextMounted > quota) {
          hud.showTelemetry(
            `已布设 ${nextMounted}/${quota} 件器材：启用冗余备用镜将超额定配额（通关最高 1★），卸除备用镜可冲 3★`,
            'Q6B QUOTA',
            '#f59e0b',
            5200,
          );
        }
      }
      return;
    }
    if (action === 'q6b-step') {
      const devId = deviceRigs.getQ6bSelectedDevice();
      if (s.snapshot.controls[devId]?.mountedSocketId) {
        stepRotatableDevice(devId, Number(value ?? 1));
      }
      return;
    }
    if (action === 'tank-toggle' && currentConfig.refractTanks?.[0]) {
      const tank = currentConfig.refractTanks[0];
      const cur = s.snapshot.controls[tank.id]?.detentIndex ?? 1;
      const next = cur > 0 ? 0 : 1;
      if (store.setControlDetent(tank.id, next)) {
        audio.playFluidValve(next === 1);
        hud.showTelemetry(
          next === 1
            ? '液槽已注满高折射率辐射屏蔽液 (n=1.50)：入射光向法线偏折穿越水下折光口'
            : '液槽已排空为空气介质 (n=1.00)：光束不发生液面折射沿直线传播',
          'SNELL TANK',
          '#38bdf8',
          4600,
        );
      }
      return;
    }
    if (action === 'opt06-step-m1') {
      stepRotatableDevice('MIR-01', Number(value ?? 1));
      return;
    }
    if (action === 'opt06-step-m2') {
      stepRotatableDevice('MIR-02', Number(value ?? 1));
      return;
    }
    if ((action === 'lens-slot1' || action === 'lens-slot2') && currentConfig.lensRail) {
      const rail = currentConfig.lensRail;
      const id = action === 'lens-slot1' ? rail.slot1ControlId : rail.slot2ControlId;
      const cur = s.snapshot.controls[id]?.detentIndex ?? 0;
      store.setControlDetent(id, (cur + 1) % 3);
      return;
    }
    if (action === 'lens-u' && currentConfig.lensRail) {
      const rail = currentConfig.lensRail;
      const nextIdx = Number(value ?? 0);
      if (store.setControlDetent(rail.focusLensControlId, nextIdx)) {
        const nextU = rail.uMinMeters + nextIdx * rail.uStepMeters;
        if (nextU < rail.mainFocalMeters - 1e-3) {
          hud.showTelemetry(
            `物距 u=${nextU.toFixed(2)}m < F (0.80m)：凸透镜成正立虚像，光线发散无法在靶屏汇聚能量！`,
            'THIN LENS DIAG',
            '#f87171',
            4800,
          );
        }
      }
      return;
    }
    if (action === 'lens-d' && currentConfig.lensRail) {
      store.setControlDetent(currentConfig.lensRail.targetScreenControlId, Number(value ?? 0));
      return;
    }
    if (action === 'q7b-pulse' && currentConfig.requiresPulseTrigger) {
      store.triggerPulse();
    }
  };

  const focusMirror = (mirrorId: string) => {
    const rig = deviceRigs.mirrors.get(mirrorId);
    if (!rig || !rig.root.visible) return;
    if (rig.mountable) {
      deviceRigs.setQ6bSelectedDevice(mirrorId);
    }
    cameraRig.enterMacroFocus(mirrorId, rig.worldPos);
    deviceRigs.setFocusedMirror(mirrorId);
    audio.playFocusServo();
    pushHudState();
  };

  const exitMacro = () => {
    if (cameraRig.getMode() === 'macro') {
      cameraRig.exitMacroFocus();
      deviceRigs.setFocusedMirror(null);
      audio.playFocusServo();
      pushHudState();
    }
  };

  const toggleAr = (force?: boolean) => {
    const next = force !== undefined ? force : !arLayer.isEnabled();
    arLayer.setEnabled(next);
    if (next) {
      store.markArUsed();
    }
    audio.playArToggle(next);
    pushHudState();
  };

  const openBlackBoxTerminal = () => {
    store.setPaused(true);
    const bbSpec = getHeliosBlackBox(currentChamberId);
    const unlockedSet = getUnlockedBlackBoxSet();
    if (bbSpec && unlockedSet.has(bbSpec.runtimeId) && bbSpec.voiceId) {
      void audio.playVoice(bbSpec.voiceId, true);
    } else {
      audio.playBlackBoxUnlock();
    }
    modal.showBlackBoxLog(
      currentChamberId,
      (voiceId) => {
        void audio.playVoice(voiceId, true);
      },
      unlockedSet,
    );
  };

  const triggerProgressiveHint = () => {
    if (hintCooldownSec > 0) return;
    store.markHintUsed();
    hintTier = (hintTier >= 3 ? 1 : hintTier + 1) as 1 | 2 | 3;
    hintCooldownSec = 3.0;

    if (currentConfig.pinholeRig) {
      const focusPos = new THREE.Vector3(-1.2, 1.35, 0);
      if (hintTier === 1) {
        drone.flyToTarget(new THREE.Vector3(-1.2, 2.5, 1.2), focusPos, true);
        hud.showTelemetry('ARI-07 // 请核查 L 光源旋转姿态与导轨感光屏像距 v (m = v / u)', 'ARI-07', '#38bdf8', 4800);
      } else if (hintTier === 2) {
        toggleAr(true);
        hud.showTelemetry('ARI-07 // 已在导轨投射 1.50× 主靶位 (v=1.80m) 与 0.75× 副靶位标尺', 'ARI-07', '#38bdf8', 4800);
      } else {
        arLayer.showHintL3Principle(focusPos, 'pinhole');
        hud.showTelemetry('ARI-07 // 原理：小孔成 180° 倒立实像，u=1.20m 时滑至 v=1.80m 得 1.50× 放大像', 'ARI-07', '#38bdf8', 5200);
      }
      pushHudState();
      return;
    }

    if (currentConfig.mirrorWallSymmetry) {
      const focusPos = new THREE.Vector3(0, 1.35, 0.5);
      if (hintTier === 1) {
        drone.flyToTarget(new THREE.Vector3(0, 2.6, 2.2), new THREE.Vector3(0, 1.35, 0), true);
        hud.showTelemetry('ARI-07 // 透过 z=0 平面观察窗观察 3 枚虚像，在镜前摆出等距对称阵', 'ARI-07', '#38bdf8', 4800);
      } else if (hintTier === 2) {
        toggleAr(true);
        hud.showTelemetry('ARI-07 // AR 激光雷达已标定镜后虚像精确坐标 (x, -z)', 'ARI-07', '#38bdf8', 4800);
      } else {
        arLayer.showHintL3Principle(focusPos, 'mirror_symmetry');
        hud.showTelemetry('ARI-07 // 原理：沿 z=0 镜面法线等距翻折，x 坐标不变、z 取正值；切勿在镜后放光屏', 'ARI-07', '#38bdf8', 5200);
      }
      pushHudState();
      return;
    }

    if (currentConfig.lensRail) {
      const focusPos = new THREE.Vector3(0.4, 1.35, 0);
      if (hintTier === 1) {
        drone.flyToTarget(new THREE.Vector3(-2.8, 2.6, 1.5), new THREE.Vector3(-3.0, 1.35, 0), true);
        hud.showTelemetry('ARI-07 // 第 1 步：槽 1 装凹透镜扩束绕过中央吸光柱，槽 2 装凸透镜恢复平行准直光', 'ARI-07', '#38bdf8', 5200);
      } else if (hintTier === 2) {
        toggleAr(true);
        hud.showTelemetry('ARI-07 // 第 2 步：主凸透镜焦距 f=0.80m，调 u > 2F (2.40m) 使实像缩聚至 v=1.20m (D=3.60m)', 'ARI-07', '#38bdf8', 5400);
      } else {
        arLayer.showHintL3Principle(focusPos, 'lens_rail');
        hud.showTelemetry('ARI-07 // 原理：1/u + 1/v = 1/f → 1/2.40 + 1/1.20 = 1/0.80，4.0× 锁定后拉动 Q7B 总闸点火！', 'ARI-07', '#38bdf8', 5600);
      }
      pushHudState();
      return;
    }

    if (currentChamberId === 'OPT-05') {
      const focusPos = new THREE.Vector3(-1.5, 1.35, 0);
      if (hintTier === 1) {
        drone.flyToTarget(new THREE.Vector3(-1.5, 2.7, 1.4), focusPos, true);
        hud.showTelemetry('ARI-07 // 请先将 50/50 分光镜装入中轴 SOCK-A，两台反射镜分别装入北翼 SOCK-B 与东翼 SOCK-C', 'ARI-07', '#38bdf8', 5200);
      } else if (hintTier === 2) {
        toggleAr(true);
        hud.showTelemetry('ARI-07 // 已开启 AR 法线测绘：额定 3 件配额即可双路同步命中 REC-MAIN-L 与 REC-MAIN-R', 'ARI-07', '#38bdf8', 5200);
      } else {
        arLayer.showHintL3Principle(focusPos, 'splitter');
        hud.showTelemetry('ARI-07 // 原理：分光镜 135° 将白光 50% 向北反射、50% 向东透射，无需启用第 4 件备用镜', 'ARI-07', '#38bdf8', 5400);
      }
      pushHudState();
      return;
    }

    if (currentChamberId === 'OPT-06') {
      const focusPos = new THREE.Vector3(3.2, 1.35, -0.2);
      if (hintTier === 1) {
        drone.flyToTarget(new THREE.Vector3(0.2, 2.8, 1.8), new THREE.Vector3(0, 1.35, -0.8), true);
        hud.showTelemetry('ARI-07 // 保持液槽注液 (n=1.50) 利用斯涅尔向法线偏折穿过东壁折光口，再对准石英导光桥', 'ARI-07', '#38bdf8', 5200);
      } else if (hintTier === 2) {
        toggleAr(true);
        hud.showTelemetry('ARI-07 // 石英临界角 θ_c = 40.49°：请微调 MIR-02 使石英 45° 斜面内部入射角 θ_i > 40.49°', 'ARI-07', '#38bdf8', 5400);
      } else {
        arLayer.showHintL3Principle(focusPos, 'refract_tir');
        hud.showTelemetry('ARI-07 // 原理：空气入液向法线偏折；石英内部 θ_i = 45.0° > 40.49° 触发 100% 全反射跨过断桥', 'ARI-07', '#38bdf8', 5600);
      }
      pushHudState();
      return;
    }

    const prismUnsolved =
      currentConfig.prism &&
      !currentConfig.prism.fixed &&
      currentConfig.prism.mainSolutionDeg !== undefined &&
      getDeviceStepAngleDeg(currentConfig.prism.id) !== currentConfig.prism.mainSolutionDeg;

    const targetId = prismUnsolved
      ? currentConfig.prism!.id
      : (currentConfig.mirrors.find((m) => store.getMirrorAngleDeg(m.id) !== m.mainSolutionDeg) ??
          currentConfig.mirrors[0])?.id;
    const rig = targetId ? deviceRigs.mirrors.get(targetId) : undefined;
    const anchorPos = rig ? rig.worldPos : new THREE.Vector3(0, 1.35, 0);

    if (hintTier === 1) {
      drone.flyToTarget(anchorPos.clone().add(new THREE.Vector3(0, 1.55, 0.4)), anchorPos, true);
      hud.showTelemetry(`ARI-07 // 建议优先校准当前光学节点 [${targetId ?? 'OPTIC'}]`, 'ARI-07', '#38bdf8', 4500);
    } else if (hintTier === 2) {
      toggleAr(true);
      hud.showTelemetry('ARI-07 // 已标定法线 N、入射/反射角与窄带接收腔目标波长', 'ARI-07', '#38bdf8', 4500);
    } else {
      const mode =
        currentChamberId === 'OPT-07' || targetId === 'MIR-03' ? 'dispersion' : 'reflection';
      arLayer.showHintL3Principle(anchorPos, mode);
      hud.showTelemetry(
        mode === 'reflection'
          ? 'ARI-07 // 原理快闪：反射角等于入射角，镜面每转 5° 光束偏转 10°'
          : 'ARI-07 // 原理快闪：重火石棱镜红光偏折最小、蓝光最大；同色窄带滤片方可鉴权透过',
        'ARI-07',
        '#38bdf8',
        5200,
      );
    }
    pushHudState();
  };

  const bindStoreEvents = () => {
    if (unsubStore) {
      unsubStore();
      unsubStore = null;
    }
    unsubStore = store.on((ev) => {
      if (ev.type === 'detent_changed' || ev.type === 'device_mounted') {
        idleUnoperatedSec = 0;
        deviceRigs.setIdleGuideActive(false);
        if (ev.type === 'detent_changed') {
          audio.playRatchetClick(1);
        }
        syncVisualsFromStore(true);
        drone.clearScanCone();
        persistProgress(false);
        if (currentChamberId === 'OPT-06') {
          const qSt = store.getState().solveResult.fieldPayload.quartzStatus?.['QUARTZ-01'];
          if (qSt?.leaked) {
            hud.showTelemetry(
              `⚠ 石英斜面入射角 θ_i=${(qSt.internalAngleDeg ?? 38.5).toFixed(1)}° < 40.49° 临界角：发生折射漏光，请增大斜面入射角！`,
              'TIR LEAK WARN',
              '#f87171',
              5000,
            );
          }
        }
        pushHudState();
      } else if (ev.type === 'pulse_fired') {
        deviceRigs.triggerPulseLeverAnim(ev.success);
        audio.playPulseIgnition(ev.success);
        syncVisualsFromStore(true);
        if (!ev.success) {
          const lr = store.getState().solveResult.fieldPayload.imaging?.lensRail;
          const reason = !lr?.bypassedAbsorber
            ? '前段光束仍被中央吸光柱阻断（需槽 1 凹透镜扩束）'
            : !lr.collimated
              ? '扩束光尚未准直（需槽 2 凸透镜准直）'
              : lr.imageType === 'virtual'
                ? 'u < F 处于虚像发散区，靶面无汇聚实像'
                : `焦点未对准或聚能倍率不足 (${lr.fluxDensityMultiplier.toFixed(1)}× < 2.0×)`;
          hud.showTelemetry(
            `⚡ Q7B 脉冲点火失锁回弹：${reason}（提前拉闸将扣除第 2 星）`,
            'Q7B MISFIRE',
            '#f87171',
            5600,
          );
        }
        pushHudState();
      } else if (ev.type === 'energized_step_up') {
        const clampedStep = Math.min(4, Math.max(1, ev.harmonicStep)) as 1 | 2 | 3 | 4;
        audio.playHarmonicResonance(clampedStep);
      } else if (ev.type === 'overload_triggered') {
        audio.playOverloadAlarm();
        void audio.playVoice('VO_OPT_HAZARD', true);
        syncVisualsFromStore(true);
        pushHudState();
      } else if (ev.type === 'overload_recovered') {
        syncVisualsFromStore(false);
        pushHudState();
      } else if (ev.type === 'timer_warn60') {
        void audio.playVoice('VO_TIMER_WARN60', false);
      } else if (ev.type === 'timer_crit15') {
        void audio.playVoice('VO_TIMER_CRIT15', true);
      } else if (ev.type === 'timer_vent') {
        if (ev.ventCount === 1) {
          void audio.playVoice('VO_TIMER_VENT', true);
        }
        pushHudState();
      } else if (ev.type === 'blackbox_unlocked') {
        persistProgress();
        audio.playBlackBoxUnlock();
        void audio.playVoice('VO_OPT_BLACKBOX', true);
        syncVisualsFromStore(true);
        const bbSpec = getHeliosBlackBox(currentChamberId);
        hud.showTelemetry(
          `${bbSpec?.dcCode ?? ev.blackBoxId}《${bbSpec?.title ?? '工程黑匣子'}》已永久解码归档（点击顶部 ◆ 徽标可查阅）`,
          'DATA CORE',
          '#38bdf8',
          6500,
        );
        pushHudState();
      } else if (ev.type === 'main_cleared') {
        persistProgress();
        climaxPlaying = true;
        climaxPulseProgress = 0;
        audio.playAirlockClear();
        skyLayer.setZenithBeamActive(true);
        syncVisualsFromStore(true);

        // OPT-01 首关接通专属高潮：唤醒休眠无人机 ARI-07 起飞旋转并播报首句语音 VO_OPT01_WAKE
        const isOpt01Wake = currentChamberId === 'OPT-01';
        let wakePromise: Promise<void> | null = null;
        if (isOpt01Wake) {
          drone.triggerWakeUp(cameraRig.camera.position);
          wakePromise = audio.playVoice('VO_OPT01_WAKE', true);
        }

        pushHudState();

        if (!lastClearModalShown) {
          lastClearModalShown = true;
          const activeIdAtClear = currentChamberId;
          clearModalTimer = window.setTimeout(() => {
            if (currentChamberId !== activeIdAtClear) return;
            const briefing = getHeliosBriefingCard(currentChamberId);
            const isOpt08Finale = currentChamberId === 'OPT-08' || !briefing;
            if (briefing) {
              if (wakePromise) {
                void wakePromise.then(() => {
                  if (modal.isOpen() && currentChamberId === activeIdAtClear) {
                    void audio.playVoice(briefing.voiceId, true);
                  }
                });
              } else {
                void audio.playVoice(briefing.voiceId, true);
              }
            } else if (isOpt08Finale) {
              void audio.playVoice('VO_TRANS1_01', true);
            }

            const s = store.getState();
            store.setPaused(true);
            const starCopy = buildStarEvaluationCopy(currentConfig, s);
            const nextRoute = findNextPlayableChamber(currentChamberId);
            const navItems = buildNavItems();
            const completedCount = navItems.filter((i) => i.cleared).length;
            const summary = chapterProgress.getSummary();
            const unlockedBbs = getUnlockedBlackBoxSet();

            modal.showClearBriefing(
              {
                chamberId: currentChamberId,
                stars: Math.max(1, s.stars) as 1 | 2 | 3,
                starLabels: starCopy.labels,
                starDescs: starCopy.descs,
                starEarned: starCopy.earned,
                zeroOverload: s.zeroOverload,
                withinWindow: !s.lostThreeStarWindow,
                elapsedSeconds:
                  currentConfig.softCrisisSeconds > 0
                    ? Math.round(currentConfig.softCrisisSeconds - s.timerRemainingSec)
                    : 0,
                stepsUsed: s.stepCount,
                mainErrorMm: s.solveResult.objectives.mainErrorMm,
                blackBoxUnlocked: isCurrentBlackBoxUnlocked(),
                blackBoxHint: starCopy.blackBoxHint,
                towerCompletedCount: completedCount,
                towerTotalCount: 8,
                totalChapterStars: summary.totalStars,
                maxChapterStars: summary.maxStars,
                unlockedBlackBoxCount: unlockedBbs.size,
                totalBlackBoxCount: 8,
                isChapterFinale: isOpt08Finale,
                hasPlayableNext: nextRoute.nextId !== null,
                nextActionLabel: nextRoute.label,
              },
              {
                onNextChamber: () => {
                  if (nextRoute.nextId) {
                    void loadChamber(nextRoute.nextId);
                  }
                },
                onOpenChapterNav: () => {
                  hud.openChapterDrawer(true);
                },
                onOpenArchive: () =>
                  modal.showArchiveCard(currentChamberId, getUnlockedArchiveChambers()),
                onStayExplore: () => modal.close(),
                onRetryThreeStar: () => {
                  modal.close();
                  resetActiveChamber();
                },
                onOpenBlackBox: () => openBlackBoxTerminal(),
                onTriggerChapterFinaleCutscene: () => {
                  modal.close();
                  const latestSummary = chapterProgress.getSummary();
                  debugApi.onChapterFinaleCutscene?.(latestSummary);
                  void runTransition1Cutscene();
                },
              },
            );
          }, isOpt01Wake ? 2200 : 1500);
        }
      }
    });
  };

  const resetActiveChamber = () => {
    if (clearModalTimer !== null) {
      window.clearTimeout(clearModalTimer);
      clearModalTimer = null;
    }
    lastClearModalShown = false;
    climaxPlaying = false;
    climaxPulseProgress = 0;
    idleUnoperatedSec = 0;
    hintTier = 0;
    hintCooldownSec = 0;
    skyLayer.setZenithBeamActive(false);
    deviceRigs.setIdleGuideActive(false);
    if (currentChamberId === 'OPT-01') {
      drone.setDormantMode(true, true);
    }
    store.resetChamber(true);
    syncVisualsFromStore(true);
    persistProgress(false);
    pushHudState();
  };

  const openAccountTerminalModal = () => {
    store.setPaused(true);
    accountModal.open(syncClient.getSnapshot());
  };

  const hud = new TheodoliteHud(appEl, {
    onExitMacro: () => exitMacro(),
    onStepAngle: (deltaDeg: number) => {
      const focusedId = cameraRig.getFocusedDeviceId();
      if (!focusedId) return;
      const steps = Math.round(deltaDeg / (prefs.q25.stepDeg || 5));
      stepRotatableDevice(focusedId, steps);
    },
    onToggleAr: () => toggleAr(),
    onRequestHint: () => triggerProgressiveHint(),
    onChangeQ25Mode: (mode) => {
      prefs.q25.mode = mode;
      dialController.setParams({ mode });
      saveLocalPreferences(prefs);
      pushHudState();
    },
    onChangeQ25Damping: (damping) => {
      prefs.q25.damping = damping;
      dialController.setParams({ damping });
      saveLocalPreferences(prefs);
      pushHudState();
    },
    onChangeQ25Sensitivity: (sensitivity) => {
      prefs.q25.sensitivity = sensitivity;
      dialController.setParams({ sensitivity });
      saveLocalPreferences(prefs);
      pushHudState();
    },
    onChangeQualityTier: (tier) => {
      prefs.qualityProfile = tier;
      qualityProfile = getQualityProfile(tier);
      pipeline.setQuality(qualityProfile);
      mieParticles.setQuality(qualityProfile);
      impactFx.setQuality(qualityProfile);
      reflectorPool.setQuality(qualityProfile);
      saveLocalPreferences(prefs);
      pushHudState();
    },
    onToggleMute: () => {
      prefs.muted = !prefs.muted;
      audio.setMuted(prefs.muted);
      saveLocalPreferences(prefs);
      pushHudState();
    },
    onOpenArchive: () => {
      store.setPaused(true);
      modal.showArchiveCard(currentChamberId, getUnlockedArchiveChambers());
    },
    onOpenBlackBox: () => openBlackBoxTerminal(),
    onReplayIntro: () => {
      audio.unlock();
      void runIntroCutsceneAndEnterOpt01();
    },
    onReplayTransition1: () => {
      audio.unlock();
      void runTransition1Cutscene();
    },
    onResetChamber: () => resetActiveChamber(),
    onSelectChamber: (chamberId) => {
      void loadChamber(chamberId);
    },
    onSpecialControlAction: (action, val) => handleSpecialControlAction(action, val),
    onSyncBadgeClick: () => {
      const snap = syncClient.getSnapshot();
      if (snap.status === 'conflict' && snap.conflict) {
        openConflictResolution(snap.conflict);
      } else {
        openAccountTerminalModal();
      }
    },
    onOpenAccountTerminal: () => openAccountTerminalModal(),
  });

  const origClose = modal.close.bind(modal);
  modal.close = () => {
    origClose();
    store.setPaused(false);
  };

  audio.onSubtitle((ev) => {
    hud.showSubtitle(ev);
  });

  const cutsceneDirector = new HeliosCutsceneDirector(
    appEl,
    mainScene,
    cameraRig,
    assetLoader,
    audio,
  );

  const memorialOverlay = new ChapterFinaleMemorialOverlay(appEl, {
    onOpenArchive: () => {
      store.setPaused(true);
      modal.showArchiveCard(currentChamberId, getUnlockedArchiveChambers());
    },
    onOpenBlackBox: () => openBlackBoxTerminal(),
    onReplayIntro: () => {
      audio.unlock();
      void runIntroCutsceneAndEnterOpt01();
    },
    onReplayTransition1: () => {
      audio.unlock();
      void runTransition1Cutscene();
    },
    onReturnChapterHub: () => {
      store.setPaused(false);
      hud.openChapterDrawer(true);
    },
  });

  const lockAndSyncFirstScreenBudget = (mode: string) => {
    const report = assetLoader.lockFirstScreenSnapshot(mode, true);
    appEl.dataset.budgetMode = report.mode;
    appEl.dataset.firstScreenBytes = String(report.firstScreenBytes);
    appEl.dataset.firstScreenMb = String(report.firstScreenMB);
    appEl.dataset.within10Mb = String(report.within10MbBudget);
    appEl.dataset.loadedFiles = report.loadedFiles.join(',');
    return report;
  };

  const titleOverlay = new TitleLaunchOverlay(appEl, {
    onUserUnlockAudio: () => {
      audio.unlock();
    },
    onStartIntroAndOpt01: () => {
      void runIntroCutsceneAndEnterOpt01(true);
    },
    onContinueSavedChamber: (savedChamberId) => {
      void (async () => {
        bootOverlay.classList.remove('hidden');
        setBootProgress(78, `正在载入光学实验舱 ${savedChamberId}...`);
        await ensureDroneReady();
        await loadChamber(savedChamberId, { isInitialBoot: true, deferBlackBoxModel: true });
        lockAndSyncFirstScreenBudget(`continue_chamber:${savedChamberId}`);
        hud.setCutsceneMode(false);
        bootOverlay.classList.add('hidden');
        void deviceRigs.mountDeferredBlackBox(assetLoader);
        scheduleNextChamberIdlePrefetch(savedChamberId);
      })();
    },
    onReplayTransition1: () => {
      void (async () => {
        if (!chamberMounted) {
          await ensureDroneReady();
          await loadChamber('OPT-08', { isInitialBoot: false, deferBlackBoxModel: false });
        }
        await runTransition1Cutscene();
      })();
    },
    onOpenAccountTerminal: () => {
      accountModal.open(syncClient.getSnapshot());
    },
  });

  function refreshTitleOverlay(firstScreenMB?: number): void {
    const saved = syncClient.getCurrentProgress();
    const summary = chapterProgress.getSummary();
    let targetId = 'OPT-01';
    if (saved?.currentChamber && HELIOS_PLAYABLE_IDS.has(saved.currentChamber)) {
      targetId = saved.currentChamber;
    } else {
      for (const id of HELIOS_PLAYABLE_ORDER) {
        if (!chapterProgress.getChamberRecord(id)?.cleared) {
          targetId = id;
          break;
        }
      }
    }
    const hasSavedProgress = Boolean(
      summary.completed > 0 ||
        summary.blackBoxes.length > 0 ||
        (saved?.currentChamber && saved.currentChamber !== 'OPT-01') ||
        (saved?.activeSnapshot &&
          summarizeSnapshotControls(saved.activeSnapshot) !==
            summarizeSnapshotControls(
              (getHeliosChamberEntry(targetId) ?? HELIOS_CHAMBERS[0]).createInitialSnapshot(),
            )),
    );
    const savedEntry = getHeliosChamberEntry(targetId);
    const syncSnap = syncClient.getSnapshot();
    const accountMask =
      syncSnap.session?.maskedIdentifier ?? syncSnap.authExpiredSession?.maskedIdentifier ?? null;
    const syncStatusText =
      syncSnap.status === 'synced'
        ? '云端已同步 ✓'
        : syncSnap.status === 'syncing'
          ? '同步中...'
          : syncSnap.status === 'offline_queued'
            ? `离线暂存 (${syncSnap.pendingCount})`
            : syncSnap.status === 'auth_expired'
              ? '会话过期 · 点击续传'
              : syncSnap.status === 'conflict'
                ? '冲突待裁决'
                : '本机存档';

    titleOverlay.show({
      hasSavedProgress,
      savedChamberId: targetId,
      savedChamberTitle: savedEntry?.config.title ?? '晨昏定日台',
      completedCount: summary.completed,
      totalStars: summary.totalStars,
      blackBoxCount: summary.blackBoxes.length,
      opt08Cleared: Boolean(summary.chambers['OPT-08']?.cleared),
      firstScreenMB,
      accountMask,
      syncStatusText,
    });
  }

  const isOverlayBlockingInput = (): boolean =>
    cutsceneDirector.isPlaying() ||
    titleOverlay.isOpen() ||
    memorialOverlay.isOpen() ||
    accountModal.isOpen() ||
    conflictDialog.isOpen();

  const dialController = new DialController(canvas, cameraRig, deviceRigs, prefs.q25, {
    onSelectMirror: (mirrorId) => {
      if (isOverlayBlockingInput()) return;
      focusMirror(mirrorId);
    },
    onExitMacro: () => {
      if (isOverlayBlockingInput()) return;
      exitMacro();
    },
    onStepAngle: (mirrorId, deltaSteps) => {
      if (isOverlayBlockingInput()) return;
      stepRotatableDevice(mirrorId, deltaSteps);
    },
    onUserGesture: () => {
      audio.unlock();
      if (!cutsceneDirector.isPlaying()) {
        cameraRig.cancelTransition();
      }
    },
    onPartInteractionChange: (partState) => {
      if (isOverlayBlockingInput()) return;
      deviceRigs.setHoverState(partState.mirrorId, partState.part, partState.dragging);
      activeManipAction = partState.effectiveAction;
      activeManipDragging = partState.dragging;
      pushHudState();
    },
    onCustomAction: (action, val) => {
      if (isOverlayBlockingInput()) return;
      handleSpecialControlAction(action, val);
    },
    onDragPinholeScreenX: (worldX) => {
      if (isOverlayBlockingInput() || !currentConfig.pinholeRig) return;
      const rig = currentConfig.pinholeRig;
      const rawV = worldX - rig.pinholeX;
      const idx = Math.max(
        0,
        Math.min(rig.vDetentCount - 1, Math.round((rawV - rig.vMinMeters) / rig.vStepMeters)),
      );
      store.setControlDetent(rig.screenControlId, idx);
    },
    onDragLensRailX: (kind, worldX) => {
      if (isOverlayBlockingInput() || !currentConfig.lensRail) return;
      const rail = currentConfig.lensRail;
      const distFromObj = worldX - rail.objectReticleX;
      if (kind === 'lens_focus_u') {
        const idx = Math.max(
          0,
          Math.min(rail.uDetentCount - 1, Math.round((distFromObj - rail.uMinMeters) / rail.uStepMeters)),
        );
        store.setControlDetent(rail.focusLensControlId, idx);
      } else {
        const idx = Math.max(
          0,
          Math.min(rail.dDetentCount - 1, Math.round((distFromObj - rail.dMinMeters) / rail.dStepMeters)),
        );
        store.setControlDetent(rail.targetScreenControlId, idx);
      }
    },
  });

  function setIndoorSceneVisible(chamberVisible: boolean, laserAndGuideVisible = chamberVisible): void {
    chamberLayer.group.visible = chamberVisible;
    deviceRigs.group.visible = chamberVisible;
    reflectorPool.group.visible = chamberVisible;
    drone.group.visible = chamberVisible;
    drone.cradleGroup.visible = chamberVisible && currentChamberId === 'OPT-01' && !store.cleared;
    laserSystem.group.visible = laserAndGuideVisible;
    mieParticles.group.visible = laserAndGuideVisible;
    impactFx.group.visible = laserAndGuideVisible;
    deviceRigs.setIdleGuideActive(chamberVisible && laserAndGuideVisible && currentChamberId === 'OPT-01');
  }

  function scheduleNextChamberIdlePrefetch(activeId: string): void {
    const idx = HELIOS_PLAYABLE_ORDER.indexOf(activeId as (typeof HELIOS_PLAYABLE_ORDER)[number]);
    const nextId = idx >= 0 && idx + 1 < HELIOS_PLAYABLE_ORDER.length ? HELIOS_PLAYABLE_ORDER[idx + 1] : null;
    const nextEntry = nextId ? getHeliosChamberEntry(nextId) : null;
    const nextReq = nextEntry ? getRequiredAssetsForChamber(nextEntry.config).models : [];
    const prefetchQueue = [
      'L5_hunyuan_datacore_blackbox.glb',
      'L1_helios_fusion_tower.glb',
      ...nextReq,
    ];
    assetLoader.scheduleIdlePrefetch(prefetchQueue, 1500);
    window.setTimeout(() => {
      void skyLayer.ensureDistantTower(assetLoader);
    }, 1800);
  }

  /**
   * 阶段 A：50.0s 实时三维开篇动画《火种紧急协议》 + 后台静默预取 OPT-01 + 零跳变交接
   */
  async function runIntroCutsceneAndEnterOpt01(recordFirstScreenBudget = false): Promise<void> {
    if (modal.isOpen()) modal.close();
    if (memorialOverlay.isOpen()) memorialOverlay.hide();
    if (titleOverlay.isOpen()) titleOverlay.hide();

    store.setPaused(true);
    hud.setCutsceneMode(true);
    audio.stopVoice(120);
    audio.setLaserHum(false, 0);

    // 优先仅加载开篇双巨构（使开篇首屏启动包体保持在 ~4.3 MB << 10.0 MB 红线）
    await Promise.all([
      assetLoader.loadModel('L1_hunyuan_iss_morning_star.glb'),
      assetLoader.loadModel('L1_helios_fusion_tower.glb'),
    ]);
    if (recordFirstScreenBudget) {
      lockAndSyncFirstScreenBudget('intro_cutscene_start');
    }

    let opt01LoadTask: Promise<void> | null = null;
    const ensureOpt01Ready = () => {
      if (!opt01LoadTask) {
        opt01LoadTask = (async () => {
          await ensureDroneReady();
          await loadChamber('OPT-01', {
            isInitialBoot: false,
            deferBlackBoxModel: false,
            skipOpeningGlide: true,
            suppressMidwayVoice: true,
          });
          // 开篇首次进入 OPT-01 强制展现休眠态 ARI-07 待唤醒体验
          drone.setDormantMode(true, true);
        })();
      }
      return opt01LoadTask;
    };

    skyLayer.setDistantTowerVisible(false);
    await cutsceneDirector.playIntro({
      reduceMotion: prefs.reduceMotion,
      ensureOpt01Ready,
      onSetIndoorVisible: (chVis, laserVis) => {
        setIndoorSceneVisible(chVis, laserVis);
      },
      onTriggerArEyepieceBoot: () => {
        audio.playArToggle(true);
      },
    });

    skyLayer.setDistantTowerVisible(true);
    setIndoorSceneVisible(true, true);
    deviceRigs.setIdleGuideActive(false);
    hud.setCutsceneMode(false);
    store.setPaused(false);
    syncVisualsFromStore(false);
    pushHudState();
    scheduleNextChamberIdlePrefetch('OPT-01');
  }

  /**
   * 42.5s 实时三维转场动画①《八束归一 · 破云启航》 + 完结纪念与声学港预告终端
   */
  async function runTransition1Cutscene(): Promise<void> {
    if (modal.isOpen()) modal.close();
    if (memorialOverlay.isOpen()) memorialOverlay.hide();
    if (titleOverlay.isOpen()) titleOverlay.hide();

    await ensureDroneReady();
    store.setPaused(true);
    hud.setCutsceneMode(true);
    audio.stopVoice(120);
    audio.setLaserHum(false, 0);
    skyLayer.setDistantTowerVisible(false);

    await cutsceneDirector.playTransition1({
      reduceMotion: prefs.reduceMotion,
      onSetIndoorVisible: (chVis) => {
        setIndoorSceneVisible(chVis, chVis);
      },
    });

    skyLayer.setDistantTowerVisible(true);
    setIndoorSceneVisible(true, true);
    hud.setCutsceneMode(false);
    syncVisualsFromStore(false);
    pushHudState();

    const summary = chapterProgress.getSummary();
    const unlockedBbs = getUnlockedBlackBoxSet();
    memorialOverlay.show({
      completedCount: Math.max(summary.completed, store.cleared && currentChamberId === 'OPT-08' ? 8 : summary.completed),
      totalCount: 8,
      totalStars: summary.totalStars,
      maxStars: summary.maxStars,
      blackBoxCount: unlockedBbs.size,
      totalBlackBoxes: 8,
    });
  }

  /**
   * 零泄漏多关动态切换生命周期（120ms 音频淡出 + 旧舱几何/材质完整释放 + 新舱按需装配 + 空闲预取）
   */
  async function loadChamber(
    targetId: string,
    opts: {
      isInitialBoot?: boolean;
      deferBlackBoxModel?: boolean;
      skipOpeningGlide?: boolean;
      suppressMidwayVoice?: boolean;
      restoreSnapshot?: ChamberInputSnapshot | null;
      suppressPersist?: boolean;
    } = {},
  ): Promise<void> {
    const normalized = targetId.toUpperCase().trim();
    if (switchingChamber) return;
    if (!HELIOS_PLAYABLE_IDS.has(normalized)) return;
    const entry = getHeliosChamberEntry(normalized);
    if (!entry) return;

    const prevChamberId = chamberMounted ? currentChamberId : null;
    switchingChamber = true;
    try {
      await ensureDroneReady();
      if (clearModalTimer !== null) {
        window.clearTimeout(clearModalTimer);
        clearModalTimer = null;
      }
      if (modal.isOpen()) {
        modal.close();
      }

      // 1. 停止当前语音并执行 120ms 线性淡出，重置微距回全景默认机位
      if (!cutsceneDirector.isPlaying()) {
        audio.stopVoice(120);
      }
      audio.setLaserHum(false, 0);
      if (cameraRig.getMode() === 'macro') {
        cameraRig.exitMacroFocus();
      }
      if (!cutsceneDirector.isPlaying()) {
        cameraRig.cancelTransition();
      }

      // 2. 释放上一舱专属 L2/L3 动态资源（保留 V2AssetLoader GLTF 原型与 PMREM 缓存）
      if (unsubStore) {
        unsubStore();
        unsubStore = null;
      }
      mainScene.remove(chamberLayer.group);
      mainScene.remove(deviceRigs.group);
      mainScene.remove(reflectorPool.group);
      chamberLayer.dispose();
      deviceRigs.dispose();
      reflectorPool.dispose();

      // 3. 装配目标实验舱（待 GLB 资产全部就绪后再原子切换 currentChamberId 与 store，杜绝半挂载竞态）
      const nextConfig = entry.config;
      const nextChamberLayer = new ModularChamberLayer();
      const nextReflectorPool = new MirrorReflectorPool(qualityProfile);
      const nextDeviceRigs = new DeviceRigManager();

      const savedPayload = syncClient.getCurrentProgress();
      const candidateSnapshot =
        opts.restoreSnapshot !== undefined
          ? opts.restoreSnapshot
          : savedPayload?.activeSnapshot?.chamberId === entry.chamberId
            ? savedPayload.activeSnapshot
            : null;
      const hydratedInitialSnapshot = restoreChamberSnapshot(
        entry.createInitialSnapshot(),
        candidateSnapshot,
      );
      const nextStore = new ChamberStore(nextConfig, hydratedInitialSnapshot);

      for (const bb of chapterProgress.getUnlockedBlackBoxes()) {
        if (bb === nextConfig.blackBoxId) {
          nextStore.blackBoxesActivated.add(bb);
        }
      }

      await Promise.all([
        nextChamberLayer.init(assetLoader, nextConfig),
        nextDeviceRigs.init(assetLoader, nextConfig, nextReflectorPool, {
          deferBlackBoxModel: Boolean(opts.deferBlackBoxModel),
        }),
      ]);

      currentChamberId = entry.chamberId;
      currentConfig = nextConfig;
      modal.setCurrentChamberId(currentChamberId);
      chamberLayer = nextChamberLayer;
      reflectorPool = nextReflectorPool;
      deviceRigs = nextDeviceRigs;
      store = nextStore;

      mainScene.add(chamberLayer.group);
      mainScene.add(reflectorPool.group);
      mainScene.add(deviceRigs.group);
      chamberMounted = true;

      dialController.setDeviceRigs(deviceRigs);

      // 4. 相机与无人机状态复位
      if (!cutsceneDirector.isPlaying()) {
        cameraRig.setChamberConstraintMode(
          currentChamberId === 'OPT-04' ? 'mirror_wall_front' : 'standard',
        );
      }
      const alreadyCleared = Boolean(chapterProgress.getChamberRecord(currentChamberId)?.cleared);
      if (currentChamberId === 'OPT-01' && !alreadyCleared) {
        drone.setDormantMode(true, true);
      } else {
        drone.setDormantMode(false, true);
      }

      climaxPlaying = false;
      climaxPulseProgress = 0;
      lastClearModalShown = false;
      idleUnoperatedSec = 0;
      hintTier = 0;
      hintCooldownSec = 0;
      activeManipAction = null;
      activeManipDragging = false;
      skyLayer.setZenithBeamActive(false);

      bindStoreEvents();
      syncVisualsFromStore(false);
      pushHudState();
      if (!opts.suppressPersist) {
        persistProgress(true);
      }

      // 同步浏览器标题与 URL 参数
      document.title = `星域解码 V2.0 · ${currentConfig.code} ${currentConfig.title}`;
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('level', currentChamberId);
      window.history.replaceState({}, '', nextUrl.toString());

      if (
        opts.isInitialBoot &&
        !opts.skipOpeningGlide &&
        !prefs.reduceMotion &&
        currentChamberId !== 'OPT-04' &&
        !cutsceneDirector.isPlaying()
      ) {
        chamberLayer.setSkylightOpen(0.0);
        cameraRig.playOpeningGlide();
        window.setTimeout(() => chamberLayer.setSkylightOpen(0.32), 650);
      } else {
        chamberLayer.setSkylightOpen(0.32);
      }

      if (!opts.deferBlackBoxModel) {
        scheduleNextChamberIdlePrefetch(currentChamberId);
      }

      // 第 25 条成品音频 VO_CMD_ENCOURAGE_01：完成第 4 关 OPT-04 并网过半进入 OPT-05 首秒林岚无线电鼓舞
      if (
        !opts.suppressMidwayVoice &&
        !midwayEncouragePlayed &&
        currentChamberId === 'OPT-05' &&
        (prevChamberId === 'OPT-04' || chapterProgress.getGridProgress().completed >= 4)
      ) {
        midwayEncouragePlayed = true;
        window.setTimeout(() => {
          if (currentChamberId === 'OPT-05' && !cutsceneDirector.isPlaying() && !modal.isOpen()) {
            void audio.playVoice('VO_CMD_ENCOURAGE_01', false);
          }
        }, 900);
      }
    } finally {
      switchingChamber = false;
      if (pendingReloadAfterSwitch) {
        const nextTask = pendingReloadAfterSwitch;
        pendingReloadAfterSwitch = null;
        nextTask();
      }
    }
  }

  // 快捷键 Tab / Space 切换 AR 解码目镜（过场动画或标题终端激活时让位给跳过快捷键）
  window.addEventListener('keydown', (ev) => {
    if (isOverlayBlockingInput() || modal.isOpen()) return;
    if (ev.key === 'Tab' || ev.key === ' ') {
      ev.preventDefault();
      audio.unlock();
      toggleAr();
    }
  });

  // 6. 暴露 V2 多关验收、动画控制与首屏包体预算审计契约（保留 __STARFIELD_M1__ 兼容别名）
  const debugApi: StarfieldV2DebugApi = {
    loadChamber: (chamberId: string) => loadChamber(chamberId, { isInitialBoot: false }),
    getCurrentChamberId: () => currentChamberId,
    getState: () => store.getState(),
    setMirrorAngle: (id, deg) => store.setMirrorAngleDeg(id, deg),
    setControlDetent: (deviceId, detentIndex) => store.setControlDetent(deviceId, detentIndex),
    mountDevice: (deviceId, socketId) => store.mountDeviceToSocket(deviceId, socketId),
    triggerPulse: () => store.triggerPulse(),
    getChapterProgress: () => chapterProgress.getSummary(),
    getAssetBudgetReport: () => assetLoader.getAssetBudgetReport(),
    playIntroCutscene: () => runIntroCutsceneAndEnterOpt01(false),
    playTransition1Cutscene: () => runTransition1Cutscene(),
    skipCutscene: () => cutsceneDirector.skip(),
    isCutscenePlaying: () => cutsceneDirector.isPlaying(),
    focusMirror,
    exitMacro,
    setArEnabled: (en) => toggleAr(en),
    setQ25Mode: (mode) => {
      prefs.q25.mode = mode;
      dialController.setParams({ mode });
      pushHudState();
    },
    triggerHint: triggerProgressiveHint,
    openArchive: () => {
      store.setPaused(true);
      modal.showArchiveCard(currentChamberId, getUnlockedArchiveChambers());
    },
    openBlackBox: () => openBlackBoxTerminal(),
    openAccountTerminal: () => openAccountTerminalModal(),
    getSyncSnapshot: () => syncClient.getSnapshot(),
    flushCloudSync: () => syncClient.flushPendingQueue(),
    resetChamber: () => resetActiveChamber(),
  };
  window.__STARFIELD_V2__ = debugApi;
  window.__STARFIELD_M1__ = debugApi;

  window.addEventListener('resize', () => {
    cameraRig.resize(window.innerWidth / window.innerHeight);
    pipeline.resize(window.innerWidth, window.innerHeight);
  });

  // 7. 启动主渲染循环（支持标题屏云海背景、实时 3D 过场导演与局内光学交互无缝同帧运行）
  let lastTime = performance.now();
  let hudAccum = 0;

  const animate = (now: number) => {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const elapsed = now * 0.001;

    if (cutsceneDirector.isPlaying()) {
      cutsceneDirector.update(dt);
    } else if (titleOverlay.isOpen()) {
      // 标题终端背景：缓慢巡航俯瞰平流层云海与远景赫利俄斯主塔
      cameraRig.camera.position.set(Math.sin(elapsed * 0.12) * 8.5, 4.5, 12.0);
      cameraRig.camera.lookAt(0, 1.5, -54);
    } else {
      if (chamberMounted && !switchingChamber) {
        store.tick(dt);

        // OPT-01 开局 6s 未操作零文字游标环呼吸引导
        if (currentChamberId === 'OPT-01' && store.stepCount === 0 && !store.cleared) {
          idleUnoperatedSec += dt;
          if (idleUnoperatedSec >= 6.0) {
            deviceRigs.setIdleGuideActive(true);
          }
        }
      }
      cameraRig.update(dt);
    }

    if (hintCooldownSec > 0) {
      hintCooldownSec = Math.max(0, hintCooldownSec - dt);
    }

    if (climaxPlaying) {
      climaxPulseProgress = Math.min(1.0, climaxPulseProgress + dt * 0.85);
    }

    skyLayer.update(dt, elapsed);
    if (chamberMounted) {
      chamberLayer.update(
        dt,
        cameraRig.camera,
        cameraRig.getFocusPoint(),
        cameraRig.getMode() === 'macro' && !cutsceneDirector.isPlaying(),
      );
      deviceRigs.update(dt, elapsed, prefs.q25.damping);
    }
    if (droneInitialized) {
      drone.update(dt, elapsed);
    }
    laserSystem.update(dt, elapsed, climaxPlaying ? climaxPulseProgress : 0);
    mieParticles.update(dt, elapsed, renderer.getPixelRatio());
    impactFx.update(dt, elapsed);
    arLayer.update(dt);

    pipeline.render(
      mainScene,
      cameraRig.camera,
      arLayer.isEnabled() && !cutsceneDirector.isPlaying() ? arLayer.scene : undefined,
    );

    if (chamberMounted && !cutsceneDirector.isPlaying() && !titleOverlay.isOpen()) {
      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        pushHudState();
      }
    }
  };

  requestAnimationFrame(animate);

  // 8. 分支启动：?level=OPT-0X 直入单舱 (Stage B ≤ 10MB) vs 默认展示深空经纬仪标题启动终端 (Stage A ≤ 10MB)
  if (startupCfg.directMode) {
    setBootProgress(85, `按需装配目标光学实验舱 ${startupCfg.targetChamberId}...`);
    await loadChamber(startupCfg.targetChamberId, {
      isInitialBoot: true,
      deferBlackBoxModel: true,
    });
    lockAndSyncFirstScreenBudget(`direct_chamber:${startupCfg.targetChamberId}`);
    hud.setCutsceneMode(false);
    setBootProgress(100, '赫利俄斯光子阵列就绪');
    bootOverlay.classList.add('hidden');

    // 首帧可交互后再后台静默补挂黑匣子基座与下一舱预取
    void deviceRigs.mountDeferredBlackBox(assetLoader);
    scheduleNextChamberIdlePrefetch(startupCfg.targetChamberId);
  } else {
    drone.group.visible = false;
    drone.cradleGroup.visible = false;
    hud.setCutsceneMode(true);
    const titleBudget = lockAndSyncFirstScreenBudget('title_launch_ready');
    setBootProgress(100, '深空经纬仪启动终端就绪');
    bootOverlay.classList.add('hidden');

    refreshTitleOverlay(titleBudget.firstScreenMB);
  }

  // 若本机已携带有效家庭登录会话，后台静默刷新/冲刷离线待同步队列
  if (syncClient.getSnapshot().session) {
    void syncClient.pullCloudProgress();
  }
}

void bootstrapV2();

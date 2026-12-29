import * as THREE from 'three';
import type { SciFiAudioEngine } from '../audio/scifi-audio-engine';
import type { DualCameraRig } from '../interaction/dual-camera-rig';
import type { V2AssetLoader } from '../render/assets/asset-loader';

export type CutsceneId = 'intro' | 'transition1';
export type CutsceneFinishReason = 'completed' | 'skipped';

export interface IntroCutsceneHooks {
  reduceMotion: boolean;
  ensureOpt01Ready: () => Promise<void>;
  onSetIndoorVisible: (chamberVisible: boolean, laserAndGuideVisible: boolean) => void;
  onTriggerArEyepieceBoot: () => void;
}

export interface Transition1CutsceneHooks {
  reduceMotion: boolean;
  onSetIndoorVisible: (chamberVisible: boolean) => void;
}

interface ScheduledCue {
  timeSec: number;
  fired: boolean;
  run: () => void;
}

const CUTSCENE_STYLE_ID = 'sf-cutscene-director-styles';

function ensureCutsceneStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(CUTSCENE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = CUTSCENE_STYLE_ID;
  style.textContent = `
.sf-cutscene-chrome {
  position: fixed;
  inset: 0;
  z-index: 70;
  pointer-events: none;
  display: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.sf-cutscene-chrome.active {
  display: block;
}

.sf-letterbox-top,
.sf-letterbox-bot {
  position: absolute;
  left: 0;
  right: 0;
  height: 44px;
  background: linear-gradient(180deg, rgba(4, 8, 15, 0.92), rgba(4, 8, 15, 0.72));
  border-color: rgba(212, 162, 89, 0.28);
}

.sf-letterbox-top {
  top: 0;
  border-bottom: 1px solid rgba(212, 162, 89, 0.26);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
}

.sf-letterbox-bot {
  bottom: 0;
  border-top: 1px solid rgba(212, 162, 89, 0.24);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  font-size: 11px;
  color: #64748b;
}

.sf-cutscene-shot-tag {
  font-size: 11px;
  letter-spacing: 0.12em;
  color: #7dd3fc;
  font-weight: 700;
}

.sf-cutscene-skip-btn {
  pointer-events: auto;
  opacity: 0;
  transform: translateY(-4px);
  transition: opacity 0.22s ease, transform 0.22s ease, background 0.15s ease;
  padding: 5px 13px;
  border-radius: 999px;
  border: 1px solid rgba(212, 162, 89, 0.65);
  background: rgba(15, 23, 42, 0.85);
  color: #fef3c7;
  font-family: inherit;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  cursor: pointer;
}

.sf-cutscene-skip-btn.visible {
  opacity: 1;
  transform: translateY(0);
}

.sf-cutscene-skip-btn:hover {
  border-color: #38bdf8;
  background: rgba(14, 116, 144, 0.45);
  color: #f0f9ff;
}

.sf-cutscene-ar-scanwave {
  position: absolute;
  left: 0;
  right: 0;
  height: 120px;
  bottom: -130px;
  background: linear-gradient(180deg, rgba(56, 189, 248, 0.0) 0%, rgba(56, 189, 248, 0.32) 85%, rgba(125, 211, 252, 0.85) 100%);
  box-shadow: 0 2px 24px rgba(56, 189, 248, 0.55);
  opacity: 0;
  pointer-events: none;
}

.sf-cutscene-ar-scanwave.sweeping {
  animation: sf-ar-boot-sweep 1.15s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

@keyframes sf-ar-boot-sweep {
  0% { bottom: -100px; opacity: 0.95; }
  85% { opacity: 0.85; }
  100% { bottom: 105%; opacity: 0; }
}
`;
  document.head.appendChild(style);
}

function smootherstep(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function evalCubicBezierVec3(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  out
    .copy(p0)
    .multiplyScalar(uuu)
    .addScaledVector(p1, 3 * uu * t)
    .addScaledVector(p2, 3 * u * tt)
    .addScaledVector(p3, ttt);
  return out;
}

/**
 * 实时 Three.js 过场动画导演系统（Sprint M2-4）
 * - 开篇动画《火种紧急协议》：精确 50.0s，5 条 MP3 零重叠零截断，末 2.0s 三次贝塞尔零跳变交接 OPT-01 全景机位
 * - 转场动画①《八束归一 · 破云启航》：精确 42.5s，5 条 MP3 零重叠，演绎八光汇塔、风暴峡谷声学港与消声气闸静谧收束
 */
export class HeliosCutsceneDirector {
  private readonly scene: THREE.Scene;
  private readonly cameraRig: DualCameraRig;
  private readonly assetLoader: V2AssetLoader;
  private readonly audio: SciFiAudioEngine;

  private readonly chromeEl: HTMLDivElement;
  private readonly shotTagEl: HTMLElement;
  private readonly timerTagEl: HTMLElement;
  private readonly skipBtnEl: HTMLButtonElement;
  private readonly scanWaveEl: HTMLElement;
  private readonly boundKeydown: (ev: KeyboardEvent) => void;

  private activeId: CutsceneId | null = null;
  private elapsedSec = 0;
  private durationSec = 50.0;
  private skipAllowed = false;
  private pausedWaitingAsset = false;
  private cues: ScheduledCue[] = [];
  private finishResolver: ((reason: CutsceneFinishReason) => void) | null = null;
  private onFrameUpdate: ((t: number, dt: number) => void) | null = null;
  private onTeardown: ((reason: CutsceneFinishReason) => Promise<void> | void) | null = null;

  private readonly cutsceneGroup = new THREE.Group();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    scene: THREE.Scene,
    cameraRig: DualCameraRig,
    assetLoader: V2AssetLoader,
    audio: SciFiAudioEngine,
  ) {
    ensureCutsceneStyles();
    this.scene = scene;
    this.cameraRig = cameraRig;
    this.assetLoader = assetLoader;
    this.audio = audio;
    this.cutsceneGroup.name = 'M24_REALTIME_CUTSCENE_STAGE';

    this.chromeEl = document.createElement('div');
    this.chromeEl.className = 'sf-cutscene-chrome';
    this.chromeEl.dataset.el = 'cutscene-chrome';
    this.chromeEl.innerHTML = `
      <div class="sf-cutscene-ar-scanwave" data-el="cutscene-ar-scanwave"></div>
      <div class="sf-letterbox-top">
        <span class="sf-cutscene-shot-tag" data-el="cutscene-shot-tag">HELIOS SEQUENCE</span>
        <button type="button" class="sf-cutscene-skip-btn" data-el="cutscene-skip-btn">跳过动画 &gt;&gt; (ESC / SPACE)</button>
      </div>
      <div class="sf-letterbox-bot">
        <span>REAL-TIME THREE.JS PIPELINE // Q21 VOLUMETRIC OPTICS</span>
        <span data-el="cutscene-timer-tag">00.0s / 50.0s</span>
      </div>
    `;
    container.appendChild(this.chromeEl);

    this.shotTagEl = this.chromeEl.querySelector<HTMLElement>('[data-el="cutscene-shot-tag"]')!;
    this.timerTagEl = this.chromeEl.querySelector<HTMLElement>('[data-el="cutscene-timer-tag"]')!;
    this.skipBtnEl = this.chromeEl.querySelector<HTMLButtonElement>('[data-el="cutscene-skip-btn"]')!;
    this.scanWaveEl = this.chromeEl.querySelector<HTMLElement>('[data-el="cutscene-ar-scanwave"]')!;

    this.skipBtnEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.skipAllowed) {
        void this.finish('skipped');
      }
    });

    this.boundKeydown = (ev: KeyboardEvent) => {
      if (!this.activeId || !this.skipAllowed) return;
      if (ev.key === 'Escape' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        void this.finish('skipped');
      }
    };
    window.addEventListener('keydown', this.boundKeydown, true);
  }

  public isPlaying(): boolean {
    return this.activeId !== null;
  }

  public getActiveCutsceneId(): CutsceneId | null {
    return this.activeId;
  }

  public getElapsedSec(): number {
    return this.elapsedSec;
  }

  public skip(): void {
    if (this.activeId) {
      void this.finish('skipped');
    }
  }

  /**
   * 播放 50.0s 实时三维开篇动画《火种紧急协议》
   */
  public async playIntro(hooks: IntroCutsceneHooks): Promise<CutsceneFinishReason> {
    if (this.activeId) {
      await this.finish('skipped');
    }

    // 阶段 A 首屏核心双巨构（仅 1.29MB + 1.31MB）
    const [shipGltf, towerGltf] = await Promise.all([
      this.assetLoader.loadModel('L1_hunyuan_iss_morning_star.glb'),
      this.assetLoader.loadModel('L1_helios_fusion_tower.glb'),
    ]);

    this.clearCutsceneStage();
    this.scene.add(this.cutsceneGroup);

    this.activeId = 'intro';
    this.elapsedSec = 0;
    this.durationSec = 50.0;
    this.skipAllowed = false;
    this.pausedWaitingAsset = false;
    this.skipBtnEl.classList.remove('visible');
    this.scanWaveEl.classList.remove('sweeping');
    this.chromeEl.classList.add('active');

    this.cameraRig.cancelTransition();
    this.cameraRig.setOrbitEnabled(false);
    hooks.onSetIndoorVisible(false, false);

    // 后台并行预取并装配 OPT-01 暗室与仪器（在 Shot-01/02 的 31.5s 窗口内静默完成）
    let opt01Ready = false;
    const opt01Promise = hooks.ensureOpt01Ready().then(() => {
      opt01Ready = true;
      // 若仍处于 Shot-01 / Shot-02，先保持室内隐藏以免遮挡高空云海镜头
      if (this.activeId === 'intro' && this.elapsedSec < 31.45) {
        hooks.onSetIndoorVisible(false, false);
      }
    });

    // ── Shot-01 (0.0–16.2s) 高轨“晨星号”母舰 + 行星大气弧线 + CME 耀斑 + <210km 轨道衰减曲线 ──
    const orbitalGroup = new THREE.Group();
    orbitalGroup.position.set(0, 145, -90);
    this.cutsceneGroup.add(orbitalGroup);

    // 深空星幕球壳（包裹高轨舞台，遮蔽下方明亮平流层天空盒以营造深空近地轨道反差）
    const spaceDome = new THREE.Mesh(
      new THREE.SphereGeometry(95, 28, 20),
      new THREE.MeshBasicMaterial({ color: 0x030712, side: THREE.BackSide }),
    );
    orbitalGroup.add(spaceDome);

    // 星空点阵
    const starPositions = new Float32Array(360 * 3);
    for (let i = 0; i < 360; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 82;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeom = new THREE.BufferGeometry();
    starGeom.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeom,
      new THREE.PointsMaterial({ color: 0xe2e8f0, size: 0.36, transparent: true, opacity: 0.85 }),
    );
    orbitalGroup.add(stars);

    // 苍穹五号行星弧线大气辉光
    const planetLimb = new THREE.Mesh(
      new THREE.SphereGeometry(56, 48, 32),
      new THREE.MeshStandardMaterial({
        color: 0x0c4a6e,
        emissive: new THREE.Color(0x0284c7),
        emissiveIntensity: 0.65,
        roughness: 0.55,
      }),
    );
    planetLimb.position.set(-8, -62, -16);
    orbitalGroup.add(planetLimb);

    const atmoHalo = new THREE.Mesh(
      new THREE.SphereGeometry(57.4, 48, 32),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    );
    atmoHalo.position.copy(planetLimb.position);
    orbitalGroup.add(atmoHalo);

    // 双星 CME 等离子日冕耀斑抛射弧
    const cmeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-42, 18, -46),
      new THREE.Vector3(-24, 29, -36),
      new THREE.Vector3(-6, 22, -24),
      new THREE.Vector3(6, 7, -10),
    ]);
    const cmeMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });
    const cmeArc = new THREE.Mesh(new THREE.TubeGeometry(cmeCurve, 44, 0.55, 12, false), cmeMat);
    orbitalGroup.add(cmeArc);

    const cmeSunLight = new THREE.PointLight(0xfb923c, 5.5, 120);
    cmeSunLight.position.set(-35, 22, -40);
    orbitalGroup.add(cmeSunLight);

    // 克隆绑定 L1_hunyuan_iss_morning_star.glb（GRAVITY_RING 自转 + HULL_MAIN 过载电弧 + THRUSTER_MAIN 尾焰）
    const shipRoot = shipGltf.scene.clone(true);
    shipRoot.rotation.y = THREE.MathUtils.degToRad(28);
    shipRoot.rotation.x = THREE.MathUtils.degToRad(7);
    const gravityRing = shipRoot.getObjectByName('GRAVITY_RING');
    const thrusterAnchor = shipRoot.getObjectByName('THRUSTER_MAIN');
    orbitalGroup.add(shipRoot);

    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
    });
    const shieldShell = new THREE.Mesh(new THREE.SphereGeometry(6.8, 18, 14), shieldMat);
    shieldShell.scale.set(0.75, 0.72, 1.25);
    shipRoot.add(shieldShell);

    const plumeMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
    });
    const plumeCone = new THREE.Mesh(new THREE.ConeGeometry(0.65, 3.2, 16, 1, true), plumeMat);
    plumeCone.rotation.x = -Math.PI / 2;
    if (thrusterAnchor) {
      plumeCone.position.copy(thrusterAnchor.position).add(new THREE.Vector3(0, 0, -1.5));
    } else {
      plumeCone.position.set(0, 0, -9.2);
    }
    shipRoot.add(plumeCone);

    // 红色全息轨道衰减弧线 (< 210 km)
    const decayCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-14, 4.2, -16),
      new THREE.Vector3(-4, 1.5, -4),
      new THREE.Vector3(4, -1.6, 7),
      new THREE.Vector3(11, -6.2, 16),
    ]);
    const decayMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    const decayTube = new THREE.Mesh(new THREE.TubeGeometry(decayCurve, 36, 0.075, 8, false), decayMat);
    orbitalGroup.add(decayTube);
    orbitalGroup.add(
      this.createHoloLabelSprite('⚠ ORBITAL ALTITUDE < 210 km // DECAYING', new THREE.Vector3(5.4, -2.1, 7.5), '#fca5a5', 4.6),
    );

    // ── Shot-02 (16.2–31.5s) 平流层穿云见暗淡休眠的赫利俄斯光子阵列巨构 ──
    const macroTowerGroup = new THREE.Group();
    macroTowerGroup.position.set(0, 20, -64);
    macroTowerGroup.visible = false;
    this.cutsceneGroup.add(macroTowerGroup);

    const dormantTower = towerGltf.scene.clone(true);
    dormantTower.scale.setScalar(1.12);
    dormantTower.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const m = o.material.clone();
        m.emissiveIntensity = 0.04;
        o.material = m;
      }
    });
    macroTowerGroup.add(dormantTower);

    // 极远景风暴峡谷声学塔与轨道天梯工业剪影
    const silhouetteMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.7,
      metalness: 0.5,
      transparent: true,
      opacity: 0.65,
    });
    const distantEchoSpire = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 5.5, 28, 8), silhouetteMat);
    distantEchoSpire.position.set(-58, -2, -72);
    const distantElevator = new THREE.Mesh(new THREE.BoxGeometry(1.1, 140, 1.1), silhouetteMat);
    distantElevator.position.set(74, 52, -95);
    macroTowerGroup.add(distantEchoSpire, distantElevator);

    // 5 条成品 MP3 严格按非重叠实测时长编排（总语音 45.40s < 50.0s）
    this.cues = [
      {
        timeSec: 0.4,
        fired: false,
        run: () => {
          this.audio.playCutsceneImpactArc();
          void this.audio.playVoice('VO_INTRO_01', true); // 9.12s -> 9.52s
        },
      },
      {
        timeSec: 10.0,
        fired: false,
        run: () => {
          this.audio.playCutsceneImpactArc();
          void this.audio.playVoice('VO_CREW_ALARM_01', true); // 5.99s -> 15.99s
        },
      },
      {
        timeSec: 16.2,
        fired: false,
        run: () => {
          orbitalGroup.visible = false;
          macroTowerGroup.visible = true;
          this.audio.playCutsceneCloudDive();
        },
      },
      {
        timeSec: 16.5,
        fired: false,
        run: () => {
          void this.audio.playVoice('VO_INTRO_02', true); // 14.74s -> 31.24s
        },
      },
      {
        timeSec: 31.5,
        fired: false,
        run: () => {
          macroTowerGroup.visible = false;
          hooks.onSetIndoorVisible(true, false);
          this.scanWaveEl.classList.remove('sweeping');
          void this.scanWaveEl.offsetWidth;
          this.scanWaveEl.classList.add('sweeping');
          hooks.onTriggerArEyepieceBoot();
        },
      },
      {
        timeSec: 31.7,
        fired: false,
        run: () => {
          void this.audio.playVoice('VO_INTRO_03', true); // 6.60s -> 38.30s
        },
      },
      {
        timeSec: 38.6,
        fired: false,
        run: () => {
          hooks.onSetIndoorVisible(true, true);
        },
      },
      {
        timeSec: 38.8,
        fired: false,
        run: () => {
          void this.audio.playVoice('VO_INTRO_04', true); // 8.95s -> 47.75s
        },
      },
    ];

    const finalPose = this.cameraRig.getDefaultEntryPose();
    const shot4PreEndPos = new THREE.Vector3(-6.4, 6.6, 5.4);
    const shot4PreEndTarget = new THREE.Vector3(-0.2, 1.28, 0.08);
    const bezCtrl1 = new THREE.Vector3(-7.6, 8.2, 5.9);
    const bezCtrl2 = finalPose.position.clone().add(new THREE.Vector3(0.4, 0.3, 0.2));

    this.onFrameUpdate = (t: number, dt: number) => {
      // 若抵达 31.45s 切入室内前 OPT-01 仍在最后装配，短暂挂起时钟等待装配完毕防空舱
      if (t >= 31.45 && !opt01Ready) {
        this.pausedWaitingAsset = true;
        return;
      }
      this.pausedWaitingAsset = false;

      if (t < 16.2) {
        // Shot-01: 深空危机与低轨衰减
        this.shotTagEl.textContent = '2194 · 苍穹五号近地轨道 (< 210 km) // SHOT-01 深空危机';
        const u = smootherstep(t / 16.2);
        if (gravityRing) {
          gravityRing.rotation.z += dt * 0.45;
        }
        shieldMat.opacity = 0.14 + 0.22 * Math.abs(Math.sin(t * 7.5));
        plumeMat.opacity = 0.55 + 0.35 * Math.sin(t * 19.0);
        decayMat.opacity = 0.55 + 0.4 * Math.sin(t * 5.2);

        this.tmpPos.set(
          THREE.MathUtils.lerp(13.5, 6.4, u),
          THREE.MathUtils.lerp(148.2, 146.1, u),
          THREE.MathUtils.lerp(-74.0, -81.8, u),
        );
        this.tmpTarget.set(
          THREE.MathUtils.lerp(-1.2, 0.6, u),
          THREE.MathUtils.lerp(144.4, 145.0, u),
          -90.0,
        );

        // 10.0s 副官报警时高频受击微震（遵循 reduceMotion 开关）
        if (!hooks.reduceMotion && ((t >= 0.45 && t <= 1.35) || (t >= 10.0 && t <= 11.45))) {
          const decay = t >= 10.0 ? 1 - (t - 10.0) / 1.45 : 1 - (t - 0.45) / 0.9;
          const amp = 0.16 * Math.max(0, decay);
          this.tmpPos.x += Math.sin(t * 47.0) * amp;
          this.tmpPos.y += Math.cos(t * 53.0) * amp;
        }
      } else if (t < 31.5) {
        // Shot-02: 俯冲穿云环绕暗淡休眠的赫利俄斯光子阵列巨构
        this.shotTagEl.textContent = '目标锁定：五维天枢 · 一号赫利俄斯光子阵列 // SHOT-02 穿云见巨构';
        const u = smootherstep((t - 16.2) / (31.5 - 16.2));
        const angle = THREE.MathUtils.lerp(0.62, -0.48, u);
        const radius = THREE.MathUtils.lerp(36.0, 25.0, u);
        this.tmpPos.set(
          Math.sin(angle) * radius,
          THREE.MathUtils.lerp(48.0, 25.5, u),
          -64 + Math.cos(angle) * radius,
        );
        this.tmpTarget.set(0, THREE.MathUtils.lerp(24.0, 27.2, u), -64);
      } else if (t < 38.6) {
        // Shot-03: 平推步入 OPT-01 暗室 + AR 目镜开机 + 充电座休眠 ARI-07
        this.shotTagEl.textContent = 'OPT-01 晨昏定日台 · 战术目镜上线 // SHOT-03 检测到休眠单元 ARI-07';
        const u = smootherstep((t - 31.5) / (38.6 - 31.5));
        this.tmpPos.set(
          THREE.MathUtils.lerp(-5.1, -3.55, u),
          THREE.MathUtils.lerp(2.35, 1.38, u),
          THREE.MathUtils.lerp(2.8, -0.15, u),
        );
        this.tmpTarget.set(
          THREE.MathUtils.lerp(-2.4, -2.8, u),
          THREE.MathUtils.lerp(1.15, 0.62, u),
          THREE.MathUtils.lerp(-1.2, -2.1, u),
        );
      } else if (t < 48.0) {
        // Shot-04 前段 (38.6–48.0s): 掠过 EMIT-01 定日激光束 -> 被 PILLAR-01 遮挡截断的 MIR-01 黄铜转台
        this.shotTagEl.textContent = '任务：偏转黄铜转台绕过遮挡，唤醒 ARI-07 // SHOT-04 光束指引';
        const u = smootherstep((t - 38.6) / (48.0 - 38.6));
        this.tmpPos.set(
          THREE.MathUtils.lerp(-4.8, shot4PreEndPos.x, u),
          THREE.MathUtils.lerp(2.15, shot4PreEndPos.y, u),
          THREE.MathUtils.lerp(2.35, shot4PreEndPos.z, u),
        );
        this.tmpTarget.set(
          THREE.MathUtils.lerp(-1.6, shot4PreEndTarget.x, u),
          THREE.MathUtils.lerp(1.32, shot4PreEndTarget.y, u),
          THREE.MathUtils.lerp(0.0, shot4PreEndTarget.z, u),
        );
      } else {
        // Shot-04 末 2.0s (48.0–50.0s): 三次贝塞尔曲线 100% 零跳变收敛至 OPT-01 标准初始全景操控机位
        this.shotTagEl.textContent = 'OPT-01 晨昏定日台 · 操控移交就绪 // HANDOVER';
        const u = smootherstep((t - 48.0) / 2.0);
        evalCubicBezierVec3(shot4PreEndPos, bezCtrl1, bezCtrl2, finalPose.position, u, this.tmpPos);
        this.tmpTarget.lerpVectors(shot4PreEndTarget, finalPose.target, u);
      }

      this.cameraRig.camera.position.copy(this.tmpPos);
      this.cameraRig.camera.lookAt(this.tmpTarget);
    };

    this.onTeardown = async () => {
      await opt01Promise;
      this.clearCutsceneStage();
      hooks.onSetIndoorVisible(true, true);
      const pose = this.cameraRig.getDefaultEntryPose();
      this.cameraRig.snapToPose(pose.position, pose.target);
      this.cameraRig.setOrbitEnabled(true);
    };

    return new Promise<CutsceneFinishReason>((resolve) => {
      this.finishResolver = resolve;
    });
  }

  /**
   * 播放 42.5s 实时三维转场动画①《八束归一 · 破云启航》
   */
  public async playTransition1(hooks: Transition1CutsceneHooks): Promise<CutsceneFinishReason> {
    if (this.activeId) {
      await this.finish('skipped');
    }

    const [towerGltf, droneGltf, airlockGltf] = await Promise.all([
      this.assetLoader.loadModel('L1_helios_fusion_tower.glb'),
      this.assetLoader.loadModel('L5_hunyuan_ari07_drone.glb'),
      this.assetLoader.loadModel('L3_hunyuan_airlock_stargate.glb'),
    ]);

    this.clearCutsceneStage();
    this.scene.add(this.cutsceneGroup);

    this.activeId = 'transition1';
    this.elapsedSec = 0;
    this.durationSec = 42.5;
    this.skipAllowed = false;
    this.pausedWaitingAsset = false;
    this.skipBtnEl.classList.remove('visible');
    this.scanWaveEl.classList.remove('sweeping');
    this.chromeEl.classList.add('active');

    this.cameraRig.cancelTransition();
    this.cameraRig.setOrbitEnabled(false);
    hooks.onSetIndoorVisible(false);

    // ── Shot-01 (0.0–13.4s) 八光汇塔 · FUSION_CORE_RING (Y=+7.85m) 点火 · 金色中继光柱破云 ──
    const stageY = 82;
    const towerZ = -36;
    const towerRoot = towerGltf.scene.clone(true);
    towerRoot.position.set(0, stageY, towerZ);
    this.cutsceneGroup.add(towerRoot);
    towerRoot.updateMatrixWorld(true);

    const deckMaglevRing = towerRoot.getObjectByName('DECK_MAGLEV_RING');
    const fusionCoreRing = towerRoot.getObjectByName('FUSION_CORE_RING');
    const coreWorldPos = new THREE.Vector3(0, stageY + 7.85, towerZ);
    if (fusionCoreRing) {
      fusionCoreRing.getWorldPosition(coreWorldPos);
    }

    const coreGlowMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(2.4, 24, 20), coreGlowMat);
    coreSphere.position.copy(coreWorldPos);
    this.cutsceneGroup.add(coreSphere);

    // 环绕主塔的 8 座实验舱发射 8 道高密度激光齐射汇聚至 FUSION_CORE_RING
    const beamColors = [0xf8fafc, 0x38bdf8, 0xef4444, 0x7dd3fc, 0xf59e0b, 0x34d399, 0x60a5fa, 0xfde047];
    const eightBeams: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const start = new THREE.Vector3(Math.cos(a) * 28, stageY + 2.2, towerZ + Math.sin(a) * 28);
      const pod = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.8, 2.2, 8),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 }),
      );
      pod.position.copy(start);
      this.cutsceneGroup.add(pod);

      const dir = new THREE.Vector3().subVectors(coreWorldPos, start);
      const len = dir.length();
      const bGeom = new THREE.CylinderGeometry(0.22, 0.28, len, 12, 1, true);
      const bMat = new THREE.MeshBasicMaterial({
        color: beamColors[i],
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(bGeom, bMat);
      beam.position.copy(start).addScaledVector(dir, 0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      this.cutsceneGroup.add(beam);
      eightBeams.push(beam);
    }

    // 塔顶金色中继主光柱（直冲天顶 + 斜穿云海射向远方风暴峡谷声学港 Z=-210）
    const relayMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const zenithRelay = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 90, 20, 1, true), relayMat);
    zenithRelay.position.set(coreWorldPos.x, coreWorldPos.y + 45, coreWorldPos.z);
    this.cutsceneGroup.add(zenithRelay);

    const echoHarborPos = new THREE.Vector3(0, stageY + 6.0, -210);
    const bridgeDir = new THREE.Vector3().subVectors(echoHarborPos, coreWorldPos);
    const bridgeLen = bridgeDir.length();
    const horizonRelay = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.85, bridgeLen, 16, 1, true),
      relayMat,
    );
    horizonRelay.position.copy(coreWorldPos).addScaledVector(bridgeDir, 0.5);
    horizonRelay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bridgeDir.clone().normalize());
    this.cutsceneGroup.add(horizonRelay);

    // ── Shot-02 (13.4–33.4s) 苍青次声波风暴包裹的【埃科·谐振声学港】巨塔剪影 + ARI-07 加密日志全息 ──
    const echoGroup = new THREE.Group();
    echoGroup.position.copy(echoHarborPos);
    this.cutsceneGroup.add(echoGroup);

    const hornMetal = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.78,
      roughness: 0.35,
      emissive: new THREE.Color(0x083344),
      emissiveIntensity: 0.4,
    });
    const centralAcousticSpire = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 6.2, 26, 8), hornMetal);
    echoGroup.add(centralAcousticSpire);

    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(4.2, 9.0, 16, 1, true), hornMetal);
      horn.rotation.z = side * Math.PI * 0.5;
      horn.position.set(side * 6.5, 3.5, 2.0);
      echoGroup.add(horn);
    }

    // 声浪中剧烈明灭的航标灯
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), beaconMat);
      const ang = (k / 4) * Math.PI * 2;
      b.position.set(Math.cos(ang) * 5.2, 11.5, Math.sin(ang) * 5.2);
      echoGroup.add(b);
    }

    // 可视化苍青次声波激波环
    const shockRings: THREE.Mesh[] = [];
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(10 + r * 4.5, 0.22, 10, 48), shockMat.clone());
      ring.rotation.x = Math.PI * 0.38 + r * 0.16;
      echoGroup.add(ring);
      shockRings.push(ring);
    }

    // 伴飞 ARI-07 + 拓星者千年主动锁死加密波形全息星图
    const cutsceneDrone = new THREE.Group();
    const droneClone = droneGltf.scene.clone(true);
    droneClone.scale.setScalar(0.85);
    cutsceneDrone.add(droneClone);

    const holoLogGroup = new THREE.Group();
    holoLogGroup.position.set(-0.85, 0.12, -0.75);
    holoLogGroup.visible = false;
    const holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.015, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true }),
    );
    const holoIco = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.26, 1),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        wireframe: true,
        transparent: true,
        opacity: 0.82,
      }),
    );
    holoLogGroup.add(
      holoRing,
      holoIco,
      this.createHoloLabelSprite('PATHFINDER LOG // MANUAL LOCKDOWN T-1000Y', new THREE.Vector3(0, 0.56, 0), '#7dd3fc', 1.55),
    );
    cutsceneDrone.add(holoLogGroup);
    cutsceneDrone.visible = false;
    this.cutsceneGroup.add(cutsceneDrone);

    // ── Shot-03 (33.4–42.5s) 声学港一号消声缓冲甲板与隔音气闸闭合 ──
    const anechoicBay = new THREE.Group();
    anechoicBay.position.set(0, stageY + 4.0, -195);
    anechoicBay.visible = false;
    this.cutsceneGroup.add(anechoicBay);

    const bayFloor = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 0.4, 14.0),
      new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.72, roughness: 0.4 }),
    );
    bayFloor.position.y = -1.5;
    anechoicBay.add(bayFloor);

    const bayGate = airlockGltf.scene.clone(true);
    bayGate.position.set(0, -1.3, -4.5);
    bayGate.scale.setScalar(1.25);
    anechoicBay.add(bayGate);

    const doorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.28 });
    const leftShutter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.28), doorMat);
    const rightShutter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.28), doorMat);
    leftShutter.position.set(-3.1, 0.7, 2.2);
    rightShutter.position.set(3.1, 0.7, 2.2);
    anechoicBay.add(leftShutter, rightShutter);

    // 5 条转场①成品 MP3 非重叠精确时间窗（总语音 39.46s < 42.5s）
    this.cues = [
      {
        timeSec: 0.3,
        fired: false,
        run: () => {
          this.audio.playCutsceneTowerConvergence();
          void this.audio.playVoice('VO_TRANS1_01', true); // 7.12s -> 7.42s
        },
      },
      {
        timeSec: 7.8,
        fired: false,
        run: () => {
          void this.audio.playVoice('VO_CREW_CHEER_01', true); // 5.23s -> 13.03s
        },
      },
      {
        timeSec: 13.4,
        fired: false,
        run: () => {
          cutsceneDrone.visible = true;
          this.audio.playCutsceneStormToSilence('storm_start');
        },
      },
      {
        timeSec: 13.6,
        fired: false,
        run: () => {
          void this.audio.playVoice('VO_TRANS1_02', true); // 7.45s -> 21.05s
        },
      },
      {
        timeSec: 21.4,
        fired: false,
        run: () => {
          holoLogGroup.visible = true;
          void this.audio.playVoice('VO_TRANS1_03', true); // 11.70s -> 33.10s
        },
      },
      {
        timeSec: 33.4,
        fired: false,
        run: () => {
          anechoicBay.visible = true;
          holoLogGroup.visible = false;
        },
      },
      {
        timeSec: 33.6,
        fired: false,
        run: () => {
          void this.audio.playVoice('VO_TRANS1_04', true); // 7.96s -> 41.56s
        },
      },
      {
        timeSec: 34.4,
        fired: false,
        run: () => {
          // 气闸闭合隔绝狂风，瞬间归于声学静谧！
          this.audio.playCutsceneStormToSilence('airlock_seal');
        },
      },
    ];

    let maglevSpinSpeed = 0.4;

    this.onFrameUpdate = (t: number, dt: number) => {
      maglevSpinSpeed = THREE.MathUtils.lerp(0.4, 3.8, Math.min(1, t / 6.0));
      if (deckMaglevRing) {
        deckMaglevRing.rotation.y += dt * maglevSpinSpeed;
      }
      if (fusionCoreRing) {
        fusionCoreRing.rotation.y -= dt * maglevSpinSpeed * 1.3;
      }

      const coreScale = 0.8 + 0.55 * Math.min(1, t / 2.6) + 0.08 * Math.sin(t * 9.0);
      coreSphere.scale.setScalar(coreScale);
      relayMat.opacity = t < 2.2 ? 0 : Math.min(0.88, (t - 2.2) * 0.55) * (0.88 + 0.12 * Math.sin(t * 10.0));

      for (let i = 0; i < shockRings.length; i++) {
        const phase = ((t * 0.48 + i * 0.33) % 1.0);
        const sc = 0.75 + phase * 1.15;
        shockRings[i].scale.setScalar(sc);
        (shockRings[i].material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.5;
      }
      beaconMat.color.setHex(Math.sin(t * 18.0) > -0.2 ? 0xf59e0b : 0x451a03);

      if (t < 13.4) {
        // Shot-01: 八光汇塔 · 聚变主塔破云点火
        this.shotTagEl.textContent = '赫利俄斯主塔 100% 并网 // SHOT-01 八光汇塔 · 破云点火';
        const u = smootherstep(t / 13.4);
        const orbitAng = THREE.MathUtils.lerp(0.15, 0.82, u);
        const dist = THREE.MathUtils.lerp(24.0, 42.0, u);
        this.tmpPos.set(
          Math.sin(orbitAng) * dist,
          THREE.MathUtils.lerp(stageY + 5.0, stageY + 24.0, u),
          towerZ + Math.cos(orbitAng) * dist,
        );
        this.tmpTarget.copy(coreWorldPos);
      } else if (t < 33.4) {
        // Shot-02: 沿金色中继光束飞掠云海逼近次声波风暴包裹的声学港 + ARI-07 加密波形
        this.shotTagEl.textContent = '风暴峡谷 · 埃科谐振声学港 // SHOT-02 次声波致盲与千年封锁日志';
        const u = smootherstep((t - 13.4) / (33.4 - 13.4));
        this.tmpPos.set(
          THREE.MathUtils.lerp(7.5, 2.6, u),
          THREE.MathUtils.lerp(stageY + 13.5, stageY + 7.2, u),
          THREE.MathUtils.lerp(-58, -172, u),
        );
        this.tmpTarget.set(0, stageY + 7.0, -210);

        if (!hooks.reduceMotion && t < 33.4) {
          this.tmpPos.x += Math.sin(t * 17.0) * 0.08;
          this.tmpPos.y += Math.cos(t * 13.0) * 0.06;
        }

        // ARI-07 伴飞于镜头右前方并投射加密日志星图
        cutsceneDrone.position.set(this.tmpPos.x + 1.05, this.tmpPos.y - 0.25, this.tmpPos.z - 2.45);
        droneClone.lookAt(this.tmpPos);
        holoIco.rotation.y += dt * 1.1;
        holoRing.rotation.z -= dt * 0.8;
      } else {
        // Shot-03: 滑入声学港消声甲板，气闸闭合隔绝狂风瞬间静谧
        this.shotTagEl.textContent = '抵达第二阵列：埃科 · 谐振声学港 // SHOT-03 消声气闸隔音静谧';
        const u = smootherstep((t - 33.4) / (42.5 - 33.4));
        this.tmpPos.set(0, stageY + 4.15, THREE.MathUtils.lerp(-190.5, -196.2, u));
        this.tmpTarget.set(0, stageY + 4.1, -202.0);

        const sealU = smootherstep((t - 33.6) / 1.0);
        leftShutter.position.x = THREE.MathUtils.lerp(-3.4, -1.58, sealU);
        rightShutter.position.x = THREE.MathUtils.lerp(3.4, 1.58, sealU);

        cutsceneDrone.position.set(0.95, stageY + 4.2, this.tmpPos.z - 2.1);
        droneClone.lookAt(this.tmpPos);
      }

      this.cameraRig.camera.position.copy(this.tmpPos);
      this.cameraRig.camera.lookAt(this.tmpTarget);
    };

    this.onTeardown = () => {
      this.clearCutsceneStage();
      hooks.onSetIndoorVisible(true);
      const pose = this.cameraRig.getDefaultEntryPose();
      this.cameraRig.snapToPose(pose.position, pose.target);
      this.cameraRig.setOrbitEnabled(true);
    };

    return new Promise<CutsceneFinishReason>((resolve) => {
      this.finishResolver = resolve;
    });
  }

  public update(dt: number): void {
    if (!this.activeId) return;

    if (!this.pausedWaitingAsset) {
      this.elapsedSec += dt;
    }

    if (!this.skipAllowed && this.elapsedSec >= 1.0) {
      this.skipAllowed = true;
      this.skipBtnEl.classList.add('visible');
    }

    for (const cue of this.cues) {
      if (!cue.fired && this.elapsedSec >= cue.timeSec) {
        cue.fired = true;
        cue.run();
      }
    }

    const clampedT = Math.min(this.durationSec, this.elapsedSec);
    this.timerTagEl.textContent = `${clampedT.toFixed(1).padStart(4, '0')}s / ${this.durationSec.toFixed(1)}s`;
    this.onFrameUpdate?.(clampedT, dt);

    if (this.elapsedSec >= this.durationSec) {
      void this.finish('completed');
    }
  }

  private async finish(reason: CutsceneFinishReason): Promise<void> {
    if (!this.activeId) return;
    this.activeId = null;
    this.skipAllowed = false;
    this.pausedWaitingAsset = false;
    this.cues = [];
    this.onFrameUpdate = null;

    // 120ms 线性音频淡出防串音
    if (reason === 'skipped') {
      this.audio.stopVoice(120);
    }
    this.audio.stopCutsceneAmbience(120);

    this.chromeEl.classList.remove('active');
    this.skipBtnEl.classList.remove('visible');
    this.scanWaveEl.classList.remove('sweeping');

    const teardown = this.onTeardown;
    this.onTeardown = null;
    if (teardown) {
      await teardown(reason);
    }

    const resolver = this.finishResolver;
    this.finishResolver = null;
    resolver?.(reason);
  }

  private createHoloLabelSprite(
    text: string,
    pos: THREE.Vector3,
    colorCss: string,
    widthMeters: number,
  ): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(7, 13, 25, 0.84)';
      ctx.strokeStyle = colorCss;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(6, 8, 500, 64, 10);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 21px ui-monospace, Menlo, monospace';
      ctx.fillStyle = colorCss;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 41);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(widthMeters, widthMeters * 0.16, 1);
    return sprite;
  }

  private clearCutsceneStage(): void {
    this.scene.remove(this.cutsceneGroup);
    this.cutsceneGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      } else if (obj instanceof THREE.Sprite) {
        obj.material.map?.dispose();
        obj.material.dispose();
      }
    });
    this.cutsceneGroup.clear();
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeydown, true);
    this.clearCutsceneStage();
    this.chromeEl.remove();
  }
}

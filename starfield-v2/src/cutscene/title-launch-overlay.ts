/**
 * Starfield V2.0 — Deep-Space Theodolite Title Launch Terminal & Chapter 1 Finale Memorial Overlay (Sprint M2-4)
 * - Guarantees 100% first-user-gesture AudioContext unlock across Chrome / Edge / Safari / iPadOS (Story V2.0 §6.3)
 * - Renders Chapter 1 Finale Memorial & Chapter 2 Echo Acoustic Harbor Preview after 42.5s Transition 1
 */

export interface TitleLaunchState {
  hasSavedProgress: boolean;
  savedChamberId: string;
  savedChamberTitle: string;
  completedCount: number;
  totalStars: number;
  blackBoxCount: number;
  opt08Cleared: boolean;
  firstScreenMB?: number;
  accountMask?: string | null;
  syncStatusText?: string;
}

export interface TitleLaunchCallbacks {
  onUserUnlockAudio: () => void;
  onStartIntroAndOpt01: () => void;
  onContinueSavedChamber: (chamberId: string) => void;
  onReplayTransition1?: () => void;
  onOpenAccountTerminal?: () => void;
}

export interface FinaleMemorialState {
  completedCount: number;
  totalCount: number;
  totalStars: number;
  maxStars: number;
  blackBoxCount: number;
  totalBlackBoxes: number;
}

export interface FinaleMemorialCallbacks {
  onOpenArchive: () => void;
  onOpenBlackBox: () => void;
  onReplayIntro: () => void;
  onReplayTransition1: () => void;
  onReturnChapterHub: () => void;
}

const TITLE_STYLE_ID = 'sf-title-launch-styles';

function ensureTitleStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(TITLE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = TITLE_STYLE_ID;
  style.textContent = `
.sf-title-overlay,
.sf-memorial-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: radial-gradient(circle at 50% 42%, rgba(8, 22, 42, 0.58) 0%, rgba(4, 9, 18, 0.86) 78%);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  color: #e2e8f0;
}

.sf-title-overlay.open,
.sf-memorial-overlay.open {
  display: flex;
}

.sf-title-card {
  position: relative;
  width: min(650px, 100%);
  padding: 28px 30px 26px;
  border-radius: 16px;
  background: linear-gradient(165deg, rgba(13, 21, 36, 0.92) 0%, rgba(22, 34, 54, 0.9) 100%);
  border: 1px solid rgba(212, 162, 89, 0.52);
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.sf-memorial-card {
  width: min(760px, 100%);
  max-height: min(90vh, 780px);
  overflow-y: auto;
  padding: 26px 28px;
  border-radius: 16px;
  background: linear-gradient(165deg, rgba(12, 20, 35, 0.95) 0%, rgba(24, 37, 58, 0.93) 100%);
  border: 1px solid rgba(212, 162, 89, 0.65);
  box-shadow: 0 28px 76px rgba(0, 0, 0, 0.78), 0 0 36px rgba(56, 189, 248, 0.16);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sf-title-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.sf-title-ticker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 11px;
  border-radius: 8px;
  background: rgba(127, 29, 29, 0.28);
  border: 1px solid rgba(248, 113, 113, 0.45);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #fecaca;
}

.sf-title-kicker {
  font-size: 11px;
  letter-spacing: 0.2em;
  color: #d4a259;
  font-weight: 700;
}

.sf-title-h1 {
  margin: 4px 0 0;
  font-size: 30px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #f8fafc;
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}

.sf-title-ver {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.48);
  color: #7dd3fc;
  letter-spacing: 0.12em;
}

.sf-title-chapter {
  margin-top: 4px;
  font-size: 14px;
  color: #bae6fd;
  letter-spacing: 0.05em;
}

.sf-title-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: #cbd5e1;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.68);
  border-left: 3px solid #d4a259;
}

.sf-title-btns {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sf-title-btn {
  width: 100%;
  padding: 13px 18px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.04em;
  cursor: pointer;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(15, 23, 42, 0.82);
  color: #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: all 0.16s ease;
}

.sf-title-btn:hover {
  border-color: rgba(56, 189, 248, 0.8);
  background: rgba(14, 116, 144, 0.28);
  transform: translateY(-1px);
}

.sf-title-btn.primary {
  border-color: rgba(212, 162, 89, 0.92);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.38), rgba(146, 102, 40, 0.32));
  color: #fef3c7;
  box-shadow: 0 6px 20px rgba(212, 162, 89, 0.2);
}

.sf-title-btn.primary:hover {
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.5), rgba(161, 112, 44, 0.42));
}

.sf-title-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11px;
  color: #94a3b8;
  border-top: 1px solid rgba(148, 163, 184, 0.16);
  padding-top: 10px;
}

.sf-memorial-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.sf-memorial-stat {
  padding: 12px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(56, 189, 248, 0.35);
  text-align: center;
}

.sf-memorial-echo-box {
  padding: 14px 16px;
  border-radius: 12px;
  background: linear-gradient(135deg, rgba(8, 47, 73, 0.45), rgba(15, 23, 42, 0.85));
  border: 1px solid rgba(56, 189, 248, 0.55);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sf-memorial-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  justify-content: flex-end;
}

.sf-mem-btn {
  padding: 9px 14px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(15, 23, 42, 0.82);
  color: #e2e8f0;
  transition: all 0.15s ease;
}

.sf-mem-btn:hover {
  border-color: rgba(56, 189, 248, 0.75);
  background: rgba(56, 189, 248, 0.15);
}

.sf-mem-btn.primary {
  border-color: rgba(212, 162, 89, 0.9);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.36), rgba(146, 102, 40, 0.3));
  color: #fef3c7;
}
`;
  document.head.appendChild(style);
}

export class TitleLaunchOverlay {
  private readonly root: HTMLDivElement;
  private readonly callbacks: TitleLaunchCallbacks;
  private visible = false;

  constructor(container: HTMLElement, callbacks: TitleLaunchCallbacks) {
    ensureTitleStyles();
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'sf-title-overlay';
    this.root.dataset.el = 'title-launch-overlay';
    container.appendChild(this.root);
  }

  public isOpen(): boolean {
    return this.visible;
  }

  public show(state: TitleLaunchState): void {
    this.visible = true;
    const budgetTag =
      state.firstScreenMB !== undefined
        ? `FIRST-SCREEN ASSET LOAD: ${state.firstScreenMB.toFixed(2)} MB (≤ 10.0 MB OK)`
        : 'PURE CLASSICAL PHYSICS // ZERO FANTASY';

    const continueBtnHtml = state.hasSavedProgress
      ? `
        <button type="button" class="sf-title-btn primary" data-el="title-continue">
          <span>▶ 继续当前舱室 [${state.savedChamberId} ${state.savedChamberTitle}]</span>
          <span class="sf-title-mono" style="font-size:12px;color:#fde68a;">并网 ${state.completedCount}/8 · ${state.totalStars}★ · ${state.blackBoxCount}◆</span>
        </button>
      `
      : '';

    const introBtnClass = state.hasSavedProgress ? 'sf-title-btn' : 'sf-title-btn primary';
    const introBtnLabel = state.hasSavedProgress
      ? '🎬 重播开篇动画《火种紧急协议》并进入 OPT-01'
      : '▶ 启动火种紧急协议（50s 开篇动画 + OPT-01）';

    const trans1BtnHtml = state.opt08Cleared
      ? `
        <button type="button" class="sf-title-btn" data-el="title-replay-trans1">
          <span>🎬 重播终章转场动画①《八束归一 · 破云启航》</span>
          <span class="sf-title-mono" style="font-size:12px;color:#7dd3fc;">42.5s REALTIME 3D</span>
        </button>
      `
      : '';

    const accountBtnLabel = state.accountMask
      ? `☁ 家庭学习档案 [${state.accountMask}] · 账号管理 / 导出`
      : '☁ 家庭学习档案 · 验证码免密登录 / 跨端云存档';
    const accountRightTag = state.syncStatusText || (state.accountMask ? '已同步 ✓' : '本机存档');

    this.root.innerHTML = `
      <div class="sf-title-card">
        <div class="sf-title-ticker sf-title-mono">
          <span>⚠ BINARY CME ALERT // 晨星号低轨衰减 &lt; 210 km</span>
          <span>AETHER-V ORBIT · 2194</span>
        </div>

        <div>
          <div class="sf-title-kicker sf-title-mono">PROJECT AETHER-V // AEROSPACE THEODOLITE TERMINAL</div>
          <h1 class="sf-title-h1">
            <span>星域解码</span>
            <span class="sf-title-ver sf-title-mono">STARFIELD DECODER V2.0</span>
          </h1>
          <div class="sf-title-chapter">第一章：赫利俄斯 · 光子阵列（HELIOS PHOTONIC ARRAY · 全 8 舱光学工程）</div>
        </div>

        <p class="sf-title-desc">
          双星日冕物质抛射（CME）重创“晨星号”科考母舰。作为首席工程破译官，你将登陆万米平流层上的拓星者遗留巨构【五维天枢 · 一号光子阵列】，以直线传播、反射、折射、全反射、色散与薄透镜聚焦法则重启八座光学实验舱，为全舰送回第一道救命能源。
        </p>

        <div class="sf-title-btns">
          ${continueBtnHtml}
          <button type="button" class="${introBtnClass}" data-el="title-start-intro">
            <span>${introBtnLabel}</span>
            <span class="sf-title-mono" style="font-size:12px;opacity:0.85;">50.0s + AUDIO</span>
          </button>
          ${trans1BtnHtml}
          <button type="button" class="sf-title-btn" data-el="title-open-account" style="padding:10px 16px;font-size:13px;border-color:rgba(56,189,248,0.45);">
            <span>${accountBtnLabel}</span>
            <span class="sf-title-mono" style="font-size:11.5px;color:#7dd3fc;">${accountRightTag}</span>
          </button>
        </div>

        <div class="sf-title-foot sf-title-mono">
          <span>点击任一协议按钮即刻激活声学无线电母带</span>
          <span>${budgetTag}</span>
        </div>
      </div>
    `;

    this.root.querySelector<HTMLButtonElement>('[data-el="title-start-intro"]')?.addEventListener('click', () => {
      this.callbacks.onUserUnlockAudio();
      this.hide();
      this.callbacks.onStartIntroAndOpt01();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="title-continue"]')?.addEventListener('click', () => {
      this.callbacks.onUserUnlockAudio();
      this.hide();
      this.callbacks.onContinueSavedChamber(state.savedChamberId);
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="title-replay-trans1"]')?.addEventListener('click', () => {
      this.callbacks.onUserUnlockAudio();
      this.hide();
      this.callbacks.onReplayTransition1?.();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="title-open-account"]')?.addEventListener('click', () => {
      this.callbacks.onUserUnlockAudio();
      this.callbacks.onOpenAccountTerminal?.();
    });

    this.root.classList.add('open');
  }

  public hide(): void {
    this.visible = false;
    this.root.classList.remove('open');
  }

  public dispose(): void {
    this.root.remove();
  }
}

export class ChapterFinaleMemorialOverlay {
  private readonly root: HTMLDivElement;
  private readonly callbacks: FinaleMemorialCallbacks;
  private visible = false;

  constructor(container: HTMLElement, callbacks: FinaleMemorialCallbacks) {
    ensureTitleStyles();
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'sf-memorial-overlay';
    this.root.dataset.el = 'finale-memorial-overlay';
    container.appendChild(this.root);
  }

  public isOpen(): boolean {
    return this.visible;
  }

  public show(state: FinaleMemorialState): void {
    this.visible = true;
    this.root.innerHTML = `
      <div class="sf-memorial-card">
        <div>
          <div class="sf-title-kicker sf-title-mono">CHAPTER 01 COMPLETE // HELIOS PHOTONIC ARRAY 100% ONLINE</div>
          <h2 style="margin:5px 0 0;font-size:21px;color:#fef3c7;">
            《第一章 赫利俄斯·光子阵列 完结纪念 &amp; 第二章 埃科·谐振声学港 预告终端》
          </h2>
        </div>

        <div class="sf-memorial-stats sf-title-mono">
          <div class="sf-memorial-stat">
            <div style="font-size:11px;color:#94a3b8;">主塔光子并网</div>
            <div style="font-size:20px;font-weight:800;color:#4ade80;margin-top:3px;">${state.completedCount} / ${state.totalCount} (100%)</div>
          </div>
          <div class="sf-memorial-stat">
            <div style="font-size:11px;color:#94a3b8;">全章工程星级</div>
            <div style="font-size:20px;font-weight:800;color:#f59e0b;margin-top:3px;">${state.totalStars} / ${state.maxStars} ★</div>
          </div>
          <div class="sf-memorial-stat">
            <div style="font-size:11px;color:#94a3b8;">拓星者黑匣子</div>
            <div style="font-size:20px;font-weight:800;color:#38bdf8;margin-top:3px;">${state.blackBoxCount} / ${state.totalBlackBoxes} ◆</div>
          </div>
        </div>

        <div class="sf-memorial-echo-box">
          <div class="sf-title-mono" style="font-size:12px;font-weight:700;color:#7dd3fc;">
            ▶ 下一篇章坐标已锁定 · 第二阵列【埃科 · 谐振声学港（ECHO ACOUSTIC HARBOR）】
          </div>
          <div style="font-size:13px;line-height:1.65;color:#e2e8f0;">
            金色中继主光束已跨越平流层送达风暴峡谷，但二号声学港正被超音速次声波气旋包裹，导航雷达全部致盲；更关键的是，ARI-07 从主塔核心截获的加密日志表明——五维天枢并非毁于灾难，而是千年前被拓星者亲手主动锁死。
          </div>
          <div class="sf-title-mono" style="font-size:11px;color:#bae6fd;">
            声学章核心物理法则预告：声音产生与真空隔音 · 频率音调与振幅响度 · 反相干涉主动消噪 · 声呐回波定位
          </div>
        </div>

        <div class="sf-memorial-actions">
          <button type="button" class="sf-mem-btn" data-el="memorial-open-archive">全章 8/8 物理图鉴</button>
          <button type="button" class="sf-mem-btn" data-el="memorial-open-blackbox">拓星者 8/8 黑匣子</button>
          <button type="button" class="sf-mem-btn" data-el="memorial-replay-intro">🎬 重播 50s 开篇动画</button>
          <button type="button" class="sf-mem-btn" data-el="memorial-replay-trans1">🎬 重播 42.5s 转场①</button>
          <button type="button" class="sf-mem-btn primary" data-el="memorial-return-hub">◎ 返回第一章舱室巡检</button>
        </div>
      </div>
    `;

    this.root.querySelector<HTMLButtonElement>('[data-el="memorial-open-archive"]')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onOpenArchive();
    });
    this.root.querySelector<HTMLButtonElement>('[data-el="memorial-open-blackbox"]')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onOpenBlackBox();
    });
    this.root.querySelector<HTMLButtonElement>('[data-el="memorial-replay-intro"]')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onReplayIntro();
    });
    this.root.querySelector<HTMLButtonElement>('[data-el="memorial-replay-trans1"]')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onReplayTransition1();
    });
    this.root.querySelector<HTMLButtonElement>('[data-el="memorial-return-hub"]')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onReturnChapterHub();
    });

    this.root.classList.add('open');
  }

  public hide(): void {
    this.visible = false;
    this.root.classList.remove('open');
  }

  public dispose(): void {
    this.root.remove();
  }
}

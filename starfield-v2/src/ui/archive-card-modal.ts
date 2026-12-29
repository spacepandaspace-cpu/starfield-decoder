/**
 * Starfield V2.0 — Aerospace Engineering Terminal Modal (M2-2 Multi-Chamber Driven)
 * Unified 3-view modal reading directly from helios-chapter.ts:
 *   1. Clear Settlement & 7 Unified Progress Briefing Cards (BRIEF-OPT-01 ~ 07)
 *   2. Deep-Space Physics Engineering Archive Cards (CARD-OPT-01 ~ 08) with tailored SVG diagrams
 *   3. Pathfinder BlackBox Data Core Terminal (DC-01 ~ DC-08 / VO_DC_LOG_07)
 */

import {
  HELIOS_CHAMBERS,
  getHeliosArchiveCard,
  getHeliosBlackBox,
  getHeliosBriefingCard,
  getHeliosChamberEntry,
} from '../core/levels/helios/helios-chapter';

export interface ClearBriefingData {
  chamberId: string;
  stars: 1 | 2 | 3;
  starLabels?: [string, string, string];
  starDescs?: [string, string, string];
  starEarned?: [boolean, boolean, boolean];
  zeroOverload: boolean;
  withinWindow: boolean;
  elapsedSeconds: number;
  stepsUsed: number;
  mainErrorMm?: number;
  blackBoxUnlocked: boolean;
  blackBoxHint?: string;
  towerCompletedCount?: number;
  towerTotalCount?: number;
  totalChapterStars?: number;
  maxChapterStars?: number;
  unlockedBlackBoxCount?: number;
  totalBlackBoxCount?: number;
  isChapterFinale?: boolean;
  nextActionLabel?: string;
  hasPlayableNext?: boolean;
}

export interface ClearBriefingActions {
  onNextChamber?: () => void;
  onOpenChapterNav?: () => void;
  onOpenArchive?: () => void;
  onStayExplore?: () => void;
  onRetryThreeStar?: () => void;
  onOpenBlackBox?: () => void;
  onTriggerChapterFinaleCutscene?: () => void;
}

const MODAL_STYLE_ID = 'sf-archive-modal-styles';

function escHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function ensureModalStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(MODAL_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = MODAL_STYLE_ID;
  style.textContent = `
.sf-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(6, 11, 20, 0.76);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 20px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  color: #e2e8f0;
}

.sf-modal-backdrop.open {
  display: flex;
}

.sf-modal-shell {
  width: min(760px, 100%);
  max-height: min(88vh, 790px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: linear-gradient(165deg, #111827 0%, #1e293b 100%);
  border: 1px solid rgba(212, 162, 89, 0.45);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.sf-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid rgba(212, 162, 89, 0.25);
  background: rgba(15, 23, 42, 0.72);
}

.sf-modal-kicker {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: #d4a259;
  font-weight: 700;
}

.sf-modal-title {
  margin: 3px 0 0;
  font-size: 17px;
  font-weight: 700;
  color: #f8fafc;
}

.sf-modal-close {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.7);
  color: #cbd5e1;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.sf-modal-body {
  padding: 18px 20px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sf-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.sf-stars-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.sf-star-card {
  padding: 12px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.2);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sf-star-card.earned {
  border-color: rgba(212, 162, 89, 0.72);
  background: linear-gradient(160deg, rgba(212, 162, 89, 0.16), rgba(15, 23, 42, 0.78));
}

.sf-star-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
}

.sf-star-icon {
  font-size: 16px;
  color: #475569;
}

.sf-star-card.earned .sf-star-icon {
  color: #f59e0b;
  text-shadow: 0 0 10px rgba(245, 158, 11, 0.55);
}

.sf-star-desc {
  font-size: 11px;
  color: #94a3b8;
  line-height: 1.4;
}

.sf-briefing-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.sf-info-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.62);
  border: 1px solid rgba(148, 163, 184, 0.22);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sf-info-label {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #94a3b8;
  font-weight: 600;
}

.sf-blackbox-badge {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(56, 189, 248, 0.35);
  background: rgba(8, 47, 73, 0.35);
}

.sf-blackbox-badge.unlocked {
  border-color: rgba(56, 189, 248, 0.85);
  background: rgba(14, 116, 144, 0.35);
}

.sf-tower-segments {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 4px;
  margin-top: 2px;
}

.sf-tower-seg {
  height: 10px;
  border-radius: 3px;
  background: rgba(148, 163, 184, 0.2);
  border: 1px solid rgba(148, 163, 184, 0.2);
}

.sf-tower-seg.lit {
  background: linear-gradient(90deg, #d4a259, #38bdf8);
  border-color: rgba(56, 189, 248, 0.7);
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.35);
}

.sf-telegraph-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: linear-gradient(90deg, rgba(14, 116, 144, 0.22), rgba(15, 23, 42, 0.7));
  border: 1px solid rgba(56, 189, 248, 0.38);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sf-telegraph-title {
  font-size: 12px;
  font-weight: 700;
  color: #7dd3fc;
}

.sf-telegraph-text {
  font-size: 12px;
  color: #cbd5e1;
  line-height: 1.5;
}

.sf-modal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: flex-end;
  padding-top: 4px;
}

.sf-btn {
  padding: 9px 15px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.8);
  color: #e2e8f0;
  transition: all 0.15s ease;
}

.sf-btn:hover {
  border-color: rgba(56, 189, 248, 0.7);
  background: rgba(56, 189, 248, 0.14);
}

.sf-btn-primary {
  border-color: rgba(212, 162, 89, 0.88);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.36), rgba(146, 102, 40, 0.3));
  color: #fef3c7;
}

.sf-btn-sapphire {
  border-color: rgba(56, 189, 248, 0.8);
  background: rgba(14, 116, 144, 0.35);
  color: #e0f2fe;
}

.sf-diagram-panel {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(10, 16, 28, 0.85);
  border: 1px solid rgba(56, 189, 248, 0.35);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sf-diagram-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: #cbd5e1;
}

.sf-diagram-controls input[type="range"] {
  flex: 1;
  max-width: 240px;
  accent-color: #d4a259;
}

.sf-law-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.sf-law-card {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(212, 162, 89, 0.28);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sf-law-card h4 {
  margin: 0;
  font-size: 13px;
  color: #d4a259;
}

.sf-law-card p {
  margin: 0;
  font-size: 12px;
  color: #cbd5e1;
  line-height: 1.55;
}

.sf-pitfall-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(127, 29, 29, 0.2);
  border: 1px solid rgba(248, 113, 113, 0.38);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.sf-pitfall-title {
  font-size: 12px;
  font-weight: 700;
  color: #fca5a5;
}

.sf-pitfall-item {
  font-size: 12px;
  color: #e2e8f0;
  line-height: 1.5;
}

.sf-log-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  padding: 10px 14px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(56, 189, 248, 0.35);
  font-size: 12px;
  color: #bae6fd;
}

.sf-log-transcript {
  padding: 16px 18px;
  border-radius: 10px;
  background: rgba(10, 16, 28, 0.82);
  border-left: 3px solid #38bdf8;
  font-size: 14px;
  line-height: 1.75;
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sf-collection-tabs {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 6px;
}

.sf-tab-pill {
  padding: 6px 4px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(15, 23, 42, 0.72);
  color: #94a3b8;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  text-align: center;
  transition: all 0.14s ease;
}

.sf-tab-pill:hover {
  border-color: rgba(56, 189, 248, 0.65);
  color: #e2e8f0;
}

.sf-tab-pill.unlocked {
  border-color: rgba(56, 189, 248, 0.45);
  color: #bae6fd;
}

.sf-tab-pill.active {
  border-color: rgba(212, 162, 89, 0.95);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.34), rgba(15, 23, 42, 0.88));
  color: #fef3c7;
}

.sf-finale-banner {
  padding: 14px 16px;
  border-radius: 10px;
  background: linear-gradient(135deg, rgba(212, 162, 89, 0.24), rgba(14, 116, 144, 0.28), rgba(15, 23, 42, 0.85));
  border: 1px solid rgba(212, 162, 89, 0.75);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sf-finale-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.sf-finale-metric {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid rgba(56, 189, 248, 0.32);
  text-align: center;
}

@media (max-width: 640px) {
  .sf-stars-row,
  .sf-briefing-grid,
  .sf-law-grid {
    grid-template-columns: 1fr;
  }
}
`;
  document.head.appendChild(style);
}

function buildArchiveDiagramSvg(chamberId: string): { interactiveReflection: boolean; html: string } {
  if (chamberId === 'OPT-02') {
    return {
      interactiveReflection: false,
      html: `
        <svg viewBox="0 0 680 185" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="小孔成像工程蓝图">
          <text x="16" y="22" fill="#7dd3fc" font-size="11" font-family="monospace">小孔直线传播定量缩放 · m = v / u (像形由光源决定，与小孔形状无关)</text>
          <!-- Source L -->
          <line x1="90" y1="55" x2="90" y2="135" stroke="#f59e0b" stroke-width="5" />
          <line x1="90" y1="135" x2="122" y2="135" stroke="#f59e0b" stroke-width="5" />
          <text x="64" y="158" fill="#fcd34d" font-size="10" font-family="monospace">L光源 h_o (u=1.20m)</text>
          <!-- Pinhole plate -->
          <line x1="270" y1="32" x2="270" y2="88" stroke="#94a3b8" stroke-width="5" />
          <line x1="270" y1="102" x2="270" y2="158" stroke="#94a3b8" stroke-width="5" />
          <circle cx="270" cy="95" r="3.5" fill="#38bdf8" />
          <text x="234" y="172" fill="#38bdf8" font-size="10" font-family="monospace">小孔 (圆/三角均清晰)</text>
          <!-- Crossing rectilinear rays -->
          <line x1="90" y1="55" x2="540" y2="155" stroke="rgba(248,250,252,0.65)" stroke-width="1.6" stroke-dasharray="5 3" />
          <line x1="90" y1="135" x2="540" y2="35" stroke="rgba(248,250,252,0.65)" stroke-width="1.6" stroke-dasharray="5 3" />
          <!-- Screen at 1.5x -->
          <line x1="540" y1="28" x2="540" y2="162" stroke="#38bdf8" stroke-width="3" />
          <line x1="534" y1="155" x2="534" y2="35" stroke="#22c55e" stroke-width="5" />
          <line x1="534" y1="35" x2="492" y2="35" stroke="#22c55e" stroke-width="5" />
          <text x="455" y="175" fill="#86efac" font-size="10" font-family="monospace">倒立实像 h_i = 1.5×h_o (v=1.80m)</text>
        </svg>
      `,
    };
  }
  if (chamberId === 'OPT-04') {
    return {
      interactiveReflection: false,
      html: `
        <svg viewBox="0 0 680 185" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="平面镜虚像等距对称工程蓝图">
          <text x="16" y="22" fill="#7dd3fc" font-size="11" font-family="monospace">平面镜虚像对称 (x'=x, z'=-z) · 镜后无实光汇聚 P_screen = 0.0 mW</text>
          <!-- Mirror plane z = 0 -->
          <line x1="340" y1="30" x2="340" y2="168" stroke="#38bdf8" stroke-width="3.5" />
          <text x="288" y="178" fill="#38bdf8" font-size="10" font-family="monospace">镀膜平面观察窗 z = 0</text>
          <!-- Front real object (z > 0) -->
          <circle cx="190" cy="78" r="9" fill="#f59e0b" />
          <text x="130" y="62" fill="#fcd34d" font-size="10" font-family="monospace">镜前实体信标 (x, +z)</text>
          <!-- Perpendicular equal-distance line -->
          <line x1="190" y1="78" x2="490" y2="78" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 4" />
          <text x="245" y="72" fill="#cbd5e1" font-size="10" font-family="monospace">d_物 = d_像</text>
          <!-- Real reflection on front side -->
          <line x1="190" y1="78" x2="340" y2="132" stroke="#f8fafc" stroke-width="2.2" />
          <line x1="340" y1="132" x2="170" y2="162" stroke="#f59e0b" stroke-width="2.2" />
          <!-- Virtual extension behind mirror -->
          <line x1="340" y1="132" x2="490" y2="78" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="4 4" />
          <circle cx="490" cy="78" r="9" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-dasharray="3 2" />
          <text x="435" y="62" fill="#7dd3fc" font-size="10" font-family="monospace">镜后虚像 (x, -z) [0.0 mW]</text>
        </svg>
      `,
    };
  }
  if (chamberId === 'OPT-07') {
    return {
      interactiveReflection: false,
      html: `
        <svg viewBox="0 0 680 185" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="可旋三棱镜色散与RGB窄带滤色门蓝图">
          <text x="16" y="22" fill="#7dd3fc" font-size="11" font-family="monospace">重火石三棱镜色散 (nR=1.62 &lt; nG=1.66 &lt; nB=1.72) + RGB 窄带滤色选择性透过</text>
          <line x1="36" y1="98" x2="168" y2="98" stroke="#f8fafc" stroke-width="3.2" />
          <text x="40" y="88" fill="#e2e8f0" font-size="10" font-family="monospace">复合白光 W</text>
          <polygon points="205,40 148,144 262,144" fill="rgba(56,189,248,0.16)" stroke="#38bdf8" stroke-width="2" />
          <text x="176" y="160" fill="#7dd3fc" font-size="10" font-family="monospace">可旋 PRISM-01</text>
          <!-- R / G / B dispersed rays + Filter gates -->
          <line x1="226" y1="90" x2="430" y2="56" stroke="#ef4444" stroke-width="2.4" />
          <rect x="430" y="42" width="10" height="28" fill="#ef4444" />
          <line x1="440" y1="56" x2="575" y2="56" stroke="#ef4444" stroke-width="2.4" />
          <text x="582" y="60" fill="#fca5a5" font-size="10" font-family="monospace">REC-R 656nm</text>

          <line x1="230" y1="98" x2="430" y2="98" stroke="#22c55e" stroke-width="2.4" />
          <rect x="430" y="84" width="10" height="28" fill="#22c55e" />
          <line x1="440" y1="98" x2="575" y2="98" stroke="#22c55e" stroke-width="2.4" />
          <text x="582" y="102" fill="#86efac" font-size="10" font-family="monospace">REC-G 546nm</text>

          <line x1="234" y1="108" x2="430" y2="142" stroke="#3b82f6" stroke-width="2.4" />
          <rect x="430" y="128" width="10" height="28" fill="#3b82f6" />
          <line x1="440" y1="142" x2="575" y2="142" stroke="#3b82f6" stroke-width="2.4" />
          <text x="582" y="146" fill="#93c5fd" font-size="10" font-family="monospace">REC-B 450nm</text>
          <text x="392" y="174" fill="#cbd5e1" font-size="10" font-family="monospace">FILT-R / G / B (同色透过·异色吸收)</text>
        </svg>
      `,
    };
  }
  if (chamberId === 'OPT-05') {
    return {
      interactiveReflection: false,
      html: `
        <svg viewBox="0 0 680 185" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="50/50半透半反双路同步耦合蓝图">
          <text x="16" y="22" fill="#7dd3fc" font-size="11" font-family="monospace">50/50 半透半反分光 (SPLIT-01 @ 135°) · 透射直行 50% + 反射折转 50% 双路同步耦合</text>
          <!-- Incident beam -->
          <line x1="42" y1="104" x2="225" y2="104" stroke="#f8fafc" stroke-width="3.4" />
          <text x="52" y="92" fill="#e2e8f0" font-size="10" font-family="monospace">入射光 100% E_0</text>
          <!-- Beam splitter 135 deg -->
          <line x1="202" y1="127" x2="248" y2="81" stroke="#38bdf8" stroke-width="4" />
          <text x="170" y="146" fill="#7dd3fc" font-size="10" font-family="monospace">SPLIT-01 (SOCK-A)</text>
          <!-- Reflected North branch 50% -->
          <line x1="225" y1="104" x2="225" y2="46" stroke="#38bdf8" stroke-width="2.4" />
          <line x1="207" y1="60" x2="243" y2="32" stroke="#d4a259" stroke-width="3.5" />
          <line x1="225" y1="46" x2="535" y2="46" stroke="#22c55e" stroke-width="2.4" />
          <circle cx="545" cy="46" r="8" fill="none" stroke="#22c55e" stroke-width="2.4" />
          <text x="560" y="50" fill="#86efac" font-size="10" font-family="monospace">REC-MAIN-L (50%)</text>
          <!-- Transmitted East branch 50% -->
          <line x1="225" y1="104" x2="430" y2="104" stroke="#f59e0b" stroke-width="2.4" />
          <line x1="414" y1="88" x2="446" y2="120" stroke="#d4a259" stroke-width="3.5" />
          <line x1="430" y1="104" x2="535" y2="152" stroke="#22c55e" stroke-width="2.4" />
          <circle cx="545" cy="155" r="8" fill="none" stroke="#22c55e" stroke-width="2.4" />
          <text x="560" y="159" fill="#86efac" font-size="10" font-family="monospace">REC-MAIN-R (50%)</text>
          <text x="275" y="175" fill="#fcd34d" font-size="10" font-family="monospace">额定 3 件配额 (SPLIT-01 + MIR-01 + MIR-02) 零冗余直达 3★</text>
        </svg>
      `,
    };
  }
  if (chamberId === 'OPT-06') {
    return {
      interactiveReflection: false,
      html: `
        <svg viewBox="0 0 680 185" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="斯涅尔折射与石英全反射临界角蓝图">
          <text x="16" y="20" fill="#7dd3fc" font-size="11" font-family="monospace">斯涅尔折射 (n1·sinθ1 = n2·sinθ2) + 石英导光桥全反射 (n_q=1.54, θ_c = 40.49°)</text>
          <!-- Tank -->
          <rect x="110" y="42" width="175" height="112" rx="4" fill="rgba(14,165,233,0.16)" stroke="#38bdf8" stroke-width="2" />
          <text x="128" y="60" fill="#7dd3fc" font-size="10" font-family="monospace">屏蔽液槽 n2=1.50</text>
          <line x1="38" y1="68" x2="110" y2="96" stroke="#f8fafc" stroke-width="2.6" />
          <!-- Drained straight dashed -->
          <line x1="110" y1="96" x2="285" y2="152" stroke="rgba(148,163,184,0.55)" stroke-width="1.6" stroke-dasharray="4 4" />
          <!-- Refracted bent ray -->
          <line x1="110" y1="96" x2="285" y2="122" stroke="#38bdf8" stroke-width="2.6" />
          <line x1="285" y1="122" x2="365" y2="148" stroke="#f8fafc" stroke-width="2.4" />
          <!-- Quartz Bridge -->
          <polygon points="415,126 575,126 575,66 475,66 415,104" fill="rgba(56,189,248,0.14)" stroke="#7dd3fc" stroke-width="2" />
          <line x1="365" y1="148" x2="445" y2="85" stroke="#38bdf8" stroke-width="2.6" />
          <!-- TIR ray -->
          <line x1="445" y1="85" x2="625" y2="85" stroke="#22c55e" stroke-width="2.8" />
          <!-- Leak dashed ray -->
          <line x1="445" y1="85" x2="412" y2="42" stroke="#ef4444" stroke-width="2" stroke-dasharray="4 3" />
          <text x="418" y="46" fill="#fca5a5" font-size="9.5" font-family="monospace">θ_i=38.5°&lt;θ_c 折射漏光</text>
          <text x="462" y="106" fill="#86efac" font-size="10" font-family="monospace">θ_i=45.0°&gt;40.49° 全反射!</text>
          <text x="122" y="174" fill="#cbd5e1" font-size="10" font-family="monospace">空气入液向法线偏折；光密入空气 θ_i &gt; arcsin(1/1.54) 能量 100% 锁入晶柱</text>
        </svg>
      `,
    };
  }
  if (chamberId === 'OPT-08') {
    return {
      interactiveReflection: false,
      html: `
        <svg viewBox="0 0 680 185" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="凹凸透镜扩束准直与薄透镜F/2F聚焦点火蓝图">
          <text x="16" y="20" fill="#7dd3fc" font-size="11" font-family="monospace">凹透镜扩束绕障 + 凸透镜准直 + 主焦薄透镜 (1/u + 1/v = 1/f, f=0.80m) + Q7B 脉冲点火</text>
          <!-- Incident -->
          <line x1="28" y1="90" x2="105" y2="90" stroke="#f8fafc" stroke-width="2" />
          <line x1="28" y1="102" x2="105" y2="102" stroke="#f8fafc" stroke-width="2" />
          <!-- Slot 1 Concave -->
          <path d="M102,64 Q110,96 102,128 M112,64 Q104,96 112,128" fill="none" stroke="#38bdf8" stroke-width="2.2" />
          <text x="80" y="146" fill="#7dd3fc" font-size="9.5" font-family="monospace">凹 f=-0.6m</text>
          <!-- Central Absorber -->
          <rect x="160" y="83" width="16" height="26" fill="#1e293b" stroke="#ef4444" stroke-width="1.6" />
          <!-- Diverging around absorber to Slot 2 Convex -->
          <line x1="108" y1="90" x2="230" y2="62" stroke="#38bdf8" stroke-width="2" />
          <line x1="108" y1="102" x2="230" y2="130" stroke="#38bdf8" stroke-width="2" />
          <ellipse cx="232" cy="96" rx="6" ry="38" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" stroke-width="2" />
          <text x="205" y="148" fill="#7dd3fc" font-size="9.5" font-family="monospace">凸 f=+1.8m</text>
          <!-- Collimated to Main Focus Lens -->
          <line x1="238" y1="62" x2="435" y2="62" stroke="#f59e0b" stroke-width="2.2" />
          <line x1="238" y1="130" x2="435" y2="130" stroke="#f59e0b" stroke-width="2.2" />
          <ellipse cx="438" cy="96" rx="7" ry="42" fill="rgba(212,162,89,0.22)" stroke="#d4a259" stroke-width="2.4" />
          <text x="385" y="152" fill="#fcd34d" font-size="9.5" font-family="monospace">主凸透镜 f=0.80m (u=2.40m&gt;2F)</text>
          <!-- Converging to v = 1.20m -->
          <line x1="444" y1="62" x2="575" y2="96" stroke="#ef4444" stroke-width="2.6" />
          <line x1="444" y1="130" x2="575" y2="96" stroke="#ef4444" stroke-width="2.6" />
          <line x1="575" y1="54" x2="575" y2="138" stroke="#22c55e" stroke-width="3.2" />
          <circle cx="575" cy="96" r="7" fill="#f59e0b" />
          <text x="536" y="46" fill="#86efac" font-size="10" font-family="monospace">v=1.20m (4.0× 聚能点火!)</text>
          <text x="28" y="174" fill="#cbd5e1" font-size="10" font-family="monospace">u&lt;F 成虚像无法聚能 | u=2F (1.60m) 等大实像校准 DC-08 | u=2.40m 缩聚 4× 拉 Q7B 点火</text>
        </svg>
      `,
    };
  }

  // Default interactive reflection & dispersion diagram (OPT-01 / OPT-03 / others)
  return {
    interactiveReflection: true,
    html: `
      <div class="sf-diagram-controls">
        <span class="sf-mono" style="color:#7dd3fc;font-weight:700;">交互式光学蓝图 · 2Δφ 偏转验证</span>
        <label class="sf-mono" style="display:flex;align-items:center;gap:8px;">
          <span>镜面转角 Δφ: <strong data-el="delta-phi-label" style="color:#d4a259;">0°</strong></span>
          <input type="range" data-el="delta-phi-slider" min="-15" max="15" step="5" value="0" />
        </label>
        <span class="sf-mono" data-el="beam-shift-label" style="color:#f59e0b;">反射光偏转 2Δφ = 0°</span>
      </div>
      <svg viewBox="0 0 680 190" width="100%" style="display:block;border-radius:8px;background:#070d19;" aria-label="反射定律工程示意图">
        <g>
          <text x="16" y="20" fill="#94a3b8" font-size="11" font-family="monospace">反射定律 (r = i, Δθ_beam = 2Δφ_mirror)</text>
          <line x1="85" y1="28" x2="185" y2="128" stroke="#f8fafc" stroke-width="2.6" />
          <text x="72" y="54" fill="#cbd5e1" font-size="10" font-family="monospace">入射光</text>
          <line data-el="svg-normal" x1="185" y1="128" x2="185" y2="36" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="4 4" />
          <text data-el="svg-normal-label" x="190" y="44" fill="#38bdf8" font-size="11" font-family="monospace" font-weight="700">N</text>
          <line data-el="svg-reflected" x1="185" y1="128" x2="285" y2="28" stroke="#f59e0b" stroke-width="2.6" />
          <text data-el="svg-angle-readout" x="16" y="176" fill="#7dd3fc" font-size="11" font-family="monospace">i = 45° | r = 45° | 反射角严格等于入射角</text>
          <g data-el="svg-mirror-group" transform="rotate(0 185 128)">
            <rect x="125" y="128" width="120" height="8" rx="2" fill="#d4a259" />
            <line x1="125" y1="128" x2="245" y2="128" stroke="#38bdf8" stroke-width="2" />
          </g>
          <circle cx="185" cy="128" r="3.5" fill="#f8fafc" />
        </g>
        <line x1="355" y1="16" x2="355" y2="174" stroke="rgba(148,163,184,0.22)" stroke-dasharray="3 3" />
        <g transform="translate(370, 0)">
          <text x="12" y="20" fill="#94a3b8" font-size="11" font-family="monospace">直线传播与遮挡绕障原理</text>
          <line x1="18" y1="115" x2="118" y2="115" stroke="#f8fafc" stroke-width="2.6" />
          <rect x="160" y="88" width="32" height="54" rx="3" fill="#1e293b" stroke="#d4a259" stroke-width="1.5" />
          <text x="150" y="158" fill="#94a3b8" font-size="9" font-family="monospace">遮挡柱阴影区</text>
          <line x1="102" y1="128" x2="134" y2="102" stroke="#38bdf8" stroke-width="3" />
          <line x1="118" y1="115" x2="240" y2="48" stroke="#f59e0b" stroke-width="2.4" />
          <circle cx="246" cy="45" r="8" fill="none" stroke="#22c55e" stroke-width="2.2" />
          <text x="208" y="32" fill="#86efac" font-size="10" font-family="monospace">REC-MAIN</text>
        </g>
      </svg>
    `,
  };
}

export class ArchiveCardModal {
  private readonly backdrop: HTMLDivElement;
  private readonly kickerEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly boundKeydown: (e: KeyboardEvent) => void;
  private open = false;
  private currentChamberId = 'OPT-03';

  constructor(container: HTMLElement) {
    ensureModalStyles();
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sf-modal-backdrop';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.innerHTML = `
      <div class="sf-modal-shell">
        <div class="sf-modal-header">
          <div>
            <div class="sf-modal-kicker" data-el="modal-kicker">STARFIELD TERMINAL</div>
            <h3 class="sf-modal-title" data-el="modal-title">终端视图</h3>
          </div>
          <button type="button" class="sf-modal-close" data-el="modal-close" aria-label="关闭弹窗">×</button>
        </div>
        <div class="sf-modal-body" data-el="modal-body"></div>
      </div>
    `;
    container.appendChild(this.backdrop);

    this.kickerEl = this.backdrop.querySelector<HTMLElement>('[data-el="modal-kicker"]')!;
    this.titleEl = this.backdrop.querySelector<HTMLElement>('[data-el="modal-title"]')!;
    this.bodyEl = this.backdrop.querySelector<HTMLElement>('[data-el="modal-body"]')!;

    this.backdrop.querySelector<HTMLButtonElement>('[data-el="modal-close"]')?.addEventListener('click', () => {
      this.close();
    });

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        this.close();
      }
    });

    this.boundKeydown = (e: KeyboardEvent) => {
      if (this.open && e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    };
    window.addEventListener('keydown', this.boundKeydown);
  }

  public setCurrentChamberId(chamberId: string): void {
    this.currentChamberId = chamberId;
  }

  public isOpen(): boolean {
    return this.open;
  }

  public close(): void {
    this.open = false;
    this.backdrop.classList.remove('open');
  }

  /**
   * View 1: Unified Clear Settlement & Progress Briefing Card (driven by HELIOS_BRIEFING_CARDS).
   */
  public showClearBriefing(data: ClearBriefingData, actions: ClearBriefingActions = {}): void {
    this.currentChamberId = data.chamberId;
    const entry = getHeliosChamberEntry(data.chamberId);
    const briefing = getHeliosBriefingCard(data.chamberId);
    const bbSpec = getHeliosBlackBox(data.chamberId);

    const completed = data.towerCompletedCount ?? entry?.index ?? 1;
    const total = data.towerTotalCount ?? 8;
    const errStr = data.mainErrorMm !== undefined ? `${data.mainErrorMm.toFixed(3)} mm` : '0.000 mm';
    const isFinale = Boolean(data.isChapterFinale || !briefing);

    this.kickerEl.textContent = isFinale
      ? `HELIOS ARRAY // 8/8 全舱并网达成 · 第一章终章工程结算`
      : `HELIOS ARRAY // ${data.chamberId} ${entry?.config.title ?? ''} · 并网结算简报`;
    this.titleEl.textContent = isFinale
      ? `《赫利俄斯·光子阵列》全章贯通 · 本舱 ${data.stars} / 3 星`
      : `主链路并网锁定 · 获得 ${data.stars} / 3 星工程评级`;

    const labels = data.starLabels ?? ['1 星 · 主线贯通', '2 星 · 规范达标', '3 星 · 精密高效'];
    const descs = data.starDescs ?? [
      `主接收靶稳定锁定（光轴误差 ${errStr}）。`,
      data.zeroOverload ? '全程符合安全与器材规范。' : '存在误探或超额损耗，可重试优化。',
      data.stars === 3 ? `达成三星精密评级（步数 ${data.stepsUsed}）。` : '未满足三星时效或校准条件，可重新挑战。',
    ];
    const earned = data.starEarned ?? [true, data.stars >= 2, data.stars >= 3];

    const segHtml = Array.from({ length: total }, (_, idx) => {
      const lit = idx < completed ? 'lit' : '';
      return `<div class="sf-tower-seg ${lit}" title="OPT-0${idx + 1}"></div>`;
    }).join('');

    const bbCode = bbSpec?.dcCode ?? 'DC-01';
    const bbTitle = bbSpec?.title ?? '工程黑匣子';

    const telegraphHtml = briefing
      ? `
        <div class="sf-telegraph-box">
          <div class="sf-telegraph-title sf-mono">${briefing.completedHeader} · ${briefing.progressLabel}</div>
          <div class="sf-telegraph-text">${briefing.completedSummary}</div>
          <div class="sf-telegraph-title sf-mono" style="margin-top:4px;color:#fcd34d;">${briefing.nextHeader}</div>
          <div class="sf-telegraph-text">${briefing.nextObjective}</div>
          <div class="sf-telegraph-text" style="color:#bae6fd;font-weight:600;">ARI-07：“${briefing.voiceLine}”</div>
        </div>
      `
      : `
        <div class="sf-finale-banner">
          <div class="sf-telegraph-title sf-mono" style="color:#fef3c7;font-size:13px;">
            ★ 第一章《赫利俄斯·光子阵列》全阵列 100% 主焦并网达成
          </div>
          <div class="sf-telegraph-text" style="color:#e2e8f0;">
            八座光学实验舱高能激光已在中央聚变主焦靶完成 4.0× 相干点火，启动电力正通过平流层天顶母线输往二号声学港！
          </div>
          <div class="sf-finale-metrics sf-mono">
            <div class="sf-finale-metric">
              <div style="font-size:10px;color:#94a3b8;">并网实验舱</div>
              <div style="font-size:16px;font-weight:700;color:#4ade80;">${completed} / ${total}</div>
            </div>
            <div class="sf-finale-metric">
              <div style="font-size:10px;color:#94a3b8;">全章工程星级</div>
              <div style="font-size:16px;font-weight:700;color:#f59e0b;">${data.totalChapterStars ?? data.stars} / ${data.maxChapterStars ?? 24} ★</div>
            </div>
            <div class="sf-finale-metric">
              <div style="font-size:10px;color:#94a3b8;">拓星者黑匣子</div>
              <div style="font-size:16px;font-weight:700;color:#38bdf8;">${data.unlockedBlackBoxCount ?? (data.blackBoxUnlocked ? 1 : 0)} / ${data.totalBlackBoxCount ?? 8} ◆</div>
            </div>
          </div>
        </div>
      `;

    const nextBtnHtml = isFinale
      ? `<button type="button" class="sf-btn sf-btn-primary" data-action="finale-cutscene">${data.nextActionLabel ?? '▶ 启动主塔破云推进协议'}</button>`
      : data.hasPlayableNext
        ? `<button type="button" class="sf-btn sf-btn-primary" data-action="next-chamber">${data.nextActionLabel ?? '▶ 前往下一舱 >>'}</button>`
        : `<button type="button" class="sf-btn sf-btn-primary" data-action="open-nav">${data.nextActionLabel ?? '◎ 打开章节舱室导航'}</button>`;

    this.bodyEl.innerHTML = `
      <div class="sf-stars-row">
        ${[0, 1, 2]
          .map(
            (i) => `
          <div class="sf-star-card ${earned[i] ? 'earned' : ''}">
            <div class="sf-star-head">
              <span>${escHtml(labels[i])}</span>
              <span class="sf-star-icon">★</span>
            </div>
            <div class="sf-star-desc">${escHtml(descs[i])}</div>
          </div>
        `,
          )
          .join('')}
      </div>

      <div class="sf-briefing-grid">
        <div class="sf-info-box">
          <div class="sf-info-label sf-mono">DATA CORE · 隐藏黑匣子状态</div>
          <div class="sf-blackbox-badge ${data.blackBoxUnlocked ? 'unlocked' : ''}">
            <div>
              <div class="sf-mono" style="font-size:12px;font-weight:700;color:${data.blackBoxUnlocked ? '#7dd3fc' : '#cbd5e1'}">
                ${bbCode}《${bbTitle}》
              </div>
              <div style="font-size:11px;color:#94a3b8;margin-top:2px;">
                ${
                  data.blackBoxUnlocked
                    ? '已解封并永久归档至深空日志'
                    : data.blackBoxHint ?? '未解封 · 可留在舱内探索分支物理链路激活'
                }
              </div>
            </div>
            ${
              data.blackBoxUnlocked
                ? `<button type="button" class="sf-btn sf-btn-sapphire" data-action="open-blackbox" style="padding:5px 10px;font-size:11px;">查阅日志</button>`
                : `<span class="sf-mono" style="font-size:11px;color:#38bdf8;">LOCKED</span>`
            }
          </div>
        </div>

        <div class="sf-info-box">
          <div class="sf-info-label sf-mono">赫利俄斯中央主塔并网进度 · ${completed}/${total}</div>
          <div class="sf-tower-segments">${segHtml}</div>
          <div style="font-size:11px;color:#94a3b8;">
            本舱光束已并入中央聚变主塔母线（操作步数 ${data.stepsUsed}）。
          </div>
        </div>
      </div>

      ${telegraphHtml}

      <div class="sf-modal-actions">
        <button type="button" class="sf-btn" data-action="retry-three-star">重试冲 3 星</button>
        <button type="button" class="sf-btn sf-btn-sapphire" data-action="open-archive">物理工程图鉴卡</button>
        <button type="button" class="sf-btn" data-action="stay-explore">留舱探索</button>
        ${nextBtnHtml}
      </div>
    `;

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="next-chamber"]')?.addEventListener('click', () => {
      this.close();
      actions.onNextChamber?.();
    });

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="finale-cutscene"]')?.addEventListener('click', () => {
      if (actions.onTriggerChapterFinaleCutscene) {
        actions.onTriggerChapterFinaleCutscene();
      } else {
        this.close();
        actions.onOpenChapterNav?.();
      }
    });

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="open-nav"]')?.addEventListener('click', () => {
      this.close();
      actions.onOpenChapterNav?.();
    });

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="open-archive"]')?.addEventListener('click', () => {
      if (actions.onOpenArchive) {
        actions.onOpenArchive();
      } else {
        this.showArchiveCard(data.chamberId);
      }
    });

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="stay-explore"]')?.addEventListener('click', () => {
      this.close();
      actions.onStayExplore?.();
    });

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="retry-three-star"]')?.addEventListener('click', () => {
      this.close();
      actions.onRetryThreeStar?.();
    });

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="open-blackbox"]')?.addEventListener('click', () => {
      if (actions.onOpenBlackBox) {
        actions.onOpenBlackBox();
      } else {
        this.showBlackBoxLog(data.chamberId);
      }
    });

    this.openModal();
  }

  /**
   * View 2: Deep-Space Physics Engineering Archive Card (CARD-OPT-01 ~ CARD-OPT-08) with 8/8 cross-chamber switcher.
   */
  public showArchiveCard(chamberId = this.currentChamberId, unlockedChambers?: Iterable<string>): void {
    this.currentChamberId = chamberId;
    const unlockedSet = unlockedChambers ? new Set(unlockedChambers) : null;
    const card = getHeliosArchiveCard(chamberId) ?? getHeliosArchiveCard('OPT-03')!;
    const diagram = buildArchiveDiagramSvg(card.chamberId);
    const unlockedCount = unlockedSet
      ? HELIOS_CHAMBERS.filter((c) => unlockedSet.has(c.chamberId)).length
      : HELIOS_CHAMBERS.length;

    this.kickerEl.textContent = `${card.cardId} // 深空物理工程图鉴库 (${card.chamberId} · 已收录 ${unlockedCount}/8)`;
    this.titleEl.textContent = card.title;

    const tabsHtml = HELIOS_CHAMBERS.map((c) => {
      const isAct = c.chamberId === card.chamberId;
      const isUnl = !unlockedSet || unlockedSet.has(c.chamberId);
      const shortNum = c.chamberId.replace('OPT-', '');
      return `<button type="button" class="sf-tab-pill sf-mono ${isAct ? 'active' : ''} ${isUnl ? 'unlocked' : ''}" data-archive-tab="${c.chamberId}" title="${c.chamberId} ${c.config.title}">${isUnl ? '✓' : '·'} ${shortNum}</button>`;
    }).join('');

    this.bodyEl.innerHTML = `
      <div class="sf-collection-tabs" role="tablist" aria-label="全章8张物理图鉴切换">${tabsHtml}</div>

      <div class="sf-diagram-panel">
        ${diagram.html}
      </div>

      <div class="sf-law-grid">
        <div class="sf-law-card">
          <h4>1. 核心物理定律 · ${escHtml(card.subtitle)}</h4>
          <p>${escHtml(card.coreLaw)}</p>
          <p class="sf-mono" style="color:#7dd3fc;font-weight:700;margin-top:4px;">${escHtml(card.formula)}</p>
        </div>
        <div class="sf-law-card">
          <h4>2. 阵列工程应用解析</h4>
          <p>${escHtml(card.engineeringSummary)}</p>
        </div>
      </div>

      <div class="sf-pitfall-box">
        <div class="sf-pitfall-title sf-mono">ENGINEERING PITFALLS // 典型科学误区警示</div>
        ${card.pitfalls
          .map((p, idx) => `<div class="sf-pitfall-item"><strong>误区 ${idx + 1}：</strong>${escHtml(p)}</div>`)
          .join('')}
      </div>

      <div class="sf-modal-actions">
        <button type="button" class="sf-btn sf-btn-primary" data-action="close-archive">返回舱室</button>
      </div>
    `;

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-archive-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.archiveTab;
        if (nextId) {
          this.showArchiveCard(nextId, unlockedSet ?? undefined);
        }
      });
    });

    if (diagram.interactiveReflection) {
      const slider = this.bodyEl.querySelector<HTMLInputElement>('[data-el="delta-phi-slider"]');
      const deltaLabel = this.bodyEl.querySelector<HTMLElement>('[data-el="delta-phi-label"]');
      const shiftLabel = this.bodyEl.querySelector<HTMLElement>('[data-el="beam-shift-label"]');
      const mirrorGroup = this.bodyEl.querySelector<SVGGElement>('[data-el="svg-mirror-group"]');
      const normalLine = this.bodyEl.querySelector<SVGLineElement>('[data-el="svg-normal"]');
      const normalText = this.bodyEl.querySelector<SVGTextElement>('[data-el="svg-normal-label"]');
      const reflectedLine = this.bodyEl.querySelector<SVGLineElement>('[data-el="svg-reflected"]');
      const angleReadout = this.bodyEl.querySelector<SVGTextElement>('[data-el="svg-angle-readout"]');

      const updateDiagram = (deltaPhiDeg: number) => {
        if (deltaLabel) deltaLabel.textContent = `${deltaPhiDeg >= 0 ? '+' : ''}${deltaPhiDeg}°`;
        if (shiftLabel) shiftLabel.textContent = `反射光偏转 2Δφ = ${deltaPhiDeg >= 0 ? '+' : ''}${deltaPhiDeg * 2}°`;
        if (mirrorGroup) mirrorGroup.setAttribute('transform', `rotate(${deltaPhiDeg} 185 128)`);

        const cx = 185;
        const cy = 128;
        const normalRad = ((-90 + deltaPhiDeg) * Math.PI) / 180;
        const nx = cx + Math.cos(normalRad) * 92;
        const ny = cy + Math.sin(normalRad) * 92;
        if (normalLine) {
          normalLine.setAttribute('x2', nx.toFixed(1));
          normalLine.setAttribute('y2', ny.toFixed(1));
        }
        if (normalText) {
          normalText.setAttribute('x', (nx + 5).toFixed(1));
          normalText.setAttribute('y', (ny + 4).toFixed(1));
        }

        const reflRad = ((-45 + 2 * deltaPhiDeg) * Math.PI) / 180;
        const rx = cx + Math.cos(reflRad) * 135;
        const ry = cy + Math.sin(reflRad) * 135;
        if (reflectedLine) {
          reflectedLine.setAttribute('x2', rx.toFixed(1));
          reflectedLine.setAttribute('y2', ry.toFixed(1));
        }

        const incidenceDeg = 45 + deltaPhiDeg;
        if (angleReadout) {
          angleReadout.textContent = `i = ${incidenceDeg}° | r = ${incidenceDeg}° | 反射角严格等于入射角`;
        }
      };

      slider?.addEventListener('input', () => updateDiagram(Number(slider.value)));
      updateDiagram(0);
    }

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="close-archive"]')?.addEventListener('click', () => {
      this.close();
    });

    this.openModal();
  }

  /**
   * View 3: Pathfinder BlackBox Data Core Terminal (DC-01 ~ DC-08) with 8/8 cross-chamber switcher.
   */
  public showBlackBoxLog(
    chamberIdOrCode = this.currentChamberId,
    onPlayVoice?: (voiceId: string) => void,
    unlockedBlackBoxes?: Iterable<string>,
  ): void {
    const bb = getHeliosBlackBox(chamberIdOrCode) ?? getHeliosBlackBox('OPT-03')!;
    const unlockedSet = unlockedBlackBoxes ? new Set(unlockedBlackBoxes) : null;
    const isThisUnlocked =
      !unlockedSet || unlockedSet.has(bb.runtimeId) || unlockedSet.has(bb.dcCode) || unlockedSet.has(bb.chamberId);
    const unlockedCount = unlockedSet
      ? HELIOS_CHAMBERS.filter((c) => {
          const item = getHeliosBlackBox(c.chamberId);
          return item ? unlockedSet.has(item.runtimeId) || unlockedSet.has(item.dcCode) : false;
        }).length
      : HELIOS_CHAMBERS.length;

    this.kickerEl.textContent = `DATA CORE // 拓星者工程黑匣子库 · ${bb.dcCode} (已解码 ${unlockedCount}/8)`;
    this.titleEl.textContent = isThisUnlocked
      ? `《${bb.title}》 · 加密全息档案`
      : `${bb.dcCode} · 待解码数据核 (${bb.chamberId})`;

    const tabsHtml = HELIOS_CHAMBERS.map((c) => {
      const item = getHeliosBlackBox(c.chamberId)!;
      const isAct = item.dcCode === bb.dcCode;
      const unl = !unlockedSet || unlockedSet.has(item.runtimeId) || unlockedSet.has(item.dcCode);
      return `<button type="button" class="sf-tab-pill sf-mono ${isAct ? 'active' : ''} ${unl ? 'unlocked' : ''}" data-bb-tab="${item.chamberId}" title="${item.dcCode} (${c.chamberId})">${unl ? '◆' : '🔒'} ${item.dcCode.replace('DC-', '')}</button>`;
    }).join('');

    const replayBtnHtml =
      isThisUnlocked && bb.voiceId
        ? `<button type="button" class="sf-btn sf-btn-sapphire sf-mono" data-action="replay-vo">▶ 重播全息语音 [${bb.voiceId}]</button>`
        : '';

    const contentHtml = isThisUnlocked
      ? `
        <div class="sf-log-meta sf-mono">
          <span>所属舱室：${bb.chamberId}</span>
          <span>记录源：${bb.author}</span>
          <span>时间锚点：${bb.timestampAnchor}</span>
        </div>
        <div class="sf-log-transcript">
          <p style="margin:0;">“${bb.transcript}”</p>
        </div>
      `
      : `
        <div class="sf-log-meta sf-mono" style="border-color:rgba(148,163,184,0.3);color:#94a3b8;">
          <span>所属舱室：${bb.chamberId} (${getHeliosChamberEntry(bb.chamberId)?.config.title ?? ''})</span>
          <span>档案状态：ENCRYPTED // 尚未在舱内触发物理分支链路</span>
        </div>
        <div class="sf-log-transcript" style="border-left-color:#64748b;color:#94a3b8;">
          <p style="margin:0;">该枚拓星者黑匣子仍处于光学锁定态。前往 [${bb.chamberId}] 探索隐藏分支光路或等大定标位即可永久解封归档。</p>
        </div>
      `;

    this.bodyEl.innerHTML = `
      <div class="sf-collection-tabs" role="tablist" aria-label="全章8枚黑匣子切换">${tabsHtml}</div>
      ${contentHtml}
      <div class="sf-modal-actions">
        ${replayBtnHtml}
        <button type="button" class="sf-btn sf-btn-primary" data-action="close-log">归档并返回</button>
      </div>
    `;

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-bb-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetChamber = btn.dataset.bbTab;
        if (!targetChamber) return;
        const targetBb = getHeliosBlackBox(targetChamber);
        const targetUnl =
          !unlockedSet ||
          (targetBb && (unlockedSet.has(targetBb.runtimeId) || unlockedSet.has(targetBb.dcCode)));
        if (targetUnl && targetBb?.voiceId && onPlayVoice) {
          onPlayVoice(targetBb.voiceId);
        }
        this.showBlackBoxLog(targetChamber, onPlayVoice, unlockedSet ?? undefined);
      });
    });

    if (isThisUnlocked && bb.voiceId && onPlayVoice) {
      this.bodyEl.querySelector<HTMLButtonElement>('[data-action="replay-vo"]')?.addEventListener('click', () => {
        onPlayVoice(bb.voiceId!);
      });
    }

    this.bodyEl.querySelector<HTMLButtonElement>('[data-action="close-log"]')?.addEventListener('click', () => {
      this.close();
    });

    this.openModal();
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeydown);
    this.backdrop.remove();
  }

  private openModal(): void {
    this.open = true;
    this.backdrop.classList.add('open');
  }
}

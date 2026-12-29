/**
 * Starfield V2.0 — Aerospace Optical Theodolite HUD (Q23B / Q8B / Q25 / M2-2 Multi-Chamber)
 * Pure lightweight DOM + inline SVG + scoped CSS. Keeps >=90% 3D viewport unobstructed.
 */

import type { VoiceSubtitleEvent } from '../audio/scifi-audio-engine';
import type { Q25ControlMode, QualityTier, SyncStatus } from '../core/types/save-contract';

export type CountdownVisualPhase = 'disabled' | 'standby' | 'active' | 'warning' | 'critical' | 'venting';

export interface HudChamberNavItem {
  chamberId: string;
  code: string;
  title: string;
  playable: boolean;
  pendingTag?: string;
  cleared: boolean;
  stars: 0 | 1 | 2 | 3;
  blackBoxUnlocked: boolean;
}

export type HudSpecialDeckState =
  | {
      kind: 'pinhole';
      sourceDeg: number;
      apertureIndex: number; // 0=圆孔-小, 1=三角孔-小, 2=方孔-大
      vMeters: number;
      magnification: number;
      isSharp: boolean;
      screenDetent: number;
      maxScreenDetent: number;
    }
  | {
      kind: 'mirror_wall';
      selectedPieceId: string; // 'BEACON-01' | 'BEACON-02' | 'BEACON-03' | 'CAL-STAKE-01'
      pieceSlots: Record<string, string>;
      matchedCount: number;
      rearScreenPlaced: boolean;
    }
  | {
      kind: 'dispersion_filter';
      prismDeg: number;
      filters: Array<{ id: string; label: string; mode: 'ALL' | 'R' | 'G' | 'B'; blocked: boolean }>;
    }
  | {
      kind: 'q6b_splitter';
      mountedCount: number;
      ratedQuota: number;
      selectedDeviceId: string;
      devices: Array<{
        id: string;
        shortLabel: string;
        mountedSocketId: string | null;
        angleDeg: number;
        isRedundant?: boolean;
      }>;
      sockets: Array<{ id: string; occupantId: string | null }>;
    }
  | {
      kind: 'refract_tir';
      tankFilled: boolean;
      mir1Deg: number;
      mir2Deg: number;
      quartzEntered: boolean;
      quartzLeaked: boolean;
      tirCount: number;
      internalAngleDeg: number | null;
      criticalAngleDeg: number;
    }
  | {
      kind: 'lens_pulse';
      slot1Lens: 'empty' | 'concave' | 'convex';
      slot2Lens: 'empty' | 'concave' | 'convex';
      bypassedAbsorber: boolean;
      collimated: boolean;
      uMeters: number;
      uDetent: number;
      uMaxDetent: number;
      dMeters: number;
      vTargetMeters: number;
      dDetent: number;
      dMaxDetent: number;
      imageType: string;
      fluxMultiplier: number;
      focusAligned: boolean;
      equal2FCalibrated: boolean;
      pulseAttempts: number;
    };

export interface HudState {
  chamberId: string;
  chamberCode: string;
  chamberTitle: string;
  compassHeadingDeg: number;
  cameraMode: 'panorama' | 'macro';
  focusedDeviceId: string | null;
  focusedDeviceLabel: string | null;
  focusedAngleDeg: number | null;
  countdownSeconds: number;
  countdownTotalSeconds: number;
  countdownPhase: CountdownVisualPhase;
  ventingRemainingSec: number;
  overloadLocked: boolean;
  overloadRemainingSec: number;
  syncStatus: SyncStatus;
  syncAccountMask?: string | null;
  syncPendingCount?: number;
  syncTooltip?: string | null;
  hintTier: 0 | 1 | 2 | 3;
  hintCooldownSec: number;
  arEnabled: boolean;
  q25Mode: Q25ControlMode;
  q25Damping: number;
  q25Sensitivity: number;
  activeManipAction: 'dial_ring' | 'frame_drag' | null;
  activeManipDragging: boolean;
  qualityTier: QualityTier;
  muted: boolean;
  archiveUnlocked: boolean;
  blackBoxUnlocked: boolean;
  blackBoxCode: string;
  chapterCompletedCount: number;
  chapterTotalCount: number;
  chapterNavItems: HudChamberNavItem[];
  opt08Cleared?: boolean;
  specialDeck: HudSpecialDeckState | null;
}

export interface HudCallbacks {
  onExitMacro: () => void;
  onStepAngle: (deltaDeg: number) => void;
  onToggleAr: () => void;
  onRequestHint: () => void;
  onChangeQ25Mode: (mode: Q25ControlMode) => void;
  onChangeQ25Damping: (damping: number) => void;
  onChangeQ25Sensitivity: (sensitivity: number) => void;
  onChangeQualityTier: (tier: QualityTier) => void;
  onToggleMute: () => void;
  onOpenArchive: () => void;
  onOpenBlackBox?: () => void;
  onReplayIntro?: () => void;
  onReplayTransition1?: () => void;
  onResetChamber: () => void;
  onSelectChamber?: (chamberId: string) => void;
  onSpecialControlAction?: (action: string, value?: number | string) => void;
  onSyncBadgeClick?: () => void;
  onOpenAccountTerminal?: () => void;
}

const DEFAULT_HUD_STATE: HudState = {
  chamberId: 'OPT-01',
  chamberCode: 'OPT-01',
  chamberTitle: '晨昏定日台',
  compassHeadingDeg: 210,
  cameraMode: 'panorama',
  focusedDeviceId: null,
  focusedDeviceLabel: null,
  focusedAngleDeg: null,
  countdownSeconds: 0,
  countdownTotalSeconds: 0,
  countdownPhase: 'disabled',
  ventingRemainingSec: 0,
  overloadLocked: false,
  overloadRemainingSec: 0,
  syncStatus: 'local_only',
  syncAccountMask: null,
  syncPendingCount: 0,
  syncTooltip: null,
  hintTier: 0,
  hintCooldownSec: 0,
  arEnabled: false,
  q25Mode: 'hybrid',
  q25Damping: 0.18,
  q25Sensitivity: 1.2,
  activeManipAction: null,
  activeManipDragging: false,
  qualityTier: 'desktop_high',
  muted: false,
  archiveUnlocked: false,
  blackBoxUnlocked: false,
  blackBoxCode: 'DC-01',
  chapterCompletedCount: 0,
  chapterTotalCount: 8,
  chapterNavItems: [],
  specialDeck: null,
};

const STYLE_ID = 'sf-theodolite-hud-styles';

function ensureHudStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.sf-hud-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 30;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  color: #e2e8f0;
  user-select: none;
  -webkit-user-select: none;
}

.sf-hud-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.sf-hud-panel {
  pointer-events: auto;
  background: linear-gradient(160deg, rgba(17, 24, 39, 0.88), rgba(30, 41, 59, 0.82));
  border: 1px solid rgba(212, 162, 89, 0.34);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

/* ─── Top-Left Compass, Chapter Selector & Macro Exit ─── */
.sf-hud-tl {
  position: absolute;
  top: 16px;
  left: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.sf-compass-badge {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 14px 6px 8px;
  border-radius: 999px;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.sf-compass-badge:hover {
  border-color: rgba(56, 189, 248, 0.72);
}

.sf-compass-dial {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
}

.sf-compass-needle {
  transform-origin: 20px 20px;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.sf-chamber-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
  text-align: left;
}

.sf-chamber-code-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sf-chamber-code {
  font-size: 10px;
  letter-spacing: 0.14em;
  color: #d4a259;
  font-weight: 700;
}

.sf-tower-mini-pill {
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.15);
  border: 1px solid rgba(56, 189, 248, 0.42);
  color: #7dd3fc;
}

.sf-chamber-title {
  font-size: 13px;
  font-weight: 600;
  color: #f8fafc;
  letter-spacing: 0.04em;
}

.sf-nav-chevron {
  font-size: 11px;
  color: #94a3b8;
  margin-left: 2px;
  transition: transform 0.18s ease;
}

.sf-compass-badge.open .sf-nav-chevron {
  transform: rotate(180deg);
  color: #38bdf8;
}

/* ─── Chapter Navigation Drawer ─── */
.sf-chapter-drawer {
  display: none;
  width: 326px;
  padding: 12px;
  border-radius: 12px;
  flex-direction: column;
  gap: 10px;
}

.sf-chapter-drawer.open {
  display: flex;
}

.sf-drawer-head {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.sf-drawer-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #cbd5e1;
}

.sf-drawer-bars {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 3px;
}

.sf-drawer-bar {
  height: 6px;
  border-radius: 2px;
  background: rgba(148, 163, 184, 0.2);
}

.sf-drawer-bar.lit {
  background: linear-gradient(90deg, #d4a259, #38bdf8);
  box-shadow: 0 0 6px rgba(56, 189, 248, 0.4);
}

.sf-chamber-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 330px;
  overflow-y: auto;
}

.sf-chamber-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 23, 42, 0.65);
  color: #e2e8f0;
  font-size: 12px;
  cursor: pointer;
  text-align: left;
  transition: all 0.14s ease;
}

.sf-chamber-item:hover:not(:disabled) {
  border-color: rgba(56, 189, 248, 0.65);
  background: rgba(56, 189, 248, 0.12);
}

.sf-chamber-item.current {
  border-color: rgba(212, 162, 89, 0.85);
  background: linear-gradient(90deg, rgba(212, 162, 89, 0.2), rgba(15, 23, 42, 0.78));
}

.sf-chamber-item:disabled {
  opacity: 0.48;
  cursor: not-allowed;
  background: rgba(15, 23, 42, 0.4);
}

.sf-chamber-item-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sf-chamber-item-code {
  font-size: 10px;
  color: #d4a259;
  font-weight: 700;
}

.sf-chamber-item-right {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
}

.sf-pending-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(51, 65, 85, 0.7);
  border: 1px solid rgba(148, 163, 184, 0.3);
  color: #94a3b8;
}

.sf-stars-mini {
  color: #475569;
  letter-spacing: 1px;
}

.sf-stars-mini .on {
  color: #f59e0b;
}

.sf-bb-mini {
  font-size: 10px;
  color: #334155;
}

.sf-bb-mini.on {
  color: #38bdf8;
  text-shadow: 0 0 6px rgba(56, 189, 248, 0.55);
}

.sf-macro-return-bar {
  display: none;
  align-items: center;
  gap: 10px;
  padding: 6px 12px 6px 8px;
  border-radius: 10px;
  border-color: rgba(56, 189, 248, 0.45);
}

.sf-macro-return-bar.visible {
  display: flex;
}

.sf-exit-macro-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.55);
  color: #e0f2fe;
  border-radius: 7px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.12s ease;
}

.sf-exit-macro-btn:hover {
  background: rgba(56, 189, 248, 0.26);
}

.sf-kbd-tag {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #94a3b8;
}

.sf-macro-focus-readout {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
  color: #cbd5e1;
}

.sf-macro-focus-angle {
  font-size: 14px;
  font-weight: 700;
  color: #d4a259;
}

/* ─── Top-Right Engineering Status Strip & Gear Menu ─── */
.sf-hud-tr {
  position: absolute;
  top: 16px;
  right: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.sf-status-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 12px;
}

.sf-countdown-ring-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 2px 8px 2px 4px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.22);
}

.sf-countdown-ring-wrap[data-phase="disabled"] {
  border-color: rgba(52, 211, 153, 0.42);
}

.sf-countdown-ring-wrap[data-phase="standby"] {
  border-color: rgba(56, 189, 248, 0.45);
  animation: sf-pulse-cyan 2.2s ease-in-out infinite;
}

.sf-countdown-ring-wrap[data-phase="warning"] {
  border-color: rgba(245, 158, 11, 0.65);
}

.sf-countdown-ring-wrap[data-phase="critical"] {
  border-color: rgba(239, 68, 68, 0.85);
  animation: sf-pulse-red 0.85s ease-in-out infinite;
}

.sf-countdown-ring-wrap[data-phase="venting"] {
  border-color: rgba(56, 189, 248, 0.85);
  background: rgba(14, 116, 144, 0.32);
}

.sf-countdown-svg {
  width: 26px;
  height: 26px;
  transform: rotate(-90deg);
}

.sf-countdown-text {
  display: flex;
  flex-direction: column;
  line-height: 1.05;
}

.sf-countdown-time {
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}

.sf-countdown-sub {
  font-size: 9px;
  letter-spacing: 0.08em;
  color: #94a3b8;
}

.sf-countdown-ring-wrap[data-phase="disabled"] .sf-countdown-time {
  color: #6ee7b7;
}
.sf-countdown-ring-wrap[data-phase="disabled"] .sf-countdown-sub {
  color: #34d399;
}

.sf-countdown-ring-wrap[data-phase="standby"] .sf-countdown-time,
.sf-countdown-ring-wrap[data-phase="standby"] .sf-countdown-sub {
  color: #38bdf8;
}

.sf-countdown-ring-wrap[data-phase="warning"] .sf-countdown-time {
  color: #f59e0b;
}

.sf-countdown-ring-wrap[data-phase="critical"] .sf-countdown-time {
  color: #f87171;
}

.sf-countdown-ring-wrap[data-phase="venting"] .sf-countdown-time,
.sf-countdown-ring-wrap[data-phase="venting"] .sf-countdown-sub {
  color: #7dd3fc;
}

.sf-venting-banner {
  display: none;
  pointer-events: none;
  padding: 5px 12px;
  border-radius: 8px;
  background: rgba(8, 47, 73, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.7);
  color: #bae6fd;
  font-size: 11px;
  letter-spacing: 0.04em;
  box-shadow: 0 4px 16px rgba(56, 189, 248, 0.22);
}

.sf-venting-banner.visible {
  display: block;
}

.sf-overload-led {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(16, 185, 129, 0.35);
  color: #34d399;
}

.sf-overload-led.locked {
  border-color: rgba(239, 68, 68, 0.8);
  color: #fca5a5;
  background: rgba(127, 29, 29, 0.55);
  animation: sf-pulse-red 0.7s ease-in-out infinite;
}

.sf-led-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 8px #10b981;
}

.sf-overload-led.locked .sf-led-dot {
  background: #ef4444;
  box-shadow: 0 0 8px #ef4444;
}

.sf-bb-pill-btn {
  display: none;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 700;
  background: rgba(14, 116, 144, 0.38);
  border: 1px solid rgba(56, 189, 248, 0.75);
  color: #e0f2fe;
  cursor: pointer;
}

.sf-bb-pill-btn.visible {
  display: inline-flex;
}

.sf-bb-pill-btn:hover {
  background: rgba(14, 116, 144, 0.58);
}

.sf-sync-capsule {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.34);
  color: #cbd5e1;
  cursor: pointer;
  transition: all 0.16s ease;
}

.sf-sync-capsule:hover {
  border-color: rgba(56, 189, 248, 0.75);
  background: rgba(14, 116, 144, 0.28);
}

.sf-sync-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #94a3b8;
  flex-shrink: 0;
}

.sf-sync-capsule[data-status="synced"] {
  border-color: rgba(52, 211, 153, 0.55);
  color: #a7f3d0;
  background: rgba(6, 78, 59, 0.35);
}
.sf-sync-capsule[data-status="synced"] .sf-sync-dot {
  background: #34d399;
  box-shadow: 0 0 6px #34d399;
}

.sf-sync-capsule[data-status="syncing"] {
  border-color: rgba(56, 189, 248, 0.72);
  color: #bae6fd;
  background: rgba(14, 116, 144, 0.35);
}
.sf-sync-capsule[data-status="syncing"] .sf-sync-dot {
  background: #38bdf8;
  box-shadow: 0 0 8px #38bdf8;
}

.sf-sync-capsule[data-status="offline_queued"] {
  border-color: rgba(245, 158, 11, 0.78);
  color: #fde68a;
  background: rgba(120, 53, 15, 0.42);
}
.sf-sync-capsule[data-status="offline_queued"] .sf-sync-dot {
  background: #f59e0b;
  box-shadow: 0 0 7px #f59e0b;
}

.sf-sync-capsule[data-status="auth_expired"] {
  border-color: rgba(251, 146, 60, 0.88);
  color: #ffedd5;
  background: rgba(154, 52, 18, 0.5);
  animation: sf-pulse-cyan 1.8s ease-in-out infinite;
}
.sf-sync-capsule[data-status="auth_expired"] .sf-sync-dot {
  background: #fb923c;
  box-shadow: 0 0 8px #fb923c;
}

.sf-sync-capsule[data-status="conflict"] {
  border-color: rgba(248, 113, 113, 0.9);
  color: #fecaca;
  background: rgba(127, 29, 29, 0.58);
  animation: sf-pulse-red 1.1s ease-in-out infinite;
}
.sf-sync-capsule[data-status="conflict"] .sf-sync-dot {
  background: #ef4444;
  box-shadow: 0 0 8px #ef4444;
}

.sf-gear-btn {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(212, 162, 89, 0.42);
  color: #d4a259;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.2s ease;
}

.sf-gear-btn:hover {
  background: rgba(212, 162, 89, 0.16);
}

.sf-gear-btn.open svg {
  transform: rotate(60deg);
}

.sf-gear-btn svg {
  transition: transform 0.22s ease;
}

.sf-gear-menu {
  display: none;
  width: 286px;
  padding: 12px 14px;
  border-radius: 12px;
  flex-direction: column;
  gap: 11px;
}

.sf-gear-menu.open {
  display: flex;
}

.sf-menu-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sf-menu-label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #94a3b8;
  letter-spacing: 0.04em;
}

.sf-menu-label strong {
  color: #d4a259;
  font-weight: 600;
}

.sf-seg-group {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.sf-seg-btn {
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(15, 23, 42, 0.65);
  color: #cbd5e1;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.sf-seg-btn.active {
  border-color: rgba(212, 162, 89, 0.8);
  background: rgba(212, 162, 89, 0.2);
  color: #fef3c7;
  font-weight: 600;
}

.sf-slider {
  width: 100%;
  accent-color: #d4a259;
  cursor: pointer;
  height: 4px;
}

.sf-menu-divider {
  height: 1px;
  background: rgba(148, 163, 184, 0.16);
}

.sf-menu-actions {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 6px;
}

.sf-action-btn {
  padding: 6px 6px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.72);
  color: #e2e8f0;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.sf-action-btn:hover {
  border-color: rgba(56, 189, 248, 0.55);
  background: rgba(56, 189, 248, 0.14);
}

.sf-action-btn.danger:hover {
  border-color: rgba(239, 68, 68, 0.65);
  background: rgba(239, 68, 68, 0.16);
  color: #fecaca;
}

/* ─── Bottom-Center Special Chamber Instrument Deck (OPT-02 / 04 / 07) ─── */
.sf-special-deck {
  position: absolute;
  bottom: 62px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: 12px;
  max-width: min(940px, calc(100vw - 32px));
}

.sf-special-deck.visible {
  display: flex;
}

.sf-deck-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.22);
}

.sf-deck-tag {
  font-size: 10px;
  color: #94a3b8;
  margin-right: 2px;
}

.sf-deck-btn {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(30, 41, 59, 0.8);
  color: #e2e8f0;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.12s ease;
}

.sf-deck-btn:hover {
  border-color: rgba(56, 189, 248, 0.75);
  background: rgba(56, 189, 248, 0.18);
}

.sf-deck-btn.active {
  border-color: rgba(212, 162, 89, 0.9);
  background: rgba(212, 162, 89, 0.28);
  color: #fef3c7;
}

.sf-deck-btn.warn {
  border-color: rgba(248, 113, 113, 0.7);
  background: rgba(127, 29, 29, 0.45);
  color: #fecaca;
}

.sf-deck-btn.pulse {
  border-color: rgba(245, 158, 11, 0.92);
  background: linear-gradient(180deg, rgba(217, 119, 6, 0.55), rgba(153, 27, 27, 0.52));
  color: #fef3c7;
  box-shadow: 0 0 14px rgba(245, 158, 11, 0.35);
}

.sf-deck-btn.pulse.ready {
  border-color: #4ade80;
  background: linear-gradient(180deg, rgba(22, 163, 74, 0.62), rgba(217, 119, 6, 0.55));
  color: #f0fdf4;
  box-shadow: 0 0 18px rgba(74, 222, 128, 0.5);
}

.sf-drawer-footer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.16);
}

.sf-action-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.sf-hud-root.cutscene-mode .sf-hud-tl,
.sf-hud-root.cutscene-mode .sf-hud-tr,
.sf-hud-root.cutscene-mode .sf-hud-bl,
.sf-hud-root.cutscene-mode .sf-hud-br,
.sf-hud-root.cutscene-mode .sf-special-deck,
.sf-hud-root.cutscene-mode .sf-macro-bar {
  display: none !important;
}

.sf-hud-root.cutscene-mode .sf-subtitle-strip {
  bottom: 56px;
  z-index: 78;
}

/* ─── Bottom-Left ARI-07 Progressive Hint Ring ─── */
.sf-hud-bl {
  position: absolute;
  bottom: 18px;
  left: 18px;
}

.sf-hint-btn {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px 8px 10px;
  border-radius: 999px;
  cursor: pointer;
  color: #e2e8f0;
  transition: border-color 0.18s ease, transform 0.12s ease;
}

.sf-hint-btn:hover {
  border-color: rgba(56, 189, 248, 0.7);
}

.sf-hint-btn:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.sf-hint-ring-svg {
  width: 36px;
  height: 36px;
  flex-shrink: 0;
}

.sf-hint-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  line-height: 1.2;
}

.sf-hint-title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #38bdf8;
}

.sf-hint-sub {
  font-size: 11px;
  color: #cbd5e1;
}

/* ─── Bottom-Right Sapphire AR Eyepiece Aperture Button ─── */
.sf-hud-br {
  position: absolute;
  bottom: 18px;
  right: 18px;
}

.sf-ar-btn {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 8px 14px;
  border-radius: 999px;
  border: 1px solid rgba(56, 189, 248, 0.5);
  background: linear-gradient(150deg, rgba(15, 23, 42, 0.9), rgba(12, 74, 110, 0.55));
  color: #e0f2fe;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45), 0 0 18px rgba(56, 189, 248, 0.14);
  transition: all 0.2s ease;
}

.sf-ar-btn.active {
  border-color: #38bdf8;
  background: linear-gradient(150deg, rgba(14, 116, 144, 0.82), rgba(2, 132, 199, 0.48));
  box-shadow: 0 0 28px rgba(56, 189, 248, 0.45), inset 0 0 12px rgba(56, 189, 248, 0.35);
}

.sf-ar-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.2;
}

.sf-ar-title {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #f0f9ff;
}

.sf-ar-sub {
  font-size: 10px;
  color: #7dd3fc;
}

.sf-aperture-svg {
  width: 38px;
  height: 38px;
  flex-shrink: 0;
}

.sf-aperture-blades {
  transform-origin: 24px 24px;
  transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}

.sf-ar-btn.active .sf-aperture-blades {
  transform: rotate(34deg) scale(1.16);
}

/* ─── Macro Bottom-Center Brass Stepper Bar ─── */
.sf-macro-bar {
  position: absolute;
  bottom: 66px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.sf-macro-bar.visible {
  display: flex;
}

.sf-macro-paddles {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 12px;
  border-color: rgba(212, 162, 89, 0.55);
}

.sf-brass-paddle {
  min-width: 66px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid rgba(212, 162, 89, 0.7);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.24), rgba(146, 102, 40, 0.22));
  color: #fef3c7;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}

.sf-macro-angle-box {
  min-width: 82px;
  text-align: center;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.82);
  border: 1px solid rgba(148, 163, 184, 0.25);
}

.sf-macro-angle-val {
  font-size: 18px;
  font-weight: 700;
  color: #f8fafc;
}

.sf-macro-kbd-hint {
  font-size: 10px;
  color: #94a3b8;
  background: rgba(15, 23, 42, 0.72);
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.2);
}

/* ─── Bottom Subtitle / Telemetry Strip ─── */
.sf-subtitle-strip {
  position: absolute;
  bottom: 18px;
  left: 50%;
  transform: translateX(-50%) translateY(8px);
  max-width: min(620px, calc(100vw - 360px));
  min-width: 240px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(56, 189, 248, 0.35);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.24s ease, transform 0.24s ease;
}

.sf-subtitle-strip.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.sf-wave-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
  flex-shrink: 0;
}

.sf-wave-bar {
  width: 2.5px;
  border-radius: 2px;
  background: var(--sf-accent, #38bdf8);
  height: 4px;
  animation: sf-wave-eq 0.9s ease-in-out infinite;
}

.sf-wave-bar:nth-child(2) { animation-delay: 0.15s; }
.sf-wave-bar:nth-child(3) { animation-delay: 0.30s; }
.sf-wave-bar:nth-child(4) { animation-delay: 0.45s; }
.sf-wave-bar:nth-child(5) { animation-delay: 0.22s; }

.sf-subtitle-role {
  font-size: 11px;
  font-weight: 700;
  color: var(--sf-accent, #38bdf8);
  white-space: nowrap;
  letter-spacing: 0.04em;
}

.sf-subtitle-text {
  font-size: 12px;
  color: #f1f5f9;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@keyframes sf-wave-eq {
  0%, 100% { height: 4px; opacity: 0.6; }
  50% { height: 14px; opacity: 1; }
}

@keyframes sf-pulse-cyan {
  0%, 100% { box-shadow: 0 0 0 rgba(56, 189, 248, 0); }
  50% { box-shadow: 0 0 12px rgba(56, 189, 248, 0.35); }
}

@keyframes sf-pulse-red {
  0%, 100% { box-shadow: 0 0 0 rgba(239, 68, 68, 0); }
  50% { box-shadow: 0 0 14px rgba(239, 68, 68, 0.55); }
}

@media (max-width: 760px) {
  .sf-subtitle-strip {
    max-width: calc(100vw - 32px);
    bottom: 72px;
  }
  .sf-macro-bar,
  .sf-special-deck {
    bottom: 116px;
  }
}
`;
  document.head.appendChild(style);
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function syncStatusLabel(status: SyncStatus, pendingCount = 0): string {
  switch (status) {
    case 'synced':
      return '云端已同步 ✓';
    case 'syncing':
      return '同步中...';
    case 'offline_queued':
      return pendingCount > 0
        ? `离线暂存 (待联网重放 · ${pendingCount})`
        : '离线暂存 (待联网重放)';
    case 'auth_expired':
      return '会话过期 · 点击续传';
    case 'conflict':
      return '存档冲突待裁决';
    case 'local_only':
    default:
      return '本机存档 (未登录)';
  }
}

function hintTierLabel(tier: 0 | 1 | 2 | 3, cooldownSec: number): string {
  if (cooldownSec > 0) {
    return `冷却 ${Math.ceil(cooldownSec)}s`;
  }
  switch (tier) {
    case 0:
      return 'L1 观测焦点';
    case 1:
      return 'L2 法线参照';
    case 2:
      return 'L3 原理快闪';
    case 3:
      return '已达 L3 提示';
  }
}

export class TheodoliteHud {
  private readonly root: HTMLDivElement;
  private readonly callbacks: HudCallbacks;
  private state: HudState;
  private gearOpen = false;
  private drawerOpen = false;
  private subtitleFadeTimer: number | null = null;
  private lastNavSig = '';
  private lastDeckSig = '';

  // Cached DOM references
  private readonly compassBadgeEl: HTMLElement;
  private readonly compassNeedleEl: SVGGElement;
  private readonly chamberCodeEl: HTMLElement;
  private readonly towerMiniPillEl: HTMLElement;
  private readonly chamberTitleEl: HTMLElement;
  private readonly chapterDrawerEl: HTMLElement;
  private readonly drawerSummaryEl: HTMLElement;
  private readonly drawerBarsEl: HTMLElement;
  private readonly chamberListEl: HTMLElement;

  private readonly macroReturnBarEl: HTMLElement;
  private readonly macroFocusDeviceEl: HTMLElement;
  private readonly macroFocusAngleEl: HTMLElement;

  private readonly countdownWrapEl: HTMLElement;
  private readonly countdownArcEl: SVGCircleElement;
  private readonly countdownTimeEl: HTMLElement;
  private readonly countdownSubEl: HTMLElement;
  private readonly ventingBannerEl: HTMLElement;
  private readonly overloadLedEl: HTMLElement;
  private readonly overloadTextEl: HTMLElement;
  private readonly bbPillBtnEl: HTMLButtonElement;
  private readonly syncCapsuleEl: HTMLElement;
  private readonly syncLabelEl: HTMLElement;
  private readonly gearBtnEl: HTMLButtonElement;
  private readonly gearMenuEl: HTMLElement;

  private readonly q25HybridBtn: HTMLButtonElement;
  private readonly q25DialBtn: HTMLButtonElement;
  private readonly q25FrameBtn: HTMLButtonElement;
  private readonly dampingSlider: HTMLInputElement;
  private readonly dampingValEl: HTMLElement;
  private readonly sensSlider: HTMLInputElement;
  private readonly sensValEl: HTMLElement;
  private readonly qualityHighBtn: HTMLButtonElement;
  private readonly qualityTabletBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly archiveBtn: HTMLButtonElement;

  private readonly hintBtnEl: HTMLButtonElement;
  private readonly hintSubEl: HTMLElement;
  private readonly hintSegEls: SVGPathElement[];

  private readonly arBtnEl: HTMLButtonElement;
  private readonly arStateSubEl: HTMLElement;

  private readonly specialDeckEl: HTMLElement;
  private readonly macroBarEl: HTMLElement;
  private readonly macroBarAngleEl: HTMLElement;
  private readonly macroPartPillEl: HTMLElement;

  private readonly subtitleStripEl: HTMLElement;
  private readonly subtitleRoleEl: HTMLElement;
  private readonly subtitleTextEl: HTMLElement;

  constructor(container: HTMLElement, callbacks: HudCallbacks, initialState?: Partial<HudState>) {
    ensureHudStyles();
    this.callbacks = callbacks;
    this.state = { ...DEFAULT_HUD_STATE, ...initialState };

    this.root = document.createElement('div');
    this.root.className = 'sf-hud-root';
    this.root.innerHTML = this.buildMarkup();
    container.appendChild(this.root);

    this.compassBadgeEl = this.root.querySelector<HTMLElement>('[data-el="compass-badge"]')!;
    this.compassNeedleEl = this.root.querySelector<SVGGElement>('[data-el="compass-needle"]')!;
    this.chamberCodeEl = this.root.querySelector<HTMLElement>('[data-el="chamber-code"]')!;
    this.towerMiniPillEl = this.root.querySelector<HTMLElement>('[data-el="tower-mini-pill"]')!;
    this.chamberTitleEl = this.root.querySelector<HTMLElement>('[data-el="chamber-title"]')!;
    this.chapterDrawerEl = this.root.querySelector<HTMLElement>('[data-el="chapter-drawer"]')!;
    this.drawerSummaryEl = this.root.querySelector<HTMLElement>('[data-el="drawer-summary"]')!;
    this.drawerBarsEl = this.root.querySelector<HTMLElement>('[data-el="drawer-bars"]')!;
    this.chamberListEl = this.root.querySelector<HTMLElement>('[data-el="chamber-list"]')!;

    this.macroReturnBarEl = this.root.querySelector<HTMLElement>('[data-el="macro-return-bar"]')!;
    this.macroFocusDeviceEl = this.root.querySelector<HTMLElement>('[data-el="macro-focus-device"]')!;
    this.macroFocusAngleEl = this.root.querySelector<HTMLElement>('[data-el="macro-focus-angle"]')!;

    this.countdownWrapEl = this.root.querySelector<HTMLElement>('[data-el="countdown-wrap"]')!;
    this.countdownArcEl = this.root.querySelector<SVGCircleElement>('[data-el="countdown-arc"]')!;
    this.countdownTimeEl = this.root.querySelector<HTMLElement>('[data-el="countdown-time"]')!;
    this.countdownSubEl = this.root.querySelector<HTMLElement>('[data-el="countdown-sub"]')!;
    this.ventingBannerEl = this.root.querySelector<HTMLElement>('[data-el="venting-banner"]')!;
    this.overloadLedEl = this.root.querySelector<HTMLElement>('[data-el="overload-led"]')!;
    this.overloadTextEl = this.root.querySelector<HTMLElement>('[data-el="overload-text"]')!;
    this.bbPillBtnEl = this.root.querySelector<HTMLButtonElement>('[data-el="bb-pill-btn"]')!;
    this.syncCapsuleEl = this.root.querySelector<HTMLElement>('[data-el="sync-capsule"]')!;
    this.syncLabelEl = this.root.querySelector<HTMLElement>('[data-el="sync-label"]')!;
    this.gearBtnEl = this.root.querySelector<HTMLButtonElement>('[data-el="gear-btn"]')!;
    this.gearMenuEl = this.root.querySelector<HTMLElement>('[data-el="gear-menu"]')!;

    this.q25HybridBtn = this.root.querySelector<HTMLButtonElement>('[data-el="q25-hybrid"]')!;
    this.q25DialBtn = this.root.querySelector<HTMLButtonElement>('[data-el="q25-dial"]')!;
    this.q25FrameBtn = this.root.querySelector<HTMLButtonElement>('[data-el="q25-frame"]')!;
    this.dampingSlider = this.root.querySelector<HTMLInputElement>('[data-el="damping-slider"]')!;
    this.dampingValEl = this.root.querySelector<HTMLElement>('[data-el="damping-val"]')!;
    this.sensSlider = this.root.querySelector<HTMLInputElement>('[data-el="sens-slider"]')!;
    this.sensValEl = this.root.querySelector<HTMLElement>('[data-el="sens-val"]')!;
    this.qualityHighBtn = this.root.querySelector<HTMLButtonElement>('[data-el="quality-high"]')!;
    this.qualityTabletBtn = this.root.querySelector<HTMLButtonElement>('[data-el="quality-tablet"]')!;
    this.muteBtn = this.root.querySelector<HTMLButtonElement>('[data-el="mute-btn"]')!;
    this.archiveBtn = this.root.querySelector<HTMLButtonElement>('[data-el="archive-btn"]')!;

    this.hintBtnEl = this.root.querySelector<HTMLButtonElement>('[data-el="hint-btn"]')!;
    this.hintSubEl = this.root.querySelector<HTMLElement>('[data-el="hint-sub"]')!;
    this.hintSegEls = [
      this.root.querySelector<SVGPathElement>('[data-el="hint-seg-1"]')!,
      this.root.querySelector<SVGPathElement>('[data-el="hint-seg-2"]')!,
      this.root.querySelector<SVGPathElement>('[data-el="hint-seg-3"]')!,
    ];

    this.arBtnEl = this.root.querySelector<HTMLButtonElement>('[data-el="ar-btn"]')!;
    this.arStateSubEl = this.root.querySelector<HTMLElement>('[data-el="ar-state-sub"]')!;

    this.specialDeckEl = this.root.querySelector<HTMLElement>('[data-el="special-deck"]')!;
    this.macroBarEl = this.root.querySelector<HTMLElement>('[data-el="macro-bar"]')!;
    this.macroBarAngleEl = this.root.querySelector<HTMLElement>('[data-el="macro-bar-angle"]')!;
    this.macroPartPillEl = this.root.querySelector<HTMLElement>('[data-el="macro-part-pill"]')!;

    this.subtitleStripEl = this.root.querySelector<HTMLElement>('[data-el="subtitle-strip"]')!;
    this.subtitleRoleEl = this.root.querySelector<HTMLElement>('[data-el="subtitle-role"]')!;
    this.subtitleTextEl = this.root.querySelector<HTMLElement>('[data-el="subtitle-text"]')!;

    this.bindEvents();
    this.renderState();
  }

  public openChapterDrawer(open = true): void {
    this.drawerOpen = open;
    this.compassBadgeEl.classList.toggle('open', this.drawerOpen);
    this.chapterDrawerEl.classList.toggle('open', this.drawerOpen);
  }

  public setCutsceneMode(active: boolean): void {
    this.root.classList.toggle('cutscene-mode', active);
    if (active) {
      this.openChapterDrawer(false);
    }
  }

  public update(partialState: Partial<HudState>): void {
    this.state = { ...this.state, ...partialState };
    this.renderState();
  }

  public showSubtitle(event: VoiceSubtitleEvent): void {
    if (this.subtitleFadeTimer !== null) {
      window.clearTimeout(this.subtitleFadeTimer);
      this.subtitleFadeTimer = null;
    }

    if (!event.playing) {
      this.subtitleStripEl.classList.remove('visible');
      return;
    }

    this.subtitleStripEl.style.setProperty('--sf-accent', event.accentColor);
    this.subtitleRoleEl.textContent = `${event.roleLabel} //`;
    this.subtitleTextEl.textContent = event.text;
    this.subtitleStripEl.classList.add('visible');
  }

  public showTelemetry(
    text: string,
    roleLabel = 'ARI-07',
    accentColor = '#38bdf8',
    durationMs = 3600,
  ): void {
    if (this.subtitleFadeTimer !== null) {
      window.clearTimeout(this.subtitleFadeTimer);
      this.subtitleFadeTimer = null;
    }

    this.subtitleStripEl.style.setProperty('--sf-accent', accentColor);
    this.subtitleRoleEl.textContent = `${roleLabel} //`;
    this.subtitleTextEl.textContent = text;
    this.subtitleStripEl.classList.add('visible');

    if (durationMs > 0) {
      this.subtitleFadeTimer = window.setTimeout(() => {
        this.subtitleStripEl.classList.remove('visible');
        this.subtitleFadeTimer = null;
      }, durationMs);
    }
  }

  public clearSubtitle(): void {
    if (this.subtitleFadeTimer !== null) {
      window.clearTimeout(this.subtitleFadeTimer);
      this.subtitleFadeTimer = null;
    }
    this.subtitleStripEl.classList.remove('visible');
  }

  public dispose(): void {
    this.clearSubtitle();
    this.root.remove();
  }

  private bindEvents(): void {
    this.compassBadgeEl.addEventListener('click', () => {
      this.openChapterDrawer(!this.drawerOpen);
    });

    this.chamberListEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-chamber-id]');
      if (!btn || btn.disabled) return;
      const targetId = btn.dataset.chamberId;
      if (targetId) {
        this.openChapterDrawer(false);
        this.callbacks.onSelectChamber?.(targetId);
      }
    });

    this.specialDeckEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-deck-action]');
      if (!btn) return;
      const action = btn.dataset.deckAction!;
      const rawVal = btn.dataset.deckVal;
      const val = rawVal !== undefined && rawVal !== '' && !Number.isNaN(Number(rawVal)) ? Number(rawVal) : rawVal;
      this.callbacks.onSpecialControlAction?.(action, val);
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="exit-macro-btn"]')?.addEventListener('click', () => {
      this.callbacks.onExitMacro();
    });

    this.gearBtnEl.addEventListener('click', () => {
      this.gearOpen = !this.gearOpen;
      this.gearBtnEl.classList.toggle('open', this.gearOpen);
      this.gearMenuEl.classList.toggle('open', this.gearOpen);
    });

    this.bbPillBtnEl.addEventListener('click', () => {
      this.callbacks.onOpenBlackBox?.();
    });

    this.syncCapsuleEl.addEventListener('click', () => {
      this.callbacks.onSyncBadgeClick?.();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="account-terminal-btn"]')?.addEventListener('click', () => {
      this.gearOpen = false;
      this.gearBtnEl.classList.remove('open');
      this.gearMenuEl.classList.remove('open');
      if (this.callbacks.onOpenAccountTerminal) {
        this.callbacks.onOpenAccountTerminal();
      } else {
        this.callbacks.onSyncBadgeClick?.();
      }
    });

    this.q25HybridBtn.addEventListener('click', () => this.callbacks.onChangeQ25Mode('hybrid'));
    this.q25DialBtn.addEventListener('click', () => this.callbacks.onChangeQ25Mode('dial_ring'));
    this.q25FrameBtn.addEventListener('click', () => this.callbacks.onChangeQ25Mode('frame_drag'));

    this.dampingSlider.addEventListener('input', () => {
      const val = Number(this.dampingSlider.value);
      this.dampingValEl.textContent = val.toFixed(2);
      this.callbacks.onChangeQ25Damping(val);
    });

    this.sensSlider.addEventListener('input', () => {
      const val = Number(this.sensSlider.value);
      this.sensValEl.textContent = `${val.toFixed(2)}×`;
      this.callbacks.onChangeQ25Sensitivity(val);
    });

    this.qualityHighBtn.addEventListener('click', () => this.callbacks.onChangeQualityTier('desktop_high'));
    this.qualityTabletBtn.addEventListener('click', () => this.callbacks.onChangeQualityTier('tablet_balanced'));
    this.muteBtn.addEventListener('click', () => this.callbacks.onToggleMute());

    this.archiveBtn.addEventListener('click', () => {
      this.gearOpen = false;
      this.gearBtnEl.classList.remove('open');
      this.gearMenuEl.classList.remove('open');
      this.callbacks.onOpenArchive();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="drawer-archive-btn"]')?.addEventListener('click', () => {
      this.openChapterDrawer(false);
      this.callbacks.onOpenArchive();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="drawer-bb-btn"]')?.addEventListener('click', () => {
      this.openChapterDrawer(false);
      this.callbacks.onOpenBlackBox?.();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="drawer-replay-intro"]')?.addEventListener('click', () => {
      this.openChapterDrawer(false);
      this.callbacks.onReplayIntro?.();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="drawer-replay-trans1"]')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement;
      if (btn.disabled) return;
      this.openChapterDrawer(false);
      this.callbacks.onReplayTransition1?.();
    });

    this.root.querySelector<HTMLButtonElement>('[data-el="reset-btn"]')?.addEventListener('click', () => {
      this.gearOpen = false;
      this.gearBtnEl.classList.remove('open');
      this.gearMenuEl.classList.remove('open');
      this.callbacks.onResetChamber();
    });

    this.hintBtnEl.addEventListener('click', () => this.callbacks.onRequestHint());
    this.arBtnEl.addEventListener('click', () => this.callbacks.onToggleAr());

    this.root.querySelector<HTMLButtonElement>('[data-el="step-minus"]')?.addEventListener('click', () => {
      this.callbacks.onStepAngle(-5);
    });
    this.root.querySelector<HTMLButtonElement>('[data-el="step-plus"]')?.addEventListener('click', () => {
      this.callbacks.onStepAngle(5);
    });
  }

  private renderChapterDrawer(s: HudState): void {
    this.towerMiniPillEl.textContent = `并网 ${s.chapterCompletedCount}/${s.chapterTotalCount}`;
    const trans1Btn = this.root.querySelector<HTMLButtonElement>('[data-el="drawer-replay-trans1"]');
    if (trans1Btn) {
      trans1Btn.disabled = !s.opt08Cleared;
      trans1Btn.title = s.opt08Cleared ? '重播 42.5s 终章转场动画①' : '通关 OPT-08 后解锁转场动画①';
    }
    const sig = `${s.chamberId}|${s.chapterCompletedCount}|${s.chapterNavItems
      .map((i) => `${i.chamberId}:${i.cleared ? 1 : 0}:${i.stars}:${i.blackBoxUnlocked ? 1 : 0}:${i.playable ? 1 : 0}`)
      .join(',')}`;
    if (sig === this.lastNavSig) return;
    this.lastNavSig = sig;

    const pct = Math.round((s.chapterCompletedCount / Math.max(1, s.chapterTotalCount)) * 1000) / 10;
    this.drawerSummaryEl.textContent = `主塔并网 ${s.chapterCompletedCount}/${s.chapterTotalCount} (${pct}%)`;
    this.drawerBarsEl.innerHTML = Array.from({ length: s.chapterTotalCount }, (_, idx) => {
      const item = s.chapterNavItems[idx];
      const lit = item?.cleared ? 'lit' : '';
      return `<div class="sf-drawer-bar ${lit}"></div>`;
    }).join('');

    this.chamberListEl.innerHTML = s.chapterNavItems
      .map((item) => {
        const isCurrent = item.chamberId === s.chamberId;
        const starsHtml = [1, 2, 3]
          .map((k) => `<span class="${k <= item.stars ? 'on' : ''}">★</span>`)
          .join('');
        const rightHtml = item.playable
          ? `<span class="sf-stars-mini">${starsHtml}</span><span class="sf-bb-mini ${item.blackBoxUnlocked ? 'on' : ''}" title="工程黑匣子">◆</span>`
          : `<span class="sf-pending-tag sf-hud-mono">${item.pendingTag ?? 'M2-3 待装配'}</span>`;
        return `
          <button type="button" class="sf-chamber-item ${isCurrent ? 'current' : ''}" data-chamber-id="${item.chamberId}" ${item.playable ? '' : 'disabled'}>
            <span class="sf-chamber-item-left">
              <span class="sf-chamber-item-code sf-hud-mono">${item.code}</span>
              <span>${item.title}</span>
            </span>
            <span class="sf-chamber-item-right">${rightHtml}</span>
          </button>
        `;
      })
      .join('');
  }

  private renderSpecialDeck(s: HudState): void {
    const isMacro = s.cameraMode === 'macro';
    const deck = isMacro ? null : s.specialDeck;
    this.specialDeckEl.classList.toggle('visible', Boolean(deck));
    if (!deck) {
      this.lastDeckSig = '';
      return;
    }

    const sig = JSON.stringify(deck);
    if (sig === this.lastDeckSig) return;
    this.lastDeckSig = sig;

    if (deck.kind === 'pinhole') {
      this.specialDeckEl.innerHTML = `
        <div class="sf-deck-group">
          <span class="sf-deck-tag sf-hud-mono">L靶</span>
          <button type="button" class="sf-deck-btn sf-hud-mono" data-deck-action="pinhole-rot">↻ ${deck.sourceDeg}°</button>
        </div>
        <div class="sf-deck-group">
          <span class="sf-deck-tag sf-hud-mono">孔形</span>
          <button type="button" class="sf-deck-btn ${deck.apertureIndex === 0 ? 'active' : ''}" data-deck-action="pinhole-ap" data-deck-val="0">● 圆孔-小</button>
          <button type="button" class="sf-deck-btn ${deck.apertureIndex === 1 ? 'active' : ''}" data-deck-action="pinhole-ap" data-deck-val="1">▲ 三角孔-小</button>
          <button type="button" class="sf-deck-btn ${deck.apertureIndex === 2 ? 'warn' : ''}" data-deck-action="pinhole-ap" data-deck-val="2">■ 方孔-大</button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span class="sf-deck-tag">像距轨</span>
          <button type="button" class="sf-deck-btn" data-deck-action="pinhole-v" data-deck-val="${Math.max(0, deck.screenDetent - 1)}">◀</button>
          <span style="font-size:11px;color:${deck.isSharp ? '#7dd3fc' : '#fca5a5'};padding:0 4px;">
            v=${deck.vMeters.toFixed(2)}m (${deck.magnification.toFixed(2)}×)
          </span>
          <button type="button" class="sf-deck-btn" data-deck-action="pinhole-v" data-deck-val="${Math.min(deck.maxScreenDetent, deck.screenDetent + 1)}">▶</button>
        </div>
      `;
    } else if (deck.kind === 'mirror_wall') {
      const pieces = [
        { id: 'BEACON-01', label: '信标1' },
        { id: 'BEACON-02', label: '信标2' },
        { id: 'BEACON-03', label: '信标3' },
        { id: 'CAL-STAKE-01', label: 'AR校准桩(DC-04)' },
      ];
      const btns = pieces
        .map((p) => {
          const coord = deck.pieceSlots[p.id] ?? '未布设';
          return `<button type="button" class="sf-deck-btn ${deck.selectedPieceId === p.id ? 'active' : ''}" data-deck-action="mw-select" data-deck-val="${p.id}">${p.label} <span class="sf-hud-mono" style="opacity:0.8;">${coord}</span></button>`;
        })
        .join('');
      this.specialDeckEl.innerHTML = `
        <div class="sf-deck-group">
          <span class="sf-deck-tag">选件后点地面插槽 (${deck.matchedCount}/3)</span>
          ${btns}
        </div>
        <div class="sf-deck-group">
          <button type="button" class="sf-deck-btn ${deck.rearScreenPlaced ? 'warn' : ''}" data-deck-action="mw-rear-screen">
            ${deck.rearScreenPlaced ? '收回镜后实像屏 [0.0 mW]' : '投放镜后实像感光屏验证'}
          </button>
        </div>
      `;
    } else if (deck.kind === 'dispersion_filter') {
      const fBtns = deck.filters
        .map(
          (f) =>
            `<button type="button" class="sf-deck-btn sf-hud-mono ${f.blocked ? 'warn' : f.mode !== 'ALL' ? 'active' : ''}" data-deck-action="cycle-filter" data-deck-val="${f.id}">${f.id}: ${f.mode}</button>`,
        )
        .join('');
      this.specialDeckEl.innerHTML = `
        <div class="sf-deck-group sf-hud-mono">
          <span class="sf-deck-tag">三棱镜 PRISM-01: <strong style="color:#d4a259;">${deck.prismDeg}°</strong> (点击可推镜调角)</span>
        </div>
        <div class="sf-deck-group">
          <span class="sf-deck-tag">窄带滤色门</span>
          ${fBtns}
        </div>
      `;
    } else if (deck.kind === 'q6b_splitter') {
      const overQuota = deck.mountedCount > deck.ratedQuota;
      const selected = deck.devices.find((d) => d.id === deck.selectedDeviceId) ?? deck.devices[0];
      const devBtns = deck.devices
        .map((d) => {
          const isSel = d.id === deck.selectedDeviceId;
          const sockTag = d.mountedSocketId ? `@${d.mountedSocketId.replace('SOCK-', '')} ${d.angleDeg}°` : '待装';
          const cls = isSel ? 'active' : d.isRedundant && d.mountedSocketId ? 'warn' : '';
          return `<button type="button" class="sf-deck-btn ${cls}" data-deck-action="q6b-select" data-deck-val="${d.id}">${d.shortLabel} <span class="sf-hud-mono" style="opacity:0.85;">[${sockTag}]</span></button>`;
        })
        .join('');
      const sockBtns = deck.sockets
        .map((sk) => {
          const isHere = selected?.mountedSocketId === sk.id;
          const shortSk = sk.id.replace('SOCK-', '卡口');
          return `<button type="button" class="sf-deck-btn sf-hud-mono ${isHere ? 'active' : ''}" data-deck-action="q6b-mount" data-deck-val="${sk.id}">${shortSk}</button>`;
        })
        .join('');
      const stepGroup = selected?.mountedSocketId
        ? `
          <div class="sf-deck-group sf-hud-mono">
            <button type="button" class="sf-deck-btn" data-deck-action="q6b-step" data-deck-val="-1">−5°</button>
            <span style="font-size:11px;color:#fcd34d;padding:0 3px;">${selected.angleDeg}°</span>
            <button type="button" class="sf-deck-btn" data-deck-action="q6b-step" data-deck-val="1">+5°</button>
          </div>
        `
        : '';
      this.specialDeckEl.innerHTML = `
        <div class="sf-deck-group sf-hud-mono">
          <span style="font-size:11px;font-weight:700;color:${overQuota ? '#fca5a5' : '#7dd3fc'};">
            配额 ${deck.mountedCount}/${deck.ratedQuota}${overQuota ? ' (超额限1★)' : ' 额定'}
          </span>
        </div>
        <div class="sf-deck-group">
          <span class="sf-deck-tag">器材舱</span>
          ${devBtns}
        </div>
        <div class="sf-deck-group">
          <span class="sf-deck-tag">安装至</span>
          ${sockBtns}
          <button type="button" class="sf-deck-btn ${selected?.mountedSocketId ? '' : 'active'}" data-deck-action="q6b-mount" data-deck-val="UNMOUNT">卸回</button>
        </div>
        ${stepGroup}
      `;
    } else if (deck.kind === 'refract_tir') {
      const statusText = deck.quartzLeaked
        ? `⚠ 石英斜面折射漏光 θ_i=${(deck.internalAngleDeg ?? 0).toFixed(1)}° &lt; ${deck.criticalAngleDeg.toFixed(2)}°`
        : deck.tirCount > 0
          ? `✓ 石英全反射导通 θ_i=${(deck.internalAngleDeg ?? 45).toFixed(1)}° &gt; ${deck.criticalAngleDeg.toFixed(2)}°`
          : `石英导光桥 θ_c=${deck.criticalAngleDeg.toFixed(2)}° 待耦合`;
      const statusColor = deck.quartzLeaked ? '#fca5a5' : deck.tirCount > 0 ? '#4ade80' : '#94a3b8';
      this.specialDeckEl.innerHTML = `
        <div class="sf-deck-group">
          <button type="button" class="sf-deck-btn sf-hud-mono ${deck.tankFilled ? 'active' : 'warn'}" data-deck-action="tank-toggle">
            ${deck.tankFilled ? '💧 液槽：已注液 n=1.50 (点此排液)' : '💧 液槽：已排液 n=1.00 (点此注液)'}
          </button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span class="sf-deck-tag">MIR-01</span>
          <button type="button" class="sf-deck-btn" data-deck-action="opt06-step-m1" data-deck-val="-1">−5°</button>
          <span style="font-size:11px;color:#fcd34d;">${deck.mir1Deg}°</span>
          <button type="button" class="sf-deck-btn" data-deck-action="opt06-step-m1" data-deck-val="1">+5°</button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span class="sf-deck-tag">MIR-02</span>
          <button type="button" class="sf-deck-btn" data-deck-action="opt06-step-m2" data-deck-val="-1">−5°</button>
          <span style="font-size:11px;color:#fcd34d;">${deck.mir2Deg}°</span>
          <button type="button" class="sf-deck-btn" data-deck-action="opt06-step-m2" data-deck-val="1">+5°</button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span style="font-size:11px;font-weight:700;color:${statusColor};">${statusText}</span>
        </div>
      `;
    } else if (deck.kind === 'lens_pulse') {
      const lensName = (k: 'empty' | 'concave' | 'convex') =>
        k === 'concave' ? '凹透镜(-0.6m)' : k === 'convex' ? '凸透镜(+1.8m)' : '空槽';
      const diagText = !deck.bypassedAbsorber
        ? '⚠ 中央吸光柱阻断'
        : !deck.collimated
          ? '⚠ 光束发散未准直'
          : deck.imageType === 'virtual'
            ? '⚠ u &lt; F 虚像无法聚能'
            : deck.imageType === 'none_at_focus'
              ? '⚠ u=F 平行不聚点'
              : deck.focusAligned
                ? `✓ ${deck.fluxMultiplier.toFixed(1)}× 主焦锁定就绪`
                : deck.equal2FCalibrated
                  ? '◆ u=2F 等大校准 (DC-08)'
                  : `实像离焦 (${deck.fluxMultiplier.toFixed(1)}×)`;
      const diagColor = deck.focusAligned
        ? '#4ade80'
        : deck.equal2FCalibrated
          ? '#38bdf8'
          : !deck.collimated || deck.imageType === 'virtual' || deck.imageType === 'none_at_focus'
            ? '#fca5a5'
            : '#fcd34d';

      this.specialDeckEl.innerHTML = `
        <div class="sf-deck-group">
          <button type="button" class="sf-deck-btn ${deck.slot1Lens === 'concave' ? 'active' : ''}" data-deck-action="lens-slot1">槽1: ${lensName(deck.slot1Lens)}</button>
          <button type="button" class="sf-deck-btn ${deck.slot2Lens === 'convex' ? 'active' : ''}" data-deck-action="lens-slot2">槽2: ${lensName(deck.slot2Lens)}</button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span class="sf-deck-tag">物距u</span>
          <button type="button" class="sf-deck-btn" data-deck-action="lens-u" data-deck-val="${Math.max(0, deck.uDetent - 1)}">◀</button>
          <span style="font-size:11px;color:#e0f2fe;">${deck.uMeters.toFixed(2)}m</span>
          <button type="button" class="sf-deck-btn" data-deck-action="lens-u" data-deck-val="${Math.min(deck.uMaxDetent, deck.uDetent + 1)}">▶</button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span class="sf-deck-tag">靶距D</span>
          <button type="button" class="sf-deck-btn" data-deck-action="lens-d" data-deck-val="${Math.max(0, deck.dDetent - 1)}">◀</button>
          <span style="font-size:11px;color:#e0f2fe;">${deck.dMeters.toFixed(2)}m(v=${deck.vTargetMeters.toFixed(2)}m)</span>
          <button type="button" class="sf-deck-btn" data-deck-action="lens-d" data-deck-val="${Math.min(deck.dMaxDetent, deck.dDetent + 1)}">▶</button>
        </div>
        <div class="sf-deck-group sf-hud-mono">
          <span style="font-size:11px;font-weight:700;color:${diagColor};">${diagText}</span>
        </div>
        <button type="button" class="sf-deck-btn pulse ${deck.focusAligned ? 'ready' : ''}" data-deck-action="q7b-pulse">
          ⚡ 拉动 Q7B 脉冲总闸
        </button>
      `;
    }
  }

  private renderState(): void {
    const s = this.state;

    // Top-left compass, chamber title & chapter navigation drawer
    this.chamberCodeEl.textContent = s.chamberCode;
    this.chamberTitleEl.textContent = s.chamberTitle;
    this.compassNeedleEl.style.transform = `rotate(${-s.compassHeadingDeg}deg)`;
    this.renderChapterDrawer(s);
    this.renderSpecialDeck(s);

    const isMacro = s.cameraMode === 'macro';
    this.macroReturnBarEl.classList.toggle('visible', isMacro);
    this.macroBarEl.classList.toggle('visible', isMacro);

    if (isMacro) {
      const devName = s.focusedDeviceLabel || s.focusedDeviceId || 'DEV';
      const angleStr = s.focusedAngleDeg !== null ? `${Math.round(s.focusedAngleDeg)}°` : '--°';
      this.macroFocusDeviceEl.textContent = devName;
      this.macroFocusAngleEl.textContent = angleStr;
      this.macroBarAngleEl.textContent = angleStr;

      if (s.activeManipAction === 'dial_ring') {
        this.macroPartPillEl.textContent = s.activeManipDragging
          ? '● 正在操作：游标环直拖（25-1 极角快调）'
          : '◎ 悬停部位：底座黄铜游标环 · 游标环直拖';
        this.macroPartPillEl.style.color = '#fbbf24';
        this.macroPartPillEl.style.borderColor = 'rgba(251, 191, 36, 0.55)';
      } else if (s.activeManipAction === 'frame_drag') {
        this.macroPartPillEl.textContent = s.activeManipDragging
          ? '● 正在操作：上部框体细调（25-2 水平变速）'
          : '◎ 悬停部位：上部光学框 · 水平细调';
        this.macroPartPillEl.style.color = '#38bdf8';
        this.macroPartPillEl.style.borderColor = 'rgba(56, 189, 248, 0.55)';
      } else {
        this.macroPartPillEl.textContent =
          s.q25Mode === 'hybrid'
            ? '智能分区：拖底座游标环 = 极角直拖 · 拖上部框体 = 水平细调'
            : s.q25Mode === 'dial_ring'
              ? '当前模式：仅游标环直拖（25-1）'
              : '当前模式：仅框体变速拖（25-2）';
        this.macroPartPillEl.style.color = '#94a3b8';
        this.macroPartPillEl.style.borderColor = 'rgba(148, 163, 184, 0.25)';
      }
    }

    // Top-right countdown ring (supports disabled free-timer for OPT-01 / OPT-02)
    const circumference = 2 * Math.PI * 10;
    this.countdownWrapEl.dataset.phase = s.countdownPhase;
    if (s.countdownPhase === 'disabled' || s.countdownTotalSeconds <= 0) {
      this.countdownArcEl.style.strokeDasharray = `${circumference.toFixed(2)}`;
      this.countdownArcEl.style.strokeDashoffset = '0';
      this.countdownArcEl.setAttribute('stroke', '#34d399');
      this.countdownTimeEl.textContent = '常稳校准态';
      this.countdownSubEl.textContent = '免计时';
      this.ventingBannerEl.classList.remove('visible');
    } else if (s.countdownPhase === 'venting') {
      this.countdownArcEl.style.strokeDasharray = `${circumference.toFixed(2)}`;
      this.countdownArcEl.style.strokeDashoffset = `${circumference.toFixed(2)}`;
      this.countdownTimeEl.textContent = `00:0${Math.max(0, Math.ceil(s.ventingRemainingSec))}`;
      this.countdownSubEl.textContent = 'VENTING';
      this.countdownArcEl.setAttribute('stroke', '#38bdf8');
      this.ventingBannerEl.classList.add('visible');
    } else {
      const ratio = Math.max(0, Math.min(1, s.countdownSeconds / s.countdownTotalSeconds));
      this.countdownArcEl.style.strokeDasharray = `${circumference.toFixed(2)}`;
      this.countdownArcEl.style.strokeDashoffset = `${(circumference * (1 - ratio)).toFixed(2)}`;
      this.countdownTimeEl.textContent = formatClock(s.countdownSeconds);
      this.countdownSubEl.textContent =
        s.countdownPhase === 'standby'
          ? 'STANDBY'
          : s.countdownPhase === 'critical'
            ? 'CRITICAL'
            : s.countdownPhase === 'warning'
              ? 'WINDOW'
              : 'ACTIVE';
      const strokeColor =
        s.countdownPhase === 'critical'
          ? '#ef4444'
          : s.countdownPhase === 'warning'
            ? '#f59e0b'
            : s.countdownPhase === 'standby'
              ? '#38bdf8'
              : '#d4a259';
      this.countdownArcEl.setAttribute('stroke', strokeColor);
      this.ventingBannerEl.classList.remove('visible');
    }

    // Overload LED & BlackBox quick badge
    this.overloadLedEl.classList.toggle('locked', s.overloadLocked);
    this.overloadTextEl.textContent = s.overloadLocked
      ? `LOCKED ${Math.max(0.1, s.overloadRemainingSec).toFixed(1)}s`
      : 'SAFE';

    this.bbPillBtnEl.classList.toggle('visible', s.blackBoxUnlocked);
    this.bbPillBtnEl.textContent = `◆ ${s.blackBoxCode}`;

    this.syncCapsuleEl.dataset.status = s.syncStatus;
    this.syncLabelEl.textContent = syncStatusLabel(s.syncStatus, s.syncPendingCount ?? 0);
    this.syncCapsuleEl.title =
      s.syncTooltip ||
      (s.syncAccountMask
        ? `家庭档案 ${s.syncAccountMask} · 点击打开云存档终端`
        : '点击打开家庭学习档案与云存档终端');

    const accBtn = this.root.querySelector<HTMLButtonElement>('[data-el="account-terminal-btn"]');
    if (accBtn) {
      accBtn.textContent = s.syncAccountMask
        ? `☁ 家庭学习档案 (${s.syncAccountMask}) · 导出 / 管理`
        : '☁ 家庭学习档案 · 验证码登录 / 导出 JSON';
    }

    // Gear menu controls
    this.q25HybridBtn.classList.toggle('active', s.q25Mode === 'hybrid');
    this.q25DialBtn.classList.toggle('active', s.q25Mode === 'dial_ring');
    this.q25FrameBtn.classList.toggle('active', s.q25Mode === 'frame_drag');
    this.dampingSlider.value = s.q25Damping.toFixed(2);
    this.dampingValEl.textContent = s.q25Damping.toFixed(2);
    this.sensSlider.value = s.q25Sensitivity.toFixed(2);
    this.sensValEl.textContent = `${s.q25Sensitivity.toFixed(2)}×`;
    this.qualityHighBtn.classList.toggle('active', s.qualityTier === 'desktop_high');
    this.qualityTabletBtn.classList.toggle('active', s.qualityTier === 'tablet_balanced');
    this.muteBtn.textContent = s.muted ? '已静音' : '声音开启';
    this.archiveBtn.textContent = s.archiveUnlocked ? '工程图鉴卡' : '图鉴预览';

    // Bottom-left ARI-07 hint ring
    this.hintSubEl.textContent = hintTierLabel(s.hintTier, s.hintCooldownSec);
    this.hintBtnEl.disabled = s.hintCooldownSec > 0;
    this.hintSegEls.forEach((seg, idx) => {
      const active = idx < s.hintTier;
      seg.setAttribute('stroke', active ? '#38bdf8' : 'rgba(148,163,184,0.28)');
    });

    // Bottom-right AR eyepiece button
    this.arBtnEl.classList.toggle('active', s.arEnabled);
    this.arStateSubEl.textContent = s.arEnabled ? '测绘激活 · TAB' : '全息目镜 · TAB';
  }

  private buildMarkup(): string {
    return `
      <!-- Top-Left: Aerospace Theodolite Compass, Chapter Navigation Drawer & Macro Return -->
      <div class="sf-hud-tl">
        <button type="button" class="sf-hud-panel sf-compass-badge" data-el="compass-badge" title="展开赫利俄斯光子阵列 8 舱导航器">
          <svg class="sf-compass-dial" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="18" fill="rgba(15,23,42,0.85)" stroke="rgba(212,162,89,0.55)" stroke-width="1.2" />
            <circle cx="20" cy="20" r="14" fill="none" stroke="rgba(148,163,184,0.2)" stroke-dasharray="2 3" stroke-width="1" />
            <text x="20" y="7.5" text-anchor="middle" fill="#d4a259" font-size="5.5" font-family="monospace" font-weight="700">N</text>
            <g class="sf-compass-needle" data-el="compass-needle">
              <polygon points="20,8 22.8,20 20,18 17.2,20" fill="#38bdf8" />
              <polygon points="20,32 22.2,20 20,22 17.8,20" fill="#64748b" />
              <circle cx="20" cy="20" r="2.2" fill="#d4a259" />
            </g>
          </svg>
          <div class="sf-chamber-meta">
            <div class="sf-chamber-code-row">
              <span class="sf-chamber-code sf-hud-mono" data-el="chamber-code">OPT-01</span>
              <span class="sf-tower-mini-pill sf-hud-mono" data-el="tower-mini-pill">并网 0/8</span>
            </div>
            <span class="sf-chamber-title" data-el="chamber-title">晨昏定日台</span>
          </div>
          <span class="sf-nav-chevron">▾</span>
        </button>

        <div class="sf-hud-panel sf-chapter-drawer" data-el="chapter-drawer">
          <div class="sf-drawer-head">
            <div class="sf-drawer-title-row">
              <span style="font-weight:700;color:#d4a259;">第一章 · 赫利俄斯光子阵列</span>
              <span class="sf-hud-mono" data-el="drawer-summary" style="color:#7dd3fc;">主塔并网 0/8</span>
            </div>
            <div class="sf-drawer-bars" data-el="drawer-bars"></div>
          </div>
          <div class="sf-chamber-list" data-el="chamber-list"></div>
          <div class="sf-drawer-footer">
            <button type="button" class="sf-action-btn" data-el="drawer-archive-btn">全章物理图鉴库</button>
            <button type="button" class="sf-action-btn" data-el="drawer-bb-btn">拓星者黑匣子库</button>
            <button type="button" class="sf-action-btn" data-el="drawer-replay-intro">🎬 重播开篇动画</button>
            <button type="button" class="sf-action-btn" data-el="drawer-replay-trans1" disabled title="通关 OPT-08 后解锁">🎬 重播转场①</button>
          </div>
        </div>

        <div class="sf-hud-panel sf-macro-return-bar" data-el="macro-return-bar">
          <button type="button" class="sf-exit-macro-btn" data-el="exit-macro-btn">
            <span>拉回全景</span>
            <span class="sf-kbd-tag sf-hud-mono">ESC</span>
          </button>
          <div class="sf-macro-focus-readout sf-hud-mono">
            <span data-el="macro-focus-device">MIR-01</span>
            <span>·</span>
            <span class="sf-macro-focus-angle" data-el="macro-focus-angle">135°</span>
          </div>
        </div>
      </div>

      <!-- Top-Right: Countdown Ring, Overload LED, BlackBox Badge, Sync & Gear Menu -->
      <div class="sf-hud-tr">
        <div class="sf-hud-panel sf-status-strip">
          <div class="sf-countdown-ring-wrap" data-el="countdown-wrap" data-phase="disabled">
            <svg class="sf-countdown-svg" viewBox="0 0 26 26" aria-hidden="true">
              <circle cx="13" cy="13" r="10" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="2.4" />
              <circle cx="13" cy="13" r="10" fill="none" stroke="#34d399" stroke-width="2.4" stroke-linecap="round" data-el="countdown-arc" />
            </svg>
            <div class="sf-countdown-text sf-hud-mono">
              <span class="sf-countdown-time" data-el="countdown-time">常稳校准态</span>
              <span class="sf-countdown-sub" data-el="countdown-sub">免计时</span>
            </div>
          </div>

          <div class="sf-overload-led sf-hud-mono" data-el="overload-led">
            <span class="sf-led-dot"></span>
            <span data-el="overload-text">SAFE</span>
          </div>

          <button type="button" class="sf-bb-pill-btn sf-hud-mono" data-el="bb-pill-btn" title="检视已解码的拓星者工程黑匣子">◆ DC-01</button>

          <button type="button" class="sf-sync-capsule" data-el="sync-capsule" data-status="local_only" title="点击打开家庭学习档案与云存档终端">
            <span class="sf-sync-dot" aria-hidden="true"></span>
            <span data-el="sync-label">本机存档 (未登录)</span>
          </button>

          <button type="button" class="sf-gear-btn" data-el="gear-btn" aria-label="工程设置菜单" title="设置与手感调校">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          </button>
        </div>

        <div class="sf-venting-banner sf-hud-mono" data-el="venting-banner">
          VENTING 3s · 紧急散热泄压中（已调机关完整保留）
        </div>

        <div class="sf-hud-panel sf-gear-menu" data-el="gear-menu">
          <div class="sf-menu-section">
            <div class="sf-menu-label">
              <span>Q25 拨盘操控手感</span>
              <strong class="sf-hud-mono">LIVE</strong>
            </div>
            <div class="sf-seg-group" style="display:grid;grid-template-columns:1fr;gap:4px;">
              <button type="button" class="sf-seg-btn active" data-el="q25-hybrid">智能分区（默认）</button>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                <button type="button" class="sf-seg-btn" data-el="q25-dial">仅游标环直拖</button>
                <button type="button" class="sf-seg-btn" data-el="q25-frame">仅镜框变速拖</button>
              </div>
            </div>
          </div>

          <div class="sf-menu-section">
            <div class="sf-menu-label">
              <span>Q25 阻尼系数</span>
              <strong class="sf-hud-mono" data-el="damping-val">0.18</strong>
            </div>
            <input type="range" class="sf-slider" data-el="damping-slider" min="0.05" max="0.40" step="0.01" value="0.18" />
          </div>

          <div class="sf-menu-section">
            <div class="sf-menu-label">
              <span>Q25 灵敏度倍率</span>
              <strong class="sf-hud-mono" data-el="sens-val">1.20×</strong>
            </div>
            <input type="range" class="sf-slider" data-el="sens-slider" min="0.50" max="2.00" step="0.05" value="1.20" />
          </div>

          <div class="sf-menu-divider"></div>

          <div class="sf-menu-section">
            <div class="sf-menu-label">
              <span>渲染画质档位</span>
            </div>
            <div class="sf-seg-group">
              <button type="button" class="sf-seg-btn active" data-el="quality-high">桌面高画质</button>
              <button type="button" class="sf-seg-btn" data-el="quality-tablet">平板均衡</button>
            </div>
          </div>

          <div class="sf-menu-divider"></div>

          <div class="sf-menu-section">
            <button type="button" class="sf-action-btn" style="width:100%;padding:7px 10px;font-weight:600;color:#bae6fd;border-color:rgba(56,189,248,0.45);" data-el="account-terminal-btn">
              ☁ 家庭学习档案 · 验证码登录 / 导出 JSON
            </button>
          </div>

          <div class="sf-menu-actions">
            <button type="button" class="sf-action-btn" data-el="mute-btn">声音开启</button>
            <button type="button" class="sf-action-btn" data-el="archive-btn">工程图鉴卡</button>
            <button type="button" class="sf-action-btn danger" data-el="reset-btn">重置本舱</button>
          </div>
        </div>
      </div>

      <!-- Bottom-Left: ARI-07 3-Tier Progressive Hint Ring -->
      <div class="sf-hud-bl">
        <button type="button" class="sf-hud-panel sf-hint-btn" data-el="hint-btn" title="向伴飞无人机 ARI-07 请求渐进遥测提示">
          <svg class="sf-hint-ring-svg" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="11" fill="rgba(15,23,42,0.88)" stroke="rgba(56,189,248,0.4)" stroke-width="1.2" />
            <circle cx="20" cy="20" r="4.2" fill="#38bdf8" />
            <path data-el="hint-seg-1" d="M 20 4 A 16 16 0 0 1 33.86 12" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="3" stroke-linecap="round" />
            <path data-el="hint-seg-2" d="M 33.86 28 A 16 16 0 0 1 6.14 28" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="3" stroke-linecap="round" />
            <path data-el="hint-seg-3" d="M 6.14 12 A 16 16 0 0 1 17 4.3" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="3" stroke-linecap="round" />
          </svg>
          <div class="sf-hint-meta">
            <span class="sf-hint-title sf-hud-mono">ARI-07 遥测</span>
            <span class="sf-hint-sub" data-el="hint-sub">L1 观测焦点</span>
          </div>
        </button>
      </div>

      <!-- Bottom-Right: Sapphire AR Tactical Eyepiece -->
      <div class="sf-hud-br">
        <button type="button" class="sf-ar-btn" data-el="ar-btn" title="切换 AR 战术全息解码目镜 (Tab / Space)">
          <div class="sf-ar-meta">
            <span class="sf-ar-title">AR 解码目镜</span>
            <span class="sf-ar-sub sf-hud-mono" data-el="ar-state-sub">全息目镜 · TAB</span>
          </div>
          <svg class="sf-aperture-svg" viewBox="0 0 48 48" aria-hidden="true">
            <defs>
              <clipPath id="sf-aperture-clip">
                <circle cx="24" cy="24" r="18" />
              </clipPath>
            </defs>
            <circle cx="24" cy="24" r="21" fill="rgba(15,23,42,0.9)" stroke="#38bdf8" stroke-width="1.6" />
            <circle cx="24" cy="24" r="18" fill="rgba(2,132,199,0.22)" />
            <g class="sf-aperture-blades" clip-path="url(#sf-aperture-clip)">
              <polygon points="24,6 38,14 28,22" fill="#1e293b" stroke="#38bdf8" stroke-width="0.9" />
              <polygon points="39.6,15 39.6,31 27,26" fill="#1e293b" stroke="#38bdf8" stroke-width="0.9" />
              <polygon points="38,34 24,42 22,28" fill="#1e293b" stroke="#38bdf8" stroke-width="0.9" />
              <polygon points="24,42 10,34 20,26" fill="#1e293b" stroke="#38bdf8" stroke-width="0.9" />
              <polygon points="8.4,33 8.4,17 21,22" fill="#1e293b" stroke="#38bdf8" stroke-width="0.9" />
              <polygon points="10,14 24,6 26,20" fill="#1e293b" stroke="#38bdf8" stroke-width="0.9" />
            </g>
            <circle cx="24" cy="24" r="4.5" fill="none" stroke="#7dd3fc" stroke-width="1.2" />
            <circle cx="24" cy="24" r="1.4" fill="#38bdf8" />
          </svg>
        </button>
      </div>

      <!-- Panoramic Contextual Instrument Deck (OPT-02 / 04 / 07) -->
      <div class="sf-hud-panel sf-special-deck" data-el="special-deck"></div>

      <!-- Macro Bottom-Center Brass Stepper Bar -->
      <div class="sf-macro-bar" data-el="macro-bar">
        <div class="sf-hud-panel sf-macro-paddles">
          <button type="button" class="sf-brass-paddle sf-hud-mono" data-el="step-minus">−5°</button>
          <div class="sf-macro-angle-box">
            <span class="sf-macro-angle-val sf-hud-mono" data-el="macro-bar-angle">135°</span>
          </div>
          <button type="button" class="sf-brass-paddle sf-hud-mono" data-el="step-plus">+5°</button>
        </div>
        <div class="sf-macro-kbd-hint sf-hud-mono" data-el="macro-part-pill" style="padding:3px 10px;border-radius:999px;background:rgba(15,23,42,0.82);border:1px solid rgba(148,163,184,0.25);margin-bottom:2px;">智能分区：拖底座游标环 = 极角直拖 · 拖上部框体 = 水平细调</div>
        <div class="sf-macro-kbd-hint sf-hud-mono">A / D 微调步进 · ESC 返回全景</div>
      </div>

      <!-- Bottom Single-Line Subtitle / Telemetry Strip -->
      <div class="sf-subtitle-strip" data-el="subtitle-strip" role="status" aria-live="polite">
        <span class="sf-wave-bars" aria-hidden="true">
          <span class="sf-wave-bar"></span>
          <span class="sf-wave-bar"></span>
          <span class="sf-wave-bar"></span>
          <span class="sf-wave-bar"></span>
          <span class="sf-wave-bar"></span>
        </span>
        <span class="sf-subtitle-role sf-hud-mono" data-el="subtitle-role">ARI-07 //</span>
        <span class="sf-subtitle-text" data-el="subtitle-text"></span>
      </div>
    `;
  }
}

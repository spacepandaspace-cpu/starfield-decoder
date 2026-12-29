/**
 * Starfield V2.0 — Family Study Profile & OTP Cloud Archive Terminal (D-ACC-01 ~ D-ACC-06)
 * - Zero password, zero student real-name / school / class collection
 * - Supports email / domestic phone 6-digit OTP verification (with local dev mailbox helper)
 * - Honest 6-state sync readout, 401 non-destructive re-auth, unsynced logout warning, JSON export & confirmed deletion
 */

import type {
  AuthChannel,
  ProgressPayloadV2,
  SyncCoordinatorSnapshot,
  SyncStatus,
} from '../core/types/save-contract';
import type {
  AuthCodeRequestResult,
  AuthVerifyResult,
} from '../core/state/sync-adapter';

export interface AccountModalCallbacks {
  onRequestCode: (identifier: string) => Promise<AuthCodeRequestResult>;
  onVerifyCode: (identifier: string, code: string) => Promise<AuthVerifyResult>;
  onManualSync: () => Promise<void>;
  onExportJson: () => Promise<{ ok: boolean; filename: string; data?: Record<string, unknown>; error?: string }>;
  onLogout: (forceDiscardPending: boolean) => Promise<{
    ok: boolean;
    requiresConfirm?: boolean;
    pendingCount?: number;
  }>;
  onDeleteAccount: (confirmPhrase: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenConflict?: () => void;
  onClose?: () => void;
}

const AUTH_MODAL_STYLE_ID = 'sf-account-auth-modal-styles';

function ensureAuthModalStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(AUTH_MODAL_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = AUTH_MODAL_STYLE_ID;
  style.textContent = `
.sf-auth-backdrop {
  position: fixed;
  inset: 0;
  z-index: 86;
  background: rgba(5, 10, 19, 0.82);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 18px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  color: #e2e8f0;
}

.sf-auth-backdrop.open {
  display: flex;
}

.sf-auth-card {
  width: min(520px, 100%);
  max-height: min(90vh, 720px);
  overflow-y: auto;
  border-radius: 14px;
  background: linear-gradient(165deg, #0f172a 0%, #1e293b 100%);
  border: 1px solid rgba(212, 162, 89, 0.55);
  box-shadow: 0 26px 68px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
}

.sf-auth-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.sf-auth-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 20px 13px;
  background: rgba(15, 23, 42, 0.86);
  border-bottom: 1px solid rgba(212, 162, 89, 0.28);
}

.sf-auth-kicker {
  font-size: 10px;
  letter-spacing: 0.16em;
  color: #d4a259;
  font-weight: 700;
}

.sf-auth-title {
  margin: 4px 0 0;
  font-size: 16px;
  font-weight: 700;
  color: #f8fafc;
}

.sf-auth-close {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.75);
  color: #cbd5e1;
  font-size: 16px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sf-auth-close:hover {
  border-color: rgba(56, 189, 248, 0.7);
  color: #f8fafc;
}

.sf-auth-body {
  padding: 18px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sf-auth-privacy {
  padding: 9px 12px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(56, 189, 248, 0.32);
  font-size: 11.5px;
  line-height: 1.5;
  color: #bae6fd;
}

.sf-auth-banner {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.5;
}

.sf-auth-banner.warn {
  background: rgba(154, 52, 18, 0.32);
  border: 1px solid rgba(251, 146, 60, 0.65);
  color: #ffedd5;
}

.sf-auth-banner.error {
  background: rgba(127, 29, 29, 0.38);
  border: 1px solid rgba(248, 113, 113, 0.65);
  color: #fecaca;
}

.sf-auth-banner.ok {
  background: rgba(6, 78, 59, 0.36);
  border: 1px solid rgba(52, 211, 153, 0.55);
  color: #d1fae5;
}

.sf-auth-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.sf-auth-tab {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.65);
  color: #cbd5e1;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.sf-auth-tab.active {
  border-color: rgba(212, 162, 89, 0.88);
  background: rgba(212, 162, 89, 0.22);
  color: #fef3c7;
}

.sf-auth-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sf-auth-label {
  font-size: 11.5px;
  color: #94a3b8;
  font-weight: 600;
}

.sf-auth-row {
  display: flex;
  gap: 8px;
}

.sf-auth-input {
  flex: 1;
  min-width: 0;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(9, 14, 26, 0.88);
  color: #f8fafc;
  font-size: 13px;
  outline: none;
}

.sf-auth-input:focus {
  border-color: #38bdf8;
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
}

.sf-auth-btn {
  padding: 9px 14px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(15, 23, 42, 0.85);
  color: #e2e8f0;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.sf-auth-btn:hover:not(:disabled) {
  border-color: rgba(56, 189, 248, 0.78);
  background: rgba(14, 116, 144, 0.32);
}

.sf-auth-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sf-auth-btn.primary {
  border-color: rgba(212, 162, 89, 0.9);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.36), rgba(146, 102, 40, 0.3));
  color: #fef3c7;
}

.sf-auth-btn.primary:hover:not(:disabled) {
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.48), rgba(146, 102, 40, 0.42));
}

.sf-auth-btn.danger {
  border-color: rgba(239, 68, 68, 0.65);
  background: rgba(127, 29, 29, 0.34);
  color: #fecaca;
}

.sf-auth-btn.danger:hover:not(:disabled) {
  background: rgba(153, 27, 27, 0.55);
}

.sf-auth-devbox {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 11px;
  border-radius: 8px;
  background: rgba(14, 116, 144, 0.24);
  border: 1px dashed rgba(56, 189, 248, 0.6);
  font-size: 11.5px;
  color: #e0f2fe;
}

.sf-auth-meta-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.25);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sf-auth-meta-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.sf-auth-divider {
  height: 1px;
  background: rgba(148, 163, 184, 0.18);
}

.sf-auth-actions-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
`;
  document.head.appendChild(style);
}

function formatSyncStatusTitle(status: SyncStatus): { text: string; color: string } {
  switch (status) {
    case 'synced':
      return { text: '云端已同步 ✓', color: '#34d399' };
    case 'syncing':
      return { text: '同步中...', color: '#38bdf8' };
    case 'offline_queued':
      return { text: '离线暂存 (待联网重放)', color: '#f59e0b' };
    case 'auth_expired':
      return { text: '会话过期 · 待验证续传（内存进度已保护）', color: '#fb923c' };
    case 'conflict':
      return { text: '存档冲突待裁决 (HTTP 409)', color: '#f87171' };
    case 'local_only':
    default:
      return { text: '本机存档 (未登录)', color: '#94a3b8' };
  }
}

export class AccountAuthModal {
  private readonly backdrop: HTMLDivElement;
  private readonly bodyEl: HTMLElement;
  private readonly callbacks: AccountModalCallbacks;

  private openState = false;
  private channel: AuthChannel = 'email';
  private identifierInputVal = '';
  private otpInputVal = '';
  private devOtpHint: string | null = null;
  private cooldownSec = 0;
  private cooldownTimer: number | null = null;
  private busy = false;
  private feedback: { kind: 'ok' | 'warn' | 'error'; text: string } | null = null;
  private confirmLogoutPendingCount: number | null = null;
  private showDeleteConfirm = false;
  private deleteConfirmPhrase = '';
  private snapshot: SyncCoordinatorSnapshot;

  constructor(
    container: HTMLElement,
    callbacks: AccountModalCallbacks,
    initialSnapshot: SyncCoordinatorSnapshot,
  ) {
    ensureAuthModalStyles();
    this.callbacks = callbacks;
    this.snapshot = initialSnapshot;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sf-auth-backdrop';
    this.backdrop.dataset.el = 'account-auth-modal';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.innerHTML = `
      <div class="sf-auth-card">
        <div class="sf-auth-header">
          <div>
            <div class="sf-auth-kicker sf-auth-mono">D-ACC-01..06 // FAMILY STUDY ARCHIVE TERMINAL</div>
            <h3 class="sf-auth-title">家庭学习档案 · 云存档同步终端</h3>
          </div>
          <button type="button" class="sf-auth-close" data-action="close" aria-label="关闭">×</button>
        </div>
        <div class="sf-auth-body" data-el="auth-body"></div>
      </div>
    `;
    container.appendChild(this.backdrop);
    this.bodyEl = this.backdrop.querySelector<HTMLElement>('[data-el="auth-body"]')!;

    this.backdrop.addEventListener('click', (ev) => {
      if (ev.target === this.backdrop) {
        this.close();
      }
      const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
      if (!btn) return;
      void this.handleAction(btn.dataset.action!);
    });
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public syncState(nextSnapshot: SyncCoordinatorSnapshot): void {
    this.snapshot = nextSnapshot;
    if (this.openState) {
      this.render();
    }
  }

  public open(latestSnapshot?: SyncCoordinatorSnapshot): void {
    if (latestSnapshot) {
      this.snapshot = latestSnapshot;
    }
    if (this.snapshot.authExpiredSession) {
      this.channel = this.snapshot.authExpiredSession.channel;
    }
    this.confirmLogoutPendingCount = null;
    this.showDeleteConfirm = false;
    this.deleteConfirmPhrase = '';
    this.feedback = null;
    this.openState = true;
    this.backdrop.classList.add('open');
    this.render();
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.backdrop.classList.remove('open');
    this.callbacks.onClose?.();
  }

  public dispose(): void {
    if (this.cooldownTimer !== null) {
      window.clearInterval(this.cooldownTimer);
      this.cooldownTimer = null;
    }
    this.backdrop.remove();
  }

  private startCooldown(sec: number): void {
    this.cooldownSec = Math.max(0, Math.ceil(sec));
    if (this.cooldownTimer !== null) {
      window.clearInterval(this.cooldownTimer);
      this.cooldownTimer = null;
    }
    if (this.cooldownSec <= 0) return;
    this.cooldownTimer = window.setInterval(() => {
      this.cooldownSec = Math.max(0, this.cooldownSec - 1);
      if (this.cooldownSec <= 0 && this.cooldownTimer !== null) {
        window.clearInterval(this.cooldownTimer);
        this.cooldownTimer = null;
      }
      if (this.openState) {
        const sendBtn = this.bodyEl.querySelector<HTMLButtonElement>('[data-action="send-code"]');
        if (sendBtn) {
          sendBtn.disabled = this.busy || this.cooldownSec > 0;
          sendBtn.textContent =
            this.cooldownSec > 0 ? `${this.cooldownSec}s 后重发` : '获取 6 位验证码';
        }
      }
    }, 1000);
  }

  private triggerJsonDownload(filename: string, data: Record<string, unknown>): void {
    const jsonText = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'starfield_v2_archive.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private captureInputs(): void {
    const idEl = this.bodyEl.querySelector<HTMLInputElement>('[data-input="identifier"]');
    if (idEl) this.identifierInputVal = idEl.value;
    const otpEl = this.bodyEl.querySelector<HTMLInputElement>('[data-input="otp"]');
    if (otpEl) this.otpInputVal = otpEl.value;
    const delEl = this.bodyEl.querySelector<HTMLInputElement>('[data-input="delete-confirm"]');
    if (delEl) this.deleteConfirmPhrase = delEl.value;
  }

  private async handleAction(action: string): Promise<void> {
    this.captureInputs();

    if (action === 'close') {
      this.close();
      return;
    }

    if (action === 'switch-email') {
      this.channel = 'email';
      this.feedback = null;
      this.render();
      return;
    }

    if (action === 'switch-phone') {
      this.channel = 'phone';
      this.feedback = null;
      this.render();
      return;
    }

    if (action === 'fill-dev-otp' && this.devOtpHint) {
      this.otpInputVal = this.devOtpHint;
      this.render();
      return;
    }

    if (action === 'send-code') {
      if (this.busy || this.cooldownSec > 0) return;
      this.busy = true;
      this.feedback = null;
      this.render();
      const res = await this.callbacks.onRequestCode(this.identifierInputVal);
      this.busy = false;
      if (!res.ok) {
        if (res.cooldownSec) this.startCooldown(res.cooldownSec);
        this.feedback = { kind: 'error', text: res.error ?? '验证码请求失败' };
      } else {
        this.devOtpHint = res.devCode ?? null;
        this.startCooldown(res.cooldownSec ?? 60);
        this.feedback = {
          kind: 'ok',
          text: `验证码已发送至 ${res.maskedIdentifier ?? '目标通道'}（5 分钟内有效）`,
        };
      }
      this.render();
      return;
    }

    if (action === 'verify-login') {
      if (this.busy) return;
      this.busy = true;
      this.feedback = null;
      this.render();
      const res = await this.callbacks.onVerifyCode(this.identifierInputVal, this.otpInputVal);
      this.busy = false;
      if (!res.ok) {
        this.feedback = { kind: 'error', text: res.error ?? '登录校验失败' };
        this.render();
        return;
      }
      this.otpInputVal = '';
      this.devOtpHint = null;
      this.feedback = {
        kind: 'ok',
        text: res.switchedAccount
          ? `已登录家庭档案 ${res.session?.maskedIdentifier ?? ''} 并载入云端进度`
          : `已重新验证 ${res.session?.maskedIdentifier ?? ''}，内存与离线进度已无损续传云端`,
      };
      this.render();
      return;
    }

    if (action === 'manual-sync') {
      if (this.busy) return;
      this.busy = true;
      this.feedback = null;
      this.render();
      await this.callbacks.onManualSync();
      this.busy = false;
      if (this.snapshot.status === 'synced') {
        this.feedback = { kind: 'ok', text: `云端同步完成 (rev.${this.snapshot.revision})` };
      } else if (this.snapshot.lastErrorMessage) {
        this.feedback = { kind: 'warn', text: this.snapshot.lastErrorMessage };
      }
      this.render();
      return;
    }

    if (action === 'open-conflict') {
      this.close();
      this.callbacks.onOpenConflict?.();
      return;
    }

    if (action === 'export-json') {
      if (this.busy) return;
      this.busy = true;
      this.render();
      const res = await this.callbacks.onExportJson();
      this.busy = false;
      if (!res.ok || !res.data) {
        this.feedback = { kind: 'error', text: res.error ?? '导出进度失败' };
      } else {
        this.triggerJsonDownload(res.filename, res.data);
        this.feedback = { kind: 'ok', text: `已导出存档文件：${res.filename}` };
      }
      this.render();
      return;
    }

    if (action === 'request-logout') {
      if (this.busy) return;
      this.busy = true;
      this.render();
      const res = await this.callbacks.onLogout(false);
      this.busy = false;
      if (res.requiresConfirm) {
        this.confirmLogoutPendingCount = res.pendingCount ?? 1;
        this.render();
        return;
      }
      this.confirmLogoutPendingCount = null;
      this.identifierInputVal = '';
      this.otpInputVal = '';
      this.devOtpHint = null;
      this.feedback = {
        kind: 'ok',
        text: '已安全退出账号，本机凭证与该账号缓存已彻底清除',
      };
      this.render();
      return;
    }

    if (action === 'cancel-logout') {
      this.confirmLogoutPendingCount = null;
      this.render();
      return;
    }

    if (action === 'confirm-force-logout') {
      if (this.busy) return;
      this.busy = true;
      this.render();
      await this.callbacks.onLogout(true);
      this.busy = false;
      this.confirmLogoutPendingCount = null;
      this.identifierInputVal = '';
      this.otpInputVal = '';
      this.devOtpHint = null;
      this.feedback = {
        kind: 'ok',
        text: '已放弃未同步改动并退出账号，本机缓存已彻底隔离清理',
      };
      this.render();
      return;
    }

    if (action === 'toggle-delete-zone') {
      this.showDeleteConfirm = !this.showDeleteConfirm;
      this.deleteConfirmPhrase = '';
      this.render();
      return;
    }

    if (action === 'confirm-delete-account') {
      if (this.busy) return;
      this.busy = true;
      this.render();
      const res = await this.callbacks.onDeleteAccount(this.deleteConfirmPhrase);
      this.busy = false;
      if (!res.ok) {
        this.feedback = { kind: 'error', text: res.error ?? '注销失败' };
        this.render();
        return;
      }
      this.showDeleteConfirm = false;
      this.deleteConfirmPhrase = '';
      this.identifierInputVal = '';
      this.otpInputVal = '';
      this.feedback = {
        kind: 'ok',
        text: '家庭账号及全部云端/本机存档已永久注销并彻底清除',
      };
      this.render();
    }
  }

  private render(): void {
    const s = this.snapshot;
    const statusInfo = formatSyncStatusTitle(s.status);

    const feedbackHtml = this.feedback
      ? `<div class="sf-auth-banner ${this.feedback.kind}">${this.escapeHtml(this.feedback.text)}</div>`
      : '';

    if (s.session) {
      // 已登录家庭档案管理态
      const logoutWarnHtml =
        this.confirmLogoutPendingCount !== null
          ? `
            <div class="sf-auth-banner warn">
              <strong>未同步进度提醒：</strong>尚有 <strong>${this.confirmLogoutPendingCount}</strong> 项离线进度未同步至云端，确认退出将放弃本机未同步改动！
              <div style="display:flex;gap:8px;margin-top:8px;">
                <button type="button" class="sf-auth-btn" data-action="cancel-logout">取消，留在当前账号</button>
                <button type="button" class="sf-auth-btn danger" data-action="confirm-force-logout">确认放弃并退出</button>
              </div>
            </div>
          `
          : '';

      const conflictActionHtml =
        s.status === 'conflict'
          ? `
            <div class="sf-auth-banner warn" style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <span>检测到云端与本机存在瞬时舱室摆位差异（星级与黑匣子已单调保底）</span>
              <button type="button" class="sf-auth-btn primary" data-action="open-conflict">打开二选一裁决</button>
            </div>
          `
          : '';

      const errorHintHtml =
        s.lastErrorMessage && s.status !== 'synced' && s.status !== 'conflict'
          ? `<div class="sf-auth-banner warn">${this.escapeHtml(s.lastErrorMessage)}</div>`
          : '';

      const deleteZoneHtml = this.showDeleteConfirm
        ? `
          <div class="sf-auth-banner error" style="display:flex;flex-direction:column;gap:8px;">
            <div><strong>高危操作二次确认（D-ACC-06）：</strong>注销后将立即永久删除该家庭账号的云端全部星级、黑匣子进度与会话，不可恢复。请输入大写 <code class="sf-auth-mono">DELETE</code> 确认：</div>
            <div class="sf-auth-row">
              <input type="text" class="sf-auth-input sf-auth-mono" data-input="delete-confirm" placeholder="输入 DELETE 确认删档" value="${this.escapeAttr(this.deleteConfirmPhrase)}" />
              <button type="button" class="sf-auth-btn danger" data-action="confirm-delete-account" ${this.busy ? 'disabled' : ''}>永久注销删档</button>
            </div>
          </div>
        `
        : '';

      this.bodyEl.innerHTML = `
        <div class="sf-auth-privacy">
          <strong>隐私合规（D-ACC-06）：</strong>仅保存内部档案编号 <code class="sf-auth-mono">${this.escapeHtml(s.session.accountId)}</code>、脱敏标识与光学实验进度 JSON，零采集学生真实姓名/学校/班级。
        </div>

        ${feedbackHtml}
        ${conflictActionHtml}
        ${errorHintHtml}
        ${logoutWarnHtml}

        <div class="sf-auth-meta-box">
          <div class="sf-auth-meta-line">
            <span style="color:#94a3b8;">当前绑定家庭账号</span>
            <strong class="sf-auth-mono" style="color:#fef3c7;">${this.escapeHtml(s.session.maskedIdentifier)}</strong>
          </div>
          <div class="sf-auth-meta-line">
            <span style="color:#94a3b8;">同步状态机</span>
            <strong class="sf-auth-mono" style="color:${statusInfo.color};">${statusInfo.text}</strong>
          </div>
          <div class="sf-auth-meta-line">
            <span style="color:#94a3b8;">云端乐观锁版本 / 待重放队列</span>
            <span class="sf-auth-mono">rev.${s.revision} · 待传 ${s.pendingCount} 项</span>
          </div>
          ${
            s.lastSyncedAt
              ? `<div class="sf-auth-meta-line"><span style="color:#94a3b8;">最近云端落盘时间</span><span class="sf-auth-mono" style="font-size:11px;color:#cbd5e1;">${this.escapeHtml(s.lastSyncedAt)}</span></div>`
              : ''
          }
        </div>

        <div class="sf-auth-actions-grid">
          <button type="button" class="sf-auth-btn primary" data-action="manual-sync" ${this.busy ? 'disabled' : ''}>
            ↻ 立即同步 / 重试队列
          </button>
          <button type="button" class="sf-auth-btn" data-action="export-json" ${this.busy ? 'disabled' : ''}>
            ⬇ 导出进度 JSON
          </button>
          <button type="button" class="sf-auth-btn" data-action="request-logout" ${this.busy ? 'disabled' : ''}>
            ⎋ 退出当前账号
          </button>
          <button type="button" class="sf-auth-btn danger" data-action="toggle-delete-zone" ${this.busy ? 'disabled' : ''}>
            ✕ 申请注销并删除云端数据
          </button>
        </div>

        ${deleteZoneHtml}
      `;
      return;
    }

    // 未登录态 或 401 会话过期保活续传态
    const expiredNoticeHtml = s.authExpiredSession
      ? `
        <div class="sf-auth-banner warn">
          <strong>401 会话已过期（进度零丢失保护中）：</strong>原账号 <strong class="sf-auth-mono">${this.escapeHtml(s.authExpiredSession.maskedIdentifier)}</strong> 尚有内存/离线进度（待同步 ${s.pendingCount} 项）完整保存在本机分桶。重新验证同一账号即刻无损续传；若验证另一账号将切换至新账号云档。
        </div>
      `
      : '';

    const placeholder =
      this.channel === 'email' ? '请输入家长邮箱，如 parent@example.com' : '请输入 11 位国内手机号，如 13800000000';
    const inputType = this.channel === 'email' ? 'email' : 'tel';

    const devBoxHtml = this.devOtpHint
      ? `
        <div class="sf-auth-devbox sf-auth-mono">
          <span>[本地联调信箱] 一次性验证码：<strong>${this.escapeHtml(this.devOtpHint)}</strong></span>
          <button type="button" class="sf-auth-btn" style="padding:4px 9px;font-size:11px;" data-action="fill-dev-otp">一键填入</button>
        </div>
      `
      : '';

    this.bodyEl.innerHTML = `
      <div class="sf-auth-privacy">
        <strong>家庭验证码免密通行（D-ACC-01）：</strong>家长通过邮箱或国内手机号获取 6 位一次性验证码即可跨电脑/平板同步实验进度；无需记忆密码，不采集学生姓名、学校、班级等非必要个人信息。
      </div>

      ${expiredNoticeHtml}
      ${feedbackHtml}

      <div class="sf-auth-tabs">
        <button type="button" class="sf-auth-tab ${this.channel === 'email' ? 'active' : ''}" data-action="switch-email">✉ 家庭邮箱验证码</button>
        <button type="button" class="sf-auth-tab ${this.channel === 'phone' ? 'active' : ''}" data-action="switch-phone">📱 国内手机号验证码</button>
      </div>

      <div class="sf-auth-field">
        <label class="sf-auth-label">${this.channel === 'email' ? '家庭电子邮箱' : '国内手机号码 (+86)'}</label>
        <div class="sf-auth-row">
          <input
            type="${inputType}"
            class="sf-auth-input sf-auth-mono"
            data-input="identifier"
            placeholder="${placeholder}"
            value="${this.escapeAttr(this.identifierInputVal)}"
            autocomplete="off"
          />
          <button
            type="button"
            class="sf-auth-btn"
            data-action="send-code"
            ${this.busy || this.cooldownSec > 0 ? 'disabled' : ''}
          >
            ${this.cooldownSec > 0 ? `${this.cooldownSec}s 后重发` : '获取 6 位验证码'}
          </button>
        </div>
      </div>

      ${devBoxHtml}

      <div class="sf-auth-field">
        <label class="sf-auth-label">6 位一次性数字验证码</label>
        <div class="sf-auth-row">
          <input
            type="text"
            inputmode="numeric"
            maxlength="6"
            class="sf-auth-input sf-auth-mono"
            data-input="otp"
            placeholder="输入 6 位验证码"
            value="${this.escapeAttr(this.otpInputVal)}"
            autocomplete="one-time-code"
          />
          <button
            type="button"
            class="sf-auth-btn primary"
            data-action="verify-login"
            ${this.busy ? 'disabled' : ''}
          >
            ${s.authExpiredSession ? '▶ 验证并无损续传' : '▶ 验证并开启云同步'}
          </button>
        </div>
      </div>

      <div class="sf-auth-divider"></div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="sf-auth-mono" style="font-size:11px;color:${statusInfo.color};">当前状态：${statusInfo.text}</span>
        <button type="button" class="sf-auth-btn" style="padding:6px 11px;font-size:11.5px;" data-action="export-json" ${this.busy ? 'disabled' : ''}>
          ⬇ 导出当前本机进度 JSON
        </button>
      </div>
    `;
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private escapeAttr(str: string): string {
    return this.escapeHtml(str).replace(/'/g, '&#39;');
  }
}

export function buildExportFallbackProgress(
  payload: ProgressPayloadV2 | null,
): ProgressPayloadV2 | null {
  return payload;
}

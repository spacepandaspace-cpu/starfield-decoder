/**
 * Starfield V2.0 — 409 Cloud Save Conflict Resolution Dialog
 * Allows choosing between cloud active snapshot vs local active snapshot,
 * while guaranteeing monotonic union merge for stars, blackBoxes, and archives.
 */

export type ConflictChoice = 'cloud' | 'local';

export interface ConflictSnapshotPreview {
  chamberId: string;
  revision?: number;
  updatedAt?: string;
  deviceSummary?: string;
  mergedGuarantee?: string;
}

export interface ConflictSummary {
  cloud: ConflictSnapshotPreview;
  local: ConflictSnapshotPreview;
}

const CONFLICT_STYLE_ID = 'sf-conflict-dialog-styles';

function ensureConflictStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(CONFLICT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = CONFLICT_STYLE_ID;
  style.textContent = `
.sf-conflict-backdrop {
  position: fixed;
  inset: 0;
  z-index: 70;
  background: rgba(6, 11, 20, 0.8);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 20px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  color: #e2e8f0;
}

.sf-conflict-backdrop.open {
  display: flex;
}

.sf-conflict-card {
  width: min(560px, 100%);
  border-radius: 14px;
  background: linear-gradient(165deg, #111827 0%, #1e293b 100%);
  border: 1px solid rgba(212, 162, 89, 0.5);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}

.sf-conflict-header {
  padding: 14px 20px;
  background: rgba(15, 23, 42, 0.8);
  border-bottom: 1px solid rgba(212, 162, 89, 0.28);
}

.sf-conflict-kicker {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: #f59e0b;
  font-weight: 700;
}

.sf-conflict-title {
  margin: 4px 0 0;
  font-size: 16px;
  font-weight: 700;
  color: #f8fafc;
}

.sf-conflict-body {
  padding: 18px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sf-conflict-notice {
  padding: 10px 12px;
  border-radius: 9px;
  background: rgba(14, 116, 144, 0.24);
  border: 1px solid rgba(56, 189, 248, 0.45);
  font-size: 12px;
  line-height: 1.55;
  color: #e0f2fe;
}

.sf-conflict-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.sf-conflict-col {
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.68);
  border: 1px solid rgba(148, 163, 184, 0.26);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sf-conflict-col-title {
  font-size: 12px;
  font-weight: 700;
  color: #d4a259;
}

.sf-conflict-col-meta {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: #94a3b8;
  line-height: 1.55;
  white-space: pre-line;
}

.sf-conflict-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.sf-conflict-btn {
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.sf-conflict-btn.cloud {
  border: 1px solid rgba(56, 189, 248, 0.78);
  background: rgba(14, 116, 144, 0.35);
  color: #e0f2fe;
}

.sf-conflict-btn.cloud:hover {
  background: rgba(14, 116, 144, 0.55);
}

.sf-conflict-btn.local {
  border: 1px solid rgba(212, 162, 89, 0.78);
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.28), rgba(146, 102, 40, 0.24));
  color: #fef3c7;
}

.sf-conflict-btn.local:hover {
  background: linear-gradient(180deg, rgba(212, 162, 89, 0.42), rgba(146, 102, 40, 0.36));
}

@media (max-width: 520px) {
  .sf-conflict-grid,
  .sf-conflict-actions {
    grid-template-columns: 1fr;
  }
}
`;
  document.head.appendChild(style);
}

export class ConflictDialog {
  private readonly backdrop: HTMLDivElement;
  private readonly cloudMetaEl: HTMLElement;
  private readonly localMetaEl: HTMLElement;
  private pendingResolve: ((choice: ConflictChoice) => void) | null = null;

  constructor(container: HTMLElement) {
    ensureConflictStyles();
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sf-conflict-backdrop';
    this.backdrop.setAttribute('role', 'alertdialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.innerHTML = `
      <div class="sf-conflict-card">
        <div class="sf-conflict-header">
          <div class="sf-conflict-kicker">HTTP 409 // SYNC SNAPSHOT CONFLICT</div>
          <h3 class="sf-conflict-title">检测到云端与本机舱室摆位存在差异</h3>
        </div>
        <div class="sf-conflict-body">
          <div class="sf-conflict-notice">
            <strong>无损合并保障：</strong>无论选择哪一份当前舱室摆位，双方账号已获得的<strong>全部星级（Stars）、黑匣子（Data Cores）与深空物理工程图鉴卡（Archives）</strong>均会按单调并集自动保留，绝不丢星或丢失收集记录。
          </div>

          <div class="sf-conflict-grid">
            <div class="sf-conflict-col">
              <div class="sf-conflict-col-title">云端最新快照</div>
              <div class="sf-conflict-col-meta" data-el="cloud-meta"></div>
            </div>
            <div class="sf-conflict-col">
              <div class="sf-conflict-col-title">本机当前快照</div>
              <div class="sf-conflict-col-meta" data-el="local-meta"></div>
            </div>
          </div>

          <div class="sf-conflict-actions">
            <button type="button" class="sf-conflict-btn cloud" data-choice="cloud">采用云端最新摆位</button>
            <button type="button" class="sf-conflict-btn local" data-choice="local">保留本机当前摆位</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.backdrop);

    this.cloudMetaEl = this.backdrop.querySelector<HTMLElement>('[data-el="cloud-meta"]')!;
    this.localMetaEl = this.backdrop.querySelector<HTMLElement>('[data-el="local-meta"]')!;

    this.backdrop.querySelector<HTMLButtonElement>('[data-choice="cloud"]')?.addEventListener('click', () => {
      this.resolveWith('cloud');
    });

    this.backdrop.querySelector<HTMLButtonElement>('[data-choice="local"]')?.addEventListener('click', () => {
      this.resolveWith('local');
    });
  }

  public isOpen(): boolean {
    return this.backdrop.classList.contains('open');
  }

  public show(summary: ConflictSummary): Promise<ConflictChoice> {
    this.cloudMetaEl.textContent = this.formatPreview(summary.cloud);
    this.localMetaEl.textContent = this.formatPreview(summary.local);
    this.backdrop.classList.add('open');

    return new Promise<ConflictChoice>((resolve) => {
      this.pendingResolve = resolve;
    });
  }

  public close(): void {
    this.backdrop.classList.remove('open');
    this.pendingResolve = null;
  }

  public dispose(): void {
    this.close();
    this.backdrop.remove();
  }

  private resolveWith(choice: ConflictChoice): void {
    const resolve = this.pendingResolve;
    this.close();
    resolve?.(choice);
  }

  private formatPreview(preview: ConflictSnapshotPreview): string {
    const lines: string[] = [`舱室: ${preview.chamberId}`];
    if (preview.revision !== undefined) {
      lines.push(`版本: rev.${preview.revision}`);
    }
    if (preview.updatedAt) {
      lines.push(`时间: ${preview.updatedAt}`);
    }
    if (preview.deviceSummary) {
      lines.push(`摆位: ${preview.deviceSummary}`);
    }
    if (preview.mergedGuarantee) {
      lines.push(`并集保底: ${preview.mergedGuarantee}`);
    }
    return lines.join('\n');
  }
}

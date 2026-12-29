import type { ChamberInputSnapshot } from './physics-contract.ts';

export type Q25ControlMode = 'hybrid' | 'dial_ring' | 'frame_drag';
export type QualityTier = 'desktop_high' | 'tablet_balanced';

export interface ChamberRecordV2 {
  stars: 0 | 1 | 2 | 3;
  bestSteps: number;
  zeroOverload: boolean;
  clearedAt?: string;
}

export interface ProgressPayloadV2 {
  format: 2;
  contentVersion: string;
  currentChapter: string;
  currentChamber: string;
  chambers: Record<string, ChamberRecordV2>;
  blackBoxes: string[];
  archives: string[];
  activeSnapshot: ChamberInputSnapshot;
}

export interface Q25TuningParams {
  mode: Q25ControlMode;
  /** 游标环或边缘拖动阻尼系数 (0.05 ~ 0.40) */
  damping: number;
  /** 灵敏度倍率 (0.5 ~ 2.0) */
  sensitivity: number;
  /** 步进刻度角（默认 5°） */
  stepDeg: number;
}

export interface LocalPreferencesV2 {
  qualityProfile: QualityTier;
  q25: Q25TuningParams;
  arDefaultOn: boolean;
  muted: boolean;
  reduceMotion: boolean;
}

/**
 * 诚实同步状态机 6 态契约（严禁伪造已同步）：
 * - local_only: 未登录本机存档
 * - synced: 云端已同步
 * - syncing: 正在与云端同步中
 * - offline_queued: 离线或服务端暂不可用，进度已按 accountId 分桶暂存待重放
 * - auth_expired: 401 会话过期暂停同步（100% 保留当前内存与离线队列进度，待验证续传）
 * - conflict: 409 瞬时现场差异待玩家二选一裁决（星级/黑匣子/图鉴已单调并集保底）
 */
export type SyncStatus =
  | 'local_only'
  | 'synced'
  | 'syncing'
  | 'offline_queued'
  | 'auth_expired'
  | 'conflict';

export type AuthChannel = 'email' | 'phone';

export interface AccountSessionV2 {
  accountId: string;
  channel: AuthChannel;
  maskedIdentifier: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
}

export interface CloudProgressRecordV2 {
  accountId: string;
  revision: number;
  writeId: string | null;
  updatedAt: string | null;
  progress: ProgressPayloadV2 | null;
}

export interface PendingSyncWriteV2 {
  writeId: string;
  baseRevision: number;
  progress: ProgressPayloadV2;
  enqueuedAt: string;
  transmitted: boolean;
  attemptCount: number;
}

export interface AccountSyncBucketV2 {
  accountId: string;
  revision: number;
  lastSyncedWriteId: string | null;
  lastSyncedAt: string | null;
  cachedProgress: ProgressPayloadV2 | null;
  pendingQueue: PendingSyncWriteV2[];
}

export interface SyncConflictContextV2 {
  accountId: string;
  writeId: string;
  localProgress: ProgressPayloadV2;
  remoteRecord: CloudProgressRecordV2 & { progress: ProgressPayloadV2 };
  mergedBase: ProgressPayloadV2;
}

export type SyncErrorReason = 'network' | 'http_401' | 'http_5xx' | 'http_4xx' | null;

export interface SyncCoordinatorSnapshot {
  status: SyncStatus;
  session: AccountSessionV2 | null;
  authExpiredSession: AccountSessionV2 | null;
  revision: number;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastErrorReason: SyncErrorReason;
  lastErrorMessage: string | null;
  conflict: SyncConflictContextV2 | null;
}

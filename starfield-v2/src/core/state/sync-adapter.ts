import type { ChamberInputSnapshot, DeviceControlState } from '../types/physics-contract.ts';
import type {
  AccountSessionV2,
  AccountSyncBucketV2,
  AuthChannel,
  ChamberRecordV2,
  CloudProgressRecordV2,
  LocalPreferencesV2,
  ProgressPayloadV2,
  SyncConflictContextV2,
  SyncCoordinatorSnapshot,
  SyncErrorReason,
  SyncStatus,
} from '../types/save-contract.ts';

export const PREFS_STORAGE_KEY = 'starfield_v2_local_prefs_v3';
export const GUEST_PROGRESS_STORAGE_KEY = 'starfield_v2_progress';
export const ACTIVE_SESSION_STORAGE_KEY = 'starfield_v2_active_session_v1';
export const EXPIRED_SESSION_STORAGE_KEY = 'starfield_v2_expired_session_v1';
export const ACCOUNT_SYNC_BUCKET_PREFIX = 'starfield_v2_sync:';

export const DEFAULT_LOCAL_PREFERENCES_V2: LocalPreferencesV2 = {
  qualityProfile: 'desktop_high',
  q25: {
    mode: 'hybrid',
    damping: 0.18,
    sensitivity: 1.2,
    stepDeg: 5,
  },
  arDefaultOn: false,
  muted: false,
  reduceMotion: false,
};

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/**
 * 纯内存存储实现（供跨设备自动化联调单测模拟桌面端 / 平板端独立本机存储）
 */
export class InMemoryStorage implements MinimalStorage {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  keys(): string[] {
    return Array.from(this.map.keys()).sort();
  }

  clear(): void {
    this.map.clear();
  }
}

function getSafeGlobalStorage(): MinimalStorage | null {
  try {
    const g = globalThis as { localStorage?: MinimalStorage };
    if (
      g &&
      g.localStorage &&
      typeof g.localStorage.getItem === 'function' &&
      typeof g.localStorage.setItem === 'function'
    ) {
      return g.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

function removeStorageKey(storage: MinimalStorage | null, key: string): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(key);
    } else {
      storage.setItem(key, '');
    }
  } catch {
    // ignore quota or security error
  }
}

export function getAccountBucketKey(accountId: string): string {
  return `${ACCOUNT_SYNC_BUCKET_PREFIX}${accountId}`;
}

export function cloneInputSnapshot(src: ChamberInputSnapshot): ChamberInputSnapshot {
  const controls: Record<string, DeviceControlState> = {};
  for (const [id, ctrl] of Object.entries(src.controls ?? {})) {
    controls[id] = {
      deviceId: ctrl.deviceId,
      detentIndex: ctrl.detentIndex,
      ...(ctrl.secondaryDetent !== undefined ? { secondaryDetent: ctrl.secondaryDetent } : {}),
      ...(ctrl.mountedSocketId !== undefined ? { mountedSocketId: ctrl.mountedSocketId } : {}),
    };
  }
  return {
    chamberId: src.chamberId,
    discipline: src.discipline,
    controls,
    ...(src.pulseTriggered !== undefined ? { pulseTriggered: src.pulseTriggered } : {}),
  };
}

export function cloneProgressPayload(payload: ProgressPayloadV2): ProgressPayloadV2 {
  const chambers: Record<string, ChamberRecordV2> = {};
  for (const [id, rec] of Object.entries(payload.chambers ?? {})) {
    chambers[id] = {
      stars: rec.stars,
      bestSteps: rec.bestSteps,
      zeroOverload: rec.zeroOverload,
      ...(rec.clearedAt ? { clearedAt: rec.clearedAt } : {}),
    };
  }
  return {
    format: 2,
    contentVersion: payload.contentVersion,
    currentChapter: payload.currentChapter,
    currentChamber: payload.currentChamber,
    chambers,
    blackBoxes: Array.from(new Set(payload.blackBoxes ?? [])).sort(),
    archives: Array.from(new Set(payload.archives ?? [])).sort(),
    activeSnapshot: cloneInputSnapshot(payload.activeSnapshot),
  };
}

/**
 * 将存档中的瞬时快照安全合并至目标舱室的初始控制表（支持 OPT-05 卡口装卸与 OPT-03 镜角精准恢复）
 */
export function restoreChamberSnapshot(
  baseSnapshot: ChamberInputSnapshot,
  savedSnapshot?: ChamberInputSnapshot | null,
): ChamberInputSnapshot {
  const merged = cloneInputSnapshot(baseSnapshot);
  if (
    !savedSnapshot ||
    savedSnapshot.chamberId !== baseSnapshot.chamberId ||
    savedSnapshot.discipline !== baseSnapshot.discipline
  ) {
    return merged;
  }

  for (const [id, savedCtrl] of Object.entries(savedSnapshot.controls ?? {})) {
    if (!savedCtrl || typeof savedCtrl.detentIndex !== 'number') continue;
    const baseCtrl = merged.controls[id];
    merged.controls[id] = {
      ...(baseCtrl ?? { deviceId: id, detentIndex: 0 }),
      deviceId: id,
      detentIndex: Math.round(savedCtrl.detentIndex),
      ...(savedCtrl.secondaryDetent !== undefined
        ? { secondaryDetent: Math.round(savedCtrl.secondaryDetent) }
        : {}),
      ...(savedCtrl.mountedSocketId !== undefined
        ? { mountedSocketId: savedCtrl.mountedSocketId }
        : {}),
    };
  }

  if (baseSnapshot.pulseTriggered !== undefined || savedSnapshot.pulseTriggered !== undefined) {
    merged.pulseTriggered = Boolean(savedSnapshot.pulseTriggered);
  }
  return merged;
}

export function areSnapshotsEqual(a: ChamberInputSnapshot, b: ChamberInputSnapshot): boolean {
  if (a.chamberId !== b.chamberId || a.discipline !== b.discipline) return false;
  if (Boolean(a.pulseTriggered) !== Boolean(b.pulseTriggered)) return false;

  const keysA = Object.keys(a.controls ?? {}).sort();
  const keysB = Object.keys(b.controls ?? {}).sort();
  if (keysA.length !== keysB.length) return false;

  for (let i = 0; i < keysA.length; i++) {
    if (keysA[i] !== keysB[i]) return false;
    const ca = a.controls[keysA[i]];
    const cb = b.controls[keysB[i]];
    if (ca.detentIndex !== cb.detentIndex) return false;
    if ((ca.secondaryDetent ?? null) !== (cb.secondaryDetent ?? null)) return false;
    if ((ca.mountedSocketId ?? null) !== (cb.mountedSocketId ?? null)) return false;
  }
  return true;
}

export function areActiveScenesEqual(a: ProgressPayloadV2, b: ProgressPayloadV2): boolean {
  return (
    a.currentChapter === b.currentChapter &&
    a.currentChamber === b.currentChamber &&
    areSnapshotsEqual(a.activeSnapshot, b.activeSnapshot)
  );
}

export function areProgressPayloadsEqual(a: ProgressPayloadV2, b: ProgressPayloadV2): boolean {
  if (!areActiveScenesEqual(a, b)) return false;

  const bbsA = Array.from(new Set(a.blackBoxes ?? [])).sort();
  const bbsB = Array.from(new Set(b.blackBoxes ?? [])).sort();
  if (bbsA.length !== bbsB.length || bbsA.some((v, idx) => v !== bbsB[idx])) return false;

  const arcA = Array.from(new Set(a.archives ?? [])).sort();
  const arcB = Array.from(new Set(b.archives ?? [])).sort();
  if (arcA.length !== arcB.length || arcA.some((v, idx) => v !== arcB[idx])) return false;

  const chKeysA = Object.keys(a.chambers ?? {}).sort();
  const chKeysB = Object.keys(b.chambers ?? {}).sort();
  if (chKeysA.length !== chKeysB.length) return false;

  for (let i = 0; i < chKeysA.length; i++) {
    const k = chKeysA[i];
    if (k !== chKeysB[i]) return false;
    const ra = a.chambers[k];
    const rb = b.chambers[k];
    if (
      ra.stars !== rb.stars ||
      ra.bestSteps !== rb.bestSteps ||
      Boolean(ra.zeroOverload) !== Boolean(rb.zeroOverload)
    ) {
      return false;
    }
  }
  return true;
}

export function summarizeSnapshotControls(snapshot: ChamberInputSnapshot): string {
  const entries = Object.values(snapshot.controls ?? {}).sort((x, y) =>
    x.deviceId.localeCompare(y.deviceId),
  );
  if (entries.length === 0) return '默认初始档位';
  const parts: string[] = [];
  for (const ctrl of entries) {
    if (ctrl.mountedSocketId !== undefined) {
      if (ctrl.mountedSocketId === null) continue;
      parts.push(`${ctrl.deviceId}@${ctrl.mountedSocketId}(#${ctrl.detentIndex})`);
    } else {
      parts.push(`${ctrl.deviceId}:#${ctrl.detentIndex}`);
    }
  }
  return parts.length > 0 ? parts.slice(0, 6).join(', ') : '收纳舱待装态';
}

export function loadLocalPreferences(customStorage?: MinimalStorage | null): LocalPreferencesV2 {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage) {
    return {
      ...DEFAULT_LOCAL_PREFERENCES_V2,
      q25: { ...DEFAULT_LOCAL_PREFERENCES_V2.q25 },
    };
  }
  try {
    const raw = storage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_LOCAL_PREFERENCES_V2,
        q25: { ...DEFAULT_LOCAL_PREFERENCES_V2.q25 },
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalPreferencesV2>;
    return {
      qualityProfile: parsed.qualityProfile === 'tablet_balanced' ? 'tablet_balanced' : 'desktop_high',
      q25: {
        mode:
          parsed.q25?.mode === 'dial_ring' ||
          parsed.q25?.mode === 'frame_drag' ||
          parsed.q25?.mode === 'hybrid'
            ? parsed.q25.mode
            : 'hybrid',
        damping:
          typeof parsed.q25?.damping === 'number'
            ? parsed.q25.damping
            : DEFAULT_LOCAL_PREFERENCES_V2.q25.damping,
        sensitivity:
          typeof parsed.q25?.sensitivity === 'number'
            ? parsed.q25.sensitivity
            : DEFAULT_LOCAL_PREFERENCES_V2.q25.sensitivity,
        stepDeg:
          typeof parsed.q25?.stepDeg === 'number'
            ? parsed.q25.stepDeg
            : DEFAULT_LOCAL_PREFERENCES_V2.q25.stepDeg,
      },
      arDefaultOn: Boolean(parsed.arDefaultOn),
      muted: Boolean(parsed.muted),
      reduceMotion: Boolean(parsed.reduceMotion),
    };
  } catch {
    return {
      ...DEFAULT_LOCAL_PREFERENCES_V2,
      q25: { ...DEFAULT_LOCAL_PREFERENCES_V2.q25 },
    };
  }
}

export function saveLocalPreferences(
  prefs: LocalPreferencesV2,
  customStorage?: MinimalStorage | null,
): boolean {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage) return false;
  try {
    storage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

function parseProgressPayload(raw: string | null): ProgressPayloadV2 | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ProgressPayloadV2>;
    if (parsed.format !== 2 || !parsed.activeSnapshot) return null;
    return cloneProgressPayload(parsed as ProgressPayloadV2);
  } catch {
    return null;
  }
}

export function loadActiveAccountSession(
  customStorage?: MinimalStorage | null,
): AccountSessionV2 | null {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccountSessionV2>;
    if (!parsed.accountId || !parsed.accessToken) return null;
    return parsed as AccountSessionV2;
  } catch {
    return null;
  }
}

export function loadExpiredAccountSession(
  customStorage?: MinimalStorage | null,
): AccountSessionV2 | null {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(EXPIRED_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccountSessionV2>;
    if (!parsed.accountId) return null;
    return parsed as AccountSessionV2;
  } catch {
    return null;
  }
}

export function loadAccountSyncBucket(
  accountId: string,
  customStorage?: MinimalStorage | null,
): AccountSyncBucketV2 {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  const empty: AccountSyncBucketV2 = {
    accountId,
    revision: 0,
    lastSyncedWriteId: null,
    lastSyncedAt: null,
    cachedProgress: null,
    pendingQueue: [],
  };
  if (!storage || !accountId) return empty;
  try {
    const raw = storage.getItem(getAccountBucketKey(accountId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<AccountSyncBucketV2>;
    if (parsed.accountId !== accountId) return empty;
    return {
      accountId,
      revision: typeof parsed.revision === 'number' ? parsed.revision : 0,
      lastSyncedWriteId: parsed.lastSyncedWriteId ?? null,
      lastSyncedAt: parsed.lastSyncedAt ?? null,
      cachedProgress:
        parsed.cachedProgress && parsed.cachedProgress.format === 2
          ? cloneProgressPayload(parsed.cachedProgress)
          : null,
      pendingQueue: Array.isArray(parsed.pendingQueue)
        ? parsed.pendingQueue
            .filter((item) => Boolean(item && item.writeId && item.progress?.format === 2))
            .map((item) => ({
              writeId: item.writeId,
              baseRevision: typeof item.baseRevision === 'number' ? item.baseRevision : 0,
              progress: cloneProgressPayload(item.progress),
              enqueuedAt: item.enqueuedAt || new Date().toISOString(),
              transmitted: Boolean(item.transmitted),
              attemptCount: typeof item.attemptCount === 'number' ? item.attemptCount : 0,
            }))
        : [],
    };
  } catch {
    return empty;
  }
}

export function saveAccountSyncBucket(
  bucket: AccountSyncBucketV2,
  customStorage?: MinimalStorage | null,
): boolean {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage || !bucket.accountId) return false;
  try {
    storage.setItem(getAccountBucketKey(bucket.accountId), JSON.stringify(bucket));
    return true;
  } catch {
    return false;
  }
}

export function clearAccountSyncBucket(
  accountId: string,
  customStorage?: MinimalStorage | null,
): void {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  removeStorageKey(storage, getAccountBucketKey(accountId));
}

/**
 * 读取当前上下文的有效进度载荷：
 * - 若处于登录态或会话过期保活态，严格从 `starfield_v2_sync:<accountId>` 分桶读取；
 * - 若处于未登录访客态，仅读取本机访客键 `starfield_v2_progress`，绝不跨桶读取任何已退出账号。
 */
export function loadProgressPayload(
  customStorage?: MinimalStorage | null,
  explicitAccountId?: string | null,
): ProgressPayloadV2 | null {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage) return null;

  const ownerId =
    explicitAccountId !== undefined
      ? explicitAccountId
      : (loadActiveAccountSession(storage) ?? loadExpiredAccountSession(storage))?.accountId ?? null;

  if (ownerId) {
    return loadAccountSyncBucket(ownerId, storage).cachedProgress;
  }
  return parseProgressPayload(storage.getItem(GUEST_PROGRESS_STORAGE_KEY));
}

export function saveProgressPayload(
  payload: ProgressPayloadV2,
  customStorage?: MinimalStorage | null,
  explicitAccountId?: string | null,
): boolean {
  const storage = customStorage !== undefined ? customStorage : getSafeGlobalStorage();
  if (!storage) return false;

  const ownerId =
    explicitAccountId !== undefined
      ? explicitAccountId
      : (loadActiveAccountSession(storage) ?? loadExpiredAccountSession(storage))?.accountId ?? null;

  const normalized = cloneProgressPayload(payload);
  if (ownerId) {
    const bucket = loadAccountSyncBucket(ownerId, storage);
    bucket.cachedProgress = normalized;
    return saveAccountSyncBucket(bucket, storage);
  }

  try {
    storage.setItem(GUEST_PROGRESS_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

function mergeChamberRecord(a: ChamberRecordV2, b: ChamberRecordV2): ChamberRecordV2 {
  const stars = Math.max(a.stars, b.stars) as 0 | 1 | 2 | 3;
  let bestSteps: number;
  if (a.bestSteps > 0 && b.bestSteps > 0) {
    bestSteps = Math.min(a.bestSteps, b.bestSteps);
  } else {
    bestSteps = Math.max(a.bestSteps, b.bestSteps);
  }
  const zeroOverload = Boolean(a.zeroOverload || b.zeroOverload);
  let clearedAt: string | undefined;
  if (a.clearedAt && b.clearedAt) {
    clearedAt = a.clearedAt <= b.clearedAt ? a.clearedAt : b.clearedAt;
  } else {
    clearedAt = a.clearedAt ?? b.clearedAt;
  }
  return {
    stars,
    bestSteps,
    zeroOverload,
    ...(clearedAt ? { clearedAt } : {}),
  };
}

function uniqueSorted(a: string[], b: string[]): string[] {
  return Array.from(new Set([...(a ?? []), ...(b ?? [])])).sort();
}

/**
 * 进度单调合并（D-ACC-05）：
 * - 全 8 关 stars 取 max（绝不倒退）
 * - bestSteps 取非零 min
 * - zeroOverload 取逻辑或
 * - blackBoxes / archives 取单调并集
 * - 默认保留 local 的瞬时现场（currentChamber / activeSnapshot），供上层按冲突策略裁决现场
 */
export function mergeProgressMonotonic(
  local: ProgressPayloadV2,
  remote: ProgressPayloadV2,
): ProgressPayloadV2 {
  const mergedChambers: Record<string, ChamberRecordV2> = {};
  const allIds = new Set([
    ...Object.keys(local.chambers ?? {}),
    ...Object.keys(remote.chambers ?? {}),
  ]);

  for (const id of allIds) {
    const recA = local.chambers?.[id];
    const recB = remote.chambers?.[id];
    if (recA && recB) {
      mergedChambers[id] = mergeChamberRecord(recA, recB);
    } else if (recA) {
      mergedChambers[id] = { ...recA };
    } else if (recB) {
      mergedChambers[id] = { ...recB };
    }
  }

  const mergedArchives = uniqueSorted(local.archives ?? [], remote.archives ?? []);

  return {
    format: 2,
    contentVersion: local.contentVersion || remote.contentVersion,
    currentChapter: local.currentChapter || remote.currentChapter,
    currentChamber: local.currentChamber || remote.currentChamber,
    chambers: mergedChambers,
    blackBoxes: uniqueSorted(local.blackBoxes ?? [], remote.blackBoxes ?? []),
    archives: mergedArchives,
    activeSnapshot: cloneInputSnapshot(local.activeSnapshot),
  };
}

function defaultGenerateWriteId(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto && typeof g.crypto.randomUUID === 'function') {
    return `wr_${g.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `wr_${Date.now().toString(36)}_${rand}`;
}

function defaultIsOnline(): boolean {
  const g = globalThis as { navigator?: { onLine?: boolean } };
  if (g.navigator && typeof g.navigator.onLine === 'boolean') {
    return g.navigator.onLine;
  }
  return true;
}

export type ProgressReplaceReason =
  | 'login'
  | 'logout'
  | 'conflict_resolved'
  | 'account_deleted'
  | 'remote_pull';

export interface CloudSyncClientOptions {
  apiBaseUrl?: string;
  storage?: MinimalStorage | null;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  generateId?: () => string;
  requestTimeoutMs?: number;
  onProgressReplaced?: (progress: ProgressPayloadV2 | null, reason: ProgressReplaceReason) => void;
  onConflictDetected?: (conflict: SyncConflictContextV2) => void;
}

export interface AuthCodeRequestResult {
  ok: boolean;
  channel?: AuthChannel;
  maskedIdentifier?: string;
  cooldownSec?: number;
  expiresInSec?: number;
  devCode?: string;
  error?: string;
}

export interface AuthVerifyResult {
  ok: boolean;
  session?: AccountSessionV2;
  restoredProgress?: ProgressPayloadV2 | null;
  switchedAccount?: boolean;
  error?: string;
}

export type SyncStateListener = (snapshot: SyncCoordinatorSnapshot) => void;

/**
 * V2.0 纯逻辑云存档与账号同步协调器（零 Three / 零 DOM 依赖，浏览器与 Node 联调同构复用）
 */
export class StarfieldCloudSyncClient {
  private readonly apiBaseUrl: string;
  private readonly storage: MinimalStorage | null;
  private readonly fetchImpl: typeof fetch;
  private readonly isOnlineFn: () => boolean;
  private readonly generateIdFn: () => string;
  private readonly requestTimeoutMs: number;
  private readonly onProgressReplaced?: (
    progress: ProgressPayloadV2 | null,
    reason: ProgressReplaceReason,
  ) => void;
  private readonly onConflictDetected?: (conflict: SyncConflictContextV2) => void;
  private readonly listeners = new Set<SyncStateListener>();

  private status: SyncStatus = 'local_only';
  private session: AccountSessionV2 | null = null;
  private authExpiredSession: AccountSessionV2 | null = null;
  private revision = 0;
  private lastSyncedAt: string | null = null;
  private lastErrorReason: SyncErrorReason = null;
  private lastErrorMessage: string | null = null;
  private conflict: SyncConflictContextV2 | null = null;
  private flushPromise: Promise<{ ok: boolean; duplicate?: boolean; status: SyncStatus }> | null =
    null;
  private sessionGeneration = 0;

  constructor(options: CloudSyncClientOptions = {}) {
    this.apiBaseUrl = (options.apiBaseUrl ?? '').replace(/\/+$/, '');
    this.storage = options.storage !== undefined ? options.storage : getSafeGlobalStorage();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.isOnlineFn = options.isOnline ?? defaultIsOnline;
    this.generateIdFn = options.generateId ?? defaultGenerateWriteId;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 8000;
    this.onProgressReplaced = options.onProgressReplaced;
    this.onConflictDetected = options.onConflictDetected;

    this.restoreSessionFromStorage();
  }

  private restoreSessionFromStorage(): void {
    const active = loadActiveAccountSession(this.storage);
    if (active) {
      this.session = active;
      this.authExpiredSession = null;
      const bucket = loadAccountSyncBucket(active.accountId, this.storage);
      this.revision = bucket.revision;
      this.lastSyncedAt = bucket.lastSyncedAt;
      if (bucket.pendingQueue.length > 0 || !this.isOnlineFn()) {
        this.status = bucket.pendingQueue.length > 0 ? 'offline_queued' : 'synced';
      } else {
        this.status = 'synced';
      }
      return;
    }

    const expired = loadExpiredAccountSession(this.storage);
    if (expired) {
      this.session = null;
      this.authExpiredSession = expired;
      const bucket = loadAccountSyncBucket(expired.accountId, this.storage);
      this.revision = bucket.revision;
      this.lastSyncedAt = bucket.lastSyncedAt;
      this.status = 'auth_expired';
      this.lastErrorReason = 'http_401';
      this.lastErrorMessage = '登录会话已过期 · 当前内存与离线进度已保留，请重新验证续传';
      return;
    }

    this.status = 'local_only';
  }

  private getOwnerAccountId(): string | null {
    return (this.session ?? this.authExpiredSession)?.accountId ?? null;
  }

  private getPendingCount(): number {
    const ownerId = this.getOwnerAccountId();
    if (!ownerId) return 0;
    return loadAccountSyncBucket(ownerId, this.storage).pendingQueue.length;
  }

  public getSnapshot(): SyncCoordinatorSnapshot {
    return {
      status: this.status,
      session: this.session ? { ...this.session } : null,
      authExpiredSession: this.authExpiredSession ? { ...this.authExpiredSession } : null,
      revision: this.revision,
      pendingCount: this.getPendingCount(),
      lastSyncedAt: this.lastSyncedAt,
      lastErrorReason: this.lastErrorReason,
      lastErrorMessage: this.lastErrorMessage,
      conflict: this.conflict,
    };
  }

  public subscribe(listener: SyncStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public getCurrentProgress(): ProgressPayloadV2 | null {
    return loadProgressPayload(this.storage, this.getOwnerAccountId());
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 1. 请求家庭邮箱或国内手机号 6 位一次性验证码（D-ACC-01 / D-ACC-04 首次无网阻断登录）
   */
  public async requestAuthCode(identifier: string): Promise<AuthCodeRequestResult> {
    const trimmed = identifier.trim();
    if (!trimmed) {
      return { ok: false, error: '请输入家庭邮箱或国内手机号' };
    }
    if (!this.isOnlineFn()) {
      return { ok: false, error: '当前处于离线状态，首次登录或重新验证请先连接网络' };
    }

    try {
      const resp = await this.fetchWithTimeout(`${this.apiBaseUrl}/api/auth/code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: trimmed }),
      });
      const devHeader = resp.headers.get('x-starfield-dev-code') ?? undefined;
      const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        return {
          ok: false,
          cooldownSec: typeof body.cooldownSec === 'number' ? body.cooldownSec : undefined,
          error: typeof body.error === 'string' ? body.error : `发送验证码失败 (HTTP ${resp.status})`,
        };
      }
      return {
        ok: true,
        channel: body.channel === 'phone' ? 'phone' : 'email',
        maskedIdentifier:
          typeof body.maskedIdentifier === 'string' ? body.maskedIdentifier : trimmed,
        cooldownSec: typeof body.cooldownSec === 'number' ? body.cooldownSec : 60,
        expiresInSec: typeof body.expiresInSec === 'number' ? body.expiresInSec : 300,
        devCode: typeof body.devCode === 'string' ? body.devCode : devHeader,
      };
    } catch {
      return {
        ok: false,
        error: '无法连接验证服务，请检查网络或本地 Serverless 服务状态',
      };
    }
  }

  /**
   * 2. 校验验证码并建立会话（支持 401 同号无损续传 vs 异号清场切换 D-ACC-02）
   */
  public async verifyAuthCode(
    identifier: string,
    code: string,
    inMemoryProgress?: ProgressPayloadV2 | null,
  ): Promise<AuthVerifyResult> {
    const trimmedId = identifier.trim();
    const trimmedCode = code.trim();
    if (!trimmedId || !trimmedCode) {
      return { ok: false, error: '请输入完整的登录标识与 6 位验证码' };
    }
    if (!this.isOnlineFn()) {
      return { ok: false, error: '当前处于离线状态，无法完成登录验证' };
    }

    let resp: Response;
    try {
      resp = await this.fetchWithTimeout(`${this.apiBaseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: trimmedId, code: trimmedCode }),
      });
    } catch {
      return { ok: false, error: '网络请求超时，登录验证未完成，请重试' };
    }

    const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok || !body.accountId || !body.accessToken) {
      return {
        ok: false,
        error: typeof body.error === 'string' ? body.error : `验证码校验失败 (HTTP ${resp.status})`,
      };
    }

    const newSession: AccountSessionV2 = {
      accountId: String(body.accountId),
      channel: body.channel === 'phone' ? 'phone' : 'email',
      maskedIdentifier: String(body.maskedIdentifier ?? trimmedId),
      accessToken: String(body.accessToken),
      refreshToken: String(body.refreshToken ?? ''),
      expiresAt: String(body.expiresAt ?? ''),
    };

    const prevOwnerId = this.getOwnerAccountId();
    const isSameAccountResume = prevOwnerId !== null && prevOwnerId === newSession.accountId;

    this.sessionGeneration += 1;
    this.session = newSession;
    this.authExpiredSession = null;
    this.lastErrorReason = null;
    this.lastErrorMessage = null;

    if (this.storage) {
      this.storage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(newSession));
      removeStorageKey(this.storage, EXPIRED_SESSION_STORAGE_KEY);
    }

    if (isSameAccountResume) {
      // D-ACC-02：同账号会话过期重新验证，100% 保留当前内存进度与离线队列并立即续传
      if (inMemoryProgress) {
        this.enqueueProgressToBucket(newSession.accountId, inMemoryProgress);
      }
      const bucket = loadAccountSyncBucket(newSession.accountId, this.storage);
      this.revision = bucket.revision;
      this.lastSyncedAt = bucket.lastSyncedAt;

      if (bucket.pendingQueue.length > 0) {
        await this.flushPendingQueue();
      } else {
        await this.pullCloudProgress();
      }
      return {
        ok: true,
        session: newSession,
        restoredProgress: this.getCurrentProgress(),
        switchedAccount: false,
      };
    }

    // 切换为另一账号或从未登录态正式登录：严格清空上一账号桶与访客缓存，杜绝跨账号污染
    if (prevOwnerId && prevOwnerId !== newSession.accountId) {
      clearAccountSyncBucket(prevOwnerId, this.storage);
    }
    removeStorageKey(this.storage, GUEST_PROGRESS_STORAGE_KEY);
    clearAccountSyncBucket(newSession.accountId, this.storage);
    this.conflict = null;
    this.revision = 0;
    this.lastSyncedAt = null;
    this.status = 'syncing';
    this.emit();

    const pulled = await this.pullCloudProgress(true);
    if (
      prevOwnerId === null &&
      pulled.ok &&
      pulled.progress === null &&
      this.revision === 0 &&
      inMemoryProgress
    ) {
      // 未登录访客首次注册绑定全新云账号 (rev.0)：无缝纳管当前本机现场并同步上云，不踢回首关
      this.enqueueProgressToBucket(newSession.accountId, inMemoryProgress);
      await this.flushPendingQueue();
      return {
        ok: true,
        session: newSession,
        restoredProgress: this.getCurrentProgress(),
        switchedAccount: false,
      };
    }

    const restored = pulled.progress;
    this.onProgressReplaced?.(restored, 'login');
    return {
      ok: true,
      session: newSession,
      restoredProgress: restored,
      switchedAccount: true,
    };
  }

  /**
   * 3. 从云端拉取当前账号最新存档记录
   */
  public async pullCloudProgress(
    silentReplace = false,
  ): Promise<{ ok: boolean; progress: ProgressPayloadV2 | null; error?: string }> {
    if (!this.session) {
      return { ok: false, progress: this.getCurrentProgress(), error: '未登录' };
    }
    const gen = this.sessionGeneration;
    const accountId = this.session.accountId;

    const existingBucket = loadAccountSyncBucket(accountId, this.storage);
    if (existingBucket.pendingQueue.length > 0) {
      const flushed = await this.flushPendingQueue();
      return { ok: flushed.ok, progress: this.getCurrentProgress() };
    }

    if (!this.isOnlineFn()) {
      this.status = 'offline_queued';
      this.lastErrorReason = 'network';
      this.lastErrorMessage = '网络已断开 · 暂使用本机账号缓存';
      this.emit();
      return { ok: false, progress: existingBucket.cachedProgress, error: '离线' };
    }

    this.status = 'syncing';
    this.emit();

    try {
      const resp = await this.fetchWithTimeout(`${this.apiBaseUrl}/api/progress`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.session.accessToken}`,
        },
      });
      if (gen !== this.sessionGeneration) {
        return { ok: false, progress: null, error: '会话已变更' };
      }

      if (resp.status === 401) {
        this.transitionToAuthExpired();
        return { ok: false, progress: existingBucket.cachedProgress, error: '会话已过期' };
      }

      if (!resp.ok) {
        this.status = 'offline_queued';
        this.lastErrorReason = resp.status >= 500 ? 'http_5xx' : 'http_4xx';
        this.lastErrorMessage = `读取云端存档失败 (HTTP ${resp.status}) · 暂存本机保护中`;
        this.emit();
        return { ok: false, progress: existingBucket.cachedProgress, error: this.lastErrorMessage };
      }

      const body = (await resp.json()) as { record?: CloudProgressRecordV2 } & CloudProgressRecordV2;
      const record = body.record ?? body;
      const remoteProgress =
        record.progress && record.progress.format === 2
          ? cloneProgressPayload(record.progress)
          : null;

      const freshBucket = loadAccountSyncBucket(accountId, this.storage);
      if (freshBucket.pendingQueue.length === 0) {
        freshBucket.revision = typeof record.revision === 'number' ? record.revision : 0;
        freshBucket.lastSyncedWriteId = record.writeId ?? null;
        freshBucket.lastSyncedAt = record.updatedAt ?? null;
        freshBucket.cachedProgress = remoteProgress;
        saveAccountSyncBucket(freshBucket, this.storage);
        this.revision = freshBucket.revision;
        this.lastSyncedAt = freshBucket.lastSyncedAt;
      }

      this.status = 'synced';
      this.lastErrorReason = null;
      this.lastErrorMessage = null;
      this.emit();

      if (!silentReplace) {
        this.onProgressReplaced?.(remoteProgress, 'remote_pull');
      }
      return { ok: true, progress: remoteProgress };
    } catch {
      if (gen === this.sessionGeneration) {
        this.status = 'offline_queued';
        this.lastErrorReason = 'network';
        this.lastErrorMessage = '网络异常 · 云端读取未完成，已切换离线暂存保护';
        this.emit();
      }
      return { ok: false, progress: existingBucket.cachedProgress, error: '网络异常' };
    }
  }

  private enqueueProgressToBucket(
    accountId: string,
    incomingProgress: ProgressPayloadV2,
  ): AccountSyncBucketV2 {
    const bucket = loadAccountSyncBucket(accountId, this.storage);
    const normalized = cloneProgressPayload(incomingProgress);
    const mergedLocal = bucket.cachedProgress
      ? mergeProgressMonotonic(normalized, bucket.cachedProgress)
      : normalized;
    mergedLocal.currentChapter = normalized.currentChapter;
    mergedLocal.currentChamber = normalized.currentChamber;
    mergedLocal.activeSnapshot = cloneInputSnapshot(normalized.activeSnapshot);

    bucket.cachedProgress = mergedLocal;

    const tail =
      bucket.pendingQueue.length > 0 ? bucket.pendingQueue[bucket.pendingQueue.length - 1] : null;
    if (tail && areProgressPayloadsEqual(tail.progress, mergedLocal)) {
      saveAccountSyncBucket(bucket, this.storage);
      return bucket;
    }
    if (tail && !tail.transmitted) {
      // 尚未发出过网络请求（或已被服务端明确拒绝未落盘）的队尾项原地聚合并保留 baseRevision
      tail.progress = cloneProgressPayload(mergedLocal);
      tail.enqueuedAt = new Date().toISOString();
    } else {
      const baseRevision = tail ? tail.baseRevision : bucket.revision;
      bucket.pendingQueue.push({
        writeId: this.generateIdFn(),
        baseRevision,
        progress: cloneProgressPayload(mergedLocal),
        enqueuedAt: new Date().toISOString(),
        transmitted: false,
        attemptCount: 0,
      });
    }

    saveAccountSyncBucket(bucket, this.storage);
    return bucket;
  }

  /**
   * 4. 记录局内进度变更（自动按访客 / 登录桶 / 401 保活桶路由并驱动幂等队列）
   */
  public async recordProgress(
    progress: ProgressPayloadV2,
    options: { immediateFlush?: boolean } = {},
  ): Promise<void> {
    const ownerId = this.getOwnerAccountId();
    if (!ownerId) {
      saveProgressPayload(progress, this.storage, null);
      this.status = 'local_only';
      this.emit();
      return;
    }

    this.enqueueProgressToBucket(ownerId, progress);

    if (!this.session && this.authExpiredSession) {
      // D-ACC-02：401 会话过期期间继续游玩不丢任何进度，写入专属分桶队列并保持 auth_expired 提示
      this.status = 'auth_expired';
      this.emit();
      return;
    }

    if (this.conflict) {
      // 冲突弹窗待裁决期间更新本机候选进度快照
      this.conflict = {
        ...this.conflict,
        localProgress: cloneProgressPayload(this.getCurrentProgress() ?? progress),
        mergedBase: mergeProgressMonotonic(
          this.getCurrentProgress() ?? progress,
          this.conflict.remoteRecord.progress,
        ),
      };
      this.status = 'conflict';
      this.emit();
      return;
    }

    if (!this.isOnlineFn()) {
      this.status = 'offline_queued';
      this.lastErrorReason = 'network';
      this.lastErrorMessage = '网络已断开 · 进度暂存本机，待联网重放';
      this.emit();
      return;
    }

    if (options.immediateFlush === false) {
      this.status = 'offline_queued';
      this.emit();
      return;
    }

    await this.flushPendingQueue();
  }

  /**
   * 5. 按 writeId 幂等重放离线同步队列，执行 baseRevision 乐观锁与 409 单调合并
   */
  public async flushPendingQueue(): Promise<{
    ok: boolean;
    duplicate?: boolean;
    status: SyncStatus;
  }> {
    if (this.flushPromise) {
      return this.flushPromise;
    }
    this.flushPromise = this.runFlushLoop();
    try {
      return await this.flushPromise;
    } finally {
      this.flushPromise = null;
    }
  }

  private async runFlushLoop(): Promise<{
    ok: boolean;
    duplicate?: boolean;
    status: SyncStatus;
  }> {
    if (!this.session) {
      this.status = this.authExpiredSession ? 'auth_expired' : 'local_only';
      this.emit();
      return { ok: false, status: this.status };
    }

    if (this.conflict) {
      this.status = 'conflict';
      this.emit();
      return { ok: false, status: 'conflict' };
    }

    const gen = this.sessionGeneration;
    const accountId = this.session.accountId;
    let lastDuplicate = false;

    while (true) {
      if (gen !== this.sessionGeneration || !this.session) {
        return { ok: false, status: this.status };
      }

      const bucket = loadAccountSyncBucket(accountId, this.storage);
      if (bucket.pendingQueue.length === 0) {
        this.revision = bucket.revision;
        this.lastSyncedAt = bucket.lastSyncedAt;
        this.status = 'synced';
        this.lastErrorReason = null;
        this.lastErrorMessage = null;
        this.emit();
        return { ok: true, duplicate: lastDuplicate, status: 'synced' };
      }

      if (!this.isOnlineFn()) {
        this.status = 'offline_queued';
        this.lastErrorReason = 'network';
        this.lastErrorMessage = '网络已断开 · 进度暂存本机，待联网重放';
        this.emit();
        return { ok: false, status: 'offline_queued' };
      }

      const head = bucket.pendingQueue[0];
      head.transmitted = true;
      head.attemptCount += 1;
      saveAccountSyncBucket(bucket, this.storage);

      this.status = 'syncing';
      this.emit();

      let resp: Response;
      try {
        resp = await this.fetchWithTimeout(`${this.apiBaseUrl}/api/progress`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.session.accessToken}`,
          },
          body: JSON.stringify({
            id: head.writeId,
            baseRevision: head.baseRevision,
            progress: head.progress,
          }),
        });
      } catch {
        if (gen === this.sessionGeneration) {
          this.status = 'offline_queued';
          this.lastErrorReason = 'network';
          this.lastErrorMessage = '同步超时或断网 · 保留相同 writeId 待幂等重试';
          this.emit();
        }
        return { ok: false, status: 'offline_queued' };
      }

      if (gen !== this.sessionGeneration) {
        return { ok: false, status: this.status };
      }

      if (resp.status === 401) {
        const rejectedBucket = loadAccountSyncBucket(accountId, this.storage);
        if (rejectedBucket.pendingQueue[0]?.writeId === head.writeId) {
          rejectedBucket.pendingQueue[0].transmitted = false;
          saveAccountSyncBucket(rejectedBucket, this.storage);
        }
        this.transitionToAuthExpired();
        return { ok: false, status: 'auth_expired' };
      }

      if (resp.status === 409) {
        const body = (await resp.json().catch(() => ({}))) as {
          record?: CloudProgressRecordV2;
        };
        const remoteRecord = body.record;
        const freshBucket = loadAccountSyncBucket(accountId, this.storage);

        if (!remoteRecord || !remoteRecord.progress || remoteRecord.progress.format !== 2) {
          // 云端尚无有效 payload（极端初始化竞态），直接基于最新 revision 变基重试
          const targetRev = typeof remoteRecord?.revision === 'number' ? remoteRecord.revision : 0;
          if (freshBucket.pendingQueue.length > 0) {
            freshBucket.pendingQueue[0].baseRevision = targetRev;
            freshBucket.pendingQueue[0].writeId = this.generateIdFn();
            freshBucket.pendingQueue[0].transmitted = false;
            saveAccountSyncBucket(freshBucket, this.storage);
          }
          continue;
        }

        const validRemote: CloudProgressRecordV2 & { progress: ProgressPayloadV2 } = {
          accountId: remoteRecord.accountId || accountId,
          revision: remoteRecord.revision,
          writeId: remoteRecord.writeId ?? null,
          updatedAt: remoteRecord.updatedAt ?? null,
          progress: cloneProgressPayload(remoteRecord.progress),
        };

        const localCandidate = freshBucket.cachedProgress ?? head.progress;
        const mergedBase = mergeProgressMonotonic(localCandidate, validRemote.progress);

        // 判定瞬时现场（currentChamber + activeSnapshot）是否一致
        if (areActiveScenesEqual(localCandidate, validRemote.progress)) {
          // 无实质现场差异：静默自动消解，绝不弹窗打断玩家
          const resolvedSilent: ProgressPayloadV2 = {
            ...mergedBase,
            currentChapter: validRemote.progress.currentChapter,
            currentChamber: validRemote.progress.currentChamber,
            activeSnapshot: cloneInputSnapshot(validRemote.progress.activeSnapshot),
          };

          freshBucket.revision = validRemote.revision;
          freshBucket.cachedProgress = resolvedSilent;
          freshBucket.pendingQueue = [];

          if (!areProgressPayloadsEqual(resolvedSilent, validRemote.progress)) {
            freshBucket.pendingQueue.push({
              writeId: this.generateIdFn(),
              baseRevision: validRemote.revision,
              progress: resolvedSilent,
              enqueuedAt: new Date().toISOString(),
              transmitted: false,
              attemptCount: 0,
            });
            saveAccountSyncBucket(freshBucket, this.storage);
            this.onProgressReplaced?.(resolvedSilent, 'conflict_resolved');
            continue;
          }

          freshBucket.lastSyncedWriteId = validRemote.writeId;
          freshBucket.lastSyncedAt = validRemote.updatedAt;
          saveAccountSyncBucket(freshBucket, this.storage);
          this.revision = validRemote.revision;
          this.lastSyncedAt = validRemote.updatedAt;
          this.status = 'synced';
          this.lastErrorReason = null;
          this.lastErrorMessage = null;
          this.emit();
          this.onProgressReplaced?.(resolvedSilent, 'conflict_resolved');
          return { ok: true, status: 'synced' };
        }

        // 存在现场差异：挂起队列进入 conflict 状态，唤起二选一裁决面板
        this.conflict = {
          accountId,
          writeId: head.writeId,
          localProgress: cloneProgressPayload(localCandidate),
          remoteRecord: validRemote,
          mergedBase,
        };
        this.status = 'conflict';
        this.lastErrorReason = null;
        this.lastErrorMessage = '云端与本机存在舱室现场差异，请裁决保留方案';
        this.emit();
        this.onConflictDetected?.(this.conflict);
        return { ok: false, status: 'conflict' };
      }

      if (!resp.ok) {
        const rejectedBucket = loadAccountSyncBucket(accountId, this.storage);
        if (rejectedBucket.pendingQueue[0]?.writeId === head.writeId) {
          rejectedBucket.pendingQueue[0].transmitted = false;
          saveAccountSyncBucket(rejectedBucket, this.storage);
        }
        this.status = 'offline_queued';
        this.lastErrorReason = resp.status >= 500 ? 'http_5xx' : 'http_4xx';
        this.lastErrorMessage = `云端同步暂不可用 (HTTP ${resp.status}) · 已暂存本机队列待重试`;
        this.emit();
        return { ok: false, status: 'offline_queued' };
      }

      const okBody = (await resp.json()) as {
        ok?: boolean;
        duplicate?: boolean;
        record: CloudProgressRecordV2;
      };
      lastDuplicate = Boolean(okBody.duplicate);
      const record = okBody.record;

      // 重新读取最新桶，防止 await fetch 期间的新增队尾项被覆盖丢失
      const freshBucket = loadAccountSyncBucket(accountId, this.storage);
      const idx = freshBucket.pendingQueue.findIndex((item) => item.writeId === head.writeId);
      if (idx >= 0) {
        freshBucket.pendingQueue.splice(idx, 1);
      }
      freshBucket.revision = record.revision;
      freshBucket.lastSyncedWriteId = record.writeId ?? head.writeId;
      freshBucket.lastSyncedAt = record.updatedAt ?? new Date().toISOString();

      if (freshBucket.pendingQueue.length > 0) {
        // 将后续排队项的 baseRevision 推进至刚确认的 record.revision，并保持单调成就并集
        for (const pending of freshBucket.pendingQueue) {
          pending.baseRevision = record.revision;
          if (record.progress && record.progress.format === 2) {
            const keepScene = pending.progress;
            const merged = mergeProgressMonotonic(keepScene, record.progress);
            merged.currentChapter = keepScene.currentChapter;
            merged.currentChamber = keepScene.currentChamber;
            merged.activeSnapshot = cloneInputSnapshot(keepScene.activeSnapshot);
            pending.progress = merged;
          }
        }
        saveAccountSyncBucket(freshBucket, this.storage);
        continue;
      }

      if (record.progress && record.progress.format === 2) {
        freshBucket.cachedProgress = cloneProgressPayload(record.progress);
      }
      saveAccountSyncBucket(freshBucket, this.storage);
      this.revision = freshBucket.revision;
      this.lastSyncedAt = freshBucket.lastSyncedAt;
      this.status = 'synced';
      this.lastErrorReason = null;
      this.lastErrorMessage = null;
      this.emit();
      return { ok: true, duplicate: lastDuplicate, status: 'synced' };
    }
  }

  private transitionToAuthExpired(): void {
    if (this.session) {
      this.authExpiredSession = { ...this.session, accessToken: '' };
      this.session = null;
      if (this.storage) {
        removeStorageKey(this.storage, ACTIVE_SESSION_STORAGE_KEY);
        this.storage.setItem(
          EXPIRED_SESSION_STORAGE_KEY,
          JSON.stringify(this.authExpiredSession),
        );
      }
    }
    this.status = 'auth_expired';
    this.lastErrorReason = 'http_401';
    this.lastErrorMessage = '登录会话已过期 · 当前内存进度完整保留，请点击重新验证续传';
    this.emit();
  }

  /**
   * 6. 玩家裁决 409 冲突（cloud=采用云端最新现场 + 单调星级/黑匣子并集；local=保留本机摆位 + 单调并集）
   */
  public async resolveConflict(choice: 'cloud' | 'local'): Promise<{
    ok: boolean;
    resolvedProgress: ProgressPayloadV2 | null;
    status: SyncStatus;
  }> {
    if (!this.conflict) {
      return { ok: false, resolvedProgress: this.getCurrentProgress(), status: this.status };
    }

    const ctx = this.conflict;
    const sceneSource = choice === 'cloud' ? ctx.remoteRecord.progress : ctx.localProgress;
    const resolved: ProgressPayloadV2 = {
      format: 2,
      contentVersion:
        ctx.localProgress.contentVersion || ctx.remoteRecord.progress.contentVersion,
      currentChapter: sceneSource.currentChapter,
      currentChamber: sceneSource.currentChamber,
      chambers: cloneProgressPayload(ctx.mergedBase).chambers,
      blackBoxes: [...ctx.mergedBase.blackBoxes],
      archives: [...ctx.mergedBase.archives],
      activeSnapshot: cloneInputSnapshot(sceneSource.activeSnapshot),
    };

    const bucket = loadAccountSyncBucket(ctx.accountId, this.storage);
    bucket.revision = ctx.remoteRecord.revision;
    bucket.cachedProgress = cloneProgressPayload(resolved);
    bucket.pendingQueue = [];

    const needsCloudWriteback =
      choice === 'local' || !areProgressPayloadsEqual(resolved, ctx.remoteRecord.progress);

    if (needsCloudWriteback) {
      bucket.pendingQueue.push({
        writeId: this.generateIdFn(),
        baseRevision: ctx.remoteRecord.revision,
        progress: cloneProgressPayload(resolved),
        enqueuedAt: new Date().toISOString(),
        transmitted: false,
        attemptCount: 0,
      });
    } else {
      bucket.lastSyncedWriteId = ctx.remoteRecord.writeId;
      bucket.lastSyncedAt = ctx.remoteRecord.updatedAt;
    }

    saveAccountSyncBucket(bucket, this.storage);
    this.conflict = null;
    this.revision = bucket.revision;
    this.lastSyncedAt = bucket.lastSyncedAt;

    this.onProgressReplaced?.(resolved, 'conflict_resolved');

    if (needsCloudWriteback) {
      const res = await this.flushPendingQueue();
      return { ok: res.ok, resolvedProgress: resolved, status: res.status };
    }

    this.status = 'synced';
    this.lastErrorReason = null;
    this.lastErrorMessage = null;
    this.emit();
    return { ok: true, resolvedProgress: resolved, status: 'synced' };
  }

  /**
   * 7. 主动退出登录（含未同步队列二次确认保护 + 彻底清理本机 Token 与该账号运行缓存 D-ACC-02）
   */
  public async logout(
    options: { forceDiscardPending?: boolean } = {},
  ): Promise<{ ok: boolean; requiresConfirm?: boolean; pendingCount?: number }> {
    const ownerId = this.getOwnerAccountId();
    if (!ownerId) {
      return { ok: true };
    }

    const bucket = loadAccountSyncBucket(ownerId, this.storage);
    if (bucket.pendingQueue.length > 0 && !options.forceDiscardPending) {
      return {
        ok: false,
        requiresConfirm: true,
        pendingCount: bucket.pendingQueue.length,
      };
    }

    const tokenToRevoke = this.session?.accessToken ?? null;
    this.sessionGeneration += 1;
    this.session = null;
    this.authExpiredSession = null;
    this.conflict = null;
    this.revision = 0;
    this.lastSyncedAt = null;
    this.lastErrorReason = null;
    this.lastErrorMessage = null;
    this.status = 'local_only';

    clearAccountSyncBucket(ownerId, this.storage);
    removeStorageKey(this.storage, ACTIVE_SESSION_STORAGE_KEY);
    removeStorageKey(this.storage, EXPIRED_SESSION_STORAGE_KEY);
    removeStorageKey(this.storage, GUEST_PROGRESS_STORAGE_KEY);

    this.emit();
    this.onProgressReplaced?.(null, 'logout');

    if (tokenToRevoke && this.isOnlineFn()) {
      try {
        await this.fetchWithTimeout(`${this.apiBaseUrl}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        });
      } catch {
        // ignore network errors during best-effort token revocation
      }
    }

    return { ok: true };
  }

  /**
   * 8. 导出进度 JSON（已登录在线拉取 /api/account/export；未登录或离线支持导出本机快照 D-ACC-06）
   */
  public async exportArchiveJson(
    fallbackLocalProgress?: ProgressPayloadV2 | null,
  ): Promise<{ ok: boolean; filename: string; data?: Record<string, unknown>; error?: string }> {
    const stamp = new Date().toISOString().slice(0, 10);
    if (this.session && this.isOnlineFn()) {
      try {
        const resp = await this.fetchWithTimeout(`${this.apiBaseUrl}/api/account/export`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${this.session.accessToken}` },
        });
        if (resp.status === 401) {
          this.transitionToAuthExpired();
          return { ok: false, filename: '', error: '登录会话已过期，请先重新验证后再导出云端档案' };
        }
        if (resp.ok) {
          const data = (await resp.json()) as Record<string, unknown>;
          return {
            ok: true,
            filename: `starfield_v2_cloud_archive_${this.session.accountId}_${stamp}.json`,
            data,
          };
        }
      } catch {
        // fallback below if offline
      }
    }

    const localPayload = this.getCurrentProgress() ?? fallbackLocalProgress ?? null;
    if (!localPayload) {
      return { ok: false, filename: '', error: '当前暂无可导出的存档记录' };
    }
    return {
      ok: true,
      filename: `starfield_v2_local_archive_${stamp}.json`,
      data: {
        schema: 'starfield.account.export.v2',
        source: 'local_device',
        exportedAt: new Date().toISOString(),
        accountId: this.getOwnerAccountId(),
        progress: cloneProgressPayload(localPayload),
      },
    };
  }

  /**
   * 9. 二次确认注销账号并彻底删除云端与本机存档数据（D-ACC-06）
   */
  public async deleteAccount(
    confirmText: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      return { ok: false, error: '请输入大写确认词 DELETE 以确认永久注销删档' };
    }
    if (!this.session) {
      return {
        ok: false,
        error: this.authExpiredSession
          ? '会话已过期，请先重新验证身份后再执行注销删档'
          : '当前未登录云端账号',
      };
    }
    if (!this.isOnlineFn()) {
      return { ok: false, error: '当前处于离线状态，无法连接云端执行账号注销' };
    }

    try {
      const resp = await this.fetchWithTimeout(`${this.apiBaseUrl}/api/account`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.session.accessToken}`,
        },
        body: JSON.stringify({ confirm: 'DELETE' }),
      });

      if (resp.status === 401) {
        this.transitionToAuthExpired();
        return { ok: false, error: '会话已过期，请重新验证身份后再执行注销' };
      }

      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        return {
          ok: false,
          error: body.error ?? `注销账号失败 (HTTP ${resp.status})`,
        };
      }

      const deletedAccountId = this.session.accountId;
      this.sessionGeneration += 1;
      this.session = null;
      this.authExpiredSession = null;
      this.conflict = null;
      this.revision = 0;
      this.lastSyncedAt = null;
      this.lastErrorReason = null;
      this.lastErrorMessage = null;
      this.status = 'local_only';

      clearAccountSyncBucket(deletedAccountId, this.storage);
      removeStorageKey(this.storage, ACTIVE_SESSION_STORAGE_KEY);
      removeStorageKey(this.storage, EXPIRED_SESSION_STORAGE_KEY);
      removeStorageKey(this.storage, GUEST_PROGRESS_STORAGE_KEY);

      this.emit();
      this.onProgressReplaced?.(null, 'account_deleted');
      return { ok: true };
    } catch {
      return { ok: false, error: '网络请求异常，云端注销未完成，请稍后重试' };
    }
  }
}

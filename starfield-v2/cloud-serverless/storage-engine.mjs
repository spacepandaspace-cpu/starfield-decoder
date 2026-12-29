import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_RECENT_WRITE_IDS = 32;

function cloneJson(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function createEmptyDb() {
  return {
    schemaVersion: 2,
    accounts: {},
    sessions: {},
    otps: {},
  };
}

/**
 * 原子单事务乐观锁存储引擎（纯 Node.js 标准库）：
 * - 通过串行事务互斥队列（Mutex Queue）确保并发请求严格单事务隔离执行；
 * - 支持内存模式（测试隔离）或本地 JSON 临时文件原子替换落盘（writeFileSync + renameSync）；
 * - 严格遵守 D-ACC-06 最小隐私采集：仅存内部 accountId、哈希标识与脱敏摘要，绝不落盘明文手机/邮箱。
 */
export class AtomicServerlessStore {
  constructor(options = {}) {
    this.dataFilePath = options.dataFilePath ?? null;
    this.hmacSecret = options.hmacSecret || 'starfield-v2-local-dev-hmac-secret';
    this.db = createEmptyDb();
    this.txChain = Promise.resolve();

    if (this.dataFilePath && fs.existsSync(this.dataFilePath)) {
      try {
        const raw = fs.readFileSync(this.dataFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.accounts) {
          this.db = {
            schemaVersion: 2,
            accounts: parsed.accounts || {},
            sessions: parsed.sessions || {},
            otps: parsed.otps || {},
          };
        }
      } catch {
        this.db = createEmptyDb();
      }
    }
  }

  persistSync() {
    if (!this.dataFilePath) return;
    const dir = path.dirname(this.dataFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${this.dataFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.db, null, 2), 'utf8');
    fs.renameSync(tmpFile, this.dataFilePath);
  }

  /**
   * 串行单事务执行器：保证 accountId 校验、writeId 幂等判重、baseRevision 比较与 revision+1 在同一原子临界区内完成
   */
  runTransaction(fn) {
    const next = this.txChain.then(() => {
      const result = fn(this.db);
      if (result && result.mutated) {
        this.persistSync();
      }
      return result ? result.value : undefined;
    });
    this.txChain = next.catch(() => {});
    return next;
  }

  hashIdentifier(normalizedIdentifier) {
    return crypto
      .createHmac('sha256', this.hmacSecret)
      .update(`id:${normalizedIdentifier}`)
      .digest('hex');
  }

  deriveAccountId(normalizedIdentifier) {
    const digest = crypto
      .createHmac('sha256', this.hmacSecret)
      .update(`acc:${normalizedIdentifier}`)
      .digest('hex');
    return `acc_${digest.slice(0, 16)}`;
  }

  hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
  }
}

export function normalizeAndValidateIdentifier(rawInput) {
  if (typeof rawInput !== 'string') {
    return { ok: false, error: '登录标识格式无效' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: '请输入家庭邮箱或国内手机号' };
  }

  // 国内手机号校验（支持可选 +86 / 86 前缀）
  const strippedPhone = trimmed.replace(/^(?:\+?86[-\s]?)/, '').replace(/[\s-]/g, '');
  if (/^1[3-9]\d{9}$/.test(strippedPhone)) {
    const masked = `${strippedPhone.slice(0, 3)}****${strippedPhone.slice(7)}`;
    return {
      ok: true,
      channel: 'phone',
      normalized: `phone:${strippedPhone}`,
      maskedIdentifier: masked,
    };
  }

  // 家庭邮箱校验
  const lowerEmail = trimmed.toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lowerEmail) && lowerEmail.length <= 128) {
    const [localPart, domainPart] = lowerEmail.split('@');
    const head = localPart.slice(0, 1);
    const tail = localPart.length > 2 ? localPart.slice(-1) : '';
    const masked = `${head}***${tail}@${domainPart}`;
    return {
      ok: true,
      channel: 'email',
      normalized: `email:${lowerEmail}`,
      maskedIdentifier: masked,
    };
  }

  return {
    ok: false,
    error: '请输入有效的家庭邮箱（如 parent@example.com）或 11 位国内手机号',
  };
}

export function validateProgressPayloadV2(progress) {
  if (!progress || typeof progress !== 'object') {
    return 'progress 载荷不能为空';
  }
  if (progress.format !== 2) {
    return '存档格式版本必须为 format: 2';
  }
  if (typeof progress.currentChamber !== 'string' || !progress.currentChamber) {
    return '缺少有效的 currentChamber 字段';
  }
  if (
    !progress.activeSnapshot ||
    typeof progress.activeSnapshot !== 'object' ||
    typeof progress.activeSnapshot.chamberId !== 'string' ||
    !progress.activeSnapshot.controls ||
    typeof progress.activeSnapshot.controls !== 'object'
  ) {
    return '缺少有效的 activeSnapshot 舱室控制快照';
  }
  if (!progress.chambers || typeof progress.chambers !== 'object') {
    return '缺少有效的 chambers 成绩记录字典';
  }
  if (!Array.isArray(progress.blackBoxes) || !Array.isArray(progress.archives)) {
    return 'blackBoxes 与 archives 必须为数组';
  }
  return null;
}

export function buildPublicRecord(account) {
  return {
    accountId: account.accountId,
    revision: account.revision,
    writeId: account.writeId ?? null,
    updatedAt: account.updatedAt ?? null,
    progress: account.progress ? cloneJson(account.progress) : null,
  };
}

export function appendWriteIdLog(recentWriteIds, writeId) {
  const list = Array.isArray(recentWriteIds) ? [...recentWriteIds] : [];
  if (!list.includes(writeId)) {
    list.push(writeId);
  }
  while (list.length > MAX_RECENT_WRITE_IDS) {
    list.shift();
  }
  return list;
}

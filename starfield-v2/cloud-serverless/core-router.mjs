import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AtomicServerlessStore,
  appendWriteIdLog,
  buildPublicRecord,
  normalizeAndValidateIdentifier,
  validateProgressPayloadV2,
} from './storage-engine.mjs';

const DEFAULT_COOLDOWN_MS = 60_000;
const DEFAULT_OTP_TTL_MS = 5 * 60_000;
const DEFAULT_SESSION_TTL_MS = 7 * 24 * 3600_000;
const INACTIVE_RETENTION_MS = 24 * 30 * 24 * 3600_000; // 24 个月未登录到期提醒清理周期 (D-ACC-06)

function generateSixDigitCode() {
  const n = crypto.randomInt(100000, 1000000);
  return String(n);
}

function getBearerToken(headers = {}) {
  const auth =
    headers.authorization ||
    headers.Authorization ||
    headers['x-authorization'] ||
    '';
  if (typeof auth !== 'string') return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * 同构 Serverless 核心路由器（同时驱动本地联调 HTTP 服务、阿里云 FC 与腾讯云 CloudBase）
 */
export function createStarfieldCloudRouter(options = {}) {
  const store =
    options.store instanceof AtomicServerlessStore
      ? options.store
      : new AtomicServerlessStore({
          dataFilePath: options.dataFilePath ?? null,
          hmacSecret: options.hmacSecret,
        });

  const devMode = options.devMode !== undefined ? Boolean(options.devMode) : true;
  const devMailboxPath = options.devMailboxPath ?? null;
  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const otpTtlMs = options.otpTtlMs ?? DEFAULT_OTP_TTL_MS;
  const sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
  const nowFn = options.nowFn ?? (() => Date.now());
  const logger = options.logger ?? console;

  // 供本地自动化联调注入模拟故障（如 HTTP 500 故障演练 / 401 会话主动过期）
  let faultMode = null;
  const devOutbox = new Map();

  function recordDevMailbox(maskedIdentifier, normalized, code, expiresAtIso) {
    devOutbox.set(normalized, {
      maskedIdentifier,
      code,
      sentAt: new Date(nowFn()).toISOString(),
      expiresAt: expiresAtIso,
    });
    if (devMailboxPath) {
      try {
        fs.mkdirSync(path.dirname(devMailboxPath), { recursive: true });
        const entries = Object.fromEntries(devOutbox.entries());
        fs.writeFileSync(devMailboxPath, JSON.stringify(entries, null, 2), 'utf8');
      } catch {
        // ignore mailbox write warning in read-only env
      }
    }
  }

  async function authenticateRequest(headers) {
    const rawToken = getBearerToken(headers);
    if (!rawToken) {
      return null;
    }
    const tokenHash = store.hashToken(rawToken);
    const now = nowFn();
    return store.runTransaction((db) => {
      const sess = db.sessions[tokenHash];
      if (!sess) {
        return { mutated: false, value: null };
      }
      if (sess.expiresAtMs <= now) {
        delete db.sessions[tokenHash];
        return { mutated: true, value: null };
      }
      const account = db.accounts[sess.accountId];
      if (!account) {
        delete db.sessions[tokenHash];
        return { mutated: true, value: null };
      }
      return {
        mutated: false,
        value: {
          tokenHash,
          session: sess,
          account,
        },
      };
    });
  }

  async function handleRequest(req) {
    const method = String(req.method || 'GET').toUpperCase();
    const pathname = String(req.pathname || '/').replace(/\/+$/, '') || '/';
    const headers = req.headers || {};
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const baseCorsHeaders = {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Confirm-Delete',
      'Access-Control-Expose-Headers': 'X-Starfield-Dev-Code',
      'Cache-Control': 'no-store',
    };

    if (method === 'OPTIONS') {
      return { status: 204, headers: baseCorsHeaders, body: null };
    }

    if (method === 'GET' && pathname === '/api/health') {
      return {
        status: 200,
        headers: baseCorsHeaders,
        body: {
          ok: true,
          service: 'starfield-v2-cloud-serverless',
          format: 2,
          devMode,
          faultMode,
        },
      };
    }

    // 故障演练开关：模拟云端 500 内部故障以核验客户端绝不假报“已同步”
    if (faultMode === 'http_500' && pathname.startsWith('/api/')) {
      return {
        status: 500,
        headers: baseCorsHeaders,
        body: {
          ok: false,
          error: 'SIMULATED_SERVER_FAULT_500',
        },
      };
    }

    // 1. POST /api/auth/code — 发送一次性验证码（60s 频控防刷，本地开发信箱零计费网关）
    if (method === 'POST' && pathname === '/api/auth/code') {
      const parsed = normalizeAndValidateIdentifier(body.identifier);
      if (!parsed.ok) {
        return {
          status: 400,
          headers: baseCorsHeaders,
          body: { ok: false, error: parsed.error },
        };
      }

      const idHash = store.hashIdentifier(parsed.normalized);
      const now = nowFn();

      const otpResult = await store.runTransaction((db) => {
        const existingOtp = db.otps[idHash];
        if (existingOtp && now - existingOtp.sentAtMs < cooldownMs) {
          const remainSec = Math.max(
            1,
            Math.ceil((cooldownMs - (now - existingOtp.sentAtMs)) / 1000),
          );
          return {
            mutated: false,
            value: { rateLimited: true, cooldownSec: remainSec },
          };
        }

        const code = generateSixDigitCode();
        const codeHash = store.hashToken(`${idHash}:${code}`);
        const expiresAtMs = now + otpTtlMs;
        db.otps[idHash] = {
          codeHash,
          channel: parsed.channel,
          maskedIdentifier: parsed.maskedIdentifier,
          sentAtMs: now,
          expiresAtMs,
          attempts: 0,
        };
        return {
          mutated: true,
          value: {
            rateLimited: false,
            code,
            expiresAtIso: new Date(expiresAtMs).toISOString(),
          },
        };
      });

      if (otpResult.rateLimited) {
        return {
          status: 429,
          headers: baseCorsHeaders,
          body: {
            ok: false,
            error: `验证码发送过于频繁，请在 ${otpResult.cooldownSec} 秒后重试`,
            cooldownSec: otpResult.cooldownSec,
          },
        };
      }

      const respHeaders = { ...baseCorsHeaders };
      const respBody = {
        ok: true,
        channel: parsed.channel,
        maskedIdentifier: parsed.maskedIdentifier,
        cooldownSec: Math.round(cooldownMs / 1000),
        expiresInSec: Math.round(otpTtlMs / 1000),
      };

      if (devMode) {
        recordDevMailbox(
          parsed.maskedIdentifier,
          parsed.normalized,
          otpResult.code,
          otpResult.expiresAtIso,
        );
        respHeaders['X-Starfield-Dev-Code'] = otpResult.code;
        respBody.devCode = otpResult.code;
        logger?.info?.(
          `[Starfield Local Serverless OTP] ${parsed.maskedIdentifier} -> 验证码: ${otpResult.code} (有效期 5 分钟，未调用外部付费网关)`,
        );
      }

      return {
        status: 200,
        headers: respHeaders,
        body: respBody,
      };
    }

    // 2. POST /api/auth/verify — 校验验证码并签发短期 Bearer 会话凭证
    if (method === 'POST' && pathname === '/api/auth/verify') {
      const parsed = normalizeAndValidateIdentifier(body.identifier);
      if (!parsed.ok) {
        return {
          status: 400,
          headers: baseCorsHeaders,
          body: { ok: false, error: parsed.error },
        };
      }

      const codeStr = typeof body.code === 'string' ? body.code.trim() : '';
      if (!/^\d{6}$/.test(codeStr)) {
        return {
          status: 400,
          headers: baseCorsHeaders,
          body: { ok: false, error: '请输入 6 位数字验证码' },
        };
      }

      const idHash = store.hashIdentifier(parsed.normalized);
      const expectedCodeHash = store.hashToken(`${idHash}:${codeStr}`);
      const accountId = store.deriveAccountId(parsed.normalized);
      const now = nowFn();

      const verifyRes = await store.runTransaction((db) => {
        const otp = db.otps[idHash];
        if (!otp) {
          return {
            mutated: false,
            value: { ok: false, status: 400, error: '请先获取验证码' },
          };
        }
        if (otp.expiresAtMs <= now) {
          delete db.otps[idHash];
          return {
            mutated: true,
            value: { ok: false, status: 400, error: '验证码已过期，请重新获取' },
          };
        }
        if (otp.attempts >= 5) {
          delete db.otps[idHash];
          return {
            mutated: true,
            value: { ok: false, status: 429, error: '验证码错误次数超限，请重新获取' },
          };
        }
        if (otp.codeHash !== expectedCodeHash) {
          otp.attempts += 1;
          return {
            mutated: true,
            value: { ok: false, status: 400, error: '验证码不正确，请核对后重试' },
          };
        }

        // 一次性消费验证码
        delete db.otps[idHash];

        const nowIso = new Date(now).toISOString();
        const cleanupIso = new Date(now + INACTIVE_RETENTION_MS).toISOString();
        let account = db.accounts[accountId];
        if (!account) {
          account = {
            accountId,
            identifierHash: idHash,
            channel: parsed.channel,
            maskedIdentifier: parsed.maskedIdentifier,
            revision: 0,
            writeId: null,
            updatedAt: null,
            progress: null,
            recentWriteIds: [],
            createdAt: nowIso,
            lastLoginAt: nowIso,
            inactiveCleanupAfter: cleanupIso,
          };
          db.accounts[accountId] = account;
        } else {
          account.lastLoginAt = nowIso;
          account.inactiveCleanupAfter = cleanupIso;
        }

        const accessToken = `sf_at_${crypto.randomBytes(24).toString('hex')}`;
        const refreshToken = `sf_rt_${crypto.randomBytes(24).toString('hex')}`;
        const tokenHash = store.hashToken(accessToken);
        const expiresAtMs = now + sessionTtlMs;
        const expiresAt = new Date(expiresAtMs).toISOString();

        db.sessions[tokenHash] = {
          accountId,
          refreshTokenHash: store.hashToken(refreshToken),
          createdAt: nowIso,
          expiresAtMs,
          expiresAt,
        };

        return {
          mutated: true,
          value: {
            ok: true,
            accountId,
            channel: account.channel,
            maskedIdentifier: account.maskedIdentifier,
            accessToken,
            refreshToken,
            expiresAt,
          },
        };
      });

      if (!verifyRes.ok) {
        return {
          status: verifyRes.status,
          headers: baseCorsHeaders,
          body: { ok: false, error: verifyRes.error },
        };
      }

      return {
        status: 200,
        headers: baseCorsHeaders,
        body: verifyRes,
      };
    }

    // 3. POST /api/auth/logout — 吊销当前服务端会话
    if (method === 'POST' && pathname === '/api/auth/logout') {
      const rawToken = getBearerToken(headers);
      if (rawToken) {
        const tokenHash = store.hashToken(rawToken);
        await store.runTransaction((db) => {
          const existed = Boolean(db.sessions[tokenHash]);
          delete db.sessions[tokenHash];
          return { mutated: existed, value: true };
        });
      }
      return {
        status: 200,
        headers: baseCorsHeaders,
        body: { ok: true },
      };
    }

    // 以下接口统一强制 Bearer 会话鉴权
    if (
      pathname === '/api/progress' ||
      pathname === '/api/account/export' ||
      pathname === '/api/account'
    ) {
      const authCtx = await authenticateRequest(headers);
      if (!authCtx) {
        return {
          status: 401,
          headers: baseCorsHeaders,
          body: { ok: false, error: 'UNAUTHORIZED_OR_SESSION_EXPIRED' },
        };
      }

      // 4. GET /api/progress — 读取最新云端存档记录（新账号返回 revision: 0, progress: null）
      if (method === 'GET' && pathname === '/api/progress') {
        return {
          status: 200,
          headers: baseCorsHeaders,
          body: {
            ok: true,
            record: buildPublicRecord(authCtx.account),
          },
        };
      }

      // 5. PUT /api/progress — 单事务乐观锁校验 baseRevision + writeId 幂等判重 + 409 冲突返回
      if (method === 'PUT' && pathname === '/api/progress') {
        const writeId = typeof body.id === 'string' ? body.id.trim() : '';
        const baseRevision = body.baseRevision;
        const progress = body.progress;

        if (!writeId) {
          return {
            status: 400,
            headers: baseCorsHeaders,
            body: { ok: false, error: '缺少幂等写标识 id (writeId)' },
          };
        }
        if (typeof baseRevision !== 'number' || !Number.isInteger(baseRevision) || baseRevision < 0) {
          return {
            status: 400,
            headers: baseCorsHeaders,
            body: { ok: false, error: 'baseRevision 必须为非负整数' },
          };
        }
        const validationErr = validateProgressPayloadV2(progress);
        if (validationErr) {
          return {
            status: 400,
            headers: baseCorsHeaders,
            body: { ok: false, error: validationErr },
          };
        }

        const nowIso = new Date(nowFn()).toISOString();
        const txOutcome = await store.runTransaction((db) => {
          const acc = db.accounts[authCtx.account.accountId];
          if (!acc) {
            return {
              mutated: false,
              value: { status: 401, body: { ok: false, error: 'ACCOUNT_NOT_FOUND' } },
            };
          }

          // 5.1 writeId 幂等判重：相同 writeId 重试返回 duplicate: true，绝不二次递增 revision
          if (
            acc.writeId === writeId ||
            (Array.isArray(acc.recentWriteIds) && acc.recentWriteIds.includes(writeId))
          ) {
            return {
              mutated: false,
              value: {
                status: 200,
                body: {
                  ok: true,
                  duplicate: true,
                  record: buildPublicRecord(acc),
                },
              },
            };
          }

          // 5.2 baseRevision 乐观锁校验：不一致立即返回 HTTP 409 及云端最新 record
          if (baseRevision !== acc.revision) {
            return {
              mutated: false,
              value: {
                status: 409,
                body: {
                  ok: false,
                  error: 'REVISION_CONFLICT',
                  record: buildPublicRecord(acc),
                },
              },
            };
          }

          // 5.3 单事务递增 revision + 1 并原子落盘
          acc.revision += 1;
          acc.writeId = writeId;
          acc.updatedAt = nowIso;
          acc.progress = JSON.parse(JSON.stringify(progress));
          acc.recentWriteIds = appendWriteIdLog(acc.recentWriteIds, writeId);

          return {
            mutated: true,
            value: {
              status: 200,
              body: {
                ok: true,
                duplicate: false,
                record: buildPublicRecord(acc),
              },
            },
          };
        });

        return {
          status: txOutcome.status,
          headers: baseCorsHeaders,
          body: txOutcome.body,
        };
      }

      // 6. GET /api/account/export — 导出完整云端学习档案 JSON (D-ACC-06)
      if (method === 'GET' && pathname === '/api/account/export') {
        const acc = authCtx.account;
        return {
          status: 200,
          headers: baseCorsHeaders,
          body: {
            schema: 'starfield.account.export.v2',
            source: 'cloud_serverless',
            exportedAt: new Date(nowFn()).toISOString(),
            account: {
              accountId: acc.accountId,
              channel: acc.channel,
              maskedIdentifier: acc.maskedIdentifier,
              createdAt: acc.createdAt,
              lastLoginAt: acc.lastLoginAt,
              inactiveCleanupAfter: acc.inactiveCleanupAfter,
              privacyNotice: '最小隐私采集：不含真实姓名、学校、班级或明文联系方式',
            },
            record: buildPublicRecord(acc),
          },
        };
      }

      // 7. DELETE /api/account — 二次确认注销账号并清理主库进度与全部会话 (D-ACC-06)
      if (method === 'DELETE' && pathname === '/api/account') {
        const headerConfirm = headers['x-confirm-delete'] || headers['X-Confirm-Delete'];
        const confirmed =
          body.confirm === 'DELETE' ||
          (typeof headerConfirm === 'string' && headerConfirm.trim().toUpperCase() === 'DELETE');
        if (!confirmed) {
          return {
            status: 400,
            headers: baseCorsHeaders,
            body: {
              ok: false,
              error: '请传入 confirm: "DELETE" 完成注销删档二次确认',
            },
          };
        }

        const targetId = authCtx.account.accountId;
        await store.runTransaction((db) => {
          delete db.accounts[targetId];
          for (const [tHash, sess] of Object.entries(db.sessions)) {
            if (sess.accountId === targetId) {
              delete db.sessions[tHash];
            }
          }
          return { mutated: true, value: true };
        });

        return {
          status: 200,
          headers: baseCorsHeaders,
          body: {
            ok: true,
            deletedAccountId: targetId,
          },
        };
      }
    }

    return {
      status: 404,
      headers: baseCorsHeaders,
      body: { ok: false, error: `未知接口路径: ${method} ${pathname}` },
    };
  }

  /**
   * 仅供本地自动化联调使用：模拟指定 AccessToken 立即过期失效（验证 401 不丢内存进度契约）
   */
  async function expireAccessTokenForTest(rawToken) {
    const tokenHash = store.hashToken(rawToken);
    await store.runTransaction((db) => {
      if (db.sessions[tokenHash]) {
        db.sessions[tokenHash].expiresAtMs = 0;
        return { mutated: true, value: true };
      }
      return { mutated: false, value: false };
    });
  }

  function setFaultModeForTest(mode) {
    faultMode = mode;
  }

  function peekLatestDevCode(rawIdentifier) {
    const parsed = normalizeAndValidateIdentifier(rawIdentifier);
    if (!parsed.ok) return null;
    return devOutbox.get(parsed.normalized)?.code ?? null;
  }

  return {
    store,
    handleRequest,
    expireAccessTokenForTest,
    setFaultModeForTest,
    peekLatestDevCode,
  };
}

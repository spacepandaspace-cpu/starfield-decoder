/**
 * 阿里云函数计算（Alibaba Cloud Function Compute FC 3.0）HTTP 触发器同构 Handler 模板
 *
 * 部署前置声明：
 * 严格遵循《星域解码 账号与云存档规格 V1.0》授权红线——
 * 实际开通阿里云账号、绑定持久化数据库/OSS 挂载卷、接入邮件/短信凭证及公网发布前，
 * 必须先获得用户单独的云资源计费与上线授权。
 */

import { createStarfieldCloudRouter } from '../core-router.mjs';

const router = createStarfieldCloudRouter({
  dataFilePath: process.env.STARFIELD_DB_FILE || '/mnt/auto/starfield-v2/cloud-db.json',
  hmacSecret: process.env.STARFIELD_HMAC_SECRET || 'CHANGE_ME_IN_FC_ENV_VARS',
  devMode: process.env.STARFIELD_ENV !== 'production',
});

/**
 * FC 3.0 标准事件/HTTP 处理器（兼容 API 网关 / HTTP 函数事件 JSON 格式）
 */
export async function handler(eventBuffer) {
  const raw = Buffer.isBuffer(eventBuffer)
    ? eventBuffer.toString('utf8')
    : typeof eventBuffer === 'string'
      ? eventBuffer
      : JSON.stringify(eventBuffer ?? {});

  let evt = {};
  try {
    evt = JSON.parse(raw);
  } catch {
    evt = {};
  }

  const method = evt.requestContext?.http?.method || evt.httpMethod || 'GET';
  const pathname = evt.rawPath || evt.path || '/';
  const headers = evt.headers || {};

  let parsedBody = {};
  if (evt.body) {
    const bodyStr = evt.isBase64Encoded
      ? Buffer.from(evt.body, 'base64').toString('utf8')
      : String(evt.body);
    try {
      parsedBody = JSON.parse(bodyStr);
    } catch {
      parsedBody = {};
    }
  }

  const out = await router.handleRequest({
    method,
    pathname,
    query: evt.queryParameters || {},
    headers,
    body: parsedBody,
    clientIp: evt.requestContext?.http?.sourceIp || '0.0.0.0',
  });

  return {
    statusCode: out.status,
    headers: out.headers,
    isBase64Encoded: false,
    body: out.body === null ? '' : JSON.stringify(out.body),
  };
}

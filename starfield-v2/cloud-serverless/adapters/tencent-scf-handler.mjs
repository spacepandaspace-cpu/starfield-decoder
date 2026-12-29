/**
 * 腾讯云开发 CloudBase / 云函数 SCF HTTP 触发器同构 Handler 模板
 *
 * 部署前置声明：
 * 严格遵循《星域解码 账号与云存档规格 V1.0》授权红线——
 * 实际开通腾讯云 CloudBase 环境、配置短信/邮件通道及公网部署前，
 * 必须先获得用户单独的云资源计费与上线授权。
 */

import { createStarfieldCloudRouter } from '../core-router.mjs';

const router = createStarfieldCloudRouter({
  dataFilePath: process.env.STARFIELD_DB_FILE || '/tmp/starfield-v2-cloud-db.json',
  hmacSecret: process.env.STARFIELD_HMAC_SECRET || 'CHANGE_ME_IN_TCB_ENV_VARS',
  devMode: process.env.STARFIELD_ENV !== 'production',
});

/**
 * 腾讯云 CloudBase HTTP 访问服务 / API 网关入口函数
 */
export async function main_handler(event = {}) {
  const method = event.httpMethod || event.requestContext?.httpMethod || 'GET';
  const pathname = event.path || '/';
  const headers = event.headers || {};

  let parsedBody = {};
  if (event.body) {
    const rawStr = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : String(event.body);
    try {
      parsedBody = JSON.parse(rawStr);
    } catch {
      parsedBody = {};
    }
  }

  const out = await router.handleRequest({
    method,
    pathname,
    query: event.queryStringParameters || {},
    headers,
    body: parsedBody,
    clientIp: event.requestContext?.sourceIp || '0.0.0.0',
  });

  return {
    isBase64Encoded: false,
    statusCode: out.status,
    headers: out.headers,
    body: out.body === null ? '' : JSON.stringify(out.body),
  };
}

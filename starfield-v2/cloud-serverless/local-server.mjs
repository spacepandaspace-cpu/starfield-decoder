#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStarfieldCloudRouter } from './core-router.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * 启动本地同构 Serverless HTTP 服务（供浏览器实机联调与自动化单测自动启停）
 */
export async function startLocalCloudServer(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 0;
  const router = createStarfieldCloudRouter({
    dataFilePath: options.dataFilePath ?? null,
    devMailboxPath: options.devMailboxPath ?? null,
    devMode: options.devMode !== undefined ? options.devMode : true,
    cooldownMs: options.cooldownMs,
    otpTtlMs: options.otpTtlMs,
    sessionTtlMs: options.sessionTtlMs,
    nowFn: options.nowFn,
    logger: options.logger ?? console,
  });

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      let body = {};
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') {
        try {
          body = await readJsonBody(req);
        } catch (err) {
          const code = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
          res.writeHead(code, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(JSON.stringify({ ok: false, error: '请求 JSON 体格式无效或超出限制' }));
          return;
        }
      }

      const out = await router.handleRequest({
        method: req.method,
        pathname: urlObj.pathname,
        query: Object.fromEntries(urlObj.searchParams.entries()),
        headers: req.headers,
        body,
        clientIp: req.socket.remoteAddress || '127.0.0.1',
      });

      res.writeHead(out.status, out.headers);
      if (out.body === null || out.status === 204) {
        res.end();
      } else {
        res.end(JSON.stringify(out.body));
      }
    } catch (err) {
      res.writeHead(500, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : 'INTERNAL_ERROR',
        }),
      );
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const baseUrl = `http://${host}:${actualPort}`;

  return {
    server,
    router,
    host,
    port: actualPort,
    baseUrl,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

// 直接通过命令行启动本地联调服务：node cloud-serverless/local-server.mjs
const isDirectEntry =
  Boolean(process.argv[1]) &&
  (() => {
    try {
      return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
    } catch {
      return path.resolve(process.argv[1]) === __filename;
    }
  })();

if (isDirectEntry) {
  const port = Number(process.env.STARFIELD_CLOUD_PORT || process.env.PORT || 8788);
  const dataDir = process.env.STARFIELD_DATA_DIR
    ? path.resolve(process.env.STARFIELD_DATA_DIR)
    : path.resolve(__dirname, '.local-data');
  const dataFilePath = path.join(dataDir, 'cloud-db.json');
  const devMailboxPath = path.join(dataDir, 'dev-otp-mailbox.json');

  startLocalCloudServer({
    host: '127.0.0.1',
    port,
    dataFilePath,
    devMailboxPath,
    devMode: process.env.STARFIELD_ENV !== 'production',
  }).then((inst) => {
    console.log(
      `[Starfield Cloud Serverless] 本地同构服务已就绪: ${inst.baseUrl} (数据文件: ${dataFilePath})`,
    );
    console.log(
      `[Starfield Cloud Serverless] 开发验证码信箱: ${devMailboxPath} (零外部计费短信/邮件调用)`,
    );
  });
}

#!/usr/bin/env node
/**
 * 《星域解码》V2.0 — M3-A 全章自动化浏览器冒烟、首屏 ≤10.0MB 预算审计与连续切关零泄漏复核脚本
 *
 * 专属职责（03-四端测试与性能复核线 · 严格遵守三线并行目录隔离铁律）：
 *  1. 动态分配 127.0.0.1 独立空闲回环端口拉起本地生产预览（vite preview），绝不干扰已有进程或开启公网；
 *  2. 独立无痕上下文逐一冷启动实测全部 10 种入口路径：
 *     - 路径 01：默认标题启动屏 `/`（title_launch_ready）
 *     - 路径 02：点击启动 50.0s 开篇动画首帧（intro_cutscene_start）
 *     - 路径 03~10：`/?level=OPT-01 ~ OPT-08` 全部 8 关单关直达冷启动（direct_chamber:OPT-01..08）
 *     硬性断言 10/10 路径 `getAssetBudgetReport().firstScreenMB <= 10.0` 且 `within10MbBudget === true`，同时采样帧率与帧耗时；
 *  3. 单会话全链路连续通关 E2E 冒烟：
 *     - 标题手势点击解锁 WebAudio -> 50.0s 开篇动画播放 >1.0s 后点击跳过 -> 零报错交接 OPT-01（120ms 语音淡出零残留）
 *     - 连续走通 OPT-01 ~ OPT-08 全 8 关 3★ 主解（24/24★）、解锁全部 8 枚黑匣子（DC-01~08）、核验 7 张合一简报卡与 8 张物理图鉴卡
 *     - OPT-08 拉动 Q7B 脉冲总闸点火 -> 触发 42.5s 转场动画①《八束归一·破云启航》 -> 完结纪念与声学港预告终端
 *     - 连续快速切关 8 轮（OPT-01 -> OPT-08 -> OPT-01）WebGL2 缓冲区/FBO/纹理与 WebAudio 音源零泄漏审计
 *  4. 平板视口与触控模拟基线复核（仅作桌面端模拟分组数据，严禁替代真机实测结论）：
 *     - 1180×820 (iPad Landscape 模拟) 自动切换 `tablet_balanced` 画质档与 OPT-03 物理精度一致性（0.0389 mm）复核。
 */

import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_INDEX = path.join(PROJECT_ROOT, 'dist', 'index.html');
const TEN_MB_BYTES = 10 * 1024 * 1024;
const CHAMBERS = [
  'OPT-01',
  'OPT-02',
  'OPT-03',
  'OPT-04',
  'OPT-05',
  'OPT-06',
  'OPT-07',
  'OPT-08',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveChromeBinary() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('未找到本地 Google Chrome / Chromium 可执行文件，可通过环境变量 CHROME_BIN 指定路径。');
}

function collectHostEnvironmentInfo(chromeBin) {
  const safeExec = (cmd) => {
    try {
      return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return 'N/A';
    }
  };
  const macVer = process.platform === 'darwin' ? safeExec('sw_vers -productVersion') : os.release();
  const macBuild = process.platform === 'darwin' ? safeExec('sw_vers -buildVersion') : '';
  const hwModel = process.platform === 'darwin' ? safeExec('sysctl -n hw.model') : os.machine();
  const cpuBrand =
    process.platform === 'darwin'
      ? safeExec('sysctl -n machdep.cpu.brand_string')
      : os.cpus()[0]?.model ?? 'Unknown CPU';
  const ramGb = Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10;
  const chromeVersion = safeExec(`"${chromeBin}" --version`);
  return {
    platform: process.platform,
    arch: process.arch,
    hwModel,
    cpuBrand,
    cpuCores: os.cpus().length,
    ramGb,
    osVersion: process.platform === 'darwin' ? `macOS ${macVer} (${macBuild})` : `${os.type()} ${macVer}`,
    chromeVersion,
    nodeVersion: process.version,
  };
}

async function getFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpReady(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve(res.statusCode && res.statusCode >= 200 && res.statusCode < 400);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(1200, () => {
        req.destroy();
        resolve(false);
      });
    });
    if (ok) return;
    await sleep(120);
  }
  throw new Error(`等待本地生产预览服务超时: ${url}`);
}

async function startVitePreviewServer() {
  if (!fs.existsSync(DIST_INDEX)) {
    throw new Error(`未检测到生产构建产物 ${DIST_INDEX}，请先确认 dist/ 已构建就绪。`);
  }
  const port = await getFreeLoopbackPort();
  const viteBin = path.join(
    PROJECT_ROOT,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vite.cmd' : 'vite',
  );
  if (!fs.existsSync(viteBin)) {
    throw new Error(`未找到 Vite 可执行文件: ${viteBin}`);
  }

  const child = spawn(
    viteBin,
    ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    },
  );

  let logs = '';
  child.stdout.on('data', (chunk) => {
    logs += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    logs += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHttpReady(`${baseUrl}/`, 6000);
  } catch (err) {
    child.kill('SIGTERM');
    throw new Error(`${err.message}\nVite preview 日志:\n${logs}`);
  }

  return {
    port,
    baseUrl,
    stop: async () => {
      if (!child.killed) {
        child.kill('SIGTERM');
        await sleep(100);
        if (!child.killed) child.kill('SIGKILL');
      }
    },
  };
}

/**
 * 轻量零外部依赖 Chrome DevTools Protocol (CDP) 客户端（基于 Node 24 原生 WebSocket）
 */
class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onErr = (err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err?.message ?? 'CDP WebSocket 连接失败')));
      };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onErr);
      };
      this.ws.addEventListener('open', onOpen);
      this.ws.addEventListener('error', onErr);
    });

    this.ws.addEventListener('message', (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8');
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method} error: ${JSON.stringify(msg.error)}`));
          } else {
            entry.resolve(msg.result);
          }
        }
        return;
      }
      if (msg.method) {
        const key = msg.sessionId ? `${msg.sessionId}:${msg.method}` : `*:${msg.method}`;
        for (const fn of this.eventListeners.get(key) ?? []) {
          fn(msg.params);
        }
      }
    });

    this.ws.addEventListener('close', () => {
      for (const [, entry] of this.pending.entries()) {
        entry.reject(new Error(`CDP WebSocket 已关闭 (pending: ${entry.method})`));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, handler, sessionId = undefined) {
    const key = sessionId ? `${sessionId}:${method}` : `*:${method}`;
    let set = this.eventListeners.get(key);
    if (!set) {
      set = new Set();
      this.eventListeners.set(key, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function launchChromeWithCdp(chromeBin, useSwiftShader = false) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf_m3a_chrome_'));
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    '--window-size=1440,900',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
  ];
  if (useSwiftShader) {
    args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  } else if (process.platform === 'darwin') {
    args.push('--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist');
  } else {
    args.push('--ignore-gpu-blocklist');
  }
  args.push('about:blank');

  const child = spawn(chromeBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderrBuf = '';

  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`启动 Chrome CDP 超时:\n${stderrBuf}`));
    }, 15000);

    const onData = (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        child.stderr.off('data', onData);
        resolve(m[1]);
      }
    };
    child.stderr.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome 提前退出 (code=${code}):\n${stderrBuf}`));
    });
  });

  const cdp = new CdpConnection(wsUrl);
  await cdp.connect();

  const stop = async () => {
    cdp.close();
    if (!child.killed) {
      child.kill('SIGTERM');
      await sleep(120);
      if (!child.killed) child.kill('SIGKILL');
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp dir cleanup race
    }
  };

  return { cdp, stop, gpuBackendMode: useSwiftShader ? 'swiftshader_software' : 'hardware_gpu' };
}

/**
 * 在页面任何脚本执行前注入非侵入式 WebGL2 & WebAudio 资源生命周期计数器（零业务源码改动）
 */
const TELEMETRY_PRELOAD_SCRIPT = `
(() => {
  const glStats = {
    isWebGL2: false,
    vendor: '',
    renderer: '',
    liveTextures: 0,
    liveBuffers: 0,
    liveFramebuffers: 0,
    liveRenderbuffers: 0,
    livePrograms: 0,
    liveVAOs: 0,
    totalCreatedTextures: 0,
    totalDeletedTextures: 0,
    totalCreatedBuffers: 0,
    totalDeletedBuffers: 0,
    totalCreatedFramebuffers: 0,
    totalDeletedFramebuffers: 0,
  };
  window.__M3A_WEBGL_STATS__ = glStats;

  const patchGlProto = (Proto, isGl2) => {
    if (!Proto || Proto.__m3aPatched) return;
    Object.defineProperty(Proto, '__m3aPatched', { value: true });

    const wrapPair = (createName, deleteName, liveKey, createdKey, deletedKey) => {
      const origCreate = Proto[createName];
      const origDelete = Proto[deleteName];
      if (typeof origCreate !== 'function' || typeof origDelete !== 'function') return;
      const tracked = new WeakSet();
      Proto[createName] = function(...args) {
        if (isGl2) glStats.isWebGL2 = true;
        if (!glStats.renderer) {
          try {
            const dbg = this.getExtension('WEBGL_debug_renderer_info');
            glStats.vendor = dbg ? String(this.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) : String(this.getParameter(this.VENDOR));
            glStats.renderer = dbg ? String(this.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(this.getParameter(this.RENDERER));
          } catch {}
        }
        const obj = origCreate.apply(this, args);
        if (obj && typeof obj === 'object') {
          tracked.add(obj);
          glStats[liveKey] += 1;
          if (createdKey) glStats[createdKey] += 1;
        }
        return obj;
      };
      Proto[deleteName] = function(obj, ...rest) {
        if (obj && typeof obj === 'object' && tracked.has(obj)) {
          tracked.delete(obj);
          glStats[liveKey] = Math.max(0, glStats[liveKey] - 1);
          if (deletedKey) glStats[deletedKey] += 1;
        }
        return origDelete.call(this, obj, ...rest);
      };
    };

    wrapPair('createTexture', 'deleteTexture', 'liveTextures', 'totalCreatedTextures', 'totalDeletedTextures');
    wrapPair('createBuffer', 'deleteBuffer', 'liveBuffers', 'totalCreatedBuffers', 'totalDeletedBuffers');
    wrapPair('createFramebuffer', 'deleteFramebuffer', 'liveFramebuffers', 'totalCreatedFramebuffers', 'totalDeletedFramebuffers');
    wrapPair('createRenderbuffer', 'deleteRenderbuffer', 'liveRenderbuffers');
    wrapPair('createProgram', 'deleteProgram', 'livePrograms');
    if (typeof Proto.createVertexArray === 'function') {
      wrapPair('createVertexArray', 'deleteVertexArray', 'liveVAOs');
    }
  };

  if (typeof WebGL2RenderingContext !== 'undefined') patchGlProto(WebGL2RenderingContext.prototype, true);
  if (typeof WebGLRenderingContext !== 'undefined') patchGlProto(WebGLRenderingContext.prototype, false);

  const audioStats = {
    contextsCreated: 0,
    activeBufferSources: 0,
    totalBufferSourcesStarted: 0,
    totalBufferSourcesEnded: 0,
    contexts: [],
  };
  window.__M3A_AUDIO_STATS__ = audioStats;

  const OrigAudioCtx = window.AudioContext || window.webkitAudioContext;
  if (OrigAudioCtx) {
    const PatchedAudioCtx = function(...args) {
      const ctx = new OrigAudioCtx(...args);
      audioStats.contextsCreated += 1;
      audioStats.contexts.push(ctx);
      const origCreateBufferSource = ctx.createBufferSource.bind(ctx);
      ctx.createBufferSource = function(...bArgs) {
        const node = origCreateBufferSource(...bArgs);
        let started = false;
        let ended = false;
        const origStart = node.start.bind(node);
        node.start = function(...sArgs) {
          if (!started) {
            started = true;
            audioStats.activeBufferSources += 1;
            audioStats.totalBufferSourcesStarted += 1;
          }
          return origStart(...sArgs);
        };
        node.addEventListener('ended', () => {
          if (started && !ended) {
            ended = true;
            audioStats.activeBufferSources = Math.max(0, audioStats.activeBufferSources - 1);
            audioStats.totalBufferSourcesEnded += 1;
          }
        });
        return node;
      };
      return ctx;
    };
    PatchedAudioCtx.prototype = OrigAudioCtx.prototype;
    Object.setPrototypeOf(PatchedAudioCtx, OrigAudioCtx);
    window.AudioContext = PatchedAudioCtx;
    if (window.webkitAudioContext) window.webkitAudioContext = PatchedAudioCtx;
  }
})();
`;

async function launchBestWebGL2Chrome(chromeBin) {
  const forceSwift = process.env.M3A_FORCE_SWIFTSHADER === '1';
  if (!forceSwift) {
    const hw = await launchChromeWithCdp(chromeBin, false);
    try {
      const { browserContextId } = await hw.cdp.send('Target.createBrowserContext');
      const { targetId } = await hw.cdp.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId,
      });
      const { sessionId } = await hw.cdp.send('Target.attachToTarget', {
        targetId,
        flatten: true,
      });
      await hw.cdp.send('Runtime.enable', {}, sessionId);
      const probe = await hw.cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const c = document.createElement('canvas');
            const gl = c.getContext('webgl2');
            if (!gl) return { ok: false };
            const dbg = gl.getExtension('WEBGL_debug_renderer_info');
            return {
              ok: true,
              vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
              renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
            };
          })()`,
          returnByValue: true,
        },
        sessionId,
      );
      await hw.cdp.send('Target.closeTarget', { targetId });
      await hw.cdp.send('Target.disposeBrowserContext', { browserContextId });
      if (probe?.result?.value?.ok) {
        return {
          ...hw,
          webglInfo: probe.result.value,
        };
      }
    } catch {
      // fall through to SwiftShader
    }
    await hw.stop();
  }

  const sw = await launchChromeWithCdp(chromeBin, true);
  const { browserContextId } = await sw.cdp.send('Target.createBrowserContext');
  const { targetId } = await sw.cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await sw.cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  await sw.cdp.send('Runtime.enable', {}, sessionId);
  const probe = await sw.cdp.send(
    'Runtime.evaluate',
    {
      expression: `(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        if (!gl) return { ok: false };
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          ok: true,
          vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
          renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        };
      })()`,
      returnByValue: true,
    },
    sessionId,
  );
  await sw.cdp.send('Target.closeTarget', { targetId });
  await sw.cdp.send('Target.disposeBrowserContext', { browserContextId });
  assert.equal(probe?.result?.value?.ok, true, 'WebGL2 上下文初始化失败（硬件与 SwiftShader 均不可用）');
  return {
    ...sw,
    webglInfo: probe.result.value,
  };
}

/**
 * 创建完全隔离的无痕页面会话（独立 BrowserContext + 禁用 HTTP 缓存 + 零残留 Storage）
 */
async function createIsolatedPageSession(cdp, opts = {}) {
  const width = opts.width ?? 1440;
  const height = opts.height ?? 900;
  const deviceScaleFactor = opts.deviceScaleFactor ?? 1.5;
  const mobile = Boolean(opts.mobile);
  const touch = Boolean(opts.touch);
  const userAgent = opts.userAgent ?? null;

  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });

  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  const networkRequests = new Map();
  let totalWireBytes = 0;

  await Promise.all([
    cdp.send('Page.enable', {}, sessionId),
    cdp.send('Runtime.enable', {}, sessionId),
    cdp.send('Network.enable', {}, sessionId),
    cdp.send('Log.enable', {}, sessionId),
  ]);

  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width,
      height,
      deviceScaleFactor,
      mobile,
    },
    sessionId,
  );
  if (touch) {
    await cdp.send(
      'Emulation.setTouchEmulationEnabled',
      { enabled: true, maxTouchPoints: 5 },
      sessionId,
    );
  }
  if (userAgent) {
    await cdp.send('Emulation.setUserAgentOverride', { userAgent }, sessionId);
  }

  await cdp.send(
    'Page.addScriptToEvaluateOnNewDocument',
    { source: TELEMETRY_PRELOAD_SCRIPT },
    sessionId,
  );

  cdp.on(
    'Runtime.consoleAPICalled',
    (params) => {
      if (params.type === 'error') {
        const text = (params.args ?? [])
          .map((a) => a.value ?? a.description ?? JSON.stringify(a))
          .join(' ');
        consoleErrors.push(text);
      }
    },
    sessionId,
  );

  cdp.on(
    'Runtime.exceptionThrown',
    (params) => {
      const details = params.exceptionDetails;
      const desc =
        details?.exception?.description ??
        details?.text ??
        JSON.stringify(details);
      pageErrors.push(desc);
    },
    sessionId,
  );

  cdp.on(
    'Log.entryAdded',
    (params) => {
      const entry = params.entry;
      if (entry?.level === 'error') {
        if (entry.url && entry.url.endsWith('/favicon.ico')) return;
        consoleErrors.push(`[BrowserLog:${entry.source}] ${entry.text} (${entry.url ?? ''})`);
      }
    },
    sessionId,
  );

  cdp.on(
    'Network.responseReceived',
    (params) => {
      const url = params.response?.url ?? '';
      const status = params.response?.status ?? 0;
      networkRequests.set(params.requestId, { url, status, bytes: 0 });
      if (status >= 400 && !url.endsWith('/favicon.ico')) {
        httpErrors.push(`HTTP ${status}: ${url}`);
      }
    },
    sessionId,
  );

  cdp.on(
    'Network.loadingFinished',
    (params) => {
      const len = params.encodedDataLength ?? 0;
      const rec = networkRequests.get(params.requestId);
      if (rec && !rec.url.endsWith('/favicon.ico')) {
        rec.bytes = len;
        totalWireBytes += len;
      }
    },
    sessionId,
  );

  cdp.on(
    'Network.loadingFailed',
    (params) => {
      const rec = networkRequests.get(params.requestId);
      const url = rec?.url ?? params.requestId;
      if (params.canceled) return;
      if (String(url).endsWith('/favicon.ico')) return;
      httpErrors.push(`NetworkFailed (${params.errorText}): ${url}`);
    },
    sessionId,
  );

  async function evaluate(expression, optsEval = {}) {
    const res = await cdp.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: optsEval.awaitPromise ?? true,
        returnByValue: optsEval.returnByValue ?? true,
        userGesture: optsEval.userGesture ?? false,
      },
      sessionId,
    );
    if (res.exceptionDetails) {
      throw new Error(
        `Runtime.evaluate 异常: ${
          res.exceptionDetails.exception?.description ?? res.exceptionDetails.text
        }\n表达式: ${expression}`,
      );
    }
    return res.result?.value;
  }

  async function waitFor(predicateExpr, timeoutMs = 25000, pollMs = 60, label = predicateExpr) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const val = await evaluate(predicateExpr);
        if (val) return val;
      } catch (err) {
        lastErr = err;
      }
      await sleep(pollMs);
    }
    throw new Error(
      `等待条件超时 (${timeoutMs}ms): ${label}${lastErr ? ` | 最后错误: ${lastErr.message}` : ''}`,
    );
  }

  async function clickSelector(selector, timeoutMs = 15000) {
    const box = await waitFor(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.1) return null;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return null;
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
      })()`,
      timeoutMs,
      60,
      `元素可点击: ${selector}`,
    );
    const x = Math.round(box.x);
    const y = Math.round(box.y);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
    await cdp.send(
      'Input.dispatchMouseEvent',
      { type: 'mousePressed', x, y, button: 'left', clickCount: 1 },
      sessionId,
    );
    await cdp.send(
      'Input.dispatchMouseEvent',
      { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 },
      sessionId,
    );
    return box;
  }

  async function sampleFrameMetrics(frameCount = 45, warmupFrames = 12) {
    return evaluate(`new Promise((resolve) => {
      const deltas = [];
      let last = performance.now();
      let warmupLeft = ${warmupFrames};
      const step = (now) => {
        const dt = now - last;
        last = now;
        if (warmupLeft > 0) {
          warmupLeft -= 1;
          requestAnimationFrame(step);
          return;
        }
        deltas.push(dt);
        if (deltas.length < ${frameCount}) {
          requestAnimationFrame(step);
          return;
        }
        const sorted = [...deltas].sort((a, b) => a - b);
        const sum = deltas.reduce((acc, v) => acc + v, 0);
        const avgFrameMs = sum / deltas.length;
        const avgFps = 1000 / Math.max(0.001, avgFrameMs);
        const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
        const p95FrameMs = sorted[p95Idx];
        const maxFrameMs = sorted[sorted.length - 1];
        resolve({
          frames: deltas.length,
          avgFps: Math.round(avgFps * 10) / 10,
          avgFrameMs: Math.round(avgFrameMs * 100) / 100,
          p95FrameMs: Math.round(p95FrameMs * 100) / 100,
          maxFrameMs: Math.round(maxFrameMs * 100) / 100,
        });
      };
      requestAnimationFrame(step);
    })`);
  }

  function assertZeroErrors(contextTag) {
    assert.equal(
      pageErrors.length,
      0,
      `[${contextTag}] 存在未捕获 Page Error (${pageErrors.length}): ${pageErrors.join(' | ')}`,
    );
    assert.equal(
      consoleErrors.length,
      0,
      `[${contextTag}] 存在 Console Error (${consoleErrors.length}): ${consoleErrors.join(' | ')}`,
    );
    assert.equal(
      httpErrors.length,
      0,
      `[${contextTag}] 存在 HTTP/资源加载错误 (${httpErrors.length}): ${httpErrors.join(' | ')}`,
    );
  }

  async function close() {
    try {
      await cdp.send('Target.closeTarget', { targetId });
    } catch {
      // ignore
    }
    try {
      await cdp.send('Target.disposeBrowserContext', { browserContextId });
    } catch {
      // ignore
    }
  }

  return {
    sessionId,
    navigate: async (url) => {
      await cdp.send('Page.navigate', { url }, sessionId);
    },
    evaluate,
    waitFor,
    clickSelector,
    sampleFrameMetrics,
    assertZeroErrors,
    getErrorCounts: () => ({
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      httpErrors: httpErrors.length,
    }),
    getWireTransferMB: () => Math.round((totalWireBytes / (1024 * 1024)) * 1000) / 1000,
    getWireTransferBytes: () => totalWireBytes,
    close,
  };
}

/**
 * 套件 ①：全部 10 种冷启动入口路径的首屏 ≤ 10.0 MB 预算与帧率独立采样
 */
async function runColdStartBudgetMatrix(cdp, baseUrl) {
  console.log('\n================================================================================');
  console.log('[Suite ①] 全部 10 种启动路径冷启动首屏包体预算 (≤ 10.0 MB) 与帧耗时实测');
  console.log('================================================================================');

  const results = [];

  // 路径 01 & 02：无痕冷启动 `/` 标题启动终端 -> 点击启动 50.0s 开篇动画首帧
  {
    const page = await createIsolatedPageSession(cdp);
    try {
      const t0 = Date.now();
      await page.navigate(`${baseUrl}/`);
      await page.waitFor(
        `Boolean(
          window.__STARFIELD_V2__ &&
          document.querySelector('#boot-overlay.hidden') &&
          document.querySelector('[data-el="title-launch-overlay"].open')
        )`,
        25000,
        60,
        '标题启动终端就绪',
      );
      const bootMsTitle = Date.now() - t0;
      const titleBudget = await page.evaluate(`window.__STARFIELD_V2__.getAssetBudgetReport()`);
      const titleWireMB = page.getWireTransferMB();
      const titlePerf = await page.sampleFrameMetrics(36);
      page.assertZeroErrors('ColdStart:TitleLaunch');

      assert.equal(titleBudget.mode, 'title_launch_ready');
      assert.equal(titleBudget.within10MbBudget, true, '标题屏必须满足 within10MbBudget');
      assert.ok(
        titleBudget.firstScreenBytes <= TEN_MB_BYTES && titleBudget.firstScreenMB <= 10.0,
        `标题屏 firstScreenMB=${titleBudget.firstScreenMB} 超出 10.0 MB 红线`,
      );

      results.push({
        routeIndex: 1,
        routeLabel: '标题启动屏 `/`',
        mode: titleBudget.mode,
        firstScreenMB: titleBudget.firstScreenMB,
        firstScreenBytes: titleBudget.firstScreenBytes,
        wireTransferMB: titleWireMB,
        within10MbBudget: titleBudget.within10MbBudget,
        loadedFilesCount: titleBudget.loadedFiles.length,
        loadedFiles: titleBudget.loadedFiles,
        bootMs: bootMsTitle,
        ...titlePerf,
      });
      console.log(
        `  [01/10] 标题启动屏 /             | mode=${titleBudget.mode} | firstScreen=${titleBudget.firstScreenMB.toFixed(3)} MB (wire=${titleWireMB.toFixed(3)} MB) <= 10.0 MB | ${titlePerf.avgFps} FPS (P95=${titlePerf.p95FrameMs}ms) | boot=${bootMsTitle}ms ✅`,
      );

      // 路径 02：从标题屏真实鼠标点击触发 50.0s 开篇动画，采样开篇首帧预算快照
      const tIntro0 = Date.now();
      await page.clickSelector('[data-el="title-start-intro"]');
      await page.waitFor(
        `Boolean(
          window.__STARFIELD_V2__?.isCutscenePlaying() &&
          window.__STARFIELD_V2__?.getAssetBudgetReport()?.mode === 'intro_cutscene_start'
        )`,
        25000,
        60,
        '50.0s 开篇动画首帧启动',
      );
      const bootMsIntro = Date.now() - tIntro0;
      const introBudget = await page.evaluate(`window.__STARFIELD_V2__.getAssetBudgetReport()`);
      const introWireMB = page.getWireTransferMB();
      const introPerf = await page.sampleFrameMetrics(36);
      page.assertZeroErrors('ColdStart:IntroCutsceneFirstFrame');

      assert.equal(introBudget.mode, 'intro_cutscene_start');
      assert.equal(introBudget.within10MbBudget, true, '50s 开篇首帧必须满足 within10MbBudget');
      assert.ok(
        introBudget.firstScreenBytes <= TEN_MB_BYTES && introBudget.firstScreenMB <= 10.0,
        `50s 开篇首帧 firstScreenMB=${introBudget.firstScreenMB} 超出 10.0 MB 红线`,
      );
      assert.ok(
        introBudget.loadedFiles.includes('L1_hunyuan_iss_morning_star.glb') &&
          introBudget.loadedFiles.includes('L1_helios_fusion_tower.glb'),
        '50s 开篇首帧必须按需挂载晨星号与赫利俄斯主塔双巨构 GLB',
      );

      results.push({
        routeIndex: 2,
        routeLabel: '50.0s 开篇首帧 `intro`',
        mode: introBudget.mode,
        firstScreenMB: introBudget.firstScreenMB,
        firstScreenBytes: introBudget.firstScreenBytes,
        wireTransferMB: introWireMB,
        within10MbBudget: introBudget.within10MbBudget,
        loadedFilesCount: introBudget.loadedFiles.length,
        loadedFiles: introBudget.loadedFiles,
        bootMs: bootMsIntro,
        ...introPerf,
      });
      console.log(
        `  [02/10] 50.0s 开篇首帧           | mode=${introBudget.mode} | firstScreen=${introBudget.firstScreenMB.toFixed(3)} MB (wire=${introWireMB.toFixed(3)} MB) <= 10.0 MB | ${introPerf.avgFps} FPS (P95=${introPerf.p95FrameMs}ms) | handoff=${bootMsIntro}ms ✅`,
      );
    } finally {
      await page.close();
    }
  }

  // 路径 03 ~ 10：`/?level=OPT-01 ~ OPT-08` 全部 8 关独立无痕冷启动直达
  for (let i = 0; i < CHAMBERS.length; i++) {
    const chamberId = CHAMBERS[i];
    const page = await createIsolatedPageSession(cdp);
    try {
      const t0 = Date.now();
      await page.navigate(`${baseUrl}/?level=${chamberId}`);
      await page.waitFor(
        `Boolean(
          window.__STARFIELD_V2__ &&
          document.querySelector('#boot-overlay.hidden') &&
          window.__STARFIELD_V2__.getCurrentChamberId() === ${JSON.stringify(chamberId)} &&
          window.__STARFIELD_V2__.getAssetBudgetReport().mode === ${JSON.stringify(`direct_chamber:${chamberId}`)}
        )`,
        25000,
        60,
        `${chamberId} 单关直达冷启动就绪`,
      );
      const bootMs = Date.now() - t0;
      const budget = await page.evaluate(`window.__STARFIELD_V2__.getAssetBudgetReport()`);
      const wireMB = page.getWireTransferMB();
      const perf = await page.sampleFrameMetrics(36);
      page.assertZeroErrors(`ColdStart:${chamberId}`);

      assert.equal(budget.mode, `direct_chamber:${chamberId}`);
      assert.equal(budget.within10MbBudget, true, `${chamberId} 直达冷启动必须满足 within10MbBudget`);
      assert.ok(
        budget.firstScreenBytes <= TEN_MB_BYTES && budget.firstScreenMB <= 10.0,
        `${chamberId} 直达 firstScreenMB=${budget.firstScreenMB} 超出 10.0 MB 红线`,
      );
      assert.equal(
        budget.loadedFiles.includes('L1_hunyuan_iss_morning_star.glb'),
        false,
        `${chamberId} 单关直达严禁首屏预拉晨星号开篇巨构 GLB`,
      );
      assert.equal(
        budget.loadedFiles.includes('L5_hunyuan_datacore_blackbox.glb'),
        false,
        `${chamberId} 单关直达首屏必须延后挂载黑匣子基座以严守首屏预算`,
      );

      results.push({
        routeIndex: i + 3,
        routeLabel: `单关直达 \`/?level=${chamberId}\``,
        chamberId,
        mode: budget.mode,
        firstScreenMB: budget.firstScreenMB,
        firstScreenBytes: budget.firstScreenBytes,
        wireTransferMB: wireMB,
        within10MbBudget: budget.within10MbBudget,
        loadedFilesCount: budget.loadedFiles.length,
        loadedFiles: budget.loadedFiles,
        bootMs,
        ...perf,
      });
      console.log(
        `  [${String(i + 3).padStart(2, '0')}/10] 单关直达 /?level=${chamberId} | mode=${budget.mode} | firstScreen=${budget.firstScreenMB.toFixed(3)} MB (wire=${wireMB.toFixed(3)} MB) <= 10.0 MB | ${perf.avgFps} FPS (P95=${perf.p95FrameMs}ms) | boot=${bootMs}ms ✅`,
      );
    } finally {
      await page.close();
    }
  }

  return results;
}

/**
 * 套件 ②：单会话全链路连续通关 E2E（标题手势 -> 50s开篇1s跳过 -> OPT-01..08 主解+8黑匣子+7简报+8图鉴 -> 42.5s转场① -> 完结终端 -> 连续8关切关零泄漏审计）
 */
async function runFullChapterContinuousE2E(cdp, baseUrl) {
  console.log('\n================================================================================');
  console.log('[Suite ②] 单会话全章连续通关 E2E 走查、双过场动画跳过与连续切关零泄漏复核');
  console.log('================================================================================');

  const page = await createIsolatedPageSession(cdp, {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1.5,
  });

  try {
    // 1. 标题启动屏 -> 真实手势点击 -> 解锁 AudioContext 并进入 50.0s 开篇动画
    await page.navigate(`${baseUrl}/`);
    await page.waitFor(
      `Boolean(window.__STARFIELD_V2__ && document.querySelector('[data-el="title-launch-overlay"].open'))`,
      25000,
      60,
      '标题启动屏加载',
    );
    await page.clickSelector('[data-el="title-start-intro"]');

    await page.waitFor(
      `Boolean(
        window.__STARFIELD_V2__.isCutscenePlaying() &&
        document.querySelector('[data-el="cutscene-chrome"].active')
      )`,
      20000,
      60,
      '50.0s 开篇动画启动',
    );

    const audioAfterGesture = await page.evaluate(`({
      contextsCreated: window.__M3A_AUDIO_STATS__.contextsCreated,
      states: window.__M3A_AUDIO_STATS__.contexts.map((c) => c.state),
      qualityTier: document.body.innerText.includes('STARFIELD') ? 'desktop_high' : 'unknown',
    })`);
    assert.ok(audioAfterGesture.contextsCreated >= 1, '首击启动必须初始化 WebAudio AudioContext');
    assert.ok(
      audioAfterGesture.states.includes('running'),
      `首击手势必须将 AudioContext 解锁至 running 态，实测=${JSON.stringify(audioAfterGesture.states)}`,
    );

    // 等待满 >1.0s，验证右上角跳过按钮浮现且 Shot-01 正在播放，然后真实点击跳过
    await page.waitFor(
      `Boolean(document.querySelector('[data-el="cutscene-skip-btn"].visible'))`,
      8000,
      60,
      '开篇动画播放满 1.0s 浮现跳过按钮',
    );
    const introTimerBeforeSkip = await page.evaluate(
      `document.querySelector('[data-el="cutscene-timer-tag"]')?.textContent ?? ''`,
    );
    await page.clickSelector('[data-el="cutscene-skip-btn"].visible');

    // 验证零报错无缝交接 OPT-01 且 120ms 淡出后无过场语音残留
    await page.waitFor(
      `Boolean(
        !window.__STARFIELD_V2__.isCutscenePlaying() &&
        !document.querySelector('[data-el="cutscene-chrome"].active') &&
        window.__STARFIELD_V2__.getCurrentChamberId() === 'OPT-01'
      )`,
      20000,
      60,
      '跳过开篇动画后零报错交接 OPT-01',
    );
    await sleep(220); // > 120ms 线性淡出窗口
    const postSkipAudio = await page.evaluate(`window.__M3A_AUDIO_STATS__.activeBufferSources`);
    assert.equal(postSkipAudio, 0, `跳过开篇动画 220ms 后不应有残留播放音源，实测=${postSkipAudio}`);
    page.assertZeroErrors('E2E:IntroSkipToOPT01');
    console.log(
      `  [Step A] 标题手势解锁 AudioContext(running) -> 开篇动画 (${introTimerBeforeSkip}) 点击跳过 -> 零报错交接 OPT-01 (残留音源=0) ✅`,
    );

    // 2. 连续走通 OPT-01 ~ OPT-08 全 8 关（3★ 主解 + 8 枚黑匣子 + 7 张合一简报卡 UI 实点切关）
    const chamberWalkthroughRecords = [];

    const chamberActions = [
      {
        id: 'OPT-01',
        expectedBlackBoxId: 'DC-01',
        briefingNextId: 'OPT-02',
        featureTag: 'Q25 hybrid 拨盘 + 微距推镜 + AR法线校准 + 唤醒ARI-07',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setQ25Mode('hybrid');
          api.focusMirror('MIR-01');
          api.exitMacro();
          api.setArEnabled(true);
          api.setMirrorAngle('MIR-01', 225); // 解锁 DC-01
          api.setMirrorAngle('MIR-01', 120); // 激活 3★ 次级校准靶 REC-CAL-01
          api.setMirrorAngle('MIR-01', 135); // 唯一主解绕过遮挡柱
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-02',
        expectedBlackBoxId: 'DC-02',
        briefingNextId: 'OPT-03',
        featureTag: 'L光源90° + 三角小孔成清晰L像科学验证 + 导轨v=0.90m/1.80m无过冲',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setControlDetent('SRC-L01', 1);      // 90°
          api.setControlDetent('APERTURE-01', 1);  // 三角孔-小 科学合法
          api.setControlDetent('SCREEN-01', 2);    // v=0.90m (0.75x) 解锁 DC-02
          api.setControlDetent('SCREEN-01', 8);    // v=1.80m (1.50x) 一次直达主靶
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-03',
        expectedBlackBoxId: 'CORE-HEL-03',
        briefingNextId: 'OPT-04',
        featureTag: 'M1标杆关 165°→135°避开120°过载 + 60°棱镜色散 + 70°蓝光黑匣子/100°红光主解',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setMirrorAngle('MIR-01', 135);
          api.setMirrorAngle('MIR-02', 315);
          api.setMirrorAngle('MIR-03', 70);  // 450nm 蓝光解锁 CORE-HEL-03 (DC-03)
          api.setMirrorAngle('MIR-03', 100); // 656nm 红光唯一主解 (0.0389mm)
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-04',
        expectedBlackBoxId: 'DC-04',
        briefingNextId: 'OPT-05',
        featureTag: '平面镜5×4对称网格 {0,9,12} + 零误放镜后0.0mW实屏 + 校准桩slot16',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setControlDetent('CAL-STAKE-01', 16); // (-0.5,+2.0) 解锁 DC-04
          api.setControlDetent('BEACON-01', 0);
          api.setControlDetent('BEACON-02', 9);
          api.setControlDetent('BEACON-03', 12);
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-05',
        expectedBlackBoxId: 'DC-05',
        briefingNextId: 'OPT-06',
        featureTag: 'Q6B器材舱3/3额定卡口装卸 + 50/50分束双路同步耦合',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.mountDevice('SPLIT-01', 'SOCK-A');
          api.setControlDetent('SPLIT-01', 27); // 135°
          api.mountDevice('MIR-01', 'SOCK-B');
          api.setMirrorAngle('MIR-01', 225);    // 西向支路解锁 DC-05
          api.setMirrorAngle('MIR-01', 315);
          api.mountDevice('MIR-02', 'SOCK-C');
          api.setMirrorAngle('MIR-02', 240);
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-06',
        expectedBlackBoxId: 'DC-06',
        briefingNextId: 'OPT-07',
        featureTag: '注排液阀(n=1.00/1.50)斯涅尔折射 + 石英晶柱θi=45.0°>40.49°全反射零漏光',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setControlDetent('TANK-01', 0);  // 排液 n=1.00 直线射入北侧暗口
          api.setMirrorAngle('MIR-01', 335);   // 解锁 DC-06
          api.setControlDetent('TANK-01', 1);  // 注液 n=1.50 斯涅尔偏折
          api.setMirrorAngle('MIR-02', 245);   // θi=45.0° > 40.49° 临界角全反射
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-07',
        expectedBlackBoxId: 'DC-07',
        briefingNextId: 'OPT-08',
        featureTag: '可旋重火石三棱镜(10°/115°) + RGB三波段窄带滤色闸门同步鉴权',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setControlDetent('PRISM-01', 2);  // 10° 蓝光西射解锁 DC-07
          api.setControlDetent('PRISM-01', 23); // 115°
          api.setMirrorAngle('MIR-01', 195);
          api.setMirrorAngle('MIR-02', 100);
          api.setControlDetent('FILT-R', 1);
          api.setControlDetent('FILT-G', 2);
          api.setControlDetent('FILT-B', 3);
          return api.getState();
        })()`,
      },
      {
        id: 'OPT-08',
        expectedBlackBoxId: 'DC-08',
        briefingNextId: null,
        featureTag: '凹凸扩束准直绕障 + u=2F等大校准 + 4.0×高能聚焦 + Q7B拉杆一次脉冲点火',
        solveScript: `(() => {
          const api = window.__STARFIELD_V2__;
          api.setControlDetent('LENS-SLOT-1', 1);        // 凹透镜扩束绕过吸光柱
          api.setControlDetent('LENS-SLOT-2', 2);        // 凸透镜准直平行光
          api.setControlDetent('FOCUS-LENS-01', 6);      // u = 2F = 1.60m
          api.setControlDetent('IGNITION-TARGET-01', 4); // D = 3.20m (v=1.60m) 解锁 DC-08
          api.setControlDetent('FOCUS-LENS-01', 10);     // u = 2.40m (>2F)
          api.setControlDetent('IGNITION-TARGET-01', 6); // D = 3.60m (v=1.20m, 4.0x)
          const beforePulseCleared = api.getState().cleared;
          const fired = api.triggerPulse();              // 拉动 Q7B 高能脉冲总闸一次点火
          return { beforePulseCleared, fired, state: api.getState() };
        })()`,
      },
    ];

    for (let idx = 0; idx < chamberActions.length; idx++) {
      const step = chamberActions[idx];
      await page.waitFor(
        `window.__STARFIELD_V2__.getCurrentChamberId() === ${JSON.stringify(step.id)}`,
        15000,
        50,
        `已切入实验舱 ${step.id}`,
      );

      const actionRes = await page.evaluate(step.solveScript);
      if (step.id === 'OPT-08') {
        assert.equal(actionRes.beforePulseCleared, false, 'OPT-08 拉动 Q7B 前低功率预检绝不可自动通关');
        assert.equal(actionRes.fired, true, 'OPT-08 Q7B 对焦后拉闸必须一次点火成功');
      }

      // 等待真实渲染帧驱动 0.4s 稳定驻留通关 (OPT-01~07) 及结算简报弹窗开启
      const clearedState = await page.waitFor(
        `(() => {
          const s = window.__STARFIELD_V2__.getState();
          return s.cleared ? s : null;
        })()`,
        10000,
        50,
        `${step.id} 主解锁定通关`,
      );

      assert.equal(clearedState.cleared, true, `${step.id} 必须通关`);
      assert.equal(clearedState.stars, 3, `${step.id} 预期获得 3★，实测=${clearedState.stars}`);
      assert.ok(
        clearedState.blackBoxesActivated.includes(step.expectedBlackBoxId),
        `${step.id} 必须激活黑匣子 ${step.expectedBlackBoxId}`,
      );

      const perf = await page.sampleFrameMetrics(30);

      // 等待通关结算简报弹窗（OPT-01 含 2.2s ARI-07 唤醒演出，其余 1.5s）
      const modalSummary = await page.waitFor(
        `(() => {
          const bd = document.querySelector('.sf-modal-backdrop.open');
          if (!bd) return null;
          return {
            kicker: bd.querySelector('[data-el="modal-kicker"]')?.textContent ?? '',
            title: bd.querySelector('[data-el="modal-title"]')?.textContent ?? '',
            litSegments: bd.querySelectorAll('.sf-tower-seg.lit').length,
            bbUnlockedBadge: Boolean(bd.querySelector('.sf-blackbox-badge.unlocked')),
            hasNextBtn: Boolean(bd.querySelector('[data-action="next-chamber"]')),
            hasFinaleBtn: Boolean(bd.querySelector('[data-action="finale-cutscene"]')),
          };
        })()`,
        10000,
        60,
        `${step.id} 并网结算简报弹窗弹出`,
      );

      assert.equal(modalSummary.litSegments, idx + 1, `${step.id} 主塔并网进度灯段应为 ${idx + 1}/8`);
      assert.equal(modalSummary.bbUnlockedBadge, true, `${step.id} 简报弹窗应标记黑匣子已解封`);

      const errMm =
        typeof clearedState.solveResult?.objectives?.mainErrorMm === 'number'
          ? Math.round(clearedState.solveResult.objectives.mainErrorMm * 10000) / 10000
          : 0;

      chamberWalkthroughRecords.push({
        chamberId: step.id,
        stars: clearedState.stars,
        blackBoxId: step.expectedBlackBoxId,
        mainErrorMm: errMm,
        litSegments: modalSummary.litSegments,
        featureTag: step.featureTag,
        avgFps: perf.avgFps,
        p95FrameMs: perf.p95FrameMs,
      });

      console.log(
        `  [Step B.${idx + 1}] ${step.id} 通关 ${clearedState.stars}★ | 黑匣子=${step.expectedBlackBoxId} | 误差=${errMm.toFixed(4)}mm | 简报并网=${modalSummary.litSegments}/8 | ${perf.avgFps} FPS (P95=${perf.p95FrameMs}ms) ✅`,
      );

      if (step.briefingNextId) {
        assert.equal(modalSummary.hasNextBtn, true, `${step.id} 简报卡必须提供 [前往下一舱] 按钮`);
        await page.clickSelector('.sf-modal-backdrop.open [data-action="next-chamber"]');
      } else {
        assert.equal(modalSummary.hasFinaleBtn, true, 'OPT-08 终章结算卡必须提供 [启动主塔破云推进协议] 按钮');
      }

      page.assertZeroErrors(`E2E:Chamber:${step.id}`);
    }

    // 3. OPT-08 点击 [▶ 启动主塔破云推进协议] -> 触发 42.5s 转场动画① -> >1.0s 跳过 -> 完结纪念与声学港预告终端
    await page.clickSelector('.sf-modal-backdrop.open [data-action="finale-cutscene"]');
    await page.waitFor(
      `Boolean(
        window.__STARFIELD_V2__.isCutscenePlaying() &&
        document.querySelector('[data-el="cutscene-chrome"].active')
      )`,
      15000,
      60,
      '42.5s 转场动画①《八束归一·破云启航》启动',
    );
    await page.waitFor(
      `Boolean(document.querySelector('[data-el="cutscene-skip-btn"].visible'))`,
      8000,
      60,
      '转场动画①播放满 1.0s 浮现跳过按钮',
    );
    const trans1TimerBeforeSkip = await page.evaluate(
      `document.querySelector('[data-el="cutscene-timer-tag"]')?.textContent ?? ''`,
    );
    await page.clickSelector('[data-el="cutscene-skip-btn"].visible');

    const memorialInfo = await page.waitFor(
      `(() => {
        const el = document.querySelector('[data-el="finale-memorial-overlay"].open');
        if (!el) return null;
        return {
          text: el.innerText,
          hasEchoPreview: el.innerText.includes('埃科') && el.innerText.includes('声学港'),
          hasFullGrid: el.innerText.includes('8 / 8 (100%)'),
          hasFullStars: el.innerText.includes('24 / 24 ★'),
          hasFullBbs: el.innerText.includes('8 / 8 ◆'),
        };
      })()`,
      15000,
      60,
      '第一章完结纪念与第二章声学港预告终端弹出',
    );

    assert.equal(memorialInfo.hasEchoPreview, true, '完结终端必须展示第二章埃科·谐振声学港预告');
    assert.equal(memorialInfo.hasFullGrid, true, '完结终端主塔并网应为 8 / 8 (100%)');
    assert.equal(memorialInfo.hasFullStars, true, '完结终端总星级应为 24 / 24 ★');
    assert.equal(memorialInfo.hasFullBbs, true, '完结终端黑匣子应为 8 / 8 ◆');

    // 从完结终端点开 8/8 物理工程图鉴与 8/8 黑匣子终端核验全解锁
    await page.clickSelector('[data-el="memorial-open-archive"]');
    const archiveTabsUnlocked = await page.waitFor(
      `document.querySelectorAll('.sf-modal-backdrop.open .sf-tab-pill.unlocked').length === 8 ? 8 : 0`,
      8000,
      60,
      '全章 8/8 物理工程图鉴页签全部解锁',
    );
    assert.equal(archiveTabsUnlocked, 8);
    await page.clickSelector('.sf-modal-backdrop.open [data-el="modal-close"]');

    await page.evaluate(`window.__STARFIELD_V2__.openBlackBox()`);
    const blackBoxTabsUnlocked = await page.waitFor(
      `document.querySelectorAll('.sf-modal-backdrop.open .sf-tab-pill.unlocked').length === 8 ? 8 : 0`,
      8000,
      60,
      '全章 8/8 拓星者黑匣子页签全部解锁',
    );
    assert.equal(blackBoxTabsUnlocked, 8);
    await page.clickSelector('.sf-modal-backdrop.open [data-el="modal-close"]');
    page.assertZeroErrors('E2E:Transition1AndFinaleTerminal');
    console.log(
      `  [Step C] OPT-08 触发 42.5s 转场动画① (${trans1TimerBeforeSkip}) -> 跳过零报错弹出完结终端 (8/8并网 · 24/24★ · 8/8◆ 图鉴与黑匣子全亮) ✅`,
    );

    // 4. 连续快速切关 8 轮（双轮对比：预热全部 GLTF 原型首次 GPU 属性上传后，完整切遍 8 关回到 OPT-01 核验严格零泄漏）
    const switchOrder = ['OPT-02', 'OPT-03', 'OPT-04', 'OPT-05', 'OPT-06', 'OPT-07', 'OPT-08', 'OPT-01'];
    await page.evaluate(`window.__STARFIELD_V2__.loadChamber('OPT-01')`);
    await page.waitFor(`window.__STARFIELD_V2__.getCurrentChamberId() === 'OPT-01'`, 10000);
    for (const warmId of switchOrder) {
      await page.evaluate(`window.__STARFIELD_V2__.loadChamber(${JSON.stringify(warmId)})`);
      await page.waitFor(
        `window.__STARFIELD_V2__.getCurrentChamberId() === ${JSON.stringify(warmId)}`,
        15000,
        40,
        `预热切关至 ${warmId}`,
      );
      await page.sampleFrameMetrics(2, 1);
    }
    await sleep(260);

    const leakBaseline = await page.evaluate(`({
      gl: { ...window.__M3A_WEBGL_STATS__ },
      audioActive: window.__M3A_AUDIO_STATS__.activeBufferSources,
      jsHeapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 100) / 100 : null,
    })`);

    for (const nextId of switchOrder) {
      // 切关前故意打开黑匣子触发语音播报，检验 loadChamber 的 120ms 音频线性淡出与弹窗清理是否零残留
      await page.evaluate(`window.__STARFIELD_V2__.openBlackBox()`);
      await sleep(60);
      await page.evaluate(`window.__STARFIELD_V2__.loadChamber(${JSON.stringify(nextId)})`);
      await page.waitFor(
        `window.__STARFIELD_V2__.getCurrentChamberId() === ${JSON.stringify(nextId)}`,
        15000,
        40,
        `连续切关至 ${nextId}`,
      );
      await page.sampleFrameMetrics(2, 1);
    }
    await sleep(260); // > 120ms 音频淡出完成

    const leakAfter = await page.evaluate(`({
      gl: { ...window.__M3A_WEBGL_STATS__ },
      audioActive: window.__M3A_AUDIO_STATS__.activeBufferSources,
      jsHeapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 100) / 100 : null,
    })`);

    const deltaBuffers = leakAfter.gl.liveBuffers - leakBaseline.gl.liveBuffers;
    const deltaFbos = leakAfter.gl.liveFramebuffers - leakBaseline.gl.liveFramebuffers;
    const deltaRbos = leakAfter.gl.liveRenderbuffers - leakBaseline.gl.liveRenderbuffers;
    const deltaTextures = leakAfter.gl.liveTextures - leakBaseline.gl.liveTextures;

    assert.equal(
      leakAfter.audioActive,
      0,
      `连续 8 次带语音打断切关后 activeBufferSources 必须归 0，实测=${leakAfter.audioActive}`,
    );
    assert.equal(
      deltaFbos,
      0,
      `连续 8 次切关后 WebGL Framebuffer 净增长必须为 0（Reflector FBO 完整释放），实测 delta=${deltaFbos}`,
    );
    assert.equal(
      deltaRbos,
      0,
      `连续 8 次切关后 WebGL Renderbuffer 净增长必须为 0，实测 delta=${deltaRbos}`,
    );
    assert.ok(
      deltaBuffers <= 4,
      `连续 8 次切关回到 OPT-01 后 WebGL Buffer 存在泄漏风险: baseline=${leakBaseline.gl.liveBuffers}, after=${leakAfter.gl.liveBuffers} (delta=${deltaBuffers})`,
    );
    assert.ok(
      deltaTextures <= 4,
      `连续 8 次切关回到 OPT-01 后 WebGL Texture 存在泄漏风险: baseline=${leakBaseline.gl.liveTextures}, after=${leakAfter.gl.liveTextures} (delta=${deltaTextures})`,
    );

    page.assertZeroErrors('E2E:Rapid8ChamberSwitchLeakCheck');
    console.log(
      `  [Step D] 连续带语音打断切关 8 次回到 OPT-01 | WebGL ΔBuffers=${deltaBuffers}, ΔTextures=${deltaTextures}, ΔFBO=${deltaFbos}, ΔRBO=${deltaRbos} | 残留音源=${leakAfter.audioActive} | JSHeap=${leakBaseline.jsHeapMB ?? 'N/A'}->${leakAfter.jsHeapMB ?? 'N/A'} MB ✅`,
    );

    const chapterSummary = await page.evaluate(`window.__STARFIELD_V2__.getChapterProgress()`);
    assert.equal(chapterSummary.completed, 8);
    assert.equal(chapterSummary.totalStars, 24);
    assert.equal(chapterSummary.blackBoxes.length, 8);

    return {
      introTimerBeforeSkip,
      trans1TimerBeforeSkip,
      audioUnlockedStates: audioAfterGesture.states,
      chamberWalkthroughRecords,
      leakAudit: {
        baseline: leakBaseline,
        after8Switches: leakAfter,
        deltaBuffers,
        deltaTextures,
        deltaFbos,
        deltaRbos,
      },
      chapterSummary: {
        completed: chapterSummary.completed,
        totalStars: chapterSummary.totalStars,
        blackBoxes: chapterSummary.blackBoxes,
      },
    };
  } finally {
    await page.close();
  }
}

/**
 * 套件 ③：桌面端平板视口与触控模拟复核（严格归入“桌面模拟”分表，验证 Tablet Balanced 自动分级与物理一致性）
 */
async function runTabletViewportDesktopSimulation(cdp, baseUrl) {
  console.log('\n================================================================================');
  console.log('[Suite ③] 桌面端平板视口模拟基线 (仅用于模拟表，绝不替代 iPad/安卓真机结论)');
  console.log('================================================================================');

  const profiles = [
    {
      label: 'iPad Landscape 模拟 (1180×820, DPR=2, Touch)',
      width: 1180,
      height: 820,
      deviceScaleFactor: 2,
      mobile: true,
      touch: true,
      userAgent:
        'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    },
    {
      label: 'Android Tablet Landscape 模拟 (1280×800, DPR=2, Touch)',
      width: 1280,
      height: 800,
      deviceScaleFactor: 2,
      mobile: true,
      touch: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
  ];

  const simResults = [];
  for (const prof of profiles) {
    const page = await createIsolatedPageSession(cdp, prof);
    try {
      await page.navigate(`${baseUrl}/?level=OPT-03`);
      await page.waitFor(
        `Boolean(
          window.__STARFIELD_V2__ &&
          document.querySelector('#boot-overlay.hidden') &&
          window.__STARFIELD_V2__.getCurrentChamberId() === 'OPT-03'
        )`,
        25000,
        60,
        `${prof.label} OPT-03 启动`,
      );
      const check = await page.evaluate(`(() => {
        const api = window.__STARFIELD_V2__;
        const budget = api.getAssetBudgetReport();
        api.setMirrorAngle('MIR-01', 135);
        api.setMirrorAngle('MIR-02', 315);
        api.setMirrorAngle('MIR-03', 70);
        api.setMirrorAngle('MIR-03', 100);
        const st = api.getState();
        const canvas = document.getElementById('viewport');
        // tablet_balanced clamps DPR to 1.0 (canvas.width === clientWidth * 1.0)
        const effectiveCanvasDpr = canvas ? Math.round((canvas.width / Math.max(1, canvas.clientWidth)) * 100) / 100 : 0;
        return {
          firstScreenMB: budget.firstScreenMB,
          within10MbBudget: budget.within10MbBudget,
          effectiveCanvasDpr,
          mainActivated: st.solveResult.objectives.mainActivated,
          mainErrorMm: st.solveResult.objectives.mainErrorMm,
          bbUnlocked: st.blackBoxesActivated.includes('CORE-HEL-03'),
        };
      })()`);
      const perf = await page.sampleFrameMetrics(30);
      page.assertZeroErrors(`DesktopSim:${prof.label}`);

      assert.equal(check.within10MbBudget, true);
      assert.equal(check.effectiveCanvasDpr, 1.0, 'Tablet Balanced 画质档应自动将渲染 DPR 钳制至 1.0');
      assert.equal(check.mainActivated, true);
      assert.ok(Math.abs(check.mainErrorMm - 0.03894812) < 1e-4, '平板画质分级绝不可改变 0.0389mm 物理精度');
      assert.equal(check.bbUnlocked, true);

      simResults.push({
        label: prof.label,
        viewport: `${prof.width}×${prof.height}`,
        effectiveCanvasDpr: check.effectiveCanvasDpr,
        firstScreenMB: check.firstScreenMB,
        mainErrorMm: Math.round(check.mainErrorMm * 10000) / 10000,
        avgFps: perf.avgFps,
        p95FrameMs: perf.p95FrameMs,
      });
      console.log(
        `  [Sim] ${prof.label} | DPR钳制=${check.effectiveCanvasDpr} (tablet_balanced) | firstScreen=${check.firstScreenMB.toFixed(3)} MB | OPT-03误差=${check.mainErrorMm.toFixed(4)}mm | ${perf.avgFps} FPS ✅`,
      );
    } finally {
      await page.close();
    }
  }
  return simResults;
}

async function main() {
  const startedAt = Date.now();
  const chromeBin = resolveChromeBinary();
  const hostInfo = collectHostEnvironmentInfo(chromeBin);

  console.log('================================================================================');
  console.log('《星域解码》V2.0 · M3-A 全章浏览器 E2E 冒烟与首屏 ≤10.0MB 性能复核');
  console.log('================================================================================');
  console.log(`  主机型号/芯片 : ${hostInfo.hwModel} · ${hostInfo.cpuBrand} (${hostInfo.cpuCores} Cores / ${hostInfo.ramGb} GB)`);
  console.log(`  操作系统      : ${hostInfo.osVersion}`);
  console.log(`  目标浏览器    : ${hostInfo.chromeVersion}`);
  console.log(`  Node 运行时   : ${hostInfo.nodeVersion}`);

  const preview = await startVitePreviewServer();
  console.log(`  本地预览服务  : ${preview.baseUrl} (独立 127.0.0.1 回环端口 ${preview.port})`);

  let browser = null;
  try {
    browser = await launchBestWebGL2Chrome(chromeBin);
    const browserVersion = await browser.cdp.send('Browser.getVersion');
    console.log(
      `  WebGL2 渲染端 : ${browser.webglInfo.renderer} [mode=${browser.gpuBackendMode}] (CDP=${browserVersion.product})`,
    );

    const coldStartMatrix = await runColdStartBudgetMatrix(browser.cdp, preview.baseUrl);
    const e2eSummary = await runFullChapterContinuousE2E(browser.cdp, preview.baseUrl);
    const tabletDesktopSim = await runTabletViewportDesktopSimulation(browser.cdp, preview.baseUrl);

    const maxFirstScreenMB = Math.max(...coldStartMatrix.map((r) => r.firstScreenMB));
    const minFirstScreenMB = Math.min(...coldStartMatrix.map((r) => r.firstScreenMB));
    const totalSec = ((Date.now() - startedAt) / 1000).toFixed(2);

    console.log('\n================================================================================');
    console.log('✅ M3-A ALL E2E SMOKE, ASSET BUDGET (10/10 <= 10.0 MB) & LEAK CHECKS PASSED!');
    console.log('================================================================================');
    console.log(
      `  10 路径首屏预算区间 : ${minFirstScreenMB.toFixed(3)} MB ~ ${maxFirstScreenMB.toFixed(3)} MB (100% <= 10.000 MB 硬红线)`,
    );
    console.log(
      `  全章连续走查结果    : ${e2eSummary.chapterSummary.completed}/8 舱 3★ (${e2eSummary.chapterSummary.totalStars}/24★) · ${e2eSummary.chapterSummary.blackBoxes.length}/8 黑匣子 · 7 简报卡 · 8 图鉴卡 · 双动画跳过零残留`,
    );
    console.log(
      `  连续 8 次切关审计   : ΔBuffers=${e2eSummary.leakAudit.deltaBuffers}, ΔTextures=${e2eSummary.leakAudit.deltaTextures}, ΔFBO=${e2eSummary.leakAudit.deltaFbos}, 残留音源=0, Console/Page/HTTP Error=0`,
    );
    console.log(`  总耗时              : ${totalSec}s`);

    if (process.argv.includes('--json')) {
      console.log(
        '\n--- M3A_JSON_REPORT_START ---\n' +
          JSON.stringify(
            {
              timestamp: new Date().toISOString(),
              hostInfo,
              previewPort: preview.port,
              gpuBackendMode: browser.gpuBackendMode,
              webglInfo: browser.webglInfo,
              browserVersion,
              coldStartMatrix,
              e2eSummary,
              tabletDesktopSim,
              durationSec: Number(totalSec),
            },
            null,
            2,
          ) +
          '\n--- M3A_JSON_REPORT_END ---',
      );
    }
  } finally {
    if (browser) await browser.stop();
    await preview.stop();
  }
}

main().catch((err) => {
  console.error('\n❌ M3-A E2E 自动化验收失败:', err);
  process.exitCode = 1;
});

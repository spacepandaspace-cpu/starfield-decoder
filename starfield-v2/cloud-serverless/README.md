# 《星域解码 V2.0》同构 Serverless 云存档服务与国内云函数模板

本目录实现 [星域解码_账号与云存档规格_V1.0_已确认基线.md](../../设计/星域解码_账号与云存档规格_V1.0_已确认基线.md) 冻结的 `D-ACC-01 ~ D-ACC-06` 全部账号与 `format: 2` 云存档协议契约。

> **计费与安全红线声明**：本服务采用 **100% 纯 Node.js 标准库**同构实现，默认在本地回环（`127.0.0.1:8788`）与本地开发测试验证码信箱闭环运行，**绝不擅自开通任何公网云资源，绝不调用任何外部付费短信/邮件网关**。未来正式上云部署前，须先单独获得用户操作授权。

---

## 1. 目录结构

- `storage-engine.mjs`：单事务串行互斥队列 + 临时文件原子替换落盘存储 + 最小隐私采集脱敏/哈希工具（不落盘明文邮箱/手机号）。
- `core-router.mjs`：框架无关的同构业务核心路由器，完整实现 7 大标准 REST 接口：
  - `POST /api/auth/code`：家庭邮箱 / 11 位国内手机号校验、**60s 频控防刷**、本地开发验证码信箱（`X-Starfield-Dev-Code` 回显仅在非 `production` 模式开启）。
  - `POST /api/auth/verify`：6 位一次性验证码核验（5 分钟有效期、最多 5 次防爆破），签发 Bearer 访问会话并返回内部 `accountId` 与脱敏标识（如 `p***@example.com` / `138****5678`）。
  - `POST /api/auth/logout`：立即吊销当前服务端会话凭证。
  - `GET /api/progress`：鉴权读取当前 `accountId` 最新 `{ revision, writeId, updatedAt, progress }`（新账号返回 `revision: 0, progress: null`）。
  - `PUT /api/progress`：**单事务原子校验** `accountId`、`writeId` 幂等判重（重复请求返回 `duplicate: true` 且不二次递增 `revision`）、`baseRevision` 乐观锁比对（不一致返回 HTTP `409` 及云端最新 `record`）与 `revision + 1` 落盘。
  - `GET /api/account/export`：一键导出当前账号完整云端存档 JSON（`D-ACC-06`）。
  - `DELETE /api/account`：二次确认（`confirm: "DELETE"`）后永久注销并删除云端进度与全部活跃会话（`D-ACC-06`）。
- `local-server.mjs`：本地同构 HTTP 服务（支持命令行独立运行或由 `scripts/test-m3b-cloud-sync.mjs` 动态随机端口拉起与关闭）。
- `adapters/aliyun-fc-handler.mjs`：阿里云函数计算 FC 3.0 HTTP 触发器生产部署适配器。
- `adapters/tencent-scf-handler.mjs`：腾讯云开发 CloudBase / 云函数 SCF HTTP 访问服务适配器。

---

## 2. 本地联调与自动化验证

```bash
# 1. 一键运行 AC01/AC09 五大跨设备必过自动化单测（自动启停本地同构 Serverless 服务）
npm run test:cloud

# 2. 启动本地持久化 Serverless 服务（默认监听 http://127.0.0.1:8788）配合浏览器实机联调
npm run server:cloud
```

---

## 3. 国内 Serverless 上云部署说明（待获得用户授权后执行）

1. **阿里云函数计算 FC 3.0（推荐华东 1 杭州 / 华北 2 北京）**：
   - 运行时选择 `Node.js 20+`，请求处理程序设为 `adapters/aliyun-fc-handler.handler`；
   - 配置环境变量：`STARFIELD_ENV=production`（自动关闭开发验证码回显头）、`STARFIELD_HMAC_SECRET=<高强度随机密钥>`；
   - 生产数据库替换：将 `storage-engine.mjs` 中的 `runTransaction` 对接阿里云 Tablestore 条件更新或 RDS PostgreSQL `SELECT ... FOR UPDATE` 单事务。
2. **腾讯云开发 CloudBase / SCF（推荐上海 / 广州）**：
   - 入口函数设为 `adapters/tencent-scf-handler.main_handler`，绑定 HTTP 访问服务路径 `/api`；
   - 配置环境变量：`STARFIELD_ENV=production`、`STARFIELD_HMAC_SECRET=<高强度随机密钥>`；
   - 生产数据库替换：对接腾讯云开发文档数据库 `db.runTransaction` 乐观锁事务。

# 星域解码 Skill安全审查与安装记录 V1.0（核验交付稿）

- 规范文件名：`星域解码_Skill安全审查与安装记录_V1.0_核验交付稿.md`
- 日期：2026-11-06；版本：V1.0；文档状态：核验交付稿。
- 项目实施状态：四项纯文档Skill已安装并逐文件核验；游戏尚未由本轮实现，远程插件未新增。

## 安装前审查原始结论

固定来源 commit：`0e181866f095b5f06d005133876e926515390d95`。以下为安装前静态审查记录，记录产生时尚未安装；安装后结果见文末。未执行代码示例。

## 结论

审查对象仅为 threejs-fundamentals、threejs-interaction、threejs-performance、threejs-asset-pipeline 四项技能的静态 Markdown 包，以及 README.md、LICENSE。**该六文件静态安装评为 🟢 低风险，允许在核对目标无冲突后按白名单复制；未发现须拒绝静态包安装的红旗。**这不是对 README 批量安装命令、npm 依赖或后续示例执行的批准，也不证明技术内容正确。

执行文档中的命令属于另一权限范围：未经锁版本的 npx、外部 CDN、外部编码器安装和模型文件改写均需在实际任务中单独判断。不要把这些示例当作安装本技能所需的步骤。

## 方法和审查边界

先完整阅读 `/Users/WeiZhaobo/.codex/skills/skill-vetter-1.0.0/SKILL.md`，再逐行完整阅读下表全部六文件。长文件分为连续行段读取，输出无截断；关键词扫描只作为补充。审查根为 `/private/tmp/physics-skill-audit-20261106/source/threejs-skills-main`。

使用包含点文件的 Python os.walk 清点四个目录，followlinks=False，并用 lstat 检查对象：四目录各仅一个普通 SKILL.md，无隐藏文件、子目录、符号链接、脚本、二进制、hooks 或安装执行入口。README.md、LICENSE 也均为普通文件。六文件权限全部为 `-rw-r--r--`。共完整审查 **6 个文件，1,746 行，95,607 字节**；skill-vetter 操作说明另计，不属于被安装包。

不涵盖仓库其余技能、未下载依赖、CLI 实现、CDN 资源、运行时远程资源、未检查的仓库配置或未来版本。未联网、未读取凭据、未执行第三方代码，也未安装任何软件。没有对整仓库作“安全”背书。

## 来源与许可

- 包内自述来源：GitHub `CloudAI-X/threejs-skills`，README.md:22；版权作者 `CloudAI-X`，LICENSE:3。
- 主任务本轮来源核查：仓库网页约 4.0k stars、465 forks；未取得可靠 downloads、准确最后更新时间或用户评价，GitHub API 返回 403 限流。本子审查不另行联网，不把 stars 当作代码安全证明。
- 主任务通过 ls-remote 核验 commit `0e181866f095b5f06d005133876e926515390d95`，并报告固定 commit 的全部 15 文件与审查中的 main 快照逐字节相同。已读取主任务记录 `/private/tmp/physics-skill-audit-20261106/snapshot.json`：`matches_review_tree: true`、`different_paths: []`；固定归档 SHA-256：`aec850a2341c69e99593d877e1059fdc7e072b43425a92a99e78fc54d4edf262`。其余九文件未纳入本安全审查，逐字节相同比较不等于内容审查。
- **无可信第三方评分或评价证据**；不宣称获得信誉背书。按未知第三方来源采取完整文件审查。
- 四项技能无独立版本号；内容自称针对 three.js r186。README.md:84 声称核验 three@0.186.1 等依赖，但本审查未验证这些技术声明。
- LICENSE:1-21 为 MIT，Copyright (c) 2026 CloudAI-X。复制分发时保留版权及完整许可声明（LICENSE:12-13）；软件按现状提供，无担保。许可不等于安全认证。

## 逐项发现与权限范围

| 位置 | 观察 | 安装风险及处理 |
| --- | --- | --- |
| README.md:13-17 | `npx skills add cloudai-x/threejs-skills` 依赖在线 CLI、未锁版本，可能安装全仓技能 | 属于文档命令示例；不运行。执行风险 🟡 中，不能纳入本次静态复制结论 |
| README.md:22-28 | git clone；`cp -r skills/*` 写全局 `~/.claude/skills/` 或项目目录，可能覆盖同名文件，并包含审查范围外技能 | 不运行该批量/全局命令。按四项白名单、已授权项目目录和同名冲突检查安装可消除此风险 |
| fundamentals/SKILL.md:53-79 | import map 指向 cdn.jsdelivr.net 上锁 three@0.186.0 的 JS | 文档内浏览器加载示例，不是主动联网或文件上传。运行时第三方脚本及普通请求元数据风险 🟡 中；本地依赖方案可避免 CDN |
| interaction/SKILL.md:244-262 | pointer lock、页面键盘事件监听 | 浏览器交互示例，无全局键盘记录、凭据读取或外发；静态安装低风险 |
| performance/SKILL.md:111、280 | 提及 stats-gl、three-mesh-bvh 可选包 | 仅说明用途，无隐式安装脚本；后续安装需单独审查依赖 |
| asset-pipeline/SKILL.md:15-17、58-60、71-73、98-101、114-119、129-134、201 | `npx @gltf-transform/cli`、`npx gltfjsx`，包名明确但命令未锁版本 | 可能联网下载并执行供应链代码；执行风险 🟡 中。只复制 Markdown 无执行效果；不得默认代跑 |
| asset-pipeline/SKILL.md:122 | KTX2 编码需预装 KTX-Software 4.4.0+，CLI 会调用本地 ktx | 明示外部程序，不是隐藏 exec 或注入；没有给 sudo 或系统安装指令。安装编码器属单独任务 |
| asset-pipeline/SKILL.md:168-194 | Node 脚本示例读 model.glb、写 model.opt.glb，列出 SDK 依赖 | 本地文件处理示例，无网络上传或凭据访问。执行时须确认输入输出，避免覆盖模型；执行风险 🟡 中 |
| asset-pipeline/SKILL.md:138-142、204 | 简化/裁剪属性、生成 Model.jsx 和 transformed 模型等有损变化 | 是模型内容操作而非系统删除；需保留原件、写独立候选。无安装时自动改写 |

上述简写位置均在 `skills/threejs-<名称>/SKILL.md`。风险条目区分了“文本包含可执行示例”和“包自身存在可执行入口”：本包仅前者。

## 红旗清单复核

未发现：curl/wget 至未知端点、上传本机文件或聊天数据、POST/遥测、凭据/token/API key 请求、敏感目录读取（SSH/AWS/config/cookie/钥匙串）、MEMORY.md 等身份记忆读取、base64 解码、eval/exec 外部输入、混淆压缩脚本、裸 IP 联网、sudo/提权、系统配置更改、持久化后门、提示绕过安全策略。README 的全局技能目录复制是明确文档示例，应规避，而非隐藏系统写入。

`console.log` / `console.table` 记录图形统计、事件或模型对象到页面本地控制台，没有远程接收端。`dispose()`、`prune` 指 GPU/模型对象资源，不是操作系统递归删除。浏览器 `document` 指 DOM；Node 示例中的 `document` 是 glTF 文档对象，未读取用户文档目录。

## 最小权限与安装条件

- 静态安装需要：读取已审查的四份 SKILL.md 和 MIT 许可，写入用户授权的精确技能目标目录；无联网、无凭据、无系统权限、无 npm 安装、无代码执行。
- 不使用 README 的整仓通配符复制。不得引入另外九项未审查技能。
- 复制前检查目标目录与同名文件。无同名冲突则创建新目录；发现冲突应先比对，不能覆盖他人改动。
- 保留原始许可和审查哈希证据。后续使用技能时仍遵守用户安全策略；涉及付费、外发、覆盖或安装外部程序时按对应规则处理。
- 四份文档的相关技能列表是参考文本，不是安装依赖，不应自动补装。

## 文件清单与 SHA-256

| 文件（相对审查根） | 完整审查行数 | SHA-256 |
| --- | ---: | --- |
| README.md | 100 | `e068ef3b64df1fbfd82e4f078f868abc3a3d011520e86e40c5eda3707086d6ad` |
| LICENSE | 21 | `d26f12fa1a0e03fd5aa4d3cbf05262a9f1c684672d0864abac78b3bbb12b268c` |
| skills/threejs-fundamentals/SKILL.md | 495 | `cb6a0db8f05bb7d8196cad0ca6ae245e2baec53da4675e1b94be4fa735ed8a09` |
| skills/threejs-interaction/SKILL.md | 500 | `46f60f3235aa11f2b89320cc2fb5b0adc167f3e8f0c717ba60ad1b006b41621f` |
| skills/threejs-performance/SKILL.md | 391 | `dacbf6a43ed280bdfcda2ce9fcf7a3f0ae54c25ed264e62f6e9a0117d6534285` |
| skills/threejs-asset-pipeline/SKILL.md | 239 | `25ca0a26ce01a1151c6757757569ef7bea56bc1af77b216c386c136060e5952d` |

最终裁决：**✅ 允许四项静态文档包安装（🟢 低风险）**，前提是精确白名单、保留 MIT、目标无覆盖冲突，并固定到上述已核验 commit。未发现应直接拒绝静态安装的中高风险。**README 安装命令和技能中的示例执行不在本结论授权内。**


## 安装后核验结果

用户本轮明确要求安装相关技能。本次只安装审查结论为低风险的四项静态包，目标为 `/Users/WeiZhaobo/.codex/skills/`，没有覆盖已有同名技能，没有修改全局配置、运行远程安装器、安装 npm 包、探测凭据或调用外部生成。复制前同时检查 `~/.codex/skills` 与 `~/.agents/skills` 无同名冲突；固定源码SHA-256与审查表一致。

| 技能 | 实际路径 | 结果 |
|---|---|---|
| `threejs-fundamentals` | `/Users/WeiZhaobo/.codex/skills/threejs-fundamentals` | 已安装，SKILL.md与MIT许可字节一致 |
| `threejs-interaction` | `/Users/WeiZhaobo/.codex/skills/threejs-interaction` | 已安装，SKILL.md与MIT许可字节一致 |
| `threejs-performance` | `/Users/WeiZhaobo/.codex/skills/threejs-performance` | 已安装，SKILL.md与MIT许可字节一致 |
| `threejs-asset-pipeline` | `/Users/WeiZhaobo/.codex/skills/threejs-asset-pipeline` | 已安装，SKILL.md与MIT许可字节一致 |

每目录仅 `SKILL.md`、`LICENSE` 两文件，共8文件；未运行文档内示例。技能扫描通常在下一轮或新会话更新；若界面未刷新，重开项目会话。安装成功仅表示文件存在且内容匹配，不表示 Three.js、压缩工具或浏览器运行依赖已安装。

回退目标仅限上表四个新目录：先核对与安装清单哈希一致，再经明确删除确认逐目录移除；不要删除全局技能根目录，不运行仓库批量卸载器。若后续目录被其他任务修改，先保留其改动。

证据文件：`审查证据/星域解码_Skill源码快照_V1.0_核验记录.json`、`审查证据/星域解码_Skill安装清单_V1.0_核验记录.json`、`审查证据/CloudAI-X_threejs-skills_LICENSE`。固定快照仅用于核验，不自动跟踪main更新。

## 插件与后续权限

GitHub、Sites插件本轮目录显示已经安装，故未重复安装。目录搜索未返回 Playwright/Blender/Lux3D/Tripo 的可直接安装条目，搜索结果非穷尽列表。fal为可安装候选但非当前灰盒必要。Blender MCP与Playwright MCP只做来源和用途初筛，未全文件安全审查，未安装或配置。后续若安装含本机代码执行、浏览器会话或外部API的工具，先补完整审查，再按用户安全规则取得对应确认。

本记录不把已有9个游戏Skill重新认证为安全，也不把过去其他项目的外发或云部署许可沿用到本项目。

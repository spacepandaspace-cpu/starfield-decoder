# 星域解码 Gamedev 技能安装审查与游戏优化建议 V1.0（交付稿）

- 规范文件名 `星域解码_Gamedev技能安装审查与游戏优化建议_V1.0_交付稿.md`
- 日期 2026-11-22 · 版本 V1.0 · 文档状态为交付稿
- 实施状态为 57 个 Skill 已安装并核验。游戏优化条目为建议，玩法代码及构建未修改。

## 安装与审查

来源为 `gamedev-skills/awesome-gamedev-agent-skills`，由 AbhishekBarali 发布，许可证为 Apache-2.0。本次锁定 GitHub 标记为 Verified 的 v2.0.0 发布提交 `2ee85183666929223cc8b1bdb53da5e7d3fb4804`，时间为 2026-11-11。查询时 GitHub API 返回 9,915 stars、1,010 forks，仓库最近一次 push 为 2026-11-12。第三方目录曾收录该项目，其中明确说明未端到端运行；可靠下载量和独立运行安全评测未核实。[固定发布](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/releases/tag/v2.0.0) · [提交](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/commit/2ee85183666929223cc8b1bdb53da5e7d3fb4804) · [仓库 API](https://api.github.com/repos/gamedev-skills/awesome-gamedev-agent-skills) · [第三方收录](https://gameskill.dev/skills/awesome-gamedev-agent-skills)

归档共 293 个文件，安装候选为 79 个专项和 1 个路由，合计 242 个文件。扫描覆盖全部候选文件，包含 Markdown 和代码示例、运行脚本、资产、代理元数据及 CI 模板。解包检查路径和符号链接，文本按 UTF-8 逐文件读取；对涉及联网、凭据、编码、系统改动、外部输入执行、文件读写及发布的命中结合上下文判定。仓库外层的发布、评测和开发脚本在本次安装范围之外。

| 风险 | 数量 | 状态 | 运行时权限与触发条件 |
| --- | ---: | --- | --- |
| 🟢 低 | 57 | 已安装，含路由及 56 个专项，共 132 个文件；目标与快照逐文件一致 | 以设计说明和项目内样例、已有引擎或本地检查为主。按项目任务访问指定文件，后续联网、依赖安装及发布仍以对应授权为准。 |
| 🟡 中 | 15 | 待明确确认 | 包含工具或模板下载、Studio MCP、项目媒体处理、外部模型或环境变更路径。 |
| 🔴 高 | 7 | 待明确确认 | 涉及发布到第三方、许可或登录凭据、运行远程安装器、Base64 解码或原地改写资产。 |
| ⛔ 极端 | 1 | 暂停安装 | `ebitengine-game` 附带 sudo 系统依赖安装示例、Base64 解码样例，以及可递归删除旧 `.app` 的打包脚本。 |

此次安装只从固定快照新增目录到 `/Users/WeiZhaobo/.codex/skills`，无同名覆盖、运行第三方脚本、安装依赖、读取凭据或上传。审查结论适用于该快照和静态安装方式。任何补装都应基于同一个提交，核对同名冲突与文件哈希，撤销范围仅为本批新增目录。

### 需确认的目录

| 风险 | Skill | 证据及权限 |
| --- | --- | --- |
| 高 | `steam-publish` | `references/steampipe-build-scripts.md` 含 CI 登录凭据解码及写入 Steam 配置，主文档有 SteamPipe 上传及 SetLive。 |
| 高 | `itch-publish` | `references/butler-ci.md` 指定 API Key 和凭据文件，主流程可向 itch.io 上传构建。 |
| 高 | `game-jam` | 主工作流第 8 步需要将构建提交到赛事平台；验收另有本地 dry-run 路线。 |
| 高 | `unity-build-size` | `scripts/check_unity_build_size.py` 读取及解码内嵌数据 URI，部分 GLB 优化命令原地改写模型。 |
| 高 | `unity-csharp-scripting` | `references/agent-checks.md` 提及远程下载安装脚本直接交给 shell 执行，并明确该动作应另获确认。 |
| 高 | `unity-build-pipeline` | `references/ci-build-script.md` 触及 Unity CI 许可及凭据，依赖编辑器构建权限。 |
| 高 | `roblox-datastores` | 运行流程涉及云 DataStore 持久写入，参考文档有 Open Cloud API Key 路径。 |
| 中 | `create-game-assets` | 两个 Python 脚本在本地读媒体、写联系表，依赖 Pillow。另有外部图像模型的参考素材流程。 |
| 中 | `defold-core`、`godot-export`、`pygame-core` | 下载和运行 Bob JAR、安装导出模板、安装或卸载 Python 依赖。 |
| 中 | `phaser-core`、`pixijs-rendering`、`threejs-scene-setup`、`threejs-gltf-loading` | 涉及 npm/Playwright 工具及下载 Chromium，或用 npx 获取并运行 GLB 工具。 |
| 中 | `roblox-characters`、`roblox-luau`、`roblox-networking`、`roblox-physics`、`roblox-simulator-economy`、`roblox-studio-workflow`、`roblox-ui` | 可经 Studio MCP 在当前体验中执行 Luau、读取状态或修改场景；本项目不依赖这些能力。 |
| 极端 | `ebitengine-game` | `assets/ci/github-actions.yml` 的系统包安装，`references/tilemaps.md` 的解码样例，`scripts/package_macos_app.py` 的强制替换分支。 |

## 优化依据

以当前较新的独立场景副本 `Demo/星域解码Demo_原画场景复原_V0.7/` 为分析基线，原 Demo 用于核对已采用的独立音频包，需求以 PRD V1.1 为准。本轮重跑 V0.7 的 42 项 Node 单元测试，全部通过。浏览器运行、截图和性能数据取自 V0.7 既有交付证据。Windows Edge、iPad Safari、安卓平板系统浏览器实机及初中生 H1–H6 试玩仍待验证。现有项目通过 import map 引用本地 three.js **r181**，上游 Web Skill 以 **r187** 为基准；采用其方法时需核对 API，例如 r185 的默认解码器路径不可直接套用。[V0.7 验收报告](../Demo/星域解码Demo_原画场景复原_V0.7/星域解码_原画场景复原与验收报告_V0.7_交付稿.md) · [three.js 本地清单](../Demo/星域解码Demo_原画场景复原_V0.7/vendor/manifest.json) · [PRD V1.1](../PRD/星域解码_正式PRD_V1.1_已确认基线.md)

## P0 平板表现和核心解谜

### 1. 优先定位镜面渲染和拖镜长帧

应用 `performance-optimization`、`shader-programming`、`threejs-materials-lighting`。本机 M1 Pro Chrome 在开门高画质场景记录到 **455 次绘制调用、约 174 万多通道三角形**。同场景低档静止时降至 138 次调用，峰值仍达 455 次。低档已有静止镜面 8Hz 复用，镜头或机关一动会立即刷新。每帧还会同步三个区域的装置，其中角度未变时求解器已复用结果，但法线线段、光束变换和场景矩阵仍会刷新。

先在同机位分开计量主视图、镜面、阴影、后处理及脚本耗时，覆盖开门、边走边转视角、拖镜、第三段下探。CPU 若占主导，再把装置变换更新改为按状态变化触发，并减少重复矩阵更新；GPU 若占主导，按区域裁剪镜面和阴影通道中的远处构件，单独降低环境反射和后处理分辨率，优先保证成像镜中的有效画面。每次只改变一项，用同一状态复测 p95/p99 帧间隔、输入延迟、反射可见性和探查判定。Windows Edge、iPad Safari、安卓平板实机都保留各自证据。平板候选值沿用验证计划的持续 ≥30 FPS、输入延迟 P95 ≤100 ms，实测后再冻结。

### 2. 给学生看光路断在哪，按原验证计划做迁移题

应用 `puzzle`、`level-design`、`game-feel`。入口先让玩家看见第一镜和接收器，沿用开篇后的短目标。双镜两座镜台保持同时可操作，在求解器给出的真实停点增加短反馈，例如光到镜 2 时镜框给一个可辨识的亮度变化。再用已有的“接收器换位”和“第二镜换位”检查玩家能否根据实际断点选择要调的镜子。高星继续由新的物理条件产生。

成像沿用真实镜面和挡板，首次提示按“离镜多远、沿镜往哪侧”引导独立判断两个轴；开窗后呈现实物与镜中虚像的对照。用 H2/H3 的第二轮候选标准收证，双镜至少 4/6 能解释两种变化下的针对性调整，成像至少 5/6 能区分实物和虚像。快扫、少一次反射、遮挡、从非法机位直视等负例用现有测试复核。遵循候选研究阈值，结果用于决定是否继续迭代。[原型验证计划](../设计/星域解码_原型验证计划_V0.1_待执行.md)

### 3. 优先解决平板选镜、精调和取消

应用 `input-systems`、`camera-systems`、`game-ui-ux`。保留桌面键鼠、平板左摇杆与右手转向，并让镜面直接可拖。先在真机测低平视视角、左手移动时右手拖镜、第二个画面触点加入、系统边缘手势、页面失焦和横竖屏切换。若问题是难选中镜面，可先试有限的屏幕拾取容差、首次短提示和设置里的精调入口；实际镜面几何、光路判定和星级阈值继续共用。用同一序列核验取消后无残余转向、镜面转动、下探或移动。表现上通过形状和亮度区别“选中”“照到”“稳定命中”，同时检查中文提示避开镜面、摇杆和系统安全区。

## P1 加载、画面和音频

### 4. 把评审用建筑快照与玩家发行文件分开

应用 `threejs-gltf-loading`、`create-game-assets` 的资源检查方法。当前 `dist` 有 79 个文件、约 **87.3 MB**，其中仅供编辑和资产评审的 `ENV04_concept_court_static.glb` 约 **60.8 MB**，占约 70%。`scripts/build.mjs` 现整目录复制资源，运行时则显式请求 11 个模型模板；因此先给玩家发行构建使用运行资产清单，场景快照与 Blender 母版保存在编辑交付包。随后检查首屏请求瀑布，把首场需要的模型先就绪，第二和第三段资源可在开篇及进入前预取；加载失败要可重试。分别报告发行包字节数、首次请求字节数、首次可操作时间、第三段切换耗时和模型内存。量清各资源下载、解析、纹理上传成本再挑压缩对象，逐件复验镜面尺寸、枢轴、节点名、遮光与材质表现。

### 5. 用实际机关事件驱动音效和场景反馈

应用 `audio-design`、`game-feel`、`threejs-materials-lighting`。参照已经采用的 review-c，先抽四个事件核验听感和触发时序：轴承起转、停转后的木石接触、接收器稳定点亮、第三段探针落点。连续调镜使用可停止的声音层，撞击或唤醒只在对应状态切换时触发一次，暂停或取消即时收尾。平板扬声器和静音分别试听；静音时仍可凭画面完成。保留无配音开篇，阿瑞的首次唤醒和声画奖励仍取自真实稳定命中。美术同机位比较只优先看镜面与镜框的识别、双镜受光区分、缺口和成像暗部细节。[已采用音频包说明](../Demo/星域解码Demo/assets-audio-v01/星域解码_音频资源与事件接入说明_V0.1_交付稿.md)

## 正式发布并行工作

应用 `save-systems` 和 `game-docs`。当前 V0.7 使用浏览器本地进度，PRD V1.1 将登录和跨设备恢复列为首期必做。先从现有纯数据状态抽出可迁移的存档格式版本和内容配置版本，以关卡/变式、完成记录与必要机关状态为主体。正式接入前验证旧档迁移、离线后重试幂等、同账号设备冲突处理和退出后的账号隔离；用桌面在双镜中途退出、平板恢复同一关卡及星级作为验收用例。账号归属、找回方式和服务选型沿用 PRD 的待确认状态。

## 推荐的执行顺序

1. 冻结 V0.7 的固定机位、真实光路和现有回归，先做目标平板的开门、拖镜、下探基线。发行包和编辑包拆分可以独立推进。
2. 用同一构建调整输入和渲染瓶颈；再用 H2–H5 验证双镜断点、虚像理解、连续视角和双手输入。根据真实失败记录定下下一轮优先级。
3. 完成发布所需的账号与跨设备恢复验收，再扩展音画和新区域。本轮的目标是让首期三段在四类设备上可玩、可理解、可恢复。

实际使用 `skill-vetter`、`skill-installer` 的来源及安装边界、`web-access` 的公开页面查询方式，以及上文列出的 Gamedev Skill 作为静态方法参考。项目的首期设计决策以现行 PRD、设备基线和用户已确认要求为准。

## 附录 · 固定快照目录清单

归档 SHA-256 为 `b94c84778acfe2d989e2951900ec841956f846894bb892446211d760eeed6f76`。圆括号中的数字为该 Skill 的纳入审查文件数。待确认目录包含中风险及高风险条目，详细触发条件见上表。

| 上游目录 | 已安装 | 待确认或暂停 |
| --- | --- | --- |
| `disciplines` | `ai-behavior-trees-utility-ai`（5）、`audio-design`（2）、`camera-systems`（2）、`dialogue-systems`（3）、`game-ai`（3）、`game-feel`（2）、`game-ui-ux`（2）、`input-systems`（2）、`level-design`（2）、`performance-optimization`（2）、`physics-tuning`（2）、`procedural-gen`（3）、`save-systems`（2）、`shader-programming`（2） | `create-game-assets`（11，中） |
| `ebitengine` | — | `ebitengine-game`（31，极端） |
| `genres` | `card-game`（2）、`fps-shooter`（2）、`platformer`（3）、`puzzle`（2）、`roguelike`（2）、`rpg`（2）、`survival-crafting`（2）、`tower-defense`（3）、`visual-novel`（2） | — |
| `godot` | `godot-2d-movement`（3）、`godot-3d-essentials`（3）、`godot-animation`（3）、`godot-audio`（3）、`godot-csharp`（2）、`godot-gdscript`（3）、`godot-gdscript-headless-testing`（1）、`godot-multiplayer`（2）、`godot-nodes-scenes`（3）、`godot-physics`（2）、`godot-resources`（2）、`godot-shaders`（2）、`godot-signals-groups`（2）、`godot-tilemap`（2）、`godot-ui-control`（2） | `godot-export`（2，中） |
| `other-engines` | `bevy-ecs`（2）、`love2d-core`（2） | `defold-core`（5，中）、`pygame-core`（2，中）、`roblox-characters`（3，中）、`roblox-datastores`（2，高）、`roblox-luau`（2，中）、`roblox-networking`（3，中）、`roblox-physics`（3，中）、`roblox-simulator-economy`（7，中）、`roblox-studio-workflow`（4，中）、`roblox-ui`（6，中） |
| `router` | `router`（5） | — |
| `unity` | `unity-animation`（2）、`unity-input-system`（2）、`unity-navmesh`（1）、`unity-physics`（3）、`unity-scriptableobjects`（2）、`unity-tilemap-2d`（1） | `unity-build-pipeline`（2，高）、`unity-build-size`（9，高）、`unity-csharp-scripting`（4，高） |
| `unreal` | `unreal-behavior-trees`（2）、`unreal-blueprints`（2）、`unreal-cpp-gameplay`（2）、`unreal-enhanced-input`（2）、`unreal-niagara`（1）、`unreal-packaging`（1） | — |
| `web-engines` | `phaser-arcade-physics`（2）、`threejs-materials-lighting`（2） | `phaser-core`（2，中）、`pixijs-rendering`（2，中）、`threejs-gltf-loading`（2，中）、`threejs-scene-setup`（2，中） |
| `workflows` | `game-docs`（8）、`prototype-fast`（1） | `game-jam`（1，高）、`itch-publish`（2，高）、`steam-publish`（3，高） |

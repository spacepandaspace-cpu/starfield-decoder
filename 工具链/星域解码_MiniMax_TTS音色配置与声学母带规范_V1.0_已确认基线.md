# 《星域解码》MiniMax TTS 音色配置与声学母带规范（V1.0 · 已确认基线）

- **确认日期**：2026-12-09
- **对齐基线**：[星域解码_故事设计方案_V2.0_已确认基线.md](../故事设计/星域解码_故事设计方案_V2.0_已确认基线.md) §6
- **TTS 引擎与模型**：MiniMax Speech `speech-2.6-hd`（接口 `POST /v1/t2a_v2`，`language_boost: "Chinese"`）
- **交付规格**：`32kHz / Mono / 64kbps MP3`（原生兼容 macOS Chrome、Windows Edge、iPad Safari 及安卓系统浏览器；首期 25 条全量音频总包体 `< 2 MB`）

---

## 1. 已确认 5 类角色音色定版表

| 声线编号 | 角色与使用场景 | MiniMax `voice_id` | 音色中文名 | 基础 `pitch` | 情绪控制策略（`emotion` + `speed`） | `ffmpeg` 声学母带链路 |
|---|---|---|---|---:|---|---|
| **VOICE-01** | **ARI-07（阿瑞）**<br>伴飞工程无人机（戏份最多） | `Cute_Elf` | 灵动小精灵 | `0` | 雀跃 `happy / 1.04–1.06`<br>焦急 `fearful / 1.12`<br>安抚 `calm / 0.96`<br>惊叹/警报 `surprised / 0.96–1.08` | `ari_micro_cavity`：近场清晰人声 + `11ms/23ms` 极轻精密腔体微共鸣（绝非电子机器音）+ `-16 LUFS` 响度归一 |
| **VOICE-02** | **林岚**<br>“晨星号”轨道指挥官（无线电主信道） | `female-chengshu-jingpin` | 成熟女性音色-beta | `0` | 紧绷压迫 `angry / 1.02–1.05`<br>镇定指令 `calm / 0.98–1.00`<br>鼓舞 `happy / 0.96` | `radio_commander`：`320Hz–3.4kHz` 航天无线电带通 + `1.8kHz` 穿透提升 + 轻轨道粉红底噪 + 尾音 `2475Hz / 85ms` NASA Roger Beep |
| **VOICE-03** | **“晨星号”年轻领航员 / 工程副官**<br>舰桥无线电副信道实时插播 | `male-qn-qingse-jingpin` | 青涩青年音色-beta | `0` | 紧张报警 `fearful / 1.15`<br>惊喜呐喊 `surprised / 1.10` | `radio_crew`：`420Hz–3.0kHz` 副信道带通 + 轻微舰桥空间反射（声像略远于林岚，拉开多层协同感） |
| **VOICE-04** | **拓星者工程师**<br>隐藏黑匣子个人语音日志 | `Chinese (Mandarin)_Gentleman` | 温润男声 | `0` | 温柔叹息 `sad / 0.92`<br>日常嘱托 `calm / 0.95` | `holo_blackbox`：`130Hz–6.8kHz` 温润频响 + 三段轻微全息空间混响 + 极轻老档案棕噪底色 |
| **VOICE-05** | **战术目镜 / 阵列终端系统音**<br>冷静态工业播报 | `Chinese (Mandarin)_News_Anchor` | 新闻女声 | `-1` | 冷静播报 `calm / 1.00` | `avionics_system`：`110Hz–10.5kHz` 纯净克制航电频响，零情绪波动以衬托前 4 类饱满人声 |

---

## 2. 首期 M1/M2 成品目录与接入方式

- **成品目录**：[M1_M2_TTS配音成品_V1.0/](../故事设计/M1_M2_TTS配音成品_V1.0/)
  - `audio/*.mp3`：全部 25 条已过母带的成品音频（含 21 条故事基线 §6.2 必配 + 4 条领航员/黑匣子/指挥官情绪补强）
  - `voice_manifest.json`：前端可直接加载的音频元数据清单（含 `audio_id`、`role_id`、`file`、`duration_s`、`size_bytes`、`text`、`priority`）
  - `preview.html`：本地浏览器一键试听验收页
- **可复现批量生成脚本**：[generate_m1_m2_tts.py](scripts/generate_m1_m2_tts.py)
  - 后续 M3–M5 扩充第二至第五章台词时，只需向 `LINES` 追加条目并运行脚本即可自动按同一 5 声线与声学母带规范产出。
  - **密钥安全**：脚本仅从环境变量 `MINIMAX_API_KEY` 或项目根目录 `.env.minimax` 读取密钥，**严禁将 API Key 提交或打入交付包**。

---

## 3. 前端音频播放接入约定（对齐故事基线 §6.3）
1. 标题页点击 `[ 启动深空终端 / 开始任务 ]` 时解锁 `AudioContext`。
2. 播放任意语音时同步驱动底部半透明工业字幕条与角色声波微标（青金=`VOICE-01`，琥珀=`VOICE-02/03`，暖白=`VOICE-04`，冷灰=`VOICE-05`）。
3. 切关或玩家跳过时对当前语音执行 `120ms` 线性淡出，严禁两条人声重叠串音。

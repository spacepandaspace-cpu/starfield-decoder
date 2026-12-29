#!/usr/bin/env python3
"""
《星域解码》首期 M1/M2 25 条高情绪中文 TTS 配音批量生成与声学母带脚本
- 模型：MiniMax speech-2.6-hd
- 密钥来源：优先读取环境变量 MINIMAX_API_KEY，其次读取项目根目录 .env.minimax（绝不硬编码密钥）
- 输出：故事设计/M1_M2_TTS配音成品_V1.0/audio/*.mp3 + voice_manifest.json + preview.html
"""
import json
import os
import subprocess
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

WORKSPACE_ROOT = Path("/Users/WeiZhaobo/Desktop/物理游戏")
ENV_PATH = WORKSPACE_ROOT / ".env.minimax"
OUT_ROOT = WORKSPACE_ROOT / "Starfield-RD-Handoff-20261206/故事设计/M1_M2_TTS配音成品_V1.0"
RAW_DIR = Path("/Users/WeiZhaobo/.gemini/antigravity/brain/18cf83cc-0d74-48c5-b311-cc2e7696d5bd/scratch/m1_m2_raw")
AUDIO_DIR = OUT_ROOT / "audio"
RAW_DIR.mkdir(parents=True, exist_ok=True)
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

def load_env(path: Path) -> dict:
    cfg = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            cfg[k.strip()] = v.strip().strip('"').strip("'")
    return cfg

env_cfg = load_env(ENV_PATH)
API_KEY = os.environ.get("MINIMAX_API_KEY") or env_cfg.get("MINIMAX_API_KEY", "")
BASE_URL = (os.environ.get("MINIMAX_API_BASE") or env_cfg.get("MINIMAX_API_BASE", "https://api.minimaxi.com")).rstrip("/")
GROUP_ID = os.environ.get("MINIMAX_GROUP_ID") or env_cfg.get("MINIMAX_GROUP_ID", "")
MODEL = "speech-2.6-hd"

VOICE_CAST = {
    "VOICE-01": {
        "role": "ARI-07（阿瑞）· 伴飞工程无人机",
        "voice_id": "Cute_Elf",
        "voice_name": "灵动小精灵",
        "pitch": 0,
        "fx_profile": "ari_micro_cavity",
        "fx_desc": "近场人声 + 极轻精密腔体微共鸣（非机器音）",
    },
    "VOICE-02": {
        "role": "林岚 · “晨星号”轨道指挥官（无线电主信道）",
        "voice_id": "female-chengshu-jingpin",
        "voice_name": "成熟女性音色-beta",
        "pitch": 0,
        "fx_profile": "radio_commander",
        "fx_desc": "320Hz–3.4kHz 航天无线电带通 + 轻轨道底噪 + NASA Roger Beep",
    },
    "VOICE-03": {
        "role": "“晨星号”年轻领航员 / 工程副官（副信道）",
        "voice_id": "male-qn-qingse-jingpin",
        "voice_name": "青涩青年音色-beta",
        "pitch": 0,
        "fx_profile": "radio_crew",
        "fx_desc": "420Hz–3.0kHz 舰桥副信道无线电（略远场）",
    },
    "VOICE-04": {
        "role": "拓星者工程师 · 隐藏黑匣子语音日志",
        "voice_id": "Chinese (Mandarin)_Gentleman",
        "voice_name": "温润男声",
        "pitch": 0,
        "fx_profile": "holo_blackbox",
        "fx_desc": "全息档案空间微混响 + 轻微时间脉冲底噪",
    },
    "VOICE-05": {
        "role": "战术目镜 / 阵列终端系统音",
        "voice_id": "Chinese (Mandarin)_News_Anchor",
        "voice_name": "新闻女声",
        "pitch": -1,
        "fx_profile": "avionics_system",
        "fx_desc": "纯净低频冷静航空电子播报频响",
    },
}

# 21 条故事基线 §6.2 必配 + 4 条多角色情绪补强（领航员 2 条 + 黑匣子日志 1 条 + 林岚鼓舞 1 条）= 25 条
LINES = [
    # --- 开篇动画（M2） ---
    {"audio_id": "VO_INTRO_01", "role_id": "VOICE-02", "scene": "开篇动画 00–12s", "priority": "M2", "emotion": "angry", "speed": 1.05,
     "text": "全员注意，双星日冕风暴击穿曲率阵！晨星号进入低轨衰减，推进剂不足，无法自行脱离引力井。"},
    {"audio_id": "VO_CREW_ALARM_01", "role_id": "VOICE-03", "scene": "开篇动画 / 轨道衰减副信道插播", "priority": "M2", "emotion": "fearful", "speed": 1.15,
     "text": "指挥官！轨道高度跌破两百一十公里，大气摩擦温度正在飙升！"},
    {"audio_id": "VO_INTRO_02", "role_id": "VOICE-02", "scene": "开篇动画 12–24s", "priority": "M2", "emotion": "calm", "speed": 1.00,
     "text": "深空雷达锁定未知星际巨构——五维天枢阵列。它是整片星域唯一能重启跃迁航道的超级工程。首席破译官，你已被唤醒，立刻登陆一号光子阵列！"},
    {"audio_id": "VO_INTRO_03", "role_id": "VOICE-05", "scene": "开篇动画 24–38s", "priority": "M2", "emotion": "calm", "speed": 1.00,
     "text": "战术全息目镜自检完成。检测到休眠工程单元：ARI-07。"},
    {"audio_id": "VO_INTRO_04", "role_id": "VOICE-02", "scene": "开篇动画 38–50s", "priority": "M2", "emotion": "calm", "speed": 0.98,
     "text": "一号舱光路中断，先校准定日转台、唤醒那台工程无人机。晨星号全舰等你信号。"},

    # --- M1 标杆关核心局内语音（M1/M2） ---
    {"audio_id": "VO_OPT01_WAKE", "role_id": "VOICE-01", "scene": "OPT-01 首关接通唤醒", "priority": "M1/M2", "emotion": "happy", "speed": 1.04,
     "text": "光能母线已接通！你好，首席破译官，我是工程无人机阿瑞。看来这趟星海救援，得靠我们俩配合了。"},
    {"audio_id": "VO_TIMER_WARN60", "role_id": "VOICE-01", "scene": "局内倒计时 ≤ 60s（通用）", "priority": "M1", "emotion": "calm", "speed": 1.04,
     "text": "舱室能量窗口正在收窄，建议尽快锁定光路。"},
    {"audio_id": "VO_TIMER_CRIT15", "role_id": "VOICE-01", "scene": "局内倒计时 ≤ 15s（通用）", "priority": "M1", "emotion": "fearful", "speed": 1.12,
     "text": "读数逼近临界值！最后十五秒，抓紧闭合接收腔！"},
    {"audio_id": "VO_TIMER_VENT", "role_id": "VOICE-01", "scene": "倒计时归零 3s 散热（通用）", "priority": "M1", "emotion": "calm", "speed": 0.96,
     "text": "触发紧急散热泄压！别担心，你调好的机关都保留着，新窗口已开启，继续调试吧。"},
    {"audio_id": "VO_OPT_HAZARD", "role_id": "VOICE-01", "scene": "激光误扫过载禁区（OPT-03）", "priority": "M1", "emotion": "surprised", "speed": 1.08,
     "text": "警报！强光扫过过载传感器了，快门临时锁死两秒，先用目镜确认角度再转。"},
    {"audio_id": "VO_OPT_BLACKBOX", "role_id": "VOICE-01", "scene": "激活任意隐藏黑匣子（通用）", "priority": "M1", "emotion": "surprised", "speed": 1.03,
     "text": "发现拓星者工程黑匣子！正在提取加密数据，已归档至任务日志。"},
    {"audio_id": "VO_DC_LOG_07", "role_id": "VOICE-04", "scene": "黑匣子全息语音日志（色散厅）", "priority": "M1/M2", "emotion": "sad", "speed": 0.92,
     "text": "今天终于把七号色散厅封存好了……如果几千年后真有人能看懂这组棱镜角度，请替我们再看一眼这片星海吧。"},

    # --- 第一章 7 张小关合一简报卡（M2） ---
    {"audio_id": "VO_OPT_BRIEF_01", "role_id": "VOICE-01", "scene": "简报卡 01（01→02）", "priority": "M2", "emotion": "happy", "speed": 1.04,
     "text": "能源上线！前面就是星象定标舱，走吧，破译官。"},
    {"audio_id": "VO_OPT_BRIEF_02", "role_id": "VOICE-01", "scene": "简报卡 02（02→03）", "priority": "M2", "emotion": "calm", "speed": 1.03,
     "text": "注意，前方中继廊热辐射开始累积，得抓紧时间了。"},
    {"audio_id": "VO_OPT_BRIEF_03", "role_id": "VOICE-01", "scene": "简报卡 03（03→04）", "priority": "M2", "emotion": "happy", "speed": 1.04,
     "text": "绕障干得漂亮！下一舱隔着防辐射窗，得靠镜子倒影找坐标。"},
    {"audio_id": "VO_OPT_BRIEF_04", "role_id": "VOICE-01", "scene": "简报卡 04（04→05）", "priority": "M2", "emotion": "happy", "speed": 1.04,
     "text": "进度过半！接下来得把一束光拆成两路，同时稳住主塔两翼。"},
    {"audio_id": "VO_OPT_BRIEF_05", "role_id": "VOICE-01", "scene": "简报卡 05（05→06）", "priority": "M2", "emotion": "happy", "speed": 1.00,
     "text": "前面是辐射屏蔽液槽，光线进水会偏折，别被眼睛骗了哦。"},
    {"audio_id": "VO_OPT_BRIEF_06", "role_id": "VOICE-01", "scene": "简报卡 06（06→07）", "priority": "M2", "emotion": "happy", "speed": 1.05,
     "text": "只剩最后两舱！把白光拆成三原色，就能解锁点火室鉴权。"},
    {"audio_id": "VO_OPT_BRIEF_07", "role_id": "VOICE-01", "scene": "简报卡 07（07→08）", "priority": "M2", "emotion": "happy", "speed": 1.06,
     "text": "就差最后一步！去主焦室拉下总闸，点亮整座光子阵列！"},

    # --- 转场动画①《八束归一·破云启航》（M2） ---
    {"audio_id": "VO_TRANS1_01", "role_id": "VOICE-01", "scene": "转场① 00–12s", "priority": "M2", "emotion": "happy", "speed": 1.06,
     "text": "八路光能全部并网！赫利俄斯主塔功率达到百分之百，启动母线已向全星域广播！"},
    {"audio_id": "VO_CREW_CHEER_01", "role_id": "VOICE-03", "scene": "转场① 舰桥副信道惊喜呐喊", "priority": "M2", "emotion": "surprised", "speed": 1.10,
     "text": "传感器爆表了！平流层升起八道主光柱——他们真的做到了！"},
    {"audio_id": "VO_CMD_ENCOURAGE_01", "role_id": "VOICE-02", "scene": "主塔点亮无线电鼓舞（通用高潮）", "priority": "M2", "emotion": "happy", "speed": 0.96,
     "text": "干得漂亮……主塔信号收到了！全舰等你下一道光束。"},
    {"audio_id": "VO_TRANS1_02", "role_id": "VOICE-02", "scene": "转场① 12–17s", "priority": "M2", "emotion": "angry", "speed": 1.02,
     "text": "干得漂亮！但二号声学港被超音速次声波风暴包裹，导航雷达全部致盲！"},
    {"audio_id": "VO_TRANS1_03", "role_id": "VOICE-01", "scene": "转场① 17–22s", "priority": "M2", "emotion": "surprised", "speed": 0.96,
     "text": "等等，我在主塔核心截获了一段拓星者加密日志——这些阵列根本不是被太阳风暴摧毁的，而是有人在千年前亲手锁死了它们。"},
    {"audio_id": "VO_TRANS1_04", "role_id": "VOICE-01", "scene": "转场① 22–32s", "priority": "M2", "emotion": "calm", "speed": 1.02,
     "text": "不管拓星者藏着什么秘密，我们先得让这片峡谷安静下来。准备好进入声学港了吗，破译官？"},
]

def synthesize_raw(item: dict) -> dict:
    cast = VOICE_CAST[item["role_id"]]
    raw_path = RAW_DIR / f"{item['audio_id']}.mp3"
    if raw_path.exists() and raw_path.stat().st_size > 1000:
        return {"audio_id": item["audio_id"], "ok": True, "cached": True}

    url = f"{BASE_URL}/v1/t2a_v2"
    if GROUP_ID:
        url = f"{url}?GroupId={GROUP_ID}"
    payload = {
        "model": MODEL,
        "text": item["text"],
        "stream": False,
        "language_boost": "Chinese",
        "voice_setting": {
            "voice_id": cast["voice_id"],
            "speed": round(item["speed"], 2),
            "vol": 1.0,
            "pitch": cast["pitch"],
            "emotion": item["emotion"],
        },
        "audio_setting": {
            "sample_rate": 32000,
            "bitrate": 128000,
            "format": "mp3",
            "channel": 1,
        },
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data,
        headers={"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"},
        method="POST",
    )
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                res = json.loads(resp.read().decode("utf-8"))
            br = res.get("base_resp", {})
            if br.get("status_code") == 1002:
                time.sleep(8 + attempt * 5)
                continue
            if br.get("status_code") != 0:
                raise RuntimeError(f"API error {br}")
            raw_path.write_bytes(bytes.fromhex(res["data"]["audio"]))
            extra = res.get("extra_info", {})
            return {"audio_id": item["audio_id"], "ok": True, "chars": extra.get("usage_characters", 0)}
        except Exception as e:
            if attempt == 4:
                return {"audio_id": item["audio_id"], "ok": False, "error": str(e)}
            time.sleep(4 * (attempt + 1))
    return {"audio_id": item["audio_id"], "ok": False, "error": "rate limit retries exhausted"}

def get_duration(path: Path) -> float:
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(path)
    ], text=True).strip()
    return float(out) if out else 0.0

def master_fx(item: dict) -> dict:
    aid = item["audio_id"]
    cast = VOICE_CAST[item["role_id"]]
    profile = cast["fx_profile"]
    src = RAW_DIR / f"{aid}.mp3"
    dst = AUDIO_DIR / f"{aid}.mp3"
    dur = get_duration(src)

    if profile == "ari_micro_cavity":
        fc = (
            "[0:a]highpass=f=85,equalizer=f=3200:t=q:w=1.2:g=1.5,"
            "aecho=0.92:0.88:11|23:0.09|0.04,"
            "acompressor=threshold=-18dB:ratio=2.5:attack=10:release=80,"
            "loudnorm=I=-16:TP=-1.5:LRA=11[out]"
        )
    elif profile == "radio_commander":
        fc = (
            f"anoisesrc=color=pink:amplitude=0.012:d={dur+0.25:.3f}:r=32000,"
            "highpass=f=450,lowpass=f=3000[noise];"
            "[0:a]highpass=f=320,lowpass=f=3400,"
            "equalizer=f=1800:t=q:w=1.0:g=4.0,"
            "acompressor=threshold=-20dB:ratio=4.5:attack=5:release=60,"
            "alimiter=limit=0.9[vox];"
            "[vox][noise]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[rad];"
            "sine=frequency=2475:sample_rate=32000:duration=0.085,"
            "afade=t=in:st=0:d=0.008,afade=t=out:st=0.072:d=0.013,volume=0.22[beep];"
            "anullsrc=r=32000:cl=mono:d=0.06[gap];"
            "[rad][gap][beep]concat=n=3:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=9[out]"
        )
    elif profile == "radio_crew":
        fc = (
            f"anoisesrc=color=pink:amplitude=0.016:d={dur+0.15:.3f}:r=32000,"
            "highpass=f=550,lowpass=f=2800[noise];"
            "[0:a]highpass=f=420,lowpass=f=3000,"
            "equalizer=f=2100:t=q:w=1.1:g=3.0,"
            "aecho=0.82:0.75:26:0.16,"
            "acompressor=threshold=-22dB:ratio=5:attack=4:release=50,"
            "volume=0.85[vox];"
            "[vox][noise]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
            "loudnorm=I=-17.5:TP=-1.5:LRA=9[out]"
        )
    elif profile == "holo_blackbox":
        fc = (
            f"anoisesrc=color=brown:amplitude=0.008:d={dur+0.4:.3f}:r=32000,"
            "highpass=f=250,lowpass=f=4200[noise];"
            "[0:a]highpass=f=130,lowpass=f=6800,"
            "aecho=0.85:0.80:45|95|160:0.20|0.11|0.05,"
            "acompressor=threshold=-18dB:ratio=2.5:attack=12:release=100[vox];"
            "[vox][noise]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
            "loudnorm=I=-16.5:TP=-1.5:LRA=11[out]"
        )
    else:
        fc = (
            "[0:a]highpass=f=110,lowpass=f=10500,"
            "equalizer=f=240:t=q:w=1.2:g=1.5,"
            "acompressor=threshold=-16dB:ratio=2.2:attack=8:release=70,"
            "loudnorm=I=-16:TP=-1.5:LRA=10[out]"
        )

    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", str(src),
        "-filter_complex", fc, "-map", "[out]",
        "-ar", "32000", "-ac", "1", "-b:a", "64k", str(dst)
    ]
    subprocess.run(cmd, check=True)
    final_dur = round(get_duration(dst), 2)
    size_bytes = dst.stat().st_size
    return {
        "audio_id": aid,
        "role_id": item["role_id"],
        "role": cast["role"],
        "voice_id": cast["voice_id"],
        "scene": item["scene"],
        "priority": item["priority"],
        "emotion": item["emotion"],
        "speed": item["speed"],
        "pitch": cast["pitch"],
        "fx_profile": profile,
        "text": item["text"],
        "file": f"audio/{aid}.mp3",
        "duration_s": final_dur,
        "size_bytes": size_bytes,
    }

def build_preview_html(manifest: dict):
    rows_html = []
    for entry in manifest["clips"]:
        rows_html.append(f"""
        <tr>
          <td><code>{entry['audio_id']}</code><div class="sub">{entry['priority']} · {entry['scene']}</div></td>
          <td><strong>{entry['role_id']}</strong><div class="sub">{entry['voice_id']} · {entry['emotion']}</div></td>
          <td>{entry['text']}</td>
          <td><audio controls preload="none" src="{entry['file']}"></audio><div class="sub">{entry['duration_s']}s · {entry['size_bytes']/1024:.1f} KB</div></td>
        </tr>""")
    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>星域解码 · M1/M2 25条配音成品验收页</title>
<style>
  body {{ margin:0; padding:24px; font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif; background:#0b101b; color:#e2e8f0; }}
  .wrap {{ max-width:1200px; margin:0 auto; }}
  h1 {{ margin:0 0 6px; font-size:22px; }}
  .meta {{ color:#94a3b8; font-size:13px; margin-bottom:20px; }}
  table {{ width:100%; border-collapse:collapse; background:#121a2b; border:1px solid #263554; border-radius:12px; overflow:hidden; }}
  th, td {{ padding:12px 14px; border-bottom:1px solid #1e293b; text-align:left; vertical-align:middle; font-size:13px; }}
  th {{ background:#182238; color:#38bdf8; font-weight:600; }}
  .sub {{ color:#94a3b8; font-size:11px; margin-top:3px; }}
  audio {{ width:260px; height:32px; }}
  code {{ color:#fbbf24; font-family:ui-monospace,monospace; }}
</style>
</head>
<body>
<div class="wrap">
  <h1>星域解码 · M1/M2 首期 25 条配音成品验收页</h1>
  <div class="meta">模型：{manifest['model']} ｜ 总条数：{manifest['total_clips']} 条 ｜ 总时长：{manifest['total_duration_s']}s ｜ 总包体：{manifest['total_size_kb']} KB（红线 &lt; 2048 KB）</div>
  <table>
    <thead><tr><th>Audio ID / 场景</th><th>声线 / 情绪</th><th>中文台词</th><th>成品音频（64kbps Mono MP3）</th></tr></thead>
    <tbody>{"".join(rows_html)}</tbody>
  </table>
</div>
<script>
  document.querySelectorAll('audio').forEach(a => {{
    a.addEventListener('play', () => {{
      document.querySelectorAll('audio').forEach(o => {{ if (o !== a && !o.paused) o.pause(); }});
    }});
  }});
</script>
</body>
</html>"""
    (OUT_ROOT / "preview.html").write_text(html, encoding="utf-8")

def main():
    mode = os.environ.get("TTS_STEP", "all")
    if mode in ("all", "synth"):
        if not API_KEY:
            raise SystemExit("ERROR: MINIMAX_API_KEY not found")
        print(f"[1/2] Synthesizing {len(LINES)} raw clips with {MODEL}...")
        for item in LINES:
            r = synthesize_raw(item)
            if r.get("cached"):
                print(f"  {item['audio_id']} -> CACHED")
            elif r["ok"]:
                print(f"  {item['audio_id']} -> OK (chars={r.get('chars', 0)})")
                time.sleep(3.5)
            else:
                print(f"  {item['audio_id']} -> FAIL: {r['error']}")
                raise SystemExit(1)

    if mode in ("all", "master"):
        print(f"[2/2] Mastering {len(LINES)} clips with ffmpeg...")
        clips = []
        with ThreadPoolExecutor(max_workers=6) as ex:
            fmap = {ex.submit(master_fx, item): idx for idx, item in enumerate(LINES)}
            ordered = [None] * len(LINES)
            for f in as_completed(fmap):
                ordered[fmap[f]] = f.result()
            clips = ordered

        total_bytes = sum(c["size_bytes"] for c in clips)
        total_dur = round(sum(c["duration_s"] for c in clips), 2)
        manifest = {
            "version": "V1.0",
            "model": MODEL,
            "format": "mp3",
            "sample_rate": 32000,
            "bitrate": "64k",
            "channels": 1,
            "total_clips": len(clips),
            "total_duration_s": total_dur,
            "total_size_bytes": total_bytes,
            "total_size_kb": round(total_bytes / 1024, 1),
            "voice_cast": VOICE_CAST,
            "clips": clips,
        }
        (OUT_ROOT / "voice_manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        build_preview_html(manifest)
        print(f"Done! {len(clips)} clips, {total_dur}s, {manifest['total_size_kb']} KB -> {OUT_ROOT}")

if __name__ == "__main__":
    main()

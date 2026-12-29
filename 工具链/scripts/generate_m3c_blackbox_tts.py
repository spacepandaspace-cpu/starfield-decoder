#!/usr/bin/env python3
"""
《星域解码》M3-C 拓星者黑匣子（DC-01~06, DC-08）7 条专属中文 TTS 配音补全与声学母带脚本
- 模型：MiniMax speech-2.6-hd（接口 POST /v1/t2a_v2，language_boost="Chinese"）
- 声线与母带：复用 VOICE-04（Chinese (Mandarin)_Gentleman）+ holo_blackbox 全息档案微混响滤波
- 规格：32kHz / Mono / 64kbps MP3，7 条总包体严格控制 < 0.70 MB
- 密钥安全铁律：仅从环境变量或项目根目录 .env.minimax 动态读取，绝不硬编码、绝不打印或写入任何产物文件
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

WORKSPACE_ROOT = Path("/Users/WeiZhaobo/Desktop/物理游戏")
ENV_PATH = WORKSPACE_ROOT / ".env.minimax"
HELIOS_TS_PATH = WORKSPACE_ROOT / "starfield-v2/src/core/levels/helios/helios-chapter.ts"
OUT_ROOT = WORKSPACE_ROOT / "故事设计/M3_黑匣子补全TTS成品_V1.0"
AUDIO_DIR = OUT_ROOT / "audio"
RAW_DIR = Path(
    os.environ.get(
        "M3C_TTS_RAW_DIR",
        "/Users/WeiZhaobo/.gemini/antigravity/brain/03cfa1a6-c4e5-465c-bc97-540ebd65bd77/scratch/m3c_blackbox_raw",
    )
)

MODEL = "speech-2.6-hd"
MAX_BUDGET_MB = 0.70
MAX_BUDGET_BYTES = int(MAX_BUDGET_MB * 1024 * 1024)  # 734,003 bytes

VOICE_CAST = {
    "VOICE-04": {
        "role": "拓星者工程师 · 隐藏黑匣子语音日志",
        "voice_id": "Chinese (Mandarin)_Gentleman",
        "voice_name": "温润男声",
        "pitch": 0,
        "fx_profile": "holo_blackbox",
        "fx_desc": "130Hz–6.8kHz 温润频响 + 三段轻微全息空间混响 + 极轻老档案棕噪底色",
    }
}

# 严格逐字对齐 starfield-v2/src/core/levels/helios/helios-chapter.ts 中 HELIOS_BLACK_BOXES (DC-01~06, DC-08)
LINES = [
    {
        "audio_id": "VO_DC_LOG_01",
        "dc_code": "DC-01",
        "runtime_blackbox_id": "DC-01",
        "chamber_id": "OPT-01",
        "title": "晨昏值班日志",
        "author": "平流层光学值班员 凯尔-11",
        "timestamp_anchor": "建站第 412 轨道日",
        "role_id": "VOICE-04",
        "scene": "OPT-01 黑匣子全息日志（晨昏定日台）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.15,
        "text": "今日晨昏云窗能见度极佳，一号定日转台的黄铜棘轮在零下六十度平流层下仍保持 0.01 弧度回零精度。光子阵列运转平稳，记录归档，一切按科学规程运行。",
    },
    {
        "audio_id": "VO_DC_LOG_02",
        "dc_code": "DC-02",
        "runtime_blackbox_id": "DC-02",
        "chamber_id": "OPT-02",
        "title": "双星异常初报",
        "author": "天体物理测绘组 诺拉-07",
        "timestamp_anchor": "封锁前 9 年 · 恒星周期观测季",
        "role_id": "VOICE-04",
        "scene": "OPT-02 黑匣子全息日志（针孔星象仪）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.15,
        "text": "二号针孔星象仪连续三个周期记录到双星主星边缘角直径微幅涨落，伴随伴星光谱磁场异常偏移。这不是普通日冕活动——我们已将原始标定曲线上报五维天枢总控。",
    },
    {
        "audio_id": "VO_DC_LOG_03",
        "dc_code": "DC-03",
        "runtime_blackbox_id": "CORE-HEL-03",
        "chamber_id": "OPT-03",
        "title": "非战时封锁令",
        "author": "首席光学架构师 赛伦-04",
        "timestamp_anchor": "双星日冕抛射前 14 小时",
        "role_id": "VOICE-04",
        "scene": "OPT-03 黑匣子全息日志（折光中继廊）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.14,
        "text": "系统底层审计确认：三号中继廊及全部防爆隔墙并非受损卡死，而是依据最高安全指令有序关闭。五维天枢阵列正在进入主动静默休眠，排除一切外部战损假设。",
    },
    {
        "audio_id": "VO_DC_LOG_04",
        "dc_code": "DC-04",
        "runtime_blackbox_id": "DC-04",
        "chamber_id": "OPT-04",
        "title": "物理自检锁草案",
        "author": "总架构师委员会 备忘录 #04",
        "timestamp_anchor": "火种协议定稿前 6 个月",
        "role_id": "VOICE-04",
        "scene": "OPT-04 黑匣子全息日志（对称观测舱）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.15,
        "text": "若百年后有陌生智慧文明抵达苍穹五号，单纯的密码密钥将毫无意义。我们决定以宇宙共通的五大经典物理定律作为硬件自检锁——唯有真正理解自然法则的理性文明，方能重启阵列。",
    },
    {
        "audio_id": "VO_DC_LOG_05",
        "dc_code": "DC-05",
        "runtime_blackbox_id": "DC-05",
        "chamber_id": "OPT-05",
        "title": "五域协同撤离通联",
        "author": "五维天枢总控调度频段",
        "timestamp_anchor": "全员撤离倒计时 T-12 小时",
        "role_id": "VOICE-04",
        "scene": "OPT-05 黑匣子全息日志（分束谐振室）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.16,
        "text": "赫利俄斯光子阵列确认封存；埃科声学港、普罗米修斯热核环、阿特拉斯动力学船坞、麦克斯韦电磁星环依次回报完成冷休眠。全体生态舱与科研数据库已完成轨面转运。",
    },
    {
        "audio_id": "VO_DC_LOG_06",
        "dc_code": "DC-06",
        "runtime_blackbox_id": "DC-06",
        "chamber_id": "OPT-06",
        "title": "致未知工程师",
        "author": "折射槽维护工程师 塔林-02",
        "timestamp_anchor": "封舱前最后一次巡检",
        "role_id": "VOICE-04",
        "scene": "OPT-06 黑匣子全息日志（深海折射槽）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.15,
        "text": "我在深海折射槽旁留下了完整的标准光学测绘接口与液槽排注阀。如果你读到了这条记录，说明你没有被水下虚像欺骗，也掌握了全反射的临界角——祝你顺利穿过后面两座舱室，同行。",
    },
    {
        "audio_id": "VO_DC_LOG_08",
        "dc_code": "DC-08",
        "runtime_blackbox_id": "DC-08",
        "chamber_id": "OPT-08",
        "title": "火种协议 · 光学篇",
        "author": "拓星者深空火种计划归档",
        "timestamp_anchor": "赫利俄斯主塔最终休眠封签",
        "role_id": "VOICE-04",
        "scene": "OPT-08 黑匣子全息日志（赫利俄斯主焦室）",
        "priority": "M3-C",
        "emotion": "calm",
        "speed": 1.15,
        "text": "恭喜完成赫利俄斯光子阵列全部八座实验舱验证。启动母线电力已向整颗星球广播，第二阵列【埃科 · 谐振声学港】的平流层定位坐标与火种协议第一段加密音频已为你解锁。",
    },
]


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


def sanitize_log(msg: str, secrets: list[str]) -> str:
    out = re.sub(r"GroupId=[^&\s\"']+", "GroupId=[REDACTED]", msg)
    for sec in secrets:
        if sec and len(sec) >= 4:
            out = out.replace(sec, "[REDACTED]")
    return out


def verify_transcripts_against_source() -> None:
    """只读校验 7 条台词与 helios-chapter.ts 逐字一致（绝不写入 starfield-v2）。"""
    if not HELIOS_TS_PATH.exists():
        raise SystemExit(f"ERROR: Read-only baseline not found: {HELIOS_TS_PATH}")
    ts_source = HELIOS_TS_PATH.read_text(encoding="utf-8")
    for item in LINES:
        if item["text"] not in ts_source:
            raise SystemExit(
                f"ERROR: Transcript mismatch for {item['audio_id']} ({item['dc_code']}) against helios-chapter.ts"
            )


def synthesize_raw(item: dict, api_key: str, base_url: str, group_id: str, force: bool = False) -> dict:
    cast = VOICE_CAST[item["role_id"]]
    raw_path = RAW_DIR / f"{item['audio_id']}.mp3"
    if not force and raw_path.exists() and raw_path.stat().st_size > 1024:
        return {"audio_id": item["audio_id"], "ok": True, "cached": True}

    url = f"{base_url}/v1/t2a_v2"
    if group_id:
        url = f"{url}?GroupId={group_id}"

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
        url,
        data=data,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    secrets = [api_key, group_id]
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                res = json.loads(resp.read().decode("utf-8"))
            br = res.get("base_resp", {})
            if br.get("status_code") == 1002:
                time.sleep(6 + attempt * 4)
                continue
            if br.get("status_code") != 0:
                raise RuntimeError(f"MiniMax status_code={br.get('status_code')} status_msg={br.get('status_msg')}")
            audio_hex = res.get("data", {}).get("audio", "")
            if not audio_hex:
                raise RuntimeError("Empty audio payload returned")
            raw_bytes = bytes.fromhex(audio_hex)
            if len(raw_bytes) <= 1024:
                raise RuntimeError(f"Unexpectedly small raw audio ({len(raw_bytes)} bytes)")
            raw_path.write_bytes(raw_bytes)
            extra = res.get("extra_info", {})
            return {"audio_id": item["audio_id"], "ok": True, "chars": extra.get("usage_characters", 0)}
        except Exception as exc:
            safe_err = sanitize_log(str(exc), secrets)
            if attempt == 4:
                return {"audio_id": item["audio_id"], "ok": False, "error": safe_err}
            time.sleep(3 * (attempt + 1))
    return {"audio_id": item["audio_id"], "ok": False, "error": "rate limit retries exhausted"}


def get_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out) if out else 0.0


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def master_fx(item: dict, trim_silence: bool = True) -> dict:
    aid = item["audio_id"]
    cast = VOICE_CAST[item["role_id"]]
    profile = cast["fx_profile"]
    src = RAW_DIR / f"{aid}.mp3"
    dst = AUDIO_DIR / f"{aid}.mp3"
    if not src.exists() or src.stat().st_size <= 1024:
        raise RuntimeError(f"Missing or empty raw clip: {src.name}")

    dur = get_duration(src)
    trim_prefix = (
        "silenceremove=start_periods=1:start_silence=0.04:start_threshold=-48dB,"
        "areverse,silenceremove=start_periods=1:start_silence=0.08:start_threshold=-48dB,areverse,"
        if trim_silence
        else ""
    )

    # 严格遵循星域解码_MiniMax_TTS音色配置与声学母带规范_V1.0 §1 VOICE-04 holo_blackbox 链路
    fc = (
        f"anoisesrc=color=brown:amplitude=0.008:d={dur+0.4:.3f}:r=32000,"
        "highpass=f=250,lowpass=f=4200[noise];"
        f"[0:a]{trim_prefix}highpass=f=130,lowpass=f=6800,"
        "aecho=0.85:0.80:45|95|160:0.20|0.11|0.05,"
        "acompressor=threshold=-18dB:ratio=2.5:attack=12:release=100[vox];"
        "[vox][noise]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
        "loudnorm=I=-16.5:TP=-1.5:LRA=11[out]"
    )

    cmd = [
        "ffmpeg",
        "-y",
        "-v",
        "error",
        "-i",
        str(src),
        "-filter_complex",
        fc,
        "-map",
        "[out]",
        "-ar",
        "32000",
        "-ac",
        "1",
        "-b:a",
        "64k",
        str(dst),
    ]
    subprocess.run(cmd, check=True)

    size_bytes = dst.stat().st_size
    if size_bytes <= 1024:
        raise RuntimeError(f"Mastered file unexpectedly small: {dst.name} ({size_bytes} bytes)")
    final_dur = round(get_duration(dst), 2)
    if final_dur <= 1.0:
        raise RuntimeError(f"Mastered duration invalid: {dst.name} ({final_dur}s)")
    digest = sha256_file(dst)

    return {
        "audio_id": aid,
        "dc_code": item["dc_code"],
        "runtime_blackbox_id": item["runtime_blackbox_id"],
        "chamber_id": item["chamber_id"],
        "title": item["title"],
        "author": item["author"],
        "timestamp_anchor": item["timestamp_anchor"],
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
        "sha256": digest,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate M3-C 7 Pioneer Blackbox TTS clips.")
    parser.add_argument(
        "--step",
        choices=("all", "synth", "master"),
        default=os.environ.get("TTS_STEP", "all"),
        help="Execution stage: synth (API call), master (local ffmpeg + manifest), or all",
    )
    parser.add_argument("--force", action="store_true", help="Re-synthesize even if raw cache exists")
    args = parser.parse_args()

    verify_transcripts_against_source()
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    env_cfg = load_env(ENV_PATH)
    api_key = os.environ.get("MINIMAX_API_KEY") or env_cfg.get("MINIMAX_API_KEY", "")
    base_url = (os.environ.get("MINIMAX_API_BASE") or env_cfg.get("MINIMAX_API_BASE", "https://api.minimaxi.com")).rstrip("/")
    group_id = os.environ.get("MINIMAX_GROUP_ID") or env_cfg.get("MINIMAX_GROUP_ID", "")

    if args.step in ("all", "synth"):
        if not api_key:
            raise SystemExit("ERROR: MINIMAX_API_KEY not found in environment or .env.minimax")
        print(f"[1/2] Synthesizing {len(LINES)} blackbox clips with {MODEL} (VOICE-04)...")
        for idx, item in enumerate(LINES):
            res = synthesize_raw(item, api_key=api_key, base_url=base_url, group_id=group_id, force=args.force)
            if res.get("cached"):
                print(f"  {item['audio_id']} ({item['dc_code']}) -> CACHED")
            elif res["ok"]:
                print(f"  {item['audio_id']} ({item['dc_code']}) -> OK (chars={res.get('chars', 0)})")
                if idx + 1 < len(LINES):
                    time.sleep(2.5)
            else:
                print(f"  {item['audio_id']} ({item['dc_code']}) -> FAIL: {res['error']}")
                raise SystemExit(1)

    if args.step in ("all", "master"):
        print(f"[2/2] Mastering {len(LINES)} clips with holo_blackbox chain (32kHz / 64kbps mono)...")
        ordered: list[dict | None] = [None] * len(LINES)
        with ThreadPoolExecutor(max_workers=4) as ex:
            fmap = {ex.submit(master_fx, item): idx for idx, item in enumerate(LINES)}
            for fut in as_completed(fmap):
                ordered[fmap[fut]] = fut.result()
        clips = [c for c in ordered if c is not None]

        total_bytes = sum(c["size_bytes"] for c in clips)
        total_dur = round(sum(c["duration_s"] for c in clips), 2)
        total_kb = round(total_bytes / 1024, 2)
        total_mb = round(total_bytes / (1024 * 1024), 4)

        if total_bytes >= MAX_BUDGET_BYTES:
            raise SystemExit(
                f"ERROR: Total package size {total_mb:.4f} MB ({total_bytes} bytes) exceeds 0.70 MB limit!"
            )

        manifest = {
            "version": "V1.0",
            "milestone": "M3-C",
            "description": "第一章《赫利俄斯·光子阵列》其余 7 枚拓星者黑匣子（DC-01~06, DC-08）专属中文 TTS 补全包",
            "model": MODEL,
            "format": "mp3",
            "sample_rate": 32000,
            "bitrate": "64k",
            "channels": 1,
            "fx_profile": "holo_blackbox",
            "total_clips": len(clips),
            "total_duration_s": total_dur,
            "total_size_bytes": total_bytes,
            "total_size_kb": total_kb,
            "total_size_mb": total_mb,
            "budget_limit_mb": MAX_BUDGET_MB,
            "within_budget": total_bytes < MAX_BUDGET_BYTES,
            "existing_m1_m2_reference": {
                "dc_code": "DC-07",
                "audio_id": "VO_DC_LOG_07",
                "chamber_id": "OPT-07",
                "note": "已在 M1/M2 首期 25 条配音包交付；M3 合流后 OPT-03 (DC-03) 将由临时复用的 VO_DC_LOG_07 切换为本包专属 VO_DC_LOG_03.mp3",
            },
            "voice_cast": VOICE_CAST,
            "clips": clips,
        }
        manifest_text = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"

        # 终极零密钥泄漏断言：写入前扫描是否包含任何敏感值
        for secret_val in (api_key, group_id):
            if secret_val and len(secret_val) >= 6 and secret_val in manifest_text:
                raise SystemExit("FATAL: Secret leakage detected in manifest generation; aborting write!")

        manifest_path = OUT_ROOT / "dc_voice_manifest.json"
        manifest_path.write_text(manifest_text, encoding="utf-8")
        print(
            f"Done! {len(clips)} clips, {total_dur:.2f}s, {total_kb:.2f} KB ({total_mb:.4f} MB < {MAX_BUDGET_MB:.2f} MB) -> {manifest_path}"
        )


if __name__ == "__main__":
    main()
